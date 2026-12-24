---
title: Indexes and EXPLAIN
summary: How indexes make lookups fast, how to read EXPLAIN plans, multi-column and expression indexes, and why an index you created is sometimes not used.
level: intermediate
---

## Why do we need this?

Your app has a `people` table with 100,000 rows, and the login screen runs:

```sql
SELECT * FROM people WHERE email = 'user4242@mail.com';
```

With no index, Postgres has only one option: read **every row** and check its email. Ask it how it ran the query:

```sql
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF)
SELECT * FROM people WHERE email = 'user4242@mail.com';
```

```output
                   QUERY PLAN
------------------------------------------------
 Seq Scan on people (actual rows=1.00 loops=1)
   Filter: (email = 'user4242@mail.com'::text)
   Rows Removed by Filter: 99999
   Buffers: shared hit=1869 dirtied=1 written=1
(4 rows)
```

It read 1,869 pages and threw away 99,999 rows to find one. On a small table that takes a few milliseconds. At 50 million rows, with hundreds of logins per second, the database melts. An **index** lets Postgres jump straight to the right row instead, usually reading just 3 or 4 pages. Indexes are the single biggest performance tool in SQL, and `EXPLAIN` is how you check they are working.

:::why
An index lets the database find rows without reading the whole table, and EXPLAIN shows you whether a query is using one.
:::

## The idea in plain words

An index is the **index at the back of a textbook**.

- Without it, finding every page that mentions "transactions" means reading the whole book (a **sequential scan**).
- With it, you look up "transactions" in an alphabetical list, which tells you "pages 212, 340", and you jump there (an **index scan**).

The default Postgres index is a **B-tree**: a sorted, balanced tree of values, each pointing at the rows that hold them. Because it is sorted, it helps with `=`, `<`, `>`, `BETWEEN`, `ORDER BY` and `LIKE 'abc%'` (prefix only).

```text
                 [ m ]
              /         \
        [ d  h ]       [ r  w ]
       /   |   \      /   |   \
   a..c  e..g  i..l  n..q s..v x..z   -> each leaf points to table rows
```

Like a book index, it is not free. It takes disk space, and every `INSERT`, `UPDATE` and `DELETE` must update the index too. So you add indexes for the queries you actually run, not on every column "just in case".

## How it works

### Creating an index and checking the plan

```sql
CREATE INDEX people_email_idx ON people (email);

EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF)
SELECT * FROM people WHERE email = 'user4242@mail.com';
```

```output
                               QUERY PLAN
------------------------------------------------------------------------
 Index Scan using people_email_idx on people (actual rows=1.00 loops=1)
   Index Cond: (email = 'user4242@mail.com'::text)
   Index Searches: 1
   Buffers: shared hit=1 read=3
(4 rows)
```

4 pages instead of 1,869. The query is now roughly the same speed whether the table has a thousand rows or a hundred million.

### Reading EXPLAIN

| You type | What you get |
|---|---|
| `EXPLAIN query` | The **plan** Postgres would use, with estimated costs. Does not run the query. |
| `EXPLAIN ANALYZE query` | Runs it for real and adds **actual** rows and times. |
| `EXPLAIN (ANALYZE, BUFFERS) query` | Also shows pages read (Postgres 18 includes buffers by default). |

Plain `EXPLAIN` shows estimates:

```sql
EXPLAIN SELECT * FROM people WHERE email = 'user4242@mail.com';
```

```output
                                   QUERY PLAN
--------------------------------------------------------------------------------
 Index Scan using people_email_idx on people  (cost=0.42..8.44 rows=1 width=44)
   Index Cond: (email = 'user4242@mail.com'::text)
(2 rows)
```

- `cost=0.42..8.44`: estimated work to the first row .. to the last row, in arbitrary units. Compare costs between plans; do not read them as milliseconds.
- `rows=1`: how many rows the planner expects. If this is wildly different from the `actual rows` in `EXPLAIN ANALYZE`, the planner is working from bad statistics.
- Read nested plans **from the innermost line outwards**: the indented `->` steps run first and feed their parent.

The scan types you will see most:

| Plan node | Meaning |
|---|---|
| `Seq Scan` | Read the whole table |
| `Index Scan` | Walk the index, then fetch each matching row from the table |
| `Index Only Scan` | Everything needed is in the index, so the table is skipped |
| `Bitmap Index Scan` + `Bitmap Heap Scan` | Collect many matches from the index, then read the table pages in order. Used for "medium-sized" results |
| `Nested Loop`, `Hash Join`, `Merge Join` | Three ways to join two inputs |

### Primary keys and unique constraints already have indexes

```sql
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE id = 500;
```

```output
               QUERY PLAN
----------------------------------------
 Index Scan using people_pkey on people
   Index Cond: (id = 500)
(2 rows)
```

You never need `CREATE INDEX` on a primary key or a `UNIQUE` column. You **do** need one on foreign key columns you join or filter on.

### Indexes help ORDER BY ... LIMIT

"The first 10 people who signed up after 1 February":

```sql
EXPLAIN (COSTS OFF)
SELECT id FROM people WHERE created_at >= '2026-02-01' ORDER BY created_at LIMIT 10;
```

Without an index on `created_at`, Postgres scans everything, sorts it, then keeps 10:

```output
                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Limit
   ->  Sort
         Sort Key: created_at
         ->  Seq Scan on people
               Filter: (created_at >= '2026-02-01 00:00:00+00'::timestamp with time zone)
(5 rows)
```

With `CREATE INDEX people_created_idx ON people (created_at);`, it reads the first 10 entries of the already-sorted index and stops:

```output
                                       QUERY PLAN
----------------------------------------------------------------------------------------
 Limit
   ->  Index Scan using people_created_idx on people
         Index Cond: (created_at >= '2026-02-01 00:00:00+00'::timestamp with time zone)
(3 rows)
```

This is why keyset pagination ([ORDER BY topic](#/sql/06-order-by-limit-and-distinct)) is fast.

### Multi-column indexes

```sql
CREATE INDEX people_city_age_idx ON people (city, age);
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE city = 'Oslo' AND age = 30;
```

```output
                         QUERY PLAN
------------------------------------------------------------
 Bitmap Heap Scan on people
   Recheck Cond: ((city = 'Oslo'::text) AND (age = 30))
   ->  Bitmap Index Scan on people_city_age_idx
         Index Cond: ((city = 'Oslo'::text) AND (age = 30))
(4 rows)
```

A multi-column index is sorted by the first column, then by the second inside it, like a phone book sorted by surname, then first name. It is great for queries on `city`, or on `city AND age`. It is much less useful for `age` alone (see the gotchas).

### Index-only scans

```sql
EXPLAIN (COSTS OFF) SELECT email FROM people WHERE email = 'user1@mail.com';
```

```output
                    QUERY PLAN
--------------------------------------------------
 Index Only Scan using people_email_idx on people
   Index Cond: (email = 'user1@mail.com'::text)
(2 rows)
```

The query only needs `email`, which is in the index, so Postgres can skip the table. `SELECT *` would prevent this. You can add extra payload columns to an index with `INCLUDE` to enable more index-only scans: `CREATE INDEX ON people (email) INCLUDE (city);`.

### Other index types (just to know they exist)

| Type | For |
|---|---|
| B-tree (default) | `=`, ranges, sorting, prefix `LIKE` |
| GIN | `JSONB` contents, arrays, full-text search |
| GiST | geometry, ranges, "overlaps" queries |
| BRIN | huge, naturally ordered tables (logs by time); tiny index |
| Hash | `=` only; rarely better than B-tree |

## Edge cases & gotchas

### A function on the column hides the index

```sql
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE lower(email) = 'user4242@mail.com';
```

```output
                      QUERY PLAN
------------------------------------------------------
 Seq Scan on people
   Filter: (lower(email) = 'user4242@mail.com'::text)
(2 rows)
```

The index stores `email`, not `lower(email)`, so it cannot answer this question. Index the **expression** you search by:

```sql
CREATE INDEX people_email_lower_idx ON people (lower(email));
```

```output
                           QUERY PLAN
----------------------------------------------------------------
 Bitmap Heap Scan on people
   Recheck Cond: (lower(email) = 'user4242@mail.com'::text)
   ->  Bitmap Index Scan on people_email_lower_idx
         Index Cond: (lower(email) = 'user4242@mail.com'::text)
(4 rows)
```

The same applies to maths and casts on the column:

```sql
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE age + 1 = 31;
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE id::text = '500';
```

```output
         QUERY PLAN
----------------------------
 Seq Scan on people
   Filter: ((age + 1) = 31)
(2 rows)

              QUERY PLAN
--------------------------------------
 Seq Scan on people
   Filter: ((id)::text = '500'::text)
(2 rows)
```

Keep the column bare on one side: `age = 30`, `id = 500`. Move the work to the other side of the `=`.

:::edge
Surprise: `WHERE lower(email) = ...`, `WHERE date(created_at) = ...` and `WHERE id::text = ...` all ignore a normal index on that column.
:::

### LIKE with a leading wildcard cannot use a B-tree

```sql
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE email LIKE '%4242@mail.com';
```

```output
                 QUERY PLAN
---------------------------------------------
 Seq Scan on people
   Filter: (email ~~ '%4242@mail.com'::text)
(2 rows)
```

A sorted list helps you find things that **start** with something, not things that end with or contain it. (`~~` is Postgres's internal name for `LIKE`.) Prefix searches (`LIKE 'user42%'`) can use a B-tree, but only with the `C` collation or an index built with `text_pattern_ops`. For "contains" search, use the `pg_trgm` extension with a GIN index, or full-text search.

### Column order in a multi-column index matters

An index on `(city, age)` is sorted by city first. Postgres 18 and later can still use it for `WHERE age = 30` with a **skip scan**: it jumps through each distinct city looking for age 30.

```sql
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE age = 30;
```

```output
                   QUERY PLAN
------------------------------------------------
 Bitmap Heap Scan on people
   Recheck Cond: (age = 30)
   ->  Bitmap Index Scan on people_city_age_idx
         Index Cond: (age = 30)
(4 rows)
```

That works well here only because there are just 5 cities. With thousands of distinct leading values, or on Postgres 17 and earlier, a query on the second column alone usually falls back to a sequential scan. Rule of thumb: put the column you **always** filter on first, and equality columns before range columns.

### The planner may choose a seq scan on purpose

```sql
CREATE INDEX people_city_idx ON people (city);
EXPLAIN (COSTS OFF) SELECT * FROM people WHERE city = 'Berlin';
```

```output
                 QUERY PLAN
---------------------------------------------
 Bitmap Heap Scan on people
   Recheck Cond: (city = 'Berlin'::text)
   ->  Bitmap Index Scan on people_city_idx
         Index Cond: (city = 'Berlin'::text)
(4 rows)
```

Here it used the index, but Berlin is 20% of the table. If a query matches a large share of rows (often more than roughly 10 to 30%), reading the whole table in order is cheaper than jumping around through an index, and Postgres will rightly choose a `Seq Scan`. On a tiny table, seq scans are always chosen. "It did not use my index" is not always a problem; check the actual time with `EXPLAIN ANALYZE`.

### Bad statistics lead to bad plans

The planner decides based on statistics about your data (how many rows, common values). After a big import or delete, those can be out of date, and the estimated `rows=` in `EXPLAIN` will be far from `actual rows=`. Postgres's autovacuum refreshes them in the background; after bulk loads, run `ANALYZE people;` yourself.

### Every index slows down writes and takes space

```sql
SELECT pg_size_pretty(pg_relation_size('people')) AS table_size,
       pg_size_pretty(pg_relation_size('people_email_idx')) AS email_idx_size;
```

```output
 table_size | email_idx_size
------------+----------------
 7480 kB    | 3992 kB
(1 row)
```

One index on one text column is already more than half the table's size, and every insert now updates the table and every index. Unused indexes are pure cost. Find them with the `pg_stat_user_indexes` view (`idx_scan = 0` over a long period) and drop them.

### CREATE INDEX locks writes on a live table

A normal `CREATE INDEX` blocks inserts, updates and deletes on the table until it finishes, which can take minutes on a big table. In production use:

```sql
CREATE INDEX CONCURRENTLY people_city_idx ON people (city);
```

It is slower and cannot run inside a transaction block (so migrations need special handling, for example Flyway's per-script settings), but it does not block writes. If it fails, it leaves an `INVALID` index behind that you must drop and recreate.

### Mismatched parameter types from Java

If Java sends a `bigint` id as text, or a timestamp as a string, Postgres may have to cast the **column**, which disables the index (as with `id::text` above). Use the right setter (`setLong`, `setObject` with `OffsetDateTime`) so parameters arrive with the column's type.

### Partial indexes for "hot" subsets

If 99% of queries look only at `status = 'pending'` orders, index just those rows:

```sql
CREATE INDEX orders_pending_idx ON orders (created_at) WHERE status = 'pending';
```

Smaller, faster and cheaper to maintain. Queries must include the same condition (`WHERE status = 'pending'`) to use it.

## Recap

- An index is a sorted lookup structure (B-tree by default) that avoids reading the whole table.
- `EXPLAIN` shows the plan; `EXPLAIN ANALYZE` runs the query and shows actual rows and time. Compare estimated and actual rows.
- Primary keys and UNIQUE columns are indexed automatically; foreign keys are not.
- Functions, maths, casts and leading `%` wildcards on the column prevent normal index use; use expression indexes or rewrite the condition.
- In multi-column indexes, order matters: always-filtered and equality columns first.
- Seq scans are correct for small tables or large result sets.
- Indexes cost space and write speed; drop unused ones; use `CONCURRENTLY` on live tables.

## Check yourself

:::qa Why might `WHERE lower(email) = 'a@b.com'` be slow even though `email` has an index?
The index holds `email`, not `lower(email)`, so it cannot be used for that expression. Create an expression index on `lower(email)`, or store emails lower-cased and compare the bare column.
:::

:::qa You have an index on `(customer_id, created_at)`. Which of these can use it well: `WHERE customer_id = 5`, `WHERE customer_id = 5 ORDER BY created_at`, `WHERE created_at > now() - interval '1 day'`?
The first two, fully. The third filters only on the second column; it can at best use a skip scan (Postgres 18+, when there are few customers) and usually needs its own index on `created_at`.
:::

:::qa What is the difference between `EXPLAIN` and `EXPLAIN ANALYZE`?
`EXPLAIN` shows the planned strategy and estimates without running the query. `EXPLAIN ANALYZE` actually executes it and reports real row counts and timings. Careful: with UPDATE or DELETE it really changes data, so wrap it in BEGIN ... ROLLBACK.
:::

:::qa Postgres does a Seq Scan on `WHERE country = 'IN'` even though `country` is indexed. Is that a bug?
Probably not. If most rows match, reading the whole table sequentially is cheaper than using the index. Check with EXPLAIN ANALYZE, and make sure statistics are current with ANALYZE.
:::

:::qa Why should you not add an index on every column?
Each index takes disk space and must be updated on every insert, update and delete, slowing writes. Add indexes for real query patterns and remove unused ones.
:::
