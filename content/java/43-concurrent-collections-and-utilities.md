---
title: Concurrent Collections & Synchronizers
summary: Thread-safe maps, lists and queues, plus CountDownLatch, CyclicBarrier, Semaphore and friends, with their gotchas.
level: advanced
---

## Why do we need this?

You already know `HashMap` and `ArrayList`. They are **not** safe when several threads change them. Two threads calling `put` on a `HashMap` can lose entries, corrupt its internals, or (in old JDKs) even spin forever. Iterating while another thread modifies it throws `ConcurrentModificationException`.

The old fix was to wrap everything in `synchronized`:

```java
// ❌ bad: one lock for everything. 32 threads queue up to read.
Map<String, User> users = Collections.synchronizedMap(new HashMap<>());
```

That is safe but slow: only one thread at a time may touch the map, even for reads. And as we saw in the Synchronization topic, a *sequence* of safe calls (`if (!map.containsKey(k)) map.put(k, v)`) is still a race.

Another everyday need: threads often have to **hand work to each other** (a producer makes jobs, consumers process them) or **wait for each other** ("start only when all 3 services are ready"). Doing that with raw `wait/notify` is fiddly.

The `java.util.concurrent` package ships ready-made, tested building blocks for both: collections that are designed for concurrent use, and "synchronizers" that coordinate threads.

:::why
Concurrent collections give you thread safety with much less locking, plus atomic operations for common check-then-act patterns. Synchronizers and blocking queues give you correct, readable hand-offs and waiting instead of hand-written `wait/notify`.
:::

## The idea in plain words

- **Synchronized wrapper** = one door to the warehouse, one person allowed in at a time.
- **`ConcurrentHashMap`** = a warehouse divided into many aisles, each with its own door. Workers in different aisles do not wait for each other.
- **`CopyOnWriteArrayList`** = a published newsletter. Readers hold a printed copy; when the editor makes a change, a *new edition* is printed. Readers are never disturbed, but each edit costs a full reprint.
- **`BlockingQueue`** = a conveyor belt between cooks and waiters. If the belt is full the cook waits; if it is empty the waiter waits.
- **Synchronizers** are meeting rules: `CountDownLatch` is "wait until everyone has checked in", `CyclicBarrier` is "everyone wait at the gate until the whole group arrives, then go together", `Semaphore` is "only N parking spots".

```text
Producer ──put──▶ [ job | job | job ] ──take──▶ Consumer
                  bounded BlockingQueue
          full? producer blocks      empty? consumer blocks
```

## How it works

### `ConcurrentHashMap`

It uses **CAS** (compare-and-swap) to insert into empty buckets and a **lock per bucket** (bin) only when two threads fight over the same bin. Reads are almost never blocked. It offers **atomic compound operations**:

```java
ConcurrentHashMap<String, Integer> wc = new ConcurrentHashMap<>();
for (String s : "a b a c b a".split(" ")) wc.merge(s, 1, Integer::sum);
System.out.println(new TreeMap<>(wc));
```

```output
{a=3, b=2, c=1}
```

| Method | Atomic meaning |
|---|---|
| `putIfAbsent(k, v)` | Put only if the key is missing; returns the existing value or `null` |
| `computeIfAbsent(k, fn)` | Compute and store only if missing (function runs at most once per key) |
| `computeIfPresent(k, fn)` | Update only if present |
| `compute(k, fn)` | Replace based on old value (may be `null`) |
| `merge(k, v, fn)` | Insert `v` or combine old and new |
| `replace(k, old, new)`, `remove(k, v)` | Conditional update/remove |

Other useful bits: `mappingCount()` (a `long` size estimate), `newKeySet()` (a thread-safe `Set`), and bulk operations such as `forEach(parallelism, ...)`, `reduce`, `search`.

```java
Set<String> set = ConcurrentHashMap.newKeySet();
set.add("a"); set.add("a");
System.out.println("keyset size=" + set.size());     // 1
```

### `CopyOnWriteArrayList` / `CopyOnWriteArraySet`

Every write (`add`, `set`, `remove`) copies the whole underlying array. Reads and iteration use a snapshot and need no lock.

Perfect for **many reads, very few writes**, such as a list of event listeners. A bad choice for a list that changes constantly or grows large.

### Concurrent queues

| Class | Notes |
|---|---|
| `ConcurrentLinkedQueue` / `ConcurrentLinkedDeque` | Lock-free, unbounded, **non-blocking** (`poll` returns `null` when empty) |
| `ArrayBlockingQueue` | Bounded, backed by an array, optional fairness |
| `LinkedBlockingQueue` | Optionally bounded (default is **unbounded**!) |
| `PriorityBlockingQueue` | Unbounded; `take()` returns the smallest element first |
| `SynchronousQueue` | Capacity **zero**: each `put` waits for a `take` (a hand-off) |
| `DelayQueue` | Elements become available only after their delay expires |
| `LinkedTransferQueue` | `transfer()` waits until a consumer receives it |

### `BlockingQueue`: four ways to ask

| | Throws | Returns special value | Blocks | Times out |
|---|---|---|---|---|
| Insert | `add(e)` | `offer(e)` | `put(e)` | `offer(e, t, unit)` |
| Remove | `remove()` | `poll()` | `take()` | `poll(t, unit)` |

```java
BlockingQueue<String> q = new ArrayBlockingQueue<>(2);
System.out.println(q.offer("a") + " " + q.offer("b") + " " + q.offer("c"));  // true true false
System.out.println(q.offer("c", 200, TimeUnit.MILLISECONDS));                // false after 200 ms
q.add("x");
```

```output
offer 1: true, offer 2: true, offer 3 (full): false
offer w/ 200ms timeout: false
add on full -> java.lang.IllegalStateException: Queue full
```

**Producer-consumer with a poison pill** (a special marker meaning "no more work"):

```java
static final String POISON = "__STOP__";
BlockingQueue<String> work = new LinkedBlockingQueue<>(3);

Thread prod = new Thread(() -> { try {
    for (int i = 1; i <= 5; i++) { work.put("job" + i); System.out.println("put job" + i); }
    work.put(POISON);
} catch (InterruptedException e) { Thread.currentThread().interrupt(); } });

Thread cons = new Thread(() -> { try {
    while (true) {
        String j = work.take();
        if (j.equals(POISON)) { System.out.println("  consumer got poison, exiting"); break; }
        System.out.println("  took " + j); Thread.sleep(30);
    }
} catch (InterruptedException e) { Thread.currentThread().interrupt(); } });
```

```output
put job1
put job2
put job3
put job4
  took job1
  took job2
put job5
  took job3
  took job4
  took job5
  consumer got poison, exiting
```

The interleaving of "put" and "took" lines varies between runs; what is guaranteed is that jobs arrive in order and the consumer stops at the pill. The queue capacity of 3 made the producer wait (`put` blocks) when it got ahead.

### `ConcurrentSkipListMap` / `ConcurrentSkipListSet`

The concurrent, **sorted** versions of `TreeMap`/`TreeSet` (there is no concurrent red-black tree). Operations are `O(log n)` and support `firstKey()`, `headMap(...)`, and so on.

```output
{a=1, b=2, c=3} first=a headMap(c)={a=1, b=2}
```

### Synchronizers

**`CountDownLatch`**: threads wait until a counter reaches zero. One-shot.

```java
CountDownLatch latch = new CountDownLatch(3);
for (int i = 0; i < 3; i++) new Thread(() -> { /* init service */ latch.countDown(); }).start();
latch.await();                       // main waits until 3 countDowns happened
```

**`CyclicBarrier`**: N threads wait for each other, then all proceed; reusable. An optional action runs when the barrier trips.

```java
CyclicBarrier bar = new CyclicBarrier(3, () -> System.out.println("  -- barrier tripped --"));
// each of 3 threads, in a loop of 2 rounds:  bar.await();
```

```output
  -- barrier tripped --
  -- barrier tripped --
```

Two rounds, two trips: the same barrier object was reused.

**`Semaphore`**: a pool of permits. `acquire()` takes one (waits if none), `release()` returns one. Used to limit concurrent access to something scarce (DB connections, a rate-limited API).

```java
Semaphore sem = new Semaphore(3);
sem.acquire();
try { callRateLimitedApi(); } finally { sem.release(); }
```

**`Phaser`**: a flexible barrier where the number of parties can change and there are multiple phases. **`Exchanger`**: two threads swap objects at a meeting point.

```output
main got fromT
T got fromMain
```

(The two lines can appear in either order.)

### Comparing the options

| Need | Use |
|---|---|
| Thread-safe map, many readers/writers | `ConcurrentHashMap` |
| Small list, read-mostly (listeners) | `CopyOnWriteArrayList` |
| Hand work between threads | `BlockingQueue` |
| Wait for N events once | `CountDownLatch` |
| Repeated rendezvous of N threads | `CyclicBarrier` / `Phaser` |
| Cap concurrent users of a resource | `Semaphore` |
| Counter with high contention | `LongAdder` |
| Quick-and-dirty, low traffic | `Collections.synchronizedX` |
| Never changes | `List.of`, `Map.of`, `Set.of` (immutable, inherently safe) |

## Edge cases & gotchas

### `ConcurrentHashMap` rejects `null` keys and values

```java
m.put(null, 1);
m.put("a", null);
```

```output
null key -> NPE
null value -> NPE
```

Why? In a concurrent map, `get(k) == null` must mean "absent". If `null` values were allowed you could not tell "key missing" from "key present with value `null`", and there is no safe way to ask "contains, then get" because it is not atomic: another thread could change the map in between. (`HashMap` allows one null key and many null values; `ConcurrentHashMap` and `Hashtable` do not.) Use `Optional` or a sentinel object.

### `containsKey` then `put` is a race

```java
// ❌ bad: two threads both see "missing" and both put
if (!m.containsKey(key)) { m.put(key, id); }
// ✅ good: one atomic step
m.putIfAbsent(key, id);
```

We ran eight threads over 20,000 keys. The check-then-put version overwrote existing values 8,406 times in one run. With `putIfAbsent`, exactly one thread "won" each key (`winners=20000 keys=20000`):

```output
check-then-put overwrote existing values yes (8406 times)
putIfAbsent: winners=20000 keys=20000
```

The exact count varies; the point is that the first version is wrong.

### Long or blocking work inside `compute*` blocks the bin

`compute`, `computeIfAbsent` and `merge` hold the **bin lock** while your function runs. Other threads touching keys in that bin wait. Do not do network calls, sleep, or other slow work inside them. Keep the function short, side-effect-free and fast; do the expensive work outside and `put` the result (or accept that two threads may both compute it).

### Recursive updates fail or hang

Updating the *same map* from inside a `compute` function is forbidden. The classic memoised Fibonacci trap:

```java
static long fibo(ConcurrentHashMap<Integer, Long> c, int n) {
    if (n < 2) return n;
    return c.computeIfAbsent(n, k -> fibo(c, k - 1) + fibo(c, k - 2));   // recursion modifies the map
}
```

```output
recursive computeIfAbsent -> java.lang.IllegalStateException: Recursive update
```

Depending on the JDK version and hash layout it may instead hang forever (a livelock on the same bin). Compute the sub-values *before* calling `put`, or use a plain loop.

### Iterators are weakly consistent

`ConcurrentHashMap` iterators never throw `ConcurrentModificationException`. They reflect the map *at some point at or after* creation and **may or may not** show changes made during iteration.

```java
for (Integer k : w.keySet()) { if (k == 0) w.put(100, "new"); w.remove(4); }
System.out.println("no CME; map now " + new TreeMap<>(w));
```

```output
no CME; map now {0=v, 1=v, 2=v, 3=v, 100=new}
```

The same loop over a plain `HashMap` throws:

```output
HashMap -> CME
```

Do not rely on seeing (or not seeing) concurrent updates.

### `size()` is only an estimate under concurrency

While other threads add and remove, `size()` and `isEmpty()` describe a moment that may already be gone. For large maps prefer `mappingCount()` (a `long`, avoiding `int` overflow); either way it is a snapshot. Never use `size()` to decide something and then act on it ("if size is 0 then...") without further atomic protection.

### `CopyOnWriteArrayList`: write cost and stale iterators

Every modification copies the entire array: adding 100,000 elements one by one is slow and creates garbage. Iterators work on the snapshot taken when they were created:

```java
CopyOnWriteArrayList<Integer> cow = new CopyOnWriteArrayList<>(List.of(1, 2, 3));
Iterator<Integer> it = cow.iterator();
cow.add(1000);
// the iterator walks 4 elements, not 5 (it has the older array)
```

```output
stale iterator saw 4 of 5
cow iterator.remove -> UOE
```

Also, iterators do not support `remove()` (`UnsupportedOperationException`). On the plus side you can freely modify the list inside a for-each loop without a CME.

### `put`/`take` block; `offer`/`poll` can time out

`put` on a full queue and `take` on an empty one block **forever** if nobody ever comes. In a shutdown, a consumer stuck in `take()` never ends unless you interrupt it or send a **poison pill**. Prefer `poll(timeout)` in loops that must notice a stop flag, or interrupt the consumers.

### Unbounded `LinkedBlockingQueue` can cause OOM

`new LinkedBlockingQueue<>()` has capacity `Integer.MAX_VALUE`. If producers outrun consumers, the queue grows until the heap is exhausted. Always give a capacity (`new LinkedBlockingQueue<>(1000)`) so `put` slows producers down (back-pressure). Same for `PriorityBlockingQueue` (always unbounded) and `ConcurrentLinkedQueue`.

### `SynchronousQueue` has no storage

`offer` fails unless a consumer is already waiting, and `size()` is always 0:

```output
SynchronousQueue offer w/o consumer: false, size=0
```

That is what `newCachedThreadPool` uses to hand tasks directly to threads.

### `CountDownLatch` is one-shot

Once the count hits zero it stays zero. You cannot reset it, and extra `countDown()` calls do nothing:

```output
latch released, count=0
extra countDown, still 0 (cannot reset)
```

Need to reuse? Use `CyclicBarrier` or `Phaser`. And if the count never reaches zero (a worker threw an exception before `countDown()`), every `await()` hangs. Always call `countDown()` in a `finally` block.

### `await()` without a timeout can hang forever

```java
CountDownLatch never = new CountDownLatch(1);
never.await(200, TimeUnit.MILLISECONDS);   // returns false after 200 ms
```

```output
await(200ms) on never-released latch: false
```

Use the timed version in production and decide what to do when it returns `false`. A `CyclicBarrier` can also be *broken*: if one waiting thread is interrupted or times out, the others get `BrokenBarrierException`.

### `Semaphore.release()` without `acquire()` grows the permits

A semaphore is a counter, not an ownership token:

```java
Semaphore sem = new Semaphore(2);
sem.release(); sem.release();
System.out.println(sem.availablePermits());     // 4, not 2!
```

```output
permits=2
after 2 releases w/o acquire: 4
tryAcquire x5: [true, true, true, true, false]
```

A bug that releases twice (for example in both a `catch` and a `finally`) silently raises your limit. Pair `acquire()` and `release()` strictly: `acquire(); try { ... } finally { release(); }`.

### `Collections.synchronizedList` iteration still needs a lock

Each call is synchronized, but a loop is many calls. Another thread (or the loop body itself) changing the list throws `ConcurrentModificationException`. The docs require manual locking:

```java
List<Integer> sl = Collections.synchronizedList(new ArrayList<>());
synchronized (sl) {                    // hold the list's lock for the whole loop
    for (Integer x : sl) { /* ... */ }
}
```

### `LongAdder` vs `AtomicLong` under contention

`AtomicLong` makes every thread fight over one memory location with CAS retries. `LongAdder` spreads updates over several cells and adds them on `sum()`. For counters that are updated a lot and read rarely (metrics, hit counts) `LongAdder` is much faster under high contention. For a single counter that you must read exactly and conditionally update (like "stop at 100") use `AtomicLong`.

### Parallel streams with concurrent collectors

A parallel stream collecting into a normal `Collectors.groupingBy` merges many partial maps (extra work). `groupingByConcurrent` lets all threads add into one shared `ConcurrentMap`, which can be faster for large streams, at the cost of the result order inside groups not being preserved:

```java
Map<Boolean, List<Integer>> g = IntStream.range(0, 10).boxed().parallel()
    .collect(Collectors.groupingByConcurrent(i -> i % 2 == 0));
// {false=[...5 items...], true=[...5 items...]}, element order inside each list varies
```

Never collect from a parallel stream into a plain `ArrayList` using `forEach(list::add)`; that is a race.

### Immutable collections are thread-safe, but only if their contents are

`List.of(...)` and `Map.of(...)` cannot change, so sharing them across threads is safe. But `List.of(new StringBuilder("x"))` contains a *mutable* element that is still a hazard.

## Recap

- Plain `HashMap`/`ArrayList` are not thread-safe. Synchronized wrappers are safe call-by-call but coarse; compound actions and iteration still need external locking.
- `ConcurrentHashMap`: CAS plus per-bin locks, no `null`, atomic `putIfAbsent/computeIfAbsent/merge`, weakly consistent iterators, estimated `size()`. Keep compute functions short and never touch the same map inside them.
- `CopyOnWriteArrayList` is for read-mostly data: cheap reads and stale-snapshot iterators, expensive writes.
- `BlockingQueue` models producer-consumer: `put/take` block, `offer/poll(timeout)` do not. Use bounded queues and a poison pill (or interrupt) for shutdown.
- `CountDownLatch` is one-shot; `CyclicBarrier` is reusable; `Semaphore` limits access but does not track owners.
- Always use timeouts and `finally` blocks with synchronizers so a failure cannot hang everybody.
- `LongAdder` beats `AtomicLong` for contended counters.

## Check yourself

:::qa Why does `ConcurrentHashMap.put("a", null)` throw `NullPointerException`?
`ConcurrentHashMap` treats `null` from `get()` as "no mapping". If `null` values were allowed, a reader could not tell "absent" from "present with null", and checking `containsKey` then `get` is not atomic in a concurrent setting. So both null keys and null values are rejected.
:::

:::qa What is wrong with this code, and what is the fix?
```java
if (!map.containsKey(key)) {
    map.put(key, expensiveCreate());
}
```
Two threads can both see the key missing and both create/put, so one value overwrites the other (and the creation runs twice). Use `map.computeIfAbsent(key, k -> expensiveCreate())` or `putIfAbsent` for an atomic check-and-insert. Keep the function fast, because it runs under a bin lock.
:::

:::qa What is the difference between `CountDownLatch` and `CyclicBarrier`?
A `CountDownLatch` is one-shot: threads count down, waiters are released when it hits zero, and it cannot be reset. The waiters and the counters can be different threads. A `CyclicBarrier` makes a fixed group of threads wait for each other at a meeting point and then all continue; it resets automatically and can be reused for many rounds.
:::

:::qa A consumer thread loops on `queue.take()`. How do you shut it down cleanly?
Either interrupt the thread (`take()` throws `InterruptedException`; the loop should exit), or enqueue a special poison-pill element that makes the consumer break out of the loop. Using `poll(timeout)` and checking a stop flag also works.
:::

:::qa You iterate a `CopyOnWriteArrayList` while another thread adds an element. Do you get a `ConcurrentModificationException`? Will you see the new element?
No exception. The iterator uses a snapshot of the array taken when it was created, so it will not see the new element (a fresh iterator would). The price is that every write copies the whole array.
:::
