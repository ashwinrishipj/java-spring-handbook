---
title: Performance & Virtual Threads
summary: Measure before tuning, find the real bottleneck, and use Java 21 virtual threads, caching, pooling and JVM settings the right way.
level: advanced
---

## Why do we need this?

Someone walks in and says: "The app is slow." That sentence is not actionable. Slow *how*? Every request, or only one endpoint? Always, or only at 9 a.m.? Is the time spent in your Java code, in the database, in another service, in garbage collection, or waiting in a queue?

Without measuring, people guess, and guessing is expensive:

```java
// ❌ bad: "let's add more threads, that should help" (no measurement at all)
server.tomcat.threads.max=2000
```

The team raises the thread limit, the database (which was the real bottleneck) is now hit by 2,000 concurrent queries instead of 200, and the app gets *slower*. Or someone rewrites a loop to shave off 2 milliseconds from a request that spends 800 milliseconds waiting for a SQL query that is missing an index.

Performance work is a **detective job**, not a guessing game: measure, find where the time goes, change *one* thing, measure again. Java 21 also gave us a new tool, **virtual threads**, that makes handling lots of concurrent waiting requests cheap, but only if you understand what it does and does not fix.

:::why
Performance tuning is about finding the single biggest bottleneck with real measurements and fixing that, and virtual threads are one tool that helps with exactly one kind of problem: too many threads blocked waiting on I/O.
:::

## The idea in plain words

Picture a **restaurant**. Waiters are threads, orders are requests, the kitchen is your database.

- **Latency** is how long one customer waits from ordering to eating.
- **Throughput** is how many customers you serve per hour.
- If every waiter stands at the kitchen window waiting for his dish (blocking I/O), you need many waiters, and each waiter costs salary and takes space (a platform thread uses roughly 1 MB of stack and is scheduled by the OS).
- **Little's Law** says: *concurrent requests in the system = arrival rate x time each takes*. If 1,000 customers per second arrive and each takes 0.2 s, about 200 are inside at any moment. With only 200 waiters, you are maxed out. Slower kitchen means more waiters needed, or a queue forms at the door.

**Virtual threads** are like waiters who can put a customer's order "on hold" while the dish is cooking and go serve someone else, at nearly zero cost per waiter. The kitchen is still the same speed though. If the kitchen is the problem, a million waiters only make a bigger mob at the window.

```text
 request -> [web threads] -> [service code] -> [DB pool] -> [database]
                 ^                                  ^
          limit #1: threads                  limit #2: connections
                  (the real bottleneck is usually the slowest, narrowest box)
```

## How it works

### Step 1: Measure properly

**Averages lie.** Suppose 99 requests take 100 ms and 1 takes 10 seconds. The average is about 200 ms, which sounds fine, but one user in a hundred waits ten seconds. Use **percentiles**:

| Metric | Meaning |
|---|---|
| p50 (median) | Half of requests are faster than this |
| p95 | 95% are faster; 1 in 20 is slower |
| p99 | 1 in 100 is slower: your "tail" |
| Throughput | Requests per second you can sustain |
| Error rate | Failures and timeouts per second |

Turn on percentile histograms in Micrometer (see the Actuator topic):

```yaml
management:
  metrics:
    distribution:
      percentiles-histogram:
        http.server.requests: true
      percentiles:
        http.server.requests: 0.5, 0.95, 0.99
```

Then look at `http.server.requests` per endpoint. Tools for different questions:

| Question | Tool |
|---|---|
| Which endpoint is slow? | Actuator + Micrometer metrics, Grafana |
| Where in the JVM does time go? | JFR (Java Flight Recorder), async-profiler, VisualVM |
| Is a query slow? | `EXPLAIN ANALYZE`, slow query log, `spring.jpa.show-sql` with care |
| How much load can we handle? | k6, Gatling, JMeter, `wrk`, `ab` (ApacheBench) |
| Is GC the problem? | GC logs (`-Xlog:gc`), JFR |

Start a Flight Recording on a running app with no restart:

```bash
jcmd <pid> JFR.start duration=60s filename=/tmp/app.jfr
```

Open the file in JDK Mission Control to see hot methods, allocations, locks and GC pauses. A simple load test with k6:

```text title="load.js"
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    steady: {
      executor: 'constant-arrival-rate',   // fixed arrival rate, not fixed users
      rate: 200, timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 100, maxVUs: 500,
    },
  },
  thresholds: { http_req_duration: ['p(95)<300', 'p(99)<800'] },
};

export default function () {
  const res = http.get('http://localhost:8080/api/books?size=20');
  check(res, { 'status 200': (r) => r.status === 200 });
}
```

### Where the time usually goes

In most Spring Boot apps, look in this order (most common first):

1. **Database**: N+1 queries, missing indexes, huge result sets, too-long transactions (see the N+1 topic).
2. **Remote calls**: slow downstream services, calls in a loop, no timeouts.
3. **Serialization**: giant JSON, entities with lazy graphs.
4. **GC and memory**: too many allocations, heap too small.
5. **CPU in your code**: rarely the first culprit.

### The thread-per-request model

By default, Spring MVC on Tomcat uses **one thread per request**. The thread stays with your request for its whole life, including while it *waits* on the database. Tomcat's knobs:

```yaml
server:
  tomcat:
    threads:
      max: 200            # worker threads (default 200)
      min-spare: 10
    accept-count: 100     # queue of waiting connections when all threads are busy
    max-connections: 8192 # sockets Tomcat will keep open
```

If 200 threads are all waiting on a slow database, request 201 waits in the accept queue, and after that new connections are refused. That is the ceiling virtual threads aim to lift.

### Virtual threads (Java 21, Boot 3.2+)

A **virtual thread** is a lightweight thread managed by the JVM, not the OS. You can create millions. When it blocks on I/O (a JDBC call, an HTTP call, `Thread.sleep`), the JVM unmounts it from its carrier (platform) thread so that thread can run something else.

Turn it on:

```yaml title="application.yml"
spring:
  threads:
    virtual:
      enabled: true
```

With that one property (Java 21 and Boot 3.2 or later):

- Tomcat (and Jetty) handle each request on a virtual thread.
- `@Async` methods and `@Scheduled` tasks run on virtual threads.
- Messaging listeners (Kafka/RabbitMQ) also use them, depending on the integration.

Your code does not change. You keep simple, blocking, easy-to-debug code and still handle huge concurrency.

| | Platform threads | Virtual threads |
|---|---|---|
| Cost to create | ~1 MB stack, OS call | Few hundred bytes, plain Java object |
| How many | Thousands at most | Millions |
| Blocking I/O | Wastes an OS thread | Cheap, unmounts |
| CPU-bound work | Fine | No benefit |
| Pool them? | Yes | **No**, create one per task |

You can also use them directly:

```java
try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
    List<Future<Price>> futures = skus.stream()
            .map(sku -> executor.submit(() -> priceClient.fetch(sku)))
            .toList();
    // each fetch blocks on its own virtual thread; cheap
}
```

**Virtual threads vs WebFlux**: both handle many concurrent I/O waits. WebFlux needs reactive code (`Mono`, `Flux`, operators) and a reactive stack end to end; virtual threads let you write ordinary blocking code. For most teams, virtual threads are the simpler path to the same scalability. WebFlux still shines for streaming and back-pressure-heavy pipelines (see the WebFlux topic).

### The new bottleneck: connection pools

Now the app can run 10,000 concurrent requests, but the DB pool (HikariCP default `maximum-pool-size` is **10**) lets ten through. The rest wait for a connection, then time out after 30 seconds. Virtual threads do not remove limits, they *move* the bottleneck to the next narrowest resource.

Size the pool by the database, not by the app. A good starting formula (from the HikariCP project): `connections = (database CPU cores x 2) + number of disks`. For a typical DB that is 10-30, not 200:

```yaml
spring:
  datasource:
    hikari:
      maximum-pool-size: 20
      connection-timeout: 3000      # fail fast: 3 s, not 30 s
```

To protect other limited resources (a rate-limited API, a small downstream service), cap concurrency yourself:

```java
private final Semaphore paymentGate = new Semaphore(50);   // max 50 at once

public Receipt pay(PaymentRequest req) throws InterruptedException {
    paymentGate.acquire();
    try {
        return paymentClient.charge(req);
    } finally {
        paymentGate.release();
    }
}
```

### Caching layers

The fastest request is the one you do not make. From closest to the user to furthest:

| Layer | Example | Notes |
|---|---|---|
| Browser / CDN | `Cache-Control`, `ETag` | Free for static or rarely changing data |
| HTTP conditional | `ETag` + `If-None-Match` returns `304` | Saves bandwidth, not server work (unless computed cheaply) |
| In-process | Spring Cache with Caffeine | Fastest, per-instance, can be stale between instances |
| Distributed | Redis | Shared across instances, network hop |
| Database | Buffer cache, read replicas | Last line |

See the Caching topic for `@Cacheable`. Every cache needs an **eviction/invalidation** story, or you serve stale data forever.

### Database tuning checklist

- Add **indexes** for columns in `WHERE`, `JOIN` and `ORDER BY`. Check with `EXPLAIN ANALYZE`.
- Fetch only what you need: **projections** and DTOs instead of whole entities, never `SELECT *` on wide tables.
- **Paginate** every list endpoint (`Pageable`), cap the max page size.
- **Batch** writes: `spring.jpa.properties.hibernate.jdbc.batch_size=50` and `order_inserts=true`.
- Fix **N+1** (see the N+1 topic) with fetch joins or entity graphs.
- Use **read replicas** for read-heavy reporting.
- Keep transactions short (see Transactions).

### Network and payload tuning

```yaml
server:
  compression:
    enabled: true
    min-response-size: 2KB
    mime-types: application/json,text/html,text/css
  http2:
    enabled: true            # browsers need TLS for HTTP/2
spring:
  jackson:
    default-property-inclusion: non_null   # smaller JSON
```

Compression trades CPU for bandwidth, which helps with big JSON over slow links but may hurt on an already CPU-bound server or when a proxy already compresses. For huge payloads, **paginate** or **stream** (`StreamingResponseBody`, NDJSON, server-sent events) instead of building 200 MB in memory.

### JVM and startup tuning

- **GC**: G1 is the default and a good general choice. For very low pause needs on big heaps, try ZGC (`-XX:+UseZGC -XX:+ZGenerational` on JDK 21; generational is the default on newer JDKs).
- **Heap sizing**: set `-Xms` equal to `-Xmx` (or `MaxRAMPercentage` in containers) to avoid resize pauses. A bigger heap is not always better; it can mean longer pauses with some collectors.
- **Startup time**: `spring.main.lazy-initialization=true` defers bean creation (faster start, slower first request, errors found later). **AppCDS / class data sharing** caches loaded classes:

```bash
java -XX:ArchiveClassesAtExit=app.jsa -Dspring.context.exit=onRefresh -jar app.jar
java -XX:SharedArchiveFile=app.jsa -jar app.jar
```

- **Native image** (GraalVM) gives the fastest start; see the Docker topic.

Startup optimisation and steady-state throughput are *different goals*: a serverless function cares about the first, a long-running API about the second.

### Offload slow work

Anything the user does not have to wait for (sending email, generating PDFs, calling a flaky partner) should leave the request thread: `@Async` for simple cases, a queue (Kafka/RabbitMQ, see the Messaging topic) for reliable ones. Return `202 Accepted` and let the client poll or be notified.

### Capacity planning in one paragraph

Measure how much one instance handles at your target latency (say 300 req/s at p95 under 200 ms), multiply by an expected peak with a safety margin (typically 2x), and add redundancy (N+1 instances). Re-test after major changes, with production-like data volumes.

## Edge cases & gotchas

### The average hides the tail

```text
average latency = 180 ms   (looks great)
p99             = 4,200 ms (1 in 100 users waits 4 seconds)
```

Always report p95/p99. And when a request makes several downstream calls, the tail **compounds**: if each of 10 calls has a 1% chance of being slow, then `1 - 0.99^10 ≈ 9.6%` of your requests hit at least one slow call. A service whose own p99 looks fine can have a terrible p99 for users.

### Coordinated omission in load tests

A load tool that sends the next request only *after* the previous one finishes slows down exactly when your server stalls, so it stops sending requests during the freeze, and the freeze disappears from the numbers. Use an **open model**: a fixed arrival rate (k6 `constant-arrival-rate`, Gatling open injection, `wrk2`) so queued time counts as latency.

### Benchmarking a cold JVM and on the wrong machine

The first thousands of calls run in the interpreter before the JIT compiler optimises hot code. A 30-second test measures mostly warm-up. Run a warm-up phase and discard it. Also do not run the load generator on the same machine as the app (they steal CPU from each other), and do not test against a laptop-sized DB with 100 rows when production has 50 million. A fast local database hides N+1 problems, because 300 queries at 0.2 ms each look fine; at 5 ms over a real network, that is 1.5 seconds.

### GC pauses mistaken for app slowness

Latency spikes at regular intervals often are GC. Check with `-Xlog:gc*` or JFR before rewriting code. Remedies: reduce allocation (avoid creating huge lists and strings per request), right-size the heap, or try a different collector. Remember a memory limit in a container also caps the heap (see the Docker topic).

### Virtual threads do not make one request faster

```text
1 request, blocking on a 500 ms DB query -> still 500 ms on a virtual thread
```

They increase **concurrency** (how many requests are in flight), not single-request **latency**. If your problem is "this endpoint takes 2 seconds", virtual threads will not help. Fix the query.

### Pinning: `synchronized` and some drivers

On JDK 21, if a virtual thread blocks while inside a `synchronized` block (or in a native method), it is **pinned**: it cannot unmount, and holds its carrier thread. Enough pinned threads and you are back to a small thread pool. Common culprits are older JDBC drivers and libraries using `synchronized` around I/O.

```bash
java -Djdk.tracePinnedThreads=full -jar app.jar     # print stack when pinned
```

Fixes: replace `synchronized` with `ReentrantLock` in your own code, upgrade drivers/libraries, and consider JDK 24+, where JEP 491 removed most `synchronized` pinning. JFR's `jdk.VirtualThreadPinned` event also shows it.

### Unbounded virtual-thread concurrency overwhelms downstream

Virtual threads make it easy to start 50,000 tasks, all calling the same database or partner API at once. The database falls over. Limit with semaphores, pool sizes, rate limits and bulkheads (see the Microservices topic).

:::warn
Do not pool virtual threads. Pools exist to *limit* expensive threads. Virtual threads are cheap; create one per task, and limit *resources* (connections, concurrent calls) with semaphores instead.
:::

### `ThreadLocal` and virtual threads

`ThreadLocal` works on virtual threads, but each one gets its own copy. With a million virtual threads, a heavy `ThreadLocal` (a big buffer or cached formatter) multiplies memory use. Keep `ThreadLocal` values small, avoid using them as a cache, and clean them up. Libraries that assume few long-lived threads (and per-thread caches) can bloat. Scoped values (preview in JDK 21) are the long-term alternative.

### HikariCP pool too big or too small

Too small: requests wait for connections (`Connection is not available, request timed out after 30000ms`). Too big: the database thrashes on context switching and locks, and total connections across all app replicas may exceed the DB's `max_connections` (10 pods x 50 connections = 500). Size by the DB capacity divided across replicas. Watch `hikaricp.connections.pending` and `.usage` metrics.

### Raising Tomcat `maxThreads` when the DB is the bottleneck

More threads mean more concurrent queries mean a slower DB mean *longer* request times. Confirm with a thread dump: if most threads are waiting on `HikariPool.getConnection` or inside JDBC calls, the pool or DB is the limit.

### `open-in-view` holds connections

Spring Boot defaults `spring.jpa.open-in-view=true`, which keeps a DB connection open for the *entire* web request, including slow JSON serialization or remote calls. Under load, the pool drains. Set it to `false` and fetch what you need in the service layer (with the LazyInitializationException discipline from the JPA topics).

### Huge responses and `findAll()`

```java
List<Book> all = bookRepository.findAll();     // ❌ 2 million rows into memory, then to JSON
```

Always paginate (`Page<Book>`), cap `size`, project to DTOs, and stream big exports. Also a `@Transactional` scope that spans an external HTTP call keeps a connection and locks while waiting, so keep transactions as small as possible.

### Sync calls in a loop, and over-eager `@Async`

```java
for (String id : ids) { results.add(client.fetch(id)); }   // 100 x 80ms = 8 seconds
```

Parallelising helps, but with limits (batch endpoint first, otherwise bounded parallelism). But `@Async` everywhere is not free: each hop adds context switches, loses the request's transaction and security context, and hides errors. Use it for work that truly can run later.

### Unbounded queues hide overload

A `ThreadPoolTaskExecutor` with the default unlimited queue accepts work forever; latency grows silently and memory fills up until the process dies. Set a **bounded** queue and a rejection policy, and turn rejection into back-pressure:

```yaml
spring:
  task:
    execution:
      pool:
        core-size: 8
        max-size: 16
        queue-capacity: 100
```

At the edge return `429 Too Many Requests` or `503` quickly instead of making everyone wait. Fast failure is better than slow failure for everybody.

### Caching without invalidation

A cache with no eviction or TTL returns stale prices forever. Choose a TTL, evict on writes (`@CacheEvict`), and remember multi-instance apps with in-process caches see different data per instance. Also cache *negative* results carefully and beware caches that grow without bounds (set `maximumSize`).

### Logging and observability overhead

`DEBUG` logging in production, especially logging SQL or request bodies, can slow a service dramatically and fill disks. Metrics with **high-cardinality tags** (user id, full URL with ids) create millions of time series and exhaust memory in both your app and the metrics backend. And tracing every request (`sampling.probability=1.0`) adds cost; sample 1-10% in busy production systems.

### Premature microservices and premature optimisation

Splitting into services adds network hops, serialization and failures. If your monolith is slow because of one bad query, microservices will not fix that, they will add latency. Likewise, do not hand-optimise code that profiling does not flag. Rule: **measure, change one thing, measure again**, and test with production-like data volumes.

## Recap

- "Slow" needs numbers: measure p50/p95/p99, throughput and errors, not just the average.
- Find the bottleneck with tools (Micrometer, JFR, `EXPLAIN ANALYZE`, load tests); it is usually the database or a remote call before it is your code.
- Little's Law: concurrency = throughput x latency, so slow dependencies need more concurrency or fewer waits.
- `spring.threads.virtual.enabled=true` (Java 21, Boot 3.2+) makes blocking I/O workloads scale cheaply, but does not speed up a single request or CPU-bound work.
- Watch for pinning (`synchronized` + blocking I/O on JDK 21), and limit concurrency with pool sizes and semaphores since the connection pool becomes the next limit.
- Use caches, pagination, projections, batching and indexes; use compression and HTTP/2 where they help; avoid `open-in-view` and unbounded queues.
- Change one thing at a time and re-measure, on a warmed-up JVM with realistic data.

## Check yourself

:::qa Your dashboard shows an average latency of 120 ms but users complain about occasional multi-second waits. What do you look at?
The average hides the tail. Look at p95/p99 (percentile histograms), then find what is different about the slow requests: a slow query, a GC pause, a lock, a slow downstream call, or pool waits. Remember that many downstream calls compound the chance of hitting a slow one.
:::

:::qa After enabling virtual threads, the app handles more connections but starts failing with "Connection is not available, request timed out after 30000ms". Why?
Virtual threads removed the thread limit, so many more requests run concurrently, but the HikariCP pool (default 10) is now the bottleneck. Size the pool according to what the database can handle, use a short `connection-timeout`, and limit concurrency (semaphore/bulkhead) so excess load is rejected or queued deliberately.
:::

:::qa Will virtual threads speed up a controller method that does a 600 ms CPU-heavy calculation?
No. Virtual threads help when threads spend time *waiting* (blocking I/O). CPU-bound work is limited by cores, and a virtual thread running it still needs a carrier thread for the whole time.
:::

:::qa What is "pinning" and how do you detect it?
A virtual thread is pinned when it cannot unmount from its carrier thread while blocking, on JDK 21 mostly because it is inside a `synchronized` block or native call. Detect it with `-Djdk.tracePinnedThreads=full` or the JFR `jdk.VirtualThreadPinned` event; fix by using `ReentrantLock`, updating libraries, or using a JDK where this is fixed.
:::

:::qa Why can a load test report great numbers while production users still see long delays?
Possible reasons: coordinated omission (closed-loop tool hides stalls), a cold JVM or warm-up measured, the generator running on the same machine, test data too small to expose slow queries and N+1, or averages instead of percentiles. Use an open arrival-rate model, warm up, production-like data and p95/p99.
:::
