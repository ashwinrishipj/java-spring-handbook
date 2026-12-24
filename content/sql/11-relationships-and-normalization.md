---
title: Relationships and Normalization
summary: Model one-to-one, one-to-many and many-to-many relationships, split data so each fact lives in one place (1NF to 3NF in plain words), and know when to bend the rules.
level: intermediate
---

## Why do we need this?

The easiest table to design is one big spreadsheet with everything in it:

```text
 order_id | customer_name | customer_email | product
 ---------+---------------+----------------+--------
        1 | Ana           | ana@mail.com   | Laptop
        2 | Ana           | ana@mail.com   | Pen
        3 | Ana           | ana@old.com    | Desk     <- which email is right?
```

It works on day one. Then problems pile up:

- Ana's email is stored on **every** order. When she changes it, you must update every row, and if you miss one (row 3), the data now contradicts itself.
- You cannot store a new customer until they order something, because there is nowhere to put them.
- Deleting Ana's last order deletes the only record that she exists.

These are called update, insert and delete **anomalies**. **Normalization** is the habit of splitting data into tables so that **each fact is stored in exactly one place**, and **relationships** (foreign keys) connect the pieces back together. Get the shape right and your queries, constraints and JPA entities all become simpler.

:::why
Good table design stores each fact once and links tables with keys, so data cannot contradict itself and is easy to change.
:::

## The idea in plain words

Think about a school's paperwork.

- There is **one card per student** with their name and address. The address is written once, on that card.
- Each **exam result** sheet just says "student #42 got a B in Maths". It does not copy the student's address.
- Need the address for an exam result? Follow the number back to the student card. That "following the number" is a **join**.

There are only three shapes of relationship:

```text
 one-to-one    user ─── profile          each user has at most one profile
 one-to-many   customer ───< orders      one customer, many orders
 many-to-many  posts >───< tags          a post has many tags; a tag is on many posts
                     (needs a link table: post_tags)
```

Normalization is a checklist for spotting facts stored in the wrong place. In everyday words: **one value per cell, and every column describes the whole key of its table and nothing else.**

## How it works

### One-to-many: a foreign key on the "many" side

The most common relationship. The child stores the parent's id:

```sql
CREATE TABLE customers (id INT PRIMARY KEY, name TEXT NOT NULL, email TEXT);
CREATE TABLE orders (
  id          INT PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id),
  ordered_at  DATE NOT NULL
);
```

The rule of thumb: the foreign key always goes on the "many" side. A customer row cannot hold "a list of order ids", but each order can hold one customer id.

### Many-to-many: a link table

A blog post can have several tags, and a tag belongs to several posts. Neither side can hold a single foreign key, so you add a third table whose rows are the **pairs**:

```sql
CREATE TABLE posts (id INT PRIMARY KEY, title TEXT NOT NULL);
CREATE TABLE tags  (id INT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE post_tags (
  post_id INT REFERENCES posts(id) ON DELETE CASCADE,
  tag_id  INT REFERENCES tags(id),
  PRIMARY KEY (post_id, tag_id)          -- each pair only once
);
```

Querying goes through the link table with two joins:

```sql
SELECT p.title, string_agg(t.name, ', ' ORDER BY t.name) AS tags
FROM posts p
JOIN post_tags pt ON pt.post_id = p.id
JOIN tags t       ON t.id = pt.tag_id
GROUP BY p.id
ORDER BY p.id;
```

```output
  title   |      tags
----------+-----------------
 Intro    | java, sql
 Frontend | css, javascript
 DB tips  | postgres, sql
(3 rows)
```

And from the other direction, posts per tag:

```sql
SELECT t.name, count(*) AS posts
FROM tags t JOIN post_tags pt ON pt.tag_id = t.id
GROUP BY t.id ORDER BY posts DESC, t.name;
```

```output
    name    | posts
------------+-------
 sql        |     2
 css        |     1
 java       |     1
 javascript |     1
 postgres   |     1
(5 rows)
```

If the relationship has data of its own (the date a student enrolled, the quantity of a product in an order), it goes in the link table. `order_items` in the `shop` database is exactly this: a many-to-many between orders and products, with a `quantity`.

### One-to-one: a foreign key that is also unique

Use it to split optional or rarely used columns off a main table. Make the foreign key the primary key (or `UNIQUE`), so each user can have only one profile:

```sql
CREATE TABLE app_users (id INT PRIMARY KEY, email TEXT NOT NULL);
CREATE TABLE profiles  (user_id INT PRIMARY KEY REFERENCES app_users(id), bio TEXT);

INSERT INTO app_users VALUES (1, 'a@x.com');
INSERT INTO profiles VALUES (1, 'Hi there');
INSERT INTO profiles VALUES (1, 'Second profile?');
```

```output
INSERT 0 1

INSERT 0 1

ERROR:  duplicate key value violates unique constraint "profiles_pkey"
DETAIL:  Key (user_id)=(1) already exists.
```

Without the uniqueness, "one-to-one" is really one-to-many, however your Java code treats it.

### Normal forms in plain words

| Form | Rule | Breaks it |
|---|---|---|
| **1NF** | One value per cell, no repeating groups | `tags = 'java,sql'`, or columns `phone1, phone2, phone3` |
| **2NF** | In a table with a composite key, every column depends on the **whole** key | `order_items(order_id, product_id, quantity, product_name)`: `product_name` depends only on `product_id` |
| **3NF** | Columns depend on the key, not on other non-key columns | `orders(id, customer_id, customer_email)`: email depends on `customer_id`, not on the order |

The famous summary: every column must depend on "the key, the whole key, and nothing but the key". The fix is always the same: move the misplaced column to the table whose key it really describes, and refer to it by id.

### Designing step by step

1. List the **things** (nouns): customers, products, orders. Each becomes a table with an `id`.
2. For each pair of things, ask "one or many on each side?" and add a foreign key or a link table.
3. For each column, ask "is this a fact about *this* row's key?". If it describes something else, move it.
4. Add constraints: `NOT NULL`, `UNIQUE`, `CHECK`, foreign keys (previous topic).

## Edge cases & gotchas

### Comma-separated lists in a column

```sql
-- posts_bad.tags: 'java,sql' | 'javascript,css' | 'sql, postgres'
SELECT title FROM posts_bad WHERE tags LIKE '%java%';
```

```output
  title
----------
 Intro
 Frontend
(2 rows)
```

"Frontend" is tagged `javascript`, not `java`, but `LIKE` cannot tell the difference. On top of that, notice the inconsistent `', '` spacing, no foreign key to stop typos such as `postgress`, no index help, and no easy "count posts per tag". The link-table version answers it precisely:

```sql
SELECT p.title FROM posts p
JOIN post_tags pt ON pt.post_id = p.id
JOIN tags t ON t.id = pt.tag_id
WHERE t.name = 'java';
```

```output
 title
-------
 Intro
(1 row)
```

:::warn
A comma-separated list in a column is the most common design mistake. If you ever need to search inside it, join on it or count its parts, it should be a separate table.
:::

### Duplicated facts drift apart

```sql
SELECT DISTINCT customer_name, customer_email FROM orders_flat;
```

```output
 customer_name | customer_email
---------------+----------------
 Ana           | ana@mail.com
 Ana           | ana@old.com
(2 rows)
```

The flat table now says Ana has two emails. No query can tell you which is true. Store the email once in `customers` and the contradiction becomes impossible.

### Historical values must be copied, not linked

Normalization says "store the price once, in `products`". But look what happens to an old order when the price changes:

```sql
UPDATE products SET price = 1500.00 WHERE id = 1;       -- laptop price goes up
SELECT o.id, sum(p.price * oi.quantity) AS total_now
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN products p ON p.id = oi.product_id
WHERE o.id = 1 GROUP BY o.id;
```

```output
 id | total_now
----+-----------
  1 |   1551.00
(1 row)
```

Ana paid 1251.00 in January. Her old invoice now says 1551.00. "The price the customer paid" is a **different fact** from "the current price": it belongs to the order line. Store `unit_price` in `order_items` at the time of purchase. The same goes for shipping addresses, tax rates and exchange rates on invoices.

:::edge
Surprise: perfectly normalized data can rewrite history. A value that must not change once recorded belongs on the record itself.
:::

### Soft delete breaks plain UNIQUE

Many apps "delete" rows by setting `deleted_at` instead of really deleting them. Then a user who deleted their account cannot sign up again with the same email, because the old row still holds it. A **partial unique index** only enforces uniqueness on live rows:

```sql
CREATE UNIQUE INDEX accounts_email_live ON accounts (email) WHERE deleted_at IS NULL;
INSERT INTO accounts VALUES (1, 'a@x.com', now());   -- deleted account
INSERT INTO accounts VALUES (2, 'a@x.com', NULL);    -- new live account: allowed
INSERT INTO accounts VALUES (3, 'a@x.com', NULL);
```

```output
INSERT 0 1

INSERT 0 1

ERROR:  duplicate key value violates unique constraint "accounts_email_live"
DETAIL:  Key (email)=(a@x.com) already exists.
```

### Link tables without a primary key collect duplicates

If `post_tags` has no `PRIMARY KEY (post_id, tag_id)`, the same tag can be attached twice. Every count and join through it is then doubled for that post. Always give link tables a composite primary key (or a unique constraint on the pair).

### A "one-to-one" that turns out to be one-to-many

Teams often model "a user has one address" and later learn that users have a billing address *and* a shipping address. If the foreign key sits on the user (`users.address_id`), changing that means a migration plus code changes. Before you choose one-to-one, ask "could there ever be two?". If the answer is "maybe", model it as one-to-many and add a `type` column.

### Over-normalizing

You can split too far: a `first_names` table, or a separate `cities` table that only holds a name. Each extra table adds a join and makes queries harder to read. Normalize facts that change or are shared (customers, products). Values that are just labels can stay as a `TEXT` column with a `CHECK`, or a small lookup table if you need to rename them in one place.

### Deliberate denormalization

Read-heavy screens (dashboards, search pages) sometimes store a computed or copied value, such as `orders.total` or `posts.comment_count`, to avoid a big join or aggregate on every request. That is fine *if* it is a deliberate choice and you keep it correct (update it in the same transaction, or use a trigger or materialized view). Start normalized; denormalize only when you have measured a real performance need.

### Generic "key-value" tables

A table like `attributes(entity_id, name, value TEXT)` looks flexible: any field, no migrations! But you lose types, constraints and readable queries ("find red products under 50" becomes several self-joins). If you need flexible extra fields, a `JSONB` column ([Handy PostgreSQL Features](#/sql/14-handy-postgres-features)) is usually a better compromise.

## Recap

- Normalization: each fact in one place, linked by keys, so data cannot contradict itself.
- One-to-many: foreign key on the "many" side. Many-to-many: a link table with a composite primary key. One-to-one: a foreign key that is also unique.
- 1NF: one value per cell (no comma lists). 2NF/3NF: every column describes the whole key and nothing else.
- Data on a relationship (quantity, enrolled_at) goes in the link table.
- Copy values that must stay as they were at the time (order unit price, shipping address).
- Partial unique indexes make soft delete and uniqueness work together.
- Denormalize on purpose, with a plan to keep the copy in sync.

## Check yourself

:::qa Where does the foreign key go in a one-to-many relationship between `authors` and `books`?
On the many side: `books.author_id REFERENCES authors(id)`. An author row cannot hold a list of book ids, but each book can hold one author id.
:::

:::qa How do you model students and courses, where a student takes many courses and a course has many students, and you need the enrolment date?
Use a link table `enrolments(student_id, course_id, enrolled_at)` with foreign keys to both tables and `PRIMARY KEY (student_id, course_id)`. The date describes the pair, so it lives in the link table.
:::

:::qa What is wrong with a column `phone_numbers TEXT` containing `'555-1234, 555-9876'`?
It breaks first normal form. You cannot reliably search, validate, index or count individual numbers. Use a `phones(user_id, number)` table.
:::

:::qa Why should `order_items` store `unit_price` even though `products` has a price?
The product price can change later. The price actually paid is a separate historical fact. Without the copy, old orders' totals change when the catalogue price changes.
:::

:::qa How do you enforce "unique email among active users" when deleted users keep their rows?
Use a partial unique index: `CREATE UNIQUE INDEX ON users (email) WHERE deleted_at IS NULL;`
:::
