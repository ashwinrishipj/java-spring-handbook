---
title: Microservices with Spring Cloud
summary: When to split a monolith, and the Spring Cloud toolbox for discovery, gateways, config, resilience, tracing and sagas.
level: advanced
---

## Why do we need this?

You build a shop as **one application**: catalogue, cart, orders, payments, users, emails. One codebase, one database, one deployable jar. This is a **monolith**, and for a long time it is wonderful: easy to run, easy to debug, one transaction covers everything.

Then the company grows:

- A one-line fix to the email template needs a full release of *everything*, and the release is scary because everything is tangled.
- Ten teams edit the same codebase and block each other with merge conflicts and "who broke the build".
- Black Friday hits the search feature hard, but you can only scale by running more copies of the *whole* app.
- One memory leak in the report generator takes the checkout down with it.

The idea of **microservices** is to split the system by **business capability** (orders, payments, inventory) into small services. Each has its own code, its own database and its own release schedule, and they talk over the network.

But be honest about the price. You swap *in-process method calls* for *network calls*, which are slow, can time out, and fail in half-ways. A thousand things you got for free (one transaction, one log file, one stack trace) become hard problems. **Spring Cloud** is a toolbox that solves the most common of those problems: finding services, routing, shared config, failure handling and tracing.

:::why
Microservices let teams ship and scale independently, but they turn local calls into unreliable network calls. Spring Cloud gives you ready-made answers to the new problems that creates, and you should only pay that price when the monolith really hurts.
:::

## The idea in plain words

Think of a **shopping mall** instead of a department store. A department store (monolith) is one building and one owner: customers move freely inside, but renovating the shoe floor closes the whole building. A mall (microservices) is many independent shops. Each shop opens, closes and restocks on its own. But a mall needs extra things the store did not:

- A **directory board** so people can find shops (service discovery).
- A **reception desk** at the front door (API gateway).
- A **shared rule book** every shop follows (central config).
- **Safety procedures** when one shop floods, so the whole mall does not flood too (circuit breakers).
- **Security cameras** that follow a visitor from shop to shop (distributed tracing).

```text
                      +-------------+
 Browser / Mobile --> | API Gateway |  auth, routing, rate limit
                      +------+------+
          +-------------+----+-----------+
          v             v                v
   +-----------+  +-----------+    +-----------+
   | order-svc |  | user-svc  |    | stock-svc |   each has its own DB
   +-----+-----+  +-----------+    +-----------+
         |  lb://stock-service  (find via discovery, call with resilience)
         +---------------------------------> stock-svc

   Config Server        Discovery (Eureka / K8s)       Tracing (Zipkin / OTel)
```

:::tip Start with a modular monolith
A *modular monolith* is one deployable with strict internal boundaries (separate packages/modules, no reaching into another module's tables). It gives you most of the clarity with none of the network pain, and you can carve out a service later. Most teams that jump straight to microservices regret it.
:::

## How it works

### Monolith vs microservices

| Topic | Monolith | Microservices |
|---|---|---|
| Deploy | One unit, all-or-nothing | Each service alone |
| Scaling | Copy everything | Scale only the hot service |
| Transactions | One DB transaction | Sagas, eventual consistency |
| Debugging | One stack trace | Traces across services |
| Team fit | Small teams | Many independent teams |
| Failure | Whole app or nothing | Partial failure (needs handling) |
| Ops cost | Low | High (CI/CD, monitoring, K8s) |
| Local dev | Run one app | Run many, or fake them |

Draw boundaries using **bounded contexts** (a Domain-Driven Design idea): each service owns one part of the business language. "Customer" means different things to billing and to shipping, so they are different contexts, so different services.

### The release train: Boot and Cloud versions must match

Spring Cloud is versioned as a *release train* (`2023.0.x`, `2024.0.x`, ...), and each train supports specific Boot versions. Never pick versions by guessing. Import the BOM and let it manage everything:

```xml title="pom.xml"
<properties>
  <java.version>21</java.version>
  <spring-cloud.version>2023.0.3</spring-cloud.version> <!-- check the compatibility table -->
</properties>

<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.cloud</groupId>
      <artifactId>spring-cloud-dependencies</artifactId>
      <version>${spring-cloud.version}</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Then add starters *without versions*. The exact train for your Boot version is on the Spring Cloud project page. If they mismatch, you get startup errors (see edge cases).

### Service discovery

Services get started, stopped and moved all the time, so IP addresses change. **Service discovery** is a registry: each service registers "I am `stock-service` at 10.0.3.7:8080", and callers ask the registry by name.

Options:

- **Eureka** (Netflix, most common in Spring tutorials), a registry app plus a client in every service.
- **Consul**: registry plus health checks plus key/value store.
- **Kubernetes DNS**: Kubernetes already gives every `Service` a DNS name like `stock-service`. **On Kubernetes you usually do not need Eureka at all.**

```java title="DiscoveryServerApplication.java"
@SpringBootApplication
@EnableEurekaServer
public class DiscoveryServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(DiscoveryServerApplication.class, args);
    }
}
```

```yaml title="discovery-server application.yml"
server:
  port: 8761
eureka:
  client:
    register-with-eureka: false   # the server does not register itself
    fetch-registry: false
```

A client only needs the starter (`spring-cloud-starter-netflix-eureka-client`), a name and the registry URL. In current versions you do **not** write `@EnableEurekaClient` or `@EnableDiscoveryClient`; having the starter is enough.

```yaml title="stock-service application.yml"
spring:
  application:
    name: stock-service           # this is the name others will use
eureka:
  client:
    service-url:
      defaultZone: http://localhost:8761/eureka
```

### Client-side load balancing

If three copies of `stock-service` are running, who picks one? In Spring Cloud the **caller** picks (round-robin by default) using **Spring Cloud LoadBalancer**. You write a logical name instead of a host:

```java
@Configuration
class ClientConfig {

    @Bean
    @LoadBalanced                       // "resolve names through discovery"
    RestClient.Builder loadBalancedRestClientBuilder() {
        return RestClient.builder();
    }
}

@Service
class StockClient {
    private final RestClient rest;

    StockClient(RestClient.Builder builder) {
        this.rest = builder.baseUrl("http://stock-service").build();   // a name, not a host
    }

    StockLevel level(String sku) {
        return rest.get().uri("/stock/{sku}", sku).retrieve().body(StockLevel.class);
    }
}
```

`@LoadBalanced` makes the builder rewrite `stock-service` into a real instance address from the registry. In Spring Cloud Gateway and OpenFeign the same idea appears as the `lb://stock-service` URI scheme.

### API Gateway (Spring Cloud Gateway)

Clients should not know ten service addresses. A **gateway** is the single front door: it routes, and it can also do cross-cutting work such as authentication, rate limiting, CORS and request logging in one place.

```yaml title="gateway application.yml"
spring:
  cloud:
    gateway:
      routes:
        - id: order-service
          uri: lb://order-service            # discovery + load balancing
          predicates:                        # WHEN does this route match?
            - Path=/api/orders/**
            - Method=GET,POST
          filters:                           # WHAT to change on the way?
            - StripPrefix=1                  # /api/orders/1 -> /orders/1
            - AddRequestHeader=X-Gateway, shop
            - name: RequestRateLimiter
              args:
                redis-rate-limiter.replenishRate: 10
                redis-rate-limiter.burstCapacity: 20
```

- **Predicates** decide *if* a route matches (`Path`, `Header`, `Host`, `Method`, `After`...).
- **Filters** modify the request or response (`StripPrefix`, `RewritePath`, `CircuitBreaker`, `Retry`...).
- The default rate limiter uses Redis and a `KeyResolver` bean (for example "per user" or "per IP").
- Gateway is built on WebFlux (reactive, see the WebFlux topic). A servlet-based variant, `spring-cloud-starter-gateway-mvc`, also exists in newer trains. Newer release trains also moved the property prefix to `spring.cloud.gateway.server.webflux.*`, so check the docs for your train.

Validate JWTs at the gateway and pass user identity downstream as a header or the same token, and keep each service secured too (see below).

### Centralised configuration

With 20 services and 4 environments you do not want 80 config files scattered around. **Spring Cloud Config Server** serves configuration from a Git repository:

```java
@SpringBootApplication
@EnableConfigServer
public class ConfigServerApplication { ... }
```

```yaml title="config-server application.yml"
server:
  port: 8888
spring:
  cloud:
    config:
      server:
        git:
          uri: https://github.com/acme/shop-config
          default-label: main
```

A client says where to import config from. This replaced the old `bootstrap.yml` mechanism:

```yaml title="order-service application.yml"
spring:
  application:
    name: order-service
  profiles:
    active: prod
  config:
    import: "optional:configserver:http://localhost:8888"
```

The server looks for `order-service-prod.yml` in the repo. `optional:` means "start anyway if the config server is down" (drop it if config is mandatory). On Kubernetes, **ConfigMaps and Secrets** do the same job without a server, so many teams skip Config Server there.

To change a value without restarting, annotate the bean with `@RefreshScope` and call the refresh endpoint:

```java
@RefreshScope
@RestController
class PriceController {
    @Value("${shop.discount:0}")
    private int discount;
}
```

```yaml
management:
  endpoints:
    web:
      exposure:
        include: refresh,health
```

```bash
curl -X POST http://localhost:8080/actuator/refresh
```

With many instances, **Spring Cloud Bus** (over RabbitMQ or Kafka, see the Messaging topic) broadcasts the refresh to all of them via `/actuator/busrefresh`.

### Resilience with Resilience4j

On a network, things fail by being *slow*, not just by being down. If `stock-service` takes 30 seconds, every thread in `order-service` that calls it is stuck, and soon `order-service` is dead too. **Resilience4j** gives you five tools:

| Tool | What it does |
|---|---|
| Circuit breaker | Stops calling a failing service for a while |
| Retry | Tries again, with backoff and jitter |
| Time limiter | Gives up after N seconds |
| Bulkhead | Limits how many concurrent calls go to one dependency |
| Rate limiter | Limits calls per time window |

The **circuit breaker** has three states, like a fuse box:

```text
 CLOSED  --- failure rate >= threshold --->  OPEN
 (calls pass)                               (calls fail FAST, no network)
    ^                                          |
    |                                          | wait-duration-in-open-state
    +---- trial calls succeed --- HALF_OPEN <--+
                                  (a few trial calls allowed)
```

Dependencies and config:

```xml
<dependency>
  <groupId>io.github.resilience4j</groupId>
  <artifactId>resilience4j-spring-boot3</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-aop</artifactId>
</dependency>
```

```yaml title="application.yml"
resilience4j:
  circuitbreaker:
    instances:
      stock:
        sliding-window-type: COUNT_BASED
        sliding-window-size: 10
        minimum-number-of-calls: 5          # do not judge on 1 or 2 calls
        failure-rate-threshold: 50          # open at 50% failures
        slow-call-duration-threshold: 2s
        slow-call-rate-threshold: 80
        wait-duration-in-open-state: 10s
        permitted-number-of-calls-in-half-open-state: 3
  retry:
    instances:
      stock:
        max-attempts: 3
        wait-duration: 500ms
        enable-exponential-backoff: true
        exponential-backoff-multiplier: 2
        enable-randomized-wait: true         # jitter
        randomized-wait-factor: 0.5
        retry-exceptions:
          - java.io.IOException
          - java.util.concurrent.TimeoutException
  bulkhead:
    instances:
      stock:
        max-concurrent-calls: 20
        max-wait-duration: 0
  timelimiter:
    instances:
      stock:
        timeout-duration: 2s
```

```java
@Service
public class StockService {

    private final StockClient client;
    public StockService(StockClient client) { this.client = client; }

    @CircuitBreaker(name = "stock", fallbackMethod = "stockFallback")
    @Retry(name = "stock")
    @Bulkhead(name = "stock")
    public StockLevel level(String sku) {
        return client.level(sku);
    }

    // same parameters + the exception, same return type
    private StockLevel stockFallback(String sku, Throwable t) {
        return StockLevel.unknown(sku);
    }
}
```

*Jitter* means adding a little randomness to the wait so a hundred clients do not all retry at the exact same millisecond. Circuit breaker state, failure rate and call counts are exposed as Micrometer metrics (see the Actuator topic) and in `/actuator/circuitbreakers`.

### Talking to other services: sync or async

| Style | Tools | Use when |
|---|---|---|
| Synchronous | `RestClient`, HTTP interface clients, OpenFeign | You need the answer *now* (price check) |
| Asynchronous | Kafka / RabbitMQ events | You are announcing something happened (order placed) |

A declarative HTTP client keeps call code tidy:

```java
@FeignClient(name = "stock-service")      // needs spring-cloud-starter-openfeign
public interface StockApi {
    @GetMapping("/stock/{sku}")
    StockLevel level(@PathVariable("sku") String sku);
}
```

Prefer asynchronous events for anything that does not need an immediate answer, since it removes the "all services must be up at once" problem. See the Messaging and REST Clients topics.

### Distributed tracing

A single user click may touch six services. When it is slow or fails, **which** one is to blame? Tracing gives each request a **trace id** that is passed along every hop, and each step is a **span** with timing.

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
  <groupId>io.micrometer</groupId>
  <artifactId>micrometer-tracing-bridge-brave</artifactId>
</dependency>
<dependency>
  <groupId>io.zipkin.reporter2</groupId>
  <artifactId>zipkin-reporter-brave</artifactId>
</dependency>
```

```yaml
management:
  tracing:
    sampling:
      probability: 1.0          # trace everything in dev; lower in prod
  zipkin:
    tracing:
      endpoint: http://localhost:9411/api/v2/spans
```

The trace context travels in an HTTP header. The standard (W3C) format is:

```text
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             ver  <------- trace id (32 hex) ------> <- span id -> flags
```

Boot adds the trace and span ids to your log lines so you can grep one request across all services. For propagation to work, make HTTP clients from the Boot-provided builders (`RestClient.Builder`, `RestTemplateBuilder`, `WebClient.Builder`), because those carry the tracing instrumentation. Using plain `new RestTemplate()` silently breaks the chain. The OpenTelemetry alternative uses `micrometer-tracing-bridge-otel` with an OTLP exporter.

### Data management and consistency

The golden rule: **each service owns its data, and no one else touches its database**. If `order-service` reads `stock-service`'s tables directly, you cannot change the schema without breaking orders, so you have a monolith with extra steps.

To show data from several services in one screen, use **API composition** (a gateway or "backend for frontend" calls several services and merges) or keep a read-optimised copy updated by events (**CQRS**, Command Query Responsibility Segregation).

Without one shared transaction you accept **eventual consistency**: the data is wrong for a short time, then converges. For multi-step business operations use a **saga**: a sequence of local transactions, where each failure triggers **compensating actions** (undo steps).

```text
Order placed -> Reserve stock -> Charge payment -> Confirm order
                                      |
                                payment FAILS
                                      v
                 Release stock (compensation) -> Cancel order
```

| Style | How | Pros / cons |
|---|---|---|
| Choreography | Services react to each other's events | Simple, no central brain; flow is hard to see |
| Orchestration | A coordinator tells each service what to do next | Clear flow, one place to debug; coordinator can grow big |

Publish saga events reliably with the **transactional outbox** (see Messaging). Compensations must themselves be idempotent and retryable, since a "release stock" message can arrive twice.

### Contracts, versioning and deployment

- **Contract testing** (Pact, Spring Cloud Contract) verifies that a consumer's expectations match the provider's real responses, so you catch breaking changes in CI instead of production.
- **Versioning**: add fields, do not remove or rename; keep old endpoints until all consumers moved; use `/v2/` or header versioning for real breaks.
- **Deployment**: one container image per service, orchestrated by Kubernetes (see the Docker topic). Roll out with rolling updates and health probes.

## Edge cases & gotchas

### The distributed monolith

If services share one database, or must be deployed together in a fixed order, or one change forces edits in five repos, you have the *worst of both worlds*: network cost plus tight coupling.

:::warn
Red flags: "we have to release order-service and stock-service together", shared tables, a shared `common` module full of entities. Merge them back, or fix the boundaries.
:::

### Retry storms and cascading failure

```text
gateway --3 tries--> order-svc --3 tries--> stock-svc --3 tries--> db-proxy
total calls hitting the struggling bottom layer: 3 x 3 x 3 = 27
```

When something is already struggling, every layer's retries multiply the load, and you finish off the service you wanted to protect. Fixes:

- Retry in **one** layer only (usually the closest to the failing call).
- Always combine retries with **timeouts**, **jitter** and a **circuit breaker**.
- Use a **bulkhead** so one slow dependency cannot take all your threads.

### No timeout means no safety

```java
// ❌ bad: default HTTP clients may wait for a very long time
RestClient.create().get().uri("http://stock-service/stock/1").retrieve().body(String.class);
```

Without timeouts, 200 slow calls consume all 200 Tomcat threads and your service stops answering *everything*, even `/health`. Set connect and read timeouts on every client (`spring.cloud.openfeign.client.config.default.connect-timeout` / `read-timeout` for Feign, or on the request factory), plus a Resilience4j `timelimiter`. Keep a **timeout hierarchy**, outer larger than inner: gateway (10s) > service handler (6s) > client call (2s). If the outer one is smaller, it fires while the inner work continues uselessly.

### Fallbacks that hide the truth

```java
private StockLevel stockFallback(String sku, Throwable t) {
    return new StockLevel(sku, 999);       // ❌ lies: "plenty in stock"
}
```

A fallback that returns fake or stale data *silently* can sell items you do not have. At minimum log the exception and increment a metric; prefer an honest degraded answer ("unknown, try later"), cached data clearly marked as stale, or a proper error. Also check that a fallback doesn't catch exceptions like validation errors that should not be masked: configure `ignore-exceptions` on the breaker.

### Resilience annotations are AOP proxies (self-invocation)

`@CircuitBreaker`, `@Retry` and friends work via proxies, just like `@Transactional`.

```java
@Service
public class StockService {
    public StockLevel safe(String sku) { return level(sku); }   // calls this.level(...)

    @CircuitBreaker(name = "stock")
    public StockLevel level(String sku) { ... }
}
```

Calling `level` from `safe` inside the same class bypasses the proxy, so no circuit breaker. Move the method to another bean, or inject the other bean. Also, the methods must be `public` and called from outside, and `spring-boot-starter-aop` must be on the classpath. See the AOP topic.

### Retrying non-idempotent calls

Retrying `POST /payments` after a timeout may charge twice, because the first request might have succeeded and only the *response* was lost. Only retry **idempotent** calls (GET, PUT, DELETE) automatically. For POSTs, send an **idempotency key** header so the server can detect duplicates, and let it return the stored result.

### Chatty services: N+1 across the network

```java
for (OrderLine line : order.lines()) {
    line.setName(catalogClient.product(line.sku()).name());   // ❌ 50 HTTP calls
}
```

Each call costs milliseconds plus a failure chance. Provide batch endpoints (`/products?ids=1,2,3`), cache stable data, or let the service keep its own copy of the few fields it needs, updated by events.

### Data consistency without distributed transactions

"Charge succeeded, but the order update failed" is not an exception you can roll back. Design for it: sagas with compensations, outbox for reliable events, idempotent consumers, and reconciliation jobs that find and repair stuck states. Resist the temptation of two-phase commit (XA) across services, which is slow and fragile.

### Config Server as a single point of failure

If every service needs the config server at startup and it is down, nothing can restart. Run several instances, use `optional:` where sensible, give clients retry (`spring.cloud.config.fail-fast` with retry), and note that services keep their last config in memory while running. Also: **`bootstrap.yml` is gone**. Since Boot 2.4 you use `spring.config.import`. If you add `bootstrap.yml` to an old tutorial project nothing happens unless you add `spring-cloud-starter-bootstrap`. Never put plain-text secrets in the Git repo; use encryption (`{cipher}`), Vault or K8s Secrets.

### Eureka self-preservation and stale entries

If many instances stop sending heartbeats at once (maybe a network blip), Eureka assumes the *network* is broken, not the services, and stops evicting them. You see:

```text
EMERGENCY! EUREKA MAY BE INCORRECTLY CLAIMING INSTANCES ARE UP WHEN THEY'RE NOT.
RENEWALS ARE LESSER THAN THRESHOLD AND HENCE THE INSTANCES ARE NOT BEING EXPIRED JUST TO BE SAFE.
```

So clients may be sent to dead instances. That is why retries and circuit breakers on the client side are still required. Registry data is also *cached* on clients (about 30 seconds), so a new or killed instance is not instantly visible. In local dev, leaving self-preservation on is fine; do not turn it off blindly in production.

### Gateway as bottleneck or single point of failure

All traffic passes through it. Run multiple replicas behind a load balancer, keep it **thin** (routing, auth, rate limit), do not put business logic in it, and never make blocking calls in a reactive gateway filter.

### Too many tiny services

Splitting into "nano-services" (one per entity) gives you dozens of deploy pipelines, constant cross-service calls and no real independence. Aim for services a *team* can own, aligned to business capabilities.

### Local development and testing complexity

Running 12 services on a laptop is slow. Options: docker-compose with only the infrastructure (DB, broker, Zipkin), run only the service you work on plus stubs (WireMock), use Testcontainers for integration tests, and rely on contract tests instead of end-to-end tests for most checks.

### Security between services

A gateway check is not enough: internal services must not trust "anyone inside the network". Propagate the user's JWT (or exchange it for a service token) and validate it in each service, and use mTLS or a service mesh for service-to-service identity. Never expose internal service ports publicly. See the Security topics.

### Debugging without correlation ids

If logs lack a trace/request id and are spread over many pods, finding "what happened to order 42" is hopeless. You need **centralised log aggregation** (ELK, Loki, a cloud logging service), correlation ids in every log line, and tracing. Also, **clock skew** between servers makes span timings look wrong (a child appearing to start before its parent), so keep NTP time sync on.

### Shared libraries couple services

A `common-dto.jar` used by all services means a change forces every service to upgrade together. Share *contracts* (OpenAPI schema, event schema) and let each service own its own DTO classes. A small shared library for pure technical things (logging, tracing config) is fine.

### Health checks that lie

A `/health` that returns UP while the database connection pool is exhausted makes orchestrators keep sending traffic. Conversely, a health check that depends on *every* downstream service makes one outage restart your whole fleet. Liveness: "is the process alive?". Readiness: "can I serve traffic now?" (own DB, essentials only). See the Actuator topic.

### Version mismatches and renamed annotations

```text
Your project setup is incompatible with our requirements due to following reasons:
- Spring Boot [3.4.0] is not compatible with this Spring Cloud release train
```

Match the BOM to your Boot version using the official table. Other common surprises: `@EnableEurekaClient` and Ribbon are gone, `bootstrap.yml` is gone, and "Hystrix" tutorials are obsolete (use Resilience4j). Finally, a **service name** becomes a DNS/host name: use lowercase with hyphens (`stock-service`), not underscores, because underscores are not valid in hostnames and break some clients. Eureka shows names in uppercase but lookup is case-insensitive.

### Deployment ordering

If service A's new version needs B's new endpoint, "deploy A first" fails. Make changes **backward-compatible** (expand, then migrate, then contract): ship B with the new endpoint, then A, then later delete the old endpoint.

## Recap

- Microservices trade simple in-process calls for independent deploys and scaling, and add real distributed-systems problems. Start with a modular monolith.
- Split by business capability (bounded context). One service owns its data; never share a database.
- Spring Cloud pieces: discovery (Eureka, or K8s DNS), client-side load balancing (`lb://`), gateway, config server (`spring.config.import`), Resilience4j, Micrometer Tracing.
- Always use timeouts, then circuit breaker, bulkhead and limited retries with backoff plus jitter. Retries in every layer multiply (3 x 3 x 3 = 27).
- Prefer async events where an immediate answer is not needed; handle multi-service business flows with sagas, outbox and idempotent handlers.
- Match the Spring Cloud BOM to your Boot version and watch for AOP self-invocation, silent fallbacks and chatty network calls.

## Check yourself

:::qa Why might you not need Eureka when deploying to Kubernetes?
Kubernetes already provides service discovery and load balancing: each `Service` gets a stable DNS name (like `stock-service`) that routes to healthy pods. Adding Eureka duplicates that and adds something more to run.
:::

:::qa Three services call each other in a chain and each retries 3 times. The last one is overloaded. What happens and how do you fix it?
Retries multiply: one user request can become 3 x 3 x 3 = 27 calls to the bottom service, making the overload worse (a retry storm). Retry in one layer only, add timeouts, jitter and a circuit breaker so callers stop hammering the failing service, and use bulkheads to isolate it.
:::

:::qa A method annotated with `@CircuitBreaker` is called from another method in the same class. Does the circuit breaker work?
No. The annotation works through a Spring AOP proxy, and a call via `this` bypasses the proxy. Move the method to another bean, or inject that bean and call it through the injected reference.
:::

:::qa Why does each microservice get its own database, and how do you keep data consistent across services?
A shared database couples the services' schemas and deployments, defeating independence. Consistency is eventual: use sagas (choreography or orchestration) with compensating actions, publish events reliably with the transactional outbox, and make handlers idempotent.
:::

:::qa Your project fails to start with "Spring Boot [x] is not compatible with this Spring Cloud release train". What is wrong?
The `spring-cloud.version` imported through the `spring-cloud-dependencies` BOM does not support your Spring Boot version. Look up the compatible release train in the Spring Cloud documentation and change either the Cloud BOM version or the Boot version.
:::
