---
title: JDBC, DataSource & Connection Pools
summary: How Java talks to a database, why we reuse connections with HikariCP, and how JdbcTemplate removes the boilerplate.
level: intermediate
---

## Why do we need this?

Your app keeps its data in PostgreSQL. To read or write that data, your Java code must open a **connection** to the database server. That sounds cheap, but it is not. Opening one involves a TCP handshake, often a TLS handshake, password authentication, and the database starting a backend process for you. That can take **tens of milliseconds**. A typical web request wants to run a query that takes 2 ms. If every request opens its own connection, you spend 95% of the time just saying "hello".

Connections are also **limited**. PostgreSQL allows about 100 by default (`max_connections`). Each one costs the server memory. If 500 users arrive at once and each opens a connection, the database falls over with `FATAL: sorry, too many clients already`.

And if you write the raw JDBC code by hand, it looks like this for a *single* query:

```java
// ❌ bad: 20 lines to read one row, and it leaks if anything throws
Connection con = DriverManager.getConnection(url, user, pass);
PreparedStatement ps = con.prepareStatement("select name from users where id = ?");
ps.setLong(1, 42);
ResultSet rs = ps.executeQuery();
String name = rs.next() ? rs.getString("name") : null;
rs.close(); ps.close(); con.close();   // never reached if executeQuery() throws
```

Two fixes make this pleasant. A **connection pool** (HikariCP) opens a handful of connections once and lends them out. **`JdbcTemplate`** (and the newer `JdbcClient`) does the open/close/exception work for you.

:::why
Connections are slow to open and scarce, so we keep a small pool of ready ones and let Spring borrow and return them for us, instead of hand-writing fragile open/close code.
:::

## The idea in plain words

Think of a taxi rank at an airport. Building a new taxi for every passenger would be absurd. Instead there is a fixed fleet waiting in line. A passenger takes a taxi, rides, and the taxi **returns to the rank**. If every taxi is busy, the next passenger waits. If they wait too long, they give up and complain.

- The **taxi** is a database connection.
- The **rank** is the connection pool (HikariCP).
- The **passenger** is a piece of code that needs to run SQL.
- **Giving up** is the `Connection is not available, request timed out` error.

`DataSource` is the Java interface for "something that hands me a connection". The pool *is* a `DataSource`. Your code never opens connections itself; it asks the `DataSource`, uses the connection, and **closes** it. For a pooled connection, `close()` does not really close anything. It just returns the taxi to the rank.

```text
 Request thread ──► DataSource (Hikari pool) ──► [conn1][conn2]...[conn10] ──► PostgreSQL
        ▲                    │ borrow                       │
        └──── close() = give it back, connection stays open ┘
```

## How it works

### Plain JDBC, shown once

JDBC (Java Database Connectivity) is the low-level standard API. Always use try-with-resources so everything closes even on exceptions.

```java title="RawJdbc.java"
import java.sql.*;

public class RawJdbc {
    public static void main(String[] args) throws SQLException {
        String url = "jdbc:postgresql://localhost:5432/shop";
        String sql = "select id, name from users where email = ?";

        try (Connection con = DriverManager.getConnection(url, "app", "secret");
             PreparedStatement ps = con.prepareStatement(sql)) {

            ps.setString(1, "ann@example.com");        // 1-based index!
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    System.out.println(rs.getLong("id") + " " + rs.getString("name"));
                }
            }
        } // ResultSet, PreparedStatement, Connection all closed here
    }
}
```

The three characters to know: `Connection` (the line to the DB), `PreparedStatement` (SQL with `?` placeholders), `ResultSet` (a cursor over result rows). Parameter indexes start at **1**, not 0.

### Why `PreparedStatement` and never string concatenation

```java
// ❌ bad: SQL injection
String sql = "select * from users where email = '" + email + "'";
// email = "x' or '1'='1"  ->  select * from users where email = 'x' or '1'='1'
```

With `?` placeholders the SQL text and the values travel separately. The database never *parses* the value as SQL, so `x' or '1'='1` is just a strange email address. As a bonus, the database can cache the plan for the statement.

### DataSource and HikariCP

Spring Boot sees a JDBC driver and `spring-boot-starter-jdbc` (or `-data-jpa`) on the classpath and builds a **HikariCP** pool for you. You only provide properties:

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-jdbc</artifactId>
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
    username: ${DB_USER:app}
    password: ${DB_PASSWORD}          # from an environment variable, not the file
    driver-class-name: org.postgresql.Driver   # optional, Boot infers it from the URL
    hikari:
      maximum-pool-size: 10           # default 10
      minimum-idle: 10                # default = maximum-pool-size
      connection-timeout: 30000       # ms to wait for a free connection (default 30s)
      idle-timeout: 600000            # ms before an idle extra connection is retired
      max-lifetime: 1800000           # ms before ANY connection is replaced (30 min)
      leak-detection-threshold: 0     # ms; 0 = off. Try 20000 while debugging
```

What each knob means:

| Property | Meaning | Default |
|---|---|---|
| `maximum-pool-size` | Hard cap on connections (busy + idle) | 10 |
| `minimum-idle` | Idle connections Hikari tries to keep ready | same as max |
| `connection-timeout` | How long a caller waits for a free connection before an exception | 30000 ms |
| `idle-timeout` | Only matters if `minimum-idle < maximum-pool-size` | 600000 ms |
| `max-lifetime` | Retire a connection after this age (even if healthy) | 1800000 ms |
| `leak-detection-threshold` | Log a warning if a connection is held longer than this | 0 (off) |

Because `minimum-idle` defaults to the max, Hikari runs a **fixed-size pool**. That is what its authors recommend: predictable and fast.

Typical PostgreSQL URLs:

```properties
jdbc:postgresql://localhost:5432/shop
jdbc:postgresql://db.internal:5432/shop?sslmode=require
jdbc:postgresql://localhost:5432/shop?currentSchema=app&ApplicationName=orders-svc
```

### JdbcTemplate

`JdbcTemplate` borrows a connection, creates the statement, maps rows, translates exceptions and returns the connection, all in one call.

```java title="UserDao.java"
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import java.util.List;

public record User(long id, String name, String email) {}

@Repository
public class UserDao {
    private final JdbcTemplate jdbc;

    public UserDao(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final RowMapper<User> MAPPER = (rs, rowNum) ->
        new User(rs.getLong("id"), rs.getString("name"), rs.getString("email"));

    public List<User> findAll() {
        return jdbc.query("select id, name, email from users order by id", MAPPER);
    }

    public User findById(long id) {
        // throws EmptyResultDataAccessException if no row!
        return jdbc.queryForObject(
            "select id, name, email from users where id = ?", MAPPER, id);
    }

    public int rename(long id, String name) {
        return jdbc.update("update users set name = ? where id = ?", name, id);
    }
}
```

A `RowMapper<T>` turns **one row** into one object. `update` returns the number of affected rows, which is a useful signal ("0 means that id did not exist").

### NamedParameterJdbcTemplate

When there are many parameters, `?` gets hard to read. Named parameters fix that, and they also solve `IN` lists.

```java
NamedParameterJdbcTemplate named = new NamedParameterJdbcTemplate(dataSource);

List<User> users = named.query(
    "select id, name, email from users where id in (:ids) and name like :pattern",
    Map.of("ids", List.of(1L, 2L, 3L), "pattern", "A%"),
    MAPPER);
```

### JdbcClient (Spring 6.1+)

`JdbcClient` is a fluent API that reads nicely and often removes the `RowMapper`:

```java title="UserQueries.java"
import org.springframework.jdbc.core.simple.JdbcClient;

@Repository
public class UserQueries {
    private final JdbcClient jdbc;
    public UserQueries(JdbcClient jdbc) { this.jdbc = jdbc; }

    public Optional<User> byEmail(String email) {
        return jdbc.sql("select id, name, email from users where email = :email")
                   .param("email", email)
                   .query(User.class)      // maps columns to record components by name
                   .optional();            // empty Optional instead of an exception
    }

    public List<User> byIds(List<Long> ids) {
        return jdbc.sql("select id, name, email from users where id in (:ids)")
                   .param("ids", ids)
                   .query(User.class)
                   .list();
    }
}
```

`.optional()` is the friendliest answer to the "zero rows" problem we meet below. `.single()` throws if not exactly one row.

### SimpleJdbcInsert and generated keys

```java
SimpleJdbcInsert insert = new SimpleJdbcInsert(dataSource)
        .withTableName("users")
        .usingGeneratedKeyColumns("id");

Number id = insert.executeAndReturnKey(
        Map.of("name", "Ann", "email", "ann@example.com"));
```

Or with `JdbcTemplate`, using `KeyHolder`:

```java
KeyHolder keys = new GeneratedKeyHolder();
jdbc.update(con -> {
    PreparedStatement ps = con.prepareStatement(
        "insert into users(name, email) values (?, ?)", new String[] {"id"});
    ps.setString(1, "Ann");
    ps.setString(2, "ann@example.com");
    return ps;
}, keys);
long newId = keys.getKey().longValue();
```

Passing `new String[] {"id"}` matters on PostgreSQL: without naming the column you may get *all* columns back and `getKey()` fails with "The getKey method should only be used when a single key is returned".

### Creating tables: schema.sql and data.sql

If `src/main/resources/schema.sql` and `data.sql` exist, Boot runs them at startup. By default (`spring.sql.init.mode=embedded`) this happens **only for embedded databases** such as H2. For PostgreSQL you must say `always`:

```yaml
spring:
  sql:
    init:
      mode: always        # embedded (default) | always | never
```

For real projects use a migration tool (see the Flyway topic) rather than `schema.sql`.

### Embedded H2 for dev and tests

```xml
<dependency>
  <groupId>com.h2database</groupId>
  <artifactId>h2</artifactId>
  <scope>test</scope>
</dependency>
```

With H2 on the classpath and **no** `spring.datasource.url`, Boot auto-configures an in-memory database. Handy and fast, but it is *not* PostgreSQL (see gotchas).

### Sizing the pool

A widely quoted starting formula from the HikariCP wiki:

```text
pool size = (number of CPU cores * 2) + number of disk spindles
```

For an 8-core DB server with SSD, that is roughly 17. Most apps do well with **10 to 20**. The surprising truth: a **smaller pool is often faster**. The database can only do real work on as many queries as it has cores. Beyond that, extra connections just fight for CPU and disk, adding context switching. 10 connections serving a busy app via a queue often beat 200 connections thrashing the DB.

### Several datasources

When you really need two databases, define the beans yourself and mark one `@Primary`:

```java
@Configuration
public class DataSourceConfig {

    @Bean @Primary
    @ConfigurationProperties("app.datasource.main")
    public DataSourceProperties mainProps() { return new DataSourceProperties(); }

    @Bean @Primary
    public DataSource mainDataSource() {
        return mainProps().initializeDataSourceBuilder().build();
    }

    @Bean
    @ConfigurationProperties("app.datasource.reporting")
    public DataSourceProperties reportingProps() { return new DataSourceProperties(); }

    @Bean
    public DataSource reportingDataSource() {
        return reportingProps().initializeDataSourceBuilder().build();
    }

    @Bean
    public JdbcTemplate reportingJdbc(@Qualifier("reportingDataSource") DataSource ds) {
        return new JdbcTemplate(ds);
    }
}
```

Boot's auto-configuration backs off once you define your own `DataSource`, so every `JdbcTemplate`, transaction manager and `EntityManagerFactory` must be wired explicitly.

### The exception hierarchy

JDBC throws the checked `SQLException`, which is vendor-flavoured (error codes differ). Spring translates it into an **unchecked** `DataAccessException` hierarchy:

| Exception | Typical cause |
|---|---|
| `DuplicateKeyException` | Unique constraint violated |
| `DataIntegrityViolationException` | FK, NOT NULL, too-long value |
| `EmptyResultDataAccessException` | `queryForObject` found 0 rows |
| `IncorrectResultSizeDataAccessException` | `queryForObject` found more than 1 row |
| `BadSqlGrammarException` | Typo in SQL, missing table/column |
| `CannotGetJdbcConnectionException` | Pool timeout or DB down |
| `DeadlockLoserDataAccessException` | Database picked you as deadlock victim |
| `QueryTimeoutException` | Statement exceeded its timeout |

You can catch the specific subtype you care about (`DuplicateKeyException` means "email already taken") without parsing SQLSTATE codes.

## Edge cases & gotchas

### Pool exhaustion: "request timed out"

Symptom, usually under load:

```output
java.sql.SQLTransientConnectionException: HikariPool-1 - Connection is not available, request timed out after 30000ms.
```

It means: all connections were busy for 30 seconds while a thread was waiting. The pool is rarely "too small". Look for what **holds connections too long**:

- **Leaks**: code that borrows a connection and never closes it (manual JDBC without try-with-resources).
- **Long transactions**: a `@Transactional` method holds a connection from start to end.
- **Slow queries**: missing index, so every connection is busy for seconds.
- **Remote calls inside a transaction**: calling another HTTP service while holding a connection. The remote service is slow, your pool drains.
- **Open Session In View**: with JPA, `spring.jpa.open-in-view` (default `true`) keeps the connection reserved until the HTTP response is fully written.

:::warn Do not just raise the pool size
Going from 10 to 100 hides a leak for a few minutes and then fails the same way, while stressing the database more. Find the holder first. Hikari's own message in recent versions even prints `(total=10, active=10, idle=0, waiting=23)` to help.
:::

### Pool bigger than the database allows (times the instances)

PostgreSQL's `max_connections` is typically 100. With `maximum-pool-size: 20` and **10 app instances** you ask for 200 connections. Startup might work, then you see:

```output
FATAL: sorry, too many clients already
FATAL: remaining connection slots are reserved for non-replication superuser connections
```

Budget `instances x pool size` (plus Flyway, admin tools, other services) below `max_connections`. If you need more, put **PgBouncer** in front.

### max-lifetime must be shorter than the network's idle limit

Firewalls, load balancers and databases silently drop long-idle TCP connections (some after 5 or 10 minutes, cloud NATs often 350 s). If Hikari holds a dead connection and hands it out, you get `This connection has been closed` or `An I/O error occurred while sending to the backend`. Hikari recommends `max-lifetime` **a few seconds to minutes shorter** than any limit imposed by the database or infrastructure. The 30-minute default is only fine if nothing in between cuts earlier.

### Leak detection

```yaml
spring.datasource.hikari.leak-detection-threshold: 20000
```

If a connection is out for more than 20 s, Hikari logs `Connection leak detection triggered for ... on thread http-nio-8080-exec-3, stack trace follows`, with the stack of the code that **borrowed** it. The minimum accepted value is 2000 ms. Use it in staging; a legitimately long batch job will also trigger it.

### Typos in the URL and the usual connection errors

| Message | Likely cause |
|---|---|
| `java.net.UnknownHostException: dbb` | Wrong host name (typo, or Docker network name) |
| `Connection to localhost:5432 refused` | DB not running, wrong port, or not listening on that interface |
| `FATAL: password authentication failed for user "app"` | Wrong user/password, or env var not set |
| `FATAL: database "shop" does not exist` | Wrong DB name |
| `No suitable driver found for jdbc:postgres://...` | Wrote `postgres` instead of `postgresql` |
| `Failed to determine a suitable driver class` | No `spring.datasource.url`, and no embedded DB on classpath |

### Time zones and timestamptz

`timestamp` (without time zone) stores a bare clock reading. `timestamptz` stores an instant in time (internally UTC). The safest rule: store instants as `timestamptz` and read them as `OffsetDateTime`/`Instant`.

```java
// pgjdbc supports OffsetDateTime directly
OffsetDateTime created = rs.getObject("created_at", OffsetDateTime.class);
Instant instant = created.toInstant();
```

Mixing `LocalDateTime` with a server in another zone gives "my times are off by 5 hours" bugs. Also run the JVM and DB in UTC where you can.

### Auto-commit semantics

A raw JDBC `Connection` starts with **auto-commit on**: every statement commits immediately. Two updates are two transactions. To make them atomic you must `con.setAutoCommit(false)`, then `commit()` or `rollback()`. In Spring, `@Transactional` does this for you (next topics), and Hikari resets the flag when the connection returns to the pool. Without a transaction, each `jdbcTemplate.update` call is its own auto-committed unit.

### H2 versus PostgreSQL hides bugs

Tests on H2 pass; production fails. H2's compatibility modes are approximations. Differences that bite: JSON/array types, `ILIKE`, case sensitivity of unquoted names, locking behaviour, `ON CONFLICT`, sequences, `timestamptz` handling, and stricter or looser type coercion.

:::tip Test on the real thing
Use **Testcontainers** to start a throwaway PostgreSQL in Docker for your tests (`@ServiceConnection` in Boot 3.1+). Same engine, same SQL, no surprises.
:::

### data.sql runs every startup, and ordering with Hibernate

`data.sql` executes on **every** start (when enabled). Plain `insert into roles values (1, 'ADMIN')` fails with a duplicate key on the second run unless the database is fresh each time (H2 in-memory) or you write idempotent SQL (`insert ... on conflict do nothing`).

Also, by default `schema.sql`/`data.sql` run **before** Hibernate creates tables from entities, so `data.sql` fails with `relation "users" does not exist`. The fix:

```yaml
spring.jpa.defer-datasource-initialization: true
```

That moves the script after Hibernate's DDL. Better still: use Flyway and drop both.

### SQL injection through JdbcTemplate

```java
// ❌ bad: JdbcTemplate does not save you from string concatenation
jdbc.query("select * from users where name = '" + name + "'", MAPPER);

// ✅ good
jdbc.query("select * from users where name = ?", MAPPER, name);
```

Placeholders work for **values** only. You cannot bind a table name, a column name or `ASC/DESC`. For dynamic `ORDER BY`, check the input against a whitelist (`Set.of("name","email")`) and then concatenate.

### queryForObject: zero rows and many rows both throw

```java
jdbc.queryForObject("select name from users where id = ?", String.class, 999L);
```

```output
org.springframework.dao.EmptyResultDataAccessException: Incorrect result size: expected 1, actual 0
```

With 2 or more rows you get `IncorrectResultSizeDataAccessException: Incorrect result size: expected 1, actual 2`. (`EmptyResultDataAccessException` is a subclass of it.) Fixes: use `jdbc.query(...)` and take the first element, or `JdbcClient...optional()`, or catch `EmptyResultDataAccessException`.

### IN lists with JdbcTemplate

`where id in (?)` with a `List` does not work: one `?` is one value. Use `NamedParameterJdbcTemplate` or `JdbcClient` with `:ids`, which expands the list into `?, ?, ?`. Beware huge lists: PostgreSQL allows at most 32767 bind parameters per statement, so chunk them (for example 1000 at a time). An **empty** list yields invalid SQL (`in ()`), so check for empty first.

### Batch updates

```java
List<Object[]> rows = users.stream()
        .map(u -> new Object[] {u.name(), u.email()}).toList();
int[] counts = jdbc.batchUpdate("insert into users(name, email) values (?, ?)", rows);
```

One round trip carries many rows, which is dramatically faster than a loop of `update` calls. For PostgreSQL add `reWriteBatchedInserts=true` to the JDBC URL to let the driver merge them into multi-row inserts. For huge loads use `COPY`.

### Reading big result sets

By default the PostgreSQL driver loads the **whole** result into memory. For a 5-million-row table that is an `OutOfMemoryError`. To stream, you need *all three*: a fetch size, **auto-commit off** (so, inside a transaction), and a forward-only cursor.

```java
@Transactional(readOnly = true)
public void export() {
    jdbc.setFetchSize(1000);
    jdbc.query("select * from big_table", rs -> { /* handle one row at a time */ });
}
```

If you forget the transaction (auto-commit is on), the driver quietly ignores the fetch size and loads everything.

### Credentials in properties

Never commit `password: secret`. Use `${DB_PASSWORD}` and set it as an environment variable, or use a secrets manager (Kubernetes secret, Vault, AWS Secrets Manager). Also never log the URL with the password in the query string.

## Recap

- A connection is expensive to open and limited in number, so we **pool** them. HikariCP is Boot's default.
- Closing a pooled connection just returns it. Always close (try-with-resources) or let Spring do it.
- Use `JdbcTemplate`, `NamedParameterJdbcTemplate` or `JdbcClient` instead of raw JDBC, and bind values with placeholders, never concatenation.
- Pool exhaustion nearly always means something holds connections too long: leaks, long transactions, slow queries, remote calls inside transactions.
- Size the pool small (about 10 to 20) and budget `instances x pool size` under the DB's `max_connections`.
- Keep `max-lifetime` below any firewall or DB idle timeout, and turn on leak detection in staging.
- `queryForObject` throws on 0 or many rows; Spring wraps `SQLException` into unchecked `DataAccessException` subtypes.
- Test against real PostgreSQL (Testcontainers) rather than H2 when SQL details matter.

## Check yourself

:::qa Why does closing a connection obtained from HikariCP not actually close the TCP connection?
Because Hikari hands out a **proxy** around the real connection. Calling `close()` on the proxy returns the real connection to the pool for reuse, after resetting state such as auto-commit. The real connection closes only when it exceeds `max-lifetime`, is found broken, or the pool shuts down.
:::

:::qa Your app throws "Connection is not available, request timed out after 30000ms" under load. A teammate wants to set `maximum-pool-size: 200`. What do you say?
Do not raise it blindly. First find who is holding connections: leaks, long `@Transactional` methods, slow queries, remote HTTP calls inside transactions, or open-in-view. A giant pool also risks exceeding PostgreSQL's `max_connections` across instances and makes the database slower. Fix the holders and keep the pool small.
:::

:::qa What does `jdbcTemplate.queryForObject("select name from users where id = ?", String.class, 999L)` do when no user has id 999?
It throws `EmptyResultDataAccessException: Incorrect result size: expected 1, actual 0`. It does not return null. Use `query(...)` and check the list, catch the exception, or use `JdbcClient` with `.optional()`.
:::

:::qa Why does `schema.sql` work with H2 but do nothing when you switch to PostgreSQL?
`spring.sql.init.mode` defaults to `embedded`, so scripts run only for embedded databases. Set it to `always` for PostgreSQL (or better, use Flyway migrations).
:::

:::qa You write `jdbc.query("select * from t where id in (?)", mapper, ids)` with a `List<Long>`. Will it work?
No. A single `?` is a single value. Use `NamedParameterJdbcTemplate` or `JdbcClient` with `:ids`, which expands the list. Also handle the empty-list case and chunk very large lists.
:::
