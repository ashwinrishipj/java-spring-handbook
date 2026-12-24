---
title: Testing Spring Boot Applications
summary: Unit tests, test slices, full-context tests and Testcontainers - what to use when, and the traps that make tests lie.
level: intermediate
---

## Why do we need this?

You add a small feature. To check it, you start the app, open a terminal, log in, send a `curl`, look at the database, and restart. Then you change one line and do it all again. After a week you stop checking the old features at all, and one day a customer finds out that registration has been broken since Tuesday.

```bash
# the "before": testing by hand, every single time
curl -X POST localhost:8080/users -d '{"email":"ann@example.com"}' \
     -H 'Content-Type: application/json'
# ...now open the database and look. Then try a bad email. Then a duplicate...
```

An automated test is that same check, written down once. It runs in seconds, it never gets bored, and it fails loudly the moment someone breaks the behaviour.

Spring applications add a twist. Much of what your code does is done *by the framework*: JSON conversion, validation, transactions, security rules, query generation. A plain Java test cannot see any of that. Spring Boot therefore gives you a ladder of testing tools, from "just my class, no Spring" to "the whole application with a real database".

:::why
Tests let you change code without fear, and Spring Boot's test tools let you check the framework's part of the behaviour without starting everything every time.
:::

## The idea in plain words

Think of testing a car. You can test a brake pad on a bench (fast, cheap, very precise). You can test the braking system with the wheels attached but no engine. Or you can drive the whole car around a track (slow, expensive, but it proves the parts work together).

You want many bench tests, some system tests, and a few laps of the track. This shape is called the **test pyramid**.

```text
          /\           few     @SpringBootTest + real database
         /  \                  (slow, proves the wiring)
        /----\         some    slices: @WebMvcTest, @DataJpaTest, ...
       /      \                (one layer, real framework behaviour)
      /--------\       many    plain JUnit + Mockito
     /          \              (milliseconds, your logic only)
```

A **slice** is a Spring context that loads only one layer. A **mock** is a stand-in object that you script: "when asked this, answer that".

## How it works

### What you get for free

One dependency brings the whole toolbox:

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-test</artifactId>
  <scope>test</scope>
</dependency>
```

| Library | What it does |
|---|---|
| JUnit 5 (Jupiter) | runs tests: `@Test`, `@BeforeEach`, `@ParameterizedTest` |
| AssertJ | readable assertions: `assertThat(x).isEqualTo(y)` |
| Mockito | mocks and spies |
| Spring Test | `MockMvc`, context loading and caching |
| JSONassert, JsonPath | checking JSON |
| Awaitility | waiting for asynchronous work |

### The code under test

A tiny registration feature. Note that `Clock` is injected instead of calling `Instant.now()` directly, so tests can freeze time.

```java title="UserService.java"
@Service
public class UserService {
    private final UserRepository users;
    private final Clock clock;

    public UserService(UserRepository users, Clock clock) {
        this.users = users;
        this.clock = clock;
    }

    public User register(String email) {
        String clean = email.strip().toLowerCase();
        if (users.existsByEmail(clean)) {
            throw new DuplicateEmailException(clean);
        }
        return users.save(new User(clean, clock.instant()));
    }
}
```

`User` is a JPA entity with a unique `email` column, `UserRepository` is a Spring Data repository, `clock` is a `@Bean` returning `Clock.systemUTC()`, and `DuplicateEmailException` carries `@ResponseStatus(HttpStatus.CONFLICT)`.

### Level 1: plain unit tests with Mockito

No Spring at all. You create the object with `new` and hand it fakes. This is why [constructor injection](#/spring/03-ioc-and-dependency-injection) matters: it makes this possible.

```java title="UserServiceTest.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class UserServiceTest {

    static final Instant NOW = Instant.parse("2026-01-15T10:00:00Z");

    @Mock UserRepository users;
    UserService service;

    @BeforeEach
    void setUp() {
        service = new UserService(users, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @Test
    void storesTheEmailTrimmedAndLowerCased() {
        when(users.save(any(User.class))).thenAnswer(call -> call.getArgument(0));

        service.register("  Ann@Example.COM ");

        var saved = ArgumentCaptor.forClass(User.class);
        verify(users).save(saved.capture());
        assertThat(saved.getValue().getEmail()).isEqualTo("ann@example.com");
        assertThat(saved.getValue().getCreatedAt()).isEqualTo(NOW);
    }

    @Test
    void refusesADuplicate() {
        when(users.existsByEmail("ann@example.com")).thenReturn(true);

        assertThatThrownBy(() -> service.register("ann@example.com"))
                .isInstanceOf(DuplicateEmailException.class)
                .hasMessageContaining("ann@example.com");
        verify(users, never()).save(any());
    }
}
```

Line by line:

- `@ExtendWith(MockitoExtension.class)` creates the `@Mock` fields before each test and reports unused stubs.
- `when(...).thenReturn(...)` is **stubbing**: scripting the fake.
- `ArgumentCaptor` grabs the object your code passed to the mock, so you can inspect it.
- `verify(users, never()).save(any())` asserts that something did **not** happen.
- `Clock.fixed` makes "now" a constant, so the assertion on `createdAt` can be exact.

### Level 2a: the web slice with `@WebMvcTest`

The controller's job is mostly HTTP: URLs, status codes, JSON, validation. Calling `controller.register(...)` as a Java method tests none of that. `@WebMvcTest` starts only the web layer and gives you `MockMvc`, which pushes fake HTTP requests through the real Spring MVC machinery without opening a network port.

```java title="UserControllerTest.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@WebMvcTest(UserController.class)
class UserControllerTest {

    @Autowired MockMvc mvc;
    @Autowired MockMvcTester tester;
    @MockitoBean UserService service;

    @Test
    void registersAUser() throws Exception {
        when(service.register("ann@example.com"))
                .thenReturn(new User("ann@example.com", Instant.EPOCH));

        mvc.perform(post("/users")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email": "ann@example.com"}"""))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value("ann@example.com"));
    }

    @Test
    void rejectsABadEmail() throws Exception {
        mvc.perform(post("/users")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email": "nope"}"""))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(service);
    }

    @Test
    void sameThingInAssertJStyle() {
        when(service.register("ann@example.com"))
                .thenThrow(new DuplicateEmailException("ann@example.com"));

        assertThat(tester.post().uri("/users")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email": "ann@example.com"}"""))
                .hasStatus(409);
    }
}
```

`@MockitoBean` puts a Mockito mock into the context in place of the real bean. It arrived in Spring Framework 6.2 (Boot 3.4). Older code uses `@MockBean`, which is deprecated since Boot 3.4.

`MockMvcTester` is the AssertJ-style wrapper, also new in Boot 3.4. Use whichever reads better to your team.

What a web slice loads:

| Included | Not included |
|---|---|
| `@Controller`, `@RestController` | `@Service`, `@Repository`, `@Component` |
| `@ControllerAdvice`, `@JsonComponent` | JPA, DataSource |
| `Filter`, `WebMvcConfigurer`, converters | most of your `@Configuration` classes |

### Level 2b: the database slice with `@DataJpaTest`

This loads entities, repositories, the `DataSource` and your migration tool, and nothing web-related. Each test runs in a transaction that is **rolled back** at the end, so tests do not see each other's rows.

```java title="UserRepositoryTest.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.dao.DataIntegrityViolationException;

@DataJpaTest
class UserRepositoryTest {

    @Autowired UserRepository users;
    @Autowired TestEntityManager em;

    @Test
    void findsByEmail() {
        em.persist(new User("ann@example.com", Instant.now()));
        em.flush();
        em.clear(); // forget cached objects, so the next line really queries

        assertThat(users.findByEmail("ann@example.com")).isPresent();
    }

    @Test
    void emailIsUnique() {
        users.saveAndFlush(new User("ann@example.com", Instant.now()));

        assertThatThrownBy(() ->
                users.saveAndFlush(new User("ann@example.com", Instant.now())))
                .isInstanceOf(DataIntegrityViolationException.class);
    }
}
```

`TestEntityManager` is a helper for setting up data without going through the repository you are testing. The `flush()` and `clear()` pair matters: see the edge cases.

If H2 is on the test classpath, the slice swaps your `DataSource` for an in-memory one, even if your properties point at a real database. A database you connect through Testcontainers is left alone (Boot 3.4+). To keep any other real database, or for Testcontainers on older 3.x versions, add `@AutoConfigureTestDatabase(replace = Replace.NONE)`.

### Level 3: the whole application

`@SpringBootTest` loads everything, the way production does. With `RANDOM_PORT` it also starts a real server, and `TestRestTemplate` talks to it over real HTTP.

```java title="RegistrationIT.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpStatus;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RegistrationIT {

    @Autowired TestRestTemplate rest;
    @Autowired UserRepository users;

    @AfterEach
    void cleanUp() {
        users.deleteAll(); // the server commits for real, so we tidy up
    }

    @Test
    void secondRegistrationConflicts() {
        var body = Map.of("email", "ann@example.com");

        var first = rest.postForEntity("/users", body, String.class);
        var second = rest.postForEntity("/users", body, String.class);

        assertThat(first.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(second.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }
}
```

`TestRestTemplate` does not throw on 4xx or 5xx, so you can assert on the status. The `IT` suffix means "integration test": by default only Maven's **failsafe** plugin runs those (see the edge cases).

| `webEnvironment` | Server? | Call it with |
|---|---|---|
| `MOCK` (default) | no | `MockMvc` + `@AutoConfigureMockMvc` |
| `RANDOM_PORT` | yes, free port | `TestRestTemplate`, `WebTestClient` |
| `DEFINED_PORT` | yes, `server.port` | avoid: ports clash |
| `NONE` | no web at all | call beans directly |

### Testcontainers: a real database in Docker

H2 is convenient but it is **not** your production database. **Testcontainers** starts a throwaway PostgreSQL (or Kafka, Redis, ...) in Docker for the test run, then removes it.

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-testcontainers</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>junit-jupiter</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>postgresql</artifactId>
  <scope>test</scope>
</dependency>
```

```java
@DataJpaTest
@Testcontainers
class UserRepositoryPostgresTest {

    @Container                 // start before the tests, stop after them
    @ServiceConnection         // fill in url, username and password
    static PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17-alpine");

    @Autowired UserRepository users;

    // ...tests as before, now against real PostgreSQL
}
```

A fresh container is an empty database. The tables must come from [Flyway or Liquibase](#/spring/32-database-migrations-flyway-liquibase), or from `spring.jpa.hibernate.ddl-auto=create-drop` in the test.

`@ServiceConnection` (Boot 3.1+) understands common containers. For anything it does not know, publish the values yourself:

```java
static GenericContainer<?> mail =
        new GenericContainer<>("mailhog/mailhog").withExposedPorts(1025);

@DynamicPropertySource
static void mailProps(DynamicPropertyRegistry registry) {
    registry.add("spring.mail.host", mail::getHost);
    registry.add("spring.mail.port", () -> mail.getMappedPort(1025));
}
```

(Remember to start that container too, with `@Container` on the field.) The [capstone](#/spring/46-capstone-building-a-complete-api) shows a second style: declare the container as a `@Bean` in a `@TestConfiguration` and `@Import` it.

### Other useful slices

`@RestClientTest` tests code that [calls other services](#/spring/21-calling-other-services-rest-clients), with a fake server instead of the internet:

```java title="RateClientTest.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.client.RestClientTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;

@RestClientTest(RateClient.class)
class RateClientTest {

    @Autowired RateClient client;
    @Autowired MockRestServiceServer server;

    @Test
    void readsARate() {
        server.expect(requestTo("https://rates.example.com/rates/EUR"))
                .andRespond(withSuccess("""
                        {"currency": "EUR", "value": 1.08}""",
                        MediaType.APPLICATION_JSON));

        assertThat(client.rate("EUR").value()).isEqualByComparingTo("1.08");
        server.verify();
    }
}
```

`RateClient` is a `@Component` that builds its `RestClient` from the injected `RestClient.Builder`. If it called `RestClient.create()`, the fake server could not intercept anything.

`@JsonTest` checks your JSON shape, which is a contract with your clients:

```java title="RateJsonTest.java"
package demo;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.json.JsonTest;
import org.springframework.boot.test.json.JacksonTester;

@JsonTest
class RateJsonTest {

    @Autowired JacksonTester<RateClient.Rate> json;

    @Test
    void writesTheFieldNamesClientsExpect() throws Exception {
        var written = json.write(new RateClient.Rate("EUR", new BigDecimal("1.08")));

        assertThat(written).extractingJsonPathStringValue("$.currency").isEqualTo("EUR");
        assertThat(written).hasJsonPathNumberValue("$.value");
    }
}
```

There are also `@DataJdbcTest`, `@JdbcTest`, `@DataMongoTest`, `@DataRedisTest` and `@WebFluxTest`.

### Testing secured endpoints

With `spring-security-test` you can pretend to be logged in:

```java
@Test
@WithMockUser(roles = "ADMIN")            // fake user, no password involved
void adminCanDelete() throws Exception {
    mvc.perform(delete("/users/1").with(csrf()))   // CSRF token for unsafe methods
            .andExpect(status().isNoContent());
}

@Test
void tokenUser() throws Exception {
    mvc.perform(get("/orders")
                    .with(jwt().jwt(j -> j.subject("alice"))
                            .authorities(new SimpleGrantedAuthority("ROLE_CUSTOMER"))))
            .andExpect(status().isOk());
}
```

`jwt()` comes from `SecurityMockMvcRequestPostProcessors`. It skips token decoding and places an authenticated user directly in the security context. Always also test the **unhappy** cases: anonymous gets 401, the wrong role gets 403.

### Logs, waiting and many inputs

```java title="MiscTest.java"
package demo;

import static java.time.Duration.ofSeconds;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.LoggerFactory;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

@ExtendWith(OutputCaptureExtension.class)
class MiscTest {

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "\t"})
    void blankInputs(String input) {
        assertThat(input.isBlank()).isTrue();
    }

    @Test
    void logsSomething(CapturedOutput output) {
        LoggerFactory.getLogger(getClass()).warn("low stock for MUG-1");

        assertThat(output).contains("low stock for MUG-1");
    }

    @Test
    void waitsForBackgroundWork() {
        var done = new AtomicBoolean();
        CompletableFuture.runAsync(() -> done.set(true));

        await().atMost(ofSeconds(2)).untilTrue(done);
    }
}
```

- `@ParameterizedTest` runs one test body for several inputs.
- `OutputCaptureExtension` lets you assert on what was logged.
- `await()` polls until a condition is true. Use it for [`@Async` work](#/spring/12-async-and-scheduling), [events](#/spring/11-application-events) and messaging. Never use `Thread.sleep`: it is either too short (flaky) or too long (slow).

### Running the tests

```bash
./mvnw test      # surefire: classes named *Test, *Tests, Test*, *TestCase
./mvnw verify    # also failsafe: *IT, IT*, *ITCase (plugin must be declared)
```

```xml title="pom.xml"
<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-failsafe-plugin</artifactId>
</plugin>
```

With `spring-boot-starter-parent`, that is all you need: the parent already configures the plugin's version and goals.

## Edge cases & gotchas

### Your test `application.properties` replaces the main one

```properties title="src/main/resources/application.properties"
app.greeting=from-main
app.other=main-only
```

```properties title="src/test/resources/application.properties"
app.greeting=from-test
```

A test printing both values through `Environment` shows:

```output
greeting=from-test other=null
```

`app.other` did not fall back to the main file. Both files have the same classpath name, so only the first one found (the test one) is read. Every other setting you had in the main file is silently gone.

:::edge Fix
Name the test file `application-test.properties` and add `@ActiveProfiles("test")`. A profile file is *added on top* of the main one. See [Profiles](#/spring/08-profiles-and-environments).
:::

### `@WebMvcTest` cannot find your service

```java
@WebMvcTest(UserController.class)
class UserControllerTest { @Test void x() {} }     // ❌ no mock for UserService
```

```output
Caused by: org.springframework.beans.factory.NoSuchBeanDefinitionException: No qualifying
bean of type 'demo.UserService' available: expected at least 1 bean which qualifies as
autowire candidate. Dependency annotations: {}
```

(Line wrapped here.) The slice does not load services. Add `@MockitoBean UserService service;`. Do not "fix" it by switching to `@SpringBootTest`: you would pay for the whole application to test one controller.

### Your security rules may be missing from the slice

Your `SecurityFilterChain` lives in a `@Configuration` class, which a web slice does not load. Boot's **default** security applies instead. Real results from the same controller, with a config that permits `/users/**` and disables CSRF:

| Request | Without `@Import` | With `@Import(SecurityConfig.class)` |
|---|---|---|
| anonymous GET `/users/x` | 401 | 404 (allowed, no such route) |
| anonymous POST `/users` | 403 | 400 (allowed, body invalid) |
| `@WithMockUser` POST | 403 | 400 |
| same plus `.with(csrf())` | 400 | 400 |

Add `@Import(SecurityConfig.class)`, or your tests check rules that do not exist in production.

### A `@Transactional` test can hide real bugs

`@DataJpaTest` (and any `@Transactional` test) rolls back. Hibernate delays SQL until **flush**, and a rollback means the flush may never happen.

```java
@Test
void passesButIsWrong() {
    repo.save(new User("a@x.com", now));
    var u = repo.save(new User("c@x.com", now));
    u.setEmail("a@x.com");          // breaks the unique constraint... silently
}                                   // ✅ green: the UPDATE was never sent

@Test
void honest() {
    repo.saveAndFlush(new User("b@x.com", now));
    var u = repo.saveAndFlush(new User("d@x.com", now));
    u.setEmail("b@x.com");
    repo.flush();                   // throws DataIntegrityViolationException
}
```

(`setEmail` is added only for this demonstration.) Also remember that `findById` right after `save` returns **the same object** from Hibernate's cache, without any `SELECT`. Call `flush()` and `clear()` when you want to test the mapping and the query for real.

### Lazy loading works in the test, fails in production

```java
@Test
@Transactional
void insideTestTx() {
    var u = repo.save(new User("l@x.com", now));
    em.flush();
    em.clear();
    repo.findById(u.getId()).orElseThrow().getTags().size();   // fine
}

@Test
void withoutTestTx() {
    var u = repo.save(new User("m@x.com", now));
    var loaded = repo.findById(u.getId()).orElseThrow();
    loaded.getTags().size();        // LazyInitializationException
}
```

(Here `User` has a lazy `tags` collection, and both tests live in a `@SpringBootTest`. A `@DataJpaTest` makes every test transactional, so there you switch it off with `@Transactional(propagation = Propagation.NOT_SUPPORTED)`.) The test's transaction keeps the persistence session open, so lazy collections load happily. Production code without that transaction explodes. Test service methods **without** `@Transactional` on the test when you care about this. See [JPA performance](#/spring/29-n-plus-one-and-jpa-performance).

### With a real server, the test transaction is not shared

```java
@SpringBootTest(webEnvironment = RANDOM_PORT)
class ServerTest {
    @Test @Transactional
    void confusing() {
        var seeded = repo.save(new User("seed@x.com", now));
        rest.getForEntity("/users/" + seeded.getId() + "/email", String.class);
        rest.postForEntity("/users", "posted@x.com", String.class);
    }
}
```

In a run of this pattern, the GET answered **500** (the server could not find the user), and afterwards the table still contained `posted@x.com` but not `seed@x.com`.

The server handles requests on **other threads** with their own transactions. It cannot see your uncommitted rows, and what it commits is not rolled back by your test. With `RANDOM_PORT`, commit your setup data and clean up afterwards.

### Every different setup starts another context

Spring **caches** contexts between test classes and reuses one only if the configuration is identical. Four test classes, printing the identity of their context:

```output
CTX A 1541075662
CTX B 1541075662
CTX Mock 1308652091
CTX Nested 883782927
```

`A` and `B` are plain `@SpringBootTest` and share. Adding one `@MockitoBean` (`Mock`) or one nested `@TestConfiguration` (`Nested`) forces a new context. So do different `properties`, `@ActiveProfiles` or `@Import` values. `@DirtiesContext` throws a context away on purpose and is the classic reason a suite takes ten minutes.

:::tip
Put your common test setup in one base class or one composed annotation, so that most tests share one context.
:::

### `MockMvc` is not a real server

Two surprises. First, an exception nobody maps does not become a 500 response. `MockMvc` throws it at your test:

```output
jakarta.servlet.ServletException: Request processing failed:
demo.UserNotFoundException: No user 9
```

Second, the default error JSON is produced by forwarding to `/error`, which `MockMvc` does not do. A request with a bad path variable gives `status=400 body=[]`, while a real server returns a JSON body. Test error bodies with your own `@RestControllerAdvice` (which `MockMvc` does run) or with `RANDOM_PORT`. See [exception handling](#/spring/18-exception-handling).

### An unstubbed mock answers quietly

```java
var repo = mock(UserRepository.class);
System.out.println("count=" + repo.count()
        + " findById=" + repo.findById(1L)
        + " findAll=" + repo.findAll()
        + " save=" + repo.save(user));
```

```output
count=0 findById=Optional.empty findAll=[] save=null
```

`save` returns `null`, not the object you passed. A forgotten stub often shows up as a `NullPointerException` a few lines later. Stub it with `thenAnswer(call -> call.getArgument(0))`. In a `@WebMvcTest`, an unstubbed service method that returns a `String` gives a **200 with an empty body**.

### Three Mockito traps

```java
// 1. spy + when(...) calls the REAL method while you are stubbing
var list = spy(new ArrayList<String>());
when(list.get(0)).thenReturn("x");       // ❌ IndexOutOfBoundsException
doReturn("x").when(list).get(0);         // ✅ does not call the real method

// 2. mixing matchers and raw values
when(map.getOrDefault(any(), "x")).thenReturn("y");      // ❌ InvalidUseOf...
when(map.getOrDefault(any(), eq("x"))).thenReturn("y");  // ✅ all matchers

// 3. stubbing something the test never uses (with MockitoExtension)
when(repo.count()).thenReturn(1L);       // ❌ UnnecessaryStubbingException
```

The third one is a feature: an unused stub usually means the test no longer checks what you think it checks.

### Tests that never run

```java
import org.junit.Test;               // ❌ JUnit 4, picked by your IDE's auto-import

public class OldImportTest {
    @Test
    public void alwaysFails() { throw new AssertionError("I never run"); }
}
```

This project had JUnit 4 on the classpath (some libraries pull it in) and no JUnit "vintage" engine. The build said **BUILD SUCCESS** around it: the test was simply never executed. Import `org.junit.jupiter.api.Test`.

The same silence hits a class named `SomethingIT` when only `mvn test` runs and failsafe is not configured. Check the "Tests run:" count, not only the green tick.

### Testcontainers without Docker

```output
java.lang.IllegalStateException: Could not find a valid Docker environment.
Please see logs and check configuration
```

With `@Container` on a field, it shows up under a `ContainerFetchException: Can't get Docker image`. If the container is a `@Bean`, it is buried inside a "Failed to load ApplicationContext" stack trace. Either way, read to the **last** `Caused by`. Start Docker, or make sure your CI runner offers it.

:::interview Mock or real database?
Mock the repository when you test business rules. Use a real database (Testcontainers) when you test queries, constraints, locking or migrations: a mock will happily "pass" a query that is not even valid SQL.
:::

## Recap

- Many plain unit tests, some slices, a few full-context tests.
- `@WebMvcTest` for HTTP behaviour, `@DataJpaTest` for persistence, `@SpringBootTest` for wiring. Slices load only their layer: mock the rest with `@MockitoBean`.
- Use Testcontainers with `@ServiceConnection` to test against the real database engine.
- A `@Transactional` test can hide flush, constraint and lazy-loading bugs. With `RANDOM_PORT` the server does not share your transaction.
- A test `application.properties` shadows the main one. Prefer a `test` profile.
- Each unique context configuration is a new context: keep them uniform.
- Check that your tests actually run: imports, names, and the test count.

## Check yourself

:::qa A `@DataJpaTest` saves two users with the same email using `save()`, then ends. With generated ids from a sequence, does it fail?
Not necessarily. With a sequence, Hibernate can delay the `INSERT`s until flush, and the test rolls back without flushing. Call `saveAndFlush` (or `flush()`) to force the SQL and see the constraint violation.
:::

:::qa Your `@WebMvcTest` POST returns 403 although your security config disables CSRF. Why?
The slice probably did not load your security configuration, so Boot's default chain (with CSRF on) applies. Add `@Import(SecurityConfig.class)`.
:::

:::qa What does `mock(UserRepository.class).save(user)` return?
`null`. Mocks return "empty" values: `0`, `false`, empty collections, `Optional.empty()`, and `null` for other objects.
:::

:::qa Why might adding one `@MockitoBean` to one test class make the whole suite slower?
The set of mocked beans is part of the context cache key. That class now needs its own context, which has to be started separately.
:::

:::qa A test class `PaymentIT` contains a failing test, but `mvn test` is green. Why?
Surefire ignores the `*IT` naming pattern. Declare `maven-failsafe-plugin` and run `mvn verify`.
:::
