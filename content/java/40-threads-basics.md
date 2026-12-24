---
title: Threads Basics
summary: Run work in parallel with threads, understand their lifecycle, interruption, daemon threads and Java 21 virtual threads.
level: intermediate
---

## Why do we need this?

Imagine a restaurant with exactly one person who takes orders, cooks, serves and washes dishes. While the pasta boils, nobody greets new customers. That is a program with a single flow of execution.

Real programs wait a lot. They wait for a database, for a network reply, for a disk. And a web server must serve hundreds of users *at the same time*. A desktop app must keep its window responsive while it downloads a file.

```java
// ❌ bad: one flow of execution. Every user waits for the previous one.
while (true) {
    Socket client = server.accept();   // wait for a customer
    handle(client);                    // 2 seconds of slow work...
}                                      // ...nobody else is served meanwhile
```

Modern computers also have many CPU cores. A single flow can only use one of them. The other cores sit idle.

A **thread** is an independent flow of execution inside your program. With threads, the "waiter" can take a new order while the "cook" is still boiling pasta.

:::why
Threads let one program do many things at once: stay responsive while waiting, serve many users, and use all CPU cores. The price is that you must now think about ordering, shared data and shutdown.
:::

## The idea in plain words

A **process** is a running program (your `java` command). It owns its own memory. A **thread** is a worker *inside* that process. All threads of one process share the same heap memory, but each thread has its own **stack** (its own call history and local variables).

Think of a process as a kitchen and threads as cooks. All cooks share the fridge (the heap). Each cook has their own cutting board and notepad (the stack).

```text
 Process (one JVM)
 +------------------------------------------------+
 |  Heap (shared by all threads: objects live here)|
 |                                                |
 |  main thread    worker-1       worker-2        |
 |  [stack]        [stack]        [stack]         |
 |  own locals     own locals     own locals      |
 +------------------------------------------------+
```

| | Process | Thread |
|---|---|---|
| Memory | Own, isolated | Shares heap with siblings |
| Cost to create | Heavy | Lighter (but still ~1 MB stack for platform threads) |
| Communication | Pipes, sockets | Just read/write shared objects (dangerous!) |
| Crash impact | Others unaffected | An uncaught error kills only that thread, but bad shared state hurts everyone |

Sharing is both the power and the danger of threads. The next topic (Synchronization) is all about handling that danger.

## How it works

### Creating a thread: three ways

**1. Extend `Thread`** (works, but usually not the best choice):

```java
class Task extends Thread {
    public void run() { System.out.println("Thread subclass: " + getName()); }
}
new Task().start();
```

**2. Implement `Runnable`** (the job is separate from the worker):

```java
class Job implements Runnable {
    public void run() { System.out.println("Runnable: " + Thread.currentThread().getName()); }
}
Job job = new Job();
new Thread(job, "t-a").start();
new Thread(job, "t-b").start();   // same job object, two threads
```

```output
Thread subclass: Thread-0
Runnable: t-a
Runnable: t-b
```

**3. A lambda** (since `Runnable` has one method, it is a functional interface):

```java
Thread t = new Thread(() -> System.out.println("hello from " + Thread.currentThread().getName()));
t.start();
```

:::tip Prefer Runnable over extending Thread
`Runnable` describes *what to do*. `Thread` describes *who does it*. Keeping them apart (composition) lets you run the same job on a plain thread, a thread pool, or a virtual thread. Extending `Thread` also burns your single inheritance slot.
:::

### `start()` vs `run()`

`start()` asks the JVM to create a new OS-level thread and then call `run()` *on that new thread*. Calling `run()` yourself is just a normal method call on the *current* thread.

```java
Thread t = new Thread(() -> System.out.println("running in: " + Thread.currentThread().getName()));
t.run();                       // plain method call
System.out.println("after run(), state = " + t.getState());
```

```output
running in: main
after run(), state = NEW
```

The thread never started: its state is still `NEW`, and the code ran in `main`.

### Thread lifecycle

```text
          start()                           run() finishes / throws
  NEW ───────────────▶ RUNNABLE ──────────────────────────────▶ TERMINATED
                        │   ▲
   waiting for a        │   │  lock acquired
   synchronized lock    ▼   │
                      BLOCKED
                        │   ▲
   wait(), join(),      │   │  notify / thread ends / unpark
   park() (no timeout)  ▼   │
                      WAITING
                        │   ▲
   sleep(ms), wait(ms), │   │  time is up / notified / interrupted
   join(ms)             ▼   │
                    TIMED_WAITING
```

| State | Meaning |
|---|---|
| `NEW` | Object created, `start()` not yet called |
| `RUNNABLE` | Running, or ready to run and waiting for a CPU (Java does not separate these two) |
| `BLOCKED` | Trying to enter a `synchronized` block that another thread holds |
| `WAITING` | Waiting forever for another thread (`wait()`, `join()`, `LockSupport.park()`) |
| `TIMED_WAITING` | Same, but with a timeout (`sleep(ms)`, `join(ms)`) |
| `TERMINATED` | `run()` finished (normally or with an exception) |

You can see these states for real with `getState()`:

```java
Thread t = new Thread(() -> { try { Thread.sleep(3000); } catch (InterruptedException e) {} });
t.start();
t.join(500);                                   // wait at most 500 ms for it
System.out.println(t.isAlive() + " " + t.getState());
```

```output
true TIMED_WAITING
```

In a longer experiment where one thread held a lock while sleeping, a second thread trying to enter the same `synchronized` block reported `BLOCKED`; a thread parked in `wait()` reported `WAITING`; and the sleeping lock holder reported `TIMED_WAITING`.

### `sleep`, `join`, and names

- `Thread.sleep(ms)` pauses the **current** thread. It throws the checked `InterruptedException`.
- `t.join()` makes the *calling* thread wait until `t` terminates. `t.join(ms)` waits at most `ms`.
- `Thread.currentThread()` returns the thread running this line. Every thread has a name (`Thread-0`, `Thread-1`, ... by default; `main` for the first). Give meaningful names; they make logs and thread dumps readable.

```java
Thread a = new Thread(() -> { for (int i = 0; i < 3; i++) System.out.println("A" + i); });
Thread b = new Thread(() -> { for (int i = 0; i < 3; i++) System.out.println("B" + i); });
a.start(); b.start();
System.out.println("main done");
```

Output **varies from run to run**. Three real runs:

```output
main done
A0
A1
A2
B0
B1
B2
```

```output
main done
B0
B1
B2
A0
A1
A2
```

Notice that "main done" does not even have to come last.

### Interruption: the polite "please stop"

Java cannot (safely) kill a thread from outside. Instead there is a **cooperative** protocol: you call `t.interrupt()`, which sets a flag on that thread. The thread must notice and finish up by itself.

- If the thread is blocked in `sleep`, `wait`, or `join`, it wakes up immediately with `InterruptedException` **and the flag is cleared**.
- If the thread is running normal code, the flag simply becomes `true`. The code checks `Thread.currentThread().isInterrupted()`.

```java
Thread worker = new Thread(() -> {
    try { Thread.sleep(5000); }
    catch (InterruptedException e) {
        System.out.println("caught, flag now = " + Thread.currentThread().isInterrupted());
        Thread.currentThread().interrupt();       // restore the flag
        System.out.println("restored, flag = " + Thread.currentThread().isInterrupted());
    }
});
worker.start();
Thread.sleep(100);
worker.interrupt();
```

```output
caught, flag now = false
restored, flag = true
```

For a busy loop, check the flag yourself:

```java
while (!Thread.currentThread().isInterrupted()) {
    // do a chunk of work
}
System.out.println("stopped cleanly");
```

### Daemon threads and JVM shutdown

The JVM exits when **all non-daemon threads** have finished. `main` is only one of them. A **daemon** thread is a background helper (like the garbage collector); the JVM does not wait for it.

```java
Thread d = new Thread(() -> {
    try { for (int i = 0; ; i++) { System.out.println("daemon tick " + i); Thread.sleep(100); } }
    finally { System.out.println("daemon finally (never printed)"); }
});
d.setDaemon(true);      // must be called BEFORE start()
d.start();
Thread.sleep(250);
System.out.println("main exits");
```

```output
daemon tick 0
daemon tick 1
daemon tick 2
main exits
```

When `main` ended, the JVM stopped and the daemon was killed mid-loop. Its `finally` never ran.

### Priorities

`setPriority(1..10)` exists, default is 5. It is only a **hint** to the OS scheduler. On many systems it does nothing. Never build correctness on it.

### Uncaught exceptions

An exception that escapes `run()` kills that thread only. Other threads, including the one that started it, carry on. By default the stack trace goes to `System.err`. You can install your own handler:

```java
Thread t2 = new Thread(() -> { throw new IllegalStateException("boom2"); }, "bad-2");
t2.setUncaughtExceptionHandler((th, ex) ->
    System.out.println("handler got " + ex.getMessage() + " from " + th.getName()));
t2.start();
```

```output
handler got boom2 from bad-2
```

You can also set a global default with `Thread.setDefaultUncaughtExceptionHandler(...)`.

### Virtual threads (Java 21)

A classic ("platform") thread maps 1:1 to an OS thread. That is expensive: roughly a megabyte of stack reserved, and the OS can handle only thousands. A **virtual thread** is a lightweight thread managed by the JVM. When it blocks (sleep, network, DB), the JVM unmounts it from its carrier OS thread so that carrier can run another virtual thread. You can have *millions*.

```java
Thread v = Thread.ofVirtual().name("virt-1").start(() ->
    System.out.println(Thread.currentThread() + " virtual=" + Thread.currentThread().isVirtual()));
v.join();

try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
    for (int i = 0; i < 10_000; i++) ex.submit(() -> { Thread.sleep(1000); return 1; });
}   // close() waits for all tasks
```

```output
VirtualThread[#20,virt-1]/runnable@ForkJoinPool-1-worker-1 virtual=true
10,000 sleeping tasks took ~1.037562041s (rounded)
```

Ten thousand tasks, each sleeping one second, finished in about one second in total. With 10,000 platform threads that would be heavy (and on some machines fail).

Virtual threads are perfect for code that spends its time *waiting* (web requests, DB calls). They do not make CPU-heavy code faster. Spring Boot 3.2+ can use them with `spring.threads.virtual.enabled=true`; we revisit this in the Spring Boot topics.

## Edge cases & gotchas

### Calling `run()` directly does not create a thread

Shown above: the output said `running in: main`. This is the number one beginner mistake. If you see work happening on the wrong thread, check you called `start()`.

### Starting a thread twice

```java
Thread t2 = new Thread(() -> System.out.println("hi"), "worker-1");
t2.start();
t2.join();
t2.start();   // second start
```

```output
second start -> java.lang.IllegalThreadStateException
```

(We wrapped the second `start()` in a `try/catch` to print that line; uncaught, it would crash the calling thread with that exception.) A `Thread` object is single-use. After it reaches `TERMINATED` you can never restart it. Create a new `Thread` (or use a thread pool, next topic).

### Main exits, but the JVM keeps running

```java
public static void main(String[] args) {
    new Thread(() -> { while (true) { /* work forever */ } }).start();
    System.out.println("main finished");
}   // JVM does NOT exit: a non-daemon thread is still alive
```

Beginners think "main ended so the program ended". Not true. Either make helper threads daemon (only if abrupt death is fine) or give them a clean stop signal. This is also why a forgotten thread pool keeps a Spring or console app from exiting.

### Daemon threads die abruptly

Daemon threads get no chance to run `finally` blocks, flush files or release resources when the JVM exits (see the demo above). Never use daemon threads for work that must complete, such as writing to a file or committing data. And `setDaemon(true)` after `start()` throws `IllegalThreadStateException`.

### Output order is nondeterministic

Thread scheduling belongs to the OS. Your three runs of the same program above printed different orders. Never write a test that depends on a particular interleaving, and never use `sleep()` to "make sure" thread A goes before B. Use `join`, latches or other coordination tools (next topics).

### `sleep` does not release locks

```java
static final Object LOCK = new Object();
// Thread A
synchronized (LOCK) { System.out.println("A has the lock, sleeping 1s"); Thread.sleep(1000); }
// Thread B (started 100 ms later)
synchronized (LOCK) { System.out.println("B got the lock after ..."); }
```

```output
A has the lock, sleeping 1s
B got the lock after 1000 ms
```

B had to wait for the whole sleep. `Object.wait()` is different: it **releases** the monitor while waiting. Sleeping while holding a lock is a classic performance bug.

### `InterruptedException` clears the flag: restore it

When the exception is thrown, the interrupted flag is reset to `false`. If you catch the exception and do nothing, nobody above you can ever learn that someone asked the thread to stop.

```java
// ❌ bad: swallowed. The stop request vanishes.
try { Thread.sleep(1000); } catch (InterruptedException e) { }

// ✅ good: restore the flag (or rethrow) so callers can react
try { Thread.sleep(1000); }
catch (InterruptedException e) {
    Thread.currentThread().interrupt();
    return;                       // and stop what you were doing
}
```

:::warn Never swallow InterruptedException
Either declare `throws InterruptedException` and let it propagate, or catch it, call `Thread.currentThread().interrupt()`, and wind down. Empty catch blocks make threads impossible to cancel, and thread pools cannot shut down.
:::

### Interrupt only works if the code cooperates

`interrupt()` on a thread doing `while (true) { n++; }` without checking the flag does nothing. It also does not stop a thread blocked on a plain `InputStream.read()` or waiting for a `synchronized` lock. Design long loops to check `isInterrupted()`.

### Thread priorities are hints

Setting `MAX_PRIORITY` (10) does not guarantee that thread runs first or more often. Behaviour differs per OS and JVM. Treat it as noise.

### Exceptions do not travel to the parent

```java
try {
    new Thread(() -> { throw new RuntimeException("x"); }).start();
} catch (Exception e) { System.out.println("never here"); }
System.out.println("main is fine, still running");
```

```output
main is fine, still running
Exception in thread "Thread-0" java.lang.RuntimeException: x
    at E1.lambda$main$3(E1.java:11)
    at java.base/java.lang.Thread.run(Thread.java:1583)
```

The `catch` in `main` can never see it. The exception happens on another call stack. Handle errors **inside** `run()`, set an uncaught-exception handler, or use `Callable` plus `Future` (next topic), which carries the exception back to you.

### `join` with a timeout

`join(ms)` returns after the time is up even if the thread is still running. It does **not** tell you which happened. Check `t.isAlive()` afterward (as we did earlier: `true TIMED_WAITING`). A plain `join()` with no timeout can hang forever if the other thread never finishes.

### Too many platform threads

Each platform thread reserves stack memory and an OS thread slot. Creating an unbounded number (for example one per incoming request) eventually fails:

```text
java.lang.OutOfMemoryError: unable to create native thread: possibly out of memory
or process/resource limits reached
```

(We did not run a thread bomb on this machine, so this is the standard JVM message.) The fix is to **bound** concurrency with a thread pool, or use virtual threads for blocking work.

### `Thread.stop()` is gone

`stop()`, `suspend()` and `resume()` were deprecated for years because they could leave objects half-updated and locks held. In Java 21, `stop()` throws `UnsupportedOperationException`. Use the interruption protocol or your own `volatile` flag.

### `Runnable` cannot return a value or throw checked exceptions

`run()` returns `void` and declares no checked exceptions:

```java
Runnable r = () -> { throw new Exception("checked"); };
```

```output
error: unreported exception Exception; must be caught or declared to be thrown
```

When you need a result or a checked exception, use `Callable<V>` (`V call() throws Exception`) with an executor. We cover this in *Executors & CompletableFuture*.

### ThreadLocal: a per-thread variable (preview)

`ThreadLocal<T>` gives each thread its own copy of a value. Frameworks use it to carry the "current user" or "current transaction" without passing it everywhere.

```java
static final ThreadLocal<String> USER = new ThreadLocal<>();
USER.set("alice");
Thread t = new Thread(() -> System.out.println("in worker: " + USER.get()));
t.start();
t.join();
System.out.println("in main: " + USER.get());
```

```output
in worker: null
in main: alice
```

A new thread does **not** see the parent's value. In thread pools, always call `remove()` when done, or values leak to the next task. More in the Synchronization topic.

### Virtual threads: do not pool them

A platform thread is expensive, so we pool and reuse it. A virtual thread is cheap, so create **one per task** and let it die. Pooling virtual threads (for example `newFixedThreadPool` with a virtual factory) just reintroduces a bottleneck. To limit *concurrent access to a resource* (a DB, say) use a `Semaphore`, not a pool size.

### Virtual threads and `synchronized` pinning (Java 21)

In Java 21, if a virtual thread blocks while inside a `synchronized` block, it is **pinned**: it cannot unmount, and it holds its carrier OS thread hostage. With few carriers (by default as many as CPU cores), a lot of pinned threads can freeze throughput. Prefer `ReentrantLock` around blocking calls when you target Java 21. (Later Java versions reduced this limitation.) You can spot it with `-Djdk.tracePinnedThreads=full`.

:::edge
`Thread.sleep()` inside `synchronized` is bad on any thread: it holds the lock. On a virtual thread in Java 21 it additionally pins the carrier. Two problems for the price of one.
:::

### Thread vs Runnable: the composition benefit

Because `Runnable` is separate from `Thread`, one `Job` object can be run by many threads (as `t-a` and `t-b` did), submitted to a pool, or tested directly with `job.run()` in a unit test. A class that `extends Thread` is welded to being a thread.

## Recap

- A thread is an independent flow of execution; threads share the heap but have their own stack.
- `start()` creates a new thread and runs `run()` on it. Calling `run()` yourself just runs in the current thread. A thread can be started only once.
- Lifecycle states: `NEW`, `RUNNABLE`, `BLOCKED`, `WAITING`, `TIMED_WAITING`, `TERMINATED`.
- Stop threads cooperatively with `interrupt()`. Never swallow `InterruptedException`; rethrow or restore the flag.
- The JVM waits for non-daemon threads; daemon threads are killed without cleanup.
- Output order, priorities and timing are not guaranteed. Exceptions do not propagate to the starter thread.
- `sleep()` keeps locks; `wait()` releases them.
- Java 21 virtual threads make blocking code scale: one per task, never pooled, avoid blocking inside `synchronized`.

## Check yourself

:::qa What does this print, and is the output guaranteed?
```java
Thread t = new Thread(() -> System.out.println(Thread.currentThread().getName()));
t.run();
```
It prints `main`, and yes it is guaranteed. `run()` is an ordinary method call, so no new thread exists. With `t.start()` it would print `Thread-0` (the default name).
:::

:::qa A thread is sleeping and another thread calls `interrupt()` on it. What happens to the interrupted flag?
The sleeping thread wakes up with `InterruptedException`, and the flag is **cleared** (`false`). If you catch the exception you should call `Thread.currentThread().interrupt()` to restore it, or rethrow, so callers know a stop was requested.
:::

:::qa `main` starts a non-daemon thread with an infinite loop and then returns. Does the program end?
No. The JVM exits only when all non-daemon threads have finished. If the thread were marked daemon (before `start()`), the JVM would exit when `main` ended and kill it abruptly.
:::

:::qa Why does this not catch the exception?
```java
try { new Thread(() -> { throw new RuntimeException("x"); }).start(); }
catch (RuntimeException e) { System.out.println("caught"); }
```
The lambda runs on a different thread with its own call stack, later. `start()` returns normally, so the `catch` is never triggered. The exception goes to the thread's uncaught-exception handler (default: prints the stack trace). Handle it inside the task or set a handler.
:::

:::qa Why should you not put virtual threads in a fixed-size pool?
Virtual threads are cheap, so there is no benefit in reusing them. Pooling just limits concurrency artificially. Create one per task (for example `Executors.newVirtualThreadPerTaskExecutor()`) and use a `Semaphore` if you need to limit access to a scarce resource.
:::
