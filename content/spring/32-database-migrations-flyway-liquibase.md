---
title: Database Migrations: Flyway & Liquibase
summary: Version your database schema like code, so every environment gets the same changes, in the same order, exactly once.
level: intermediate
---

## Why do we need this?

Your Java code lives in Git. Everyone gets the same version, and you can see who changed what. Your database schema often gets none of that. It goes like this:

```text
Monday:    Ann adds a column on her laptop by typing ALTER TABLE by hand.
Tuesday:   Bob pulls Ann's code. His app crashes: column "full_name" does not exist.
Friday:    Release day. Somebody has to remember which SQL to run on production.
Saturday:  It turns out staging and production have not matched for months.
```

You might think Hibernate already solves this with `spring.jpa.hibernate.ddl-auto=update`. It does not. It can add tables and columns, but it never drops or renames anything, never moves data, and you cannot review what it is about to do. Rename a field and you get a new empty column while your data sits in the old one.

A **migration tool** fixes this. You write each schema change as a small file, commit it with the code that needs it, and the tool applies the missing ones when the app starts. It keeps a table in the database that records what has already run. **Flyway** and **Liquibase** are the two popular choices, and Spring Boot supports both out of the box.

:::why
A migration tool makes the database schema versioned, reviewable and repeatable, so every environment reaches the same shape by running the same steps in the same order.
:::

## The idea in plain words

Think of a ship's logbook. Every change to the ship is written down as a numbered entry: "1. fitted the mast", "2. added a lifeboat". To build an identical ship, you carry out the entries in order. To update an older ship, you read its logbook, find the last entry, and carry out only the newer ones.

One rule makes it work: **you never rub out an old entry**. If the lifeboat was a mistake, you write entry 3, "remove the lifeboat".

```text
 Files in your project            History table in the database
 -------------------------        ------------------------------
 V1__create_users.sql       --->  1  done
 V2__add_full_name.sql      --->  2  done
 V3__create_orders.sql      --->  (missing, so run it now)
```

## How it works

### Setting up Flyway

```xml title="pom.xml"
<dependency>
  <groupId>org.flywaydb</groupId>
  <artifactId>flyway-core</artifactId>
</dependency>
<dependency>
  <!-- needed for PostgreSQL since Flyway 10; MySQL needs flyway-mysql -->
  <groupId>org.flywaydb</groupId>
  <artifactId>flyway-database-postgresql</artifactId>
</dependency>
```

There are no versions here because Spring Boot manages them. Boot sees Flyway on the classpath, and at startup runs the migrations using your normal `DataSource`. This happens **before** JPA/Hibernate starts, so your entities find the tables they expect.

### File names are the API

Put SQL files in `src/main/resources/db/migration`. The name tells Flyway everything:

```text
V2__add_full_name.sql
│ │ │
│ │ └─ description (underscores become spaces)
│ └─── TWO underscores
└───── V = versioned, followed by the version number
```

| Prefix | Type | When it runs |
|---|---|---|
| `V1__`, `V2__` | Versioned | Once, in version order |
| `R__` | Repeatable | After versioned ones, again whenever the file changes |
| `U1__` | Undo | Only with the paid editions |

Versions are compared as numbers, not text: `2` comes before `10`, and `1.9` before `1.10`. `V1_1` and `V1.1` mean the same version.

```sql title="V1__create_users.sql"
create table users (
    id    bigint generated always as identity primary key,
    email varchar(255) not null unique
);
```

```sql title="V2__add_full_name.sql"
alter table users add column full_name varchar(200);
```

```sql title="R__user_emails_view.sql"
create or replace view user_emails as select email from users;
```

Repeatable migrations suit things you redefine as a whole, such as views, functions and stored procedures. They must be safe to run again, which is why this one says `create or replace`.

### What happens on startup

Here is the real log from running those three files against an empty H2 file database (timestamps and thread names trimmed):

```output
Schema history table "PUBLIC"."flyway_schema_history" does not exist yet
Successfully validated 3 migrations (execution time 00:00.007s)
Creating Schema History table "PUBLIC"."flyway_schema_history" ...
Current version of schema "PUBLIC": << Empty Schema >>
Migrating schema "PUBLIC" to version "1 - create users"
Migrating schema "PUBLIC" to version "2 - add full name"
Migrating schema "PUBLIC" with repeatable migration "user emails view"
Successfully applied 3 migrations to schema "PUBLIC", now at version v2 (execution time 00:00.009s)
```

Start the app again and you only see:

```output
Successfully validated 3 migrations (execution time 00:00.009s)
Current version of schema "PUBLIC": 2
Schema "PUBLIC" is up to date. No migration necessary.
```

The memory behind this is the `flyway_schema_history` table. Its main columns after the first run:

| installed_rank | version | description | checksum | success |
|---|---|---|---|---|
| 1 | 1 | create users | 1999194790 | true |
| 2 | 2 | add full name | -1552040704 | true |
| 3 | null | user emails view | 724076247 | true |

The **checksum** is a fingerprint of the file's content. On every start Flyway **validates**: do the files still match what was applied? That is how it catches someone editing history.

Flyway also takes a lock in the database while migrating. If three instances of your app start together, one migrates and the others wait.

### Settings you will actually use

```yaml title="application.yml"
spring:
  flyway:
    enabled: true                        # default
    locations: classpath:db/migration    # default
    validate-on-migrate: true            # default
    out-of-order: false                  # default
    baseline-on-migrate: false           # default
    clean-disabled: true                 # default, keep it that way
  jpa:
    hibernate:
      ddl-auto: validate                 # check entities against the schema
```

`ddl-auto: validate` is a great partner. Flyway changes the schema and Hibernate only checks it. If an entity has a field with no matching column, startup fails:

```output
Schema-validation: missing column [nickname] in table [users]
```

Without that setting you would find out later, when the first query hits the missing column.

You can also use different locations per environment, for example to load demo data only in development:

```yaml title="application-dev.yml"
spring:
  flyway:
    locations: classpath:db/migration,classpath:db/devdata
```

### Liquibase: the same idea, different style

Flyway is "numbered SQL files". Liquibase is "a changelog made of **changesets**", which can be written in YAML, XML, JSON or SQL.

```xml title="pom.xml"
<dependency>
  <groupId>org.liquibase</groupId>
  <artifactId>liquibase-core</artifactId>
</dependency>
```

The default master file is `db/changelog/db.changelog-master.yaml`. It usually just includes other files, in order:

```yaml title="db/changelog/db.changelog-master.yaml"
databaseChangeLog:
  - include:
      file: db/changelog/001-create-users.yaml
  - include:
      file: db/changelog/002-add-full-name.sql
```

```yaml title="db/changelog/001-create-users.yaml"
databaseChangeLog:
  - changeSet:
      id: 001-create-users
      author: ann
      changes:
        - createTable:
            tableName: users
            columns:
              - column:
                  name: id
                  type: bigint
                  autoIncrement: true
                  constraints:
                    primaryKey: true
              - column:
                  name: email
                  type: varchar(255)
                  constraints:
                    nullable: false
                    unique: true
```

The YAML form is database-neutral: Liquibase generates the right SQL for PostgreSQL, MySQL, Oracle and so on. If you prefer SQL, add special comments:

```sql title="db/changelog/002-add-full-name.sql"
--liquibase formatted sql

--changeset bob:002-add-full-name
alter table users add column full_name varchar(200);
--rollback alter table users drop column full_name;
```

Liquibase identifies a changeset by **id + author + file path**. It records them in `DATABASECHANGELOG` and uses `DATABASECHANGELOGLOCK` so only one instance migrates at a time. From a real run:

```output
Running Changeset: db/changelog/001-create-users.yaml::001-create-users::ann
Table users created
Running Changeset: db/changelog/002-add-full-name.sql::002-add-full-name::bob
Run:                          2
Previously run:               0
Total change sets:            2
```

Two Liquibase extras worth knowing:

```yaml
databaseChangeLog:
  - changeSet:
      id: 003-demo-users
      author: ann
      context: dev                  # only when the "dev" context is active
      preConditions:
        - onFail: MARK_RAN          # record as done instead of failing
        - tableExists:
            tableName: users
      changes:
        - insert:
            tableName: users
            columns:
              - column: { name: email, value: demo@example.com }
```

```yaml title="application-dev.yml"
spring:
  liquibase:
    contexts: dev
```

### Which one should you pick?

| Question | Flyway | Liquibase |
|---|---|---|
| Format | Plain SQL (or Java) | YAML, XML, JSON, SQL |
| Learning curve | Very small | Bigger |
| Several database vendors | You write SQL per vendor | Neutral change types |
| Rollback scripts | Paid feature | Built in (you run it) |
| Conditions and contexts | Limited | Rich |

If you have one database and your team likes SQL, choose Flyway. If you ship a product to many database vendors, or need conditional changes, choose Liquibase. Do not use both for the same schema.

### Changes without downtime: expand and contract

During a rolling deployment, **old and new versions of your app run at the same time**. A migration that renames `name` to `full_name` instantly breaks the old instances. Split the change across releases:

1. **Expand**: add `full_name` (nullable). The new code writes both columns.
2. **Backfill**: copy old values into `full_name`, in batches for big tables.
3. **Switch**: the new code reads only `full_name`.
4. **Contract**: a later release drops `name`, once no running code uses it.

The rule of thumb: every migration must work with both the previous and the new version of the code. That also gives you a safe way to roll the **application** back without touching the database.

## Edge cases & gotchas

### Editing a migration that already ran

You spot a typo in `V1` and fix it. Or you only add a comment. The next startup fails:

```output
Validate failed: Migrations have failed validation
Migration checksum mismatch for migration version 1
-> Applied to database : 1999194790
-> Resolved locally    : 1539271758
```

The mismatch above came from adding **one comment line**. Flyway cannot know your edit is harmless, and databases that already ran the old file would never get your change anyway.

**Fix:** undo the edit and write a new `V3__...` migration. On your own laptop you may simply recreate the database. `flyway repair` rewrites the stored checksums, but only use it when you are sure the database really matches the new file.

:::edge
Surprise: a comment counts as a change. Treat an applied migration as frozen.
:::

### Two developers, out-of-order versions

Ann merges `V5`, deploys it, and then Bob merges `V4`. (Here: a `V1_5` file added after version 2 had run.)

```output
Detected resolved migration not applied to database: 1.5.
To ignore this migration, set -ignoreMigrationPatterns='*:ignored'.
To allow executing this migration, set -outOfOrder=true.
```

With `spring.flyway.out-of-order=true` it runs, and Flyway warns that the schema may not be reproducible: a fresh database applies 1.5 *before* 2, while this one applied it *after*.

**Fix:** renumber the late file before merging. Many teams use timestamps as versions (`V20261223_1430__add_orders.sql`) to avoid number clashes, and combine them with a CI check or `out-of-order`. Two files with the **same** version always fail with `Found more than one migration with version 2`.

### A wrong file name is silently skipped

`V3_add_a.sql` (one underscore) or `v3__add_a.sql` (lowercase `v`) does **not** fail. The app starts, and the only hint is this line at INFO level:

```output
1 SQL migrations were detected but not run because they did not follow the filename convention.
```

Then you wonder why the table is missing. **Fix:**

```properties
spring.flyway.validate-migration-naming=true
```

Now a badly named file stops the startup.

### Adding Flyway to an existing database

Your production database already has tables, but no history table:

```output
Found non-empty schema(s) "PUBLIC" but no schema history table.
Use baseline() or set baselineOnMigrate to true to initialize the schema history table.
```

**Baseline** means "pretend everything up to version N already ran". With `spring.flyway.baseline-on-migrate=true` and the default `baseline-version=1`, **V1 is skipped**. In my test the existing schema did not actually contain `users`, so V1 was skipped and V2 blew up:

```output
Successfully baselined schema with version: 1
Migrating schema "PUBLIC" to version "2 - add full name"
Migration of schema "PUBLIC" to version "2 - add full name" failed!
Message    : Table "USERS" not found
```

**Fix:** make `V1` a faithful script of what production already has, so new databases get it and old ones skip it.

:::warn
`baseline-on-migrate=true` left on permanently means pointing at the wrong database quietly "succeeds". Use it once, then remove it.
:::

### A migration fails halfway

```sql title="V3__orders.sql"
create table orders(id int primary key);
insert into orders values (1);
insert into orders values (1);   -- duplicate key
```

What is left behind depends on the database.

- **PostgreSQL** can roll back DDL (table changes) inside a transaction. The table vanishes too, and you just fix the file and restart.
- **MySQL** and **Oracle** commit automatically on each DDL statement. The table stays, and the history gets a row with `success = false`.

H2 behaves like the second group. In my run the `ORDERS` table stayed behind (empty), and the next start refused to continue:

```output
Detected failed migration to version 3 (orders).
Please remove any half-completed changes then run repair to fix the schema history.
```

**Fix:** clean up the leftovers by hand, run `flyway repair` to remove the failed row, correct the script, and migrate again. On MySQL, keep each migration to one DDL change.

### `${...}` inside your SQL

Flyway treats `${name}` as its own **placeholder**. So a seed script containing an email template fails:

```output
No value provided for placeholder: ${name}.  Check your configuration!
```

**Fix:** set `spring.flyway.placeholder-replacement=false`, or change the prefix, or provide the value under `spring.flyway.placeholders.name`.

### Deleted files and older app versions

Delete an **old** migration and validation fails:

```output
Detected applied migration not resolved locally: 1.
```

Delete the **newest** one and it only warns, because it looks exactly like an older app version meeting a newer database (which happens during a rollback):

```output
Schema "PUBLIC" has a version (2) that is newer than the latest available migration (1) !
```

The default `ignore-migration-patterns` is `*:future`, which is why the app still starts. Never delete applied files.

### Liquibase: changed checksum and moved files

Changing `varchar(255)` to `varchar(320)` in an applied changeset gives:

```output
Validation Failed:
     1 changesets check sum
          db/changelog/001-create-users.yaml::001-create-users::ann was: 9:c72b6a829766692496a8763332693fff but is now: 9:289ceb546a799d1bd388347c2dadf2d2
```

Fix it with a new changeset. Also remember the **file path is part of the identity**. Move or rename a changelog file and Liquibase thinks these are new changesets, then tries to create tables that already exist. Set `logicalFilePath` if you must reorganise.

One more trap: if you run with **no** contexts configured, changesets that have a `context` run too. So set a context in every environment, including production.

### Liquibase: the stuck lock

If a pod is killed while migrating, the lock row stays locked. The next startup with pending changes just sits there:

```output
liquibase.lockservice : Waiting for changelog lock....
liquibase.lockservice : Waiting for changelog lock....
```

By default it waits 5 minutes and then fails. First make sure nothing is really migrating, then release it:

```sql
update databasechangeloglock set locked = false, lockgranted = null, lockedby = null;
```

### Indexes on big tables lock writes

A plain `create index` on PostgreSQL blocks writes until it finishes. On a large table that is an outage. Use the concurrent form, which cannot run inside a transaction:

```sql title="V7__index_orders_customer.sql"
create index concurrently idx_orders_customer on orders (customer_id);
```

```properties
spring.flyway.postgresql.transactional-lock=false
```

The property stops Flyway's own transaction-level lock from making the concurrent build wait forever. Keep such a statement alone in its file. In Liquibase, set `runInTransaction: false` on the changeset.

### Long migrations and health checks

Migrations run during startup, before the app is ready. A 10-minute backfill can exceed your Kubernetes probe limits, so the pod is killed mid-migration, restarts, and is killed again. **Fix:** use a generous `startupProbe`, or run migrations as a separate step (an init job), or do big data backfills outside the migration tool.

### Never `clean` a real database

`flyway clean` **drops everything** in the schema. It is disabled by default (`spring.flyway.clean-disabled=true`). Do not turn it off outside throwaway environments. The same goes for `spring.liquibase.drop-first=true`.

:::interview
"How do you manage schema changes in production?" A strong answer: versioned migrations in Git, never edit applied ones, `ddl-auto` set to `validate` or `none`, backward-compatible expand/contract steps, and migrations tested against the real database engine.
:::

## Recap

- Schema changes belong in versioned files, committed with the code that needs them.
- Flyway: `V<version>__<description>.sql` in `db/migration`, two underscores. `R__` files re-run when changed.
- Applied migrations are frozen. A new change means a new file.
- Both tools keep a history table and a lock. Spring Boot runs them before JPA starts.
- Use `ddl-auto: validate` and never rely on `update` in production.
- Failed migrations roll back on PostgreSQL but can leave half-done changes on MySQL.
- Make each change compatible with the old code too: expand, backfill, switch, contract.

## Check yourself

:::qa Why is it a bad idea to fix a typo by editing `V2` after it has been deployed?
Flyway stores a checksum of each applied file, so validation fails with a checksum mismatch and the app will not start. Even if you repair the checksum, databases that already ran `V2` will never execute your edit, so environments drift apart. Write a new migration.
:::

:::qa You add `V3_add_orders.sql` and the app starts fine, but there is no orders table. Why?
The name has only **one** underscore after the version, so Flyway ignores the file and logs an INFO message. Rename it to `V3__add_orders.sql` and consider `spring.flyway.validate-migration-naming=true`.
:::

:::qa You enable `baseline-on-migrate` on an existing database. Which migrations run?
With the default baseline version of 1, the history starts at version 1, so `V1` is skipped and only `V2` and later run. Your `V1` must therefore describe what already exists.
:::

:::qa How do you rename a column while old and new app versions run side by side?
Expand and contract: add the new column, write to both, backfill, switch reads to the new column, and drop the old column in a later release after no running code uses it.
:::

:::qa Which property makes Hibernate check, but not change, the schema that Flyway created?
`spring.jpa.hibernate.ddl-auto=validate`. Startup fails if an entity expects a table or column that does not exist.
:::
