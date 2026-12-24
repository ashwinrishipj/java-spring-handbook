---
title: Async Methods & Scheduling
summary: Run slow work in the background with @Async and run jobs on a timer with @Scheduled, and avoid the traps around threads and proxies.
level: intermediate
---

## Why do we need this?

Two everyday problems:

**1. Slow work blocks the user.** A customer clicks "Place order". Your code saves the order (20 ms), generates a PDF invoice (2 s), and emails it (1.5 s). The customer stares at a spinner for four seconds, although only the first step affects the answer they need.

```java
@PostMapping("/orders")
public Order place(@RequestBody OrderRequest req) {
    Order o = orders.save(req);
    invoices.generatePdf(o);       // 2 s, the user waits
    mailer.sendInvoice(o);         // 1.5 s, the user waits
    return o;
}
```

**2. Some work has no user at all.** Delete expired sessions every night. Send a report every Monday at 9. Poll a partner system every 30 seconds. Nobody clicks anything; the app itself must remember to do it.

You could create `new Thread(...)` and `Timer` objects by hand, but then you own pool sizing, error handling, shutdown and testing. Spring gives you two annotations that wrap all of that:

- `@Async`: "run this method on another thread, and return immediately."
- `@Scheduled`: "run this method on a timer."

:::why
`@Async` keeps slow side-work off the caller's thread, and `@Scheduled` lets the app run its own recurring jobs, without you managing threads by hand.
:::

## The idea in plain words

Picture a restaurant. A waiter (the request thread) takes your order. If the waiter also cooked, washed the dishes and mopped the floor, every customer would wait. Instead the waiter writes a ticket and hands it to the kitchen (a **thread pool**), then goes back to the next table. That is `@Async`.

`@Scheduled` is the kitchen's wall clock: "at 2:00 every night, somebody wipes the grill." You don't remember it, the clock does.

Both rely on:

- an **executor** (a pool of worker threads), and
- the **proxy** trick from the AOP topic: Spring wraps your bean, and when you call the annotated method the proxy hands the work to the pool instead of running it right there.

```text
caller thread                     worker thread (pool)
     │  service.sendEmail()              
     ├──► [proxy] ──submit task──────────► runs the real sendEmail()
     │◄── returns immediately
```

Scheduling doesn't use a proxy at all: Spring registers the method with a scheduler at startup and the scheduler calls it on time.

## How it works

### Turning `@Async` on

```java title="AsyncConfig.java"
@Configuration
@EnableAsync
public class AsyncConfig { }
```

```java title="InvoiceService.java"
@Service
public class InvoiceService {

    @Async
    public void sendInvoice(Order order) {              // void: fire and forget
        // runs on a pool thread
    }

    @Async
    public CompletableFuture<byte[]> generatePdf(Order order) {
        byte[] pdf = render(order);
        return CompletableFuture.completedFuture(pdf);  // Spring completes the future for the caller
    }
}
```

The allowed return types are `void`, `Future<T>` and `CompletableFuture<T>`. The caller gets control back at once and can combine results:

```java
CompletableFuture<byte[]> f = invoices.generatePdf(order);
// ... do other things ...
byte[] pdf = f.join();            // wait only when you really need it
```

(`CompletableFuture` itself is covered in the Core Java *Executors and CompletableFuture* topic.)

### The executor behind it

Spring Boot auto-configures a `ThreadPoolTaskExecutor` bean named `applicationTaskExecutor`, which `@Async` uses by default. Its settings are plain properties:

```yaml title="application.yml"
spring:
  task:
    execution:
      thread-name-prefix: async-
      pool:
        core-size: 4
        max-size: 16
        queue-capacity: 100
        keep-alive: 60s
      shutdown:
        await-termination: true
        await-termination-period: 30s
```

Or define your own executor bean. A named one for one purpose is a great habit, because a slow mail server can then never use up the threads needed for PDFs:

```java title="AsyncConfig.java"
@Configuration
@EnableAsync
public class AsyncConfig {

    @Bean("mailExecutor")
    public ThreadPoolTaskExecutor mailExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(2);
        ex.setMaxPoolSize(4);
        ex.setQueueCapacity(50);
        ex.setThreadNamePrefix("mail-");
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.CallerRunsPolicy());
        ex.setWaitForTasksToCompleteOnShutdown(true);
        ex.setAwaitTerminationSeconds(30);
        return ex;                      // Spring calls initialize() for you
    }
}
```

```java
@Async("mailExecutor")                  // pick this pool by bean name
public void sendInvoice(Order order) { }
```

How the pool grows (a classic interview question): new tasks first go to **core** threads. When all core threads are busy, tasks wait in the **queue**. Only when the queue is full does the pool add threads up to **max**. When both are full, the **rejection policy** decides what happens.

### Handling errors in `void` async methods

A `void` method has no way to return an exception, so Spring routes it to an `AsyncUncaughtExceptionHandler`. Configure it through `AsyncConfigurer`:

```java title="AsyncConfig.java"
@Configuration
@EnableAsync
public class AsyncConfig implements AsyncConfigurer {

    @Override
    public AsyncUncaughtExceptionHandler getAsyncUncaughtExceptionHandler() {
        return (ex, method, params) ->
            log.error("Async method {} failed with args {}", method.getName(),
                      Arrays.toString(params), ex);
    }
}
```

For `CompletableFuture` methods the exception completes the future exceptionally, so the *caller* handles it with `exceptionally(...)` or `handle(...)`.

### Virtual threads (Java 21, Boot 3.2+)

```yaml
spring:
  threads:
    virtual:
      enabled: true
```

With this, Boot runs `@Async` tasks (and Tomcat requests) on cheap virtual threads. Pool settings like `core-size` stop mattering for those executors. It suits blocking I/O work; it does nothing for CPU-bound jobs.

### Scheduling

```java title="SchedulingConfig.java"
@Configuration
@EnableScheduling
public class SchedulingConfig { }
```

```java title="Jobs.java"
@Component
public class Jobs {

    @Scheduled(fixedRate = 30_000)                  // every 30 s, measured start to start
    public void poll() { }

    @Scheduled(fixedDelay = 10_000, initialDelay = 5_000)
    public void sync() { }                          // 10 s after the previous run ENDS

    @Scheduled(cron = "0 0 2 * * *")                // every day at 02:00:00
    public void nightlyCleanup() { }

    @Scheduled(cron = "0 0 9 * * MON-FRI", zone = "Europe/Berlin")
    public void weekdayReport() { }

    @Scheduled(fixedDelayString = "${jobs.sync.delay:PT30S}")   // from properties
    public void configurable() { }
}
```

| Option | Meaning |
|---|---|
| `fixedRate` | start a new run every N ms, counted from the **start** of the last |
| `fixedDelay` | wait N ms after the last run **finishes** |
| `initialDelay` | wait before the very first run |
| `cron` | calendar-based schedule |
| `zone` | time zone for the cron expression |

The `...String` variants (`fixedRateString`, `fixedDelayString`, `initialDelayString`) accept `${...}` placeholders and Duration text such as `PT30S` (30 seconds), `PT5M`, or plain milliseconds.

### Cron syntax in Spring: six fields

```text
┌──────── second        (0-59)
│ ┌────── minute        (0-59)
│ │ ┌──── hour          (0-23)
│ │ │ ┌── day of month  (1-31)
│ │ │ │ ┌ month         (1-12 or JAN-DEC)
│ │ │ │ │ ┌ day of week (0-7 or MON-SUN; 0 and 7 are Sunday)
* * * * * *
```

| Expression | Runs |
|---|---|
| `0 * * * * *` | every minute, at second 0 |
| `0 */5 * * * *` | every 5 minutes |
| `0 0 * * * *` | every hour on the hour |
| `0 30 8 * * MON-FRI` | 08:30 on weekdays |
| `0 0 0 1 * *` | midnight on the 1st of each month |
| `0 0 0 L * *` | midnight on the last day of each month |
| `@daily`, `@hourly` | macros for the common cases |
| `-` | job disabled (handy for `cron = "${job.cron:-}"`) |

### The task scheduler

Boot auto-configures a `ThreadPoolTaskScheduler` when scheduling is enabled. Tune it with `spring.task.scheduling.pool.size` (default **1**) and `spring.task.scheduling.thread-name-prefix`. For full control, implement `SchedulingConfigurer`:

```java
@Configuration
@EnableScheduling
public class SchedulingConfig implements SchedulingConfigurer {
    @Override
    public void configureTasks(ScheduledTaskRegistrar registrar) {
        ThreadPoolTaskScheduler s = new ThreadPoolTaskScheduler();
        s.setPoolSize(5);
        s.setThreadNamePrefix("sched-");
        s.initialize();
        registrar.setTaskScheduler(s);
    }
}
```

You can also inject `TaskScheduler` and schedule things at runtime: `scheduler.schedule(task, Instant.now().plusSeconds(60))`.

## Edge cases & gotchas

### `@Async` on a self-invoked method does nothing

```java
@Service
public class ReportService {
    public void run() {
        buildReport();            // ❌ this.buildReport(): no proxy, runs synchronously
    }
    @Async
    public void buildReport() { }
}
```

`@Async` works through a proxy. A call from the same class never reaches it (the AOP topic explains why). Move the method to another bean. The same applies to `private` methods and to `final` methods, and to objects created with `new`.

### Forgetting `@EnableAsync` (or `@EnableScheduling`)

Without it there is **no error**. `@Async` methods simply run on the caller's thread, and `@Scheduled` methods never run. If a job "does nothing", check the enabling annotation first. Print `Thread.currentThread().getName()` inside the method to see which thread executes it.

### `@Async` with the wrong return type returns `null`

```java
@Async
public String slowName() { return "Ana"; }     // ❌ returns null to the caller!
```

Because the real work happens later on another thread, Spring can't give you the `String` now. It returns `null`. Use `CompletableFuture<String>` and return `CompletableFuture.completedFuture("Ana")`.

### Exceptions in `void` async methods disappear

Without a handler, the default one only logs `Unexpected exception occurred invoking async method: ...` and the caller never knows. Configure an `AsyncUncaughtExceptionHandler` (above), or prefer `CompletableFuture` and handle failures explicitly. Never rely on a caller's `try/catch`: the call has already returned.

### The pool: default executor behaviour and an unbounded queue

Old Spring (before Boot 2.1) used `SimpleAsyncTaskExecutor`, which creates a **new thread per task**. Modern Boot gives you a pool, but its defaults are `core-size: 8`, `max-size: Integer.MAX_VALUE` and an **unbounded queue**. Because the pool only grows when the queue is full, an unbounded queue means:

- `max-size` is **never used** (the pool stays at 8 threads),
- a burst of 1,000,000 tasks piles up in memory and can cause `OutOfMemoryError`.

Always set a bounded `queue-capacity`, and choose a rejection policy.

If you define two `Executor` beans and none is named `taskExecutor`, Spring can't pick one. It logs `No unique bean of type TaskExecutor` and silently falls back to `SimpleAsyncTaskExecutor` (thread per task). Name your executors and refer to them in `@Async("name")`, or implement `AsyncConfigurer.getAsyncExecutor()`.

### Rejection: what if both queue and threads are full?

The default policy is `AbortPolicy`, which throws `TaskRejectedException: Executor [...] did not accept task: ...` into the caller. Alternatives: `CallerRunsPolicy` (the caller runs the task itself, which naturally slows producers down: a simple back-pressure), `DiscardPolicy` (drop silently, dangerous) and `DiscardOldestPolicy`.

### Context does not follow the task to the worker thread

The pool thread has its own empty `ThreadLocal`s. So inside an `@Async` method:

- `SecurityContextHolder.getContext()` is empty (the user appears anonymous),
- MDC log fields such as `requestId` are missing,
- request-scoped beans fail with `IllegalStateException: No thread-bound request found: Are you referring to request attributes outside of an actual web request...`,
- the caller's `@Transactional` is **not** shared; the async method has its own (or no) transaction.

Copy what you need with a `TaskDecorator`, or wrap the executor for security:

```java
ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
ex.setTaskDecorator(runnable -> {
    Map<String, String> mdc = MDC.getCopyOfContextMap();       // captured on the caller
    return () -> {
        if (mdc != null) MDC.setContextMap(mdc);               // applied on the worker
        try { runnable.run(); } finally { MDC.clear(); }
    };
});
// for Spring Security:
Executor secured = new DelegatingSecurityContextAsyncTaskExecutor(ex);
```

The commit-race version of this bug is the nastiest: you call an `@Async` method *inside* a transaction, and the worker queries the DB for the row you just saved, which isn't committed yet, and gets nothing. Trigger the async work **after commit**, for example with `@TransactionalEventListener` (see the Events topic).

### A long `@Scheduled` job blocks every other job

With the default scheduler pool size of **1**, all scheduled methods share one thread. If `nightlyCleanup` takes 20 minutes, the 30-second `poll` job is late for 20 minutes. Increase `spring.task.scheduling.pool.size`, or hand long jobs to an executor (`@Async` on the scheduled method, see below).

### `fixedRate` vs `fixedDelay`: overlap and drift

```text
fixedRate=10s, job takes 4 s:   |--4--|......|--4--|......        (starts every 10 s)
fixedDelay=10s, job takes 4 s:  |--4--|..10..|--4--|..10..        (14 s between starts)
fixedRate=10s, job takes 15 s:  |------15------|------15------    (late, never concurrent)
```

For the *same* method, Spring will not start run N+1 while run N is still going, even with `fixedRate`: the next one starts late instead. That changes if you add `@Async` to a scheduled method: then every tick hands the work to the pool, and slow runs **overlap**. Use `fixedDelay` when overlap would be harmful.

### `@Scheduled` method signature rules

The method must take **no arguments**; otherwise startup fails with `Encountered invalid @Scheduled method 'x': Only no-arg methods may be annotated with @Scheduled`. The return value is ignored, so use `void`. An exception thrown by a repeating job is logged (`Unexpected error occurred in scheduled task`) and the schedule **continues**; it isn't cancelled.

### Cron traps

- **5 fields vs 6**: Unix cron has five fields (no seconds). Pasting `0 2 * * *` into Spring fails with `Cron expression must consist of 6 fields (found 5 in "0 2 * * *")`. Add the seconds field in front.
- **Day-of-month + day-of-week**: in Unix cron, giving both means "either". In Spring both must match. `0 0 9 13 * FRI` runs only when the 13th is a Friday.
- **`*/5` vs `0/5`**: both mean "every five", counted from the start of the range.
- **Time zones**: with no `zone`, the server's default zone is used. Move the app from a UTC cloud host to your laptop and "02:00" changes meaning.
- **DST**: on the "spring forward" night a job at 02:30 doesn't have a 02:30 that day, so it may be skipped or shifted; on "fall back" nights an hour occurs twice. For anything important, schedule in UTC or avoid 01:00-03:00 local times.

### Many app instances run the job many times

`@Scheduled` knows only its own JVM. Deploy three instances and the nightly e-mail goes out three times. Options:

- **ShedLock**: a small library that uses a shared DB/Redis row as a lock, so only one instance runs each job (`@SchedulerLock(name = "nightly", lockAtMostFor = "10m")`).
- **Quartz** with a JDBC job store: a real clustered scheduler.
- Move the job out of the app: a Kubernetes `CronJob`, or a single dedicated "scheduler" instance.

### Restarts miss runs

Nothing is persisted. If the app is down at 02:00, the 02:00 run is not made up at startup. If you need "catch up", store the last-run time in a DB and check it at start, or use Quartz with misfire handling.

### Graceful shutdown

On shutdown, tasks still in the queue are discarded and running ones are interrupted unless you ask otherwise:

```java
ex.setWaitForTasksToCompleteOnShutdown(true);
ex.setAwaitTerminationSeconds(30);
```

(With Boot properties: `spring.task.execution.shutdown.await-termination=true` and `...await-termination-period=30s`; scheduling has the same pair under `spring.task.scheduling.shutdown`.)

### `@Scheduled` on prototype and lazy beans

The scheduling post-processor registers a schedule for *each bean instance it sees*. A `@Lazy` bean that nobody uses is never created, so its job **never starts**. A `prototype` bean registers a new schedule for every instance created, so you get duplicates. Keep scheduled methods in plain singleton beans.

### Combining `@Scheduled` and `@Async`

```java
@Scheduled(fixedRate = 60_000)
@Async("jobExecutor")
public void heavyJob() { }
```

This is legal and useful: the scheduler thread only hands the job off, so a slow job can't block other schedules. But runs can now overlap, and the job's own `@Async` method must not be called from inside the same class by other code.

### Testing

Don't wait with `Thread.sleep`. Use Awaitility:

```java
@Test
void jobRuns() {
    service.runAsync();
    await().atMost(Duration.ofSeconds(5))
           .untilAsserted(() -> assertThat(repo.count()).isEqualTo(1));
}
```

For scheduled jobs, either call the method directly in a unit test, or switch scheduling off in tests (put `@EnableScheduling` on a config class guarded by `@ConditionalOnProperty("app.scheduling.enabled")` and set it to `false`).

:::interview
"If `core-size` is 8, `max-size` is 20 and the queue holds 100, when does the 9th thread start?" Not when the 9th task arrives: the task goes into the queue. A 9th thread starts only after the queue is full (the 109th waiting task).
:::

## Recap

- `@Async` runs a method on a pool thread; it needs `@EnableAsync`, a public method called **from another bean**, and a return type of `void`, `Future` or `CompletableFuture`.
- Configure the pool (core, max, bounded queue, name prefix, rejection policy, shutdown) instead of relying on defaults, or use virtual threads.
- Errors in `void` async methods vanish unless you set an `AsyncUncaughtExceptionHandler`.
- Security context, MDC, request scope and transactions do not follow tasks to other threads; use a `TaskDecorator` or delegating executors.
- `@Scheduled` offers `fixedRate`, `fixedDelay`, `initialDelay` and Spring's six-field `cron`; the default scheduler has just one thread.
- Time zones, DST, restarts and multiple instances all affect scheduled jobs; use ShedLock or Quartz for clusters.
- Test with Awaitility, not `sleep`.

## Check yourself

:::qa You call `this.send()` where `send()` is `@Async` in the same class. What thread runs it?
The caller's thread. `@Async` is applied by a proxy, and `this.send()` bypasses the proxy, so it runs synchronously. Move `send()` into another bean.
:::

:::qa A pool has core 2, max 4, queue 10. Five tasks arrive while all threads are busy. How many threads exist?
Two. The five tasks wait in the queue (capacity 10). More threads are created only after the queue is full.
:::

:::qa What is the difference between `fixedRate = 5000` and `fixedDelay = 5000`?
`fixedRate` counts 5 seconds between the **starts** of runs; `fixedDelay` waits 5 seconds after each run **ends**. With a 3-second job, fixedRate starts every 5 s, fixedDelay every 8 s.
:::

:::qa You deploy the same app on three servers, and your nightly e-mail goes out three times. Why, and what can you do?
Each instance has its own scheduler and nothing coordinates them. Use ShedLock or Quartz (clustered) so only one instance runs the job, or run the job from a single place such as a Kubernetes CronJob.
:::

:::qa Why does `@Scheduled(cron = "0 2 * * *")` fail on startup?
Spring cron needs six fields (seconds first). Unix cron has five. Use `0 0 2 * * *` for "02:00 every day".
:::
