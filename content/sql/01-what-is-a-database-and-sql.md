---
title: What Is a Database and SQL?
summary: Why apps keep data in a database, what tables, rows and columns are, what SQL is, and why we use PostgreSQL in this handbook.
level: beginner
---

## Why do we need this?

Imagine you build a small shop app and keep your customers in a Java `List` or a text file:

```java
// ❌ data kept only in memory
List<Customer> customers = new ArrayList<>();
customers.add(new Customer("Ana", "Lisbon"));
// The app restarts... and every customer is gone.
```

Saving to a file fixes the restart problem, but new problems show up fast:

- Two users save at the same time and one overwrites the other.
- Finding "all customers in Berlin" means reading the whole file every time.
- The app crashes halfway through writing, and the file is now half-broken.
- Someone types `age = "banana"` and nothing stops it.

A **database** is a program built to solve exactly these problems. It keeps data safe on disk, lets many users read and write at once without stepping on each other, finds rows quickly, and refuses bad data. **SQL** is the language you use to talk to it.

:::why
A database keeps your data safe, shared and searchable, and SQL is the one language that lets you ask it for exactly the data you want.
:::

## The idea in plain words

Think of a database as a **very organised filing cabinet** looked after by a strict, fast librarian.

- The cabinet has drawers called **tables**. One table for customers, one for orders, one for products.
- Each table is a grid, like a spreadsheet. Every **column** has a name and a type (`name` is text, `age` is a number).
- Every **row** is one record: one customer, one order.

```text
 table: friends
 +-------+--------+-----+
 | name  | city   | age |   <- columns (fixed, typed)
 +-------+--------+-----+
 | Ana   | Lisbon |  30 |   <- one row = one friend
 | Ben   | Berlin |  25 |
 | Chloe | Paris  |  35 |
 +-------+--------+-----+
```

You never open the drawers yourself. You hand the librarian a note written in **SQL** ("Structured Query Language"), such as *"give me the names of friends older than 28"*. The librarian figures out the fastest way to find them and hands back a little table of results.

That is the key idea: in SQL you describe **what** you want, not **how** to loop through the data. This style is called **declarative**.

## How it works

### Database, DBMS and server

People say "database" for three related things:

| Word | Meaning |
|---|---|
| **DBMS** (database management system) | The software, for example PostgreSQL, MySQL, Oracle, SQL Server, SQLite |
| **Database server** | A running DBMS program that apps connect to over the network |
| **Database** | One named collection of tables inside that server, such as `shop` |

Databases that store data in tables and are queried with SQL are called **relational** databases. "Relational" comes from the maths word *relation*, which just means a table. Tables can also be linked to each other ("this order belongs to that customer"), which you will learn in the [Joins](#/sql/08-joins) topic.

### Why PostgreSQL?

This handbook uses **PostgreSQL** (people say "Postgres"). It is free, open source, very standards-friendly, extremely popular with Spring Boot, and full of useful extras such as JSON columns. About 90% of what you learn here works the same on MySQL, SQL Server or Oracle. When something is Postgres-only, the topic says so.

### Your first SQL

Here is a complete tiny session. Do not worry about every word yet; each statement gets its own topic later.

```sql
CREATE TABLE friends (name TEXT, city TEXT, age INT);

INSERT INTO friends VALUES
  ('Ana', 'Lisbon', 30),
  ('Ben', 'Berlin', 25),
  ('Chloe', 'Paris', 35);

SELECT name, age FROM friends WHERE age > 28;
```

```output
 name  | age
-------+-----
 Ana   |  30
 Chloe |  35
(2 rows)
```

Read it like English:

- `CREATE TABLE` makes a new drawer with three typed columns.
- `INSERT INTO ... VALUES` puts three rows in it.
- `SELECT name, age FROM friends WHERE age > 28` means "from the `friends` table, keep the rows where age is over 28, and show me only their name and age".

The answer is itself a small table. That matters: every query returns a table, so you can feed results into more queries later.

### The four families of SQL statements

| Family | Statements | What they do |
|---|---|---|
| Define structure (DDL) | `CREATE`, `ALTER`, `DROP` | Make or change tables |
| Change data (DML) | `INSERT`, `UPDATE`, `DELETE` | Add, edit, remove rows |
| Ask questions (query) | `SELECT` | Read data |
| Control | `BEGIN`, `COMMIT`, `ROLLBACK`, `GRANT` | Transactions and permissions |

### Basic grammar rules

- A statement ends with a **semicolon** `;`. It can span many lines.
- **Keywords** (`SELECT`, `FROM`) are case-insensitive. Writing them in capitals is just a habit that makes queries easier to read.
- Text values go in **single quotes**: `'Lisbon'`.
- `--` starts a comment until the end of the line. `/* ... */` comments a block.
- `||` joins text, and normal maths works:

```sql
SELECT 'Ada' || ' ' || 'Lovelace' AS full_name;
SELECT 2 + 3 * 4 AS answer;
```

```output
  full_name
--------------
 Ada Lovelace
(1 row)

 answer
--------
     14
(1 row)
```

`AS full_name` gives the result column a name. Without it, Postgres calls the column `?column?`.

## Edge cases & gotchas

### Single quotes vs double quotes

This trips up everyone coming from Java, where `"..."` is a string.

```sql
SELECT "hello";
SELECT 'hello';
```

```output
ERROR:  column "hello" does not exist

 ?column?
----------
 hello
(1 row)
```

In SQL, **single quotes mean text** and **double quotes mean a name** (of a table or column). `"hello"` asks for a column called hello.

:::edge
Surprise: `"hello"` is not a string in SQL. Use `'hello'` for values; save double quotes for awkward names.
:::

### A quote inside a text value

To put `'` inside text, write it twice:

```sql
SELECT 'It''s fine' AS msg;
```

```output
    msg
-----------
 It's fine
(1 row)
```

In application code you should never build SQL by gluing strings together anyway (see [Using SQL from Java](#/sql/15-using-sql-from-java), where this becomes a security issue called SQL injection).

### Names are folded to lower case, unless you quote them

Postgres quietly turns unquoted names into lower case. `FRIENDS`, `Friends` and `friends` are the same table. But a name created *with* double quotes keeps its exact case forever:

```sql
CREATE TABLE "Users" (id INT);
SELECT * FROM Users;      -- becomes users
SELECT * FROM "Users";
```

```output
ERROR:  relation "users" does not exist

 id
----
(0 rows)
```

Now you must type `"Users"` with quotes everywhere. The fix: always use lower-case `snake_case` names (`order_items`, `created_at`) and never quote them. Some tools (and some Java code generators) create quoted mixed-case names, which causes exactly this error. ("Relation" is Postgres's word for a table.)

:::warn
Never create tables or columns with quoted mixed-case names like `"firstName"`. Use `first_name`.
:::

### Text comparison is case-sensitive

Keywords ignore case, but **data** does not:

```sql
SELECT name FROM friends WHERE name = 'ana';
```

```output
 name
------
(0 rows)
```

`'ana'` is not `'Ana'`. You will meet `ILIKE` and `lower()` for case-insensitive search in the [SELECT topic](#/sql/05-select-and-where).

### Rows have no guaranteed order

A table is a *set* of rows, not a list. `SELECT name, age FROM friends;` happened to return Ana, Ben, Chloe in insert order on a tiny fresh table, but nothing promises that. After updates, deletes or with bigger tables, the order can change. If order matters, you must say `ORDER BY`. This is an interview favourite.

### Forgetting the semicolon

In `psql`, the Postgres command-line tool, a statement only runs when it sees `;`. Without it, psql waits for more input and the prompt changes from `shop=#` to `shop-#`. It is not frozen; type `;` and press Enter.

### Typos give clear errors: read them

```sql
SELECT * FROM frends;
SELEC * FROM friends;
```

```output
ERROR:  relation "frends" does not exist

ERROR:  syntax error at or near "SELEC"
```

"Relation does not exist" means a wrong table name (or wrong database, or quoted-case issue). "Syntax error at or near X" points at the first word Postgres could not understand. The real problem is often just *before* that word, like a missing comma.

### SQL dialects differ a little

The core (`SELECT`, `WHERE`, `JOIN`, `GROUP BY`) is standard. Details differ: Postgres and MySQL use `LIMIT 10`, SQL Server uses `TOP 10`; Postgres has `ILIKE` and `RETURNING`, others do not. When you copy SQL from the internet, check which database it was written for.

## Recap

- A database stores data safely, lets many users share it, and finds it fast; SQL is the language to talk to it.
- Data lives in **tables** made of typed **columns** and **rows**.
- SQL is declarative: you say *what* you want, the database decides *how*.
- Statements end with `;`. Keywords are case-insensitive; data is case-sensitive.
- `'single quotes'` are text, `"double quotes"` are names. Double a quote to escape it: `'It''s'`.
- Unquoted names are lower-cased; stick to `snake_case` and never quote.
- Rows have no order unless you use `ORDER BY`.

## Check yourself

:::qa Why does `SELECT "Berlin";` fail in Postgres?
Double quotes mark an identifier (a column or table name), so Postgres looks for a column called `Berlin`. Text values need single quotes: `SELECT 'Berlin';`.
:::

:::qa You created a table with `CREATE TABLE "Orders" (...)`. Why does `SELECT * FROM Orders;` say the relation does not exist?
Unquoted `Orders` is folded to lower case, `orders`. The table was created with a quoted, case-preserved name, `"Orders"`, so you must quote it every time. Better: create it as `orders`.
:::

:::qa Is `SELECT * FROM friends;` guaranteed to return rows in the order they were inserted?
No. A table is an unordered set. The order you see is whatever is fastest for the database at that moment. Use `ORDER BY` when order matters.
:::

:::qa What is the difference between PostgreSQL and SQL?
SQL is the language. PostgreSQL is one database system (a DBMS) that understands SQL, plus some extras of its own.
:::
