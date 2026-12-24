---
title: Build Tools: Maven & Gradle
summary: How Maven and Gradle download libraries, compile, test and package your project, and the version traps to watch for.
level: intermediate
---

## Why do we need this?

So far you have compiled with `javac` and run with `java`. That works for one file. A real project has hundreds of files, tests, and dozens of libraries. Doing it by hand looks like this:

```bash
javac -cp lib/jackson-databind.jar:lib/jackson-core.jar:lib/... \
      -d out $(find src -name '*.java')
```

Where do those JARs come from? Which versions work together? How does your teammate get the same ones? How does the server build it? You would be writing and maintaining scripts forever.

A **build tool** takes a short description of your project ("Java 21, needs these libraries") and does the rest: downloads the libraries *and the libraries those need*, compiles, runs tests, and packages a JAR. The same command works on every machine.

Java has two main ones: **Maven** and **Gradle**. Spring Boot supports both.

:::why
A build tool makes building repeatable: you declare what your project needs, and every machine gets the same result with one command.
:::

## The idea in plain words

Think of ordering a meal kit. You pick the recipe. The company gathers every ingredient, including ones you did not know the sauce needed, and gives you the steps in order.

```text
your build file  -->  build tool  -->  downloads libraries from Maven Central
                                  -->  compile -> test -> package  -->  app.jar
```

**Maven** is like a printed form. You fill in the blanks in an XML file and the steps are fixed. **Gradle** is like a programmable kitchen robot: the build file is code, so it is more flexible and often faster, and also easier to make confusing.

Both download from the same public warehouse, **Maven Central**, and keep a local cache so each library is downloaded once.

## How it works

### Coordinates: naming a library

Every library is identified by three values:

- **groupId**: who makes it, such as `com.fasterxml.jackson.core`
- **artifactId**: which library, such as `jackson-databind`
- **version**: which release, such as `2.17.2`

Your own project has coordinates too. A version ending in `-SNAPSHOT` means "work in progress, may change".

### The standard folder layout

Both tools expect the same structure, so you configure nothing:

```text
demo/
  pom.xml                     (or build.gradle.kts)
  src/main/java/              your code
  src/main/resources/         config files, packaged into the JAR
  src/test/java/              tests
  target/                     build output (Gradle uses build/)
```

### A Maven `pom.xml`

```xml title="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>

  <groupId>com.example</groupId>
  <artifactId>demo</artifactId>
  <version>1.0.0-SNAPSHOT</version>

  <properties>
    <maven.compiler.release>21</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>

  <dependencies>
    <dependency>
      <groupId>com.fasterxml.jackson.core</groupId>
      <artifactId>jackson-databind</artifactId>
      <version>2.17.2</version>
    </dependency>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>5.10.3</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
</project>
```

`maven.compiler.release` picks the Java version to compile for. **POM** stands for Project Object Model.

### The lifecycle

Maven runs a fixed sequence of **phases**. Asking for one runs all the phases before it.

| Phase | Does |
|---|---|
| `validate` | checks the project is well formed |
| `compile` | compiles `src/main/java` |
| `test` | compiles and runs tests |
| `package` | builds the JAR |
| `verify` | runs extra checks, such as integration tests |
| `install` | copies the JAR into your local cache (`~/.m2`) |
| `deploy` | uploads it to a shared repository |

```bash
mvn test                 # compile + test
mvn clean package        # delete target/, then build the JAR
mvn dependency:tree      # show every library and who brought it
```

`clean` belongs to a separate lifecycle, which is why you write it in front. The actual work is done by **plugins**: `maven-compiler-plugin` compiles and `maven-surefire-plugin` runs unit tests. Running `verify` on the project above shows them in order:

```output
[INFO] --- resources:3.4.0:resources (default-resources) @ demo ---
[INFO] --- compiler:3.15.0:compile (default-compile) @ demo ---
[INFO] --- resources:3.4.0:testResources (default-testResources) @ demo ---
[INFO] --- compiler:3.15.0:testCompile (default-testCompile) @ demo ---
[INFO] --- surefire:3.3.1:test (default-test) @ demo ---
[INFO] --- jar:3.5.0:jar (default-jar) @ demo ---
```

(Plugin versions depend on your Maven release and POM. This run used Maven 3.9.16 with
Surefire set to 3.3.1.)

### Dependency scopes

A **scope** says when a library is needed.

| Scope | Compile | Run | Tests | Typical use |
|---|---|---|---|---|
| `compile` (default) | yes | yes | yes | most libraries |
| `provided` | yes | no | yes | the server or a tool supplies it |
| `runtime` | no | yes | yes | JDBC drivers |
| `test` | no | no | yes | JUnit, Mockito |

There is also `import`, used only for BOMs (below), and `system`, which points to a file on disk and is best avoided.

### Transitive dependencies

You asked for one Jackson library and got three:

```text
+- com.fasterxml.jackson.core:jackson-databind:jar:2.17.2:compile
|  +- com.fasterxml.jackson.core:jackson-annotations:jar:2.17.2:compile
|  \- com.fasterxml.jackson.core:jackson-core:jar:2.17.2:compile
```

The extra two are **transitive** dependencies: needed by your library. You can remove one you do not want with `<exclusions>` on the dependency that brings it.

### `dependencyManagement` and BOMs

`<dependencyManagement>` does **not add** libraries. It only says "if something needs this, use this version". A **BOM** (bill of materials) is a published POM containing a tested list of versions, which you import:

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.fasterxml.jackson</groupId>
      <artifactId>jackson-bom</artifactId>
      <version>2.17.2</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Now you can leave out `<version>` on Jackson dependencies.

### How Spring Boot uses this

A Boot project usually inherits from a **parent POM**, which brings sensible plugin settings and a huge managed version list:

```xml title="pom.xml (excerpt)"
<parent>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-parent</artifactId>
  <version>3.5.6</version>
</parent>

<properties>
  <java.version>21</java.version>
</properties>

<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>   <!-- no version -->
  </dependency>
</dependencies>

<build>
  <plugins>
    <plugin>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-maven-plugin</artifactId>
    </plugin>
  </plugins>
</build>
```

A **starter** is a dependency that pulls in a whole set of libraries (web server, JSON, and so on). To change one managed version, override its property, for example `<jackson-bom.version>2.18.2</jackson-bom.version>`. Do that only with a good reason: the set was tested together.

### Gradle

The same project in Gradle's Kotlin syntax:

```kotlin title="build.gradle.kts"
plugins {
    java
    application
}

group = "com.example"
version = "1.0.0-SNAPSHOT"

java {
    toolchain { languageVersion = JavaLanguageVersion.of(21) }
}

repositories { mavenCentral() }

dependencies {
    implementation("com.fasterxml.jackson.core:jackson-databind:2.17.2")
    testImplementation("org.junit.jupiter:junit-jupiter:5.10.3")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

application { mainClass = "com.example.App" }

tasks.test { useJUnitPlatform() }
```

Gradle is built from **tasks** that depend on each other. It skips a task whose inputs have not changed and marks it `UP-TO-DATE`, which is a big part of its speed.

```bash
./gradlew build          # compile, test, package
./gradlew test
./gradlew dependencies --configuration runtimeClasspath
```

| Gradle | Closest Maven scope |
|---|---|
| `implementation` | `compile`, but hidden from users of your library |
| `api` (needs `java-library` plugin) | `compile` |
| `compileOnly` | `provided` |
| `runtimeOnly` | `runtime` |
| `testImplementation` | `test` |

For Spring Boot you add the `org.springframework.boot` plugin, and usually `io.spring.dependency-management`, so starters need no version.

### The wrapper

Different Maven or Gradle versions can behave differently. The **wrapper** is a small script committed with your project that downloads and runs the exact version the project expects.

```bash
mvn wrapper:wrapper      # creates mvnw, mvnw.cmd and .mvn/wrapper/
./mvnw clean package     # no installed Maven needed
./gradlew build          # Gradle's equivalent
```

Use the wrapper whenever a project has one. Commit its files to Git.

### Multi-module projects

A large project can be split into modules under one parent:

```xml
<packaging>pom</packaging>
<modules>
  <module>core</module>
  <module>app</module>
</modules>
```

`app` depends on `core` like any other library. Maven works out the build order, called the **reactor**.

### Maven or Gradle?

| | Maven | Gradle |
|---|---|---|
| Build file | XML | Kotlin or Groovy code |
| Style | convention, fixed lifecycle | flexible task graph |
| Speed | fine | often faster (caching, daemon) |
| Learning | easy to read | more to learn |

Learn whichever your team uses. The ideas transfer.

## Edge cases & gotchas

### Version conflict: "nearest wins" in Maven

Two paths can ask for different versions of one library, but only one can be on the classpath. Here `jackson-core` 2.13.0 is declared directly while `jackson-databind` 2.17.2 wants 2.17.2:

```output
+- com.fasterxml.jackson.core:jackson-core:jar:2.13.0:compile
+- com.fasterxml.jackson.core:jackson-databind:jar:2.17.2:compile
|  +- com.fasterxml.jackson.core:jackson-annotations:jar:2.17.2:compile
|  \- (com.fasterxml.jackson.core:jackson-core:jar:2.17.2:compile
         - omitted for conflict with 2.13.0)
```

It **compiles**, then fails when run:

```output
Exception in thread "main" java.lang.NoSuchMethodError:
  'void com.fasterxml.jackson.core.util.BufferRecycler.releaseToPool()'
```

Maven picks the version with the **shortest path** from your project, not the newest. At equal depth, the first declaration wins. `NoSuchMethodError` or `NoClassDefFoundError` at runtime almost always means this. Run `mvn dependency:tree -Dverbose`, then remove your pin or use a BOM.

### A BOM does not override an explicit version

Importing `jackson-bom` 2.17.2 while the direct `<version>2.13.0</version>` stays in place still gives 2.13.0. A version written on a dependency beats `dependencyManagement`. Delete the `<version>`, and the tree shows 2.17.2.

### Gradle: highest version wins

Gradle resolves the same conflict by choosing the **newest** version. Writing an older version in your build file therefore does *not* downgrade a library. Use a `strictly` constraint if you must, and inspect with:

```bash
./gradlew dependencyInsight --dependency jackson-core \
    --configuration runtimeClasspath
```

:::note
The same set of dependencies can resolve to different versions in Maven and Gradle. Keep this in mind when migrating.
:::

### Test libraries are invisible to main code

```java title="src/main/java/com/example/App.java"
import org.junit.jupiter.api.Assertions;   // junit has scope "test"
```

```output
[ERROR] .../com/example/App.java:[3,29] package org.junit.jupiter.api does not exist
```

A `test` library is only on the classpath for `src/test/java`. Move the code to `src/test/java`, or change the scope if main code truly needs the library.

### Tests that silently never run

```java
class AppSpec {                     // not a name Surefire looks for
    @Test
    void adds() { assertEquals(6, App.add(2, 3)); }   // wrong on purpose
}
```

```output
[INFO] --- surefire:3.3.1:test (default-test) @ demo ---
[INFO] BUILD SUCCESS
```

By default Surefire runs classes named `Test*`, `*Test`, `*Tests` or `*TestCase`. Renamed to `AppTest`, the same test fails:

```output
[ERROR]   AppTest.adds:8 expected: <6> but was: <5>
```

Check that the `Tests run:` count is what you expect. In Gradle, forgetting `useJUnitPlatform()` is a similar trap with JUnit 5 (Gradle 8 still reports success; Gradle 9 fails the build if there are test sources but it discovers no tests).

### `-DskipTests` versus `-Dmaven.test.skip=true`

```bash
mvn package -DskipTests               # compiles tests, does not run them
mvn package -Dmaven.test.skip=true    # does not even compile them
```

The first still catches tests broken by your change. Neither belongs in your normal build.

### The JAR will not start

```bash
java -jar target/demo-1.0.0-SNAPSHOT.jar
```

```output
no main manifest attribute, in target/demo-1.0.0-SNAPSHOT.jar
```

A plain JAR does not say which class has `main`, and it does not contain your libraries. Spring Boot's plugin **repackages** it into an executable "fat JAR". In a test build with `starter-web`, the result was about 21 MB, and the original 2 KB JAR was kept as `.jar.original`. So if a Boot JAR will not run, check that the plugin is in your `<plugins>`.

### Building one module on its own

In a fresh checkout of a `core` + `app` project:

```bash
mvn compile -pl app
```

```output
[ERROR]     Could not find artifact com.example:core:jar:1.0.0-SNAPSHOT
```

`-pl app` builds only `app`, so Maven looks for `core` in the repository. Add `-am` ("also make"): `mvn compile -pl app -am`. Watch out after `mvn install`: the error disappears, but `app` may quietly use an **old** installed copy of `core`.

### Wrong JDK

```output
Fatal error compiling: error: release version 25 not supported
```

This came from asking a JDK 21 to compile for Java 25. The reverse (running new class files on an old Java) gives `UnsupportedClassVersionError`. Check `mvn -version` or `./gradlew --version`: the JDK used by the build tool may differ from your IDE's.

### Stale or cached artifacts

- `SNAPSHOT` versions can change under you. Maven checks remote repositories for updates once a day by default; `mvn -U` forces a check. Gradle uses `--refresh-dependencies`.
- Deleted or renamed classes can linger in `target/`. When behaviour makes no sense, try `mvn clean package`.
- `mvn -o` works offline, using only what is already cached.

Never release software that depends on a `SNAPSHOT`: you could not rebuild the same thing later.

:::warn Never commit secrets
Repository passwords belong in `~/.m2/settings.xml`, `~/.gradle/gradle.properties` or your CI secret store, not in `pom.xml` or `build.gradle.kts`.
:::

:::interview
"How does Maven resolve a version conflict?" Nearest definition wins, and at the same depth the first declaration wins. `dependencyManagement` controls transitive versions. Gradle picks the highest version by default.
:::

## Recap

- Build tools download dependencies, compile, test and package from one short description.
- A library is named by `groupId:artifactId:version`.
- Maven phases run in order: asking for `package` also compiles and tests.
- Scopes decide where a library is visible: `compile`, `provided`, `runtime`, `test`.
- Conflicts: Maven takes the nearest version, Gradle the highest. Check the dependency tree.
- Let BOMs and Spring Boot manage versions, and do not override without a reason.
- Use the wrapper (`./mvnw`, `./gradlew`) and commit it.
- A plain JAR is not runnable by itself; Spring Boot's plugin builds one that is.

## Check yourself

:::qa You run `mvn package`. Are the tests run?
Yes. `test` comes before `package` in the lifecycle, so it runs first, and a failing test stops the build before the JAR is made.
:::

:::qa Your project compiles but throws `NoSuchMethodError` at runtime. What do you check?
The dependency tree (`mvn dependency:tree -Dverbose`). Most likely an older version of a library won a conflict, and another library expects a newer method.
:::

:::qa What is the difference between `dependencies` and `dependencyManagement`?
`dependencies` adds libraries to the project. `dependencyManagement` only fixes versions (and similar settings) to use *if* a library is pulled in, and adds nothing by itself.
:::

:::qa Why use `./mvnw` instead of `mvn`?
The wrapper runs the Maven version the project specifies, so everyone, including the CI server, builds the same way without installing Maven first.
:::
