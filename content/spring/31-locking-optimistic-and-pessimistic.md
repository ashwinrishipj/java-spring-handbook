---
title: Locking - Optimistic & Pessimistic
summary: Stop two users from silently overwriting each other with @Version, SELECT FOR UPDATE, atomic updates and safe retries.
level: advanced
---

## Why do we need this?

Your shop has 10 mugs in stock. Two customers press "Buy" at the same moment. Each request runs this:

```java
@Transactional
public void buy(long id) {
    Product p = repo.findById(id).orElseThrow();   // both read stock = 10
    p.setStock(p.getStock() - 1);                  // both calculate 9
}                                                  // both write 9
```

Two mugs sold, but the database says 9. One sale simply disappeared. No exception, no log line, nothing to notice until the warehouse count is wrong. This is called a **lost update**.

"But it is inside `@Transactional`!" Yes, and that does not help here. At the usual isolation level (`READ_COMMITTED`), a transaction guarantees your changes are all-or-nothing. It does **not** stop someone else from changing a row between your read and your write.

The same thing happens to people, only slower: two support agents open the same customer record, both edit it, and whoever saves last wipes out the other's work.

Locking is how you close that gap. You either **detect** that someone got there first, or you **make them wait**.

:::why
Read-then-write is a race. Locking makes sure a change is never built on data that somebody else has already replaced.
:::

## The idea in plain words

Picture a shared paper form in an office.

**Optimistic locking**: anyone may take a photocopy and work on it. The original has a revision number in the corner. When you hand your changes in, the clerk checks: "You started from revision 3. Is it still revision 3?" If yes, your changes go in and it becomes revision 4. If not, you are told to start again. Nobody ever waits, but sometimes work is thrown away.

**Pessimistic locking**: you take the original form to your desk. Anyone else who wants to edit it must wait until you bring it back. No work is wasted, but people queue, and two people who each hold one form while waiting for the other's are stuck.

```text
 Optimistic                          Pessimistic
 A: read v3      B: read v3          A: lock + read
 A: write (v3 ok, now v4)            B: lock ... waits
 B: write (expects v3) -> REJECTED   A: write, commit (unlocks)
                                     B: gets lock, reads fresh data
```

The names describe the attitude: optimistic assumes conflicts are rare, pessimistic assumes they are likely.

## How it works

The SQL and error messages below come from Spring Boot 3.5 with Hibernate 6.6 and PostgreSQL 16.

### Optimistic locking with `@Version`

Add one field. That is all.

```java title="Product.java"
@Entity
public class Product {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String name;
    private int stock;

    @Version
    private Long version;     // Hibernate manages this; never set it yourself

    // getters and setters
}
```

Use `jakarta.persistence.Version`, not the Spring Data `org.springframework.data.annotation.Version` (that one is for other Spring Data stores such as MongoDB).

Now every update Hibernate generates for this entity includes the version:

```sql
select p1_0.id,p1_0.name,p1_0.stock,p1_0.version from product p1_0 where p1_0.id=?
update product set name=?,stock=?,version=? where id=? and version=?
```

The trick is in the `where` clause. If another transaction already bumped the version, the `update` matches **0 rows**. Hibernate notices and throws. Spring translates it:

```output
org.springframework.orm.ObjectOptimisticLockingFailureException: Row was updated or
deleted by another transaction (or unsaved-value mapping was incorrect): [shop.Product#1]
  caused by org.hibernate.StaleObjectStateException: ...
```

No database lock is held while you think. The check happens in the single `update` statement, so there is no gap between "compare" and "write". Deleting a versioned entity is checked the same way.

The version may be `Long`, `Integer`, `Short` or a timestamp type. Prefer a number: two changes can fall in the same clock tick.

### Handling the conflict: ask the user, or retry

A conflict is not a bug. It is the feature working. What you do next depends on who made the change.

**A person edited a form.** Do not retry, because their input was based on old data. Tell them. Send the version to the client and require it back:

```java
record ProductDto(Long id, String name, int stock, long version) {}
record RenameRequest(String name, long version) {}

@Transactional
public void rename(long id, RenameRequest req) {
    Product p = repo.findById(id).orElseThrow(NotFoundException::new);
    if (p.getVersion() != req.version()) {             // compare yourself!
        throw new StaleProductException(id);           // your own RuntimeException
    }
    p.setName(req.name());
}
```

```java title="ConflictAdvice.java"
@RestControllerAdvice
class ConflictAdvice {

    @ExceptionHandler({StaleProductException.class,
                       OptimisticLockingFailureException.class})
    ProblemDetail conflict(Exception e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
            "Someone else changed this record. Reload and try again.");
    }
}
```

The HTTP-native variation is an `ETag` header holding the version, with the client sending `If-Match` and you answering `412 Precondition Failed`.

**A machine operation** ("add 5 points", "reserve 1 item") can simply be run again on fresh data. With Spring Retry (`spring-retry` plus `spring-aspects`, and `@EnableRetry`):

```java
@Retryable(retryFor = ConcurrencyFailureException.class,
           maxAttempts = 3, backoff = @Backoff(delay = 50))
@Transactional
public void addStock(long id) {
    Product p = repo.findById(id).orElseThrow();
    p.setStock(p.getStock() + 1);
}
```

The order matters: retry must wrap the transaction, so each attempt gets a **new** transaction and re-reads the row. With both annotations on one method, the default ordering does that:

```text
attempt 1 sees version 0     -> commit fails, rolled back
attempt 2 sees version 1     -> commit succeeds
```

`ConcurrencyFailureException` is the common parent of optimistic failures, lock timeouts and deadlocks.

### Pessimistic locking with `@Lock`

Here you ask the database to lock the row as you read it.

```java
public interface ProductRepository extends JpaRepository<Product, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Product p where p.id = :id")
    Optional<Product> findForUpdate(@Param("id") Long id);
}
```

```java
@Transactional                       // required: the lock lives as long as the tx
public void buy(long id) {
    Product p = repo.findForUpdate(id).orElseThrow();
    if (p.getStock() == 0) throw new SoldOutException(id);
    p.setStock(p.getStock() - 1);
}
```

```sql
select p1_0.id,p1_0.name,p1_0.stock,p1_0.version from product p1_0
where p1_0.id=? for no key update
```

With two concurrent buyers, the second one's `select` just hangs until the first commits, and then it sees the **new** value:

```text
A locked, stock=10
B asks for lock          (waits)
A commits
B locked, stock=9
```

(`for no key update` is PostgreSQL's slightly gentler `for update`: it still blocks other writers, but lets other transactions insert rows whose foreign key points at this one.)

Without `@Query` you can put `@Lock` on a derived method or override `findById`. With the `EntityManager` it is `em.find(Product.class, id, LockModeType.PESSIMISTIC_WRITE)`.

### The lock modes

| `LockModeType` | What it does | On PostgreSQL |
|---|---|---|
| `OPTIMISTIC` | Re-checks the version at commit, even if unchanged | a `select` |
| `OPTIMISTIC_FORCE_INCREMENT` | Bumps the version even if unchanged | `update` |
| `PESSIMISTIC_READ` | Shared lock: others may read-lock, not write | `for share` |
| `PESSIMISTIC_WRITE` | Exclusive row lock | `for no key update` |
| `PESSIMISTIC_FORCE_INCREMENT` | Exclusive lock and version bump | `nowait` lock + `update` |

Note that with Hibernate, `PESSIMISTIC_FORCE_INCREMENT` does not queue: it locks with `for no key update nowait`, so it fails at once if someone else holds the row.

`PESSIMISTIC_READ` is rarely what you want for read-then-write: two transactions can both hold the shared lock and then deadlock when both try to update.

### Waiting, timeouts, and skipping

By default a locked row means "wait as long as it takes". You can ask not to wait at all:

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "0"))
@Query("select p from Product p where p.id = :id")
Optional<Product> findNoWait(@Param("id") Long id);    // ... for no key update nowait
```

```output
org.springframework.dao.PessimisticLockingFailureException: JDBC exception executing
SQL [...] [ERROR: could not obtain lock on row in relation "product"]
```

The value `-2` means **skip locked**: silently leave out rows someone else holds. That turns a table into a simple job queue:

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "-2"))
@Query("select j from Job j where j.status = 'NEW' order by j.id limit 2")
List<Job> claim();
```

```text
worker A got [1, 2]
worker B got [3, 4]      (A still holds 1 and 2, so B skipped them)
```

Change the status inside the same transaction, or the jobs become claimable again when the lock is released.

### Often the best lock: one atomic statement

If the whole change can be written as one `update`, let the database do it:

```java
@Modifying
@Query("""
       update Product p set p.stock = p.stock - :qty
       where p.id = :id and p.stock >= :qty""")
int reserve(@Param("id") Long id, @Param("qty") int qty);   // returns rows changed
```

```java
@Transactional
public void buy(long id) {
    if (repo.reserve(id, 1) == 0) throw new SoldOutException(id);
}
```

With one mug left, the first call returns `1` and the second returns `0`. No read, no race, no retry. It bypasses `@Version` and the persistence context, so read the gotcha below.

### Which one should I use?

| Situation | Good choice |
|---|---|
| Simple counter or stock change | Atomic `update ... where` |
| Users editing forms | `@Version`, return `409` |
| Conflicts rare, logic complex | `@Version` + retry |
| Conflicts frequent on the same row | `PESSIMISTIC_WRITE` |
| Many workers pulling from a queue | `SKIP LOCKED` |
| "Only one of this may exist" | Unique constraint |

Adding `@Version` to every editable entity is a sensible default. Add pessimistic locks only where you need them.

## Edge cases & gotchas

### `try/catch` inside the transaction catches nothing

```java
@Transactional
public void change(long id) {
    try {
        Product p = repo.findById(id).orElseThrow();
        p.setStock(p.getStock() - 1);
        log.info("inside try, no exception yet");
    } catch (OptimisticLockingFailureException e) {
        log.warn("never printed");
    }
}
```

Even with a concurrent change, you see "inside try, no exception yet" and then the caller receives `ObjectOptimisticLockingFailureException`. Hibernate sends the `update` at **commit**, which happens in the proxy, after your method has returned. Catch it outside the transactional method (controller advice, a caller, or retry).

### Setting the client's version on a loaded entity does nothing

```java
@Transactional
public void save(long id, long versionFromClient, String name) {
    Product p = repo.findById(id).orElseThrow();   // current version is 1
    p.setVersion(versionFromClient);               // ❌ client says 0
    p.setName(name);
}   // commits happily: the stale edit wins
```

For an entity that is already managed, Hibernate puts the version **it loaded** into the `where` clause and ignores the one you assigned. The stale write is accepted with no error.

:::warn Compare the versions yourself
`if (p.getVersion() != versionFromClient) throw ...`. The automatic check only covers changes made between *your* load and *your* commit, a few milliseconds, not the ten minutes the user had the form open.
:::

(Saving a **detached** object that carries the old version with `repo.save(detached)` does fail properly, because `merge` compares versions.)

### `@Retryable` inside an outer transaction never retries

```java
@Transactional
public void outer(long id) {
    stockService.addStock(id);    // @Retryable + @Transactional, default REQUIRED
}
```

`addStock` joins the outer transaction, so nothing is flushed when it returns. The conflict explodes at the outer commit, where the retry logic is no longer watching: one attempt, then `ObjectOptimisticLockingFailureException`. Even if it were thrown earlier, the shared transaction would be rollback-only and a second attempt useless. Put the retry **outside** the outermost transaction.

### Bulk JPQL and native updates skip the version

```java
repo.reserve(id, 3);          // stock 10 -> 7, version stays 0
```

A bulk `update` goes straight to the database. Anyone who loaded version 0 earlier can still save and overwrite your change. Ask Hibernate to bump the version too:

```java
@Modifying
@Query("update versioned Product p set p.stock = p.stock + 1 where p.id = :id")
int bumpVersioned(@Param("id") Long id);
```

```sql
update product p1_0 set stock=(p1_0.stock+1),version=(p1_0.version+1) where p1_0.id=?
```

Bulk updates also leave already-loaded entities stale. Use `@Modifying(clearAutomatically = true, flushAutomatically = true)` if you keep working with them.

### Adding a child does not bump the parent's version

```java
Product p = repo.findById(id).orElseThrow();
p.getReviews().add(new Review("nice", p));   // mappedBy = "product", cascade = ALL
// SQL: insert into review ...   (no update on product, version unchanged)
```

The `product` row did not change, so two people can add children at the same time with no conflict. That is often fine. It is not fine if a rule spans them ("at most 10 lines per order"). Then lock the parent explicitly:

```java
em.lock(p, LockModeType.OPTIMISTIC_FORCE_INCREMENT);   // version 0 -> 1 at commit
```

### The entity was already loaded, so the lock returns old values

```java
@Transactional
public void buy(long id) {
    Product first = repo.findById(id).orElseThrow();        // stock 10, cached
    // ... another transaction commits stock = 3 ...
    Product locked = repo.findForUpdate(id).orElseThrow();  // runs "for update"
    // first == locked
}
```

The `select ... for no key update` really runs, but Hibernate hands back the instance already in the persistence context and does **not** overwrite its fields. For an entity **without** `@Version`, `locked.getStock()` is still `10`: you hold the lock and still lose the other update. With `@Version`, Hibernate spots the mismatch and throws `ObjectOptimisticLockingFailureException`.

:::edge Surprise
A pessimistic lock does not refresh an entity you already have. Make the locking query the **first** load, or call `em.refresh(entity, LockModeType.PESSIMISTIC_WRITE)`.
:::

### Pessimistic lock without a transaction

```java
repo.findForUpdate(1L);        // caller has no @Transactional
```

```output
org.springframework.dao.InvalidDataAccessApiUsageException: Query requires transaction
be in progress, but no transaction is known to be in progress
```

A lock is released at commit or rollback, so without a transaction it has no meaning. The same applies to lock and use: if you lock in one short transaction and update in another, you protected nothing.

### The lock timeout hint is not universal

```java
@QueryHint(name = "jakarta.persistence.lock.timeout", value = "3000")
```

On PostgreSQL the generated SQL is a plain `for no key update`, with no three-second limit. PostgreSQL only offers "wait", `nowait` and `skip locked` in the statement itself, so positive values are ignored here. Other databases differ. For a real limit:

```java
em.createNativeQuery("set local lock_timeout = '1s'").executeUpdate(); // this tx only
repo.findForUpdate(id);
```

```output
ERROR: canceling statement due to lock timeout
```

It arrives as `PessimisticLockingFailureException`.

### Deadlocks

Transaction A locks product 1 then wants 2. Transaction B locks 2 then wants 1. Neither can move. PostgreSQL detects it and kills one:

```output
org.springframework.dao.CannotAcquireLockException: ... [ERROR: deadlock detected
  Detail: Process 17923 waits for ShareLock on transaction 784; blocked by process 17924.
  Process 17924 waits for ShareLock on transaction 783; blocked by process 17923. ...
```

The same can happen with plain `update` statements, so `@Version` code is not immune. Prevent it by locking rows in **one consistent order** (for example, sort ids before looping), keep transactions short, and retry the loser.

### Locking a row that does not exist locks nothing

```java
Optional<Coupon> c = repo.findForUpdate(99L);     // empty, in BOTH transactions
if (c.isEmpty()) repo.save(new Coupon(99L));      // both try to insert
```

A row lock needs a row. "Check, then insert" stays a race. Put a **unique constraint** on the column and handle `DataIntegrityViolationException`, or use the database's upsert (`insert ... on conflict do nothing`).

### Normal reads are not blocked

While one transaction holds `PESSIMISTIC_WRITE`, another transaction's ordinary `findById` returns immediately with the old committed value. Only other **lockers and writers** wait. So every code path that does read-then-write on that data must take the lock; one forgetful method is enough to lose updates (unless `@Version` catches it).

### `@Version` added to an existing table

A new `version` column is `NULL` in old rows. Loading works, but the first change fails at commit:

```output
TransactionSystemException: Could not commit JPA transaction
  ... java.lang.NullPointerException: Cannot invoke "java.lang.Long.longValue()"
      because "current" is null
```

Fix it in the migration: `alter table product add column version bigint not null default 0;`

### Hand-built objects with an id and no version

```java
Product p = new Product("x", 1);
p.setId(5L);                     // row 5 exists, version left null
repo.save(p);
```

```output
org.springframework.dao.DataIntegrityViolationException: Detached entity with generated
id '5' has an uninitialized version value 'null': shop.Product.version
```

This bites when a controller maps a request body straight into an entity. Load the entity and copy the fields onto it instead.

### `synchronized` is not a database lock

```java
@Transactional
public synchronized void buy(long id) { ... }    // ❌ two problems
```

The monitor is released when the method returns, but the proxy commits **after** that, so the next thread can read the old value. And with two application instances, each has its own monitor. Coordination has to happen where the data lives: in the database.

## Recap

- `@Transactional` alone does not prevent lost updates.
- `@Version` detects conflicts at flush time through `where id=? and version=?`; map the failure to `409` or retry.
- For user edits, send the version to the client and **compare it yourself**; assigning it to a managed entity is ignored.
- Retry must sit outside the transaction and re-read the data.
- `PESSIMISTIC_WRITE` makes others wait; use it inside one transaction, load with the lock first, and lock in a fixed order.
- Prefer a single atomic `update ... where` for counters and stock.
- Bulk updates and child inserts do not touch the parent's version unless you ask.
- Row locks cannot protect rows that do not exist yet: use unique constraints.

## Check yourself

:::qa Two requests read version 4 of a product and both save. What happens to each?
The first `update ... where id=? and version=4` changes one row and sets version 5. The second matches zero rows, so Hibernate throws and Spring surfaces `ObjectOptimisticLockingFailureException`; that transaction rolls back.
:::

:::qa A method catches `OptimisticLockingFailureException` around `p.setStock(...)` inside `@Transactional`. Why is the catch block never entered?
The setter only changes an object in memory. The `update` runs when the transaction commits, after the method has returned, so the exception is thrown by the proxy to the caller.
:::

:::qa You call `findById(1)`, then `findForUpdate(1)` in the same transaction on an entity without `@Version`. Is the data fresh?
No. The lock is taken, but the already-managed instance is returned with its old field values. Lock on the first load or use `em.refresh` with a lock mode.
:::

:::qa How would you let five workers take jobs from one table without giving two of them the same job?
Select with `PESSIMISTIC_WRITE` and lock timeout `-2` (`for ... skip locked`), then mark the jobs as taken in the same transaction. Each worker skips rows the others have locked.
:::

:::qa Stock must never go below zero and the change is just "subtract n". What is the simplest safe code?
A single `update ... set stock = stock - :n where id = :id and stock >= :n` and check the returned row count. No version or explicit lock is needed for that statement.
:::
