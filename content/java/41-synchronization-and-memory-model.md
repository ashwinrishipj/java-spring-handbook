---
title: Synchronization & the Java Memory Model
summary: Why shared data breaks with threads, and how synchronized, volatile, atomics, locks and happens-before fix it.
level: advanced
---

## Why do we need this?

Two people edit the same shared spreadsheet at the same time. Both read the balance `100`. One adds `10`, the other adds `20`. Both write back. The final value is `110` or `120`, but it should be `130`. Someone's work is silently lost.

Threads share memory, so they can do exactly this to your variables. Here is the smallest example. Four threads each add 1 to a counter, 250,000 times:

```java
static int count = 0;
// four threads, each runs:  for (int j = 0; j < 250_000; j++) count++;
```

```output
expected    = 1000000
plain       = 261348
```

We lost about 74% of the updates, and no exception was thrown. Run it again and you get a different wrong answer (we got `377540` on the next run). This is a **race condition**, and it is the hardest kind of bug: it appears only sometimes, only under load, and vanishes when you add a `println`.

:::why
Threads share mutable data, and the CPU does not update it atomically or promptly. Synchronization and the Java Memory Model give you tools to make updates indivisible (atomicity), make changes visible to other threads (visibility), and keep operations in a predictable order (ordering).
:::

## The idea in plain words

Three separate problems hide inside "thread safety":

| Problem | Plain meaning | Analogy |
|---|---|---|
| **Atomicity** | An operation happens all-or-nothing, nobody sees it half-done | A bank transfer must debit *and* credit together |
| **Visibility** | When thread A changes a value, thread B actually sees the change | A note on your desk that your colleague cannot see because they only read their own copy |
| **Ordering** | Operations happen in a sensible order | A recipe: crack the egg *before* you fry it |

Why would one thread not see another's change? Because modern CPUs have per-core **caches** and registers, and both the compiler and the CPU **reorder** instructions to go faster. A single thread can't notice (the result looks the same to it), but a second thread can.

```text
   Thread A (core 1)          Main memory           Thread B (core 2)
   +-------------+        +----------------+      +-------------+
   | cache: x=1  |        |   x = 0 ?      |      | cache: x=0  |
   +-------------+        +----------------+      +-------------+
        writes x=1 into its own cache first; B may keep reading its stale copy
```

The **Java Memory Model (JMM)** is the rulebook. It says exactly when one thread's write is *guaranteed* to be seen by another. The key rule is called **happens-before**: if action X happens-before action Y, then everything X did is visible to Y.

The tools: `synchronized`, `volatile`, atomics and locks all create happens-before edges. Without any of them, Java promises you nothing about what another thread sees.

## How it works

### `synchronized`: one thread at a time

Every Java object has a hidden **monitor** (an *intrinsic lock*). `synchronized` makes a thread acquire that lock before entering and release it on leaving (even when an exception is thrown). Only one thread can hold a given lock at a time; others wait (state `BLOCKED`).

```java
static int sync = 0;
static final Object LOCK = new Object();

// each of the 4 threads:
for (int j = 0; j < 250_000; j++) {
    synchronized (LOCK) { sync++; }
}
```

```output
synchronized= 1000000
```

Three forms:

```java
class Account {
    private int balance;

    synchronized void deposit(int n) { balance += n; }        // locks on `this`

    void withdraw(int n) {
        synchronized (this) { balance -= n; }                  // block form: smaller scope
    }

    static synchronized void audit() { /* ... */ }             // locks on Account.class
}
```

Prefer the **block form** and keep the locked region as small as possible. Also, `synchronized` gives both **mutual exclusion** (atomicity of the block) and **visibility**: releasing a lock happens-before the next acquire of the *same* lock.

### Why `count++` breaks: read-modify-write

`count++` looks like one step, but it is three:

```text
1. READ   count from memory into a register   (say 5)
2. ADD    1 in the register                    (6)
3. WRITE  the register back to memory          (6)
```

Two threads can both READ `5`, both compute `6`, and both WRITE `6`. One increment is lost. The same applies to `count += x`, `list.size() + 1`, and any "read, think, write" sequence.

### `volatile`: visibility, not atomicity

A `volatile` field is always read from and written to main memory, never from a stale cache, and it forbids certain reorderings. A write to a volatile variable happens-before every later read of it.

```java
private volatile boolean running = true;

void stop() { running = false; }          // another thread calls this

void loop() { while (running) { /* work */ } }   // now sees the change
```

Use `volatile` for a **simple flag** or for safely publishing a reference. It does **not** make compound operations atomic.

### Atomic classes and CAS

`java.util.concurrent.atomic` gives you lock-free thread-safe variables: `AtomicInteger`, `AtomicLong`, `AtomicBoolean`, `AtomicReference<V>`.

```java
AtomicInteger atomic = new AtomicInteger();
atomic.incrementAndGet();      // atomic ++
atomic.addAndGet(5);
atomic.compareAndSet(6, 100);  // set to 100 only if current value is 6
```

```output
atomic      = 1000000
```

They use **CAS (compare-and-swap)**, a single CPU instruction: "set the value to NEW only if it is still OLD; tell me whether it worked." If it failed (someone else changed it), the code just retries. No thread ever blocks.

`LongAdder` splits one counter into several cells that different threads update separately, and adds them up on `sum()`. Under heavy contention it is much faster than `AtomicLong`, but you only get a snapshot total.

```java
LongAdder adder = new LongAdder();
adder.increment();
long total = adder.sum();      // 1000000 in our four-thread run
```

### `ReentrantLock`: `synchronized` with more control

```java
private final ReentrantLock lock = new ReentrantLock();

void transfer() {
    lock.lock();
    try {
        // critical section
    } finally {
        lock.unlock();         // ALWAYS in finally
    }
}
```

What you get over `synchronized`:

| Feature | `synchronized` | `ReentrantLock` |
|---|---|---|
| Release on exception | automatic | you must use `finally` |
| Try without blocking | no | `tryLock()` |
| Timeout | no | `tryLock(100, MILLISECONDS)` |
| Interruptible wait | no | `lockInterruptibly()` |
| Fairness (longest waiter first) | no | `new ReentrantLock(true)` |
| Multiple wait-queues | one (`wait/notify`) | many `Condition`s |

A `Condition` replaces `wait/notify` for a given lock:

```java
ReentrantLock lock = new ReentrantLock();
Condition ready = lock.newCondition();

// waiting side
lock.lock();
try { while (!flag) ready.await(); } finally { lock.unlock(); }

// signalling side
lock.lock();
try { flag = true; ready.signalAll(); } finally { lock.unlock(); }
```

`ReentrantReadWriteLock` allows many readers *or* one writer; great for read-heavy data. `StampedLock` adds an **optimistic read** (read without locking, then validate), at the cost of being trickier and non-reentrant. Reach for these only when profiling tells you a plain lock is a bottleneck.

### `wait`/`notify`: the classic producer-consumer

`wait()` releases the monitor and sleeps until another thread calls `notify()`/`notifyAll()` on the same object. Both must be called while holding that object's monitor.

```java
static final Queue<Integer> q = new LinkedList<>();
static final int CAP = 2;

static void put(int v) throws InterruptedException {
    synchronized (q) {
        while (q.size() == CAP) q.wait();      // full: wait for space
        q.add(v); System.out.println("produced " + v);
        q.notifyAll();                         // wake consumers
    }
}
static int take() throws InterruptedException {
    synchronized (q) {
        while (q.isEmpty()) q.wait();          // empty: wait for data
        int v = q.poll(); System.out.println("  consumed " + v);
        q.notifyAll();                         // wake producers
        return v;
    }
}
```

With one producer and one slow consumer (capacity 2), a real run printed:

```output
produced 1
produced 2
  consumed 1
produced 3
  consumed 2
produced 4
  consumed 3
produced 5
  consumed 4
  consumed 5
```

The producer filled the queue to its capacity of 2 and waited. In real code, prefer `BlockingQueue` (next topic), which does all this for you.

### Happens-before in short

The JMM guarantees visibility across these edges:

- Unlocking a monitor happens-before every later lock of the same monitor.
- A `volatile` write happens-before every later read of that variable.
- `Thread.start()` happens-before everything in the started thread.
- Everything in a thread happens-before another thread's successful `join()` on it.
- Writes before `executor.submit(...)` are visible to the task; the task's result is visible after `future.get()`.
- Program order inside a single thread.

These edges are **transitive**: A hb B and B hb C means A hb C. That is why writing a plain field, then a volatile flag, lets a reader who sees the flag also see the plain field.

### Safe publication and immutability

Handing an object to another thread is called *publishing*. It is safe if you do it through one of the happens-before edges above: a `volatile` or `final` field, a lock, a concurrent collection, a `start`/`join`. Publishing through a plain field is a data race: the other thread can see a half-constructed object.

The easiest concurrency strategy is not to share *mutable* state at all. **Immutable** objects (all fields `final`, no setters, defensive copies) need no locks. `String`, `Integer`, `LocalDate`, and records with immutable components are all safe to share. `final` fields get an extra guarantee: after the constructor finishes, any thread that sees the object also sees correctly initialised `final` fields (as long as `this` didn't escape during construction).

### Thread-safe singletons

```java
public final class Single {
    private static volatile Single instance;          // volatile is REQUIRED
    private Single() {}

    static Single get() {
        Single r = instance;
        if (r == null) {                               // 1st check, no lock
            synchronized (Single.class) {
                r = instance;
                if (r == null) instance = r = new Single();   // 2nd check, with lock
            }
        }
        return r;
    }
}
```

Without `volatile`, another thread could see `instance != null` while the object is not fully constructed (reordering of "allocate, assign reference, run constructor"). Two simpler options, preferred:

```java
class Holder { static final Single I = new Single(); }   // holder idiom: JVM class init is thread-safe + lazy
enum E { INSTANCE }                                       // enum singleton: also safe vs reflection & serialization
```

We started five threads calling `get()` at the same time and the constructor ran once (`created once`, and `get() == get()` printed `true`).

### `ThreadLocal`

`ThreadLocal<T>` gives every thread its own copy of a variable, so no sharing and no locking. Typical uses: a per-thread `SimpleDateFormat` (not thread-safe), the current user, a transaction.

```java
private static final ThreadLocal<DateFormat> FMT =
    ThreadLocal.withInitial(() -> new SimpleDateFormat("yyyy-MM-dd"));
```

### Deadlock, livelock, starvation

- **Deadlock**: thread 1 holds lock A and wants B; thread 2 holds B and wants A. Both wait forever.
- **Livelock**: threads are not blocked but keep reacting to each other and make no progress (two people in a corridor, both stepping aside the same way forever).
- **Starvation**: a thread never gets the resource because others always win (unfair locks, low priorities, a long reader stream starving a writer).

## Edge cases & gotchas

### `volatile int count++` is still broken

```java
static volatile int vol = 0;
// 4 threads: vol++ x 250,000 each
```

```output
expected    = 1000000
volatile    = 262449
```

`volatile` guarantees each *read* and each *write* is visible, but `vol++` is still read, add, write: two threads can read the same value. Visibility is not atomicity. Use `AtomicInteger`, `LongAdder`, or `synchronized`.

:::edge
Surprise: marking a counter `volatile` changes nothing about the lost updates. Our run of the volatile counter lost about as many updates as the plain one.
:::

### A non-volatile flag may never stop a loop

```java
static boolean running = true;           // not volatile
// worker:  while (running) { n++; }     // empty-ish loop
// main:    Thread.sleep(1000); running = false;
```

On this machine (JDK 21, default JIT settings) the output was:

```output
main set running=false
worker alive? true
```

The worker never saw the change. The JIT compiler noticed that nothing in the loop changes `running`, so it read the field once and turned the loop into `while (true)`. With the JIT disabled (`java -Xint`) the same program stops:

```output
main set running=false
worker saw the change, n>0=true
worker alive? false
```

Be honest about this one: whether the bug appears depends on the JVM, the JIT and the loop body (adding a `System.out.println` inside the loop usually hides it, because printing synchronizes). The language gives you **no guarantee** either way. Declare the flag `volatile`.

### Locking on different objects protects nothing

```java
// ❌ bad: every call creates a new lock
void inc() { synchronized (new Object()) { count++; } }
// ❌ bad: two methods, two different locks, same data
synchronized (lockA) { count++; }   ...   synchronized (lockB) { count--; }
```

Mutual exclusion only exists between threads using the **same** lock object. All code touching a piece of shared data must use the same lock.

### Locking on a non-final field

```java
private Object lock = new Object();             // ❌ not final
void reset() { lock = new Object(); }           // now threads lock on different objects!
```

Always `private final Object lock = new Object();`.

### Locking on `this`, a `String` literal, or a boxed `Integer`

- `synchronized (this)` or `synchronized` methods: *any* outside code holding a reference to your object can also lock it and block you. A private lock object is safer.
- `String` literals are interned, so unrelated code in the whole JVM that locks on `"lock"` shares your lock:

```java
String s1 = "lock", s2 = "lo" + "ck";
System.out.println(s1 == s2);
```

```output
true
```

- Boxed values are cached or replaced:

```java
Integer a = 127, b = 127; Integer c = 1000, d = 1000;
System.out.println((a == b) + " " + (c == d));      // true false
Integer count = 0; Integer before = count; count++;  // count is a NEW object now
System.out.println(before != count);                 // true
```

```output
same Integer(127)? true, same Integer(1000)? false
count++ made a different object: true
```

Locking on an `Integer` that you then `++` means the lock object changes under your feet. Never lock on strings, boxed primitives, or anything you do not own.

### Static vs instance `synchronized` use different locks

`static synchronized` locks on the `Class` object; an instance `synchronized` method locks on `this`. They do not exclude each other, and two instances have two different `this` locks:

```java
class Stats {
    static int total;
    int mine;
    static synchronized void addTotal() { total++; }   // lock: Stats.class
    synchronized void addMine() { mine++; }            // lock: this
    // ❌ addMine() does NOT protect `total`
}
```

### Reentrancy: the same thread can re-enter

Java locks are **reentrant**: a thread that holds a lock can enter another `synchronized` region on the same lock without blocking itself.

```java
synchronized void inst()  { System.out.println("inst got this lock"); inst2(); }
synchronized void inst2() { System.out.println("reentered same lock, no deadlock"); }
```

```output
inst got this lock
reentered same lock, no deadlock
```

A lock keeps a hold count; it is free only when the count returns to zero. Forgetting to unlock a `ReentrantLock` once per `lock()` leaves it held forever.

### Lock-ordering deadlock (real example)

```java
Thread t1 = new Thread(() -> { synchronized (A) { pause(); synchronized (B) { /* ... */ } } }, "t1");
Thread t2 = new Thread(() -> { synchronized (B) { pause(); synchronized (A) { /* ... */ } } }, "t2");
```

The program hangs forever without printing anything. To diagnose, run `jps` to get the pid, then `jstack <pid>`. The JVM detects monitor deadlocks and prints them:

```output
Found one Java-level deadlock:
=============================
"t1":
  waiting to lock monitor 0x0000000126f04080 (object 0x00000006f1c14318, a java.lang.Object),
  which is held by "t2"

"t2":
  waiting to lock monitor 0x0000000127004080 (object 0x00000006f1c14308, a java.lang.Object),
  which is held by "t1"
```

(Addresses differ each run; the stack section also shows `- waiting to lock` and `- locked` lines with the exact source lines.)

**Fix 1: a global lock order.** Always acquire A before B everywhere (for example order accounts by id). **Fix 2: `tryLock` with a timeout**, back off and retry:

```java
if (first.tryLock(200, TimeUnit.MILLISECONDS)) {
    try {
        if (second.tryLock(200, TimeUnit.MILLISECONDS)) {
            try { /* got both */ } finally { second.unlock(); }
        }
    } finally { first.unlock(); }
}
// else: give up and retry later
```

```output
t2 gave up, will retry
t1 got both
```

### `wait()` must be in a loop, and needs the monitor

```java
Object o = new Object();
o.wait();      // not inside synchronized(o)
```

```output
java.lang.IllegalMonitorStateException: current thread is not owner
```

`notify()` without holding the monitor throws the same exception. And always wait in a `while` loop that rechecks the condition, never a plain `if`: threads can wake up **spuriously** (without a notify), or another consumer may have taken the item first.

```java
// ❌ bad
synchronized (q) { if (q.isEmpty()) q.wait(); q.poll(); }   // may poll an empty queue
// ✅ good
synchronized (q) { while (q.isEmpty()) q.wait(); q.poll(); }
```

### `notify` vs `notifyAll`

`notify()` wakes **one** arbitrary waiting thread; `notifyAll()` wakes all of them, and they re-compete for the lock. If different kinds of threads (producers and consumers) wait on the same monitor, `notify()` can wake the wrong kind and everyone ends up sleeping: a lost wake-up. Default to `notifyAll()`, or use separate `Condition`s.

### Check-then-act on a concurrent map is not atomic

A `ConcurrentHashMap` makes *each call* thread-safe, not a sequence of calls:

```java
for (...) m.put("hits", m.get("hits") + 1);      // get, then put: race!
for (...) m.merge("hits", 1, Integer::sum);      // one atomic operation
```

```output
CHM get+put: 107080 (expected 400000)
CHM merge  : 400000
```

Use `merge`, `compute`, `putIfAbsent`, `computeIfAbsent`. We dig into this in the next topics.

### `Collections.synchronizedList`: compound operations and iteration

Each method is synchronized, but "if not contains then add" is two calls, and iterating while another thread (or even you) modifies it fails:

```java
List<Integer> sl = Collections.synchronizedList(new ArrayList<>(List.of(1, 2, 3)));
for (Integer x : sl) { if (x == 2) sl.add(99); }
```

```output
java.util.ConcurrentModificationException
```

To iterate safely, hold the list's own lock for the whole loop: `synchronized (sl) { for (...) {...} }`, or use `CopyOnWriteArrayList`.

### Always unlock in `finally`

```java
lock.lock();
doWork();          // ❌ if this throws, the lock is never released: everyone hangs
lock.unlock();
```

Write `lock.lock(); try { ... } finally { lock.unlock(); }`. Put `lock()` *outside* the `try` so that, if acquiring fails, you don't call `unlock()` on a lock you don't own. (`synchronized` does this for you.)

### `ThreadLocal` leaks in thread pools

Pool threads live as long as the application. If a task sets a `ThreadLocal` and never removes it, the value stays attached to that pooled thread: it leaks memory, and the *next* task that reuses the thread may read the previous user's data (a security bug).

```java
try {
    USER.set(currentUser);
    handle();
} finally {
    USER.remove();      // ✅ always clean up
}
```

In web containers, leaking values that hold references to your classes can also stop the classes from being unloaded on redeploy.

### `long` and `double` are not guaranteed atomic

The Java Language Specification (section 17.7) allows a JVM to write a non-volatile `long` or `double` as two separate 32-bit halves. A reader could see the high half of one write and the low half of another ("word tearing"). Modern 64-bit JVMs write them in one step in practice, so you will not reproduce it on your laptop, but the spec does not promise it. Declare such fields `volatile` (which *does* guarantee atomic reads and writes) or use atomics.

### `volatile` references protect the reference, not the object

```java
private volatile List<String> names = new ArrayList<>();
names.add("x");     // ❌ the ArrayList itself is not thread-safe
```

`volatile` only makes sure all threads see the latest *reference* stored in `names`.

### ABA problem with CAS

CAS asks "is the value still A?" If another thread changed it A to B and back to A, CAS succeeds even though things changed in between. For plain counters that is harmless. For lock-free linked structures it can corrupt data. `AtomicStampedReference` adds a version stamp to detect it.

### `synchronized` and virtual threads pinning (Java 21)

A virtual thread that blocks inside a `synchronized` block stays glued to its carrier OS thread. A handful of those can starve every other virtual thread. Use `ReentrantLock` (which the JVM can unmount) around blocking operations on Java 21.

### False sharing (brief)

CPUs cache memory in **cache lines** (usually 64 bytes). If two threads update two *different* variables that happen to sit on the same cache line, each write invalidates the other core's copy, and performance drops, even though no data is shared logically. This is why `LongAdder` pads its cells and why the JDK has an internal `@Contended` annotation. You almost never need to think about it, but it explains odd benchmark results.

### Memory visibility of `final` fields

An object whose fields are all `final` is safely visible to other threads even when published through a data race (as long as `this` did not leak from the constructor). That is the foundation of why immutable objects are "free" to share:

```java
// ❌ this escapes before the constructor finishes
Listener(Bus bus) { bus.register(this); this.name = "x"; }
```

Another thread might call into the half-built `Listener` and see `name == null`.

## Recap

- Shared mutable state plus threads leads to lost updates, stale reads and reordering. The three issues are atomicity, visibility and ordering.
- `synchronized` gives mutual exclusion and visibility. Use a private final lock object, small blocks, and the same lock for the same data.
- `volatile` gives visibility and ordering, never atomicity. `volatile x++` is still broken.
- Use `AtomicInteger` or `LongAdder` for counters. Use `merge`/`compute` on concurrent maps, not get-then-put.
- Use `ReentrantLock` for `tryLock`, timeouts, fairness and conditions; always unlock in `finally`.
- `wait()` goes in a `while` loop, inside `synchronized`. Prefer `notifyAll`.
- Avoid deadlock with consistent lock ordering or `tryLock` timeouts; diagnose with `jstack`.
- The best synchronization is none: immutable objects, thread confinement, `ThreadLocal` (with `remove()`).

## Check yourself

:::qa Four threads each run `count++` 250,000 times on a `volatile int count`. Will the result be 1,000,000?
No. `volatile` makes writes visible but `count++` is three steps (read, add, write), and threads interleave between them. Use `AtomicInteger.incrementAndGet()`, `LongAdder`, or a `synchronized` block.
:::

:::qa Why does this loop sometimes never end, and how do you fix it?
```java
static boolean running = true;
// worker: while (running) { }     main: running = false;
```
Without `volatile` (or another happens-before edge) the worker is allowed to keep a cached or JIT-hoisted value of `running`, so it may never see the update. Make the field `volatile`.
:::

:::qa Why must `wait()` be called inside a `while` loop and inside `synchronized`?
`wait()` requires the thread to own the object's monitor, otherwise `IllegalMonitorStateException`. A `while` loop is needed because of spurious wake-ups and because another thread may have changed the condition between the `notify` and your thread resuming; you must re-test the condition each time.
:::

:::qa Two threads need locks A and B. How do you avoid deadlock?
Always acquire locks in the same global order (for example by account id), or use `tryLock` with a timeout and back off and retry when it fails. Keep locked regions small and never call unknown ("alien") code while holding a lock.
:::

:::qa What is wrong with `synchronized (someInteger) { ... }` or `synchronized ("lock") { ... }`?
Boxed integers between -128 and 127 are shared cached objects and `Integer` is immutable (`count++` replaces the object), so threads may lock different objects or locks shared with unrelated code. String literals are interned JVM-wide, so any other class using `"lock"` shares your lock. Use a `private final Object lock = new Object()`.
:::
