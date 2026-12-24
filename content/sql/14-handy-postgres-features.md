---
title: Handy PostgreSQL Features
summary: Upserts with ON CONFLICT, RETURNING, JSONB, arrays, generate_series, window functions (row_number, rank, running totals, lag) and views, with their gotchas.
level: intermediate
---

## Why do we need this?

With plain standard SQL, some everyday jobs are clumsy:

- "Insert this product, or update it if it already exists" takes a SELECT, an `if` in Java, then an INSERT or an UPDATE, and it breaks under concurrency (two requests both see "not there" and both insert).
- "Top 2 products in each category" or "a running total by date" need awkward self-joins.
- "Store some flexible extra fields without a migration" seems to need a new table.
- "Show every day of the month, even days with zero orders" needs a calendar table.

```java
// ❌ racy upsert
if (repo.existsBySku(sku)) repo.updateQty(sku, qty);
else repo.insert(sku, qty);      // two threads can both get here
```

Postgres has well-designed answers for each of these: `ON CONFLICT` for upserts, window functions for rankings and running totals, `JSONB` for flexible data, arrays, and `generate_series` for calendars. They save a lot of Java code and are among the main reasons teams pick Postgres.

:::why
A few Postgres features (upsert, RETURNING, JSONB, window functions, generate_series) turn multi-step, race-prone application code into one clear, safe SQL statement.
:::

## The idea in plain words

- **Upsert** (`ON CONFLICT`): "put this on the shelf; if that slot is already taken, do *this* instead". The check and the action happen as one step, so there is no gap for a race.
- **RETURNING**: "and hand me back what you just wrote", so you do not need a second query.
- **JSONB**: a column that holds a small JSON document. Postgres can look inside it, filter on it and index it.
- **Window functions**: like `GROUP BY`, they look at a group of related rows, but they do **not** squash the rows. Every row keeps its own line and *also* gets a value computed from its group: its rank, a running total, the previous row's value.

```text
 GROUP BY category           ->  3 rows (one per category)
 OVER (PARTITION BY category) ->  6 rows (each product, plus a per-category value)
```

## How it works

### Upsert: INSERT ... ON CONFLICT

```sql
CREATE TABLE stock (sku TEXT PRIMARY KEY, qty INT NOT NULL);
INSERT INTO stock (sku, qty) VALUES ('PEN', 10);

INSERT INTO stock (sku, qty) VALUES ('PEN', 5);                            -- plain insert
INSERT INTO stock (sku, qty) VALUES ('PEN', 5) ON CONFLICT (sku) DO NOTHING;
```

```output
ERROR:  duplicate key value violates unique constraint "stock_pkey"
DETAIL:  Key (sku)=(PEN) already exists.

INSERT 0 0
```

`DO NOTHING` skips the conflicting row quietly (`INSERT 0 0`). `DO UPDATE` changes the existing row instead. `EXCLUDED` refers to the row you *tried* to insert:

```sql
INSERT INTO stock (sku, qty) VALUES ('PEN', 5), ('INK', 3)
ON CONFLICT (sku) DO UPDATE SET qty = stock.qty + EXCLUDED.qty
RETURNING sku, qty;
```

```output
 sku | qty
-----+-----
 PEN |  15
 INK |   3
(2 rows)
```

PEN existed, so 10 + 5 = 15. INK was new, so it was inserted. One statement, safe under concurrency. `ON CONFLICT (sku)` needs a unique constraint or unique index on `sku`.

### RETURNING

Works on `INSERT`, `UPDATE` and `DELETE`, and returns rows just like a SELECT:

```sql
DELETE FROM stock WHERE qty < 5 RETURNING sku;
```

```output
 sku
-----
 INK
(1 row)
```

Very useful for getting generated ids, or for "delete and tell me what you deleted" in one round trip.

### JSONB

```sql
CREATE TABLE events (id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, payload JSONB NOT NULL);
INSERT INTO events (payload) VALUES
  ('{"type": "signup", "user": {"id": 7, "plan": "pro"}, "tags": ["web", "promo"]}'),
  ('{"type": "login",  "user": {"id": 7}}'),
  ('{"type": "signup", "user": {"id": 8, "plan": "free"}}');

SELECT payload->>'type'             AS type,
       payload->'user'->>'plan'     AS plan,
       payload #>> '{user,id}'      AS user_id
FROM events ORDER BY id;
```

```output
  type  | plan | user_id
--------+------+---------
 signup | pro  | 7
 login  |      | 7
 signup | free | 8
(3 rows)
```

| Operator | Meaning |
|---|---|
| `->'key'` | get a field **as JSON** (for chaining deeper) |
| `->>'key'` | get a field **as text** (for comparing and printing) |
| `#>> '{a,b}'` | follow a path, return text |
| `@>` | "contains this JSON" (can use a GIN index) |
| `?` | "has this top-level key" |
| `\|\|` | merge two JSON objects |

```sql
SELECT id FROM events WHERE payload @> '{"type": "signup"}' ORDER BY id;
CREATE INDEX events_payload_gin ON events USING gin (payload);   -- speeds up @> and ?
```

```output
 id
----
  1
  3
(2 rows)
```

Changing part of a document:

```sql
UPDATE events SET payload = jsonb_set(payload, '{user,plan}', '"team"')
WHERE id = 1 RETURNING payload->'user' AS u;
```

```output
             u
---------------------------
 {"id": 7, "plan": "team"}
(1 row)
```

Use `JSONB` (binary, indexable) rather than `JSON` (stored as plain text). Keep core, frequently queried fields in normal typed columns, and use JSONB for genuinely flexible extras.

### Arrays

```sql
CREATE TABLE notes (id INT PRIMARY KEY, labels TEXT[] NOT NULL DEFAULT '{}');
INSERT INTO notes VALUES (1, ARRAY['work', 'urgent']), (2, '{home}'), (3, '{}');

SELECT id, labels, cardinality(labels) AS n, labels[1] AS first FROM notes ORDER BY id;
SELECT id FROM notes WHERE 'urgent' = ANY (labels);
```

```output
 id |    labels     | n | first
----+---------------+---+-------
  1 | {work,urgent} | 2 | work
  2 | {home}        | 1 | home
  3 | {}            | 0 |
(3 rows)

 id
----
  1
(1 row)
```

Arrays are fine for small, simple lists that you always read together. If you need foreign keys, per-item data or "count by label" reports, use a link table ([Relationships](#/sql/11-relationships-and-normalization)).

### generate_series: numbers and calendars

```sql
SELECT d::date AS day, count(o.id) AS orders
FROM generate_series('2026-02-09'::date, '2026-02-12'::date, interval '1 day') AS d
LEFT JOIN orders o ON o.ordered_at = d::date
GROUP BY d ORDER BY d;
```

```output
    day     | orders
------------+--------
 2026-02-09 |      0
 2026-02-10 |      1
 2026-02-11 |      1
 2026-02-12 |      0
(4 rows)
```

`generate_series` produces rows from nothing: numbers (`generate_series(1, 100)`) or timestamps. LEFT JOIN your data onto it and days with no orders still appear with 0. Also great for creating test data quickly.

### Window functions

The syntax is `function() OVER (PARTITION BY ... ORDER BY ...)`. `PARTITION BY` is the group (optional), and `ORDER BY` is the order inside the group.

```sql
SELECT name, category, price,
       row_number() OVER (PARTITION BY category ORDER BY price DESC) AS rn,
       rank()       OVER (ORDER BY price DESC)                       AS overall_rank
FROM products
ORDER BY category, price DESC;
```

```output
  name  |  category   |  price  | rn | overall_rank
--------+-------------+---------+----+--------------
 Laptop | electronics | 1200.00 |  1 |            1
 Mouse  | electronics |   25.50 |  2 |            5
 Desk   | furniture   |  300.00 |  1 |            2
 Chair  | furniture   |  150.00 |  2 |            3
 Lamp   | furniture   |   45.00 |  3 |            4
 Pen    | stationery  |    2.00 |  1 |            6
(6 rows)
```

All six products are still there. `rn` restarts at 1 in each category; `overall_rank` ranks across all products.

**Top N per group**: wrap it and filter on the row number:

```sql
SELECT * FROM (
  SELECT name, category, price,
         row_number() OVER (PARTITION BY category ORDER BY price DESC) AS rn
  FROM products
) t
WHERE rn <= 2
ORDER BY category, rn;
```

```output
  name  |  category   |  price  | rn
--------+-------------+---------+----
 Laptop | electronics | 1200.00 |  1
 Mouse  | electronics |   25.50 |  2
 Desk   | furniture   |  300.00 |  1
 Chair  | furniture   |  150.00 |  2
 Pen    | stationery  |    2.00 |  1
(5 rows)
```

**Share of a group total**: an aggregate with `OVER` keeps the rows:

```sql
SELECT name, category, price,
       round(100 * price / sum(price) OVER (PARTITION BY category), 1) AS pct_of_category
FROM products ORDER BY category, price DESC;
```

```output
  name  |  category   |  price  | pct_of_category
--------+-------------+---------+-----------------
 Laptop | electronics | 1200.00 |            97.9
 Mouse  | electronics |   25.50 |             2.1
 Desk   | furniture   |  300.00 |            60.6
 Chair  | furniture   |  150.00 |            30.3
 Lamp   | furniture   |   45.00 |             9.1
 Pen    | stationery  |    2.00 |           100.0
(6 rows)
```

**Compare with the previous row**: `lag` and `lead`:

```sql
SELECT id, ordered_at,
       lag(ordered_at) OVER (ORDER BY ordered_at) AS previous,
       ordered_at - lag(ordered_at) OVER (ORDER BY ordered_at) AS days_gap
FROM orders ORDER BY ordered_at;
```

```output
 id | ordered_at |  previous  | days_gap
----+------------+------------+----------
  1 | 2026-01-05 |            |
  2 | 2026-02-10 | 2026-01-05 |       36
  3 | 2026-02-11 | 2026-02-10 |        1
  4 | 2026-03-01 | 2026-02-11 |       18
  5 | 2026-03-15 | 2026-03-01 |       14
(5 rows)
```

### Views and materialized views

A **view** is a saved query you can select from like a table. It runs the query fresh each time:

```sql
CREATE VIEW active_customers AS
SELECT c.id, c.name, count(o.id) AS orders
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE o.status <> 'cancelled'
GROUP BY c.id;

SELECT * FROM active_customers ORDER BY id;
```

```output
 id | name | orders
----+------+--------
  1 | Ana  |      2
  2 | Ben  |      2
(2 rows)
```

A **materialized view** stores the result, like a cached snapshot. It is fast to read but only updates when you say `REFRESH MATERIALIZED VIEW` (see gotchas).

## Edge cases & gotchas

### ON CONFLICT cannot touch the same row twice in one statement

```sql
INSERT INTO stock (sku, qty) VALUES ('PEN', 1), ('PEN', 2)
ON CONFLICT (sku) DO UPDATE SET qty = EXCLUDED.qty;
```

```output
ERROR:  ON CONFLICT DO UPDATE command cannot affect row a second time
```

Batch upserts built from a list in Java often contain duplicates. De-duplicate the batch first (for example with a `Map` keyed by sku) or aggregate with `GROUP BY` in a subquery.

### RETURNING with DO NOTHING returns nothing for skipped rows

```sql
INSERT INTO stock (sku, qty) VALUES ('PAD', 1) ON CONFLICT DO NOTHING RETURNING sku;
INSERT INTO stock (sku, qty) VALUES ('PAD', 1) ON CONFLICT DO NOTHING RETURNING sku;
```

```output
 sku
-----
 PAD
(1 row)

 sku
-----
(0 rows)
```

The second time there is no id to hand back. Code like "insert-or-get and return the id" must then run a SELECT, or use `DO UPDATE SET sku = EXCLUDED.sku` (a no-op update) so RETURNING always gives a row.

### `->` returns JSON, `->>` returns text, and neither is a number

```sql
SELECT id FROM events WHERE payload->'user'->>'id' = 7;
SELECT id FROM events WHERE (payload->'user'->>'id')::int = 7 ORDER BY id;
```

```output
ERROR:  operator does not exist: text = integer
DETAIL:  No operator of that name accepts the given argument types.

 id
----
  1
  2
(2 rows)
```

`->>` always gives text. Cast it for numeric comparison or sorting, or you get errors, or text ordering (`'10' < '9'`). With `@>` you can compare typed JSON directly: `payload @> '{"user": {"id": 7}}'`.

### A wrong JSON path silently returns NULL

```sql
SELECT id FROM events WHERE payload->>'plan' = 'pro';
```

```output
 id
----
(0 rows)
```

`plan` is inside `user`, not at the top level. JSONB has no schema, so a typo in a key name is not an error, just an empty result. This is the price of flexibility. Keep important fields in real columns, and consider `CHECK` constraints on JSON structure.

### JSONB normalizes your document

```sql
SELECT '{"a": 1, "a": 2}'::jsonb AS dup_keys,
       '{"b":1,  "a":2}'::jsonb AS reordered,
       '{"b":1,  "a":2}'::json  AS json_kept;
```

```output
 dup_keys |    reordered     |    json_kept
----------+------------------+-----------------
 {"a": 2} | {"a": 2, "b": 1} | {"b":1,  "a":2}
(1 row)
```

JSONB keeps only the last duplicate key, reorders keys and drops whitespace. If you must store a document exactly as received (for example a webhook body whose signature you verify), use `JSON` or `TEXT`.

### Array indexes start at 1, and out-of-range gives NULL

```sql
SELECT labels[0] AS zero, labels[5] AS five FROM notes WHERE id = 1;
```

```output
 zero | five
------+------
      |
(1 row)
```

Not 0-based like Java, and no `ArrayIndexOutOfBoundsException`: just NULL.

### unnest drops rows with empty arrays

```sql
SELECT id, unnest(labels) AS label FROM notes ORDER BY id;
```

```output
 id | label
----+--------
  1 | work
  1 | urgent
  2 | home
(3 rows)
```

Note 3 had an empty array and disappeared completely. Use `LEFT JOIN LATERAL unnest(labels) AS l(label) ON true` to keep it with a NULL label.

### Window functions are not allowed in WHERE

```sql
SELECT name FROM products WHERE row_number() OVER (ORDER BY price) <= 2;
```

```output
ERROR:  window functions are not allowed in WHERE
```

Window functions are computed after `WHERE`, `GROUP BY` and `HAVING`. Filter on them in an outer query or CTE, as in the top-N example.

### row_number, rank and dense_rank differ on ties

```sql
-- scores: a 90, b 80, c 80, d 70
SELECT player, pts,
       row_number() OVER (ORDER BY pts DESC) AS row_number,
       rank()       OVER (ORDER BY pts DESC) AS rank,
       dense_rank() OVER (ORDER BY pts DESC) AS dense_rank
FROM scores;
```

```output
 player | pts | row_number | rank | dense_rank
--------+-----+------------+------+------------
 a      |  90 |          1 |    1 |          1
 b      |  80 |          2 |    2 |          2
 c      |  80 |          3 |    2 |          2
 d      |  70 |          4 |    4 |          3
(4 rows)
```

`row_number` always gives unique numbers (and which of the tied rows gets 2 or 3 is arbitrary unless you add a tie-breaker). `rank` gives ties the same number and then skips. `dense_rank` gives ties the same number without gaps. "Top 3 scores including ties" needs `dense_rank`.

:::interview
"Find the second-highest salary" is a classic. `dense_rank() OVER (ORDER BY salary DESC) = 2` in a subquery handles ties correctly; `LIMIT 1 OFFSET 1` does not.
:::

### Running totals jump on ties

```sql
SELECT player, pts, sum(pts) OVER (ORDER BY pts) AS running FROM scores ORDER BY pts;
```

```output
 player | pts | running
--------+-----+---------
 d      |  70 |      70
 b      |  80 |     230
 c      |  80 |     230
 a      |  90 |     320
(4 rows)
```

Surprise: b shows 230, not 150. With `ORDER BY` in `OVER`, the default window frame is "`RANGE` up to the current row, **including all rows tied with it**". Ask for a row-by-row frame (and add a tie-breaker):

```sql
SELECT player, pts,
       sum(pts) OVER (ORDER BY pts, player
                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running
FROM scores ORDER BY pts, player;
```

```output
 player | pts | running
--------+-----+---------
 d      |  70 |      70
 b      |  80 |     150
 c      |  80 |     230
 a      |  90 |     320
(4 rows)
```

### Materialized views go stale

```sql
SELECT * FROM sales_by_category ORDER BY revenue DESC;    -- furniture: 600.00
INSERT INTO order_items VALUES (2, 6, 4);                 -- 4 lamps sold
SELECT * FROM sales_by_category ORDER BY revenue DESC;    -- still 600.00!
REFRESH MATERIALIZED VIEW sales_by_category;
SELECT * FROM sales_by_category ORDER BY revenue DESC;
```

```output
  category   | revenue
-------------+---------
 electronics | 2476.50
 furniture   |  780.00
 stationery  |   20.00
(3 rows)
```

Only after the refresh did furniture include the lamps (600 + 4 × 45 = 780). A plain `REFRESH` blocks reads while it runs; `REFRESH MATERIALIZED VIEW CONCURRENTLY` does not, but needs a unique index on the view. Schedule refreshes (for example with a Spring `@Scheduled` job) to match how fresh the data must be.

## Recap

- `INSERT ... ON CONFLICT (key) DO NOTHING | DO UPDATE SET col = EXCLUDED.col` is an atomic upsert. De-duplicate batches first.
- `RETURNING` gives back the rows you inserted, updated or deleted; skipped rows return nothing.
- `JSONB`: `->` gives JSON, `->>` gives text (cast for numbers), `@>` means contains (GIN-indexable). Wrong keys give NULL, not errors.
- Arrays are 1-based; `= ANY (arr)` tests membership; `unnest` expands them.
- `generate_series` builds number and date rows, which is ideal for "include empty days" reports.
- Window functions (`OVER`) compute per-group values without collapsing rows: `row_number`, `rank`, `dense_rank`, `lag`, `lead`, running `sum`.
- Use `ROWS BETWEEN ...` for true row-by-row running totals; filter window results in an outer query.
- Views are saved queries; materialized views are cached results that need `REFRESH`.

## Check yourself

:::qa How do you insert a row or, if its unique `email` already exists, update its `name`, in one statement?
`INSERT INTO users (email, name) VALUES (?, ?) ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name;`
:::

:::qa Why does `WHERE data->>'age' > 30` fail, and how do you fix it?
`->>` returns text, and Postgres will not compare text with an integer. Cast it: `(data->>'age')::int > 30`.
:::

:::qa What is the difference between `GROUP BY category` with `sum(price)` and `sum(price) OVER (PARTITION BY category)`?
GROUP BY returns one row per category. The window version keeps every product row and adds its category's total to each one.
:::

:::qa With scores 100, 90, 90, 80, what do `rank()` and `dense_rank()` give for the 80?
`rank()` gives 4 (the two 90s take ranks 2 and 3). `dense_rank()` gives 3 (no gaps after ties).
:::

:::qa How do you get the 3 newest orders per customer?
Number them in a subquery: `row_number() OVER (PARTITION BY customer_id ORDER BY ordered_at DESC, id DESC) AS rn`, then in the outer query use `WHERE rn <= 3`.
:::
