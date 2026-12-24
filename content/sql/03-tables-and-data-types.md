---
title: Tables and Data Types
summary: CREATE TABLE, choosing column types (numbers, text, dates, booleans, UUIDs), defaults, identity ids, ALTER and DROP, and the type traps that bite.
level: beginner
---

## Why do we need this?

In a spreadsheet you can type anything into any cell: a price of `"cheap"`, a date of `"next Tuesday"`, a phone number in the age column. It feels flexible until you try to *add up* the prices or *sort* by date and the sheet falls over.

```text
 price
 -------
 19.99
 cheap        <- how do you sum this?
 20,5         <- comma or dot?
```

A database table is strict on purpose. When you create a table, you decide up front what each column holds: whole numbers, money, text, dates, true/false. The database then **refuses** anything that does not fit. Bad data gets stopped at the door instead of quietly breaking a report six months later. And because it knows the types, it can store values compactly, compare them correctly (`'10' < '9'` as text, but `10 > 9` as numbers) and do date and money maths for you.

:::why
Column types turn a table into a contract: the database checks every value on the way in, so the data you read later is always clean and usable.
:::

## The idea in plain words

Creating a table is like **designing a paper form** before anyone fills it in.

- Each box on the form is a **column** with a label (`title`) and a rule for what can go in it (only digits, only a date, max 5 letters).
- Some boxes are **required** (`NOT NULL`), some have a **pre-printed default** (`DEFAULT true`).
- Each filled-in form is a **row**.
- One box is the form's **reference number** (the *primary key*). The office stamps it automatically, so no two forms share a number.

Choosing types is mostly common sense: whole numbers for counts, exact decimals for money, text for names, proper date types for dates. The gotchas come from a few types that behave in surprising ways.

## How it works

### Creating a table

```sql
CREATE TABLE books (
  id        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title     TEXT NOT NULL,
  pages     INT,
  price     NUMERIC(6,2),
  in_stock  BOOLEAN DEFAULT true,
  published DATE,
  added_at  TIMESTAMPTZ DEFAULT now()
);

INSERT INTO books (title, pages, price, published)
VALUES ('SQL Basics', 220, 19.99, '2024-05-01');

SELECT id, title, pages, price, in_stock, published FROM books;
```

```output
 id |   title    | pages | price | in_stock | published
----+------------+-------+-------+----------+------------
  1 | SQL Basics |   220 | 19.99 | t        | 2024-05-01
(1 row)
```

Line by line:

- `id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`: Postgres hands out 1, 2, 3... automatically, and the primary key guarantees each id is unique and not null.
- `title TEXT NOT NULL`: text is required.
- `pages INT`: optional whole number (missing means `NULL`).
- `price NUMERIC(6,2)`: exact decimal with up to 6 digits, 2 after the point (max `9999.99`).
- `in_stock BOOLEAN DEFAULT true`: if you do not give a value, it is `true`. psql shows booleans as `t` / `f`.
- `added_at TIMESTAMPTZ DEFAULT now()`: filled with the current time automatically.

### The types you will actually use

| Kind | Type | Use for | Java type |
|---|---|---|---|
| Whole number | `INT` (4 bytes, about ±2.1 billion) | counts, quantities | `int` / `Integer` |
| Big whole number | `BIGINT` (8 bytes) | ids in big tables | `long` / `Long` |
| Exact decimal | `NUMERIC(p,s)` | **money**, anything that must add up exactly | `BigDecimal` |
| Approximate decimal | `DOUBLE PRECISION`, `REAL` | measurements, science | `double`, `float` |
| Text | `TEXT` or `VARCHAR(n)` | names, emails, descriptions | `String` |
| True/false | `BOOLEAN` | flags | `boolean` |
| Date | `DATE` | birthdays, due dates | `LocalDate` |
| Date + time | `TIMESTAMPTZ` | when something happened | `Instant` / `OffsetDateTime` |
| Unique id | `UUID` | ids generated outside the db | `UUID` |
| JSON | `JSONB` | flexible extra data | `String` / mapped object |

In Postgres, `TEXT` and `VARCHAR` perform the same. Use `VARCHAR(n)` only when the limit is a real business rule (for example a 2-letter country code), otherwise `TEXT`.

### Auto-generated ids

Two styles you will see:

```sql
id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY   -- modern, SQL standard
id SERIAL PRIMARY KEY                             -- older Postgres shortcut
```

Both create a counter (a *sequence*) behind the scenes. Prefer `IDENTITY` in new tables. For UUIDs, Postgres 13+ has `gen_random_uuid()`: `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`.

### Converting types (casting)

Postgres has two ways to say "treat this as type X":

```sql
SELECT '42'::int + 1 AS casted, CAST('3.5' AS numeric) * 2 AS cast2;
```

```output
 casted | cast2
--------+-------
     43 |   7.0
(1 row)
```

`::type` is Postgres shorthand; `CAST(x AS type)` is standard SQL. `pg_typeof` tells you what type something has:

```sql
SELECT pg_typeof(1) AS a, pg_typeof(1.5) AS b, pg_typeof('x'::text) AS c,
       pg_typeof(now()) AS d;
```

```output
    a    |    b    |  c   |            d
---------+---------+------+--------------------------
 integer | numeric | text | timestamp with time zone
(1 row)
```

### Changing and removing tables

```sql
ALTER TABLE books ADD COLUMN isbn TEXT;                         -- new optional column
ALTER TABLE books ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE books RENAME COLUMN pages TO page_count;
ALTER TABLE books ALTER COLUMN price TYPE NUMERIC(8,2);
ALTER TABLE books DROP COLUMN isbn;
DROP TABLE books;                                               -- table and data, gone
DROP TABLE IF EXISTS books;                                     -- no error if missing
```

In real projects you do not type these by hand on production. You put them in versioned migration files (see the Spring topic on [Flyway and Liquibase](#/spring/32-database-migrations-flyway-liquibase)).

## Edge cases & gotchas

### Floating point cannot store 0.1 exactly

```sql
SELECT 0.1::float8 + 0.2::float8 AS with_double,
       0.1::numeric + 0.2::numeric AS with_numeric;
```

```output
     with_double     | with_numeric
---------------------+--------------
 0.30000000000000004 |          0.3
(1 row)
```

`DOUBLE PRECISION` and `REAL` are binary floating point, just like Java's `double`. They cannot represent 0.1 exactly. `NUMERIC` stores exact decimal digits.

:::warn
Never store money in `REAL`, `DOUBLE PRECISION` or the `MONEY` type. Use `NUMERIC(12,2)` (or store whole cents in a `BIGINT`), and map it to `BigDecimal` in Java.
:::

### Integer division throws away the remainder

```sql
SELECT 7 / 2 AS int_div, 7 / 2.0 AS dec_div, 7 % 2 AS remainder;
```

```output
 int_div |      dec_div       | remainder
---------+--------------------+-----------
       3 | 3.5000000000000000 |         1
(1 row)
```

Two integers give an integer, exactly like Java. This often hides in averages and percentages: `count_done / count_total` is `0` for anything under 100%. Make one side a decimal (`count_done::numeric / count_total`) or multiply by `100.0` first.

### Integers overflow with an error, not wrap-around

```sql
SELECT 2147483647::int + 1;
SELECT 2147483647::bigint + 1 AS fine;
```

```output
ERROR:  integer out of range

    fine
------------
 2147483648
(1 row)
```

Unlike Java, which silently wraps to a negative number, Postgres refuses. Good for correctness, but an `INT` id column *will* hit 2.1 billion one day on a busy table. Use `BIGINT` for ids in tables that can grow large.

### Too-long text and too-big numbers are rejected

```sql
CREATE TABLE codes (code VARCHAR(5));
INSERT INTO codes VALUES ('ABCDEFG');
SELECT 123.456::numeric(5,2) AS rounded;
SELECT 1234.5::numeric(5,2);
```

```output
ERROR:  value too long for type character varying(5)

 rounded
---------
  123.46
(1 row)

ERROR:  numeric field overflow
DETAIL:  A field with precision 5, scale 2 must round to an absolute value less than 10^3.
```

Note the asymmetry: extra *decimal* digits are silently **rounded**, but too many digits *before* the point is an **error**. `NUMERIC(5,2)` means 5 digits in total, so at most 3 before the point.

### `CHAR(n)` pads with spaces and hides them

```sql
SELECT 'ab'::char(5) = 'ab   '::char(5) AS same,
       length('ab'::char(5)) AS len,
       '[' || 'ab'::char(5) || ']' AS concat;
```

```output
 same | len | concat
------+-----+--------
 t    |   2 | [ab]
(1 row)
```

`CHAR(5)` stores `'ab   '`, but trailing spaces are ignored in comparisons and removed when you convert it to text. This confuses everyone. Just use `TEXT` or `VARCHAR`.

### Adding a `NOT NULL` column to a table that has rows

```sql
ALTER TABLE books ADD COLUMN author TEXT NOT NULL;
```

```output
ERROR:  column "author" of relation "books" contains null values
```

Existing rows would get `NULL` in the new column, which breaks the rule. Give a default (`ADD COLUMN language TEXT NOT NULL DEFAULT 'en'`), or add the column as nullable, fill it with an `UPDATE`, then `ALTER COLUMN author SET NOT NULL`.

### `GENERATED ALWAYS` refuses your own id

```sql
INSERT INTO books (id, title) VALUES (99, 'Forced id');
```

```output
ERROR:  cannot insert a non-DEFAULT value into column "id"
DETAIL:  Column "id" is an identity column defined as GENERATED ALWAYS.
```

That is the point: the database owns the ids. If you sometimes need to supply ids (imports, tests), use `GENERATED BY DEFAULT AS IDENTITY`. But then the counter does not know about your manual ids, and the next generated id can collide with one you inserted.

### Invalid dates and booleans are caught

```sql
SELECT '2026-02-30'::date;
SELECT 'yes'::boolean AS a, 'off'::boolean AS b, 't'::boolean AS c;
SELECT 'maybe'::boolean;
```

```output
ERROR:  date/time field value out of range: "2026-02-30"

 a | b | c
---+---+---
 t | f | t
(1 row)

ERROR:  invalid input syntax for type boolean: "maybe"
```

Postgres accepts several spellings for booleans (`true/false`, `yes/no`, `on/off`, `t/f`, `1/0`) but rejects anything else. Always write dates as `'YYYY-MM-DD'` (ISO format) so there is no month/day confusion.

### `TIMESTAMP` vs `TIMESTAMPTZ`

`TIMESTAMP` (without time zone) is a wall-clock reading with no zone attached. `TIMESTAMPTZ` is a real instant; Postgres stores it in UTC and shows it in your session's time zone.

```sql
SET TIME ZONE 'Asia/Kolkata';
SELECT '2026-12-24 10:00+00'::timestamptz AS tstz_in_india,
       '2026-12-24 10:00'::timestamp AS ts_unchanged;
```

```output
       tstz_in_india       |    ts_unchanged
---------------------------+---------------------
 2026-12-24 15:30:00+05:30 | 2026-12-24 10:00:00
(1 row)
```

Same instant, shown in Indian time. The plain `TIMESTAMP` cannot be converted, because it never knew which zone it was in. Use `TIMESTAMPTZ` for "when did this happen" columns.

### Month arithmetic clamps to the last day

```sql
SELECT '2026-03-01'::date - '2026-02-01'::date AS days,
       '2026-01-31'::date + INTERVAL '1 month' AS plus_month;
```

```output
 days |     plus_month
------+---------------------
   28 | 2026-02-28 00:00:00
(1 row)
```

Date minus date gives a number of days. Adding a month to 31 January lands on 28 February, because there is no 31 February. Note that adding an `INTERVAL` to a `DATE` returns a timestamp.

### Empty string is not NULL

```sql
SELECT ''::text IS NULL AS empty_is_null;
```

```output
 empty_is_null
---------------
 f
(1 row)
```

In Postgres (and the SQL standard), `''` is a real, empty value and `NULL` means "unknown / missing". Oracle treats them as the same, which surprises people who move between databases.

## Recap

- `CREATE TABLE` defines columns with names, types and rules (`NOT NULL`, `DEFAULT`, `PRIMARY KEY`).
- Money goes in `NUMERIC`, never floating point. Big tables get `BIGINT` ids.
- `TEXT` is the default for strings; avoid `CHAR(n)`.
- Use `TIMESTAMPTZ` for moments in time and ISO `'YYYY-MM-DD'` literals for dates.
- `GENERATED ALWAYS AS IDENTITY` is the modern auto-increment; `gen_random_uuid()` makes UUIDs.
- `::type` and `CAST` convert values; `pg_typeof` shows a value's type.
- Integer division truncates; overflow is an error; too many decimals round, too many digits fail.

## Check yourself

:::qa What does `SELECT 5 / 2;` return in Postgres, and how do you get 2.5?
`2`, because both sides are integers. Use `5 / 2.0`, `5::numeric / 2`, or `CAST(5 AS numeric) / 2`.
:::

:::qa Which type should a `price` column use, and why not `DOUBLE PRECISION`?
`NUMERIC(p,s)`, for example `NUMERIC(10,2)`. Floating point is binary and cannot store most decimals exactly, so `0.1 + 0.2` becomes `0.30000000000000004` and totals drift.
:::

:::qa `ALTER TABLE users ADD COLUMN country TEXT NOT NULL;` fails on a table with data. Give two fixes.
Add it with a default (`... NOT NULL DEFAULT 'IN'`), or add it as nullable, fill existing rows with `UPDATE`, then run `ALTER COLUMN country SET NOT NULL`.
:::

:::qa What happens when you insert `12.345` into a `NUMERIC(4,2)` column? What about `123.4`?
`12.345` is rounded to `12.35`. `123.4` fails with "numeric field overflow", because `NUMERIC(4,2)` allows only 2 digits before the decimal point.
:::

:::qa When would you choose `TIMESTAMPTZ` over `TIMESTAMP`?
Whenever the value is a real moment in time (created_at, paid_at). `TIMESTAMPTZ` is stored as UTC and shown correctly in any time zone. Plain `TIMESTAMP` has no zone and is ambiguous when users or servers are in different zones.
:::
