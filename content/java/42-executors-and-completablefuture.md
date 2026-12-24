---
title: Executors & CompletableFuture
summary: Thread pools, Future, ThreadPoolExecutor tuning and composing async work with CompletableFuture, plus the traps.
level: advanced
---

## Why do we need this?

In the last topics we created threads by hand with `new Thread(...).start()`. That works for a demo. In a real server it hurts:

```java
// ❌ bad: one new thread per request
while (true) {
    Request r = queue.take();
    new Thread(() -> handle(r)).start();    // 10,000 requests -> 10,000 threads
}
```

- Creating an OS thread is slow, and every thread reserves memory. Ten thousand of them can crash the JVM.
- `Runnable.run()` returns nothing, so how do you get the answer back?
- How do you wait for three tasks, then combine their results? How do you handle one of them failing, or taking too long?
- Who shuts everything down in an orderly way?

A **thread pool** solves the first problem: a fixed crew of workers who take jobs from a waiting line and are reused again and again. `Future` and `CompletableFuture` solve the rest: they are "claim tickets" for a result that will arrive later, which you can chain, combine, and recover from.

:::why
Separate *what to run* (a task) from *how to run it* (a pool of reusable threads). You then get bounded resources, results from tasks, and the ability to compose asynchronous steps without writing thread code.
:::

## The idea in plain words

Think of a restaurant kitchen. Orders (tasks) arrive on a ticket rail (queue). A fixed number of cooks (pool threads) take tickets one by one. When all cooks are busy, tickets wait on the rail. If the rail is full too, the host turns customers away (rejection). When the shift ends, you either say "finish what you have" (`shutdown`) or "stop right now" (`shutdownNow`).

A `Future` is the **buzzer** the restaurant hands you: it will light up when the food is ready; you can check it, wait for it, or cancel the order.

`CompletableFuture` is a buzzer on steroids: you can say "when the pasta is ready, add sauce, and when *that* and the salad are both ready, serve the table", and register what to do if the kitchen burns the pasta.

```text
 submit(task) ──▶ [ queue ] ──▶ worker-1 ──▶ result ──▶ Future.get()
                    [ ][ ][ ]  ──▶ worker-2
                               ──▶ worker-3
```

## How it works

### The interfaces

| Type | Role |
|---|---|
| `Executor` | Tiny: `void execute(Runnable)`. "Run this somehow." |
| `ExecutorService` | Adds `submit`, `invokeAll`, `invokeAny`, lifecycle (`shutdown`...) |
| `ScheduledExecutorService` | Adds `schedule`, `scheduleAtFixedRate`, `scheduleWithFixedDelay` |
| `Runnable` | `void run()`, no result, no checked exceptions |
| `Callable<V>` | `V call() throws Exception`, returns a value |
| `Future<V>` | Handle to a result: `get`, `cancel`, `isDone`, `isCancelled` |

### Factory methods in `Executors`

| Method | Threads | Queue | Use for |
|---|---|---|---|
| `newFixedThreadPool(n)` | exactly `n` | unbounded | steady workloads (see OOM gotcha) |
| `newCachedThreadPool()` | 0 to unlimited, 60 s idle timeout | hand-off (none) | many short tasks (see runaway gotcha) |
| `newSingleThreadExecutor()` | 1 | unbounded | tasks that must run one at a time, in order |
| `newScheduledThreadPool(n)` | `n` | delay queue | delayed or periodic work |
| `newVirtualThreadPerTaskExecutor()` | 1 virtual thread per task | none | blocking IO on Java 21 |

```java
try (ExecutorService ex = Executors.newFixedThreadPool(3)) {
    Callable<Integer> c = () -> { Thread.sleep(200); return 42; };
    Future<Integer> f = ex.submit(c);
    System.out.println("done yet? " + f.isDone());
    System.out.println("result = " + f.get() + ", done? " + f.isDone());
}
```

```output
done yet? false
result = 42, done? true
```

`f.get()` **blocks** the calling thread until the task completes. Since Java 19 `ExecutorService` is `AutoCloseable`: `close()` calls `shutdown()` and waits for running and queued tasks to finish. That makes try-with-resources the tidiest pattern.

### Shutting down properly

| Call | What it does |
|---|---|
| `shutdown()` | Stop accepting new tasks; finish queued ones. Returns immediately. |
| `shutdownNow()` | Stop accepting, try to stop running tasks with `interrupt()`, and return the list of never-started tasks. |
| `awaitTermination(t, unit)` | Block until all tasks finished or the timeout passed. |
| `close()` (Java 19+) | `shutdown()` + wait; if interrupted, calls `shutdownNow()`. |

The classic pre-19 recipe:

```java
pool.shutdown();
if (!pool.awaitTermination(30, TimeUnit.SECONDS)) {
    pool.shutdownNow();                       // give up, interrupt stragglers
}
```

### `invokeAll` and `invokeAny`

```java
List<Callable<String>> tasks = List.of(
    () -> { Thread.sleep(300); return "slow"; },
    () -> { Thread.sleep(50);  return "fast"; });
System.out.println("invokeAny -> " + ex.invokeAny(tasks));       // first success; cancels the rest
for (Future<String> ff : ex.invokeAll(tasks)) System.out.println("invokeAll -> " + ff.get());
```

```output
invokeAny -> fast
invokeAll -> slow
invokeAll -> fast
```

`invokeAll` waits for **all** tasks and returns the futures in the same order as the input. `invokeAny` returns the result of the first task that succeeds.

### `ThreadPoolExecutor`: what the factories really build

```java
new ThreadPoolExecutor(
    2,                                  // corePoolSize: threads kept alive
    4,                                  // maximumPoolSize: upper limit
    60, TimeUnit.SECONDS,               // keepAlive for threads above core
    new ArrayBlockingQueue<>(100),      // work queue (bounded!)
    Executors.defaultThreadFactory(),   // names & creates threads
    new ThreadPoolExecutor.AbortPolicy());   // what to do when full
```

**How the pool decides**, step by step, for each new task:

```text
1. Fewer than `core` threads running?   -> start a new thread for this task.
2. Else, queue has room?                -> put the task in the queue.
3. Else, fewer than `max` threads?      -> start an extra thread.
4. Else                                 -> rejection policy.
```

Note the surprise: threads beyond the core count are only created **after the queue is full**. With an unbounded queue, step 3 is never reached and `max` is meaningless. We tested it with core 1, max 2, queue 1:

```output
task 1 accepted; pool=1 queue=0
task 2 accepted; pool=1 queue=1
task 3 accepted; pool=2 queue=1
task 4 REJECTED: Task Ex2$$Lambda/0x0000007001000a08@.. rejected from java.util.concurrent.ThreadPoolExecutor@..[Running, pool size = 2, active threads = 2, queued tasks = 1, completed tasks = 0]
```

Task 1 took the core thread; task 2 waited in the queue; task 3 forced an extra thread; task 4 found everything full.

| Rejection policy | Behaviour |
|---|---|
| `AbortPolicy` (default) | Throws `RejectedExecutionException` |
| `CallerRunsPolicy` | The submitting thread runs the task itself (natural back-pressure) |
| `DiscardPolicy` | Silently drops the new task |
| `DiscardOldestPolicy` | Drops the oldest queued task, retries the new one |

With `CallerRunsPolicy` (core 1, queue 1) our run showed the caller stepping in:

```output
task 1 ran on pool-2-thread-1
task 3 ran on main
task 2 ran on pool-2-thread-1
```

### Pool sizing rule of thumb

- **CPU-bound** work (parsing, maths): about `number of cores` (or cores + 1). More threads just fight over the CPU.
- **IO-bound** work (HTTP, database): more, because threads mostly wait. A common estimate is `cores * (1 + waitTime / computeTime)`. Measure it.
- Better for IO-heavy code on Java 21: virtual threads and a `Semaphore` to cap concurrency on the scarce resource.

`Runtime.getRuntime().availableProcessors()` gives the core count (container-aware).

### ForkJoinPool and the common pool

`ForkJoinPool` is a pool tuned for splitting work into small subtasks ("fork") and merging results ("join"), using **work stealing**: idle workers steal tasks from busy workers' queues. A shared instance, `ForkJoinPool.commonPool()`, backs `parallelStream()` and, by default, `CompletableFuture`'s `*Async` methods. On our machine its parallelism was 10 (cores minus one). Its threads are **daemon** threads.

### `CompletableFuture`

`CompletableFuture<T>` is a `Future` you can also *chain* (no blocking) and *complete by hand*.

```java
CompletableFuture<String> f =
    CompletableFuture.supplyAsync(() -> "42")          // run async, produce a value
        .thenApply(s -> Integer.parseInt(s))            // transform the value
        .thenApply(n -> n * 2)
        .thenApply(n -> "result=" + n);
System.out.println(f.get());
```

```output
result=84
```

| Method | Meaning |
|---|---|
| `supplyAsync(Supplier)` | Start async work that returns a value |
| `runAsync(Runnable)` | Start async work without a value |
| `thenApply(fn)` | Transform the result (like `map`) |
| `thenAccept(consumer)` | Consume the result, returns `CompletableFuture<Void>` |
| `thenRun(runnable)` | Run something after, ignoring the result |
| `thenCompose(fn)` | Chain a step that itself returns a `CompletableFuture` (like `flatMap`) |
| `thenCombine(other, fn)` | Wait for **two independent** futures, then merge |
| `allOf(...)` / `anyOf(...)` | Wait for all / the first of many |
| `exceptionally(fn)` | Recover from an error |
| `handle((v, ex) -> ...)` | Handle success *or* failure and return a new value |
| `whenComplete((v, ex) -> ...)` | Observe the outcome (does not change it) |
| `orTimeout`, `completeOnTimeout` | Java 9+: fail or default after a time limit |

**`thenCompose` vs `thenCombine`:**

```java
CompletableFuture<Integer> user = CompletableFuture.supplyAsync(() -> 7);

// dependent: the second call NEEDS the first result
CompletableFuture<String> composed =
    user.thenCompose(id -> CompletableFuture.supplyAsync(() -> "order-of-user-" + id));

// independent: run both in parallel, then merge
CompletableFuture<String> combined =
    user.thenCombine(CompletableFuture.supplyAsync(() -> "Bob"), (id, name) -> name + "#" + id);
```

```output
order-of-user-7 | Bob#7
```

If you used `thenApply` for the first case you would get a `CompletableFuture<CompletableFuture<String>>`, the same "nested box" problem as `map` vs `flatMap` in streams.

**`allOf` and `anyOf`:**

```java
List<CompletableFuture<Integer>> fs = IntStream.rangeClosed(1, 3)
    .mapToObj(i -> CompletableFuture.supplyAsync(() -> i * 10)).toList();
CompletableFuture.allOf(fs.toArray(new CompletableFuture[0])).join();
System.out.println(fs.stream().map(CompletableFuture::join).toList());
```

```output
[10, 20, 30]
```

**Error handling and timeouts:**

```java
bad.exceptionally(ex -> -1);                                    // recover with a default
bad.handle((v, ex) -> ex == null ? "ok " + v : "recovered");    // success or failure
slow.completeOnTimeout("default", 100, TimeUnit.MILLISECONDS);  // value instead of waiting
slow.orTimeout(100, TimeUnit.MILLISECONDS);                     // fails with TimeoutException
```

```output
exceptionally: -1
handle: recovered from bad input
completeOnTimeout: default
orTimeout -> TimeoutException
```

**Passing your own executor:** every `*Async` method has an overload that takes an `Executor`:

```java
CompletableFuture.supplyAsync(() -> callSlowService(), ioPool);
```

### Spring `@Async` (preview)

Spring wraps this whole idea behind an annotation: put `@Async` on a method of a bean, and calls run on an executor (`TaskExecutor`) and can return a `CompletableFuture`. We cover it in the Spring Boot topic on async and scheduling.

## Edge cases & gotchas

### Forgetting `shutdown()` keeps the JVM alive

```java
ExecutorService ex = Executors.newFixedThreadPool(2);   // no shutdown on purpose
ex.submit(() -> System.out.println("done work"));
System.out.println("main ends");
```

```output
main ends
done work
JVM still running after 3s
```

Pool threads are non-daemon, so the JVM waits for them forever. Always `shutdown()` (or use try-with-resources on Java 19+). In a Spring app the container shuts pools down for you, but plain `Executors` pools created by hand are your problem.

### `newFixedThreadPool` has an unbounded queue

`newFixedThreadPool(n)` and `newSingleThreadExecutor()` use a `LinkedBlockingQueue` with capacity `Integer.MAX_VALUE`. If producers are faster than workers, tasks pile up until you hit `OutOfMemoryError`, with no rejection and no warning before that. In production, build a `ThreadPoolExecutor` with a **bounded** queue and a rejection policy.

### `newCachedThreadPool` has unbounded threads

It creates a new thread whenever no idle one exists. A burst of 50,000 slow tasks means up to 50,000 threads, ending in `OutOfMemoryError: unable to create native thread`. It is fine for lots of tiny, fast tasks; dangerous for slow ones.

### `Future.get()` blocks and wraps exceptions

```java
Future<?> bad = ex.submit(() -> { throw new IllegalStateException("task failed"); });
try { bad.get(); }
catch (ExecutionException e) { System.out.println("cause=" + e.getCause()); }
```

```output
get -> java.util.concurrent.ExecutionException: java.lang.IllegalStateException: task failed | cause=java.lang.IllegalStateException: task failed
```

The real exception is inside `getCause()`. `get()` may also throw `InterruptedException` (restore the flag!) and, with a timeout version `get(10, MILLISECONDS)`, `TimeoutException`. Calling `get()` on a thread that must stay responsive (a UI thread, an event loop) freezes it.

### `submit` swallows exceptions; `execute` lets them escape

With `submit`, the exception is captured in the `Future`. If nobody calls `get()`, it vanishes silently: the output printed nothing for the failed task above. With `execute`, the exception reaches the thread's uncaught handler:

```java
ex.execute(() -> { throw new IllegalStateException("execute failed"); });
```

```output
Exception in thread "pool-1-thread-3" java.lang.IllegalStateException: execute failed
    at Ex1.lambda$main$2(Ex1.java:14)
    at java.base/java.util.concurrent.ThreadPoolExecutor.runWorker(ThreadPoolExecutor.java:1144)
    ...
```

:::warn Silent failures
Fire-and-forget `submit(...)` that throws is invisible. Either always check the `Future`, catch and log inside the task, or use `execute`.
:::

### `cancel(true)` interrupts only plain `Future` tasks

```java
Future<Integer> longF = ex.submit(() -> { Thread.sleep(2000); return 1; });
System.out.println("cancel(true) = " + longF.cancel(true));
longF.get();
```

```output
cancel(true) = true, isCancelled=true
get after cancel -> java.util.concurrent.CancellationException
```

For an executor `Future`, `cancel(true)` interrupts the running thread, and your task must respond to interruption. For a `CompletableFuture`, **`cancel` does not interrupt anything**: it only marks the future cancelled. The task body keeps running:

```output
cancelled=true
  task body kept running after cancel (not interrupted)
```

### `CompletableFuture` defaults to the common pool (do not block it)

`supplyAsync(() -> ...)` with no executor runs on `ForkJoinPool.commonPool()`, which has only about *cores - 1* threads (10 on our machine; on a 2-core container it can be as low as 1) and is shared with every `parallelStream()` in the JVM. Put slow blocking IO there and you starve everything else. **Pass your own executor** for blocking work:

```java
// ❌ bad: blocking JDBC call on the shared common pool
CompletableFuture.supplyAsync(() -> repo.findAll());
// ✅ good: dedicated pool (or virtual threads) for IO
CompletableFuture.supplyAsync(() -> repo.findAll(), ioExecutor);
```

### Thread-pool deadlock

A task that waits for another task submitted to the **same bounded pool** can deadlock: all workers are busy waiting, so the inner tasks never get a thread.

```java
ExecutorService ex = Executors.newFixedThreadPool(1);
Future<String> outer = ex.submit(() -> {
    Future<String> inner = ex.submit(() -> "inner");
    return inner.get();           // waits for a task that can never start
});
outer.get(1, TimeUnit.SECONDS);
```

```output
deadlocked: timed out
```

Fix: do not block inside pool tasks on other tasks of the same pool; use separate pools, `thenCompose`, or a bigger pool.

### `thenApply` vs `thenApplyAsync`: which thread?

`thenApply` runs the function on whichever thread completed the previous stage (or, if the future is already complete, on the *caller's* thread). `thenApplyAsync` always submits it to the executor. In one run all three stages happened on `ForkJoinPool.commonPool-worker-1`:

```output
supply on ForkJoinPool.commonPool-worker-1
thenApply on ForkJoinPool.commonPool-worker-1
thenApplyAsync on ForkJoinPool.commonPool-worker-1
```

The thread names can differ between runs, so never depend on them. Just know that a slow `thenApply` function can block the thread that completed the earlier stage, so for heavy work use `*Async` with your executor.

### `allOf` returns `Void`

`CompletableFuture.allOf(...)` gives you `CompletableFuture<Void>`: no results. Collect them yourself from the original futures after `allOf` completes, as shown above with `join()`. If one fails, the combined future completes exceptionally, but the others keep running.

### `join()` vs `get()` throw different exceptions

```output
join -> CompletionException cause=java.lang.IllegalArgumentException: bad input
get  -> ExecutionException cause=java.lang.IllegalArgumentException: bad input
```

`join()` throws the **unchecked** `CompletionException` (handy in lambdas and streams); `get()` throws the **checked** `ExecutionException` plus `InterruptedException`. In both, the real error is `getCause()`. Note also that inside `exceptionally`, the exception you receive is often wrapped: our demo printed `ex type in exceptionally: CompletionException`. Use `ex.getCause()` when you need the original.

### Placement of `exceptionally`

`exceptionally` only recovers from failures *upstream* of it.

```java
CompletableFuture.supplyAsync(() -> "a")
    .exceptionally(ex -> "fallback")                       // too early
    .thenApply(s -> { throw new RuntimeException("later failure"); })
    .join();
```

```output
exceptionally too early did NOT catch: later failure
```

Put `exceptionally` (or `handle`) at the end of the chain to catch everything before it.

### `ThreadLocal` / MDC context is lost across threads

A `ThreadLocal` value (current user, logging MDC with a request id, Spring's security and transaction context) belongs to the thread that set it. A task running on a pool thread sees `null`. You must copy it explicitly into the task, or use a wrapper (`TaskDecorator` in Spring) that captures and restores context. The reverse problem exists too: a pool thread can keep the *previous* task's values if nobody calls `remove()`.

### Rejected after shutdown

```java
p.shutdown();
p.execute(slow);
```

```output
after shutdown: RejectedExecutionException
```

Once `shutdown()` has been called, new submissions are rejected. Order your shutdown so producers stop first.

### Naming pool threads

Default names are `pool-1-thread-3`, which tells you nothing in a thread dump. Provide a `ThreadFactory`:

```java
AtomicInteger n = new AtomicInteger();
ExecutorService ex = Executors.newFixedThreadPool(4, r -> {
    Thread t = new Thread(r, "order-worker-" + n.incrementAndGet());
    t.setDaemon(false);
    return t;
});
```

### `scheduleAtFixedRate` stops forever if a run throws

```java
ScheduledExecutorService s = Executors.newScheduledThreadPool(1);
s.scheduleAtFixedRate(() -> {
    n[0]++; System.out.println("run " + n[0]);
    if (n[0] == 2) throw new RuntimeException("oops");
}, 0, 200, TimeUnit.MILLISECONDS);
Thread.sleep(1200);
```

```output
run 1
run 2
runs total = 2 (stopped silently after the exception)
```

An uncaught exception cancels all further runs, and nothing is logged (it is stored in the returned `ScheduledFuture`). Wrap the body in `try/catch (Throwable)` and log it. Also remember the difference: `scheduleAtFixedRate` measures from each *start* (can pile up if a run is slow), `scheduleWithFixedDelay` waits the delay after each run *finishes*.

:::edge
A periodic task that throws once is dead for the rest of the process. No stack trace, no retry. Always catch inside the task.
:::

## Recap

- Pools reuse threads, bound resources and queue work; `Callable`/`Future` bring results (and exceptions) back.
- Always shut pools down: `shutdown()` + `awaitTermination`, or try-with-resources on Java 19+.
- `ThreadPoolExecutor` order is core threads, then queue, then extra threads up to max, then rejection. An unbounded queue means `max` is never used.
- `newFixedThreadPool` can OOM through its queue; `newCachedThreadPool` can OOM through its threads. Prefer a hand-built bounded pool.
- `Future.get()` blocks and wraps errors in `ExecutionException`; `submit` hides exceptions unless you call `get()`.
- `CompletableFuture`: `thenApply` = map, `thenCompose` = flatMap, `thenCombine` = merge two; `allOf` gives no values; put `exceptionally` last; pass your own executor for blocking IO.
- `cancel` does not interrupt a `CompletableFuture`; thread-local context does not cross threads.
- A scheduled task that throws is silently cancelled.

## Check yourself

:::qa A pool has core=2, max=5, and an unbounded `LinkedBlockingQueue`. 100 slow tasks arrive. How many threads run?
Only 2. New threads beyond the core size are created only when the queue is full, and an unbounded queue never fills. The other 98 tasks wait in the queue, so `maximumPoolSize` is never used.
:::

:::qa What is the difference between `thenApply` and `thenCompose`?
`thenApply` takes a function returning a plain value (`T -> U`) and gives `CompletableFuture<U>`. `thenCompose` takes a function that itself returns a `CompletableFuture<U>` and flattens it, avoiding `CompletableFuture<CompletableFuture<U>>`. Use it when the next step is another async call.
:::

:::qa Your program prints its last line, but the JVM does not exit. You used `Executors.newFixedThreadPool(4)`. Why?
The pool's worker threads are non-daemon and alive, waiting for work. The JVM waits for them. Call `shutdown()`, or use try-with-resources (Java 19+).
:::

:::qa Why might `executor.submit(() -> { throw new RuntimeException("x"); })` print nothing?
`submit` wraps the task in a `FutureTask` that stores the exception. If nobody calls `get()`, the failure is never reported. `execute` would let the exception reach the thread's uncaught handler and print a stack trace.
:::

:::qa You call `cf.cancel(true)` on a `CompletableFuture` created with `supplyAsync` that is sleeping. Does the sleep get interrupted?
No. `CompletableFuture.cancel` just completes the future with `CancellationException`; it does not interrupt the thread running the task, so the body continues to completion. Use a flag or an interruptible `Future` from an `ExecutorService` if you need real cancellation.
:::
