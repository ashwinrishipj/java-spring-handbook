---
title: Aggregates, GROUP BY and HAVING
summary: Turn many rows into summaries with count, sum, avg, min and max; group rows with GROUP BY, filter groups with HAVING, and avoid NULL and empty-set traps.
level: beginner
---

## Why do we need this?

Managers rarely ask for rows. They ask for **numbers**:

- How many orders did we get?
- What is the average product price?
- How many products are in each category?
- Which customers ordered more than once?

You could fetch every row into Java and count in a loop or a `Map<String, Integer>`. But for a million orders that means moving a million rows over the network to produce a three-line answer.

```java
// ❌ count per status in Java
Map<String, Long> perStatus = allOrders.stream()
    .collect(groupingBy(Order::getStatus, counting()));
```

SQL **aggregate functions** (`count`, `sum`, `avg`, `min`, `max`) and `GROUP BY` do this inside the database, right next to the data, and return only the summary. If you know Java streams, `GROUP BY` is the database's `groupingBy`, and it is usually much faster.

:::why
Aggregates and GROUP BY turn thousands of rows into a few summary numbers inside the database, so you get reports without hauling raw data into your app.
:::

## The idea in plain words

Picture a pile of receipts on a table.

- An **aggregate** squashes a pile into one number: "how many receipts?" (`count`), "what is the total?" (`sum`), "the biggest one?" (`max`).
- **GROUP BY** first sorts the receipts into **separate piles** (one pile per category, per customer, per month), and then squashes *each pile* into its own row of numbers.
- **WHERE** throws receipts away *before* they are sorted into piles.
- **HAVING** throws whole *piles* away *after* they are counted ("only show piles with at least 2 receipts").

```text
 rows ──WHERE──> kept rows ──GROUP BY──> piles ──aggregate──> one row per pile ──HAVING──> kept piles
```

After grouping, each output row stands for a whole pile. So you can only show things that have **one value per pile**: the grouping column itself, or an aggregate. Asking for "the product name" of a pile of three products makes no sense, and SQL refuses.

## How it works

### Aggregates over the whole table

```sql
SELECT count(*)   AS products,
       min(price) AS cheapest,
       max(price) AS priciest,
       sum(price) AS total,
       avg(price) AS average
FROM products;
```

```output
 products | cheapest | priciest |  total  |       average
----------+----------+----------+---------+----------------------
        6 |     2.00 |  1200.00 | 1722.50 | 287.0833333333333333
(1 row)
```

Six rows went in, **one** came out. Use `round(avg(price), 2)` to get `287.08`.

| Function | Gives | Skips NULLs? |
|---|---|---|
| `count(*)` | number of rows | counts every row |
| `count(col)` | number of non-null values | yes |
| `count(DISTINCT col)` | number of different non-null values | yes |
| `sum(col)` | total | yes |
| `avg(col)` | average | yes |
| `min(col)` / `max(col)` | smallest / largest (numbers, text, dates) | yes |

### GROUP BY: one summary row per group

```sql
SELECT category, count(*) AS how_many, round(avg(price), 2) AS avg_price
FROM products
GROUP BY category
ORDER BY category;
```

```output
  category   | how_many | avg_price
-------------+----------+-----------
 electronics |        2 |    612.75
 furniture   |        3 |    165.00
 stationery  |        1 |      2.00
(3 rows)
```

Postgres sorted the six products into three piles by `category`, then ran `count` and `avg` on each pile. Another example, counting orders per status:

```sql
SELECT status, count(*) FROM orders GROUP BY status ORDER BY count(*) DESC;
```

```output
  status   | count
-----------+-------
 shipped   |     3
 cancelled |     1
 pending   |     1
(3 rows)
```

You can group by several columns (one pile per *combination*) and by expressions, for example per month:

```sql
SELECT date_trunc('month', ordered_at)::date AS month, count(*)
FROM orders
GROUP BY 1
ORDER BY 1;
```

```output
   month    | count
------------+-------
 2026-01-01 |     1
 2026-02-01 |     2
 2026-03-01 |     2
(3 rows)
```

`date_trunc('month', ...)` rounds each date down to the first of its month, so all February orders land in the same pile. `GROUP BY 1` means "group by the first selected column".

### HAVING: filter the groups

"Categories with at least 2 products":

```sql
SELECT category, count(*) FROM products GROUP BY category HAVING count(*) >= 2;
```

```output
  category   | count
-------------+-------
 furniture   |     3
 electronics |     2
(2 rows)
```

`WHERE` and `HAVING` can work together. `WHERE` removes rows before grouping; `HAVING` removes groups after:

```sql
SELECT category, max(price)
FROM products
WHERE price < 1000             -- drop the laptop before grouping
GROUP BY category
HAVING max(price) > 10         -- drop stationery (max 2.00) after
ORDER BY category;
```

```output
  category   |  max
-------------+--------
 electronics |  25.50
 furniture   | 300.00
(2 rows)
```

Electronics' max is now 25.50, not 1200, because the laptop was removed before the pile was counted.

### Conditional counting: FILTER

To count several things in one pass, attach a condition to an aggregate:

```sql
SELECT count(*) FILTER (WHERE status = 'shipped')  AS shipped,
       count(*) FILTER (WHERE status <> 'shipped') AS other
FROM orders;
```

```output
 shipped | other
---------+-------
       3 |     2
(1 row)
```

`FILTER` is standard SQL and supported by Postgres. In databases without it, write `sum(CASE WHEN status = 'shipped' THEN 1 ELSE 0 END)`.

### Collecting values: string_agg and array_agg

```sql
SELECT string_agg(name, ', ' ORDER BY name) AS names FROM customers WHERE city = 'Berlin';
SELECT category, array_agg(name ORDER BY name) AS items
FROM products GROUP BY category ORDER BY category;
```

```output
  names
----------
 Ben, Dev
(1 row)

  category   |       items
-------------+-------------------
 electronics | {Laptop,Mouse}
 furniture   | {Chair,Desk,Lamp}
 stationery  | {Pen}
(3 rows)
```

## Edge cases & gotchas

### Selecting a column that is neither grouped nor aggregated

```sql
SELECT category, name, count(*) FROM products GROUP BY category;
```

```output
ERROR:  column "products.name" must appear in the GROUP BY clause or be used in an aggregate function
```

The furniture pile has Desk, Chair and Lamp. Which `name` should the single furniture row show? SQL will not guess. Either group by `name` too, or aggregate it (`min(name)`, `string_agg(name, ', ')`). Old MySQL versions silently picked a random one, which hid bugs; Postgres makes you decide.

:::interview
"Every column in SELECT must be in GROUP BY or inside an aggregate" is one of the most-asked SQL rules. Know why: each output row represents many input rows.
:::

### Grouping by the primary key unlocks the other columns

```sql
SELECT id, name, count(*) FROM customers GROUP BY id;
```

```output
 id | name  | count
----+-------+-------
  4 | Dev   |     1
  2 | Ben   |     1
  3 | Chloe |     1
  5 | Eva   |     1
  1 | Ana   |     1
(5 rows)
```

No error this time. Because `id` is the primary key, each group has exactly one row, so `name` has one value per group. Postgres knows this ("functional dependency"). Note also the scrambled order: grouping does not sort, so add `ORDER BY` if you care.

### Aggregates are not allowed in WHERE

```sql
SELECT category FROM products WHERE count(*) > 1 GROUP BY category;
```

```output
ERROR:  aggregate functions are not allowed in WHERE
```

`WHERE` runs before the piles exist, so there is nothing to count yet. Conditions on aggregates go in `HAVING`.

### HAVING cannot use a SELECT alias (but ORDER BY can)

```sql
SELECT category, count(*) AS n FROM products GROUP BY category HAVING n > 1;
```

```output
ERROR:  column "n" does not exist
```

Same reason as WHERE: `HAVING` is evaluated before `SELECT` assigns aliases. Repeat the aggregate (`HAVING count(*) > 1`). `ORDER BY n DESC` works fine, because ORDER BY runs last.

### `count(*)` vs `count(column)`

```sql
SELECT count(*) AS all_rows, count(email) AS with_email, count(city) AS with_city
FROM customers;
```

```output
 all_rows | with_email | with_city
----------+------------+-----------
        5 |          4 |         4
(1 row)
```

`count(*)` counts rows. `count(col)` counts rows where `col` is not NULL. Using the wrong one gives silently wrong reports. After an outer join ([Joins](#/sql/08-joins)), `count(o.id)` is the right way to count matches, because unmatched rows have NULL there.

### avg ignores NULLs, which may not be what you mean

```sql
SELECT avg(x) AS avg_skip_null, avg(COALESCE(x, 0)) AS avg_null_as_zero
FROM (VALUES (10), (20), (NULL::int)) AS t(x);
```

```output
    avg_skip_null    |  avg_null_as_zero
---------------------+---------------------
 15.0000000000000000 | 10.0000000000000000
(1 row)
```

Is a missing rating "unknown" (skip it) or "zero"? SQL assumes unknown. If you mean zero, say `COALESCE(x, 0)`.

### Aggregates over zero rows return NULL, except count

```sql
SELECT sum(price) AS s, avg(price) AS a, count(*) AS c, max(price) AS m
FROM products WHERE price > 5000;
```

```output
 s | a | c | m
---+---+---+---
   |   | 0 |
(1 row)
```

The sum of nothing is `NULL`, not `0`. In Java this arrives as `null` and can cause a `NullPointerException` when unboxed into `long` or `BigDecimal` maths. Use `COALESCE(sum(price), 0)`. Notice there is still **one** row: an aggregate without `GROUP BY` always returns exactly one row.

### With GROUP BY, an empty result has zero rows

```sql
SELECT count(*) FROM products GROUP BY category HAVING false;
```

```output
 count
-------
(0 rows)
```

No groups means no rows, not a row with `0`. So "orders per customer" never shows customers with zero orders. To include them, start from `customers` and use a `LEFT JOIN` (next topic).

### Integer averages lose precision if you divide yourself

```sql
SELECT sum(quantity) / count(*) AS int_avg, avg(quantity) AS real_avg FROM order_items;
```

```output
 int_avg |      real_avg
---------+--------------------
       2 | 2.5714285714285714
(1 row)
```

`sum(int)` is `bigint` and `count(*)` is `bigint`, so the division is integer division. `avg()` returns `numeric` and keeps the fraction.

### `sum` widens the type, so it does not overflow easily

```sql
SELECT sum(2147483647::int) AS big FROM generate_series(1, 3);
SELECT pg_typeof(sum(1::int)) AS t1, pg_typeof(avg(1::int)) AS t2, pg_typeof(count(*)) AS t3;
```

```output
    big
------------
 6442450941
(1 row)

   t1   |   t2    |   t3
--------+---------+--------
 bigint | numeric | bigint
(1 row)
```

The sum of `INT`s is a `BIGINT`, and `count` is always `BIGINT`. In JDBC read them with `getLong`, not `getInt`. In Spring Data, a `count` query returns `long`.

### NULL forms its own group

```sql
SELECT city, count(*) FROM customers GROUP BY city ORDER BY city;
```

```output
  city  | count
--------+-------
 Berlin |     2
 Lisbon |     1
 Paris  |     1
        |     1
(4 rows)
```

For grouping (and `DISTINCT`), all NULLs are treated as one group, even though `NULL = NULL` is not true in a `WHERE`. Label it with `COALESCE(city, 'unknown')` if it appears in a report.

## Recap

- `count`, `sum`, `avg`, `min`, `max` squash many rows into one value; all except `count(*)` skip NULLs.
- `GROUP BY` makes one output row per group; every selected column must be grouped or aggregated (or depend on a grouped primary key).
- `WHERE` filters rows before grouping; `HAVING` filters groups after. Aggregates are allowed only in `HAVING`, `SELECT` and `ORDER BY`.
- Over zero rows, `sum`/`avg`/`max` give NULL: wrap them in `COALESCE`.
- `count(*) FILTER (WHERE ...)` counts several conditions in one pass.
- `string_agg` and `array_agg` collect values; grouping does not sort, so use `ORDER BY`.
- `sum` of ints and `count` return `bigint`; `avg` returns `numeric`.

## Check yourself

:::qa What is the difference between WHERE and HAVING?
WHERE filters individual rows before they are grouped and cannot use aggregates. HAVING filters whole groups after aggregation and can use aggregates such as `count(*) > 5`.
:::

:::qa Why does `SELECT customer_id, ordered_at, count(*) FROM orders GROUP BY customer_id` fail?
Each customer group can contain several orders with different dates, so `ordered_at` has no single value per group. Group by it too, or aggregate it, for example `max(ordered_at)`.
:::

:::qa A table has 4 rows; the `rating` column holds 5, 3, NULL, NULL. What are `count(*)`, `count(rating)` and `avg(rating)`?
`4`, `2` and `4`. `count(rating)` and `avg` ignore the NULLs, so the average is (5 + 3) / 2.
:::

:::qa `SELECT sum(amount) FROM payments WHERE user_id = 999` for a user with no payments: what comes back?
One row containing NULL, not 0. Use `COALESCE(sum(amount), 0)` if you want zero.
:::

:::qa How do you count shipped and cancelled orders in a single query, one column each?
`SELECT count(*) FILTER (WHERE status = 'shipped') AS shipped, count(*) FILTER (WHERE status = 'cancelled') AS cancelled FROM orders;`
:::
