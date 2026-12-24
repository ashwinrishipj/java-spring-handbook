---
title: Transactions & @Transactional
summary: Make groups of database changes all-or-nothing, and learn propagation, isolation, rollback rules and the proxy traps that break them.
level: intermediate
---

## Why do we need this?

You are building a bank app. Ann sends 100 to Bob. That is two database changes:

```java
accountRepo.debit(ann, 100);    // step 1: Ann's balance goes down
// 💥 the server crashes, or the next line throws
accountRepo.credit(bob, 100);   // step 2: Bob's balance goes up
```

If step 1 succeeds and step 2 never runs, **100 vanished**. The data is now wrong, and nobody can tell without an audit. The same shape appears everywhere: create an order *and* reduce stock *and* write an invoice; register a user *and* assign a role. Either **everything** should happen or **nothing** should.

A **transaction** groups statements into one all-or-nothing unit. You can write it by hand (`con.setAutoCommit(false)`, `try { ... commit } catch { rollback }`), but then every method is full of plumbing. Spring's `@Transactional` says "run this method in a transaction" with one annotation: it starts the transaction before the method, commits when it returns, and rolls back if it throws.

:::why
Related changes must succeed or fail together. A transaction is the database's all-or-nothing guarantee, and `@Transactional` is how Spring applies it without boilerplate.
:::

## The idea in plain words

Think of writing a cheque and updating the ledger as one **shopping basket at checkout**. You fill the basket (changes accumulate, nobody else sees them yet). At the till you either **pay** (commit: everything becomes real and visible) or **abandon the basket** (rollback: as if nothing happened).

Transactions promise **ACID**:

| Letter | Meaning | Everyday version |
|---|---|---|
| **A**tomicity | All or nothing | The basket is paid in full or put back |
| **C**onsistency | Rules (constraints) always hold afterwards | Stock never goes negative |
| **I**solation | Concurrent transactions do not trample each other | Two shoppers do not take the same last item |
| **D**urability | Once committed, it survives a crash | The receipt is printed and stored |

How does Spring add this to your method? With a **proxy**. Spring wraps your bean in a hidden object. Callers talk to the wrapper, which begins the transaction, calls your real method, and then commits or rolls back.

```text
 Controller ──► [Proxy: begin tx] ──► YourService.transfer() ──► repo calls (same connection)
                [Proxy: commit  ] ◄── returns / throws
```

Every repository call inside shares the **same connection**, held by a thread-local, so they all belong to the same transaction. Remember "proxy" and "thread-local"; they explain nearly every trap below.

## How it works

### The basics

```java title="TransferService.java"
@Service
public class TransferService {
    private final AccountRepository accounts;

    public TransferService(AccountRepository accounts) { this.accounts = accounts; }

    @Transactional
    public void transfer(long fromId, long toId, BigDecimal amount) {
        Account from = accounts.findById(fromId).orElseThrow();
        Account to   = accounts.findById(toId).orElseThrow();
        from.withdraw(amount);     // throws InsufficientFundsException (RuntimeException)
        to.deposit(amount);
    }   // commit: dirty checking writes both UPDATEs; or rollback if anything threw
}
```

There is no `save()`: both accounts are managed entities, so dirty checking issues the `UPDATE`s at commit. If `withdraw` throws, neither update is sent.

Spring Boot auto-configures `@EnableTransactionManagement` and picks the **transaction manager**: `JpaTransactionManager` when JPA is present, `DataSourceTransactionManager` for plain JDBC. Both implement `PlatformTransactionManager`. You rarely touch them directly.

### Where to put @Transactional

On the **service layer**, where a "business operation" is defined. Not on controllers (mixes HTTP with data concerns and, with open-in-view, blurs boundaries) and usually not on repositories (they are one statement each; Spring Data already makes them transactional). Prefer annotating the **class** methods rather than interfaces.

### Propagation: what if a transactional method calls another?

`propagation` answers: *"is there already a transaction when I start?"*

| Propagation | If a tx exists | If none exists |
|---|---|---|
| `REQUIRED` (default) | Join it | Start a new one |
| `REQUIRES_NEW` | **Suspend** it, run in a brand new tx | Start a new one |
| `SUPPORTS` | Join it | Run without a tx |
| `NOT_SUPPORTED` | Suspend it, run without a tx | Run without a tx |
| `MANDATORY` | Join it | Throw `IllegalTransactionStateException` |
| `NEVER` | Throw an exception | Run without a tx |
| `NESTED` | Run in a **savepoint** inside it | Start a new one |

Typical scenarios:

```java
@Transactional                                   // REQUIRED
public void placeOrder(Order o) {
    orderRepo.save(o);
    auditService.log("order placed");            // @Transactional(REQUIRES_NEW)
    mailService.sendReceipt(o);                  // maybe NOT_SUPPORTED
}
```

- With `REQUIRED` for `auditService.log`, a rollback of `placeOrder` also removes the audit row.
- With `REQUIRES_NEW`, the audit row is committed **independently**, so it survives even if the order later rolls back (and a failure in the audit does not force the order to roll back, if you catch it).
- `NESTED` rolls back only to the savepoint if the inner part fails, while the outer transaction continues. It needs JDBC savepoint support.

### Isolation: what do concurrent transactions see?

Without isolation, transaction A could read what B has written but not committed. Problems, simplest to subtlest:

| Phenomenon | What happens |
|---|---|
| **Dirty read** | You read another tx's uncommitted change; it then rolls back |
| **Non-repeatable read** | You read a row twice; another tx committed a change in between, so you get different values |
| **Phantom read** | You run a query twice; another tx inserted a matching row, so the second run returns more rows |

| Level | Dirty read | Non-repeatable | Phantom |
|---|---|---|---|
| `READ_UNCOMMITTED` | possible | possible | possible |
| `READ_COMMITTED` | no | possible | possible |
| `REPEATABLE_READ` | no | no | possible (standard) |
| `SERIALIZABLE` | no | no | no |

**PostgreSQL specifics**: the default is `READ_COMMITTED`. `READ_UNCOMMITTED` behaves exactly like `READ_COMMITTED` (Postgres **never** allows dirty reads). Its `REPEATABLE_READ` is snapshot isolation, which also prevents phantoms, but may abort your transaction with `could not serialize access due to concurrent update`, which you must retry. `SERIALIZABLE` can abort with `could not serialize access due to read/write dependencies among transactions`.

```java
@Transactional(isolation = Isolation.REPEATABLE_READ)
public Report buildReport() { ... }
```

Most apps stay with the default and use locks or atomic updates for hot spots (next topic).

### readOnly, timeout

```java
@Transactional(readOnly = true, timeout = 5)    // timeout in seconds
public List<Order> search(String q) { ... }
```

`readOnly = true` is an optimisation hint: Hibernate skips dirty checking and flushing, and the driver may mark the connection read-only. `timeout` makes Spring mark the transaction to fail if it takes longer than 5 seconds.

### Rollback rules

By default Spring rolls back for **`RuntimeException` and `Error` only**. Checked exceptions **commit**.

```java
@Transactional(rollbackFor = Exception.class)             // also roll back checked ones
@Transactional(noRollbackFor = DuplicateWarning.class)    // do NOT roll back for this runtime one
```

### Programmatic: TransactionTemplate

When you need a transaction around a few lines (or from a lambda/scheduler), without a proxy:

```java
@Service
public class ImportService {
    private final TransactionTemplate tx;

    public ImportService(PlatformTransactionManager tm) {
        this.tx = new TransactionTemplate(tm);
    }

    public void run() {
        Long count = tx.execute(status -> {
            // work in a transaction
            if (somethingWrong()) status.setRollbackOnly();
            return repo.count();
        });
    }
}
```

`tx.executeWithoutResult(status -> ...)` is the `void` version. Because it is plain method calls, there is **no self-invocation problem**.

### Commit time is when SQL really runs

Hibernate queues changes and flushes at commit (or before queries). So the line `repo.save(x)` does not mean the SQL has run, and a constraint violation (`duplicate key`, FK, `NOT NULL`) usually surfaces **at commit**, as a `DataIntegrityViolationException` thrown from the proxy *after* your method body finished. Use `repo.saveAndFlush(x)` or `em.flush()` when you must detect it inside the method.

### Reacting to commit: @TransactionalEventListener

```java
@Component
class ReceiptMailer {
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void onOrderPlaced(OrderPlaced event) {
        mail.send(event.email());     // only runs if the order really committed
    }
}
```

Publish the event inside the transactional method with `ApplicationEventPublisher`. If the transaction rolls back, the listener never runs. That is the safe way to send emails or messages only for committed data.

## Edge cases & gotchas

### The self-invocation trap

```java
@Service
public class OrderService {

    public void placeAll(List<Order> orders) {
        for (Order o : orders) {
            placeOne(o);                      // ❌ this.placeOne(...): bypasses the proxy
        }
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void placeOne(Order o) { ... }
}
```

The `@Transactional` on `placeOne` does **nothing** here. The proxy only intercepts calls coming **from outside** the bean. A call through `this` goes straight to the real object. The result: no transaction (if `placeAll` has none) or no `REQUIRES_NEW`.

Fixes: move `placeOne` into **another bean** and inject it (cleanest); or inject a self-reference (`@Lazy`); or use `TransactionTemplate` inside the method.

:::edge Surprise
Annotated, public, in a Spring bean, and still not transactional. The cause is almost always "called from the same class".
:::

### Silently ignored annotations

`@Transactional` is **ignored** when:

- the method is `private` (the proxy cannot override it),
- the method or class is `final` (a CGLIB proxy cannot subclass or override it),
- the object is created with `new` instead of being a Spring bean,
- the method is called on `this` (above),
- it sits on an interface method but you use class-based proxies in a way Spring does not detect (Boot uses class-based proxies by default, so annotate the **class**).

Spring 6 also allows `protected` and package-private methods on class-based proxies, but `public` remains the clear choice. No error is shown, which is why it bites.

### Checked exceptions do not roll back

```java
@Transactional
public void register(User u) throws IOException {
    userRepo.save(u);
    sendWelcomeFile(u);        // throws IOException (checked)
}
```

The `IOException` propagates to the caller, but the user row is **committed**. Partial data. Fix: `@Transactional(rollbackFor = Exception.class)`, or wrap in an unchecked exception.

### Swallowing the exception

```java
@Transactional
public void process() {
    try {
        repo.save(bad);
        repo.flush();
    } catch (DataIntegrityViolationException e) {
        log.warn("ignored", e);      // ❌ proxy never sees an exception, so it commits
    }
    repo.save(other);
}
```

If you catch it and return normally, the proxy commits. Worse, after a persistence exception the Hibernate session may be in an inconsistent state. Rethrow, or isolate the risky part in a `REQUIRES_NEW` method in another bean.

### UnexpectedRollbackException

```java
@Transactional                       // outer
public void outer() {
    try {
        inner.doWork();              // inner is @Transactional (REQUIRED) and throws
    } catch (RuntimeException e) {
        // outer "handles" it and continues
    }
}   // commit attempt...
```

```output
org.springframework.transaction.UnexpectedRollbackException: Transaction silently rolled back because it has been marked as rollback-only
```

Inner and outer share **one** physical transaction. When `inner` threw through its proxy, it marked the shared transaction as rollback-only. The outer commit then fails. Fix: use `REQUIRES_NEW` (or `NESTED`) for `inner` if its failure should be survivable, or let the exception propagate.

### REQUIRES_NEW needs a second connection

The outer transaction holds connection #1; `REQUIRES_NEW` borrows connection #2 while #1 is suspended but still held. With a pool of 10 and 10 concurrent requests each in the outer tx, all 10 connections are taken and each thread waits for an 11th: a **pool deadlock** until `Connection is not available, request timed out after 30000ms`. Keep pools bigger than concurrent nesting depth, or avoid `REQUIRES_NEW` in hot paths.

### Threads: @Async and parallel streams

The transaction (and its connection) is bound to the **current thread**. A method annotated `@Async`, a `CompletableFuture.supplyAsync`, or a parallel stream runs on another thread with **no** transaction, and entities loaded earlier are not managed there. Pass ids, and start a transaction in the new thread's method.

### Long transactions: remote calls and sleeps

```java
@Transactional
public void checkout(Order o) {
    orderRepo.save(o);
    paymentGateway.charge(o);     // 💥 HTTP call, may take 20 seconds
}
```

The connection (and any row locks) stay held during the HTTP call. Under load the pool empties. Also you cannot roll back an HTTP call. Do remote work **outside** the transaction, or use an outbox/event pattern.

### LazyInitializationException after the transaction ends

A transactional method returns an entity; the controller touches a lazy field: `LazyInitializationException: ... could not initialize proxy - no Session`. Fetch inside the method (join fetch/DTO). Open-in-view hides this by stretching the session across the request, with its own costs.

### Modifying returned entities afterwards

Once the method returns, the transaction is over and the entity is detached. Changes afterwards are not saved. Conversely, mutating an entity *inside* the transaction saves it even without `save()`. Be deliberate about where the boundary is.

### readOnly and writes

`readOnly = true` does not make writes impossible by itself. Hibernate stops flushing entity changes (they silently vanish), while a native or JDBC write may succeed or fail depending on driver and database. Do not write inside read-only methods.

### Non-JDBC resources do not join your transaction

MongoDB, Redis, Kafka, e-mail, files: the JPA transaction does not cover them. If you `save` to PostgreSQL and then publish to Kafka and the commit fails (or the reverse), they disagree. Options: publish after commit (`AFTER_COMMIT`), the **transactional outbox** pattern (write the event into a DB table in the same transaction and let a poller publish it), or a saga for multi-service workflows. Spring's old `ChainedTransactionManager` only imitated this and is deprecated.

### AFTER_COMMIT listeners cannot write

In an `AFTER_COMMIT` listener the original transaction has already committed, and Spring does not start a new one for the listener's repository calls, so writes may never be committed. Annotate the listener (or what it calls) with `@Transactional(propagation = REQUIRES_NEW)`.

### NESTED needs savepoints

`Propagation.NESTED` relies on JDBC savepoints. It works with `JpaTransactionManager` over Hibernate/JDBC, but a rollback to the savepoint does **not** reset the entities in the persistence context; they may now disagree with the database. Many teams prefer `REQUIRES_NEW` for clear semantics.

### Multiple transaction managers

With two datasources you have two managers. `@Transactional` uses the primary one unless you name it: `@Transactional("ordersTransactionManager")`. Picking the wrong one means your changes are not in the transaction at all.

### Timeouts only apply between statements

`timeout = 5` is checked when Spring begins a statement. A single 30-second query keeps running; the check happens afterwards. Set a database `statement_timeout` or JDBC query timeout for hard limits.

### Tests hide commit-time bugs

`@DataJpaTest` and `@Transactional` test methods roll back at the end by default. Nothing is committed, so flush-time constraint errors, `@TransactionalEventListener(AFTER_COMMIT)` handlers and lazy-loading problems may never show up. For such tests, call `flush()` + `clear()`, or use `@Commit` / a non-transactional test with real cleanup. Test with PostgreSQL via Testcontainers, not only H2.

### Distributed transactions

Two-phase commit (JTA/XA) across services is slow and fragile. In microservices prefer eventual consistency with the **saga** pattern: each service commits locally and publishes events; failures trigger compensating actions (cancel the order, refund).

## Recap

- A transaction makes several changes all-or-nothing (ACID). `@Transactional` begins before the method, commits on normal return, rolls back on `RuntimeException`/`Error`.
- It works through a **proxy**, so calls from the same class, `private`/`final` methods and non-beans are not transactional.
- Checked exceptions commit unless you set `rollbackFor`. Swallowing an exception also commits.
- `REQUIRED` joins the existing transaction; an inner failure marks the whole thing rollback-only (`UnexpectedRollbackException`). `REQUIRES_NEW` runs separately but needs another connection.
- PostgreSQL defaults to `READ_COMMITTED` and never allows dirty reads; stricter levels require retrying serialization failures.
- Keep transactions short: no remote calls, no sleeping. Put them on the service layer.
- Transactions are thread-bound and cover only the one resource (the database), not Kafka, Redis or HTTP.

## Check yourself

:::qa `placeAll()` calls `this.placeOne()` annotated `REQUIRES_NEW`. Does a new transaction start?
No. Self-invocation bypasses the Spring proxy, so the annotation is not applied. Move `placeOne` to another bean (or use `TransactionTemplate`).
:::

:::qa A `@Transactional` method saves a user and then throws `IOException`. Is the user saved?
Yes, it is committed. Spring rolls back only for `RuntimeException` and `Error` by default. Use `rollbackFor = Exception.class` to include checked exceptions.
:::

:::qa An inner `@Transactional` method throws, the outer catches it and finishes normally. What happens at the outer commit?
`UnexpectedRollbackException: Transaction silently rolled back because it has been marked as rollback-only`, because both methods share one physical transaction that the inner proxy marked rollback-only. Use `REQUIRES_NEW` if the inner work must fail independently.
:::

:::qa Why can a `REQUIRES_NEW` call cause a connection pool deadlock?
The outer transaction keeps its connection while the inner one takes a second. If all connections are held by outer transactions waiting for a second one, nobody can proceed until the pool timeout.
:::

:::qa A unique-constraint violation on `repo.save(x)` appears to be thrown by the caller of your service method rather than inside it. Why?
`save` only queues the insert; Hibernate flushes at commit, which happens in the proxy after the method returns. Call `saveAndFlush`/`flush()` if you need the error inside the method.
:::
