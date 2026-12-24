---
title: Calling Other Services (REST Clients)
summary: RestClient, RestTemplate, WebClient, HTTP interfaces and Feign - how to call other APIs safely, with timeouts, retries and error mapping.
level: intermediate
---

## Why do we need this?

Almost no real application lives alone. Yours will call a payment gateway, a weather API, the "inventory" microservice owned by another team, or a government tax-rate endpoint. Each of those is a **remote call**: a conversation over a network you do not control, with a server you do not control.

You *can* do it with the JDK's low-level classes:

```java
URL url = new URL("https://api.example.com/users/5");
HttpURLConnection con = (HttpURLConnection) url.openConnection();   // ❌ painful
con.setRequestMethod("GET");
con.setRequestProperty("Accept", "application/json");
int status = con.getResponseCode();
InputStream in = status < 400 ? con.getInputStream() : con.getErrorStream();
String json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
// ...now parse JSON yourself, handle errors yourself, close streams yourself,
// set timeouts yourself (the default is NO timeout), retry yourself...
```

Spring's clients do the boring parts: building URLs safely, turning your objects into JSON and back, mapping error statuses, pooling connections, adding auth headers, collecting metrics and trace IDs.

But the *bigger* reason this topic matters is not convenience, it's **survival**. The other side will, one day, be slow or down. If your code has no timeouts and no plan, one slow dependency freezes *your* service too, and then the services calling you, and so on: a **cascading failure**. Calling someone else's API well is about being a good citizen *and* protecting yourself.

:::why
Rest clients turn remote calls into one-liners - and, configured properly (timeouts, error mapping, retries), keep another system's bad day from becoming yours.
:::

## The idea in plain words

Calling another service is like phoning a company's support line:

- You need the **number** (base URL) and the right **department** (path).
- You introduce yourself (headers, auth token).
- You say what you want (request body) and **wait** for an answer.
- You must decide how long to wait on hold (**timeout**), what to do if the line is busy (**retry**, but not if you were placing an order - you might order twice!), and what to tell *your* customer if nobody picks up (**fallback / error**).

Spring gives you several "phones":

| Client | Style | Status | Pick when |
|---|---|---|---|
| `RestTemplate` | blocking, template methods | maintenance mode (still works) | legacy code |
| **`RestClient`** (6.1+) | blocking, fluent | **recommended default** | normal MVC apps |
| `WebClient` | non-blocking, reactive | active | WebFlux apps, streaming, parallel calls |
| HTTP interface (`@HttpExchange`) | declarative interface over RestClient/WebClient | active | many endpoints, want clean code |
| OpenFeign (`@FeignClient`) | declarative, Spring Cloud | active | already on Spring Cloud |

Rule of thumb: **`RestClient`**, wrapped by an `@HttpExchange` interface when there are many endpoints.

## How it works

### Building a `RestClient`

Boot auto-configures a `RestClient.Builder` bean (Boot 3.2+) with your Jackson settings, message converters and observability already applied. **Inject it** and build your own client with the base URL and defaults:

```java title="InventoryClientConfig.java"
@Configuration
class InventoryClientConfig {

    @Bean
    RestClient inventoryRestClient(RestClient.Builder builder,
                                   @Value("${inventory.base-url}") String baseUrl) {
        return builder
            .baseUrl(baseUrl)
            .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
            .requestFactory(timeoutAwareFactory())
            .build();
    }

    private ClientHttpRequestFactory timeoutAwareFactory() {
        HttpClient jdk = HttpClient.newBuilder()                 // java.net.http.HttpClient
            .connectTimeout(Duration.ofSeconds(2))
            .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(jdk);
        factory.setReadTimeout(Duration.ofSeconds(5));
        return factory;
    }
}
```

### GET and POST

```java title="InventoryClient.java"
@Component
class InventoryClient {

    private final RestClient http;
    InventoryClient(RestClient inventoryRestClient) { this.http = inventoryRestClient; }

    Stock getStock(String sku) {
        return http.get()
            .uri("/stock/{sku}", sku)                // URI template: value is encoded for you
            .retrieve()
            .body(Stock.class);                      // JSON -> Stock
    }

    List<Stock> lowStock(int below) {
        return http.get()
            .uri(u -> u.path("/stock").queryParam("below", below).build())
            .retrieve()
            .body(new ParameterizedTypeReference<List<Stock>>() {});   // generics!
    }

    Reservation reserve(ReserveRequest req) {
        return http.post()
            .uri("/reservations")
            .contentType(MediaType.APPLICATION_JSON)
            .body(req)                               // object -> JSON
            .retrieve()
            .body(Reservation.class);
    }

    ResponseEntity<Stock> stockWithHeaders(String sku) {
        return http.get().uri("/stock/{sku}", sku).retrieve().toEntity(Stock.class);
    }
}
```

`retrieve()` says "give me the body, and throw if the status is an error". `toEntity` also gives you status and headers.

### Status handling and mapping to domain exceptions

By default a `4xx` throws `HttpClientErrorException` and a `5xx` throws `HttpServerErrorException` (both subclasses of `RestClientResponseException`, with `getStatusCode()` and `getResponseBodyAsString()`). Translate them into *your* exceptions so the rest of your app doesn't care which HTTP library you use:

```java
Stock getStock(String sku) {
    return http.get().uri("/stock/{sku}", sku)
        .retrieve()
        .onStatus(status -> status.value() == 404, (req, res) -> {
            throw new NotFoundException("Stock", sku);
        })
        .onStatus(HttpStatusCode::is5xxServerError, (req, res) -> {
            throw new DownstreamUnavailableException("inventory", res.getStatusCode().value());
        })
        .body(Stock.class);
}
```

### Declarative HTTP interfaces

Describe the remote API as an interface, and let Spring generate the implementation:

```java
@HttpExchange("/stock")
interface StockApi {

    @GetExchange("/{sku}")
    Stock get(@PathVariable String sku);

    @PostExchange("/reservations")
    Reservation reserve(@RequestBody ReserveRequest request);
}

@Bean
StockApi stockApi(RestClient inventoryRestClient) {
    HttpServiceProxyFactory factory = HttpServiceProxyFactory
        .builderFor(RestClientAdapter.create(inventoryRestClient)).build();
    return factory.createClient(StockApi.class);
}
```

Your service just injects `StockApi` and calls `api.get("A-1")`. Readable, mockable.

### `WebClient` (non-blocking)

```java
WebClient web = webClientBuilder.baseUrl("https://api.example.com").build();

Mono<Stock> stock = web.get().uri("/stock/{sku}", "A-1")
    .retrieve()
    .bodyToMono(Stock.class);

Flux<Stock> all = web.get().uri("/stock").retrieve().bodyToFlux(Stock.class);
```

`WebClient` returns `Mono`/`Flux` (see the WebFlux topic). Nothing is sent until someone subscribes. Great for firing several calls in parallel (`Mono.zip`) and for streaming. In a normal MVC app you may use it, but `RestClient` is simpler.

### `RestTemplate` (legacy)

```java
@Bean
RestTemplate restTemplate(RestTemplateBuilder builder) {      // use the injected builder!
    return builder.rootUri("https://api.example.com").build();
}
// usage
Stock s = restTemplate.getForObject("/stock/{sku}", Stock.class, "A-1");
```

Still everywhere in existing code. It will not be removed soon, but new code should prefer `RestClient`; the API is almost the same shape.

### OpenFeign

With Spring Cloud:

```java
@FeignClient(name = "inventory", url = "${inventory.base-url}",
             fallbackFactory = InventoryFallbackFactory.class)
interface InventoryFeign {
    @GetMapping("/stock/{sku}")
    Stock get(@PathVariable("sku") String sku);
}
```

Similar idea to `@HttpExchange` but it brings Spring Cloud's load balancing, circuit breaker integration and its own config (`spring.cloud.openfeign.client.config.*`). If you're not already in Spring Cloud, `@HttpExchange` is lighter.

### Timeouts and connection pooling

There are two timeouts to set:

- **Connect timeout**: how long to wait to establish the TCP connection (1-3 s).
- **Read (response) timeout**: how long to wait for data once connected (depends on the API; seconds, not minutes).

From Boot 3.4 you can set them in properties:

```properties title="application.properties (Boot 3.4+)"
spring.http.client.connect-timeout=2s
spring.http.client.read-timeout=5s
```

On earlier versions, set them on the request factory as in the first example (or via `ClientHttpRequestFactorySettings`). For real production load use a client with **connection pooling** (Apache HttpClient 5 on the classpath is auto-detected by Boot; the JDK `HttpClient` pools internally). Without pooling every call pays for a new TCP+TLS handshake.

### Authentication and cross-cutting headers

```java
class BearerInterceptor implements ClientHttpRequestInterceptor {
    private final Supplier<String> tokens;
    BearerInterceptor(Supplier<String> tokens) { this.tokens = tokens; }

    @Override
    public ClientHttpResponse intercept(HttpRequest request, byte[] body,
                                        ClientHttpRequestExecution execution) throws IOException {
        request.getHeaders().setBearerAuth(tokens.get());
        String cid = MDC.get("correlationId");
        if (cid != null) request.getHeaders().set("X-Correlation-Id", cid);
        return execution.execute(request, body);
    }
}
// builder.requestInterceptor(new BearerInterceptor(tokenService::currentToken))
```

### Retries and circuit breakers

Transient failures (a dropped connection, a `503`) often succeed on retry - **if the call is safe to repeat**.

```java
@Retryable(retryFor = {DownstreamUnavailableException.class, ResourceAccessException.class},
           maxAttempts = 3, backoff = @Backoff(delay = 300, multiplier = 2))
Stock getStock(String sku) { ... }          // GET is idempotent: safe to retry
```

(`@Retryable` comes from Spring Retry; add `@EnableRetry`. **Resilience4j** offers `@Retry`, `@CircuitBreaker`, `@Bulkhead` and `@RateLimiter`.) A **circuit breaker** counts failures; once too many occur it "opens" and fails fast for a while instead of piling more requests on a dying service, then probes carefully to close again.

### Testing

```java
@Test
void mapsNotFound() {
    RestClient.Builder builder = RestClient.builder().baseUrl("https://inv.test");
    MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    InventoryClient client = new InventoryClient(builder.build());

    server.expect(requestTo("https://inv.test/stock/X"))
          .andRespond(withStatus(HttpStatus.NOT_FOUND));

    assertThrows(NotFoundException.class, () -> client.getStock("X"));
}
```

`MockRestServiceServer` replaces the HTTP layer in-process: fast, no network. For tests that need a real HTTP server (retries, timeouts, headers on the wire), use **WireMock**.

For observability: the injected builders add metrics (`http.client.requests`) and propagate trace headers automatically; add `logging.level.org.springframework.web.client=DEBUG` while debugging.

## Edge cases & gotchas

### No timeout by default: the classic outage

Many HTTP clients wait **forever** unless told otherwise. Scenario: the downstream database locks up and responds in 10 minutes. Your Tomcat has 200 request threads; each incoming request calls the downstream and blocks. After 200 requests, **all threads are stuck** and your own service stops answering - even health checks. Your service is "down" because someone else is slow.

:::warn Always set both timeouts, on every client
Connect 1-3 s, read a little above the downstream's normal worst case. Treat an HTTP client without timeouts as a bug. Also remember: your timeout should be **shorter** than your caller's timeout, or they give up first and your work is wasted.
:::

### 4xx/5xx throw exceptions

```java
Stock s = restClient.get().uri("/stock/X").retrieve().body(Stock.class);
// downstream says 404 -> HttpClientErrorException$NotFound: 404 Not Found on GET request for ".../stock/X"
```

If you forget, these bubble up as a 500 from *your* API. Map them with `onStatus` (above) or catch `RestClientResponseException`. Note a **connection failure or timeout** is a *different* exception (`ResourceAccessException` for RestTemplate/RestClient, `WebClientRequestException` for WebClient) - catch both kinds.

### `new RestTemplate()` loses Boot's configuration

```java
RestTemplate rt = new RestTemplate();            // ❌ plain: own default converters
RestTemplate rt = builder.build();               // ✅ Boot's Jackson, metrics, tracing
```

The injected builder carries your `ObjectMapper` settings (date formats, unknown-property handling), observation/tracing support, and any customizer beans. `new RestClient...`/`RestClient.create()` and `WebClient.create()` have the same weakness - use the injected builders.

### Generic types are erased

```java
List<Stock> list = restTemplate.getForObject(url, List.class);   // ❌
Stock first = list.get(0);
```

```output
java.lang.ClassCastException: class java.util.LinkedHashMap cannot be cast to class Stock
```

At runtime `List.class` carries no element type, so Jackson builds a `List<LinkedHashMap>`. Pass a `ParameterizedTypeReference<List<Stock>>() {}` (as shown), or fetch `Stock[].class` and convert with `Arrays.asList`.

### URL encoding: double-encoded or "not enough variables"

```java
restTemplate.getForObject("https://x/search?q=a%20b", String.class);   // ❌ becomes a%2520b
restTemplate.getForObject("https://x/api?filter={\"a\":1}", String.class);
// IllegalArgumentException: Not enough variable values available to expand '"a"'
```

A plain `String` URL is treated as a **URI template**: `{...}` are variables and `%` gets encoded again. Solutions: use variables (`"/search?q={q}"` with the raw value), build with `UriComponentsBuilder`/`uriBuilder` lambdas, or pass a `java.net.URI` you already built correctly (which is *not* re-encoded).

### Retrying non-idempotent calls duplicates things

A `POST /payments` that timed out may **have succeeded**. A blind retry charges twice. Retry only safe/idempotent calls (`GET`, `PUT`, `DELETE`), or send an `Idempotency-Key` header so the server can deduplicate. Also add **backoff and jitter**; immediate retries from thousands of clients create a "retry storm" that finishes off the struggling server.

### Blocking inside reactive code

```java
Mono<String> m = webClient.get().uri("/a").retrieve().bodyToMono(String.class)
    .map(x -> otherClient.get().uri("/b").retrieve().body(String.class)); // ❌ blocking RestClient
// or calling .block() inside an operator:
```

```output
java.lang.IllegalStateException: block()/blockFirst()/blockLast() are blocking,
which is not supported in thread reactor-http-nio-2
```

Event-loop threads must never block. Use `flatMap` with another `WebClient` call; or if you must block, move it to `subscribeOn(Schedulers.boundedElastic())`. Conversely, calling `.block()` from a normal MVC thread is allowed and common.

### Unconsumed responses leak connections

With pooled clients, a response whose body isn't read or closed keeps its connection checked out. After enough leaks you see `Timeout waiting for connection from pool` (Apache) or pending-acquire errors (Reactor Netty), and everything stalls. `retrieve().body(...)` and `toBodilessEntity()` clean up for you. If you use `exchange(...)`/`exchangeToMono(...)` yourself, you must **consume or release the body in every branch** (including the error branches that ignore it).

### TLS: `PKIX path building failed`

```output
javax.net.ssl.SSLHandshakeException: PKIX path building failed:
sun.security.provider.certpath.SunCertPathBuilderException:
unable to find valid certification path to requested target
```

Your JVM doesn't trust the server's certificate (self-signed, internal CA, or a missing intermediate). The right fix is to add the CA to a truststore (in Boot 3.1+, an **SSL bundle**: `spring.ssl.bundle.jks.partner.truststore.location=...` and reference it from the client). The wrong "fix" you will find on forums is a trust-all `TrustManager` or disabling hostname verification: it makes the error vanish and your traffic man-in-the-middle-able. Never ship that.

### `DataBufferLimitException` with WebClient

```output
org.springframework.core.io.buffer.DataBufferLimitException: Exceeded limit on max bytes to buffer : 262144
```

`WebClient` buffers at most 256 KB per decoded body by default. Raise it deliberately (`codecs(c -> c.defaultCodecs().maxInMemorySize(5 * 1024 * 1024))`) or, better for large payloads, **stream** with `bodyToFlux(DataBuffer.class)` / write to a file instead of holding it all in memory.

### Unknown JSON fields

Boot's `ObjectMapper` ignores unknown properties, so a new field in the other API's response is harmless. A hand-made `new ObjectMapper()` (or `FAIL_ON_UNKNOWN_PROPERTIES=true`) would throw `UnrecognizedPropertyException` the day the partner adds a field. Be liberal in what you accept; mark DTOs with `@JsonIgnoreProperties(ignoreUnknown = true)` if you can't control the mapper.

### Propagating headers and context

Calls made by your service should usually carry the **correlation/trace ID** (injected builders do this for tracing headers) and, for user-initiated calls, the user's identity (forward the token or exchange it for a service token). Remember `ThreadLocal`/MDC values vanish on other threads (async executors, reactive pipelines), so capture them before switching threads.

### Cascading failure and 429s

If the downstream starts failing, don't just retry harder. Combine: short timeouts, limited retries with backoff, a **circuit breaker**, and a **bulkhead** (a cap on concurrent calls to that dependency so it can't eat all your threads). When you receive `429 Too Many Requests`, honour the `Retry-After` header, and add client-side rate limiting if you know the partner's quota.

### Secrets in logs

Debug logging of requests can print `Authorization: Bearer ...` or API keys in query strings. Keep keys in headers, mask sensitive headers in logging interceptors, and never log full bodies of payment or login calls.

### Compression, charset, proxies

The JDK client does not auto-decompress gzip responses unless you handle it; Apache HttpClient does. If a text response has no charset, Spring may assume ISO-8859-1 and garble non-ASCII characters; the fix is for the server to declare `charset=UTF-8`. Corporate proxies need explicit configuration (`ProxySelector` for the JDK client, `HttpHost` for Apache, `-Dhttps.proxyHost` for simple setups).

### `@FeignClient` fallbacks

A `fallback` runs on **any** failure that the circuit-breaker integration sees (timeouts, 5xx, and by default even 4xx), and it only works if circuit breaker support is enabled. A fallback that returns an empty list can quietly hide an outage from users and dashboards. Use `fallbackFactory` when you need the cause, and log it.

## Recap

- Use the injected `RestClient.Builder` (or `RestTemplateBuilder` / `WebClient.Builder`) so you inherit Boot's configuration; never `new RestTemplate()`.
- `RestClient` is the default choice; wrap many endpoints in an `@HttpExchange` interface; `WebClient` for reactive code.
- **Always** set connect and read timeouts; no timeout is how one slow service takes down everyone.
- 4xx/5xx throw by default; map them with `onStatus` into domain exceptions, and handle connection/timeouts separately.
- Use `ParameterizedTypeReference` for generics, URI templates for encoding.
- Retry only idempotent calls, with backoff; add a circuit breaker and bulkhead for protection.
- Never block in reactive threads; consume or release response bodies; never disable TLS verification.
- Test with `MockRestServiceServer` or WireMock.

## Check yourself

:::qa Your service handles 200 concurrent requests, each calling a partner API that has hung. What happens, and how do you prevent it?
All 200 threads block waiting on the partner, so your service stops responding. Prevent it with connect/read timeouts, a circuit breaker and a bulkhead limiting concurrent calls to that dependency.
:::

:::qa Why does `restTemplate.getForObject(url, List.class)` give a `ClassCastException` later?
Generics are erased, so Jackson creates `LinkedHashMap` elements. Use `ParameterizedTypeReference<List<Stock>>`.
:::

:::qa Is it safe to add `@Retryable` to a method that does `POST /payments`?
No. The first attempt may have succeeded before the timeout; retrying could charge twice. Only retry idempotent operations, or use an idempotency key.
:::

:::qa What does `retrieve()` do on a `404` response, and how do you customise it?
It throws `HttpClientErrorException.NotFound` (a `RestClientResponseException`). Use `.onStatus(...)` to throw your own exception or handle specific statuses.
:::

:::qa What error appears if you call `.block()` inside a WebFlux pipeline, and why?
`IllegalStateException: block()/blockFirst()/blockLast() are blocking, which is not supported in thread reactor-http-nio-...`. Reactor's event-loop threads must never block, since a few of them serve all connections.
:::
