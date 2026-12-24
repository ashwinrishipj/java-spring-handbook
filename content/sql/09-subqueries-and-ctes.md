---
title: Subqueries, CTEs and Set Operations
summary: Use a query inside another query, name steps with WITH (CTEs), walk trees with recursive CTEs, combine results with UNION, and avoid the NOT IN and scope traps.
level: intermediate
---

## Why do we need this?

Some questions need **two steps**:

- "Which products cost more than the **average** price?" First work out the average, then compare each product with it.
- "Which customers have **never** ordered?" First find who has ordered, then take everyone else.
- "What has each customer spent?" First total each order, then total those per customer.

Without a way to chain steps, you would run the first query, copy the answer into Java, and paste it into a second query:

```java
// ❌ two round trips, and the value can be stale by the time you use it
BigDecimal avg = jdbc.queryForObject("SELECT avg(price) FROM products", BigDecimal.class);
List<String> names = jdbc.queryForList(
    "SELECT name FROM products WHERE price > ?", String.class, avg);
```

A **subquery** puts the first query *inside* the second, so the database does both steps in one go. A **CTE** (`WITH ...`) lets you give each step a name, so a five-step report reads top to bottom like a recipe instead of a pile of nested brackets.

:::why
Subqueries and CTEs let one SQL statement answer multi-step questions, with each step either nested inside or named in order.
:::

## The idea in plain words

Remember that **every query returns a table**. That means a query's result can be used anywhere SQL expects a value or a table:

- As **one value**: `price > (SELECT avg(price) FROM products)`. The inner query must return exactly one row and one column.
- As a **list** to check against: `id IN (SELECT customer_id FROM orders)`.
- As a **temporary table** to select from: `FROM (SELECT ...) AS t`.

A **CTE** is the same thing with a name tag, like writing intermediate results on labelled sticky notes before the final step:

```text
 WITH order_totals AS ( ...step 1... ),      <- sticky note "order_totals"
      customer_totals AS ( ...uses step 1... )
 SELECT ... FROM customer_totals ...;        <- final answer uses the notes
```

The notes only exist while that one statement runs.

## How it works

### Scalar subquery: one value

```sql
SELECT name, price FROM products
WHERE price > (SELECT avg(price) FROM products);
```

```output
  name  |  price
--------+---------
 Laptop | 1200.00
 Desk   |  300.00
(2 rows)
```

The inner query gives one number (287.08...), and the outer query compares each product with it.

### IN and EXISTS: list membership

```sql
SELECT name FROM customers
WHERE id IN (SELECT customer_id FROM orders WHERE status = 'shipped');
```

```output
 name
------
 Ana
 Ben
(2 rows)
```

`EXISTS` asks "does the inner query return at least one row?". It is usually **correlated**: the inner query refers to the current outer row (`c.id`).

```sql
SELECT c.name FROM customers c
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

SELECT c.name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

```output
 name
------
 Ana
 Ben
 Dev
(3 rows)

 name
-------
 Eva
 Chloe
(2 rows)
```

`SELECT 1` is a convention: EXISTS only cares *whether* a row exists, not what is in it. Postgres stops looking at the first match, so EXISTS is efficient.

### Correlated subquery in SELECT

```sql
SELECT c.name,
       (SELECT count(*) FROM orders o WHERE o.customer_id = c.id) AS orders
FROM customers c
ORDER BY c.id;
```

```output
 name  | orders
-------+--------
 Ana   |      2
 Ben   |      2
 Chloe |      0
 Dev   |      1
 Eva   |      0
(5 rows)
```

Conceptually it runs once per customer. Here `count(*)` is correct (0 for Chloe), because each inner query counts only real orders. Compare with the LEFT JOIN version in the Joins topic.

### Subquery in FROM (derived table)

```sql
SELECT category, avg_price
FROM (SELECT category, avg(price) AS avg_price FROM products GROUP BY category) AS t
WHERE avg_price > 100;
```

```output
  category   |      avg_price
-------------+----------------------
 furniture   | 165.0000000000000000
 electronics | 612.7500000000000000
(2 rows)
```

This also gets around "you cannot use an alias in WHERE": the inner query creates `avg_price`, and the outer query filters on it like a normal column.

### CTEs: WITH name AS (...)

"What has each customer spent (excluding cancelled orders), including people who spent nothing?" In three named steps:

```sql
WITH order_totals AS (
  SELECT oi.order_id, sum(p.price * oi.quantity) AS total
  FROM order_items oi JOIN products p ON p.id = oi.product_id
  GROUP BY oi.order_id
), customer_totals AS (
  SELECT o.customer_id, sum(t.total) AS spent
  FROM orders o JOIN order_totals t ON t.order_id = o.id
  WHERE o.status <> 'cancelled'
  GROUP BY o.customer_id
)
SELECT c.name, COALESCE(ct.spent, 0) AS spent
FROM customers c
LEFT JOIN customer_totals ct ON ct.customer_id = c.id
ORDER BY spent DESC, c.name;
```

```output
 name  |  spent
-------+---------
 Ben   | 1800.00
 Ana   | 1271.00
 Chloe |       0
 Dev   |       0
 Eva   |       0
(5 rows)
```

Each step is small and testable: run `order_totals` alone to check it. Because items are totalled *per order* before joining, there is no fan-out problem. Dev's only order was cancelled, so he spent 0.

### Recursive CTEs: walking a tree

Some data is a tree: employees and managers, categories and sub-categories, comments and replies. `WITH RECURSIVE` follows the links level by level:

```sql
-- staff(id, name, manager_id): (1,'Ana',NULL), (2,'Ben',1), (3,'Cy',1), (4,'Di',2)
WITH RECURSIVE chain AS (
  SELECT id, name, manager_id, 1 AS depth FROM staff WHERE id = 4     -- start: Di
  UNION ALL
  SELECT s.id, s.name, s.manager_id, c.depth + 1
  FROM staff s JOIN chain c ON s.id = c.manager_id                    -- step: go up
)
SELECT name, depth FROM chain ORDER BY depth;
```

```output
 name | depth
------+-------
 Di   |     1
 Ben  |     2
 Ana  |     3
(3 rows)
```

The first part is the **starting row**. The second part runs again and again, each time using the rows found by the previous round, until it finds nothing new (Ana has no manager).

### Set operations: UNION, INTERSECT, EXCEPT

These combine two result sets **vertically** (stacking rows), unlike joins, which combine them side by side.

```sql
SELECT city FROM customers WHERE city IS NOT NULL
UNION
SELECT 'Madrid'
ORDER BY 1;
```

```output
  city
--------
 Berlin
 Lisbon
 Madrid
 Paris
(4 rows)
```

| Operator | Result |
|---|---|
| `UNION` | rows in either, **duplicates removed** |
| `UNION ALL` | rows in either, duplicates kept (faster) |
| `INTERSECT` | rows in both |
| `EXCEPT` | rows in the first but not the second |

```sql
-- customers with both a shipped and a pending order
SELECT customer_id FROM orders WHERE status = 'shipped'
INTERSECT
SELECT customer_id FROM orders WHERE status = 'pending';

-- customer ids that never ordered
SELECT id FROM customers EXCEPT SELECT customer_id FROM orders ORDER BY 1;
```

```output
 customer_id
-------------
           1
(1 row)

 id
----
  3
  5
(2 rows)
```

## Edge cases & gotchas

### NOT IN with a NULL in the subquery returns nothing

"Staff who manage nobody" (Cy and Di):

```sql
SELECT name FROM staff WHERE id NOT IN (SELECT manager_id FROM staff);
```

```output
 name
------
(0 rows)
```

Ana's `manager_id` is NULL, so the list is `(NULL, 1, 1, 2)`. `id NOT IN (...)` becomes `id <> NULL AND ...`, which is never true. Use `NOT EXISTS`, which handles NULLs the way you expect:

```sql
SELECT s.name FROM staff s
WHERE NOT EXISTS (SELECT 1 FROM staff x WHERE x.manager_id = s.id);
```

```output
 name
------
 Cy
 Di
(2 rows)
```

:::edge
Surprise: `NOT IN (subquery)` returns zero rows if the subquery produces even one NULL. Prefer `NOT EXISTS` for "has no match" questions.
:::

### A scalar subquery must return at most one row

```sql
SELECT name FROM products
WHERE price = (SELECT price FROM products WHERE category = 'furniture');
```

```output
ERROR:  more than one row returned by a subquery used as an expression
```

There are three furniture prices; which one should `=` compare with? Use `IN (...)`, or reduce it to one value with `max()`, `min()` or `LIMIT 1`. This bug often hides until the data grows: it works in testing with one row and fails in production with two.

### A scalar subquery with zero rows gives NULL

```sql
SELECT name FROM products
WHERE price = (SELECT price FROM products WHERE category = 'toys');
```

```output
 name
------
(0 rows)
```

No error: the subquery becomes NULL, and `price = NULL` matches nothing. In a `SELECT` list you would just see an empty cell.

### An inner query can silently use an outer column

The `orders` table has no `email` column. Look what happens:

```sql
SELECT name FROM customers WHERE email IN (SELECT email FROM orders);
```

```output
 name
------
 Ana
 Ben
 Dev
 Eva
(4 rows)
```

Instead of an error, Postgres resolved `email` to the **outer** table, `customers.email`. The condition became "my email is in a list of my own email", which is true for everyone who has one. Put that in a `DELETE` and you wipe most of the table. Qualify columns inside subqueries and the mistake becomes an error:

```sql
SELECT name FROM customers WHERE email IN (SELECT o.email FROM orders o);
```

```output
ERROR:  column o.email does not exist
```

:::warn
Always prefix columns with a table alias inside subqueries, especially in UPDATE and DELETE.
:::

### UNION removes duplicates; UNION ALL keeps them

```sql
SELECT category FROM products UNION ALL SELECT 'misc';
```

```output
  category
-------------
 electronics
 electronics
 furniture
 furniture
 stationery
 furniture
 misc
(7 rows)
```

`UNION` has to sort or hash everything to remove duplicates. If you know there are none, or want them, `UNION ALL` is faster. Pick deliberately.

### Set operations need matching columns

```sql
SELECT name, 1 FROM customers UNION SELECT name FROM products;
```

```output
ERROR:  each UNION query must have the same number of columns
```

Both sides need the same number of columns with compatible types, matched **by position, not by name**. The result's column names come from the first query. `ORDER BY` at the end sorts the combined result.

### Derived tables need an alias in older Postgres

`FROM (SELECT ...) WHERE ...` without `AS t` works in Postgres 16 and later. Postgres 15 and earlier fail with `subquery in FROM must have an alias`. Add the alias anyway; it is needed in most other databases too.

### ALL and ANY compare with every value in a list

```sql
SELECT name FROM products
WHERE price > ALL (SELECT price FROM products WHERE category = 'furniture');
```

```output
  name
--------
 Laptop
(1 row)
```

`> ALL` means "greater than every value" (here, more than 300). `> ANY` means "greater than at least one". They are rarely needed (`> (SELECT max(...))` reads better) but appear in interviews. Watch out: `x > ALL (empty list)` is **true**.

### A recursive CTE can loop forever

If the data has a cycle (A manages B, B manages A), the recursive part never runs out of new rows. Guard it with a depth limit (`WHERE c.depth < 20`) or, in Postgres 14+, the `CYCLE` clause. Use `UNION` instead of `UNION ALL` to stop on exact duplicate rows.

### CTE or subquery: is one faster?

Since Postgres 12, a CTE used once is usually **inlined**, so it performs the same as the equivalent subquery. Before 12, every CTE was computed separately first, which sometimes made queries much slower. Choose whichever reads better. (`AS MATERIALIZED` / `AS NOT MATERIALIZED` let you force either behaviour.)

## Recap

- Every query returns a table, so it can be used as a value, a list or a table inside another query.
- Scalar subqueries must return at most one row; zero rows become NULL.
- `EXISTS` / `NOT EXISTS` test for a matching row and handle NULLs correctly. Avoid `NOT IN (subquery)`.
- Qualify columns inside subqueries, or they can silently refer to the outer table.
- `WITH name AS (...)` (a CTE) names steps so long queries read top to bottom.
- `WITH RECURSIVE` walks trees and hierarchies; guard against cycles.
- `UNION` (de-duplicates), `UNION ALL` (keeps all), `INTERSECT`, `EXCEPT` stack results by column position.

## Check yourself

:::qa Why might `WHERE id NOT IN (SELECT user_id FROM bans)` return no rows even though most users are not banned?
If any `bans.user_id` is NULL, the NOT IN condition is unknown for every row. Use `WHERE NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = users.id)`.
:::

:::qa What happens with `WHERE price = (SELECT price FROM products WHERE category = 'furniture')` when there are three furniture products?
An error: "more than one row returned by a subquery used as an expression". Use `IN`, or reduce the subquery to one value with an aggregate.
:::

:::qa What is the difference between UNION and UNION ALL?
UNION removes duplicate rows from the combined result (extra work); UNION ALL keeps every row and is faster.
:::

:::qa When would you use a CTE instead of nested subqueries?
When the query has several steps. Naming each step with WITH makes it readable, lets you test steps separately, and lets you reuse a step more than once in the final query.
:::

:::qa What are the two parts of a recursive CTE?
A starting (anchor) query, then `UNION ALL`, then a recursive query that refers to the CTE itself. The recursive part repeats with the newly found rows until it returns nothing.
:::
