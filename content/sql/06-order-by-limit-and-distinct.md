---
title: ORDER BY, LIMIT and DISTINCT
summary: Sort results, take the top N or one page at a time, remove duplicates, and avoid the traps of unstable order, NULL placement, text sorting and OFFSET paging.
level: beginner
---

## Why do we need this?

A `WHERE` clause picks the right rows, but real screens need more than that:

- A product list sorted **cheapest first**.
- The **top 3** best sellers on the home page.
- **Page 2** of search results, 20 per page.
- The list of **distinct cities** for a filter drop-down, each city once.

Without SQL help, you would fetch every row, sort in Java, slice the list, and run it through a `Set` to drop duplicates. That is slow, uses a lot of memory, and gets slower as the table grows.

```java
// ❌ fetch 1,000,000 rows to show 20
List<Product> all = repo.findAll();
all.sort(comparing(Product::getPrice));
List<Product> page = all.subList(20, 40);
```

`ORDER BY`, `LIMIT`/`OFFSET` and `DISTINCT` let the database do all of this, often using an index so it never even reads most of the rows.

:::why
ORDER BY, LIMIT and DISTINCT shape the result (sorted, trimmed, de-duplicated) inside the database, so you get exactly the slice you need, fast.
:::

## The idea in plain words

Think of the answer sheet from the warehouse clerk in the previous topic.

- **ORDER BY** asks the clerk to arrange the sheet: by price, then by name. Without it the clerk writes rows in whatever order they happened to find them.
- **LIMIT** says "just the first N lines, please". **OFFSET** says "skip this many lines first".
- **DISTINCT** says "if two lines on the sheet are identical, write it only once".

```text
 SELECT DISTINCT ...   <- 3. drop duplicate lines
 FROM ... WHERE ...    <- 1. find the rows
 ORDER BY price DESC   <- 2. arrange them
 LIMIT 20 OFFSET 40;   <- 4. take lines 41..60
```

The most important rule of the whole topic: **if you did not write ORDER BY, the order is not defined.** It might look sorted today and be shuffled tomorrow.

## How it works

### ORDER BY

```sql
SELECT name, price FROM products ORDER BY price;        -- ascending (default)
SELECT name, price FROM products ORDER BY price DESC;   -- descending
```

```output
  name  |  price
--------+---------
 Pen    |    2.00
 Mouse  |   25.50
 Lamp   |   45.00
 Chair  |  150.00
 Desk   |  300.00
 Laptop | 1200.00
(6 rows)

  name  |  price
--------+---------
 Laptop | 1200.00
 Desk   |  300.00
 Chair  |  150.00
 Lamp   |   45.00
 Mouse  |   25.50
 Pen    |    2.00
(6 rows)
```

Several sort keys work like sorting a spreadsheet by column A, then column B. Each key gets its own direction:

```sql
SELECT name, category, price FROM products ORDER BY category, price DESC;
```

```output
  name  |  category   |  price
--------+-------------+---------
 Laptop | electronics | 1200.00
 Mouse  | electronics |   25.50
 Desk   | furniture   |  300.00
 Chair  | furniture   |  150.00
 Lamp   | furniture   |   45.00
 Pen    | stationery  |    2.00
(6 rows)
```

Categories go A to Z; inside each category, prices go high to low. You can sort by an expression or an alias, because `ORDER BY` runs after `SELECT`:

```sql
SELECT name, price * 1.2 AS gross FROM products ORDER BY gross DESC LIMIT 2;
```

```output
  name  |  gross
--------+----------
 Laptop | 1440.000
 Desk   |  360.000
(2 rows)
```

### LIMIT and OFFSET

```sql
SELECT name, price FROM products ORDER BY price DESC LIMIT 3;            -- top 3
SELECT name, price FROM products ORDER BY price DESC LIMIT 2 OFFSET 2;   -- rows 3-4
```

```output
  name  |  price
--------+---------
 Laptop | 1200.00
 Desk   |  300.00
 Chair  |  150.00
(3 rows)

 name  | price
-------+--------
 Chair | 150.00
 Lamp  |  45.00
(2 rows)
```

Page `p` (counting from 1) with `size` rows per page is `LIMIT size OFFSET (p - 1) * size`. Spring Data's `Pageable` generates exactly this.

The SQL-standard spelling, which Postgres also accepts, is `FETCH FIRST n ROWS ONLY`. It has one nice extra, `WITH TIES`, which also returns any rows tied with the last one:

```sql
SELECT name, price FROM products ORDER BY price DESC FETCH FIRST 1 ROWS WITH TIES;
```

```output
  name  |  price
--------+---------
 Laptop | 1200.00
(1 row)
```

Only one product costs 1200, so only one row. If two products shared the top price, both would come back.

### DISTINCT

```sql
SELECT DISTINCT category FROM products ORDER BY category;
```

```output
  category
-------------
 electronics
 furniture
 stationery
(3 rows)
```

`DISTINCT` compares the **whole selected row**, not just the first column:

```sql
SELECT DISTINCT category, price > 100 AS pricey FROM products ORDER BY 1, 2;
```

```output
  category   | pricey
-------------+--------
 electronics | f
 electronics | t
 furniture   | f
 furniture   | t
 stationery  | f
(5 rows)
```

Each *combination* appears once. (`ORDER BY 1, 2` means "by the first, then the second column of the result". Handy when exploring, but write column names in real code.)

To *count* distinct values, use `count(DISTINCT col)`:

```sql
SELECT count(DISTINCT city) AS cities, count(city) AS non_null, count(*) AS all_rows
FROM customers;
```

```output
 cities | non_null | all_rows
--------+----------+----------
      3 |        4 |        5
(1 row)
```

Five customers, four with a city, three different cities. `count(col)` and `count(DISTINCT col)` both skip NULLs.

### DISTINCT ON: one row per group (Postgres)

"The most expensive product in each category" is a common question. Postgres has a neat shortcut:

```sql
SELECT DISTINCT ON (category) category, name, price
FROM products
ORDER BY category, price DESC;
```

```output
  category   |  name  |  price
-------------+--------+---------
 electronics | Laptop | 1200.00
 furniture   | Desk   |  300.00
 stationery  | Pen    |    2.00
(3 rows)
```

`DISTINCT ON (category)` keeps the **first** row of each category, and `ORDER BY` decides which row is first. The `ORDER BY` must start with the `DISTINCT ON` columns. This is Postgres-only; the portable way is a window function (see [Handy PostgreSQL Features](#/sql/14-handy-postgres-features)).

## Edge cases & gotchas

### No ORDER BY means no order, even with DISTINCT

```sql
SELECT DISTINCT city FROM customers;
```

```output
  city
--------
 
 Lisbon
 Paris
 Berlin
(4 rows)
```

Not alphabetical, NULL first. `DISTINCT` often works by hashing, which scrambles the order. A plain `SELECT` may also come back in a different order after updates, after a `VACUUM`, or when the planner picks a different plan. Tests that pass "by luck" on a small table then fail in CI.

:::warn
If the order matters to you, your users or your tests, write ORDER BY. Every time.
:::

### Ties make LIMIT and paging unstable

```sql
SELECT status, ordered_at FROM orders ORDER BY status LIMIT 2;
```

```output
  status   | ordered_at
-----------+------------
 cancelled | 2026-03-01
 pending   | 2026-02-10
(2 rows)
```

That looks fine, but three orders are `shipped`. If you page by `status` alone, which shipped order lands on which page is undefined, so a row can appear on two pages or on none. Always add a unique **tie-breaker** as the last sort key, usually the primary key:

```sql
SELECT status, id FROM orders ORDER BY status, id LIMIT 2;
```

### Where do NULLs go?

```sql
SELECT name, city FROM customers ORDER BY city;
SELECT name, city FROM customers ORDER BY city DESC;
```

```output
 name  |  city
-------+--------
 Ben   | Berlin
 Dev   | Berlin
 Ana   | Lisbon
 Chloe | Paris
 Eva   |
(5 rows)

 name  |  city
-------+--------
 Eva   |
 Chloe | Paris
 Ana   | Lisbon
 Ben   | Berlin
 Dev   | Berlin
(5 rows)
```

Postgres treats `NULL` as **larger** than every value: last in ascending order, first in descending. That is why a "newest first" list (`ORDER BY shipped_at DESC`) shows unshipped rows at the top. Say what you want with `NULLS FIRST` / `NULLS LAST`:

```sql
SELECT name, city FROM customers ORDER BY city NULLS FIRST;
```

Other databases differ: MySQL and SQL Server put NULLs first in ascending order.

### Text sorts by collation, and case can surprise you

```sql
SELECT w FROM words ORDER BY w;    -- words: banana, Zebra, apple, Apple
```

```output
   w
--------
 Apple
 Zebra
 apple
 banana
(4 rows)
```

This database uses the `C` collation, which sorts by character code, so every capital letter comes before every lower-case one. With a typical Linux `en_US.UTF-8` collation the same query gives `apple, Apple, banana, Zebra`. The order depends on the database's **collation** setting, so two environments can disagree. For a case-insensitive order that is the same everywhere, sort by `lower(w)` with `w` as the tie-breaker:

```sql
SELECT w FROM words ORDER BY lower(w), w;
```

```output
   w
--------
 Apple
 apple
 banana
 Zebra
(4 rows)
```

### Numbers stored as text sort wrongly

```sql
SELECT c FROM codes ORDER BY c;         -- values '10', '9', '100', '2'
SELECT c FROM codes ORDER BY c::int;
```

```output
  c
-----
 10
 100
 2
 9
(4 rows)

  c
-----
 2
 9
 10
 100
(4 rows)
```

Text is compared character by character, and `'1' < '2' < '9'`. The real fix is to store numbers in numeric columns.

### SELECT DISTINCT cannot ORDER BY a column it does not select

```sql
SELECT DISTINCT category FROM products ORDER BY price;
```

```output
ERROR:  for SELECT DISTINCT, ORDER BY expressions must appear in select list
```

After de-duplication, "furniture" stands for three rows with three different prices, so "sort by price" has no single answer. Sort by something you selected, or use `GROUP BY category ORDER BY max(price)`.

### Big OFFSETs are slow; use keyset paging

`OFFSET 100000` does not jump. The database still finds and sorts the first 100,000 rows, then throws them away, so each page gets slower than the last. And if rows are inserted while a user pages, items shift and get skipped or repeated.

**Keyset** (or "seek") paging remembers the last row you showed and asks for the rows after it:

```sql
-- page 1
SELECT id, name FROM products ORDER BY id LIMIT 2;
-- next page: last id on the previous page was 2
SELECT id, name FROM products WHERE id > 2 ORDER BY id LIMIT 2;
```

```output
 id | name
----+-------
  3 | Desk
  4 | Chair
(2 rows)
```

With an index on the sort column this is fast on any page. The trade-off: you cannot jump straight to page 57. That is fine for infinite scroll and APIs that hand out a "next" cursor.

:::interview
"How do you paginate a huge table?" Mention that OFFSET is O(offset), the duplicates and skips under concurrent inserts, and keyset paging on an indexed, unique sort key.
:::

### LIMIT without ORDER BY is a random sample, not "the first rows"

`SELECT * FROM orders LIMIT 1` returns *some* row, not the oldest or the newest. To get "the latest order", say so: `ORDER BY ordered_at DESC, id DESC LIMIT 1`.

### An empty page is not an error

`LIMIT 2 OFFSET 10` on a 6-row table returns `(0 rows)`, and so does `LIMIT 0`. Your code has to handle an empty result.

## Recap

- No `ORDER BY` means no guaranteed order, with or without `DISTINCT` or `LIMIT`.
- `ORDER BY a, b DESC`: each key has its own direction; aliases and expressions are allowed.
- Add a unique tie-breaker (usually `id`) to any ORDER BY used for paging or top-N.
- NULLs sort last ascending and first descending in Postgres; control them with `NULLS FIRST/LAST`.
- `LIMIT n OFFSET m` pages; large offsets are slow, so prefer keyset paging (`WHERE id > last_id`).
- `DISTINCT` de-duplicates whole rows; `count(DISTINCT x)` counts unique non-null values.
- `DISTINCT ON (col)` picks one row per group, chosen by ORDER BY (Postgres-only).
- Text order depends on collation; numbers stored as text sort as text.

## Check yourself

:::qa A test does `SELECT name FROM users` and expects `[Ann, Bob]`. It passes locally and sometimes fails in CI. Why?
There is no ORDER BY, so the order is undefined and can differ between runs, data sizes and plans. Add `ORDER BY name` (plus a tie-breaker if names can repeat).
:::

:::qa How do you get page 3 with 10 rows per page, and what is wrong with it for page 5,000?
`ORDER BY id LIMIT 10 OFFSET 20`. For page 5,000 the database still has to produce and skip 49,990 rows, so it is slow; use keyset paging (`WHERE id > :lastId ORDER BY id LIMIT 10`).
:::

:::qa In Postgres, where do NULL values appear with `ORDER BY shipped_at DESC`?
First. NULL counts as larger than any value, so it is last ascending and first descending. Add `NULLS LAST` to move them to the end.
:::

:::qa What does `SELECT DISTINCT city, country FROM customers` remove?
Rows where both city and country are the same as another row. DISTINCT applies to the whole selected row, not only the first column.
:::

:::qa How do you get the cheapest product in each category in Postgres in one simple query?
`SELECT DISTINCT ON (category) category, name, price FROM products ORDER BY category, price;` ORDER BY decides which row of each category is kept.
:::
