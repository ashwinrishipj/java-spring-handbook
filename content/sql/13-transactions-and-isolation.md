---
title: Transactions and Isolation
summary: Group statements into all-or-nothing units with BEGIN, COMMIT and ROLLBACK, use savepoints, understand ACID and isolation levels, and avoid lost updates and deadlocks.
level: intermediate
---

## Why do we need this?

Moving 30 euros from Ana to Ben takes two statements:

```sql
UPDATE accounts SET balance = balance - 30 WHERE id = 1;   -- take from Ana
UPDATE accounts SET balance = balance + 30 WHERE id = 2;   -- give to Ben
```

Now imagine the server crashes, or the second statement fails, right between the two. Ana has lost 30 euros and Ben never got them: money has vanished. Or picture two people withdrawing from the same account at the same instant: both read a balance of 100, both take 80, and the bank has paid out 160 from an account holding 100.

A **transaction** groups statements into one unit that either happens **completely or not at all**, and keeps concurrent users from seeing or trampling each other's half-finished work. Every serious use of a database, from banking to a simple "create order and its items", relies on this.

:::why
A transaction makes a group of changes all-or-nothing and isolated from other users, so data stays correct through failures and concurrency.
:::

## The idea in plain words

Think of a transaction as **filling in a form in pencil, then signing it**.

- `BEGIN`: pick up the pencil. You can write, erase and rewrite. Nobody else sees your draft.
- `COMMIT`: sign in ink. All your changes become real and visible to everyone, at one instant.
- `ROLLBACK`: tear up the draft. Nothing you did happened.

If anything goes wrong mid-way (an error, a crash, a lost connection), the draft is thrown away automatically.

The guarantees are summed up as **ACID**:

| Letter | Means | In plain words |
|---|---|---|
| **A**tomicity | All or nothing | Never half a transfer |
| **C**onsistency | Rules hold | Constraints are true before and after |
| **I**solation | Users do not trip over each other | Your draft is private until you commit |
| **D**urability | Committed means saved | After COMMIT returns, a crash will not lose it |

## How it works

### BEGIN, COMMIT, ROLLBACK

```sql
CREATE TABLE accounts (
  id      INT PRIMARY KEY,
  owner   TEXT NOT NULL,
  balance NUMERIC(10,2) NOT NULL CHECK (balance >= 0)
);
INSERT INTO accounts VALUES (1, 'Ana', 100.00), (2, 'Ben', 50.00);

BEGIN;
UPDATE accounts SET balance = balance - 30 WHERE id = 1;
UPDATE accounts SET balance = balance + 30 WHERE id = 2;
COMMIT;

SELECT * FROM accounts ORDER BY id;
```

```output
 id | owner | balance
----+-------+---------
  1 | Ana   |   70.00
  2 | Ben   |   80.00
(2 rows)
```

`ROLLBACK` throws everything away:

```sql
BEGIN;
DELETE FROM accounts WHERE id = 2;
SELECT count(*) FROM accounts;   -- inside the transaction: 1
ROLLBACK;
SELECT count(*) FROM accounts;   -- after rollback: 2 again
```

In Postgres even `CREATE TABLE`, `ALTER TABLE` and `DROP TABLE` can be rolled back. Many other databases (MySQL, Oracle) commit those automatically.

### Autocommit: every statement is its own transaction

When you do not type `BEGIN`, psql (and JDBC by default) runs each statement in its own tiny transaction that commits immediately. That is why a single `UPDATE` is still atomic: it changes all matching rows or none. You only need `BEGIN` when **several** statements must succeed or fail together.

In Spring you rarely type `BEGIN`: `@Transactional` on a method opens a transaction, commits when the method returns, and rolls back on a runtime exception (see the Spring [Transactions](#/spring/30-transactions) topic).

### An error ruins the whole transaction

```sql
BEGIN;
UPDATE accounts SET balance = balance - 500 WHERE id = 1;   -- breaks CHECK
UPDATE accounts SET balance = balance + 500 WHERE id = 2;
COMMIT;
```

```output
BEGIN

ERROR:  new row for relation "accounts" violates check constraint "accounts_balance_check"
DETAIL:  Failing row contains (1, Ana, -430.00).

ERROR:  current transaction is aborted, commands ignored until end of transaction block

ROLLBACK
```

Three things to notice:

1. The `CHECK (balance >= 0)` constraint stopped the overdraft.
2. After an error, Postgres refuses **every** following statement in that transaction.
3. The `COMMIT` actually answered `ROLLBACK`. Nothing was saved, and Ben did not get 500 euros he should not have.

### SAVEPOINT: a checkpoint inside a transaction

```sql
BEGIN;
INSERT INTO accounts VALUES (3, 'Cy', 10);
SAVEPOINT before_risky;
INSERT INTO accounts VALUES (1, 'Dup', 5);        -- fails: id 1 exists
ROLLBACK TO SAVEPOINT before_risky;               -- undo only back to here
INSERT INTO accounts VALUES (4, 'Di', 20);
COMMIT;
SELECT * FROM accounts ORDER BY id;
```

```output
ERROR:  duplicate key value violates unique constraint "accounts_pkey"
DETAIL:  Key (id)=(1) already exists.

 id | owner | balance
----+-------+---------
  1 | Ana   |   70.00
  2 | Ben   |   80.00
  3 | Cy    |   10.00
  4 | Di    |   20.00
(4 rows)
```

The failed insert was undone, but Cy (before the savepoint) and Di (after) were kept. Savepoints are how Spring implements `Propagation.NESTED`.

### Isolation levels

While your transaction is open, other sessions keep working. The **isolation level** decides what you see of their committed changes:

| Level | You see other sessions' commits... | Postgres default? |
|---|---|---|
| `READ COMMITTED` | at the start of **each statement** | Yes |
| `REPEATABLE READ` | never: a **snapshot** taken at your first statement | |
| `SERIALIZABLE` | snapshot, plus Postgres aborts you if the result could not have happened in some one-at-a-time order | |

Postgres never shows you another session's **uncommitted** data ("dirty reads"); `READ UNCOMMITTED` is accepted but behaves like `READ COMMITTED`.

```sql
SHOW transaction_isolation;
BEGIN ISOLATION LEVEL REPEATABLE READ;
SHOW transaction_isolation;
COMMIT;
```

```output
 transaction_isolation
-----------------------
 read committed
(1 row)

 transaction_isolation
-----------------------
 repeatable read
(1 row)
```

Here is the difference over time, with two sessions A and B (the timeline is described, not printed by psql):

```text
 time  Session A (READ COMMITTED)              Session B
 ----  --------------------------------------  ---------------------------------
  1    BEGIN;
  2    SELECT balance FROM accounts
         WHERE id = 1;          -> 70
  3                                            UPDATE accounts SET balance = 0
                                                 WHERE id = 1;   (autocommit)
  4    SELECT balance ... id = 1; -> 0         <- changed inside A's transaction!
  5    COMMIT;

 With BEGIN ISOLATION LEVEL REPEATABLE READ in A, step 4 still returns 70.
```

### How Postgres does this: MVCC

Postgres keeps **multiple versions** of a row. An `UPDATE` writes a new version and marks the old one as expired, instead of overwriting in place. Each transaction sees the versions that were committed at its snapshot. The big benefit: **readers never block writers, and writers never block readers**. Two writers to the *same row* do wait for each other. Old row versions are later cleaned up by `VACUUM`, which runs automatically.

## Edge cases & gotchas

### Lost update: read, then write, in application code

```text
 Session A                               Session B
 SELECT balance ... id = 1;  -> 100
                                         SELECT balance ... id = 1;  -> 100
 -- Java: new = 100 - 80 = 20
 UPDATE accounts SET balance = 20 ...
                                         -- Java: new = 100 - 80 = 20
                                         UPDATE accounts SET balance = 20 ...
 Result: two withdrawals of 80, balance 20. One update was lost.
```

Even inside transactions at the default `READ COMMITTED` level, this happens, because each session computed the new value from a stale read. Three fixes:

```sql
-- 1. Let the database do the maths in one atomic statement
UPDATE accounts SET balance = balance - 80 WHERE id = 1 AND balance >= 80;

-- 2. Lock the row while you think (pessimistic locking)
BEGIN;
SELECT balance FROM accounts WHERE id = 1 FOR UPDATE;   -- others now wait here
-- ...decide in Java...
UPDATE accounts SET balance = ... WHERE id = 1;
COMMIT;

-- 3. Optimistic locking with a version column (JPA @Version)
UPDATE accounts SET balance = 20, version = version + 1 WHERE id = 1 AND version = 7;
-- "UPDATE 0" means someone else changed it first: reload and retry
```

The first is simplest when it fits. The condition `AND balance >= 80` makes the check and the change one step: `UPDATE 0` means "insufficient funds". See the Spring topic on [optimistic and pessimistic locking](#/spring/31-locking-optimistic-and-pessimistic) for the JPA versions.

:::interview
"How do you prevent two users from overselling the last item?" Atomic conditional UPDATE, `SELECT ... FOR UPDATE`, or optimistic locking with a version column, not "check in Java, then save".
:::

### "current transaction is aborted"

Once any statement fails inside a transaction, every later statement fails with this message until you `ROLLBACK` (or roll back to a savepoint). In Java this often shows up as a confusing *second* exception that hides the real first error. Always look for the **first** error in the log. If you need to catch an error and continue, use a savepoint.

### COMMIT after an error does not commit

As shown above, `COMMIT` on an aborted transaction quietly performs a `ROLLBACK`. psql prints `ROLLBACK`, and JDBC drivers raise an error or report the rollback. Do not assume "I called commit, so my data is saved".

### `now()` is frozen for the whole transaction

```sql
BEGIN;
SELECT pg_sleep(0.05);
SELECT now() = transaction_timestamp() AS still_tx_start,
       clock_timestamp() > now() AS clock_moved;
COMMIT;
```

```output
 still_tx_start | clock_moved
----------------+-------------
 t              | t
(1 row)
```

`now()` returns the time the transaction **started**, so every row inserted in one transaction gets the same `created_at`. That is usually what you want. Use `clock_timestamp()` for the real current time.

### Ids and sequences are not rolled back

A rolled-back insert still uses up its identity value ([INSERT, UPDATE and DELETE](#/sql/04-insert-update-delete)). This is deliberate, so concurrent inserters never wait for each other. Gaps in ids are normal.

### Long-running transactions hurt everyone

An open transaction holds its locks and prevents `VACUUM` from removing old row versions that it might still need to see. A transaction left open for hours (a stuck job, or someone's psql session with `BEGIN` and no `COMMIT`) causes table bloat, slow queries and blocked migrations. Keep transactions short. Never wait for user input, or call a slow external HTTP API, while a transaction is open. Find old ones with `SELECT pid, state, xact_start, query FROM pg_stat_activity WHERE xact_start < now() - interval '5 minutes';`.

:::warn
"idle in transaction" sessions are a classic production problem. Postgres can end them for you with `idle_in_transaction_session_timeout`.
:::

### Deadlocks

```text
 Session A                               Session B
 BEGIN;                                  BEGIN;
 UPDATE accounts ... WHERE id = 1;       UPDATE accounts ... WHERE id = 2;
 UPDATE accounts ... WHERE id = 2;       UPDATE accounts ... WHERE id = 1;
   (waits for B)                           (waits for A)  -> nobody can move
```

Postgres detects the cycle after about a second (`deadlock_timeout`) and kills one of them with `ERROR:  deadlock detected`. The other one continues. Prevention: always lock rows in the **same order** (for example, lowest id first). Also be ready to **retry** the failed transaction.

### SERIALIZABLE and REPEATABLE READ need retries

At these levels, if your transaction tries to update a row that another session changed and committed after your snapshot, Postgres aborts you with `ERROR:  could not serialize access due to concurrent update` (SQLSTATE `40001`). That is not a bug; it is the price of stronger isolation. Code using these levels must catch `40001` and rerun the whole transaction.

### Read-only transactions

```sql
BEGIN READ ONLY;
UPDATE accounts SET balance = 0;
```

```output
ERROR:  cannot execute UPDATE in a read-only transaction
```

A handy safety net for reporting code and for exploring production data in psql. Spring's `@Transactional(readOnly = true)` sets this on Postgres.

### COMMIT with no transaction

Typing `COMMIT;` or `ROLLBACK;` when no transaction is open is harmless: Postgres prints `WARNING:  there is no transaction in progress`. But if you see that warning after a `ROLLBACK` you were counting on, it means autocommit had **already** saved your earlier statements.

## Recap

- A transaction (`BEGIN` ... `COMMIT`/`ROLLBACK`) makes several statements all-or-nothing.
- Without `BEGIN`, each statement autocommits on its own. In Spring, `@Transactional` manages this.
- After an error the transaction is aborted: every statement fails until ROLLBACK, and COMMIT becomes ROLLBACK.
- Savepoints let you undo part of a transaction.
- Postgres default is READ COMMITTED (each statement sees the latest commits); REPEATABLE READ uses one snapshot; SERIALIZABLE adds full safety but needs retries.
- MVCC: readers and writers do not block each other; writers to the same row do.
- Avoid lost updates with atomic `UPDATE ... SET x = x - n WHERE ...`, `SELECT ... FOR UPDATE`, or a version column.
- Keep transactions short, lock rows in a consistent order, and retry on deadlock or serialization errors.

## Check yourself

:::qa Inside a transaction, the second of three statements fails. You run the third statement and then COMMIT. What is saved?
Nothing. After the error the transaction is aborted: the third statement is rejected ("current transaction is aborted") and COMMIT performs a rollback.
:::

:::qa Two sessions both read stock = 1 and both run `UPDATE products SET stock = 0`. What went wrong, and how do you fix it?
A lost update: both decided from a stale read. Use one atomic statement such as `UPDATE products SET stock = stock - 1 WHERE id = ? AND stock > 0` and check that the row count is 1, or lock with `SELECT ... FOR UPDATE`, or use optimistic locking.
:::

:::qa What is the difference between READ COMMITTED and REPEATABLE READ in Postgres?
READ COMMITTED takes a fresh snapshot for each statement, so repeated SELECTs in one transaction can see other sessions' new commits. REPEATABLE READ uses one snapshot for the whole transaction, so repeated reads return the same data, and conflicting updates fail with a serialization error.
:::

:::qa Why does every row inserted in one transaction have exactly the same `created_at DEFAULT now()`?
`now()` returns the transaction's start time and stays the same throughout it. Use `clock_timestamp()` for the actual time of each statement.
:::

:::qa How do you avoid deadlocks when a transaction updates several rows?
Always lock or update rows in a consistent order (for example, ascending id), keep transactions short, and retry when Postgres reports "deadlock detected".
:::
