---
title: Common Errors & Troubleshooting
summary: Read Spring stack traces calmly and fix the errors you will meet most - startup, web, data, security and build.
level: intermediate
---

## Why do we need this?

Your app printed 180 lines of red text and stopped. Somewhere in there is one sentence that says exactly what is wrong. A beginner reads the first line, panics, and pastes the whole thing into a search box. An experienced developer scrolls to the right place and fixes it in two minutes.

```output
org.springframework.beans.factory.BeanCreationException: Error creating bean with name
'mailer' ...: Injection of autowired dependencies failed
Caused by: org.springframework.util.PlaceholderResolutionException:
Could not resolve placeholder 'mail.host' in value "${mail.host}"
```

The top line is nearly useless ("something went wrong while creating something"). The last line is the answer.

Spring errors feel frightening because the framework does so much on your behalf that the failure happens far from your code. The good news: the same twenty or so errors account for most lost afternoons, and each has a recognisable fingerprint. This topic is a field guide to them, plus a method for the ones that are not listed.

:::why
Troubleshooting is a skill with a method: find the real cause, match it to a known pattern, and use Spring's own diagnostic tools instead of guessing.
:::

## The idea in plain words

Think like a doctor. The **symptom** (the app will not start, the request returns 404) is not the disease. You collect evidence (the log, the last `Caused by`, the status code), form one theory, test it with a small change, and only then treat it.

```text
Where does it fail?
  compile  -> read the compiler message
  startup  -> "APPLICATION FAILED TO START" block, or the last "Caused by"
  request  -> status code + the WARN/ERROR line in the server log
  silently -> turn up logging, inspect beans and conditions
```

Change **one** thing at a time. If you change five things and it works, you have learned nothing and probably added four new problems.

## How it works

### Reading a failed startup

Spring Boot has **failure analyzers** that turn common exceptions into a readable block:

```output
***************************
APPLICATION FAILED TO START
***************************

Description:

Web server failed to start. Port 8099 was already in use.

Action:

Identify and stop the process that's listening on port 8099 or configure this
application to listen on another port.
```

If you get this block, read "Description" and "Action" and you are usually done. If you get a raw stack trace, go to the **last** `Caused by:` and then look upward for the first line that mentions **your** package.

### Turning up the lights

| Tool | How | Answers |
|---|---|---|
| Debug mode | `--debug` or `debug=true` | why auto-configuration did or did not apply |
| Log levels | `logging.level.org.springframework.web=debug` | how a request was mapped |
| SQL | `logging.level.org.hibernate.SQL=debug` | what hits the database |
| Security | `logging.level.org.springframework.security=trace` | which filter rejected you |
| Actuator | `/actuator/beans`, `conditions`, `env`, `mappings` | what is really running |

Actuator endpoints other than `health` are not exposed over HTTP by default. Expose them on purpose and protect them; see [Actuator](#/spring/38-actuator-and-monitoring) and [Logging](#/spring/39-logging).

### Startup errors: beans and wiring

**No bean of that type.**

```output
Parameter 0 of constructor in com.example.demo.OrderService required a bean of type
'com.example.demo.PaymentGateway' that could not be found.

Consider defining a bean of type 'com.example.demo.PaymentGateway' in your configuration.
```

Check, in this order: is the class annotated (`@Component`, `@Service`)? Is it inside the package of your `@SpringBootApplication` class or below? Is it excluded by a `@Profile` or `@ConditionalOn...`? For a repository or client library, is the starter on the classpath?

**Two beans of that type.**

```output
Parameter 0 of constructor in com.example.demo.OrderService required a single bean,
but 2 were found:
  - paypalGateway: defined in file [...PaypalGateway.class]
  - stripeGateway: defined in file [...StripeGateway.class]
```

Mark one `@Primary`, or pick with `@Qualifier("stripeGateway")`, or inject `List<PaymentGateway>`. See [dependency injection edge cases](#/spring/06-dependency-injection-edge-cases).

**A circle.**

```output
The dependencies of some of the beans in the application context form a cycle:

┌─────┐
|  orderService defined in file [...OrderService.class]
↑     ↓
|  userService defined in file [...UserService.class]
└─────┘
```

A needs B and B needs A, so neither can be built. Move the shared logic into a third bean, or publish an [event](#/spring/11-application-events). `spring.main.allow-circular-references=true` only hides the design problem.

**Two definitions with one name.**

```output
The bean 'clock', defined in com.example.demo.DemoApplication, could not be registered.
A bean with that name has already been defined in class path resource
[com/example/demo/TimeConfig.class] and overriding is disabled.
```

Rename one `@Bean` method, or delete the duplicate.

(Paths are shortened with `...` in these outputs.)

### Startup errors: configuration

**A missing property** gives the `Could not resolve placeholder` error shown at the top. Add the property, activate the right [profile](#/spring/08-profiles-and-environments), or give a default: `${mail.host:localhost}`.

**A validated properties class** says exactly which key is wrong:

```output
Binding to target com.example.demo.MailProperties failed:

    Property: mail.host
    Value: "null"
    Reason: must not be blank
```

**Broken YAML.**

```output
mapping values are not allowed here
 in 'reader', line 3, column 11:
```

```output
found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for
indentation)
 in 'reader', line 2, column 1:
```

The line and column point at the problem. YAML forbids tabs for indentation.

**No database configured**, although JPA or JDBC is on the classpath:

```output
Failed to configure a DataSource: 'url' attribute is not specified and no embedded
datasource could be configured.

Reason: Failed to determine a suitable driver class
```

Set `spring.datasource.url`, or add an embedded database, or remove the starter you do not need. If the URL *is* in a profile file, check the profile is active: the message ends by telling you which are.

### Startup errors: database and migrations

| Message (the key part) | Meaning and fix |
|---|---|
| `Connection to localhost:5432 refused` | database not running, or wrong host/port |
| `Schema-validation: missing table [author]` | `ddl-auto=validate` and no migration made it |
| `Not a managed type: class ...Thing` | missing `@Entity`, or entity package not scanned |
| `No property 'nmae' found for type 'Author'` | typo in a derived query method |
| `Found non-empty schema(s) "PUBLIC" but no schema history table` | Flyway on an existing database: baseline it |
| `Migration checksum mismatch for migration version 1` | somebody edited an applied migration |

The checksum error in full:

```output
Migration checksum mismatch for migration version 1
-> Applied to database : -2136412799
-> Resolved locally    : 2016946480
Either revert the changes to the migration, or run repair to update the schema history.
```

The fix is almost always to **revert the file** and write a new migration. `repair` only fixes up Flyway's history table (including the recorded checksum); it does not change your tables. See [database migrations](#/spring/32-database-migrations-flyway-liquibase).

### Request errors: what each status usually means

Spring's default JSON hides the reason:

```json
{"timestamp":"2026-12-24T02:45:40.827+00:00","status":405,
 "error":"Method Not Allowed","path":"/users"}
```

The reason is in the **server log**, in a `WARN` line from `DefaultHandlerExceptionResolver`:

```output
Resolved [org.springframework.web.HttpRequestMethodNotSupportedException:
Request method 'GET' is not supported]
```

| Status | Log says | Typical cause |
|---|---|---|
| 400 | `JSON parse error: ...` | malformed JSON or wrong value type |
| 400 | `Failed to convert value ... For input string: "abc"` | `/users/abc` for a `Long` |
| 400 | `Required request parameter 'q' ... is not present` | missing `?q=` |
| 404 | (usually nothing) | wrong URL, or controller not scanned |
| 405 | `Request method 'GET' is not supported` | right path, wrong verb |
| 406 | `No acceptable representation` | cannot write the response type |
| 415 | `Content-Type '...' is not supported` | missing `Content-Type: application/json` |
| 500 | full stack trace at `ERROR` | your code, or one of the cases below |

A classic for 415 is `curl -d` without a header: curl then sends `application/x-www-form-urlencoded`. More on mapping in [request handling](#/spring/15-request-handling), and on making errors readable in [exception handling](#/spring/18-exception-handling).

To see which URL patterns exist, look at `/actuator/mappings`.

### Data errors at runtime

```output
org.hibernate.LazyInitializationException: failed to lazily initialize a collection of
role: com.example.demo.Author.books: could not initialize proxy - no Session
```

You touched a lazy collection after the transaction ended. Fetch it inside the transaction (`JOIN FETCH`, `@EntityGraph`) or map to a DTO there. See [N+1 and JPA performance](#/spring/29-n-plus-one-and-jpa-performance).

```output
InvalidDataAccessApiUsageException: Executing an update/delete query
```

A `@Modifying` query ran without a transaction. Add `@Transactional` on the calling service method. See [transactions](#/spring/30-transactions).

```output
DataIntegrityViolationException: could not execute statement [Unique index or primary
key violation: ...]
```

A database constraint said no. That is the constraint doing its job: translate it into a `409 Conflict`.

```output
SQLTransientConnectionException: HikariPool-1 - Connection is not available, request
timed out after 2005ms (total=1, active=1, idle=0, waiting=0)
```

Every pooled connection is busy. Usual causes: long transactions, slow remote calls inside `@Transactional`, or one request needing two connections. Making the pool bigger usually only delays the failure. See [connection pools](#/spring/25-jdbc-datasource-and-connection-pools).

### Security errors

| Symptom | Likely cause |
|---|---|
| everything returns 401 after adding the starter | default security is on |
| browser is redirected to `/login` | default form login |
| `POST` fails, `GET` works, correct password | CSRF protection |
| 403 with a valid token | role or scope names do not match (`ROLE_` prefix) |
| `invalid_token` in `WWW-Authenticate` | expired, wrong key or malformed JWT |

With only the starter added, the console prints a password for the user `user`:

```output
Using generated security password: 44eac758-bb13-4d91-aae9-f3ebcc6964cb

This generated password is for development use only. Your security configuration must
be updated before running your application in production.
```

For resource servers, always read the `WWW-Authenticate` response header; it often says exactly what was rejected. See [Spring Security basics](#/spring/34-spring-security-basics) and [JWT](#/spring/35-jwt-and-stateless-authentication).

### Build and packaging errors

| Message | Fix |
|---|---|
| `package javax.persistence does not exist` | Boot 3 uses `jakarta.persistence` |
| `no main manifest attribute, in app.jar` | build with `spring-boot-maven-plugin` |
| `UnsupportedClassVersionError` | compiled with a newer Java than runs it |

```output
java.lang.UnsupportedClassVersionError: Hello has been compiled by a more recent version
of the Java Runtime (class file version 66.0), this version of the Java Runtime only
recognizes class file versions up to 65.0
```

Class version 61 is Java 17, 65 is Java 21, and 66 is Java 22. Check `java -version` on the machine (or the Docker base image) that runs the jar. See [Docker and deployment](#/spring/43-docker-and-deployment).

## Edge cases & gotchas

### The controller exists but you get 404

```text
com.example.demo.DemoApplication          <- scanning starts here
com.example.other.OrphanController        <- not below it: never found
```

```output
{"status":404,"error":"Not Found","path":"/orphan"}
```

(Timestamp removed.) There is no warning at all. Move the class under the application's package, or widen `scanBasePackages`. The same silence applies to services, though those at least fail loudly when something needs them.

### `@Controller` instead of `@RestController`

```java
@Controller
public class PageController {
    @GetMapping("/hello")
    String hello() { return "hello"; }     // ❌ treated as a VIEW NAME
}
```

With no template engine this returned status 500 and logged:

```output
Circular view path [hello]: would dispatch back to the current handler URL [/hello]
again. Check your ViewResolver setup!
```

Use `@RestController`, or add `@ResponseBody`.

### 406 because your object has no getters

```java
public class Profile {
    private final String nickname = "sam";    // no getter
}

@GetMapping("/profile") Profile profile() { return new Profile(); }
```

```output
{"status":406,"error":"Not Acceptable","path":"/profile"}
Resolved [org.springframework.web.HttpMediaTypeNotAcceptableException:
No acceptable representation]
```

The status suggests a problem with the client's `Accept` header. In fact Jackson found no properties to write, so Spring concluded that no converter can produce JSON. Add getters or use a `record`.

### A correct password gets 401 on `POST`

With default security, the same credentials gave:

```output
GET  /search?q=1   (user + password)   -> 200
POST /users        (user + password)   -> 401
```

The CSRF filter runs **before** the password is checked, and it rejects the request with 403. That error is then forwarded to `/error`, which is protected too, and you are not authenticated there, so the client receives 401. (If `/error` is `permitAll()`, you see the 403.) For a stateless API that does not use cookies, disable CSRF. For browser sessions, send the token. See [security basics](#/spring/34-spring-security-basics).

### "Name for argument of type ... not specified"

```output
java.lang.IllegalArgumentException: Name for argument of type [java.lang.Long] not
specified, and parameter name information not available via reflection. Ensure that the
compiler uses the '-parameters' flag.
```

`@PathVariable Long id` needs the name `id` at runtime, and plain `javac` throws names away. The Spring Boot parent POM and Gradle plugin add `-parameters` for you, so this usually means an IDE or a hand-written build compiled the class. Rebuild with your build tool, turn the flag on in the IDE, or write `@PathVariable("id")`.

### Two handlers that only look different

```java
@GetMapping("/users/{id}") String a(@PathVariable String id) { ... }
@GetMapping("/users/{id}") String b(@PathVariable String id) { ... }
```

Identical patterns fail at **startup**:

```output
Ambiguous mapping. Cannot map 'userController' method
com.example.demo.UserController#a(String)
to {GET [/users/{id}]}: There is already 'userController' bean method
com.example.demo.UserController#b(String) mapped.
```

But `/things/{id}` and `/things/{name}` are different strings, so the app **starts**, and fails only when a request arrives:

```output
java.lang.IllegalStateException: Ambiguous handler methods mapped for '/things/1'
```

One test per route catches this before your users do.

### A two-way relationship serialised to JSON

```output
JsonMappingException: Document nesting depth (1001) exceeds the maximum allowed (1000,
from `StreamWriteConstraints.getMaxNestingDepth()`) (through reference chain:
...Author["books"]->...Book["author"]->...Author["books"]->...
```

`Author` contains books, each book contains its author, and so on. Older Jackson versions ended in `StackOverflowError`. Do not return entities: map to [DTOs](#/spring/16-responses-json-and-dtos).

### A missing environment variable that does not look missing

With `jwt-secret: ${JWT_SECRET}` in `application.yml`, the variable unset, and a validated `@ConfigurationProperties` class:

```output
    Property: app.security.jwtSecret
    Value: "${JWT_SECRET}"
    Reason: size must be between 32 and 2147483647
```

`@Value` would have failed with "Could not resolve placeholder". `@ConfigurationProperties` binding instead keeps the **literal text** `${JWT_SECRET}`. Without a size check, your secret would be that string. Validate important properties.

### It works in the IDE but not from the jar

- Reading a classpath resource with `getFile()` works in `target/classes` and throws `FileNotFoundException` inside a jar. Use `getInputStream()`.
- The IDE may set environment variables or an active profile in its run configuration. The terminal does not have them.
- A stale `target` folder can keep a deleted class or an old property file. Run `./mvnw clean verify`.

### The setting that does nothing

A misspelled property such as `spring.jpa.open-in-veiw=false` is silently ignored: no error, no warning. If a setting seems to have no effect, check the exact name, check `/actuator/env` to see which source wins, and remember that environment variables and command line arguments override your files. See [configuration](#/spring/07-configuration-and-properties).

### `@Transactional`, `@Async` or `@Cacheable` is ignored

No error at all, the annotation just does nothing. The usual cause is **self-invocation**: a method calling another method of the same object bypasses the proxy. Private and `final` methods are not intercepted either (and a `final` method called on a class-based proxy may even hit a `NullPointerException`, because the proxy's own fields are never set). See [AOP](#/spring/10-aop-aspect-oriented-programming).

:::warn Do not "fix" by force
`spring.main.allow-circular-references`, `allow-bean-definition-overriding`, `flyway repair` and `ddl-auto=update` all make a message disappear. Make sure you understand the message first.
:::

:::interview How do you debug a startup failure?
Read the failure analyzer block or the last `Caused by`, find the first frame from your own code, check recent changes and the active profiles, and use `--debug` or the Actuator `conditions` report for auto-configuration questions.
:::

## Recap

- Read the **last** `Caused by` and the "Description / Action" block before anything else.
- For request errors, the reason is in the server log (`Resolved [...]`), not in the default JSON body.
- 404 with no warning often means the class is outside the scanned package.
- Surprises to remember: 406 for objects without getters, 401 for a CSRF failure, 500 for a `@Controller` returning a string.
- Use `--debug`, log levels and Actuator to look inside instead of guessing.
- Change one thing at a time, and keep a small reproducing test.

## Check yourself

:::qa The app fails with `Error creating bean with name 'orderController'` and three nested causes. Where do you look first?
At the last `Caused by`. The outer messages only say which beans could not be created because something deeper failed.
:::

:::qa A `GET` endpoint works with your password but `POST` answers 401. What is going on?
CSRF protection. The CSRF filter rejects the `POST` before authentication happens, and the protected `/error` page turns that 403 into a 401. Disable CSRF for a stateless token API, or send the CSRF token.
:::

:::qa Your endpoint returns 406 even though the client sends `Accept: */*`. What do you check?
That the returned object has serialisable properties (getters or record components). With none, Spring finds no converter able to write it.
:::

:::qa Flyway reports a checksum mismatch after you fixed a typo in `V1__init.sql`. What should you do?
Restore `V1` exactly, and make the change in a new migration `V2__...`. Use `repair` only when you are sure the database already matches the new file.
:::

:::qa A new `@Service` is reported as "bean that could not be found". Name two likely causes.
It is outside the application's base package, or it is excluded by a profile or condition. A missing stereotype annotation is another.
:::
