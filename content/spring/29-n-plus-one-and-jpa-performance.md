---
title: N+1 Queries & JPA Performance
summary: Spot and fix the N+1 problem, then tune fetching, batching, indexes, caching and pagination so your app survives real data.
level: advanced
---

## Why do we need this?

Your new "list orders" page works great in development with 10 rows. You ship it. A month later it has 10,000 orders and the page takes 40 seconds and the database CPU is at 100%. Nothing in the Java code looks wrong. You just wrote:

```java
List<Order> orders = orderRepo.findAll();
for (Order o : orders) {
    System.out.println(o.getCustomer().getName());   // looks innocent
}
```

JPA **hides the SQL**. That is wonderful for productivity and terrible for noticing slow patterns. This loop quietly runs **1 query for the orders plus 1 query per order for its customer**: with 10,000 orders, that is 10,001 queries, each paying a network round trip. This is the **N+1 problem**, the most common JPA performance bug.

It is only one of many. Others: loading whole entities when you need two columns, inserting rows one at a time, missing indexes, holding database connections while rendering JSON. This topic is a toolbox for finding these problems and fixing them, in the order you should reach for the tools: *measure first, then fix the biggest cost*.

:::why
JPA makes slow SQL invisible, and data grows. Knowing how to see the queries and which fix applies keeps pages fast at 10,000 rows, not just at 10.
:::

## The idea in plain words

Picture a waiter taking orders for a table of 10. The **N+1 way**: walk to the kitchen once to ask "who is at table 3?", then walk back and forth **ten more times**, once per guest, to ask each one's drink. The **efficient way**: one trip with a list, "give me the drinks for everyone at table 3".

The cost is not the amount of data, it is the **number of round trips**. Each query has fixed overhead (network, parsing, planning) of maybe 0.5 to 2 ms. A thousand tiny queries easily beat one big query in slowness.

```text
N+1:     [orders] -> [customer 1] [customer 2] [customer 3] ... [customer N]
fixed:   [orders JOIN customers]            (1 query)
batched: [orders] -> [customers WHERE id IN (...50 ids...)] x (N/50)
```

Three levers cover most cases:

1. **Fetch smarter**: load related data in the same or in batched queries.
2. **Fetch less**: select only the columns you need (DTOs), only the rows you need (paging).
3. **Write smarter and index right**: batch inserts, bulk updates, indexes for your `WHERE`/`ORDER BY`.

## How it works

### N+1 shown in the SQL log

Entities: `Order` has `@ManyToOne(fetch = LAZY) Customer customer`. Run the loop above with 3 orders and the log shows:

```output
select o1_0.id,o1_0.customer_id,o1_0.total from orders o1_0
select c1_0.id,c1_0.name from customers c1_0 where c1_0.id=?
select c1_0.id,c1_0.name from customers c1_0 where c1_0.id=?
select c1_0.id,c1_0.name from customers c1_0 where c1_0.id=?
```

1 query for the list, then one for each distinct customer (the persistence context reuses a customer it already loaded, so two orders of the same customer cost one query). The same thing happens with collections: `customer.getOrders()` inside a loop of customers is N+1.

### How to detect it

**1. SQL logging** (development):

```yaml
logging:
  level:
    org.hibernate.SQL: debug
    org.hibernate.orm.jdbc.bind: trace     # parameter values
spring:
  jpa:
    properties:
      hibernate:
        format_sql: true
        generate_statistics: true          # prints a summary per session
```

With `generate_statistics` and `logging.level.org.hibernate.stat=debug`, Hibernate logs "executed N JDBC statements" at the end of each session. A page that reports 4,000 statements is your culprit.

**2. Proxy tools**: `datasource-proxy` or `p6spy` wrap the `DataSource` and log or count every statement, independent of JPA.

**3. A test that fails on N+1**: Hibernate's statistics make query counts assertable.

```java title="OrderQueryCountTest.java"
@DataJpaTest
class OrderQueryCountTest {
    @Autowired OrderRepository repo;
    @Autowired EntityManagerFactory emf;

    @Test
    void listingOrdersUsesOneQuery() {
        Statistics stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true);
        stats.clear();

        repo.findAllWithCustomer().forEach(o -> o.getCustomer().getName());

        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
    }
}
```

Put one such test on every hot endpoint, and N+1 regressions can no longer sneak in.

### Fix 1: JOIN FETCH

```java
@Query("select o from Order o join fetch o.customer")
List<Order> findAllWithCustomer();
```

One SQL join, customers come along. Use `left join fetch` if the association can be null.

### Fix 2: @EntityGraph

```java
@EntityGraph(attributePaths = {"customer"})
List<Order> findByStatus(Status status);       // works on derived queries too
```

Same effect without writing JPQL, and it composes with derived names and `Pageable`.

### Fix 3: batch fetching

Instead of one query per lazy load, load many at once:

```java
@OneToMany(mappedBy = "customer")
@BatchSize(size = 50)
private List<Order> orders;
```

or globally:

```properties
spring.jpa.properties.hibernate.default_batch_fetch_size=50
```

Now touching `orders` of the first customer loads orders for up to **50 customers at once** with `where customer_id in (?, ?, ... )`. N+1 becomes `1 + N/50`. It is a gentle global safety net and works with pagination. A third option, `@Fetch(FetchMode.SUBSELECT)`, loads all collections of all customers from the original query in one extra `where customer_id in (select ...)`.

### Fix 4: DTO projections (fetch less)

```java
public record OrderRow(Long id, BigDecimal total, String customerName) {}

@Query("""
       select new com.example.OrderRow(o.id, o.total, c.name)
       from Order o join o.customer c
       where o.status = :s
       """)
List<OrderRow> rows(@Param("s") Status status);
```

SQL: `select o.id, o.total, c.name from orders o join customers c ...`. No entities, no persistence-context bookkeeping, no dirty checking, no lazy surprises. The best choice for read-only screens and reports. The trade-off: DTO rows are flat and cannot be lazily extended; if you need more fields later you change the query.

### Fix 5: pagination done right

```java
// step 1: page the parent ids only (cheap and correct)
@Query("select o.id from Order o where o.status = :s order by o.createdAt desc")
List<Long> pageIds(@Param("s") Status s, Pageable p);

// step 2: fetch the entities and their collection for just those ids
@Query("select distinct o from Order o left join fetch o.items where o.id in :ids")
List<Order> withItems(@Param("ids") List<Long> ids);
```

Two queries, SQL-level `LIMIT`, no in-memory paging. **Keyset (seek) pagination** is better for deep pages:

```sql
select * from orders
where (created_at, id) < (:lastCreatedAt, :lastId)
order by created_at desc, id desc
limit 20;
```

`OFFSET 100000` makes the database read and discard 100,000 rows; keyset jumps straight to the right place using an index. Spring Data 3.1+ supports this through `ScrollPosition` and `Window<T>` return types.

### Read-only work

```java
@Transactional(readOnly = true)
public List<Order> report() { ... }
```

For Hibernate this sets flush mode to `MANUAL` and skips snapshot/dirty-checking work, saving memory and CPU. Per query you can also hint `HINT_READ_ONLY`:

```java
@QueryHints(@QueryHint(name = HibernateHints.HINT_READ_ONLY, value = "true"))
List<Order> findByStatus(Status s);
```

### Writing efficiently: JDBC batching

```properties
spring.jpa.properties.hibernate.jdbc.batch_size=50
spring.jpa.properties.hibernate.order_inserts=true
spring.jpa.properties.hibernate.order_updates=true
```

and for PostgreSQL add `reWriteBatchedInserts=true` on the JDBC URL. Hibernate then sends 50 inserts per round trip. This **only works with `SEQUENCE` ids**, not `IDENTITY`.

Changing many rows by one rule? Use a bulk statement instead of loading entities:

```java
@Modifying
@Query("update Order o set o.status = 'ARCHIVED' where o.createdAt < :cutoff")
int archiveOld(@Param("cutoff") Instant cutoff);
```

### Big loops: flush and clear

```java
@Transactional
public void importAll(List<Row> rows) {
    int i = 0;
    for (Row r : rows) {
        em.persist(toEntity(r));
        if (++i % 50 == 0) {      // same as batch_size
            em.flush();           // send the batch
            em.clear();           // forget them, free memory
        }
    }
}
```

Every managed entity stays in the persistence context until the transaction ends. Without `clear()`, importing a million rows grows memory (and dirty checking time) until `OutOfMemoryError`.

### Streaming large results

```java
@QueryHints(@QueryHint(name = HibernateHints.HINT_FETCH_SIZE, value = "500"))
@Query("select o from Order o")
Stream<Order> streamAll();

@Transactional(readOnly = true)
public void export() {
    try (Stream<Order> s = repo.streamAll()) {
        s.forEach(this::write);
        // consider em.detach(o) for each to keep memory flat
    }
}
```

The stream **must be consumed inside the transaction** and closed. On PostgreSQL the fetch size only works when auto-commit is off, which a transaction guarantees.

### Indexing basics

Queries are only as fast as their indexes.

```sql
-- PostgreSQL does NOT create indexes for foreign keys automatically
create index idx_orders_customer_id on orders (customer_id);

-- composite: equality columns first, then the range/sort column
create index idx_orders_status_created on orders (status, created_at desc);

explain (analyze, buffers) select * from orders where status = 'NEW' order by created_at desc limit 20;
```

Read `EXPLAIN ANALYZE`: `Seq Scan` on a big table with a selective filter means a missing index; `Index Scan`/`Index Only Scan` is good. A composite index `(a, b)` serves `where a = ?` and `where a = ? and b = ?`, but **not** `where b = ?` alone (leftmost-prefix rule). In entities you can declare `@Table(indexes = @Index(columnList = "customer_id"))`, but real schema changes belong in migrations.

### Caching

- **First-level cache**: always on, per persistence context. Not shared between requests.
- **Second-level cache** (Hibernate): shared across sessions for entities marked `@Cacheable` plus a provider (Caffeine/Ehcache/Infinispan via JCache). Good for rarely-changing reference data (countries, currencies).
- **Query cache**: caches *result id lists* of queries; invalidated whenever the table changes. Rarely worth it.
- **Spring Cache** (`@Cacheable("products")`) above the service/repository: simple, explicit, and works with Redis. Remember to `@CacheEvict` on writes.

Cache only after measuring; a cache adds a second source of truth to keep correct.

### Open Session In View (OSIV) cost

With `spring.jpa.open-in-view=true` (the default), a database connection is held from the moment the request starts until the response is written, including JSON serialization. A slow client or a lazily serialized entity graph keeps connections busy, and every lazy access during rendering is a hidden query. Set `spring.jpa.open-in-view=false`, load what you need in the service, and return DTOs.

## Edge cases & gotchas

### EAGER does not fix N+1, it moves it

```java
@ManyToOne(fetch = FetchType.EAGER)    // ❌ "fix"
private Customer customer;
```

`findAll()` still runs 1 + N queries: JPQL does not apply the eager join, so Hibernate loads the customers right after the main query. Worse, now **every** query involving `Order` pays for customers, even where you do not need them. Keep `LAZY` and fetch explicitly.

### JOIN FETCH plus Pageable

```output
HHH90003004: firstResult/maxResults specified with collection fetch; applying in memory
```

(Old versions: `HHH000104`.) The `LIMIT` cannot be applied to a join that multiplies parent rows, so Hibernate fetches **all** matching rows and cuts the page in memory. On a large table this is slow and risks an out-of-memory error. This warning in your log is a bug to fix with the two-query pattern or `@BatchSize`. (Fetching a *to-one* association with paging is fine.)

### Two collections at once

`join fetch o.items join fetch o.payments` throws `MultipleBagFetchException` for `List`s. If you convert them to `Set`s, the query "works" but returns the **cartesian product** (10 items x 10 payments = 100 rows per order), exploding rows and memory. Fetch one collection per query.

### DISTINCT with join fetch in Hibernate 6

In Hibernate 5 you needed `select distinct o ... join fetch o.items` to avoid duplicate `Order` instances (one per item). **Hibernate 6 deduplicates root entities automatically**, so `distinct` is no longer required for that. Adding it still sends `SELECT DISTINCT` to the database, which can cost a sort; omit it unless you need it. (Old code that still has it is harmless.)

### @BatchSize pitfalls

It only reduces the number of queries to `N/size`; it does not remove them. The `IN` list sizes vary, producing different SQL texts and plans. Enable `hibernate.query.in_clause_parameter_padding=true` so list sizes are padded to powers of two (1, 2, 4, 8...), improving the statement/plan cache hit rate. Choose a size like 20 to 100.

### @EntityGraph on derived queries and paging

`@EntityGraph(attributePaths = "items")` on a method with `Pageable` has the same in-memory pagination problem when `items` is a collection. For to-one associations it is fine.

### saveAll is not a batch

```java
repo.saveAll(thousandEntities);
```

Without `hibernate.jdbc.batch_size` this runs a thousand separate inserts; with `IDENTITY` ids it does even with the property set. Also note `saveAll` on entities that are "not new" (assigned ids, no `@Version`) runs a SELECT before each insert. Check the log.

### findAll() in a big transaction

`@Transactional` + `findAll()` over 1M rows loads all of them into the persistence context (memory, then slow flush-time dirty checking over every entity). Stream, page or use projections, and call `clear()` periodically in loops.

### readOnly = true is a hint, not a lock

`@Transactional(readOnly = true)` makes Hibernate skip dirty-checking flushes and tells the JDBC driver the connection is read-only. What the *database* does depends on the driver: the PostgreSQL driver sends a read-only transaction by default, so a native `insert` inside fails with `cannot execute INSERT in a read-only transaction`, while other databases may allow it. Do not use `readOnly` as a security mechanism, and do not expect entity changes to be saved from inside one (they will silently not be flushed).

### count(*) is slow on big PostgreSQL tables

Because of MVCC, PostgreSQL must scan to count rows; `Page<T>` triggers a count on every request. Options: use `Slice`, cap the count (`select count(*) from (select 1 ... limit 10001) t`), or use an estimate from `pg_class.reltuples` for "about 1.2M results".

### LIKE '%x%' cannot use a B-tree index

`where name like '%smith%'` scans the whole table. Prefix searches (`'smith%'`) can use an index (with the right operator class or collation). For contains-search use the `pg_trgm` extension with a GIN index, or full-text search.

### Functions on indexed columns

`where lower(email) = ?` ignores a plain index on `email`. Create a functional index: `create index idx_users_lower_email on users (lower(email));` and keep the query shape identical. The same applies to `IgnoreCase` derived queries and `cast`/date functions.

### LIMIT without ORDER BY

`setMaxResults(10)` without `order by` returns *any* 10 rows, and which ones can change between runs. This breaks paging (duplicates and skips between pages). Always order by a **unique** key (add `id` as a tiebreaker).

### Lazy @OneToOne

An inverse-side `@OneToOne` cannot be lazy (Hibernate must query to know if it is null), so listing 100 users triggers 100 extra queries for their profiles. Make the owner the side you load, or fetch with a join, or query the profile separately.

### N+1 from toString and Jackson

Logging an entity (`log.info("order {}", order)`) with a Lombok `toString` that includes associations loads them. Returning entities from a controller with OSIV on makes Jackson walk lazy proxies and fire N+1 queries *during JSON rendering*, outside any service-level optimisation. Return DTOs.

### Cache invalidation correctness

A second-level or Spring cache serves stale data if something updates the table behind its back: a bulk JPQL update, native SQL, another service, a manual DB fix. Hibernate's cache is evicted for bulk JPQL on the affected entity, but not for another application. Set sensible TTLs and avoid caching data that must be strictly current (balances, stock).

### Optimizing too early

Do not sprinkle `join fetch` and indexes everywhere from day one. Write clear code, turn on the SQL log and a query-count test for important endpoints, and fix what the numbers show. Without measurement you can slow things down (for example fetch joins of collections that are rarely used).

## Recap

- N+1 means one query for the list plus one per row for a lazy association. It hides in loops, templates, `toString` and JSON serialization.
- Detect with the SQL log, Hibernate statistics, `datasource-proxy`/`p6spy`, and a query-count test.
- Fix with `JOIN FETCH`, `@EntityGraph`, `@BatchSize` / `default_batch_fetch_size`, or DTO projections. EAGER is not a fix.
- Never combine collection fetch with paging; use the two-query approach. Fetch one collection per query.
- Batch writes need `SEQUENCE` ids and `jdbc.batch_size`; use bulk updates; `flush()` and `clear()` in big loops.
- Index foreign keys and filter/sort columns; read `EXPLAIN ANALYZE`; beware `%x%`, functions on columns and slow `count(*)`.
- Turn off open-in-view, return DTOs, and add caches only after measuring.

## Check yourself

:::qa A page lists 200 orders and shows each customer's name. The log shows 201 selects. What is this and what are two fixes?
It is the N+1 problem: 1 query for the orders plus 1 per customer. Fix with `join fetch o.customer` (or `@EntityGraph`) for a single join query, or with `@BatchSize`/`default_batch_fetch_size` to load customers in batches; a DTO projection also works.
:::

:::qa Why does `join fetch` of a collection together with `Pageable` log "applying in memory"?
The join multiplies parent rows, so SQL `LIMIT` cannot be used per parent. Hibernate loads everything and paginates in Java. Solve with a two-step query (page ids first, then fetch by `in :ids`) or batch fetching.
:::

:::qa Why is setting `@ManyToOne(fetch = EAGER)` not a cure for N+1?
JPQL queries ignore the eager join and load the association with extra queries anyway, so the N+1 remains. It also makes every use of the entity load the association even when not needed.
:::

:::qa You import 500,000 rows with `saveAll` in one transaction and the app slows down and runs out of memory. What do you change?
Use `SEQUENCE` ids and enable `hibernate.jdbc.batch_size` (with `order_inserts`) to batch inserts, and `flush()` plus `clear()` every batch size to keep the persistence context small. Consider chunking into several transactions or using JDBC `COPY` for huge loads.
:::

:::qa Does `where lower(email) = ?` use an index on `email`? What do you do?
No, a function on the column defeats a plain index. Create a functional index on `lower(email)` (or store a normalised column) and keep the query identical to the index expression.
:::
