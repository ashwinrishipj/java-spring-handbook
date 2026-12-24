---
title: Your First App & Project Structure
summary: Generate a Spring Boot project, understand every folder, run a REST endpoint, read the startup log line by line and avoid the classic first-day bugs.
level: beginner
---

## Why do we need this?

Reading about beans, scopes and auto-configuration without a running app is like studying swimming from a book. You need a **working skeleton** you can poke at: change a line, restart, see what happens.

The trouble is that starting a Spring app by hand is fiddly. You need the right parent POM, compatible dependency versions, a build plugin that makes an executable jar, a main class and the folders Boot expects. Get one detail wrong and you get a wall of red text.

```text
Without a generator:                      With start.spring.io:
  write pom.xml by hand                     tick a few boxes
  guess dependency versions                 click Generate
  guess folder names                        unzip, open, run
  30 minutes, 3 errors                      2 minutes
```

:::why
A tiny, correct, runnable project gives you a lab for every later topic, and understanding its layout tells you where Spring looks for your code and your config.
:::

## The idea in plain words

A Spring Boot project is a **normal Maven or Gradle project** with three special ingredients:

1. A **parent/BOM** that fixes dependency versions.
2. A **starter** dependency that brings in a web server and friends.
3. One **main class** annotated with `@SpringBootApplication`, which sits at the *root* of your package tree.

Spring starts at that main class and **scans downwards** through every sub-package looking for your classes. That single rule explains the layout advice and the #1 beginner bug later in this topic.

```text
com.example.demo                 <- main class lives HERE (the root)
   |-- DemoApplication.java
   |-- hello/                    <- scanned (below the root)
   |     |-- HelloController.java
   |-- order/                    <- scanned
         |-- OrderService.java

com.other.stuff                  <- NOT scanned (not below the root)
```

## How it works

### Generating the project with Initializr

Go to **start.spring.io** (also built into IntelliJ Ultimate and VS Code's Spring extension). Choose:

| Field | Typical choice | Meaning |
|---|---|---|
| Project | Maven (or Gradle) | Build tool |
| Language | Java | Kotlin/Groovy also possible |
| Spring Boot | latest stable 3.x | Avoid SNAPSHOT/M versions |
| Group / Artifact | `com.example` / `demo` | Becomes your root package `com.example.demo` |
| Packaging | **Jar** | Embedded server inside; WAR only for external servers |
| Java | 21 (or 17) | Must be installed on your machine |
| Dependencies | Spring Web, Spring Boot DevTools | Add more later |

Click **Generate**, unzip, open in your IDE.

### The project layout

```text
demo/
  pom.xml                       build file (or build.gradle)
  mvnw, mvnw.cmd                Maven wrapper: runs the right Maven version
  src/
    main/
      java/com/example/demo/
        DemoApplication.java    main class
      resources/
        application.properties  your configuration (can also be .yml)
        static/                 css/js/images served as-is
        templates/              server-side templates (Thymeleaf etc.)
    test/
      java/com/example/demo/
        DemoApplicationTests.java
  target/                       build output (generated, do not commit)
```

- `src/main/java`: your code. `src/main/resources`: non-code files that are copied onto the classpath.
- `static/`: anything here is served at the site root (`static/logo.png` is `/logo.png`).
- `templates/`: for HTML templates; not served directly.
- `src/test`: tests; mirrors the main package structure.

### The main class

```java title="DemoApplication.java"
package com.example.demo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class DemoApplication {
    public static void main(String[] args) {
        SpringApplication.run(DemoApplication.class, args);
    }
}
```

`@SpringBootApplication` is shorthand for three annotations: `@SpringBootConfiguration` (this class is a configuration class), `@EnableAutoConfiguration` (turn on Boot's auto-config) and `@ComponentScan` (scan this package and below). `SpringApplication.run` builds the container and starts the web server.

### A first REST endpoint

```java title="HelloController.java"
package com.example.demo;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HelloController {

    @GetMapping("/hello")
    public String hello() {
        return "Hello, Spring!";
    }
}
```

`@RestController` says "this class handles web requests and returns data (not view names)". `@GetMapping("/hello")` maps HTTP `GET /hello` to the method.

### Running it

```bash
./mvnw spring-boot:run        # Maven wrapper (Windows: mvnw.cmd)
./gradlew bootRun             # Gradle
```

Or press the green run button next to `main` in your IDE. Then, in another terminal:

```bash
curl http://localhost:8080/hello
```

```output
Hello, Spring!
```

### What happens at startup, line by line

Here is a typical log (timestamps, PID and exact format vary by version):

```output
  .   ____          _            __ _ _
 /\\ / ___'_ __ _ _(_)_ __  __ _ \ \ \ \
( ( )\___ | '_ | '_| | '_ \/ _` | \ \ \ \
 \\/  ___)| |_)| | | | | || (_| |  ) ) ) )
  '  |____| .__|_| |_|_| |_\__, | / / / /
 =========|_|==============|___/=/_/_/_/
 :: Spring Boot ::                (v3.3.5)

INFO 4242 --- [main] c.example.demo.DemoApplication : Starting DemoApplication using Java 21 with PID 4242
INFO 4242 --- [main] c.example.demo.DemoApplication : No active profile set, falling back to 1 default profile: "default"
INFO 4242 --- [main] o.s.b.w.embedded.tomcat.TomcatWebServer : Tomcat initialized with port 8080 (http)
INFO 4242 --- [main] o.apache.catalina.core.StandardService : Starting service [Tomcat]
INFO 4242 --- [main] o.apache.catalina.core.StandardEngine : Starting Servlet engine: [Apache Tomcat/10.1.31]
INFO 4242 --- [main] w.s.c.ServletWebServerApplicationContext : Root WebApplicationContext: initialization completed in 640 ms
INFO 4242 --- [main] o.s.b.w.embedded.tomcat.TomcatWebServer : Tomcat started on port 8080 (http) with context path '/'
INFO 4242 --- [main] c.example.demo.DemoApplication : Started DemoApplication in 1.3 seconds (process running for 1.7)
```

| Line | What it tells you |
|---|---|
| Banner | ASCII art plus the Boot version. Printed first |
| `Starting DemoApplication using Java 21` | Which JVM and which class is the entry point |
| `No active profile set...` | No profile chosen, so the `default` profile is used (see Profiles topic) |
| `Tomcat initialized with port 8080` | Embedded Tomcat was created because the web starter is on the classpath |
| `Starting Servlet engine` | Tomcat version (comes from the starter, not installed on your PC) |
| `initialization completed in 640 ms` | The Spring context (all beans) finished refreshing |
| `Tomcat started on port 8080 ... context path '/'` | Now accepting HTTP requests |
| `Started DemoApplication in 1.3 seconds` | Everything is up. Total time, plus JVM time |

### Building an executable jar

```bash
./mvnw clean package
java -jar target/demo-0.0.1-SNAPSHOT.jar
```

The `spring-boot-maven-plugin` repackages your jar into a "fat jar" that contains your classes, all dependency jars (under `BOOT-INF/lib`) and a special launcher. That single file is all you ship.

### DevTools

`spring-boot-devtools` restarts the app automatically when classes on the classpath change (much faster than a cold start because it reloads only *your* classes in a fresh classloader), and can trigger a browser live reload. It is marked `optional`/`runtime` and does nothing in production.

### Recommended package structure

Keep the main class in the **root package**, and pick one organisation style:

```text
Layer-based (fine for small apps)    Feature-based (scales better)
  controller/                          order/
  service/                               OrderController
  repository/                            OrderService
  model/                                 OrderRepository
                                       customer/
                                         CustomerController ...
```

Feature-based keeps related code together and lets you make classes package-private, so other features cannot reach into them.

### Changing the port and context path

```properties title="application.properties"
server.port=9090
server.servlet.context-path=/api
```

Now the endpoint is `http://localhost:9090/api/hello`.

## Edge cases & gotchas

### Main class in the wrong package (the #1 beginner bug)

```text
src/main/java/
  com/example/demo/DemoApplication.java      <- scans com.example.demo.*
  com/example/shop/HelloController.java      <- NOT below com.example.demo!
```

Spring scans `com.example.demo` and sub-packages only. `HelloController` is in `com.example.shop`, a sibling, so it is silently ignored. Result: the app starts happily, then `curl /hello` returns `404 Not Found`. If another class injects a bean from that package, startup fails with:

```output
No qualifying bean of type 'com.example.shop.GreetingService' available
```

Fixes: move the class under the main class's package, move the main class up to a common parent (`com.example`), or widen the scan: `@SpringBootApplication(scanBasePackages = {"com.example.demo", "com.example.shop"})`.

:::edge
Surprise: there is **no error** for a controller that was never scanned. A missing mapping looks exactly like a typo in the URL. Always suspect packages first.
:::

### `Port 8080 was already in use`

```output
***************************
APPLICATION FAILED TO START
***************************

Description:

Web server failed to start. Port 8080 was already in use.

Action:

Identify and stop the process that's listening on port 8080 or configure this
application to listen on another port.
```

Usually a previous run you forgot to stop (or another app). Fixes: stop the old process (`lsof -i :8080` on Mac/Linux, `netstat -ano | findstr 8080` on Windows), set `server.port=8081`, or set `server.port=0` to let the OS pick a random free port (great for tests; the chosen port is in the log).

### Whitelabel Error Page for unmapped URLs

Visit a URL with no mapping in a browser and you see "Whitelabel Error Page... There was an unexpected error (type=Not Found, status=404)". With `curl` you get JSON:

```output
{"timestamp":"2024-11-02T10:20:31.512+00:00","status":404,"error":"Not Found","path":"/nope"}
```

That is Boot's default `/error` handling, not a crash. Customise it with `error/404.html` in `templates` or `static`, or an `@ControllerAdvice` for APIs.

### Forgetting `spring-boot-starter-web`: the app starts and exits

If you only have `spring-boot-starter` (or the web starter is missing), there is no web server on the classpath. Boot happily starts, finishes, and the JVM exits:

```output
Started DemoApplication in 0.4 seconds (process running for 0.7)
Process finished with exit code 0
```

No "Tomcat started" line is the clue. Add `spring-boot-starter-web`. Conversely, you can *force* a non-web app with `spring.main.web-application-type=none`.

### Running from the IDE vs from the jar

In the IDE your resources are real files in `target/classes`. In a jar they are entries *inside* the archive.

```java
// ❌ works in the IDE, breaks in the jar
new File("src/main/resources/data.json");
// ✅ works everywhere
new ClassPathResource("data.json").getInputStream();
```

The failure looks like `FileNotFoundException: class path resource [data.json] cannot be resolved to absolute file path because it does not reside in the file system: jar:file:/...!/BOOT-INF/classes!/data.json`. Use streams, not `File`.

### Wrong Java version

`release version 21 not supported` or `invalid target release: 21` at build time means Maven is using an older JDK than `<java.version>`. Check `java -version`, `echo $JAVA_HOME` and the IDE's project SDK (all three must agree).

### Stale `target/classes`

Renamed or deleted a class, but the old behaviour is still there? Old `.class` files can linger in `target/`. Run `./mvnw clean package` (or "Rebuild Project"). Also, resources changed in `src/main/resources` are only copied on build; the IDE usually does it, `java -jar` of an old jar does not.

### DevTools restart classloader quirks

DevTools loads your classes with a *restart* classloader and library jars with a *base* one. A class loaded by both can give:

```output
java.lang.ClassCastException: com.example.Foo cannot be cast to com.example.Foo
```

Same name, different classloaders, so the JVM sees different types. This happens with serialisation libraries or caches holding objects across restarts. Fixes: exclude the problem jar via `META-INF/spring-devtools.properties`, or disable restart with `spring.devtools.restart.enabled=false`.

### DevTools is off in the packaged jar

DevTools detects `java -jar` and disables itself, and the plugin excludes it from the repackaged jar by default. That is intentional: never ship auto-restart or remote tools to production. Related: hot reload from the IDE needs "Build project automatically" (IntelliJ) enabled, because DevTools reacts to *classpath changes*, not to saved source files.

### `@SpringBootApplication` in the default package

A class with no `package` line sits in the unnamed default package. Boot warns:

```output
** WARNING ** : Your ApplicationContext is unlikely to start due to a @ComponentScan of the default package.
```

Scanning "everything" would walk every jar on the classpath. Always use a named package.

### Test class naming and location

The generated `DemoApplicationTests` with `@SpringBootTest` finds your main class by searching **upward** from its own package. If the test is in an unrelated package you get `Unable to find a @SpringBootConfiguration, you need to use @ContextConfiguration or @SpringBootTest(classes=...) with your test`. Keep test packages mirroring main packages.

### `application.properties` not found

It must be on the classpath: `src/main/resources/application.properties` (or in a `config/` folder next to the jar). Putting it in `src/main/java` or the project root means Maven does not copy it into `target/classes`, so your settings are silently ignored (the port stays 8080). Check `target/classes` to confirm.

### Lombok needs the annotation processor

Lombok generates code at compile time. If your IDE shows "cannot find symbol: method getName()" on a class with `@Getter`, install the Lombok plugin and enable *annotation processing*. Maven builds work with the dependency alone (Boot manages the version).

### Customising or disabling the banner

Drop a `banner.txt` into `src/main/resources` to replace it, or turn it off with `spring.main.banner-mode=off`.

### Running as a non-web command-line app

```java title="CliApplication.java"
@SpringBootApplication
public class CliApplication implements CommandLineRunner {
    public static void main(String[] args) {
        SpringApplication.run(CliApplication.class, args);
    }

    @Override
    public void run(String... args) {
        System.out.println("Args: " + String.join(",", args));
    }
}
```

`ApplicationRunner` is the same idea but gives parsed options: `args.getOptionValues("name")` for `--name=Ann` and `args.getNonOptionArgs()` for the rest. Both run once, after the context is ready. With a web starter present the JVM stays up afterwards; without it (or with `web-application-type=none`) it exits.

## Recap

- Generate projects at start.spring.io; Maven or Gradle, jar packaging, add only the dependencies you need.
- The main class with `@SpringBootApplication` goes in the **root package**; Spring scans that package and everything below.
- `@RestController` + `@GetMapping` make an endpoint; run with `mvn spring-boot:run`, `bootRun` or your IDE.
- The startup log tells a story: profile, embedded Tomcat, context refresh, "Started ... in N seconds".
- `mvn package` makes an executable fat jar; `java -jar` runs it. DevTools is dev-only.
- 404 with no error usually means your class is outside the scanned packages; `Port 8080 was already in use` means change `server.port` or stop the other process.
- Read resources with the classpath, never with relative file paths.

## Check yourself

:::qa Your `@RestController` lives in `com.example.shop` but the main class is in `com.example.demo`. What happens when you call its URL?
The app starts normally but the controller is never scanned, so the URL returns 404 (Whitelabel). Move the class under `com.example.demo`, move the main class to `com.example`, or use `scanBasePackages`.
:::

:::qa The app prints "Started DemoApplication" and exits immediately. Likely cause?
There is no web server on the classpath (missing `spring-boot-starter-web`), so Boot treats it as a non-web app that finishes after startup. Add the starter (or use a runner/`web-application-type` deliberately).
:::

:::qa How do you run on a random free port, and why would you?
`server.port=0`. The OS assigns a free port, avoiding "Port 8080 was already in use" conflicts, which is handy for parallel tests; look in the log for the actual port.
:::

:::qa Code reads `new File("src/main/resources/data.json")`. It works in the IDE; why does it fail with `java -jar`?
In a jar, resources are entries inside the archive, not files on disk. Use `new ClassPathResource("data.json").getInputStream()` or `getResourceAsStream`.
:::

:::qa Why is DevTools not active when you run the packaged jar?
It detects a fully packaged application and disables itself, and the Boot plugin excludes it from the repackaged jar by default, so auto-restart and remote tooling never reach production.
:::
