---
title: Actuator & Monitoring
summary: Health checks, metrics and live insight into a running Spring Boot app, without opening a security hole.
level: intermediate
---

## Why do we need this?

Your app is deployed. Then someone says "the site feels slow". Is the app running? Can it reach the database? How many requests are failing? Is memory nearly full?

Without help, you are guessing:

```text
"Is it up?"            -> try the home page and hope
"Is the DB reachable?" -> read through pages of logs
"How slow is it?"      -> no idea
"Which config is it using?" -> redeploy with a print statement
```

A car without a dashboard still drives, right up to the moment it stops. **Spring Boot Actuator** is the dashboard. Add one dependency and your app gets ready-made HTTP endpoints that answer these questions: a health check for the load balancer, numbers for your monitoring system, and tools to inspect a live instance.

It also collects measurements through **Micrometer**, a library that records counts and timings and ships them to Prometheus, Datadog and many others.

:::why
Actuator lets machines and people ask a running application how it is doing, so you find problems from data instead of from complaints.
:::

## The idea in plain words

Think of a hospital patient on a monitor.

- **Health** is the green or red light: is the patient alive and able to work?
- **Metrics** are the vital signs over time: heart rate, temperature.
- **Info** is the wristband: name and version.
- The other endpoints are the doctor's instruments, powerful and not for visitors.

```text
 Load balancer / Kubernetes ----> /actuator/health
 Prometheus (every 15 s)    ----> /actuator/prometheus
 You, while debugging       ----> /actuator/loggers, /metrics, /env
```

## How it works

### Add it and look around

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

Start the app and call `/actuator`. By default only **health** is exposed over HTTP:

```output
Exposing 1 endpoint beneath base path '/actuator'
```

```json
{"status":"UP"}
```

That is the response from `/actuator/health`. Everything else returns 404 until you expose it:

```yaml title="application.yml"
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus,loggers
  endpoint:
    health:
      show-details: when-authorized   # never (default) | when-authorized | always
```

### The endpoints you will use

| Endpoint | What it tells you |
|---|---|
| `health` | Up or down, with per-component detail |
| `info` | Build, Git and custom information |
| `metrics` | Named measurements, one at a time |
| `prometheus` | All metrics in Prometheus text format |
| `loggers` | See and **change** log levels live |
| `env`, `configprops` | Where configuration values come from |
| `conditions` | Why auto-configuration did or did not apply |
| `mappings` | All URL mappings |
| `threaddump`, `heapdump` | What the JVM is doing and holding |
| `shutdown` | Stops the app (off by default) |

`prometheus` needs one more dependency, `io.micrometer:micrometer-registry-prometheus` (runtime scope).

"Exposed" and "allowed" are separate switches. Since Boot 3.4 each endpoint has an **access** level: `none`, `read-only` or `unrestricted`.

```yaml
management:
  endpoint:
    loggers:
      access: read-only      # can look, cannot change levels
    heapdump:
      access: none
```

`shutdown` has access `none` by default, and since Boot 3.5 so does `heapdump`.

### Health

With `show-details: always` you see the parts that make up the status (shortened):

```json
{
  "status": "UP",
  "components": {
    "db":        {"status": "UP", "details": {"database": "H2"}},
    "diskSpace": {"status": "UP"},
    "ping":      {"status": "UP"}
  }
}
```

Spring Boot adds **health indicators** for what it finds: database, disk space, Redis, MongoDB, RabbitMQ and more. The overall status is the worst of them. `UP` answers HTTP **200**, while `DOWN` answers **503**, so a load balancer can react without parsing JSON.

Write your own for something only you know about:

```java title="PaymentGatewayHealthIndicator.java"
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.stereotype.Component;

@Component
class PaymentGatewayHealthIndicator implements HealthIndicator {

    private final PaymentClient client;

    PaymentGatewayHealthIndicator(PaymentClient client) { this.client = client; }

    @Override
    public Health health() {
        try {
            long millis = client.ping();
            return Health.up().withDetail("latencyMs", millis).build();
        } catch (Exception e) {
            return Health.down().withDetail("error", e.getMessage()).build();
        }
    }
}
```

It appears as `paymentGateway` (the bean name minus `HealthIndicator`), and you can call `/actuator/health/paymentGateway`. That URL answers 404 if you are not allowed to see health details (the default is `never`).

### Liveness and readiness

An orchestrator asks two different questions:

| Probe | Question | If it fails |
|---|---|---|
| Liveness | Is the process broken beyond repair? | **Restart** it |
| Readiness | Can it serve traffic right now? | **Stop sending** requests |

Spring Boot provides both as health groups. They switch on automatically on Kubernetes, or manually:

```yaml
management:
  endpoint:
    health:
      probes:
        enabled: true
      group:
        readiness:
          include: readinessState,paymentGateway   # only if you really need it
```

```yaml title="deployment.yaml (fragment)"
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 8080 }
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 8080 }
```

With my custom indicator forced to `DOWN` and included in readiness, the result was:

```output
/actuator/health/readiness -> 503
/actuator/health/liveness  -> 200
```

Exactly right: take the instance out of rotation, but do not restart it.

### Info

```yaml
management:
  info:
    env:
      enabled: true
info:
  app:
    name: shop
```

```json
{"app":{"name":"shop"}}
```

Add the `build-info` goal of the Spring Boot Maven plugin and the version and build time appear too. This answers "which version is running?" in one request.

### Metrics with Micrometer

A lot is measured for free: JVM memory, garbage collection, CPU, threads, the connection pool, and every HTTP request (`http.server.requests`).

```bash
curl 'localhost:8080/actuator/metrics/http.server.requests?tag=uri:/users/%7Bid%7D'
```

```json
{"name":"http.server.requests","baseUnit":"seconds",
 "measurements":[{"statistic":"COUNT","value":3.0},
                 {"statistic":"TOTAL_TIME","value":0.007473458},
                 {"statistic":"MAX","value":0.005337917}], ...}
```

Add your own business metrics by injecting `MeterRegistry`:

```java title="OrderService.java"
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private final Counter placed;
    private final Timer paymentTimer;

    public OrderService(MeterRegistry registry) {
        this.placed = Counter.builder("orders.placed")
                .description("Orders accepted")
                .tag("channel", "web")
                .register(registry);
        this.paymentTimer = registry.timer("payment.duration");
    }

    public void place() {
        paymentTimer.record(this::charge);     // times the call
        placed.increment();
    }

    private void charge() { /* call the payment service */ }
}
```

| Meter | Measures | Example |
|---|---|---|
| Counter | Only goes up | Orders placed |
| Gauge | Current value, up and down | Queue length |
| Timer | How often and how long | Payment calls |
| DistributionSummary | Sizes | Upload bytes |

A **tag** is a label such as `channel=web`, used to slice the numbers.

### Prometheus

Prometheus pulls (**scrapes**) text from your app. After two orders, the output includes:

```output
# HELP orders_placed_total Orders accepted
# TYPE orders_placed_total counter
orders_placed_total{channel="web"} 2.0
```

Dots become underscores and counters get `_total`. Grafana usually draws the charts. For latency percentiles that can be combined across instances, publish histograms:

```properties
management.metrics.distribution.percentiles-histogram.http.server.requests=true
management.metrics.tags.application=shop
```

Watch these first: request rate, error rate, latency (p95 or p99), and saturation (pool usage, memory, CPU).

### Changing log levels without a restart

```bash
curl -X POST localhost:8080/actuator/loggers/com.example \
     -H 'Content-Type: application/json' \
     -d '{"configuredLevel":"DEBUG"}'
```

It returns `204`, and the effective level changes immediately on **that instance only**. It is lost on restart.

### Your own endpoint

```java title="FeaturesEndpoint.java"
import java.util.Map;
import org.springframework.boot.actuate.endpoint.annotation.Endpoint;
import org.springframework.boot.actuate.endpoint.annotation.ReadOperation;
import org.springframework.stereotype.Component;

@Component
@Endpoint(id = "features")
class FeaturesEndpoint {

    @ReadOperation
    Map<String, Boolean> features() {
        return Map.of("newCheckout", true);
    }
}
```

Expose it by adding `features` to the include list. `@WriteOperation` and `@DeleteOperation` map to POST and DELETE.

### Securing it

Actuator reveals a lot about your system. Two good layers are a separate port that is not reachable from outside, and authentication.

```properties
management.server.port=9090
```

```java title="ActuatorSecurity.java"
import org.springframework.boot.actuate.autoconfigure.security.servlet.EndpointRequest;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
class ActuatorSecurity {

    @Bean
    @Order(1)
    SecurityFilterChain actuatorChain(HttpSecurity http) throws Exception {
        return http
            .securityMatcher(EndpointRequest.toAnyEndpoint())
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(EndpointRequest.to("health")).permitAll()
                .anyRequest().hasRole("OPS"))
            .httpBasic(Customizer.withDefaults())
            .csrf(csrf -> csrf.disable())   // or POSTs such as /loggers get 403
            .build();
    }
}
```

This chain covers only actuator URLs, so your application still needs its own chain (see the Spring Security topics).

CSRF protection is on by default, even with HTTP Basic. Without that `csrf` line, changing a log level returns **403** although the password is right. Turning it off suits scripts and tools. If people log in to these URLs from a browser, keep it on and send the CSRF token. Once secured, the `curl` calls also need `-u user:password`.

## Edge cases & gotchas

### Exposing everything with a star

```properties
management.endpoints.web.exposure.include=*   # ❌ bad on a public port
```

In my test this exposed 14 endpoints, including `env`, `beans`, `mappings`, `threaddump` and `loggers`. Anyone could map your internals or turn on DEBUG logging. List only what you need.

`env` and `configprops` mask **all values** by default:

```json
{"property":{"source":"commandLineArgs","value":"******"}}
```

Setting `show-values: always` reveals passwords. And a **heap dump contains every secret in memory**, which is why Boot 3.5+ disables it by default.

:::warn
A publicly reachable heap dump or `env` with values shown is a full credential leak.
:::

### Database in the liveness probe

If liveness checks the database and the database has a short outage, **every instance is restarted**, over and over. Restarting cannot fix a database, and the restart storm makes recovery harder. Keep liveness about the process itself. Spring Boot's liveness group does this by default, and `/actuator/health` (which includes `db`) is the wrong URL for a liveness probe.

Be careful with readiness too. If all instances depend on one external service and it goes down, they all drop out of rotation at once, even though many requests did not need it.

### A third-party check turns the whole app DOWN

The mail indicator is added automatically when mail is configured. If the SMTP server has a hiccup, `/actuator/health` returns 503 and your load balancer may remove healthy instances. Turn off what you do not care about:

```properties
management.health.mail.enabled=false
```

Also keep indicators **fast**. A check that waits 30 seconds makes the health request wait 30 seconds, and the probe times out. Give the client inside it a short timeout.

### A wrong name in a health group stops startup

```properties
management.endpoint.health.group.readiness.include=readinessState,payment
```

```output
Included health contributor 'payment' in group 'readiness' does not exist
```

The contributor name comes from the bean name: `PaymentGatewayHealthIndicator` gives `paymentGateway`. Do not silence this with `validate-group-membership=false`, or the group simply ignores your check.

### /info is empty

You set `info.app.name=shop` and get:

```json
{}
```

Since Boot 2.6 the environment contributor is off. Set `management.info.env.enabled=true`.

### A gauge shows NaN

```java
// ❌ bad: nothing else keeps a reference to this list
registry.gauge("demo.queue.size", new ArrayList<>(List.of(1, 2, 3)), List::size);
```

```output
demo_queue_size NaN
```

A gauge holds only a **weak reference** to the object it reads, so the list can be garbage collected. **Fix:** keep the object in a field (`this.queue`) and pass that.

### Too many tag values

```java
registry.counter("orders.placed", "userId", userId).increment();   // ❌ bad
```

Every distinct tag value creates a **new time series** held in memory and stored by your monitoring system. User ids, order ids, emails or raw URLs can create millions and exhaust memory. Use tags with a small fixed set of values. Put ids in logs or traces.

Spring protects you partly: the `uri` tag holds the template (`/users/{id}`), not `/users/42`, and unmatched paths are grouped as `/**`. HTTP clients keep that benefit only if you pass URI templates, not concatenated strings.

### Same name, different tag keys

```java
Counter.builder("orders.placed").tag("channel", "web").register(registry);
registry.counter("orders.placed", "region", "eu").increment();
```

The request succeeds, but Prometheus rejects the second meter with a warning:

```output
The meter (...) registration has failed: Prometheus requires that all meters with the
same name have the same set of tag keys.
```

Later occurrences are logged only at DEBUG, so the data silently goes missing. Always use the same tag keys for a given name.

### @Timed and @Observed that do nothing

Putting `@Timed` on a service method has no effect on its own. You need AOP on the classpath (`spring-boot-starter-aop`) and:

```properties
management.observations.annotations.enabled=true
```

Because it works through a proxy, calling the method **from inside the same class** is not measured (the same trap as `@Transactional`).

### Management port and false confidence

With `management.server.port=9090`, `/actuator/health` on port 8080 returns **404**. Update your probes. A probe on the management port can also succeed while the main server is stuck with no free threads. Setting `management.endpoint.health.probes.add-additional-paths=true` adds `/livez` and `/readyz` on the **main** port.

### A missing metric returns 404

A meter exists only after it is registered. A timer created on the first payment is not listed before that first payment, so dashboards and alerts see "no data" instead of zero. Register important meters at startup, as in `OrderService` above.

:::interview
"What is the difference between liveness and readiness?" Say what happens on failure: liveness failure restarts the container, readiness failure only stops traffic. Then add why external dependencies do not belong in liveness.
:::

## Recap

- Actuator adds operational endpoints. Only `health` is exposed over HTTP by default.
- `UP` returns 200 and `DOWN` returns 503. Add custom checks with `HealthIndicator`.
- Liveness means "restart me". Readiness means "send me no traffic".
- Micrometer records counters, gauges and timers, and Prometheus scrapes them.
- Keep tag values few and tag keys consistent.
- Expose only what you need, secure it, and treat `env` and `heapdump` as sensitive.

## Check yourself

:::qa You added the actuator starter. Why does `/actuator/metrics` return 404?
Only `health` is exposed over HTTP by default. Add `metrics` to `management.endpoints.web.exposure.include`.
:::

:::qa Your database is down for two minutes and all pods restart repeatedly. What is wrong?
The liveness probe checks the database, probably by pointing at `/actuator/health`. Point it at `/actuator/health/liveness`, which does not include external dependencies.
:::

:::qa What is wrong with tagging a counter with the user id?
Each new id creates a new time series. Memory use and monitoring costs grow without limit. Tags should have a small, bounded set of values.
:::

:::qa How do you turn on DEBUG logging for one package in a running instance?
`POST /actuator/loggers/<package>` with `{"configuredLevel":"DEBUG"}`. The endpoint must be exposed, writable and secured. It affects only that instance until restart.
:::

:::qa What HTTP status does `/actuator/health` return when a component is `DOWN`?
503 Service Unavailable.
:::
