---
title: Why Spring and Spring Boot?
summary: The story of plain Java apps, heavyweight J2EE, Spring's IoC and Spring Boot's auto-configuration, and how the pieces of the ecosystem fit.
level: beginner
---

## Why do we need this?

Imagine you are building an online shop in plain Java. A web request arrives, and you need a controller to handle it. The controller needs a service. The service needs a repository. The repository needs a database connection. So you write this:

```java title="PlainJavaShop.java"
public class OrderController {
    // ❌ bad: the controller decides HOW its helpers are built
    private final OrderService service = new OrderService();

    public String placeOrder(long productId) {
        return service.place(productId);
    }
}

public class OrderService {
    private final OrderRepository repo = new OrderRepository();   // hard-wired

    public String place(long productId) {
        repo.save(productId);
        return "ok";
    }
}

public class OrderRepository {
    private final DbConnection con =
        new DbConnection("jdbc:mysql://localhost/shop", "root", "secret"); // hard-wired

    public void save(long productId) { /* use con */ }
}
```

This works, until it hurts:

- You cannot **test** `OrderService` without a real database, because it builds its own `OrderRepository`.
- You cannot **swap** MySQL for an in-memory database without editing source code in three places.
- The database password is **hard-coded** in a class.
- Who closes the connection? Who makes sure only one `OrderService` exists? Every team invents its own answer.
- Add 200 more classes and nobody knows what is connected to what.

In the early 2000s the official answer was **J2EE** (Enterprise JavaBeans). It solved some of this, but you needed a huge application server, piles of XML, special interfaces on every class, and you could not run your code without the server. Developers hated it.

**Spring** was created as a lightweight alternative: write ordinary Java classes (POJOs) and let a *container* create and connect them. Later, **Spring Boot** removed the remaining setup pain.

:::why
Spring exists so you stop wiring objects together by hand and just describe your classes; Spring Boot exists so you stop writing the setup around Spring too.
:::

## The idea in plain words

Think of a restaurant. In the "plain Java" version, every waiter also buys vegetables, cooks, and washes dishes. In the Spring version, there is a **manager** (the container). Each person declares what they need ("I need a chef"), and the manager hires, introduces and replaces people. The waiter never says *which* chef; just "a chef".

That manager is Spring's **IoC container** (Inversion of Control: control over object creation is inverted, moved from your code to the framework). The act of handing a needed object to a class is **Dependency Injection (DI)**. The next topic digs into both.

Spring Boot is the **franchise starter kit** on top: it arrives with the kitchen already built, standard recipes, a sign on the door and the lights on. You only change what is special about *your* restaurant.

The same shop with Spring (details come in later topics):

```java title="WithSpring.java"
@RestController
class OrderController {
    private final OrderService service;               // "I need an OrderService"
    OrderController(OrderService service) { this.service = service; }
}

@Service
class OrderService {
    private final OrderRepository repo;               // "I need a repository"
    OrderService(OrderRepository repo) { this.repo = repo; }
}
```

No `new` anywhere. Replace the repository with a fake in tests? Just pass a fake to the constructor.

## How it works

### The history in four steps

| Era | How apps were built | Main pain |
|---|---|---|
| Plain Java | `new` everywhere, manual wiring | Tight coupling, no tests, config in code |
| J2EE / EJB (1999-2004) | App server, EJB interfaces, deployment descriptors | Heavy, slow, hard to test outside the server |
| Spring Framework (2003+) | POJOs + IoC container + XML (later annotations) | Lots of XML, version matching, manual setup |
| Spring Boot (2014+) | Starters, auto-configuration, embedded server | Opinionated; "magic" must be learned |

Spring's own pain points before Boot were very real:

- **XML configuration.** Every bean and every third-party integration was a block of XML. One typo and the app failed at startup.
- **Dependency version matching.** Spring 5.x needs Hibernate version X, which needs Jackson version Y... you picked each jar and prayed they were compatible.
- **Boilerplate.** Register `DispatcherServlet`, set up a `DataSource`, a transaction manager, an `EntityManagerFactory`, view resolvers, message converters... for *every* project.
- **External server.** You built a `.war` and deployed it to a Tomcat that somebody installed and configured.

### What Spring Boot adds

```text
You write:                       Boot gives you:
-----------                      --------------------------------------------
pom.xml with 1 starter     -->   compatible versions of ~all needed jars (BOM)
main() + @SpringBootApplication  auto-configured DispatcherServlet, Jackson,
                                 DataSource, ... *if* they are on the classpath
application.properties     -->   sensible defaults you override with 1 line
mvn package                -->   one executable "fat" jar containing Tomcat
java -jar app.jar          -->   running web server on port 8080
(optional) actuator        -->   /actuator/health, metrics, info for production
```

The five big ideas:

1. **Opinionated defaults.** Boot picks sane choices (Tomcat, Jackson, Logback, HikariCP) so you do not have to.
2. **Auto-configuration.** It looks at your classpath and your beans and configures things for you.
3. **Starters.** One dependency (`spring-boot-starter-web`) pulls in a *curated, version-compatible* set of libraries.
4. **Embedded server.** Tomcat is a library *inside* your app, not a server you install.
5. **Production features.** Actuator (health, metrics), externalised config, graceful shutdown.

### The ecosystem map

People say "Spring" and mean very different things. Here is the map:

```text
                          Spring Boot
        (starters, auto-config, embedded server, actuator)
 ---------------------------------------------------------------------
  Spring Framework (core)        <- IoC/DI, AOP, events, resources,
   |                                validation, testing support
   +-- Spring MVC / WebFlux      <- web layers (servlet / reactive)
   +-- Spring Data (JPA, Mongo, Redis...)   <- repositories
   +-- Spring Security           <- authentication & authorization
   +-- Spring Cloud              <- microservice helpers (config, gateway...)
   +-- Spring Batch, Integration, Kafka, AMQP ...
```

| Name | What it is | Needs the others? |
|---|---|---|
| **Spring Framework** | The core: container, DI, AOP, transactions, MVC | The base of everything |
| **Spring MVC** | The servlet-based web framework *inside* Spring Framework | Part of the framework |
| **Spring Data** | Repository abstraction over JPA, MongoDB, Redis... | Uses Spring Framework |
| **Spring Security** | Login, roles, JWT/OAuth2, CSRF protection | Uses Spring Framework |
| **Spring Cloud** | Gateway, config server, service discovery, resilience | Built on Spring Boot |
| **Spring Boot** | Setup/convention layer over all of the above | Uses Spring Framework |

### What Spring Boot is NOT

- It is **not a different framework**. A Boot app is a Spring Framework app; all annotations (`@Component`, `@Autowired`) work the same.
- It does **no code generation** and no bytecode magic you cannot see. Auto-configuration is plain Java classes with `@Conditional...` annotations. You can open them in your IDE and read them.
- It is **not required** for Spring. You can use Spring Framework alone (some libraries do).
- It is **not a server**. It *embeds* one (Tomcat by default; Jetty or Undertow are options).

### A Boot app is just a `main` method

```java title="DemoApplication.java"
@SpringBootApplication
public class DemoApplication {
    public static void main(String[] args) {
        SpringApplication.run(DemoApplication.class, args);
    }
}
```

`SpringApplication.run` creates the container, runs auto-configuration, starts the embedded server and keeps the JVM alive. Nothing else is needed.

### Convention over configuration

Instead of making you configure every detail, Boot follows conventions: static files live in `src/main/resources/static`, config in `application.properties`, port 8080, JSON via Jackson, logs via Logback. You only write config where you **differ** from the convention.

### Versions: Boot 2 to Boot 3

| | Boot 2.x (Spring 5) | Boot 3.x (Spring 6) |
|---|---|---|
| Minimum Java | 8 | **17** |
| Enterprise namespace | `javax.*` | **`jakarta.*`** |
| Native images | Experimental | Official GraalVM / AOT support |
| Auto-config registration | `spring.factories` | `AutoConfiguration.imports` file |
| Observability | Sleuth + Micrometer | Micrometer Observation built in |

This handbook assumes Boot 3.x on Java 21.

### Spring vs the alternatives

| | Spring Boot | Quarkus | Micronaut | Jakarta EE (e.g. WildFly) |
|---|---|---|---|---|
| Style | Runtime reflection + proxies (AOT optional) | Build-time processing | Build-time DI | Standard spec, app server |
| Startup / memory | Slower, heavier by default | Fast, small | Fast, small | Server dependent |
| Ecosystem & jobs | Largest by far | Growing | Smaller | Large in enterprises |
| Learning material | Huge | Good | Fair | Large but older |
| Native image | Supported (Boot 3) | First-class | First-class | Limited |

None is "the best". Spring wins on ecosystem, hiring and documentation; Quarkus/Micronaut win on startup and memory out of the box; Jakarta EE wins where a vendor-neutral standard is mandated.

## Edge cases & gotchas

### Boot is not magic, it is conditional configuration

Starting an app and seeing a `DataSource` appear can feel like sorcery. It is just a Java class like this, shipped in a Boot jar:

```java
@AutoConfiguration
@ConditionalOnClass(DataSource.class)          // only if a JDBC class is on the classpath
public class DataSourceAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean                  // only if YOU did not define one
    public DataSource dataSource() { /* ... */ return null; }
}
```

If you define your own bean of that type, Boot **backs off**. You can always print the decisions with `--debug` (see the auto-configuration topic).

:::edge
Surprise: "it works but I do not know why" is the normal state of a Boot beginner. The cure is reading the conditions report, not memorising annotations.
:::

### `javax` to `jakarta` migration errors

Moving from Boot 2 to Boot 3 (or copying an old tutorial) gives errors like:

```output
error: package javax.servlet.http does not exist
error: package javax.persistence does not exist
```

Spring 6 / Jakarta EE 9+ renamed the packages: `javax.servlet` becomes `jakarta.servlet`, `javax.persistence` becomes `jakarta.persistence`, `javax.validation` becomes `jakarta.validation`.

```java
// ❌ bad (Boot 3): import javax.persistence.Entity;
// ✅ good:
import jakarta.persistence.Entity;
```

Be careful: packages that belong to the JDK itself (`javax.sql.DataSource`, `javax.crypto`, `javax.net.ssl`) are **not** renamed. Only the Java EE ones moved. Third-party libraries compiled for `javax` will not work with Boot 3 until they release a Jakarta version.

### Java baseline mismatch (class file version 61)

Boot 3 needs Java 17+. Running it on Java 11 gives:

```output
java.lang.UnsupportedClassVersionError: org/springframework/boot/SpringApplication
has been compiled by a more recent version of the Java Runtime (class file
version 61.0), this version of the Java Runtime only recognizes class file
versions up to 55.0
```

Class file versions: 52 = Java 8, 55 = Java 11, 61 = Java 17, 65 = Java 21. The fix is to run on a newer JDK. At build time the same mismatch shows up as `release version 17 not supported` or `invalid target release`. Check `java -version` **and** the JDK your IDE and Maven use; they can differ.

### Starter versions versus your own pinned versions

The Boot parent (a "BOM", bill of materials) manages versions of ~hundreds of libraries. If you write an explicit `<version>` for, say, Jackson or Hibernate, you override Boot's tested combination and can get `NoSuchMethodError` or `ClassNotFoundException` at runtime.

```xml
<!-- ❌ risky: you pinned a version Boot did not test -->
<dependency>
  <groupId>com.fasterxml.jackson.core</groupId>
  <artifactId>jackson-databind</artifactId>
  <version>2.9.0</version>
</dependency>
<!-- ✅ good: leave out <version>, Boot manages it -->
```

Only override managed versions deliberately (via a property such as `<jackson-bom.version>`), and re-test.

### Too many starters bloat the app

Every starter adds jars, auto-configurations and sometimes behaviour. Adding `spring-boot-starter-security` locks every endpoint behind a login. Adding `spring-boot-starter-data-jpa` with no database config fails startup. Add only what you use; a "kitchen sink" pom means slower startup, bigger jar and surprises.

### Spring vs Spring Boot in interviews

Common question: "What is the difference?" A clean answer: *Spring Framework provides the container, DI, AOP, MVC and so on. Spring Boot is a layer on top that gives auto-configuration, starters, an embedded server and production features so you configure less.* Boot does not replace Spring; it uses it. Also know that "Spring MVC" is a module of the framework, not of Boot.

### Opinionated defaults you will want to change

| Default | Why you may change it |
|---|---|
| Port 8080 | Already taken, or containers use another |
| Tomcat | Prefer Undertow/Jetty (exclude Tomcat starter) |
| `spring.jpa.open-in-view=true` | Keeps a DB session open during the whole web request; hides lazy-loading problems and holds connections |
| Jackson ignores unknown JSON fields | Boot turns `FAIL_ON_UNKNOWN_PROPERTIES` **off**; you may want strict input |
| H2 auto-pick (if on classpath) | You wanted a real DB |
| Default error page JSON | You want a custom error format |

:::warn
`spring.jpa.open-in-view` logs a warning at startup for a reason: it is on by default and often surprises teams in production. Decide on it consciously.
:::

### WAR deployment is still possible

Boot's default is an executable jar, but you can still build a WAR for an external Tomcat: set packaging to `war`, extend `SpringBootServletInitializer`, and mark the embedded Tomcat as `provided`. Many corporate environments still require it. The code is otherwise identical.

### Startup time reality

A hello-world Boot app starts in about 1-2 seconds; a real app with JPA, security and 300 beans can take 8-30 seconds. The cost comes from classpath scanning, creating proxies, Hibernate bootstrapping and condition evaluation. Options: remove unused starters, `spring.main.lazy-initialization=true` (with trade-offs, see the lifecycle topic), Class Data Sharing / CRaC, or GraalVM native images (very fast start, slower build, some reflection limits).

### Version support and end of life

Each Spring Boot minor version is supported (free, open source) for a limited period, roughly a year, after which you must move to a newer minor to keep getting fixes. Older major lines (like 2.x) are out of open-source support and receive no free security patches. Check the support timeline on the official Spring project page before choosing a version for a long-lived system, and plan upgrades every year or so; skipping many versions makes upgrades painful.

## Recap

- Plain Java wires objects by `new`, which kills testing, swapping and configuration. Spring's IoC/DI container builds and connects objects for you.
- J2EE was heavy; Spring made enterprise Java lightweight with POJOs. Spring then grew XML and setup pain, which Boot removed.
- Boot = starters + auto-configuration + embedded server + actuator + opinionated defaults. It is still Spring underneath, with no code generation.
- Spring Framework, MVC, Data, Security and Cloud are different layers; Boot sits on top and configures them.
- Boot 3 needs Java 17+, uses `jakarta.*`, and supports native images.
- Do not pin library versions Boot manages, and add only the starters you need.
- Auto-configuration is conditional and overridable: your own bean always wins.

## Check yourself

:::qa In one or two sentences, what is the difference between Spring Framework and Spring Boot?
Spring Framework is the core toolkit (IoC container, DI, AOP, MVC, transactions). Spring Boot is a layer on top that provides starters, auto-configuration, an embedded server and production features so that you write far less configuration. A Boot app *is* a Spring app.
:::

:::qa You upgraded to Boot 3 and the compiler says `package javax.servlet.http does not exist`. Why, and what do you do?
Spring 6 / Boot 3 moved to Jakarta EE, so `javax.servlet`, `javax.persistence`, `javax.validation` became `jakarta.*`. Change the imports (and upgrade libraries to Jakarta-compatible versions). JDK packages such as `javax.sql` stay unchanged.
:::

:::qa Your app fails with "class file version 61.0 ... only recognizes class file versions up to 55.0". What happened?
The app (or Boot 3) was compiled for Java 17 (class file 61) but you ran it on Java 11 (class file 55). Run it with JDK 17 or newer; also make sure the IDE and build tool point at the same JDK.
:::

:::qa Does Spring Boot generate code for you? Where does "the magic" come from?
No. Auto-configuration is ordinary `@Configuration` classes with `@Conditional...` annotations, listed in an imports file. Spring evaluates them at startup against your classpath, properties and existing beans, and backs off if you defined your own bean.
:::

:::qa Why might adding one more starter dependency change how your whole application behaves?
Starters bring jars onto the classpath, and auto-configuration reacts to what is on the classpath. For example, adding `spring-boot-starter-security` secures every endpoint by default, and adding a JDBC/JPA starter without a database URL makes startup fail.
:::
