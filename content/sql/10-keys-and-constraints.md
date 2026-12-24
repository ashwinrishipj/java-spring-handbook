---
title: Keys and Constraints
summary: Make the database refuse bad data with PRIMARY KEY, NOT NULL, UNIQUE, CHECK and FOREIGN KEY, choose ON DELETE behaviour, and learn the NULL and case-sensitivity traps.
level: beginner
---

## Why do we need this?

Every app validates input: "email is required", "age must be positive", "this username is taken". It is tempting to do all of that only in Java:

```java
// ❌ the only line of defence
if (userRepo.existsByEmail(email)) throw new EmailTakenException();
userRepo.save(new User(email));
```

That check has holes:

- Two requests arrive at the same moment. Both check, both see "not taken", both save. Now there are two accounts with one email.
- A batch script, a colleague in psql, or a second microservice writes to the same table and skips your Java checks.
- A bug deletes a customer but leaves their orders behind, pointing at nothing.

**Constraints** are rules stored in the database itself. The database checks them on every insert and update, from every client, even under heavy concurrency. Your Java validation still gives friendly error messages; constraints make sure bad data *cannot* get in, whatever happens.

:::why
Constraints make the database itself enforce your data rules, so the data stays correct no matter which code, script or race condition tries to break it.
:::

## The idea in plain words

Think of constraints as the **rules printed on a form, enforced by a strict clerk** who will not file a form that breaks them:

| Constraint | Rule on the form |
|---|---|
| `NOT NULL` | "This box must be filled in." |
| `UNIQUE` | "No two forms may have the same value here." |
| `PRIMARY KEY` | "Every form has a reference number: required and unique." |
| `CHECK` | "Age must be 13 or more." |
| `FOREIGN KEY` | "The customer number on an order must be a real customer." |

A **key** is a column (or set of columns) that identifies a row. The **primary key** is *the* official id of each row. A **foreign key** is a column in one table that holds another table's primary key, like a reference to a form in a different filing cabinet.

```text
 customers                 orders
 +----+------+             +----+-------------+
 | id | name |             | id | customer_id |---- must exist in customers.id
 +----+------+             +----+-------------+
   ^ primary key              ^ primary key   ^ foreign key
```

## How it works

### Declaring constraints

```sql
CREATE TABLE users (
  id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email    TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  age      INT CHECK (age >= 13),
  status   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'banned')),
  CONSTRAINT username_length CHECK (length(username) BETWEEN 3 AND 20)
);
```

Constraints can be written next to a column, or as a separate line with `CONSTRAINT name ...`. Naming them gives clearer error messages. Unnamed ones get generated names such as `users_email_key`.

### Watching them work

```sql
INSERT INTO users (email, username, age) VALUES ('ana@mail.com', 'ana', 30);   -- ok
INSERT INTO users (email, username, age) VALUES ('ana@mail.com', 'ana2', 25);
INSERT INTO users (email, username, age) VALUES ('kid@mail.com', 'kiddo', 9);
INSERT INTO users (email, username, status) VALUES ('x@mail.com', 'xavier', 'deleted');
INSERT INTO users (email, username) VALUES ('y@mail.com', 'yo');
```

```output
INSERT 0 1

ERROR:  duplicate key value violates unique constraint "users_email_key"
DETAIL:  Key (email)=(ana@mail.com) already exists.

ERROR:  new row for relation "users" violates check constraint "users_age_check"
DETAIL:  Failing row contains (3, kid@mail.com, kiddo, 9, active).

ERROR:  new row for relation "users" violates check constraint "users_status_check"
DETAIL:  Failing row contains (4, x@mail.com, xavier, null, deleted).

ERROR:  new row for relation "users" violates check constraint "username_length"
DETAIL:  Failing row contains (5, y@mail.com, yo, null, active).
```

Every message names the constraint, which is how your app can turn it into a friendly reply (for example "that email is already registered"). In Spring these arrive as a `DataIntegrityViolationException`.

### PRIMARY KEY

- Exactly one per table. It means `NOT NULL` + `UNIQUE`, and Postgres automatically builds an index for it.
- Usually a single generated column: `BIGINT GENERATED ALWAYS AS IDENTITY` or a `UUID`. This is called a **surrogate key**: it has no meaning outside the database.
- It can span several columns (a **composite key**), common in link tables:

```sql
CREATE TABLE enrol (
  student_id INT,
  course_id  INT,
  PRIMARY KEY (student_id, course_id)
);
INSERT INTO enrol VALUES (1, 1), (1, 2), (2, 1);
INSERT INTO enrol VALUES (1, 2);
```

```output
INSERT 0 3

ERROR:  duplicate key value violates unique constraint "enrol_pkey"
DETAIL:  Key (student_id, course_id)=(1, 2) already exists.
```

Student 1 may take many courses, and course 2 may have many students, but the same *pair* cannot appear twice.

:::tip
Prefer a surrogate primary key (generated id) over a "natural" one such as email or national ID number. Natural values change (people change emails), and changing a primary key means changing every foreign key that points at it.
:::

### FOREIGN KEY and ON DELETE

A foreign key says "this value must exist in that other table's key":

```sql
CREATE TABLE authors  (id INT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE posts    (id INT PRIMARY KEY,
                       author_id INT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
                       title TEXT);
CREATE TABLE comments (id INT PRIMARY KEY,
                       post_id INT REFERENCES posts(id) ON DELETE SET NULL,
                       body TEXT);
```

The `ON DELETE` rule says what happens to the children when a parent row is deleted:

| Rule | When the parent is deleted |
|---|---|
| `NO ACTION` / `RESTRICT` (default) | Error if any child still points at it |
| `CASCADE` | Delete the children too |
| `SET NULL` | Set the child's foreign key to NULL |
| `SET DEFAULT` | Set it to the column's default |

```sql
-- authors: 1 Ana, 2 Ben   posts: 10 & 11 by Ana, 12 by Ben
-- comments: 100 on post 10, 101 on post 12
DELETE FROM authors WHERE id = 1;
SELECT * FROM posts;
SELECT * FROM comments ORDER BY id;
```

```output
DELETE 1

 id | author_id | title
----+-----------+-------
 12 |         2 | Hi
(1 row)

 id  | post_id | body
-----+---------+------
 100 |         | nice
 101 |      12 | cool
(2 rows)
```

Deleting Ana **cascaded** to her posts 10 and 11, and deleting post 10 in turn **set** comment 100's `post_id` to NULL. One delete can ripple through many tables.

:::warn
`ON DELETE CASCADE` is powerful and dangerous: one careless `DELETE` on a parent can remove thousands of child rows without any warning. Use it only for true "part of" relationships (an order's line items), not for independent things (a customer's orders, which you probably must keep for accounting).
:::

### Adding and removing constraints later

```sql
ALTER TABLE prices ADD CONSTRAINT amount_max CHECK (amount < 1000);
ALTER TABLE prices DROP CONSTRAINT amount_max;
ALTER TABLE users ALTER COLUMN username SET NOT NULL;
ALTER TABLE orders ADD FOREIGN KEY (customer_id) REFERENCES customers(id);
```

In psql, `\d users` lists a table's constraints. They are also in the `pg_constraint` catalog.

## Edge cases & gotchas

### UNIQUE allows many NULLs

```sql
CREATE TABLE phones (number TEXT UNIQUE);
INSERT INTO phones VALUES (NULL), (NULL);
SELECT count(*) FROM phones;
```

```output
INSERT 0 2

 count
-------
     2
(1 row)
```

Two NULLs are not "equal" (NULL means unknown), so they do not break uniqueness. This is usually what you want for optional fields. If you need at most one NULL, Postgres 15+ supports `UNIQUE NULLS NOT DISTINCT`:

```sql
CREATE TABLE phones2 (number TEXT UNIQUE NULLS NOT DISTINCT);
INSERT INTO phones2 VALUES (NULL), (NULL);
```

```output
ERROR:  duplicate key value violates unique constraint "phones2_number_key"
DETAIL:  Key (number)=(null) already exists.
```

### UNIQUE is case-sensitive

```sql
INSERT INTO users (email, username) VALUES ('ANA@mail.com', 'ana3');
```

```output
INSERT 0 1
```

`ANA@mail.com` and `ana@mail.com` are different strings, so this slipped past the unique constraint: one person, two accounts. Enforce uniqueness on the lower-cased value with a **unique index on an expression**:

```sql
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));
```

```output
ERROR:  could not create unique index "users_email_lower"
DETAIL:  Key (lower(email))=(ana@mail.com) is duplicated.
```

It fails because the duplicate is already in the table. Clean it up first (`DELETE FROM users WHERE email = 'ANA@mail.com';`), create the index, and the next attempt is refused:

```output
ERROR:  duplicate key value violates unique constraint "users_email_lower"
DETAIL:  Key (lower(email))=(ana@mail.com) already exists.
```

Lower-casing emails in Java before saving helps too, but only the index guarantees it.

### CHECK passes when the value is NULL

```sql
INSERT INTO users (email, username, age) VALUES ('z@mail.com', 'zed', NULL);
```

```output
INSERT 0 1
```

`CHECK (age >= 13)` with a NULL age is "unknown", and a CHECK only rejects rows where the condition is definitely **false**. (That is the opposite of `WHERE`, which only keeps definitely true rows.) If the value is required, add `NOT NULL` as well.

:::edge
Surprise: CHECK constraints let NULL through. "Must be at least 13" does not mean "must be present".
:::

### Adding a constraint to a table that already breaks it

```sql
INSERT INTO prices VALUES (2000);                                   -- allowed for now
ALTER TABLE prices ADD CONSTRAINT amount_max CHECK (amount < 1000);
```

```output
ERROR:  check constraint "amount_max" of relation "prices" is violated by some row
```

Postgres checks all existing rows first. Fix the data, or add the constraint `NOT VALID`: new and updated rows are checked straight away, old rows are left alone until you clean them up and run `ALTER TABLE prices VALIDATE CONSTRAINT amount_max;`. On huge tables, `NOT VALID` followed by `VALIDATE` also avoids a long lock.

### A table without a primary key accepts exact duplicates

```sql
CREATE TABLE no_pk (name TEXT);
INSERT INTO no_pk VALUES ('a'), ('a');
SELECT * FROM no_pk;
```

```output
 name
------
 a
 a
(2 rows)
```

Two identical rows, and no clean way to update or delete just one of them. JPA/Hibernate cannot map such a table as a normal entity either. Every table should have a primary key.

### Foreign keys are not indexed automatically

Postgres creates an index for every `PRIMARY KEY` and `UNIQUE` constraint, but **not** for the referencing column of a foreign key. Without one, deleting a parent row means a full scan of the child table to check for children, and joins on that column are slow. Add it yourself:

```sql
CREATE INDEX ON orders (customer_id);
```

### A nullable foreign key is allowed to be empty

```sql
CREATE TABLE t_fk (id INT PRIMARY KEY, parent_id INT REFERENCES t_fk(id));
INSERT INTO t_fk VALUES (1, NULL), (2, 1);   -- ok: NULL means "no parent"
INSERT INTO t_fk VALUES (3, 99);
```

```output
INSERT 0 2

ERROR:  insert or update on table "t_fk" violates foreign key constraint "t_fk_parent_id_fkey"
DETAIL:  Key (parent_id)=(99) is not present in table "t_fk".
```

A NULL foreign key is not checked at all, which is how "optional relationship" works. If every child must have a parent, add `NOT NULL`. (This example also shows a table referencing itself, which is how trees are stored.)

### Error checks happen row by row, in the database

Constraint errors abort the whole statement. If one row out of 1,000 in a multi-row `INSERT` breaks a rule, **none** of the 1,000 are inserted. Inside a transaction, the error also aborts the whole transaction (see [Transactions](#/sql/13-transactions-and-isolation)). To skip duplicates instead of failing, Postgres offers `INSERT ... ON CONFLICT DO NOTHING` (see [Handy PostgreSQL Features](#/sql/14-handy-postgres-features)).

### Generated constraint names leak into your code

Your exception handler might check for `"users_email_key"` to show "email taken". If someone recreates the constraint under a different name, that check silently stops working. Give important constraints explicit names (`CONSTRAINT users_email_unique UNIQUE (email)`) and treat them as part of your schema's contract.

## Recap

- Constraints are rules the database enforces for every client, even under concurrency; app validation is for friendly messages.
- `PRIMARY KEY` = unique + not null + automatic index; prefer generated surrogate ids.
- `FOREIGN KEY ... REFERENCES` keeps links valid; choose `ON DELETE` deliberately, and be careful with `CASCADE`.
- `UNIQUE` allows multiple NULLs and is case-sensitive; use `UNIQUE (lower(email))` as an index for emails.
- `CHECK` rejects only definitely-false rows; NULL passes, so pair it with `NOT NULL`.
- Index foreign key columns yourself.
- Name important constraints; use `NOT VALID` + `VALIDATE` to add them to big, messy tables.

## Check yourself

:::qa Why is a unique check in Java (`existsByEmail` then `save`) not enough?
Two concurrent requests can both pass the check before either saves, creating duplicates. Other clients and scripts can also bypass the Java code. A UNIQUE constraint in the database cannot be bypassed or raced.
:::

:::qa A column is `UNIQUE`. Can you insert two rows with NULL in it?
Yes, by default. NULLs are not considered equal to each other. Use `UNIQUE NULLS NOT DISTINCT` (Postgres 15+) or `NOT NULL` if that should be blocked.
:::

:::qa A `CHECK (price > 0)` constraint exists. Does `INSERT ... VALUES (NULL)` into `price` succeed?
Yes. A NULL makes the check unknown, and CHECK only rejects definitely false. Add `NOT NULL` too.
:::

:::qa What does `ON DELETE CASCADE` on `orders.customer_id` do when you delete a customer?
It deletes all of that customer's orders as well (and anything cascading from them). Without it (the default), the delete fails while orders still reference the customer.
:::

:::qa How do you stop `Ana@Mail.com` and `ana@mail.com` from both being registered?
Create a unique index on the lower-cased value: `CREATE UNIQUE INDEX ON users (lower(email));`. Ideally also normalise emails to lower case before saving.
:::
