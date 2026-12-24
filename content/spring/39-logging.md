---
title: Logging
summary: Write logs that actually help you at 3 a.m.: SLF4J, levels, Logback configuration, MDC and structured output.
level: intermediate
---

## Why do we need this?

In development you can pause the program in a debugger. In production you cannot. When a customer says "my payment failed last night", the only witness is what your application wrote down.

Many programs start like this:

```java
// ❌ bad: the usual first attempt
System.out.println("here");
System.out.println("user " + user);
try {
    pay(order);
} catch (Exception e) {
    e.printStackTrace();
}
```

No time, no severity, no class name, no way to switch the noise off, and lines from hundreds of simultaneous requests mixed together.

A **logging framework** fixes all of that. Every message gets a timestamp, a **level** (how serious it is) and the class it came from. You can turn detail up or down with configuration, send output to files or a log server, and tag each line with the request it belongs to. Spring Boot sets this up for you with no code.

:::why
Logs are the application's diary, and a logging framework makes that diary dated, searchable, adjustable and safe to leave switched on.
:::

## The idea in plain words

Think of a ship's radio room. Every message is stamped with the time and marked with urgency, from casual chatter up to "mayday". A dial sets how much gets through: in calm weather only important calls, while hunting a fault everything. The messages can go to a speaker, to a recorder, or to both.

```text
 your code ──► SLF4J (the API) ──► Logback (the engine) ──► console
                                        │  checks level        file
                                        └─ formats the line    log server
```

**SLF4J** is the set of methods you call. **Logback** is the library that does the work, and it is Spring Boot's default. Because your code only knows SLF4J, the engine can be swapped.

## How it works

### Getting a logger

```java title="OrderService.java"
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private static final Logger log = LoggerFactory.getLogger(OrderService.class);

    public void place(long orderId, String user) {
        log.info("Order {} created for user {}", orderId, user);
    }
}
```

The logger is named after the class, which is how you can configure whole packages. The `{}` are **placeholders**. A call with `(1001, "ann")` prints:

```output
2026-12-23T19:37:50.303-07:00  INFO 17406 --- [           main] demo.LogDemo     : Order 1001 created for user ann
```

That is Boot's default format: time, level, process id, thread, logger, message. (With Lombok, `@Slf4j` creates the `log` field for you.)

### Levels

| Level | Use it for | Shown by default |
|---|---|---|
| `ERROR` | Something failed and needs attention | yes |
| `WARN` | Suspicious, but we carried on | yes |
| `INFO` | Normal important events | yes |
| `DEBUG` | Detail for finding bugs | no |
| `TRACE` | Extremely fine detail | no |

The default level is `INFO`. A level includes everything more serious than it.

```yaml title="application.yml"
logging:
  level:
    root: warn
    com.example.shop: info
    com.example.shop.payment: debug
    org.hibernate.SQL: debug          # show SQL statements
```

The most specific package wins. Spring also has **groups**, handy shortcuts such as `web` and `sql`, and you can make your own:

```yaml
logging:
  group:
    payments: com.example.shop.payment,com.stripe
  level:
    payments: debug
```

### Placeholders, not concatenation

```java
log.debug("Cart: " + cart);     // ❌ bad: builds the string even if DEBUG is off
log.debug("Cart: {}", cart);    // ✅ good: formats only if DEBUG is on
```

### Logging exceptions

Pass the exception as the **last argument**, with no placeholder for it:

```java
try {
    Integer.parseInt("abc");
} catch (Exception e) {
    log.error("Could not parse {}", "abc", e);
}
```

```output
ERROR 17406 --- [           main] demo.LogDemo   : Could not parse abc

java.lang.NumberFormatException: For input string: "abc"
    at java.base/java.lang.NumberFormatException.forInputString(NumberFormatException.java:67)
    at java.base/java.lang.Integer.parseInt(Integer.java:662)
    ...
```

You get the message **and** the full stack trace. (Timestamp and part of the trace trimmed.)

### Writing to files

```properties
logging.file.name=logs/app.log
logging.logback.rollingpolicy.max-file-size=10MB
logging.logback.rollingpolicy.max-history=7
logging.logback.rollingpolicy.total-size-cap=1GB
```

Spring Boot **rolls** the file for you: when it reaches the size limit, or a new day starts, the old one is compressed and a new one begins. The defaults are 10 MB and 7 days of history, with no total cap.

`logging.file.path=logs` is an alternative that writes `logs/spring.log`. If you set both, `name` wins.

In containers you usually **skip files** and write to the console. The platform collects standard output.

### logback-spring.xml

Properties cover most needs. For full control, add `src/main/resources/logback-spring.xml`:

```xml title="logback-spring.xml"
<configuration>
  <include resource="org/springframework/boot/logging/logback/defaults.xml"/>
  <include resource="org/springframework/boot/logging/logback/console-appender.xml"/>

  <springProperty scope="context" name="appName" source="spring.application.name"/>

  <springProfile name="dev">
    <logger name="com.example.shop" level="DEBUG"/>
  </springProfile>

  <root level="INFO">
    <appender-ref ref="CONSOLE"/>
  </root>
</configuration>
```

An **appender** is a destination, an **encoder** sets the line format, and a **logger** sets the level for a package. The `-spring` suffix lets Spring process the file, so you can use `<springProfile>` and `<springProperty>`.

### MDC: tagging every line with the request

With 50 requests running at once, lines are interleaved. The **MDC** (Mapped Diagnostic Context) is a small per-thread map whose values can be printed on every line.

```java title="RequestIdFilter.java"
import java.io.IOException;
import java.util.UUID;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class RequestIdFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request,
            HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String requestId = UUID.randomUUID().toString();
        MDC.put("requestId", requestId);
        response.setHeader("X-Request-Id", requestId);
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove("requestId");     // essential: threads are reused
        }
    }
}
```

Show it in the pattern:

```properties
logging.pattern.level=%5p [%X{requestId:-}]
```

Across several services, add **Micrometer Tracing**. It puts a `traceId` and `spanId` in the MDC and passes them between services for you.

### Structured logging

Humans like text lines, log servers like JSON. Since Spring Boot 3.4 it takes one property:

```properties
logging.structured.format.console=ecs     # or logstash, or gelf
```

One catch: if your own `logback-spring.xml` includes `console-appender.xml` (like the one above), this property does nothing, and nothing warns you. Include `structured-console-appender.xml` from the same folder instead. That file needs the property to be set, or startup fails.

With `logstash`, an MDC value becomes a real field you can search (actual output):

```json
{"@timestamp":"2026-12-23T19:37:51.014658-07:00","@version":"1","message":"with mdc",
"logger_name":"demo.LogDemo","thread_name":"main","level":"INFO","level_value":20000,
"requestId":"req-42"}
```

(Wrapped here to fit; it is one line in reality.) You can add your own fields with the fluent API:

```java
log.atInfo()
   .addKeyValue("orderId", 7)
   .addKeyValue("total", 9.5)
   .log("order placed");
```

The JSON output gets `"orderId":7,"total":9.5`. The default text pattern does **not** print these pairs.

### What to log

- Log **events** that matter: startup facts, state changes ("order 7 paid"), failures, calls to other systems that were slow or failed.
- Do not log every method entry and exit.
- Include the ids needed to find the case again.
- Log an exception **once**, where it is handled.

## Edge cases & gotchas

### Wrong number of placeholders

```java
log.info("a={} b={}", 1);
log.info("a={}", 1, 2);
log.info("value is {}", (Object) null);
```

```output
a=1 b={}
a=1
value is null
```

No error at compile time or run time. Extra placeholders stay as `{}`, extra arguments vanish. Read your log lines at least once.

### Losing the stack trace

```java
log.error("Failed: " + e.getMessage());     // ❌ bad
log.error("Failed: {}", e.toString());      // ❌ bad
log.error("Failed to pay order {}", id, e); // ✅ good
```

```output
ERROR ... : Failed: For input string: "abc"
ERROR ... : Failed: java.lang.NumberFormatException: For input string: "abc"
```

Neither says **where** it happened. And for some exceptions `getMessage()` is `null`, so you get `Failed: null`. Pass the exception object itself.

A related mistake is log-and-rethrow at every layer. One failure then appears as five stack traces and looks like five problems.

### Arguments are evaluated even when the level is off

```java
static String expensive() {
    System.out.println(">> expensive() was called");
    return "report";
}

log.debug("Result: {}", expensive());                // DEBUG is off
```

```output
>> expensive() was called
```

`{}` delays only the **formatting**. Java still calls the method before calling `debug`. Use a supplier:

```java
log.atDebug()
   .setMessage("Result: {}")
   .addArgument(() -> expensive())       // called only if DEBUG is on
   .log();
```

Or wrap it in `if (log.isDebugEnabled())`.

### Every line appears twice

```xml
<logger name="com.example" level="INFO">
  <appender-ref ref="CONSOLE"/>      <!-- ❌ also attached to root -->
</logger>
<root level="INFO">
  <appender-ref ref="CONSOLE"/>
</root>
```

A logger passes events to its own appenders **and** to its parents'. This is called **additivity**. Set only the level on the logger, or add `additivity="false"` if it really needs its own destination.

### springProfile in a file named logback.xml

Logback itself loads `logback.xml` before Spring is ready, and it does not know Spring's tags. In my test with Spring Boot 3.5 the app still started, but Logback dumped its internal status messages, with this line among them:

```output
|-WARN in ...ImplicitModelHandler - Ignoring unknown property [springProfile]
```

**Fix:** always name the file `logback-spring.xml`.

### MDC is per thread

```java
MDC.put("requestId", "req-42");
log.info("with mdc");
new Thread(() -> log.info("in other thread"), "worker-1").start();
```

With `[%X{requestId:-none}]` in the pattern:

```output
INFO  demo.LogDemo [req-42] with mdc
INFO  demo.LogDemo [none] in other thread
```

The same happens with `@Async` methods, executors and reactive code. For Spring's task executors, copy the context with a `TaskDecorator`:

```java
@Bean
TaskDecorator mdcTaskDecorator() {
    return task -> {
        Map<String, String> context = MDC.getCopyOfContextMap();
        return () -> {
            if (context != null) MDC.setContextMap(context);
            try {
                task.run();
            } finally {
                MDC.clear();
            }
        };
    };
}
```

Forgetting to **remove** values is the opposite bug. Server threads are reused, so the next request inherits the previous user's id.

### Secrets and personal data in logs

```java
log.info("Login: {}", loginRequest);   // ❌ a record prints ALL its fields
// Login: LoginRequest[email=ann@example.com, password=hunter2]
```

Logs are copied to many places and kept for a long time. Never log passwords, tokens, card numbers or `Authorization` headers. Override `toString()` to mask sensitive fields, and be careful with "log the whole request" filters.

### Log injection

```java
String user = "bob\n2026-01-01 INFO  --- admin logged in";
log.info("login failed for {}", user);
```

```output
INFO 17406 --- [           main] demo.LogDemo   : login failed for bob
2026-01-01 INFO  --- admin logged in
```

The attacker forged a log line. **Fix:** strip line breaks from untrusted input (`user.replaceAll("[\\r\\n]", "_")`), or use structured JSON logging, which escapes them. And keep your logging libraries patched: the famous Log4Shell hole was a logging library acting on text it was asked to log.

### --debug is not "DEBUG for my app"

```bash
java -jar app.jar --debug
```

This adds detail from some Spring and server loggers and prints the auto-configuration report. Your own `log.debug` calls stay hidden. Use `logging.level.com.example=debug`.

### Async appenders drop messages

Writing logs can slow a busy app, so you can queue them with an `AsyncAppender`. By default, when the queue is over 80% full it **throws away** `TRACE`, `DEBUG` and `INFO` events. I logged 100,000 `INFO` lines through a queue of size 10: only a few thousand arrived, and the final `WARN` did. Nothing reported the loss.

Use a larger `queueSize`, set `discardingThreshold` to `0` if you must keep everything (callers then wait when full), and let the app shut down cleanly so the queue is flushed.

### Logging in a hot loop

A log call inside a loop over a million records can fill the disk, cost real money at your log vendor, and slow the code. Log a summary ("imported 1,000,000 rows, 12 failed") and keep per-row detail at `DEBUG`.

:::interview
"Why use SLF4J instead of calling Logback directly?" SLF4J is a facade: your code and libraries depend on one small API, and the application chooses the implementation.
:::

## Recap

- Use an SLF4J logger per class, never `System.out`.
- Choose levels deliberately and configure them per package with `logging.level.*`.
- Use `{}` placeholders, and pass exceptions as the last argument.
- Name custom config `logback-spring.xml`.
- Put a request id in the MDC, remove it in `finally`, and copy it across threads.
- Use structured JSON logs in production, and keep secrets out of them.

## Check yourself

:::qa What does `log.info("a={} b={}", 1)` print?
`a=1 b={}`. The unused placeholder is left as it is, with no error.
:::

:::qa DEBUG is off. Is `buildReport()` called by `log.debug("{}", buildReport())`?
Yes. Java evaluates arguments before the method call. Placeholders only avoid the string formatting. Use `log.atDebug()...addArgument(() -> buildReport())` or check `isDebugEnabled()`.
:::

:::qa How should you log a caught exception so that you keep the stack trace?
Pass the exception as the last argument, for example `log.error("Could not save order {}", id, e)`, without a `{}` for it.
:::

:::qa Why must you remove MDC values in a `finally` block?
The MDC belongs to a thread, and server threads are reused. A value left behind shows up on lines from a different request, which is misleading and can mix up users.
:::

:::qa Every log line shows up twice after you added a custom logger. Why?
The logger has its own appender and also passes events up to the root, which has the same appender. Remove the `appender-ref` from the logger or set `additivity="false"`.
:::
