---
title: SELECT and WHERE
summary: Read data with SELECT, filter rows with WHERE, combine conditions, use IN, BETWEEN, LIKE and CASE, and understand how NULL changes every comparison.
level: beginner
---

## Why do we need this?

The `shop` database (from the setup topic) is small, but real tables have millions of rows. Nobody wants "all the products"; they want questions answered:

- Which products cost under 100?
- Which customers live in Berlin?
- Which orders were placed in February?

In Java you would load everything into a list and loop over it with `if` statements, pulling every row across the network just to throw most of them away:

```java
// ❌ fetch everything, filter in Java
for (Product p : allProductsFromDb) {
    if (p.getPrice().compareTo(new BigDecimal("100")) < 0) cheap.add(p);
}
```

With `SELECT ... WHERE`, the database does the filtering where the data lives, can use indexes to skip rows it does not need, and sends back only the answer. `SELECT` is the statement you will write more than any other, so it pays to know it well. Its trickiest part is `NULL`, which does not behave like Java's `null`.

:::why
SELECT with WHERE lets the database find exactly the rows and columns you need, quickly, instead of you fetching everything and filtering by hand.
:::

## The idea in plain words

A `SELECT` is a **request slip to a warehouse clerk**:

```text
 SELECT name, price      <- which boxes to copy onto the answer sheet (columns)
 FROM   products         <- which shelf to look on (table)
 WHERE  price < 100;     <- which items to pick (row filter)
```

The clerk walks along the shelf, checks every item against your `WHERE` condition, and for each one that passes, copies the columns you asked for onto the answer sheet. Items that fail are simply skipped.

The condition is a yes/no question asked of **each row**. With one twist: SQL has a third answer, **"unknown"**. A row is kept only when the answer is a definite *yes*. Rows where the answer is *no* or *unknown* are both dropped. Unknown comes from `NULL`, and it explains most of the surprises in this topic.

## How it works

### Choosing columns

```sql
SELECT * FROM products;
```

```output
 id |  name  |  category   |  price
----+--------+-------------+---------
  1 | Laptop | electronics | 1200.00
  2 | Mouse  | electronics |   25.50
  3 | Desk   | furniture   |  300.00
  4 | Chair  | furniture   |  150.00
  5 | Pen    | stationery  |    2.00
  6 | Lamp   | furniture   |   45.00
(6 rows)
```

`*` means all columns. It is fine for exploring, but in application code list the columns you need. That is clearer, sends less data, and does not break when someone adds a column.

You can also calculate columns and name them with `AS` (an *alias*):

```sql
SELECT name, price, price * 1.2 AS price_with_tax
FROM products
WHERE category = 'furniture';
```

```output
 name  | price  | price_with_tax
-------+--------+----------------
 Desk  | 300.00 |        360.000
 Chair | 150.00 |        180.000
 Lamp  |  45.00 |         54.000
(3 rows)
```

### Comparison operators

| Operator | Meaning |
|---|---|
| `=` | equal (one `=`, not `==`) |
| `<>` or `!=` | not equal |
| `<`, `<=`, `>`, `>=` | ordering (works for numbers, text and dates) |
| `IS NULL` / `IS NOT NULL` | value is missing / present |

### Combining conditions: AND, OR, NOT

```sql
SELECT name FROM products WHERE category = 'furniture' AND price < 200;
SELECT name FROM products WHERE category = 'stationery' OR price > 1000;
```

```output
 name
-------
 Chair
 Lamp
(2 rows)

  name
--------
 Laptop
 Pen
(2 rows)
```

### IN, BETWEEN and LIKE

```sql
SELECT name FROM products WHERE category IN ('electronics', 'stationery');
SELECT name, price FROM products WHERE price BETWEEN 25.50 AND 300;
```

```output
  name
--------
 Laptop
 Mouse
 Pen
(3 rows)

 name  | price
-------+--------
 Mouse |  25.50
 Desk  | 300.00
 Chair | 150.00
 Lamp  |  45.00
(4 rows)
```

- `IN (a, b, c)` is short for `= a OR = b OR = c`.
- `BETWEEN x AND y` **includes both ends**: `>= x AND <= y`. Note that 25.50 and 300 are both in the answer.

`LIKE` matches text patterns. `%` means "any number of characters (including none)" and `_` means "exactly one character":

```sql
SELECT name FROM customers WHERE name LIKE 'D%';     -- starts with D
SELECT name FROM customers WHERE name LIKE '_e%';    -- second letter is e
```

```output
 name
------
 Dev
(1 row)

 name
------
 Ben
 Dev
(2 rows)
```

### Date ranges

Dates compare naturally. For "all of February", use a half-open range: from the first day, up to but **not including** the first day of the next month.

```sql
SELECT id, status FROM orders
WHERE ordered_at >= '2026-02-01' AND ordered_at < '2026-03-01';
```

```output
 id | status
----+---------
  2 | pending
  3 | shipped
(2 rows)
```

This pattern is also correct for `TIMESTAMPTZ` columns, where `BETWEEN '2026-02-01' AND '2026-02-28'` would silently miss everything after midnight on the 28th.

### CASE: if/else inside a query

```sql
SELECT name,
       CASE WHEN price >= 300 THEN 'expensive'
            WHEN price >= 50  THEN 'medium'
            ELSE 'cheap'
       END AS band
FROM products;
```

```output
  name  |   band
--------+-----------
 Laptop | expensive
 Mouse  | cheap
 Desk   | expensive
 Chair  | medium
 Pen    | cheap
 Lamp   | cheap
(6 rows)
```

Like a Java `if / else if / else`: the first matching `WHEN` wins. With no `ELSE`, unmatched rows get `NULL`.

### Handy functions

```sql
SELECT upper(name) AS up, length(name) AS len, lower(email) AS em
FROM customers WHERE id = 1;
```

```output
 up  | len |      em
-----+-----+--------------
 ANA |   3 | ana@mail.com
(1 row)
```

Others you will use: `trim`, `substring`, `replace`, `round`, `abs`, `now()`, `current_date`, and `COALESCE` (below).

### How NULL works (three-valued logic)

`NULL` means **"unknown"**. Any comparison with unknown is itself unknown, and most maths or text operations with `NULL` give `NULL`:

```sql
SELECT NULL = NULL AS a, NULL <> 1 AS b, NULL IS NULL AS c,
       1 + NULL AS d, 'x' || NULL AS e;
```

```output
 a | b | c | d | e
---+---+---+---+---
   |   | t |   |
(1 row)
```

Only `IS NULL` gives a real answer. (psql shows `NULL` as an empty cell.) Use `COALESCE(value, fallback)` to replace a `NULL` with something:

```sql
SELECT name, COALESCE(city, 'unknown') AS city FROM customers;
```

```output
 name  |  city
-------+---------
 Ana   | Lisbon
 Ben   | Berlin
 Chloe | Paris
 Dev   | Berlin
 Eva   | unknown
(5 rows)
```

## Edge cases & gotchas

### `<>` silently drops NULL rows

"Everyone not in Berlin" sounds like Ana, Chloe and Eva:

```sql
SELECT name, city FROM customers WHERE city <> 'Berlin';
```

```output
 name  |  city
-------+--------
 Ana   | Lisbon
 Chloe | Paris
(2 rows)
```

Eva is missing. Her city is `NULL`, so `NULL <> 'Berlin'` is unknown, and unknown rows are dropped. Fix it explicitly, or with Postgres's null-safe comparison:

```sql
SELECT name, city FROM customers WHERE city <> 'Berlin' OR city IS NULL;
SELECT name, city FROM customers WHERE city IS DISTINCT FROM 'Berlin';
```

Both return Ana, Chloe and Eva. `IS DISTINCT FROM` treats `NULL` as a normal value: two `NULL`s are "not distinct", and `NULL` vs `'Berlin'` is "distinct".

:::edge
Surprise: `WHERE x <> 'value'` never returns rows where `x` is NULL. Ask yourself "what about NULLs?" every time you write a negative condition.
:::

### `NOT IN` with a NULL in the list returns nothing

```sql
SELECT name FROM customers WHERE city NOT IN ('Paris', NULL);
```

```output
 name
------
(0 rows)
```

`NOT IN ('Paris', NULL)` means `city <> 'Paris' AND city <> NULL`. The second part is always unknown, so the whole condition can never be true. In practice this happens with `NOT IN (SELECT ...)` when the subquery returns a `NULL`. Use `NOT EXISTS` instead (see the [Subqueries](#/sql/09-subqueries-and-ctes) topic). This is a famous interview question.

### AND binds tighter than OR

"Electronics or furniture, under 100":

```sql
SELECT name, category, price FROM products
WHERE category = 'electronics' OR category = 'furniture' AND price < 100;
```

```output
  name  |  category   |  price
--------+-------------+---------
 Laptop | electronics | 1200.00
 Mouse  | electronics |   25.50
 Lamp   | furniture   |   45.00
(3 rows)
```

The 1200 laptop sneaked in. SQL read it as `electronics OR (furniture AND price < 100)`, just as `*` binds tighter than `+`. Add brackets:

```sql
SELECT name, category, price FROM products
WHERE (category = 'electronics' OR category = 'furniture') AND price < 100;
```

```output
 name  |  category   | price
-------+-------------+-------
 Mouse | electronics | 25.50
 Lamp  | furniture   | 45.00
(2 rows)
```

:::tip
Whenever you mix AND and OR, add brackets, even when you think you do not need them.
:::

### You cannot use a column alias in WHERE

```sql
SELECT name, price * 1.2 AS gross FROM products WHERE gross > 100;
```

```output
ERROR:  column "gross" does not exist
```

SQL runs `FROM`, then `WHERE`, and only then `SELECT`, so the alias does not exist yet when `WHERE` runs. Repeat the expression (`WHERE price * 1.2 > 100`) or wrap the query in a subquery or CTE. (`ORDER BY` runs after `SELECT`, so aliases *are* allowed there.)

```text
 Logical order:  FROM -> WHERE -> GROUP BY -> HAVING -> SELECT -> ORDER BY -> LIMIT
```

### LIKE is case-sensitive; ILIKE is not

```sql
SELECT name FROM customers WHERE name LIKE 'a%';
SELECT name FROM customers WHERE name ILIKE 'a%';
```

```output
 name
------
(0 rows)

 name
------
 Ana
(1 row)
```

`ILIKE` is Postgres-only. The portable way is `WHERE lower(name) LIKE 'a%'`. For emails, store them lower-cased in the first place.

### Searching for a literal `%` or `_`

`_` is a wildcard, so `LIKE '%_%'` matches every non-empty string. Escape it with a backslash, Postgres's default escape character: `LIKE '%\_%'` finds names that actually contain an underscore. (In our data there are none, so it returns 0 rows.)

### `BETWEEN` with the bounds the wrong way round

```sql
SELECT name, price FROM products WHERE price BETWEEN 300 AND 25.50;
```

```output
 name | price
------+-------
(0 rows)
```

`BETWEEN a AND b` means `>= a AND <= b`, so the smaller value must come first. No error, just no rows. (Postgres also has `BETWEEN SYMMETRIC`, which accepts either order.)

### Trailing spaces matter for TEXT

```sql
SELECT 'a' = 'a ' AS trailing_space;
```

```output
 trailing_space
----------------
 f
(1 row)
```

A value saved from a form as `'Berlin '` will not match `'Berlin'`. Trim input before you store it.

### A typo in a column name is an error, but a typo in a value is not

`WHERE status = 'shiped'` (misspelled) returns 0 rows without complaint, because it is a valid, if pointless, question. When a query unexpectedly returns nothing, check your literal values first. A `CHECK` constraint or an enum-like lookup table ([Keys and Constraints](#/sql/10-keys-and-constraints)) stops bad values from being stored in the first place.

## Recap

- `SELECT columns FROM table WHERE condition`; list columns explicitly in app code.
- `=` (not `==`), `<>`, `<`, `>`, `IN`, `BETWEEN` (inclusive), `LIKE` (`%` many, `_` one), `ILIKE` (Postgres, case-insensitive).
- A row is kept only when `WHERE` is definitely **true**; false and unknown are both dropped.
- Any comparison with `NULL` is unknown. Use `IS NULL`, `IS DISTINCT FROM` and `COALESCE`.
- `NOT IN` with a NULL returns nothing, and `<>` hides NULL rows.
- AND binds tighter than OR: use brackets.
- `WHERE` cannot see `SELECT` aliases; `ORDER BY` can.
- For date ranges use `>= start AND < next_start`.

## Check yourself

:::qa A table has 10 rows; 3 have `status = 'done'` and 2 have `status IS NULL`. How many rows does `WHERE status <> 'done'` return?
5, not 7. The 2 NULL rows give unknown and are dropped. Use `WHERE status IS DISTINCT FROM 'done'` to get 7.
:::

:::qa Why does `WHERE id NOT IN (SELECT manager_id FROM staff)` return no rows at all?
If any `manager_id` is NULL, the list contains NULL, and `id <> NULL` is unknown for every row, so no row can pass. Use `NOT EXISTS` or filter `WHERE manager_id IS NOT NULL` in the subquery.
:::

:::qa What does `WHERE a = 1 OR b = 2 AND c = 3` mean?
`a = 1 OR (b = 2 AND c = 3)`, because AND has higher precedence than OR. Add brackets to say what you mean.
:::

:::qa Why does `SELECT price * 2 AS double_price FROM products WHERE double_price > 50` fail?
`WHERE` is evaluated before `SELECT`, so the alias `double_price` does not exist yet. Use `WHERE price * 2 > 50`.
:::

:::qa What is `SELECT 1 + NULL;`?
`NULL`. Arithmetic with an unknown value gives an unknown result. Use `COALESCE(x, 0)` if missing should count as zero.
:::
