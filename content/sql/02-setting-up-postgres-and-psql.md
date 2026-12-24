---
title: Setting Up PostgreSQL and psql
summary: Install Postgres (app, Homebrew or Docker), connect with psql, learn the handful of backslash commands you need, and load the sample shop database.
level: beginner
---

## Why do we need this?

You cannot learn SQL by reading alone. You need a real database where you can type a query, see the answer, break something and try again. Many beginners lose an evening here: they install Postgres, type `psql`, and get an error such as *"role does not exist"* or *"connection refused"*. Then they give up before writing a single `SELECT`.

This topic gets you from nothing to a running Postgres with a sample database called `shop`, which every later topic in this section uses. It also explains the errors you are most likely to hit on day one, so they do not stop you.

:::why
A local Postgres plus `psql` gives you a safe playground to practise every example, and knowing the first-day errors saves you hours.
:::

## The idea in plain words

Postgres works like a **restaurant kitchen** and its customers.

- The **server** is the kitchen. It runs in the background, holds all the data, and waits for orders on a "door number" called a **port** (5432 by default).
- A **client** is a customer who walks in and orders. `psql` (a terminal tool), pgAdmin or DBeaver (graphical tools), and your Spring Boot app are all clients.
- To get in you need a **role** (a user name, with a password if one is set) and you must pick a **database** (which "menu" you are ordering from).

```text
  psql / DBeaver / Spring app   --- host:port, user, password, database --->   Postgres server
          (clients)                                                          (kitchen on :5432)
```

If the kitchen is closed (server not running), or the guard does not know your name (wrong role), you get turned away at the door. That is what most setup errors mean.

## How it works

### Pick one way to install

| Option | Good for | Start it |
|---|---|---|
| **Postgres.app** (macOS) | Simplest on a Mac: one app, click "Start" | Open the app |
| **Homebrew** (macOS/Linux) | Terminal users | `brew services start postgresql@17` |
| **Docker** | Same setup on every machine, easy to throw away | `docker run ...` (below) |
| **Official installer** (Windows) | Windows | Installs a service that starts automatically |

Homebrew:

```bash
brew install postgresql@17
brew services start postgresql@17
psql postgres          # connect to the built-in "postgres" database
```

Docker (remember `-v`, explained in the gotchas):

```bash
docker run --name pg -d -p 5432:5432 \
  -e POSTGRES_PASSWORD=secret \
  -v pgdata:/var/lib/postgresql/data \
  postgres:17

psql -h localhost -U postgres     # password: secret
```

Any version from 14 up is fine for this handbook.

### Connecting with psql

`psql` takes four facts: host, port, user and database.

```bash
psql -h localhost -p 5432 -U postgres -d shop
# or the same thing as one URL:
psql postgresql://postgres:secret@localhost:5432/shop
```

You land at a prompt that shows the current database, for example `shop=#`. Type SQL and end it with `;`.

### The backslash commands worth knowing

Commands starting with `\` are **psql commands**, not SQL. psql handles them itself; they never reach the server.

| Command | What it does |
|---|---|
| `\l` | List databases |
| `\c shop` | Connect to database `shop` |
| `\dt` | List tables in the current database |
| `\d customers` | Describe a table: columns, types, indexes, keys |
| `\x` | Toggle "expanded" output (one column per line) for wide rows |
| `\timing` | Show how long each query takes |
| `\i file.sql` | Run SQL from a file |
| `\e` | Open the last query in your editor |
| `\?` / `\h SELECT` | Help for psql commands / for an SQL statement |
| `\q` | Quit |

### Create the sample `shop` database

Run this once. Later topics assume it exists.

```sql
CREATE DATABASE shop;
```

Then `\c shop` and paste the script below (or save it as `shop.sql` and run `\i shop.sql`).

```sql title="shop.sql"
CREATE TABLE customers (
  id    INT PRIMARY KEY,
  name  TEXT NOT NULL,
  city  TEXT,
  email TEXT UNIQUE
);
CREATE TABLE products (
  id       INT PRIMARY KEY,
  name     TEXT NOT NULL,
  category TEXT NOT NULL,
  price    NUMERIC(8,2) NOT NULL
);
CREATE TABLE orders (
  id          INT PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id),
  ordered_at  DATE NOT NULL,
  status      TEXT NOT NULL
);
CREATE TABLE order_items (
  order_id   INT REFERENCES orders(id),
  product_id INT REFERENCES products(id),
  quantity   INT NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

INSERT INTO customers VALUES
  (1, 'Ana',   'Lisbon', 'ana@mail.com'),
  (2, 'Ben',   'Berlin', 'ben@mail.com'),
  (3, 'Chloe', 'Paris',  NULL),
  (4, 'Dev',   'Berlin', 'dev@mail.com'),
  (5, 'Eva',   NULL,     'eva@mail.com');
INSERT INTO products VALUES
  (1, 'Laptop', 'electronics', 1200.00),
  (2, 'Mouse',  'electronics',   25.50),
  (3, 'Desk',   'furniture',    300.00),
  (4, 'Chair',  'furniture',    150.00),
  (5, 'Pen',    'stationery',     2.00),
  (6, 'Lamp',   'furniture',     45.00);
INSERT INTO orders VALUES
  (1, 1, '2026-01-05', 'shipped'),
  (2, 1, '2026-02-10', 'pending'),
  (3, 2, '2026-02-11', 'shipped'),
  (4, 4, '2026-03-01', 'cancelled'),
  (5, 2, '2026-03-15', 'shipped');
INSERT INTO order_items VALUES
  (1, 1, 1), (1, 2, 2), (2, 5, 10), (3, 3, 1), (3, 4, 2), (4, 2, 1), (5, 1, 1);
```

Check it worked:

```sql
SELECT count(*) FROM customers;
```

```output
 count
-------
     5
(1 row)
```

Some rows are deliberately awkward: Chloe has no email, Eva has no city, Chloe and Eva have never ordered, and nobody has bought the Lamp. Those gaps are what make NULLs, outer joins and grouping interesting later.

### Graphical tools

You do not have to live in the terminal. **pgAdmin** (official, free), **DBeaver** (free, works with every database) and the **IntelliJ IDEA Database** tool all connect with the same host, port, user, password and database. They are great for browsing tables. Still learn basic `psql`: it is always available on servers where there is no GUI.

### Connection URL vs JDBC URL

The same database is written two ways:

```text
postgresql://postgres:secret@localhost:5432/shop      <- psql, most tools
jdbc:postgresql://localhost:5432/shop                 <- Java / Spring Boot
```

In Spring Boot you put the JDBC form in `spring.datasource.url`, and user and password in their own properties (see the Spring topic on [JDBC and DataSources](#/spring/25-jdbc-datasource-and-connection-pools)).

## Edge cases & gotchas

### "Connection refused" or "No such file or directory"

```output
psql: error: connection to server on socket "/tmp/.s.PGSQL.5432" failed: No such file or directory
        Is the server running locally and accepting connections on that socket?
```

The kitchen is closed. The server is not running, or is running on a different port. Start it (`brew services start postgresql@17`, open Postgres.app, or `docker start pg`). With Docker, also pass `-h localhost`, because the socket file only exists for a local install.

### `role "postgres" does not exist`

Homebrew and Postgres.app create the first role with **your computer user name**, not `postgres`. So `psql -U postgres` fails. Either connect as yourself (`psql postgres`) or create the role:

```sql
CREATE ROLE postgres WITH LOGIN SUPERUSER PASSWORD 'secret';
```

### `database "yourname" does not exist`

If you type plain `psql` with no database, psql tries a database with the same name as your user. On a fresh install that does not exist. Name one explicitly: `psql postgres` (the built-in database) or `psql shop`.

### `password authentication failed for user "postgres"`

Wrong password, or you are connecting to a *different* Postgres than you think. A classic: Homebrew Postgres and a Docker Postgres both want port 5432. Only one can have it, and you are talking to the other. Stop one, or run Docker on another port with `-p 5433:5432` and connect with `-p 5433`.

### Docker without a volume loses your data

Without `-v pgdata:/var/lib/postgresql/data`, the data lives inside the container. `docker rm pg` throws it away. The named volume keeps it safe across container restarts and removals.

:::warn
For learning, losing data is annoying. For anything real, it is a disaster. Always mount a volume for Postgres in Docker.
:::

### The prompt changed and nothing runs

psql's prompt tells you what it is waiting for:

```text
shop=#   ready for a new statement
shop-#   inside a statement, waiting for more (you forgot ;)
shop'#   inside a '...' string (you have an unclosed quote)
shop(#   inside parentheses (you have an unclosed bracket)
```

Close what is open, or press `Ctrl+C` to throw away the half-typed statement.

### You cannot drop the database you are connected to

```sql
DROP DATABASE postgres;   -- while connected to postgres
```

```output
ERROR:  cannot drop the currently open database
```

Connect to another database first (`\c postgres`, then `DROP DATABASE shop;`). If other sessions such as your Spring app are still connected, the drop also fails until they disconnect. On Postgres 13+ you can use `DROP DATABASE shop WITH (FORCE);`.

### Backslash commands are not SQL

`\dt` works in psql but fails if you send it from Java or pgAdmin's query tool, because the server has never heard of it. The SQL way to list tables is to query the catalog: `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';`.

### Wide rows wrap into a mess

Tables with many columns wrap badly in a narrow terminal. Turn on `\x` for expanded display (one `column | value` line each), or `\x auto` so psql switches only when needed.

## Recap

- Postgres is a **server**; psql, GUIs and your app are **clients** that connect with host, port, user, password and database.
- Install with Postgres.app, Homebrew, Docker (with a volume!) or the Windows installer.
- `\l`, `\c`, `\dt`, `\d table`, `\x`, `\timing`, `\q` cover most daily psql use. They are psql-only, not SQL.
- Homebrew and Postgres.app use your OS user name as the first role; Docker uses `postgres`.
- Most first-day errors are "server not running", "wrong role/database name" or "two Postgres on one port".
- Create the `shop` database from `shop.sql`; the rest of this section uses it.

## Check yourself

:::qa You type `psql` and get `database "maria" does not exist`. What happened?
With no database given, psql connects to a database named after your user (`maria`). It does not exist on a fresh install. Use `psql postgres` or `psql shop`.
:::

:::qa Why might `psql -h localhost -U postgres` reject a password you are sure is right?
You may be reaching a different Postgres. If two installs (for example Homebrew and Docker) both use port 5432, only one gets it. Check what is listening on the port, or run one on another port.
:::

:::qa What does the prompt `shop-#` mean?
psql is still inside a statement and waiting for the rest, usually because you have not typed the closing `;` yet.
:::

:::qa Your Spring app sends `\dt` to list tables and gets a syntax error. Why?
Backslash commands are understood only by the psql program, not by the server. Query `information_schema.tables` (or `pg_catalog`) instead.
:::
