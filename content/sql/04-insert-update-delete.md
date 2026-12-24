---
title: INSERT, UPDATE and DELETE
summary: Add, change and remove rows safely: column lists, defaults, multi-row inserts, WHERE on updates, TRUNCATE, and the classic "forgot the WHERE" disaster.
level: beginner
---

## Why do we need this?

A table that never changes is not very useful. Customers sign up, prices go up, orders get cancelled, old data gets cleaned out. You need a way to **add** rows, **change** rows and **remove** rows.

Doing that by hand in a spreadsheet is risky: you click the wrong row, sort one column but not the others, or delete a line you meant to keep. SQL gives you three precise statements instead:

```sql
INSERT INTO tasks (title) VALUES ('Buy milk');          -- add
UPDATE tasks SET done = true WHERE id = 1;              -- change
DELETE FROM tasks WHERE done = true;                    -- remove
```

Each one says exactly which rows it touches, the database checks every rule on the table while doing it, and it tells you how many rows were affected. The catch: these statements do exactly what you say. If you forget to say *which* rows, they happily change *all* of them. Most of this topic is about doing it safely.

:::why
INSERT, UPDATE and DELETE change data precisely and with all the table's rules checked, as long as you are explicit about which rows you mean.
:::

## The idea in plain words

Think of a table as a **class register** a teacher keeps.

- **INSERT** writes a new student on a fresh line. You fill in the boxes you know; the rest get their pre-printed default or stay blank.
- **UPDATE** is the correction pen. You say *which* lines (`WHERE name = 'Ben'`) and *what* to change (`SET grade = 'A'`).
- **DELETE** crosses lines out. Again, *which* lines is the whole question.

```text
 UPDATE tasks          <- which register
 SET    done = true    <- what to change
 WHERE  id = 1;        <- on which lines  (leave this out = EVERY line!)
```

The `WHERE` part works exactly like the filter in a `SELECT`. A good habit: write the `SELECT ... WHERE` first, check the rows it returns, then turn it into an `UPDATE` or `DELETE` with the same `WHERE`.

## How it works

We use a small to-do table:

```sql
CREATE TABLE tasks (
  id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title    TEXT NOT NULL,
  done     BOOLEAN NOT NULL DEFAULT false,
  priority INT DEFAULT 3
);
```

### INSERT: one row, many rows, defaults

```sql
INSERT INTO tasks (title) VALUES ('Buy milk');

INSERT INTO tasks (title, priority) VALUES
  ('Pay rent', 1),
  ('Call mum', 2),
  ('Water plants', DEFAULT);

SELECT * FROM tasks;
```

```output
INSERT 0 1

INSERT 0 3

 id |    title     | done | priority
----+--------------+------+----------
  1 | Buy milk     | f    |        3
  2 | Pay rent     | f    |        1
  3 | Call mum     | f    |        2
  4 | Water plants | f    |        3
(4 rows)
```

- The list after the table name, `(title, priority)`, says which columns you are filling, in order.
- Columns you leave out get their `DEFAULT` (`done` became `false`, `priority` became `3`), or `NULL` if there is no default. The identity `id` fills itself.
- The keyword `DEFAULT` in a value spot means "use the default here".
- One statement with many value groups is much faster than many single inserts.
- psql reports `INSERT 0 3`: the `0` is a historical leftover (always 0 today); the `3` is the number of rows inserted.

### Getting generated values back: RETURNING

You often need the new id straight away (for example to return it from a REST API). Postgres can hand back columns of the rows it just wrote:

```sql
INSERT INTO tasks (title) VALUES ('Book flights') RETURNING id, done;
```

```output
 id | done
----+------
  5 | f
(1 row)
```

`RETURNING` is Postgres-specific but very handy. It also works on `UPDATE` and `DELETE`.

### UPDATE: change some columns on some rows

```sql
UPDATE tasks SET done = true WHERE id = 1;

UPDATE tasks
SET priority = priority - 1,
    title    = title || '!'
WHERE priority <= 2;

SELECT * FROM tasks ORDER BY id;
```

```output
UPDATE 1

UPDATE 2

 id |    title     | done | priority
----+--------------+------+----------
  1 | Buy milk     | t    |        3
  2 | Pay rent!    | f    |        0
  3 | Call mum!    | f    |        1
  4 | Water plants | f    |        3
  5 | Book flights | f    |        3
(5 rows)
```

- `SET` can change several columns at once, separated by commas.
- The right side can use the row's **current** values (`priority - 1`, `title || '!'`).
- `UPDATE 2` tells you how many rows matched. Always glance at that number: if you expected 1 and see 5,000, something is wrong.

### DELETE: remove rows

```sql
DELETE FROM tasks WHERE done = true;
SELECT id, title FROM tasks ORDER BY id;
```

```output
DELETE 1

 id |    title
----+--------------
  2 | Pay rent!
  3 | Call mum!
  4 | Water plants
  5 | Book flights
(4 rows)
```

### TRUNCATE: empty a whole table fast

```sql
TRUNCATE tasks;                     -- remove all rows, keep the table
TRUNCATE tasks RESTART IDENTITY;    -- ...and reset the id counter to 1
```

| | `DELETE FROM t` | `TRUNCATE t` |
|---|---|---|
| Can filter with `WHERE` | Yes | No, always everything |
| Speed on big tables | Slow (row by row) | Very fast |
| Fires row triggers | Yes | No |
| Resets identity counter | No | Only with `RESTART IDENTITY` |
| Undo inside a transaction | Yes | Yes, in Postgres |

### The safety net: do it inside a transaction

A transaction lets you try a change, look at the result, and undo it if it is wrong (full details in the [Transactions](#/sql/13-transactions-and-isolation) topic):

```sql
BEGIN;
UPDATE tasks SET title = 'everything';     -- oops, no WHERE
SELECT id, title FROM tasks ORDER BY id;   -- every row says 'everything'
ROLLBACK;                                  -- undo it all
```

After `ROLLBACK`, the table is exactly as before. If the change is right, type `COMMIT` instead.

## Edge cases & gotchas

### Forgetting the WHERE changes every row

```sql
BEGIN;
UPDATE tasks SET title = 'everything';
```

```output
BEGIN

UPDATE 5
```

No error, no warning. All five rows now have the same title. Outside a transaction this is permanent. The same goes for `DELETE FROM tasks;`.

:::warn
Before any UPDATE or DELETE on real data: run the same WHERE as a SELECT first, and wrap the change in BEGIN ... COMMIT so you can ROLLBACK if the row count looks wrong.
:::

### `WHERE column = NULL` matches nothing

```sql
UPDATE tasks SET done = true WHERE priority = NULL;
UPDATE tasks SET done = true WHERE priority IS NULL;
```

```output
UPDATE 0

UPDATE 1
```

`NULL` means "unknown", and "is unknown equal to unknown?" is itself unknown, not true. So `= NULL` never matches. Always use `IS NULL` / `IS NOT NULL`. (The [SELECT topic](#/sql/05-select-and-where) covers NULL logic in depth.)

### INSERT without a column list is fragile

```sql
INSERT INTO tasks VALUES ('Oops');
```

```output
ERROR:  invalid input syntax for type integer: "Oops"
```

With no column list, values go to columns **in table order**, starting with `id`. Even when it works, the statement breaks or silently fills the wrong column as soon as someone adds or reorders a column. Always name the columns.

### Column and value counts must match

```sql
INSERT INTO tasks (title, priority) VALUES ('Missing title?');
INSERT INTO things VALUES (1, 'x', 'extra');     -- things has 2 columns
```

```output
ERROR:  INSERT has more target columns than expressions

ERROR:  INSERT has more expressions than target columns
```

### NOT NULL is checked, and the error shows the row

```sql
INSERT INTO tasks (title) VALUES (NULL);
```

```output
ERROR:  null value in column "title" of relation "tasks" violates not-null constraint
DETAIL:  Failing row contains (6, null, f, 3).
```

The `DETAIL` line shows the full row Postgres tried to write, defaults included, which makes these easy to debug.

### Failed inserts still use up ids, so ids have gaps

Look at the row above: it was going to get id `6`. The insert failed, but the counter had already moved on. The next successful insert gets `7`:

```sql
INSERT INTO tasks (title) VALUES ('O''Brien report');
SELECT id, title FROM tasks ORDER BY id;
```

```output
 id |     title
----+----------------
  2 | Pay rent!
  3 | Call mum!
  4 | Water plants
  5 | Book flights
  7 | O'Brien report
(5 rows)
```

Identity and serial counters never go backwards, even on rollback, because that would force every inserter to wait for the others. Gaps are normal. Never use ids to count rows or to mean "the 6th customer". (Note also `'O''Brien'`: a doubled quote puts one `'` in the text.)

### Foreign keys can block deletes and inserts

In the `shop` database, orders point to customers:

```sql
DELETE FROM customers WHERE id = 1;      -- Ana has orders
DELETE FROM customers WHERE id = 3;      -- Chloe has none
INSERT INTO orders VALUES (9, 42, '2026-04-01', 'pending');
```

```output
ERROR:  update or delete on table "customers" violates foreign key constraint "orders_customer_id_fkey" on table "orders"
DETAIL:  Key (id)=(1) is still referenced from table "orders".

DELETE 1

ERROR:  insert or update on table "orders" violates foreign key constraint "orders_customer_id_fkey"
DETAIL:  Key (customer_id)=(42) is not present in table "customers".
```

This is the database protecting you from orphaned orders. You decide the behaviour with `ON DELETE` rules, covered in [Keys and Constraints](#/sql/10-keys-and-constraints).

### Swapping two columns just works

```sql
CREATE TABLE pair (a INT, b INT);
INSERT INTO pair VALUES (1, 2);
UPDATE pair SET a = b, b = a;
SELECT * FROM pair;
```

```output
 a | b
---+---
 2 | 1
(1 row)
```

Every expression on the right of `SET` sees the row's **old** values, so there is no need for a temporary variable as in Java. (MySQL is different here: it applies the assignments left to right.)

### "UPDATE 0" is not an error

```sql
UPDATE customers SET city = 'Porto' WHERE name = 'Nobody';
```

```output
UPDATE 0
```

No rows matched, so nothing changed, and the statement still "succeeded". In application code, check the affected-row count (JDBC's `executeUpdate()` returns it) when "nothing changed" should be treated as "not found".

### Text that looks like a number is converted for you

```sql
INSERT INTO things (a, b) VALUES ('7', 'ok');       -- a is INT
INSERT INTO things (a) VALUES ('seven');
```

```output
INSERT 0 1

ERROR:  invalid input syntax for type integer: "seven"
```

A quoted literal is converted to the column's type if it can be. That is convenient, but do not rely on it from application code: send real numbers with the correct type.

## Recap

- `INSERT INTO t (cols) VALUES (...), (...)`: always name the columns; missing ones get `DEFAULT` or `NULL`.
- `RETURNING` gives back generated ids and values (Postgres).
- `UPDATE t SET col = expr WHERE ...` and `DELETE FROM t WHERE ...`: the `WHERE` decides everything.
- No `WHERE` means every row. Test with `SELECT` first and use `BEGIN` ... `ROLLBACK`/`COMMIT`.
- Use `IS NULL`, never `= NULL`.
- Ids can have gaps; failed inserts still consume counter values.
- `TRUNCATE` empties a table fast; add `RESTART IDENTITY` to reset ids.
- Foreign keys stop you deleting parents that still have children, and inserting children with no parent.

## Check yourself

:::qa What does `DELETE FROM orders;` do?
It deletes every row in `orders`. There is no confirmation. Unless you are inside a transaction you can roll back, the data is gone.
:::

:::qa After `UPDATE tasks SET done = true WHERE priority = NULL;` Postgres says `UPDATE 0`, though some tasks have no priority. Why?
Comparing anything with `= NULL` gives unknown, never true, so no row matches. Use `WHERE priority IS NULL`.
:::

:::qa Ids in your table go 1, 2, 3, 5, 6. Nobody deleted row 4. How?
An insert that would have got id 4 failed or was rolled back. Identity/serial counters are not rolled back, so the value was used up. Gaps are normal and harmless.
:::

:::qa What is in the table after `UPDATE pair SET a = b, b = a;` if the row was `(1, 2)`?
`(2, 1)`. In Postgres every right-hand side reads the old row values, so the swap works in one statement.
:::

:::qa Why is `INSERT INTO users VALUES (...)` without a column list a bad habit?
Values are matched to columns by table position. Adding, removing or reordering a column breaks the statement, or worse, silently puts values in the wrong columns.
:::
