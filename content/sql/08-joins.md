---
title: Joins
summary: Combine rows from several tables with INNER, LEFT, RIGHT, FULL and CROSS joins; find missing matches; and avoid row multiplication and WHERE-kills-LEFT-JOIN traps.
level: intermediate
---

## Why do we need this?

In the `shop` database, an order does not store the customer's name. It stores `customer_id = 1`. The name lives once, in `customers`. That is good design (the [Normalization](#/sql/11-relationships-and-normalization) topic explains why): if Ana changes her email, you change one row, not every order she ever made.

But now a simple question, "show each order with the customer's name", needs data from **two** tables. Without joins you would do it in Java, with one query per order:

```java
// ❌ the "N+1 queries" pattern
for (Order o : orderRepo.findAll()) {                         // 1 query
    Customer c = customerRepo.findById(o.getCustomerId());    // + N queries
    print(o.getId() + " " + c.getName());
}
```

For 10,000 orders that is 10,001 round trips to the database. A **join** answers the same question in one query, and the database matches the rows efficiently, often with indexes. Joins are the heart of relational databases; once they click, SQL becomes very powerful.

:::why
A join stitches related rows from different tables together in one query, so you can keep data in tidy separate tables and still ask questions across them.
:::

## The idea in plain words

Imagine two lists on paper: a **guest list** (customers) and a **coat-check list** (orders), where each coat ticket has the guest's number on it.

- An **INNER JOIN** pairs each coat ticket with the guest whose number matches. Guests without a coat do not appear; tickets with an unknown number do not appear either. *Only matches.*
- A **LEFT JOIN** goes down the guest list and, for each guest, writes down their coat tickets. Guests with no coat still get a line, with the coat part left blank (`NULL`). *Everything from the left list, matches if any.*
- A **RIGHT JOIN** is the same, keeping everything from the *right* list.
- A **FULL JOIN** keeps everyone from both lists, matched where possible.
- A **CROSS JOIN** pairs every guest with every coat: all combinations.

```text
   customers        orders              INNER: matched pairs only
  +----+------+   +----+-------+        LEFT : all customers (+ NULLs if no order)
  | id | name |   | id | cust  |
  | 1  | Ana  |<--| 1  |  1    |        Chloe (3) and Eva (5) have no orders:
  | 2  | Ben  |<--| 3  |  2    |        INNER drops them, LEFT keeps them.
  | 3  |Chloe |   | 4  |  4    |
  +----+------+   +----+-------+
```

The `ON` clause is the matching rule: "a customer and an order belong together when `customers.id = orders.customer_id`".

## How it works

### INNER JOIN: only matching rows

```sql
SELECT o.id AS order_id, c.name, o.status
FROM orders o
JOIN customers c ON c.id = o.customer_id
ORDER BY o.id;
```

```output
 order_id | name |  status
----------+------+-----------
        1 | Ana  | shipped
        2 | Ana  | pending
        3 | Ben  | shipped
        4 | Dev  | cancelled
        5 | Ben  | shipped
(5 rows)
```

- `JOIN` means `INNER JOIN`; the word `INNER` is optional.
- `orders o` gives the table a short **alias**, `o`. Then `o.id` means "the `id` column of orders". When two tables both have an `id`, you must say which.
- Ana appears twice because she has two orders. One output row per **matching pair**.

### LEFT JOIN: keep every row from the left table

```sql
SELECT c.name, o.id AS order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
ORDER BY c.id, o.id;
```

```output
 name  | order_id
-------+----------
 Ana   |        1
 Ana   |        2
 Ben   |        3
 Ben   |        5
 Chloe |
 Dev   |        4
 Eva   |
(7 rows)
```

Chloe and Eva have no orders, but they are still listed, with `NULL` for the order columns. "Left" just means "the table written before the word JOIN".

### Finding rows with no match (anti-join)

"Customers who never ordered" is a classic. LEFT JOIN, then keep only the rows where the right side is missing:

```sql
SELECT c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;
```

```output
 name
-------
 Eva
 Chloe
(2 rows)
```

Same idea for "products nobody ever bought":

```sql
SELECT p.name
FROM products p
LEFT JOIN order_items oi ON oi.product_id = p.id
WHERE oi.product_id IS NULL;
```

```output
 name
------
 Lamp
(1 row)
```

`NOT EXISTS` (next topic) is another clear way to write this.

### Joining many tables

Each `JOIN` adds one more table, following the links:

```sql
SELECT o.id, c.name, p.name AS product, oi.quantity,
       p.price * oi.quantity AS line_total
FROM orders o
JOIN customers   c  ON c.id = o.customer_id
JOIN order_items oi ON oi.order_id = o.id
JOIN products    p  ON p.id = oi.product_id
ORDER BY o.id, p.name;
```

```output
 id | name | product | quantity | line_total
----+------+---------+----------+------------
  1 | Ana  | Laptop  |        1 |    1200.00
  1 | Ana  | Mouse   |        2 |      51.00
  2 | Ana  | Pen     |       10 |      20.00
  3 | Ben  | Chair   |        2 |     300.00
  3 | Ben  | Desk    |        1 |     300.00
  4 | Dev  | Mouse   |        1 |      25.50
  5 | Ben  | Laptop  |        1 |    1200.00
(7 rows)
```

### Join + GROUP BY: real reports

"How much has each customer spent, ignoring cancelled orders?"

```sql
SELECT c.name, sum(p.price * oi.quantity) AS spent
FROM customers c
JOIN orders      o  ON o.customer_id = c.id
JOIN order_items oi ON oi.order_id = o.id
JOIN products    p  ON p.id = oi.product_id
WHERE o.status <> 'cancelled'
GROUP BY c.id
ORDER BY spent DESC;
```

```output
 name |  spent
------+---------
 Ben  | 1800.00
 Ana  | 1271.00
(2 rows)
```

"How many orders does each customer have, **including zero**?" needs a LEFT JOIN and `count(o.id)`:

```sql
SELECT c.name, count(o.id) AS orders
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id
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

### Self join: a table joined to itself

An employee's manager is another employee in the same table. Give the table two aliases and treat them as two lists:

```sql
-- employees(id, name, manager_id): (1,'Ana',NULL), (2,'Ben',1), (3,'Cy',1), (4,'Di',2)
SELECT e.name AS employee, m.name AS manager
FROM employees e
LEFT JOIN employees m ON m.id = e.manager_id;
```

```output
 employee | manager
----------+---------
 Ana      |
 Ben      | Ana
 Cy       | Ana
 Di       | Ben
(4 rows)
```

LEFT JOIN, so Ana (the boss, with no manager) is kept.

### Join types at a glance

| Join | Keeps |
|---|---|
| `[INNER] JOIN` | only rows that match on both sides |
| `LEFT [OUTER] JOIN` | all left rows; right side NULL if no match |
| `RIGHT [OUTER] JOIN` | all right rows; left side NULL if no match |
| `FULL [OUTER] JOIN` | all rows from both sides |
| `CROSS JOIN` | every combination (no `ON`) |

Any RIGHT JOIN can be rewritten as a LEFT JOIN by swapping the tables. Most people only use LEFT, so queries read the same way every time.

## Edge cases & gotchas

### A WHERE on the right table turns a LEFT JOIN into an INNER JOIN

"All customers, with their shipped orders if any":

```sql
SELECT c.name, o.id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'shipped'
ORDER BY c.id;
```

```output
 name | id
------+----
 Ana  |  1
 Ben  |  5
 Ben  |  3
(3 rows)
```

Chloe, Dev and Eva vanished. For them `o.status` is NULL (or `'cancelled'` for Dev), and `WHERE` throws those rows away *after* the join. Put conditions on the right-hand table **in the ON clause**:

```sql
SELECT c.name, o.id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'shipped'
ORDER BY c.id, o.id;
```

```output
 name  | id
-------+----
 Ana   |  1
 Ben   |  3
 Ben   |  5
 Chloe |
 Dev   |
 Eva   |
(6 rows)
```

:::edge
Surprise: in a LEFT JOIN, filters on the right table belong in ON. In WHERE they silently drop the unmatched rows you wanted to keep. (The exception is `WHERE right.id IS NULL`, which is exactly how an anti-join works.)
:::

### `count(*)` counts the NULL row after a LEFT JOIN

```sql
SELECT c.name, count(*) AS wrong
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id ORDER BY c.id;
```

```output
 name  | wrong
-------+-------
 Ana   |     2
 Ben   |     2
 Chloe |     1
 Dev   |     1
 Eva   |     1
(5 rows)
```

Chloe and Eva show 1 order. The LEFT JOIN gave each of them one row (with NULLs), and `count(*)` counts rows. Count a column from the right table instead, `count(o.id)`, which skips NULLs.

### Joining two "many" tables multiplies rows

Joining orders *and* order items, then counting orders:

```sql
SELECT c.name, count(o.id) AS n_orders, count(oi.product_id) AS n_items
FROM customers c
LEFT JOIN orders o       ON o.customer_id = c.id
LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY c.id ORDER BY c.id;
```

```output
 name  | n_orders | n_items
-------+----------+---------
 Ana   |        3 |       3
 Ben   |        3 |       3
 Chloe |        0 |       0
 Dev   |        1 |       1
 Eva   |        0 |       0
(5 rows)
```

Ana has 2 orders, not 3. Order 1 has two items, so it appears on two rows, and `count(o.id)` counts it twice. Every join to a "many" table can multiply rows, and sums and counts on the other side get inflated ("fan-out"). Fixes: `count(DISTINCT o.id)`, or aggregate each child table in a subquery *before* joining.

:::warn
If a report's totals look too big after adding a join, suspect fan-out first.
:::

### Ambiguous column names

```sql
SELECT name, id FROM customers JOIN orders ON orders.customer_id = customers.id;
```

```output
ERROR:  column reference "id" is ambiguous
```

Both tables have an `id`. Prefix every column with a table alias in multi-table queries (`c.id`, `o.id`). This also protects the query if someone later adds a same-named column to the other table.

### Joining on the wrong column runs fine and gives nonsense

```sql
SELECT o.id, c.name FROM orders o JOIN customers c USING (id) ORDER BY o.id;
```

```output
 id | name
----+-------
  1 | Ana
  2 | Ben
  3 | Chloe
  4 | Dev
  5 | Eva
(5 rows)
```

`USING (id)` means `o.id = c.id`: order 3 is matched with customer 3, which is meaningless. SQL cannot know your intent. Always join a **foreign key** to the **primary key** it references (`o.customer_id = c.id`), and sanity-check the row count.

### The forgotten join condition: a Cartesian product

```sql
SELECT count(*) FROM customers, orders;
```

```output
 count
-------
    25
(1 row)
```

The old comma syntax with no matching condition in `WHERE` pairs every customer with every order: 5 × 5 = 25 rows. With two 100,000-row tables, that is 10 billion rows. Always use explicit `JOIN ... ON`, which makes a missing condition a syntax error. If you really want all combinations, write `CROSS JOIN` so readers know it is deliberate.

### NULL keys never match, even in a FULL JOIN

```sql
-- a: (1,'a1'), (2,'a2'), (NULL,'anull')     b: (2,'b2'), (3,'b3'), (NULL,'bnull')
SELECT a.va, b.vb FROM a FULL JOIN b ON a.k = b.k ORDER BY a.va, b.vb;
```

```output
  va   |  vb
-------+-------
 a1    |
 a2    | b2
 anull |
       | b3
       | bnull
(5 rows)
```

Only `2` matched. The two NULL keys did not match each other, because `NULL = NULL` is unknown. FULL JOIN keeps every unmatched row from both sides, with NULLs on the missing side.

### RIGHT JOIN is just LEFT JOIN backwards

```sql
SELECT c.name, o.id AS order_id
FROM orders o RIGHT JOIN customers c ON c.id = o.customer_id
WHERE o.id IS NULL;
```

```output
 name  | order_id
-------+----------
 Eva   |
 Chloe |
(2 rows)
```

Same answer as the LEFT JOIN anti-join, with the tables swapped. Pick one style (LEFT) and stick to it.

### Join performance needs indexes on the foreign key

Postgres automatically indexes primary keys, but **not** foreign key columns. Joining `orders.customer_id` to `customers.id` on big tables is much faster with `CREATE INDEX ON orders (customer_id);`. The [Indexes](#/sql/12-indexes-and-explain) topic shows how to check with `EXPLAIN`.

## Recap

- A join combines rows from tables using an `ON` matching rule, usually `foreign_key = primary_key`.
- `JOIN` (inner) keeps matches only; `LEFT JOIN` keeps all left rows and fills the right with NULL.
- Anti-join: `LEFT JOIN ... WHERE right.id IS NULL` finds rows with no match.
- In a LEFT JOIN, put filters on the right table in `ON`, not `WHERE`.
- After a LEFT JOIN use `count(right.id)`, not `count(*)`.
- Joining two one-to-many tables multiplies rows: use `count(DISTINCT ...)` or pre-aggregate.
- Use table aliases and prefix every column; write `CROSS JOIN` only on purpose.
- Index foreign key columns that you join on.

## Check yourself

:::qa What is the difference between an INNER JOIN and a LEFT JOIN of customers to orders?
INNER returns only customers who have at least one order (one row per order). LEFT returns every customer; those without orders get one row with NULLs in the order columns.
:::

:::qa How do you list customers who have never placed an order?
`SELECT c.* FROM customers c LEFT JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL;` (or `WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`).
:::

:::qa Your LEFT JOIN query has `WHERE o.created_at > '2026-01-01'`, and customers without orders disappeared. Why, and what is the fix?
For unmatched customers `o.created_at` is NULL, and the WHERE condition is unknown, so those rows are dropped. Move the condition into the ON clause: `LEFT JOIN orders o ON o.customer_id = c.id AND o.created_at > '2026-01-01'`.
:::

:::qa After joining orders to order_items, `sum(o.shipping_fee)` is far too high. Why?
Each order is repeated once per item, so its shipping fee is summed several times (fan-out). Sum the fee from orders alone, or aggregate the items in a subquery before joining.
:::

:::qa How many rows does `SELECT * FROM a CROSS JOIN b` return if `a` has 4 rows and `b` has 6?
24: every row of `a` paired with every row of `b`.
:::
