---
title: WebFlux & Reactive Programming
summary: Mono, Flux, back-pressure and the event loop - how WebFlux works, when it helps, and the mistakes that freeze it.
level: advanced
---

## Why do we need this?

In classic Spring MVC, each request borrows one thread and keeps it until the response is ready. Most of that time the thread does nothing at all:

```java
@GetMapping("/dashboard")
Dashboard dashboard() {
    User user = userClient.get();          // thread waits 200 ms
    Orders orders = orderClient.get();     // thread waits 300 ms
    return new Dashboard(user, orders);
}
```

Tomcat has 200 request threads by default. If every request spends a second waiting on another service, you top out around 200 requests per second, with the CPU almost idle. You could add threads, but each platform thread costs memory and scheduling work.

**Reactive** code takes a different approach: never make a thread wait. Say *what should happen when the data arrives*, give the thread back, and let a handful of threads serve thousands of connections. **Spring WebFlux** is Spring's web framework built this way, on the **Project Reactor** library.

Java 21 virtual threads (see the performance topic) now solve much of the same problem with ordinary code. So learn WebFlux for what it is especially good at: streaming, combining many slow sources, and controlling how fast data flows.

:::why
WebFlux serves many slow, concurrent conversations with very few threads, by describing work as a pipeline instead of waiting for each step.
:::

## The idea in plain words

Think of a restaurant. The **blocking** style gives every table its own waiter, who takes the order and then stands at the kitchen hatch until the food is ready. To serve 200 tables you need 200 waiters, mostly standing still.

The **reactive** style has four very busy waiters. A waiter drops the order at the kitchen and immediately goes to another table. When a bell rings, whoever is free delivers the plate. It works brilliantly, on one condition: **no waiter ever stops to stand and wait.** If one does, a quarter of the restaurant stops being served.

A reactive pipeline is a recipe card, not a meal. Writing it cooks nothing. Cooking starts when someone places the order, called **subscribing**.

```text
 source ──► operator ──► operator ──► subscriber
        ◄── "send me 10 more" (demand flows upwards)
```

Data flows down. Requests for data flow up. That upward signal is **back-pressure**: a slow consumer can tell a fast producer to slow down.

## How it works

The outputs below come from Spring Boot 3.5 with Reactor 3.7.

### `Mono` and `Flux`

| Type | Emits | Think of it as |
|---|---|---|
| `Mono<T>` | 0 or 1 item, then completes or fails | a future `Optional<T>` |
| `Flux<T>` | 0 to many items, then completes or fails | a stream that arrives over time |

A stream sends any number of `onNext` signals followed by at most one `onComplete` **or** `onError`. After either of those, it is finished.

```java
Flux.range(1, 10)
    .filter(i -> i % 2 == 0)
    .map(i -> i * i)
    .take(3)
    .collectList()
    .subscribe(System.out::println);
```

```output
[4, 16, 36]
```

It looks like the Streams API, but a Java `Stream` **pulls** data that is already there. A `Flux` is **pushed** data that may arrive later, on another thread.

### Nothing happens until you subscribe

```java
Mono<String> m = Mono.fromSupplier(() -> { System.out.println("working"); return "x"; })
    .map(String::toUpperCase);
System.out.println("assembled");
m.subscribe(v -> System.out.println("got " + v));
m.subscribe(v -> System.out.println("got " + v));
```

```output
assembled
working
got X
working
got X
```

Two lessons. Building the pipeline runs nothing. And each subscription runs it **again**: subscribe twice to an HTTP call and you make two HTTP calls.

In a web application **you rarely call `subscribe()`**. You return the `Mono` or `Flux`, and WebFlux subscribes for you.

### The operators you will use most

| Operator | Use it to |
|---|---|
| `map` | transform an item with a normal function |
| `flatMap` | call something that itself returns `Mono`/`Flux` |
| `concatMap` | same, one at a time, in order |
| `filter`, `take` | drop or limit items |
| `zip` | wait for several sources and combine them |
| `switchIfEmpty` | supply an alternative when nothing arrived |
| `onErrorResume` | switch to a fallback on failure |
| `timeout`, `retryWhen` | give up, or try again |
| `doOnNext` | peek for logging, without changing anything |

The key difference is `map` versus `flatMap`:

```java
Mono<Mono<Orders>> wrong = findUser(id).map(u -> findOrders(u));      // nested, never runs
Mono<Orders>       right = findUser(id).flatMap(u -> findOrders(u));  // flattened
```

The dashboard from the start, with both calls running at the same time:

```java
Mono<Dashboard> dashboard(String id) {
    Mono<User> user = userClient.find(id);          // non-blocking WebClient calls
    Mono<Orders> orders = orderClient.findFor(id);
    return Mono.zip(user, orders)
        .map(t -> new Dashboard(t.getT1(), t.getT2()))
        .timeout(Duration.ofSeconds(2));
}
```

### WebFlux controllers

The annotations are the ones you already know. Only the types change.

```java
@RestController
@RequestMapping("/products")
class ProductController {
    private final ProductService service;
    ProductController(ProductService service) { this.service = service; }

    @GetMapping("/{id}")
    Mono<Product> one(@PathVariable String id) {
        return service.find(id)
            .switchIfEmpty(Mono.error(
                new ResponseStatusException(HttpStatus.NOT_FOUND)));
    }

    @GetMapping
    Flux<Product> all() { return service.findAll(); }

    @PostMapping
    Mono<Product> create(@Valid @RequestBody Mono<CreateProduct> body) {
        return body.flatMap(service::create);
    }
}
```

There is also a functional style, where routes are plain Java:

```java
@Bean
RouterFunction<ServerResponse> routes(ProductHandler handler) {
    return RouterFunctions.route()
        .GET("/fn/products/{id}", handler::one)
        .POST("/fn/products", handler::create)
        .build();
}
```

Add `spring-boot-starter-webflux` and Boot runs on **Netty**. If `spring-boot-starter-web` is also on the classpath, you get a normal **MVC** application instead; the WebFlux starter then only supplies `WebClient`.

### Streaming responses

With the default JSON type, a `Flux<Product>` is written as one JSON array. Ask for a streaming type and each item is sent as soon as it exists:

```java
@GetMapping(value = "/stream", produces = MediaType.APPLICATION_NDJSON_VALUE)
Flux<Product> stream() { return service.findAll(); }
```

```output
{"id":"1","name":"Mug"}
{"id":"2","name":"Pen"}
```

`TEXT_EVENT_STREAM_VALUE` gives Server-Sent Events, covered in the next topic.

### Schedulers: which thread runs this?

Netty has a small set of **event loop** threads (about one per CPU core), named like `reactor-http-nio-2`. By default your pipeline runs on whatever thread delivers the data.

| Scheduler | For |
|---|---|
| `Schedulers.parallel()` | short CPU work, fixed size |
| `Schedulers.boundedElastic()` | wrapping **blocking** calls |
| `Schedulers.single()` | one shared background thread |

`subscribeOn` chooses where the **source** starts. `publishOn` switches threads for everything **below** it. To wrap a blocking library:

```java
Mono<Report> report = Mono.fromCallable(() -> legacyJdbcReport(id))   // blocking
    .subscribeOn(Schedulers.boundedElastic());                        // off the loop
```

### Reactive all the way down

WebFlux only pays off if nothing blocks. That changes your libraries too:

| Blocking (MVC) | Non-blocking (WebFlux) |
|---|---|
| `RestClient` | `WebClient` |
| JDBC, JPA | R2DBC (`ReactiveCrudRepository`) |
| `RedisTemplate` | `ReactiveRedisTemplate` |
| `SecurityContextHolder` | `ReactiveSecurityContextHolder` |

R2DBC is not JPA: there is no lazy loading, no dirty checking, and no relationship mapping like `@OneToMany`.

### Testing

`StepVerifier` (from `reactor-test`) checks signals one by one, and can fake time:

```java
StepVerifier.withVirtualTime(() -> Flux.interval(Duration.ofHours(1)).take(2))
    .expectSubscription()
    .thenAwait(Duration.ofHours(2))
    .expectNext(0L, 1L)
    .verifyComplete();                 // finishes instantly
```

`WebTestClient` calls your endpoints:

```java
client.get().uri("/products/1").exchange()
    .expectStatus().isOk()
    .expectBody().jsonPath("$.name").isEqualTo("Mug");
```

### Should you use it?

Choose WebFlux for streaming, very high numbers of mostly idle connections, gateways that fan out to many services, or when the whole stack is already reactive. Stay with MVC (plus virtual threads if needed) for ordinary CRUD, JPA applications, or a team new to reactive code. Reactive stack traces are harder to read and debugging takes practice.

## Edge cases & gotchas

### One blocking call freezes everyone

```java
@GetMapping("/sleep")
Mono<String> sleep() {
    return Mono.fromSupplier(() -> { pause1Second(); return "done"; });   // ❌
}
```

With Netty limited to 2 event loop threads, 8 simultaneous calls to this finished after about 1, 1, 2, 2, 3, 3, 4 and 4 seconds. An unrelated `/quick` endpoint, called in the middle, took **3.8 seconds**. With `.subscribeOn(Schedulers.boundedElastic())` all 8 finished in about 1 second and `/quick` in 2 ms.

:::warn
Wrapping something in `Mono` does not make it non-blocking. JDBC, `Thread.sleep`, file reads and most older SDKs block, whatever the return type says.
:::

### `block()` inside a request

```java
return Mono.fromSupplier(() -> "x")
    .map(s -> otherCall(s).block());     // ❌
```

```output
java.lang.IllegalStateException: block()/blockFirst()/blockLast() are blocking,
which is not supported in thread reactor-http-nio-1
```

The request fails with `500`. Compose with `flatMap` instead. (Reactor only catches explicit `block()` calls this way; a hidden `Thread.sleep` or JDBC query passes silently. The **BlockHound** tool can detect those in tests.)

### Forgetting to connect the pipeline

```java
Mono<Void> save = repository.save(order);
return Mono.just(order).doOnNext(o -> save.then());   // ❌ never saved
return Mono.just(order).flatMap(o -> save.thenReturn(o));   // ✅
```

A `Mono` that nobody subscribes to does nothing, with no error. The same happens if you call a reactive method and ignore the result:

```java
auditService.record(order);      // returns Mono<Void>: discarded, nothing happens
return Mono.just(order);
```

### `flatMap` does not keep order

```java
// element 1 takes 300 ms, element 2 takes 200 ms, element 3 takes 100 ms
Flux.just(1, 2, 3).flatMap(this::slowEcho)            // [3, 2, 1]
Flux.just(1, 2, 3).concatMap(this::slowEcho)          // [1, 2, 3], one after another
Flux.just(1, 2, 3).flatMapSequential(this::slowEcho)  // [1, 2, 3], concurrently
```

`flatMap` runs many inner calls at once (up to 256) and emits whatever finishes first. That concurrency can also flood a downstream service; pass a limit, as in `flatMap(this::call, 8)`.

### `zip` is not automatically parallel

```java
Mono<String> a = Mono.fromCallable(() -> slow("a"));   // 500 ms, blocking
Mono<String> b = Mono.fromCallable(() -> slow("b"));   // 500 ms, blocking
Mono.zip(a, b)                                         // takes about 1000 ms
```

`zip` subscribes to both, but if subscribing **runs** the work on the current thread, the second cannot start until the first returns. Truly non-blocking sources, or `subscribeOn` on each, take about 500 ms.

### `switchIfEmpty` evaluates its argument eagerly

```java
Mono.just("cached").switchIfEmpty(loadFromDb());
```

```output
loadFromDb() called!
```

The fallback is not *subscribed*, but the **method is still called** to build it, as with any Java argument. If that method does real work or logs, defer it: `.switchIfEmpty(Mono.defer(() -> loadFromDb()))`.

### Empty silently skips everything

```java
Mono.<String>empty()
    .map(s -> { System.out.println("never"); return s; });

Mono.zip(Mono.just("a"), Mono.<String>empty());   // completes with no value at all
```

A `Mono<Void>` is always empty, so a `map` or `flatMap` after it never runs: use `then(...)`. And a controller returning an empty `Mono` answers **`200` with an empty body**, not `404`. Add `switchIfEmpty` yourself.

### `null` is not allowed

```java
Mono.just("a").map(s -> (String) null);
```

```output
java.lang.NullPointerException: The mapper [...] returned a null value.
```

Reactive streams forbid `null` items. Use `Mono.justOrEmpty(maybeNull)` or `mapNotNull`.

### An error ends the stream

```java
Flux.just(1, 2, 0, 4).map(i -> 10 / i).onErrorReturn(-1);       // 10 5 -1
```

The `4` is never processed: `onErrorReturn` replaces the failed **stream**, it does not skip one item. To continue, handle the error inside the inner publisher:

```java
Flux.just(1, 2, 0, 4)
    .flatMap(i -> Mono.fromSupplier(() -> 10 / i)
                      .onErrorResume(e -> Mono.empty()));       // 10 5 2
```

### `try/catch` around the pipeline catches nothing

```java
try {
    Mono.just(0).map(i -> 1 / i).subscribe();
    System.out.println("after subscribe, nothing thrown");
} catch (Exception e) {
    System.out.println("caught");       // never
}
```

Errors travel as `onError` signals, not as thrown exceptions. Here there is no error handler, so Reactor just logs `Operator called default onErrorDropped`. Use `onErrorResume` or `onErrorMap`.

### A producer that cannot slow down

```java
Flux.interval(Duration.ofMillis(10))     // a clock: it cannot pause
    .subscribe(subscriberThatOnlyRequestsOne);
```

```output
reactor.core.Exceptions$OverflowException: Could not emit tick 1 due to lack of requests
```

Back-pressure only works if the source can wait. For clocks, events and sockets, choose what happens to the surplus: `onBackpressureDrop`, `onBackpressureLatest`, or a **bounded** `onBackpressureBuffer`.

### `ThreadLocal` values disappear

```java
ThreadLocal<String> tl = new ThreadLocal<>();
tl.set("user-42");
Mono.fromSupplier(() -> "inside: " + tl.get()).subscribeOn(Schedulers.parallel());
```

```output
inside: null
```

One request can hop across threads, and one thread serves many requests. So MDC logging fields, `SecurityContextHolder` and `@Transactional` thread binding do not behave as in MVC. Reactor's **Context** travels with the subscription instead:

```java
Mono.deferContextual(c -> Mono.just("context: " + c.get("user")))
    .contextWrite(Context.of("user", "user-42"));     // context: user-42
```

`contextWrite` affects the operators **above** it, because the context moves upwards with the subscription.

## Recap

- WebFlux serves many connections on few threads; its value depends on never blocking them.
- `Mono` is 0 or 1 item, `Flux` is many; nothing runs until subscription, and each subscription runs again.
- Return the publisher from your controller; do not `subscribe()` or `block()` inside it.
- `map` transforms, `flatMap` chains async calls (unordered), `concatMap` keeps order.
- Wrap unavoidable blocking code in `boundedElastic`.
- Empty and error are signals, not exceptions or `null`; handle both on purpose.
- For most CRUD applications, MVC with virtual threads is simpler.

## Check yourself

:::qa You build a `Mono` that saves an order but never return or subscribe to it. What happens?
Nothing. The save is only a description; without a subscriber it never runs, and no error is reported.
:::

:::qa What is printed by `Flux.just(1, 2, 0, 4).map(i -> 10 / i).onErrorReturn(-1).subscribe(System.out::println)`?
`10`, `5`, `-1`. The error terminates the original stream, the fallback value is emitted, and `4` is never processed.
:::

:::qa Why can one slow JDBC query hurt requests that do not touch the database?
It occupies an event loop thread. There are only about as many as CPU cores, and each serves many connections, so every request assigned to that thread waits.
:::

:::qa When would you use `concatMap` over `flatMap`?
When order matters or the calls must not overlap, for example applying events to one account. It processes one inner publisher at a time, so it is slower.
:::
