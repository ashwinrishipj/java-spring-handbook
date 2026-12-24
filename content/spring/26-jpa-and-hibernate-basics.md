---
title: JPA & Hibernate Basics
summary: Map Java objects to database tables, understand the persistence context and dirty checking, and avoid the classic entity traps.
level: intermediate
---

## Why do we need this?

Your Java code thinks in **objects**: a `User` has a `name`, and an `Order` *points to* a `User`. Your database thinks in **tables**: rows, columns and foreign keys. These two worlds do not line up. This gap is called the **object-relational impedance mismatch**. Without help you write this over and over:

```java
// ❌ bad: hand-written mapping, for every table, forever
User u = jdbc.queryForObject("select id, name, email, created_at from users where id = ?",
    (rs, i) -> {
        User x = new User();
        x.setId(rs.getLong("id"));
        x.setName(rs.getString("name"));
        x.setEmail(rs.getString("email"));
        x.setCreatedAt(rs.getObject("created_at", OffsetDateTime.class));
        return x;
    }, 42L);

jdbc.update("update users set name = ?, email = ? where id = ?", ...);  // and again for update
```

Add a 5-column change and you edit the SELECT, the INSERT, the UPDATE and the mapper. Add relationships and it explodes.

**JPA** lets you describe the mapping once with annotations on the class. You then work with plain objects, and the framework writes the SQL. You say "load user 42" and "change the name", not `SELECT` and `UPDATE`.

:::why
JPA bridges objects and tables: you annotate your classes once and the provider (Hibernate) generates the SQL, tracks changes and loads data for you.
:::

## The idea in plain words

Three names get mixed up constantly, so let us untangle them:

```text
  Spring Data JPA   <- convenience layer: repositories, derived queries (next topic)
        |
       JPA          <- the SPECIFICATION: annotations + EntityManager (jakarta.persistence.*)
        |
    Hibernate       <- the IMPLEMENTATION that actually does the work
        |
      JDBC          <- talks to PostgreSQL
```

- **JPA** is like the rules of a language: "an entity is a class with `@Entity`". It is only interfaces and annotations.
- **Hibernate** is the engine that implements those rules. (Others exist, such as EclipseLink, but Boot uses Hibernate.)
- **Spring Data JPA** sits on top and saves you from even writing DAO classes.

The most important mental model is the **persistence context**. Imagine a desk. When you load a `User` from the database, Hibernate puts a copy of it on its desk (the persistence context) and **remembers what it looked like**. At the end of your transaction, Hibernate compares every object on the desk to the remembered copy, and writes `UPDATE` for the ones that changed. You never call "update". You just change the object. This is called **dirty checking**, and it is both the magic and the source of most surprises.

## How it works

### Setup in Spring Boot

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-jpa</artifactId>
</dependency>
<dependency>
  <groupId>org.postgresql</groupId>
  <artifactId>postgresql</artifactId>
  <scope>runtime</scope>
</dependency>
```

```yaml title="application.yml"
spring:
  datasource:
    url: jdbc:postgresql://localhost:5432/shop
    username: app
    password: ${DB_PASSWORD}
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
    properties:
      hibernate:
        format_sql: true
logging:
  level:
    org.hibernate.SQL: debug
    org.hibernate.orm.jdbc.bind: trace   # shows bound parameter values
```

(`jakarta.persistence.*` is the package in Boot 3. Older tutorials with `javax.persistence` are Boot 2.)

### A first entity

```java title="Product.java"
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "products")
public class Product {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String name;

    @Column(nullable = false, precision = 10, scale = 2)
    private BigDecimal price;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.DRAFT;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    @Transient
    private String displayLabel;           // not stored

    protected Product() {}                 // required by JPA; protected is fine

    public Product(String name, BigDecimal price) {
        this.name = name;
        this.price = price;
    }

    public enum Status { DRAFT, ACTIVE, ARCHIVED }

    // getters, setters for name/price/status ...
    public Long getId() { return id; }
}
```

Line by line: `@Entity` says "this class is mapped". `@Id` marks the primary key (every entity must have one). `@Column` tunes the column. The no-arg constructor exists because Hibernate creates objects by reflection when it loads rows.

### Naming strategy

Boot configures `CamelCaseToUnderscoresNamingStrategy`, so field `createdAt` becomes column `created_at` and class `OrderItem` becomes table `order_item` even without `@Table`/`@Column`. Use explicit names when you want to be sure.

### Id generation strategies

| Strategy | How the id is made | Notes on PostgreSQL |
|---|---|---|
| `IDENTITY` | DB column `generated by default as identity` | Simple. Insert runs **immediately** on `persist` and **disables JDBC batching** |
| `SEQUENCE` | Hibernate asks a DB sequence | **Best for Postgres.** Allows batching and pooled ids |
| `UUID` | Java generates a UUID | No DB round trip; random UUIDs scatter index inserts |
| `AUTO` | Provider chooses | For `Long` in Hibernate 6: a sequence named `<entity>_seq` |

A good sequence setup:

```java
@Id
@GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "product_seq")
@SequenceGenerator(name = "product_seq", sequenceName = "product_seq", allocationSize = 50)
private Long id;
```

With `allocationSize = 50`, Hibernate fetches one sequence value and hands out 50 ids from memory before asking again. The DB sequence must then be `INCREMENT BY 50`. That is the cause of a classic mismatch (see gotchas).

### Mapping common types

| Java type | Mapping advice |
|---|---|
| `String` | `varchar(255)` by default; set `length` |
| `enum` | `@Enumerated(EnumType.STRING)` always |
| `LocalDate`, `LocalDateTime`, `Instant`, `OffsetDateTime` | Supported directly. No `@Temporal` needed |
| `java.util.Date` / `Calendar` | Needs `@Temporal(TemporalType.TIMESTAMP)`; avoid them |
| `BigDecimal` | Use for money; set `precision` and `scale` |
| `UUID` | Native `uuid` column on Postgres |
| big text | `@Column(columnDefinition = "text")` (be careful with `@Lob`) |
| `boolean` | `boolean` column |

### Embeddables

A group of fields that belong together but have no identity of their own:

```java
@Embeddable
public class Address {
    private String street;
    private String city;
    @Column(name = "postal_code") private String postalCode;
    protected Address() {}
    public Address(String street, String city, String postalCode) { /* ... */ }
}

@Entity
public class Customer {
    @Id @GeneratedValue private Long id;
    @Embedded private Address address;     // columns street, city, postal_code in customers
}
```

### ddl-auto: what Hibernate does to your schema

| Value | Behaviour | Use when |
|---|---|---|
| `none` | Does nothing | Production with migrations |
| `validate` | Checks entities match the schema, fails if not | Production/test with Flyway |
| `update` | Adds missing tables/columns, never removes | Quick local prototypes only |
| `create` | Drops and recreates at startup | Throwaway demos |
| `create-drop` | Like `create`, and drops at shutdown | Embedded test DBs |

:::warn
Boot's default is `create-drop` for an *embedded* database and `none` otherwise. In production use **Flyway or Liquibase** and `validate`.
:::

### Watching the SQL

With the logging settings above, saving a product prints something like:

```output
Hibernate:
    insert
    into
        products
        (created_at, name, price, status)
    values
        (?, ?, ?, ?)
```

and with `org.hibernate.orm.jdbc.bind=trace` you additionally see `binding parameter (1:TIMESTAMP_UTC) <- [...]`. Prefer `logging.level.org.hibernate.SQL=debug` over `spring.jpa.show-sql=true`, because the logger goes through your logging framework (and is easy to switch off).

### The persistence context and entity states

Every entity instance is in one of four states:

```text
   new(transient) --persist--> MANAGED --remove--> REMOVED
         ^                      |  ^                 |
         |                detach|  |merge            | flush -> DELETE
         |                      v  |
         +---- (GC) ------- DETACHED
```

- **New (transient)**: you did `new Product(...)`. Hibernate does not know it exists.
- **Managed**: on the desk. Changes are tracked. This is the state after `persist` or `find`.
- **Detached**: was managed, but the persistence context closed (transaction ended) or you called `detach/clear`. Changes are **not** tracked.
- **Removed**: scheduled for `DELETE` at flush.

The persistence context is also a **first-level cache**: asking for the same id twice in one transaction runs one SELECT and returns the *same Java object*.

### EntityManager basics

```java title="ProductService.java"
@Service
public class ProductService {

    @PersistenceContext
    private EntityManager em;

    @Transactional
    public Long create(String name, BigDecimal price) {
        Product p = new Product(name, price);
        em.persist(p);                  // new -> managed
        return p.getId();
    }

    @Transactional
    public void rename(Long id, String newName) {
        Product p = em.find(Product.class, id);   // SELECT, now managed
        p.setName(newName);                        // NO save() call...
    }                                              // ...UPDATE at commit (dirty checking)

    @Transactional
    public void delete(Long id) {
        Product ref = em.getReference(Product.class, id); // lazy proxy, no SELECT
        em.remove(ref);
    }
}
```

| Method | What it does |
|---|---|
| `persist(e)` | Make a **new** entity managed. Insert at flush (or immediately with IDENTITY) |
| `find(C, id)` | SELECT by id, returns `null` if absent |
| `getReference(C, id)` | Returns a lazy proxy without querying; throws on first access if missing |
| `merge(e)` | Copy state of a detached/new object onto a managed one, **returns the managed copy** |
| `remove(e)` | Schedule delete |
| `flush()` | Push pending SQL to the DB now (still inside the transaction) |
| `clear()` / `detach(e)` | Evict everything / one entity from the persistence context |
| `refresh(e)` | Reload state from the DB, overwriting in-memory changes |

### Flush: when does the SQL really run?

Hibernate **batches changes in memory** (the "action queue") and flushes them at: transaction **commit**; before a JPQL/HQL query that might touch the affected tables (flush mode `AUTO`, the default); or when you call `flush()`. That is why a constraint violation often shows up at *commit time*, far from the line that caused it.

### JPQL basics

JPQL queries **entities and fields**, not tables and columns:

```java
List<Product> list = em.createQuery(
        "select p from Product p where p.price > :min and p.status = :st order by p.name",
        Product.class)
    .setParameter("min", new BigDecimal("10.00"))
    .setParameter("st", Product.Status.ACTIVE)
    .setMaxResults(20)
    .getResultList();
```

Native SQL is available via `em.createNativeQuery(...)` for database-specific features. JPQL is portable and type-checked against your model; native SQL is escape-hatch power.

### Open Session In View (OSIV)

`spring.jpa.open-in-view` defaults to **true**. It keeps the `EntityManager` (and its database connection) open for the whole HTTP request, including JSON rendering, so lazy loading "works" in controllers. Boot even logs a warning at startup: `spring.jpa.open-in-view is enabled by default. Therefore, database queries may be performed during view rendering.` The costs: connections held longer (pool exhaustion), hidden queries in serialization. We recommend setting it to `false` and fetching what you need in the service.

### equals and hashCode

Entities live in `Set`s and `Map`s (for example in relationships), so `equals/hashCode` matter. The trap: id-based `hashCode` changes when the id is assigned on persist (see gotchas). A safe, widely used pattern:

```java
@Override
public boolean equals(Object o) {
    if (this == o) return true;
    if (!(o instanceof Product other)) return false;
    return id != null && id.equals(other.id);   // two unsaved objects are never equal
}

@Override
public int hashCode() {
    return getClass().hashCode();               // constant, so it never changes
}
```

(Use `instanceof`, not `getClass() ==`, because Hibernate proxies are *subclasses*.)

## Edge cases & gotchas

### Entities need a no-arg constructor and cannot be final

Hibernate instantiates entities by reflection, and creates **proxy subclasses** for lazy loading. So:

- No no-arg constructor gives `org.hibernate.InstantiationException: No default constructor for entity 'Product'`. It may be `protected` or package-private.
- A `final` class (or `final` methods) cannot be proxied, so laziness silently degrades.
- **Java records cannot be entities** (final, no setters, no no-arg constructor). Records *are* fine as DTOs and, in recent Hibernate versions, as `@Embeddable`.

### An entity without @Id

```output
org.hibernate.AnnotationException: No identifier specified for entity: com.example.Log
```

Every `@Entity` needs an `@Id` (or `@EmbeddedId`). A table without a primary key needs a surrogate id or a different approach.

### ddl-auto=update is not a migration tool

`update` only **adds**. It never drops or renames columns, never changes types or nullability reliably, and cannot fix data. Rename a field and you get a *new* empty column while the old one lingers. Dev and prod drift apart silently. Use migrations.

:::warn create and create-drop wipe your data
`ddl-auto=create` drops every mapped table at startup. People have lost production data by leaving the property from a demo profile. Keep it out of any shared profile.
:::

### The @Enumerated(ORDINAL) trap

```java
@Enumerated            // default is ORDINAL!
private Status status; // stores 0, 1, 2
```

If someone inserts a new value in the middle of the enum (`DRAFT, REVIEW, ACTIVE`), existing rows with `1` now mean `REVIEW` instead of `ACTIVE`. Data corrupts silently. **Always write `@Enumerated(EnumType.STRING)`.**

### IDENTITY disables batching and inserts immediately

With `IDENTITY` the database creates the id, so Hibernate must run the `INSERT` right at `persist()` to learn it. That blocks JDBC batching: saving 1000 rows means 1000 round trips. With `SEQUENCE`, Hibernate knows ids ahead of time and can batch (`hibernate.jdbc.batch_size=50`). It matters only for bulk writes, but it is easier to choose `SEQUENCE` from day one on PostgreSQL.

### AUTO changed meaning: "relation hibernate_sequence does not exist"

Hibernate 5 with `AUTO` used one shared table/sequence named `hibernate_sequence`. Hibernate 6 uses **one sequence per entity**, named `<entity>_seq`, with `allocationSize = 50`. Upgrading (or validating against an old schema) gives:

```output
ERROR: relation "hibernate_sequence" does not exist
```

or, with `validate`, `Schema-validation: missing sequence [product_seq]`. A different pain: your DB sequence has `INCREMENT BY 1` but Hibernate assumes 50, so ids overlap and you get duplicate key errors. Always make `allocationSize` match the sequence's `INCREMENT BY`, and be explicit with `@SequenceGenerator`.

### Dirty checking: changes persist without save()

```java
@Transactional
public void report(Long id) {
    Product p = em.find(Product.class, id);
    p.setName(p.getName().toUpperCase());   // "just formatting for display"
}   // commit -> UPDATE products set name=? where id=?
```

Any change to a managed entity inside a transaction is written back. This surprises people who mutate entities "temporarily" (for example masking an email before returning it). Copy into a DTO instead of mutating entities. Conversely, outside a transaction (a detached entity), changes are lost unless you `merge`.

### merge returns a different object

```java
Product detached = ...;
detached.setName("New");
em.merge(detached);                  // ❌ the return value is ignored
detached.setPrice(BigDecimal.ONE);   // NOT tracked: `detached` is still detached

Product managed = em.merge(detached); // ✅ use the returned managed instance
```

`merge` (and Spring Data's `save()` when it merges) first **SELECTs** the row by id, copies your fields over, and schedules an UPDATE. The instance you passed stays detached.

### Id types: Long vs long

```java
private long id;   // ❌ default is 0, so "is this new?" is ambiguous
private Long id;   // ✅ null means not saved yet
```

Spring Data decides "new or existing" by looking at the id: `null` means new for wrapper types, and `0` means new for primitive types. A primitive `long` cannot say "no id yet" in an obvious way, and a real row with id `0` would be mistaken for a new one. Use `Long`.

### Reserved words as table names

```java
@Entity class User { ... }     // table "user"
@Entity class Order { ... }    // table "order"
```

On PostgreSQL `user` is a reserved word, giving `ERROR: syntax error at or near "user"` (or, worse, `select ... from user` returning the current database role). `order` breaks the same way. Rename: `@Table(name = "users")`, `@Table(name = "orders")`. Avoid quoting with backticks, because quoting makes the names case-sensitive for every other tool.

### Strings are 255 characters by default

```output
ERROR: value too long for type character varying(255)
```

`@Column(length = ...)` defaults to 255. A long description fails at flush. Set `length` explicitly, or use `columnDefinition = "text"`. Hibernate only *creates* the column that way; if the schema came from a migration, the migration must say `text` too.

### BigDecimal defaults

If you do not specify `precision`/`scale`, Hibernate generates `numeric(38,2)` (it was `numeric(19,2)` in older versions). Two decimals silently **round** a value like `0.005`. For money state it explicitly: `@Column(precision = 19, scale = 4)`. Never use `double` for money.

### Dates and time zones

`LocalDateTime` has no zone. If a server in UTC writes `2025-01-01T10:00` and a server in India reads it, nobody knows which moment that was. Prefer `Instant` or `OffsetDateTime`, stored in a `timestamptz` column, and set `spring.jpa.properties.hibernate.jdbc.time_zone=UTC`. Use `LocalDate`/`LocalDateTime` only for values that are genuinely zone-less (a birthday).

### equals/hashCode on the generated id

```java
Set<Product> set = new HashSet<>();
Product p = new Product("Pen", BigDecimal.ONE);   // id == null
set.add(p);                                       // hashCode computed with id = null
em.persist(p);                                    // id becomes 7, hashCode changes!
set.contains(p);                                  // false  (it is in the wrong bucket)
```

Fixes: the pattern shown earlier (constant `hashCode`, id-based `equals` that never equates unsaved objects), or equality on a **business key** (an immutable natural key such as `isbn`). Never use Lombok's `@Data` or `@EqualsAndHashCode` over all fields on entities, because that touches lazy collections.

### @Lob on Strings in PostgreSQL

`@Lob String` maps to the `oid` type (large object) on PostgreSQL, which is awkward and needs a surrounding transaction. For long text use `@Column(columnDefinition = "text")`, or in Hibernate 6 `@JdbcTypeCode(SqlTypes.LONGVARCHAR)`.

### Constraints: @Column(unique) vs @Table(uniqueConstraints)

```java
@Column(unique = true) private String email;                    // single column

@Table(name = "memberships",
       uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "club_id"}))
```

Both only influence **schema generation**. The real protection is the constraint in your migration. Without it in the DB, two concurrent inserts happily create duplicates. Use the composite form for multi-column uniqueness.

### @Transient vs transient

Both keep a field out of the database. JPA's `@Transient` says "not persistent" explicitly, and the Java `transient` keyword (meant for serialization) is also honoured by JPA. Prefer the annotation for clarity.

### LazyInitializationException, first look

```java
Customer c = repo.findById(1L).get();     // transaction already ended
c.getOrders().size();                     // collection not loaded
```

```output
org.hibernate.LazyInitializationException: failed to lazily initialize a collection of role: com.example.Customer.orders: could not initialize proxy - no Session
```

Lazy data is fetched on first access, which needs an open persistence context. After the transaction ends, the entity is detached and cannot load more. Fix by loading what you need inside the service (`JOIN FETCH`, `@EntityGraph`, or map to a DTO). The relationships topic covers this deeply.

### UUID primary keys

Pros: generated anywhere, no sequence round trip, hard to guess, safe to merge data sets. Cons: 16 bytes vs 8, and **random** UUIDv4 values insert all over a B-tree index, causing page splits and cache misses on large tables. Time-ordered UUIDs (UUIDv7, or Hibernate's `@UuidGenerator(style = UuidGenerator.Style.TIME)`) keep inserts mostly sequential. Use `@GeneratedValue(strategy = GenerationType.UUID)` (JPA 3.1) for the simple case.

### Hibernate 6 changes worth knowing

- Package `jakarta.persistence`, not `javax`.
- `AUTO` and sequence naming changed (above).
- `@Type`/`@TypeDef` were reworked; use `@JdbcTypeCode` for JSON (`@JdbcTypeCode(SqlTypes.JSON)`).
- Duplicate rows from `JOIN FETCH` are removed automatically; the `distinct` keyword is no longer required for that.
- Logging category for bound values is `org.hibernate.orm.jdbc.bind`.

## Recap

- JPA is the spec, Hibernate the engine, Spring Data JPA the convenience layer on top.
- Entities are plain classes with `@Entity` and `@Id`, a no-arg constructor, and not `final`.
- Use `@Enumerated(STRING)`, explicit lengths and precision, `Instant` for timestamps, and `SEQUENCE` ids on PostgreSQL.
- The persistence context tracks managed entities; changes are written at flush/commit by **dirty checking**, with or without `save()`.
- `merge` returns the managed copy. Use the returned object.
- `ddl-auto` is for prototypes; production uses migrations plus `validate`.
- Avoid reserved words as table names and avoid id-based `hashCode`.
- Turn off `open-in-view` and load what you need inside the transaction.

## Check yourself

:::qa Inside a `@Transactional` method you load a `Product` with `em.find`, call `setPrice(...)` and never call save. What happens?
The entity is managed, so at flush/commit dirty checking compares it with the snapshot taken at load time and runs `UPDATE products set ... where id=?`. No `save()` is needed.
:::

:::qa Why is `@Enumerated(EnumType.ORDINAL)` dangerous?
It stores the position of the constant (0, 1, 2). Reordering or inserting a constant changes the meaning of every existing row without any error. Use `EnumType.STRING`.
:::

:::qa A class `User` annotated with `@Entity` fails on PostgreSQL with `syntax error at or near "user"`. Why and how do you fix it?
`user` is a reserved word in PostgreSQL, and the default table name equals the class name. Map it to a different name with `@Table(name = "users")`.
:::

:::qa What is the difference between `persist` and `merge`?
`persist` makes a **new** instance managed (the same object). `merge` copies the state of a detached or new object onto a managed instance (loading it first via SELECT if needed) and returns that managed copy; the argument itself stays detached.
:::

:::qa What breaks when `hashCode()` is computed from a generated id and the entity is put into a `HashSet` before saving?
The id changes from null to a value on persist, so the hash changes and the object sits in the wrong bucket. `contains` returns false and duplicates appear. Use a constant `hashCode` with id-based `equals`, or a business key.
:::
