---
title: Using SQL from Java (JDBC)
summary: Run SQL from Java safely with JDBC: PreparedStatement, SQL injection, mapping types and NULLs, generated keys, transactions, batches, IN lists, and where Spring fits in.
level: intermediate
---

## Why do we need this?

You can now write good SQL in psql. But your users never open psql; your **Java application** talks to the database for them. That raises new questions:

- How does Java send a query and read the rows back?
- How do you put a user's input into a query **safely**?
- What does a SQL `NULL` or `NUMERIC` become in Java?
- How do you run several statements in one transaction?

The tempting first attempt is to glue strings together:

```java
// ❌ never do this
String sql = "SELECT * FROM customers WHERE name = '" + nameFromForm + "'";
```

That one line is the cause of **SQL injection**, one of the most common and damaging security holes on the web. This topic shows the safe way with plain **JDBC** (Java Database Connectivity), the low-level API that every Java database tool is built on, including Spring's `JdbcTemplate`, `JdbcClient`, Hibernate and Spring Data JPA. Knowing JDBC means you understand what those tools do for you, and what to check when they misbehave.

:::why
JDBC is how Java runs SQL; using it correctly (prepared statements, right types, explicit transactions) keeps your app secure and your data correct.
:::

## The idea in plain words

Think of JDBC as a **phone line to the database** plus a strict **order form**.

- `Connection`: the open phone line. Opening one is slow, so real apps borrow them from a **connection pool** (HikariCP in Spring Boot).
- `PreparedStatement`: an order form with **blanks** (`?`). The SQL text is fixed; values are written into the blanks separately. The database never mistakes a value for part of the command.
- `ResultSet`: the answer, read **row by row** with a cursor. `next()` moves to the next row; `getString`, `getLong` and friends read columns of the current row.

```text
 Java                                     PostgreSQL
 Connection ---- "SELECT ... WHERE price < ?"   (SQL text, sent once)
            ---- parameter 1 = 100              (value, sent separately)
            <--- rows ...  -> ResultSet: next(), getString("name"), ...
```

The two rules that matter most: **always use `?` placeholders for values**, and **always close what you open** (try-with-resources does it for you).

## How it works

These examples were run against the `shop` database from the setup topic. You need the driver on the classpath: `org.postgresql:postgresql` (Spring Boot adds it when you choose PostgreSQL).

### Connect, query, read rows

```java title="ShopDemo.java"
String url = "jdbc:postgresql://localhost:5432/shop";
try (Connection conn = DriverManager.getConnection(url, "postgres", "secret")) {
    String sql = "SELECT id, name, price FROM products WHERE price < ? ORDER BY price";
    try (PreparedStatement ps = conn.prepareStatement(sql)) {
        ps.setBigDecimal(1, new BigDecimal("100"));          // fill blank #1
        try (ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {                               // one loop per row
                long id = rs.getLong("id");
                String name = rs.getString("name");
                BigDecimal price = rs.getBigDecimal("price");
                System.out.println(id + " " + name + " " + price);
            }
        }
    }
}
```

```output
5 Pen 2.00
2 Mouse 25.50
6 Lamp 45.00
```

- Placeholders are numbered from **1**, left to right.
- `executeQuery()` is for `SELECT` (it returns rows). `executeUpdate()` is for `INSERT`/`UPDATE`/`DELETE` and returns the affected row count.
- Try-with-resources closes the `ResultSet`, then the statement, then the connection, even when an exception is thrown. With a pool, `close()` returns the connection to the pool instead of really closing it.

### SQL injection, shown live

A user types this into the "name" search box: `x' OR '1'='1`

```java
String input = "x' OR '1'='1";
String bad = "SELECT name FROM customers WHERE name = '" + input + "'";
System.out.println(bad);
// run with Statement.executeQuery(bad) and count rows ...

// the safe version
PreparedStatement ps = conn.prepareStatement("SELECT name FROM customers WHERE name = ?");
ps.setString(1, input);
```

```output
SELECT name FROM customers WHERE name = 'x' OR '1'='1'
concatenated: 5 rows
prepared: 0 rows
```

The quote in the input closed the string early, and the rest became **SQL code**: `OR '1'='1'` is always true, so every customer leaked. The same trick can log in without a password, or, with input like `'; DROP TABLE customers; --`, destroy data. With `?`, the input is only ever a value, so Postgres searched for a customer literally named `x' OR '1'='1` and found none.

:::warn
Never build SQL by concatenating user input, not even "just for a quick admin tool". Use `?` placeholders for every value. Table or column names cannot be placeholders: if they come from input, check them against a fixed allow-list.
:::

### SQL types to Java types

| PostgreSQL | Read with | Java type |
|---|---|---|
| `INT` | `getInt` / `getObject(c, Integer.class)` | `int` / `Integer` |
| `BIGINT`, `count(*)` | `getLong` | `long` / `Long` |
| `NUMERIC` | `getBigDecimal` | `BigDecimal` |
| `TEXT`, `VARCHAR` | `getString` | `String` |
| `BOOLEAN` | `getBoolean` | `boolean` |
| `DATE` | `getObject(c, LocalDate.class)` | `LocalDate` |
| `TIMESTAMPTZ` | `getObject(c, OffsetDateTime.class)` | `OffsetDateTime` |
| `UUID` | `getObject(c, UUID.class)` | `UUID` |

Use the `java.time` types with `getObject`/`setObject`; avoid the old `java.sql.Date` and `java.sql.Timestamp`.

```java
LocalDate d = rs.getObject("ordered_at", LocalDate.class);
Object total = rs.getObject("total");             // a count(*) column
System.out.println(d + " " + d.getDayOfWeek() + ", total is " + total.getClass().getSimpleName());
```

```output
2026-01-05 MONDAY, total is Long
```

### Getting the generated id

```java
// Postgres way: RETURNING
PreparedStatement ps = conn.prepareStatement("INSERT INTO tasks (title) VALUES (?) RETURNING id");
ps.setString(1, "Write docs");
ResultSet rs = ps.executeQuery();      // RETURNING produces rows, so executeQuery
rs.next();
System.out.println("new id = " + rs.getLong(1));

// Portable JDBC way: ask for generated keys
PreparedStatement ps2 = conn.prepareStatement(
    "INSERT INTO tasks (title) VALUES (?)", new String[] {"id"});
ps2.setString(1, "Review docs");
ps2.executeUpdate();
ResultSet keys = ps2.getGeneratedKeys();
keys.next();
System.out.println("generated key = " + keys.getLong(1));
```

```output
new id = 1
generated key = 2
```

(Resources are not closed here only to keep the snippet short; use try-with-resources in real code.)

### Transactions in JDBC

A connection is in **autocommit** mode by default: every statement commits on its own. To group statements, switch it off, then commit or roll back yourself:

```java
static void transfer(Connection conn, int from, int to, BigDecimal amount) throws SQLException {
    conn.setAutoCommit(false);
    try (PreparedStatement debit = conn.prepareStatement(
             "UPDATE accounts SET balance = balance - ? WHERE id = ?");
         PreparedStatement credit = conn.prepareStatement(
             "UPDATE accounts SET balance = balance + ? WHERE id = ?")) {
        debit.setBigDecimal(1, amount);  debit.setInt(2, from);  debit.executeUpdate();
        credit.setBigDecimal(1, amount); credit.setInt(2, to);   credit.executeUpdate();
        conn.commit();
        System.out.println("transferred " + amount);
    } catch (SQLException e) {
        conn.rollback();
        System.out.println("rolled back: " + e.getMessage());
    } finally {
        conn.setAutoCommit(true);     // leave the connection as we found it
    }
}

transfer(conn, 1, 2, new BigDecimal("30"));
transfer(conn, 1, 2, new BigDecimal("500"));    // balance has CHECK (balance >= 0)
```

```output
transferred 30
rolled back: ERROR: new row for relation "accounts" violates check constraint "accounts_balance_check"
  Detail: Failing row contains (1, -430.00).
1 -> 70.00
2 -> 80.00
```

The second transfer failed on the CHECK constraint and was rolled back as a unit, so no money appeared from nowhere. In Spring you write none of this: `@Transactional` does the `setAutoCommit(false)` / `commit` / `rollback` dance for you (see [Transactions](#/spring/30-transactions)).

### Batches: many rows, one round trip

```java
try (PreparedStatement ps = conn.prepareStatement("INSERT INTO tasks (title) VALUES (?)")) {
    for (String t : List.of("a", "b", "c")) {
        ps.setString(1, t);
        ps.addBatch();
    }
    int[] counts = ps.executeBatch();
    System.out.println("batch counts = " + Arrays.toString(counts));
}
```

```output
batch counts = [1, 1, 1]
```

For thousands of rows, batching is many times faster than calling `executeUpdate()` in a loop. Adding `reWriteBatchedInserts=true` to the JDBC URL lets the Postgres driver merge batched inserts into multi-row `INSERT`s, which is faster still.

### Where Spring fits in

| Tool | You write | It handles |
|---|---|---|
| Plain JDBC | everything above | nothing |
| `JdbcTemplate` / `JdbcClient` | SQL + a row mapper | connections, closing, exceptions, transactions |
| Spring Data JPA / Hibernate | entities and repository methods | generates most SQL for you |

Even with JPA, the SQL from this section matters: you will read the generated SQL in logs, write `@Query` methods, design the tables, add indexes and debug slow queries. The Spring section covers [JDBC, DataSources and pools](#/spring/25-jdbc-datasource-and-connection-pools), [JPA basics](#/spring/26-jpa-and-hibernate-basics), [Spring Data repositories](#/spring/27-spring-data-jpa-repositories), the [N+1 problem](#/spring/29-n-plus-one-and-jpa-performance) and [locking](#/spring/31-locking-optimistic-and-pessimistic).

## Edge cases & gotchas

### `getInt` turns NULL into 0

```java
// ratings: (1, 5), (2, NULL)
int stars = rs.getInt("stars");
boolean wasNull = rs.wasNull();
Integer boxed = rs.getObject("stars", Integer.class);
```

```output
1: getInt=5 wasNull=false getObject=5
2: getInt=0 wasNull=true getObject=null
```

A primitive `int` cannot be null, so JDBC returns `0`, and "no rating" silently becomes "zero stars". The same happens with `getLong`, `getDouble` and `getBoolean` (`false`). Use `getObject(col, Integer.class)` for nullable columns, or check `wasNull()` straight after the read.

:::edge
Surprise: `rs.getInt()` on a NULL column returns 0, not null and not an exception.
:::

### You cannot bind a list to one `?`

```java
PreparedStatement ps = conn.prepareStatement("SELECT name FROM customers WHERE id IN (?)");
ps.setString(1, "1,3,5");
ps.executeQuery();
```

```output
SQLState 42883: ERROR: operator does not exist: integer = character varying
  Detail: No operator of that name accepts the given argument types.
  Hint: You might need to add explicit type casts.
  Position: 37
```

One `?` is one value. `"1,3,5"` is a single string, not three ids. In Postgres, pass an **array** and use `= ANY (?)`:

```java
List<Long> ids = List.of(1L, 3L, 5L);
PreparedStatement ps = conn.prepareStatement(
    "SELECT name FROM customers WHERE id = ANY (?) ORDER BY id");
ps.setArray(1, conn.createArrayOf("bigint", ids.toArray()));
```

```output
Ana
Chloe
Eva
```

This also keeps the SQL text the same whatever the list size, which is good for statement caching. (Spring's `NamedParameterJdbcTemplate` expands `IN (:ids)` into the right number of `?` for you.)

### Reading before `next()`, or a column you did not select

```java
ResultSet rs = st.executeQuery("SELECT name FROM customers WHERE id = 42");
rs.getString("name");                       // forgot rs.next()

ResultSet rs2 = st.executeQuery("SELECT name FROM customers LIMIT 1");
rs2.next();
rs2.getString("email");                     // email was not selected
```

```output
SQLState 24000: ResultSet not positioned properly, perhaps you need to call next.
SQLState 42703: The column name email was not found in this ResultSet.
```

The cursor starts **before** the first row. `if (rs.next())` both moves to the row and tells you whether there was one: the normal way to handle "maybe zero rows". Column names refer to the result's columns (including aliases), not the table's.

### Constraint errors come back as SQLState codes

```java
ps.setInt(1, 6); ps.setString(2, "Fay"); ps.setString(3, "ana@mail.com");  // email taken
ps.executeUpdate();
```

```output
SQLState 23505: ERROR: duplicate key value violates unique constraint "customers_email_key"
  Detail: Key (email)=(ana@mail.com) already exists.
```

Do not parse the message text, which can change between versions and languages. Check `e.getSQLState()`: `23505` unique violation, `23503` foreign key violation, `23502` not-null violation, `23514` check violation, `40001` serialization failure (retry), `40P01` deadlock (retry). Spring translates these into exceptions such as `DuplicateKeyException` and `DataIntegrityViolationException`.

### `executeUpdate()` returning 0 is not an error

```java
PreparedStatement ps = conn.prepareStatement("UPDATE customers SET city = ? WHERE id = ?");
ps.setString(1, "Porto");
ps.setLong(2, 999);                          // no such customer
int changed = ps.executeUpdate();
```

```output
rows changed = 0
```

If "not found" matters (a REST `PUT /customers/999`), check the count yourself and return 404.

### Leaking connections

Forgetting to close a `Connection` (no try-with-resources, or an early `return`) does not fail immediately. The pool slowly runs dry, and later every request hangs and then fails with a "connection is not available, request timed out" error from HikariCP. Always use try-with-resources, and set `leakDetectionThreshold` in development to catch leaks early.

### Forgetting to restore autocommit (or to commit)

If code calls `setAutoCommit(false)` and returns the connection to the pool without `commit()` or `rollback()`, the next borrower inherits a half-open transaction, holding locks and showing as "idle in transaction" on the server. Always end what you start, ideally by letting Spring's `@Transactional` manage it.

### Fetching a huge result loads it all into memory

By default the Postgres driver reads **all** rows of a result into memory before `executeQuery()` returns. A `SELECT` over 10 million rows can cause an `OutOfMemoryError`. To stream, turn autocommit off and set a fetch size (`ps.setFetchSize(1000)`); the driver then fetches 1,000 rows at a time with a cursor. Or page through the data with keyset paging.

### Time zones between Java and Postgres

Write `TIMESTAMPTZ` columns from `OffsetDateTime` or `Instant` values, and read them back as `OffsetDateTime`. If you write a `LocalDateTime` (which has no zone) to a `TIMESTAMPTZ` column, the session time zone silently decides which instant it means, so servers in different zones store different moments. Many teams also set the JVM and database to UTC.

## Recap

- JDBC: `Connection` → `PreparedStatement` with `?` → `executeQuery()` / `executeUpdate()` → `ResultSet` with `next()`.
- Always use placeholders for values; string concatenation causes SQL injection.
- Always use try-with-resources; in production, get connections from a pool.
- Map `NUMERIC` → `BigDecimal`, `BIGINT`/`count` → `long`, `DATE` → `LocalDate`, `TIMESTAMPTZ` → `OffsetDateTime`.
- `getInt` and friends return 0 or false for NULL; use `getObject(col, Integer.class)` or `wasNull()`.
- Transactions: `setAutoCommit(false)`, then `commit()`, and `rollback()` on error; in Spring use `@Transactional`.
- Use `RETURNING` or `getGeneratedKeys()` for new ids, batches for bulk inserts, and `= ANY (?)` with an array for lists.
- Handle errors by SQLState (`23505` duplicate, `40001`/`40P01` retry), not by message text.

## Check yourself

:::qa Why is `"SELECT * FROM users WHERE email = '" + email + "'"` dangerous, and what is the fix?
A value containing a quote can change the SQL itself (SQL injection), for example `' OR '1'='1`. Use a PreparedStatement with `WHERE email = ?` and `ps.setString(1, email)`.
:::

:::qa A column `discount INT` is NULL for some rows. What does `rs.getInt("discount")` return for them, and how do you tell the difference?
`0`. Use `rs.getObject("discount", Integer.class)`, which returns null, or call `rs.wasNull()` right after `getInt`.
:::

:::qa How do you pass a list of ids to a single query with the Postgres JDBC driver?
Use `WHERE id = ANY (?)` and bind an array: `ps.setArray(1, conn.createArrayOf("bigint", ids.toArray()))`.
:::

:::qa Your insert fails with SQLState `23505`. What happened, and how should the app respond?
A unique constraint was violated (a duplicate value). Return a friendly "already exists" error (for example HTTP 409), not a generic 500.
:::

:::qa What does `conn.setAutoCommit(false)` change?
Statements no longer commit one by one. They all belong to one transaction until you call `commit()` (save all) or `rollback()` (discard all).
:::
