---
title: Auto-configuration & Starters
summary: How Boot decides which beans to create for you, how to inspect and override those decisions, and how to write your own starter.
level: intermediate
---

## Why do we need this?

Before Spring Boot, a simple web app needed a long ritual. You picked library versions that worked together, declared a `DispatcherServlet`, registered a JSON converter, set up a connection pool, a transaction manager and more. Every new project copied it from the last one:

```java
@Bean DataSource dataSource() { /* url, user, password, pool sizes... */ }
@Bean PlatformTransactionManager txManager(DataSource ds) { ... }
@Bean ViewResolver viewResolver() { ... }
// ...and forty more, mostly identical in every project
```

Boot solves this with two partners. **Starters** are ready-made dependency bundles, so you add one line and get compatible libraries. **Auto-configuration** looks at what is on the classpath and in your settings, then creates the sensible beans for you.

It can feel like magic until something goes wrong. Then you need to know how it decides.

:::why
Starters bring the libraries and auto-configuration wires them with sensible defaults, while stepping aside as soon as you define your own.
:::

## The idea in plain words

Think of moving into a **furnished flat**. A starter is the delivery van: order "kitchen" and you get a cooker, pans and cutlery that fit each other. Auto-configuration is a helpful flatmate who sets things up: "there is a coffee machine and no one has set one up, so I will". If you bring your own, the flatmate leaves yours alone. If you say "no coffee machine", none appears.

```text
starter on classpath --> auto-configuration classes are considered
                              |
              each one asks:  | is the library present?
                              | is it switched on by properties?
                              | did the user already define this bean?
                              v
                        create bean, or back off
```

## How it works

### Starters

A starter is mostly an **empty jar whose only job is its dependency list**. This line:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

pulls in, among others (from `mvn dependency:tree`, trimmed):

```output
spring-boot-starter-web
+- spring-boot-starter          (spring-boot, spring-boot-autoconfigure, logging)
+- spring-boot-starter-json     (Jackson)
+- spring-boot-starter-tomcat   (embedded Tomcat)
+- spring-web
\- spring-webmvc
```

You wrote no version numbers. The Boot parent POM (or the Gradle plugin with its BOM, a "bill of materials") picks versions that are tested together.

| Starter | Gives you |
|---|---|
| `spring-boot-starter-web` | Spring MVC, Jackson, Tomcat |
| `spring-boot-starter-data-jpa` | Spring Data JPA, Hibernate, HikariCP |
| `spring-boot-starter-security` | Spring Security |
| `spring-boot-starter-validation` | Bean Validation (Hibernate Validator) |
| `spring-boot-starter-actuator` | health and metrics endpoints |
| `spring-boot-starter-test` | JUnit, AssertJ, Mockito |

This handbook uses Boot 3 names. Boot 4 splits auto-configuration into smaller modules and renames some starters.

### Swapping a part

Starters are ordinary dependencies, so you can exclude and replace. To run Jetty instead of Tomcat:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
  <exclusions>
    <exclusion>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-tomcat</artifactId>
    </exclusion>
  </exclusions>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-jetty</artifactId>
</dependency>
```

The log then says `Jetty started on port 8080`. Your code does not change, because auto-configuration reacts to whichever server is present.

### What `@SpringBootApplication` really is

```java
@SpringBootConfiguration      // a @Configuration
@EnableAutoConfiguration      // turns auto-configuration on
@ComponentScan                // finds your beans
```

`@EnableAutoConfiguration` reads a list of class names from a file inside each jar:

```text
META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

Each listed class is a normal `@Configuration` with **conditions** on it. Nothing is generated; you can open any of them in your IDE.

### Conditions

| Annotation | Applies when |
|---|---|
| `@ConditionalOnClass` | a class is on the classpath |
| `@ConditionalOnMissingClass` | a class is absent |
| `@ConditionalOnBean` | a bean already exists |
| `@ConditionalOnMissingBean` | no such bean exists yet |
| `@ConditionalOnSingleCandidate` | exactly one (or one primary) bean exists |
| `@ConditionalOnProperty` | a property has a certain value |
| `@ConditionalOnResource` | a file exists |
| `@ConditionalOnWebApplication` | running as a web app |

`@ConditionalOnMissingBean` is the key to "Boot backs off". Your configuration is processed **first**, auto-configuration **afterwards**, so it can see what you already declared.

### See the decisions

Run with `--debug` and Boot prints a **condition evaluation report** with positive matches, negative matches and exclusions. From a small app with a custom greeting library:

```output
   GreetingAutoConfiguration matched:
      - @ConditionalOnClass found required class 'com.acme.greet.Greeter'
      - @ConditionalOnProperty (acme.greeting.enabled=true) matched
```

After adding your own `Greeter` bean:

```output
   GreetingAutoConfiguration#greeter:
      Did not match:
         - @ConditionalOnMissingBean (types: com.acme.greet.Greeter; SearchStrategy: all)
           found beans of type 'com.acme.greet.Greeter' myGreeter
```

(Condition class names removed and one line wrapped.) With Actuator, `/actuator/conditions` shows the same information at runtime, once you expose it with `management.endpoints.web.exposure.include`.

### Changing what Boot does

Try these in order, from gentlest to strongest:

1. **A property**, such as `server.port` or `spring.jackson.property-naming-strategy`.
2. **A customizer bean**, such as `Jackson2ObjectMapperBuilderCustomizer`, which tweaks Boot's object.
3. **Your own bean** of the same type, so Boot backs off.
4. **Exclusion** of the whole auto-configuration:

```java
@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)
```

```properties
spring.autoconfigure.exclude=com.acme.greet.GreetingAutoConfiguration
```

### Writing your own starter

Suppose several teams need the same `Greeter`. First the ordinary code and its settings:

```java
public class Greeter {
    private final String prefix;
    public Greeter(String prefix) { this.prefix = prefix; }
    public String greet(String name) { return prefix + " " + name; }
}
```

```java
@ConfigurationProperties("acme.greeting")
public record GreetingProperties(@DefaultValue("Hello") String prefix) { }
```

Then the auto-configuration:

```java
@AutoConfiguration
@ConditionalOnClass(Greeter.class)
@ConditionalOnProperty(prefix = "acme.greeting", name = "enabled",
        havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(GreetingProperties.class)
public class GreetingAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean
    Greeter greeter(GreetingProperties properties) {
        return new Greeter(properties.prefix());
    }
}
```

Finally register it. Without this file nothing happens:

```text title="META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports"
com.acme.greet.GreetingAutoConfiguration
```

By convention there are two modules: `acme-greeting-spring-boot-autoconfigure` holds this code, and `acme-greeting-spring-boot-starter` only depends on it and on the needed libraries. The `spring-boot-starter-*` prefix is reserved for official ones. For a small internal library, one module is fine.

Add `spring-boot-configuration-processor` as an optional dependency so users get IDE completion for `acme.greeting.*`. To order yourself against another auto-configuration, use `@AutoConfiguration(after = DataSourceAutoConfiguration.class)`.

### Testing an auto-configuration

`ApplicationContextRunner` builds tiny contexts quickly:

```java
class GreetingAutoConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(GreetingAutoConfiguration.class));

    @Test
    void backsOffForUserBean() {
        runner.withBean("mine", Greeter.class, () -> new Greeter("Yo"))
              .run(context -> assertThat(context)
                      .hasSingleBean(Greeter.class)
                      .doesNotHaveBean("greeter"));
    }

    @Test
    void canBeDisabled() {
        runner.withPropertyValues("acme.greeting.enabled=false")
              .run(context -> assertThat(context).doesNotHaveBean(Greeter.class));
    }
}
```

To pretend a library is missing, add `.withClassLoader(new FilteredClassLoader(Greeter.class))`.

## Edge cases & gotchas

### Adding a starter can stop the app from starting

Add `spring-boot-starter-jdbc` (or `data-jpa`) with no database settings:

```output
APPLICATION FAILED TO START
Description:
Failed to configure a DataSource: 'url' attribute is not specified and no embedded
datasource could be configured.
Reason: Failed to determine a suitable driver class
```

The library being present is the signal to create a `DataSource`. Give it `spring.datasource.url`, add an embedded database such as H2, remove the unused starter, or as a last resort exclude `DataSourceAutoConfiguration`. Similarly, adding the security starter locks every endpoint.

### Your bean has a different type but the same name

```java
@Bean String greeter() { return "not a Greeter"; }
```

The condition looks for a `Greeter` **type**, finds none, and registers its own bean named `greeter`. Now two definitions have one name:

```output
BeanDefinitionOverrideException: Invalid bean definition with name 'greeter' ...
Action:
Consider renaming one of the beans or enabling overriding by setting
spring.main.allow-bean-definition-overriding=true
```

Rename yours. Turning overriding on just hides the clash.

### Backing off depends on the declared type

```java
@Bean Object myGreeter() { return new Greeter("Yo"); }   // ❌ declared as Object
```

```output
greetings: [Yo Ana, Hello Ana]
```

`@ConditionalOnMissingBean` sees what your `@Bean` method **declares**, because it runs before the method is called. It did not see a `Greeter`, so there are now two. Declare the most specific type you can.

### `@ConditionalOnMissingBean` in your own classes is unreliable

```java
@Configuration class ACfg {
    @Bean @ConditionalOnMissingBean(Clock2.class)
    Clock2 fallback() { return () -> "fallback"; }
}
@Configuration class BCfg {
    @Bean Clock2 real() { return () -> "real"; }
}
```

```output
clocks: [fallback, real]
```

Both exist. After renaming `ACfg` to `ZCfg` the same app printed:

```output
clocks: [real]
```

The condition only sees beans registered **so far**, and ordinary configuration classes have no promised order.

:::warn
Use `@ConditionalOnBean` and `@ConditionalOnMissingBean` in auto-configuration classes, which run after user beans. In application code, use a property or a profile.
:::

### The auto-configuration is silently ignored

Nothing fails and nothing appears, not even in the report. Check the registration file: its folder is `META-INF/spring/`, and its long name must be exact. The old Boot 2 way does not work in Boot 3:

```properties title="META-INF/spring.factories"
# ❌ ignored for auto-configuration since Boot 3.0
org.springframework.boot.autoconfigure.EnableAutoConfiguration=com.acme.greet.GreetingAutoConfiguration
```

A library that still ships only this file compiles fine and does nothing.

### Do not component-scan auto-configuration

`@SpringBootApplication` is careful here: its scan skips classes marked `@AutoConfiguration` or listed in an `.imports` file. That safety net does not cover everything. A plain `@ComponentScan` has no such filter, and any other `@Configuration` or `@Component` class in your library is picked up if its package sits under the application package. Scanned classes are ordinary configuration, with no ordering guarantee, so you hit the problem above. Use a separate base package, and register auto-configuration only through the `.imports` file.

### A missing class in a method signature

```java
@AutoConfiguration
public class ExtraAutoConfiguration {
    @Bean
    @ConditionalOnClass(name = "com.acme.extra.Extra")
    Extra extra() { return new Extra(); }        // ❌ return type may be missing
}
```

With `Extra` removed from the classpath, the app fails instead of skipping the bean:

```output
BeanCreationException: ... Lookup method resolution failed
Caused by: java.lang.NoClassDefFoundError: com/acme/extra/Extra
```

The condition is on the method, but Java must load the signature to inspect the class. Put `@ConditionalOnClass` on the **class**, or move such beans into a nested static `@Configuration` class that has the condition.

### `@ConditionalOnProperty` without `havingValue`

```java
@ConditionalOnProperty("feature.x")
```

| `feature.x` | Matches? |
|---|---|
| not set | no |
| `false` | no |
| empty | **yes** |
| `no` | **yes** |
| `banana` | **yes** |

Anything except `false` counts. Write `havingValue = "true"` and decide `matchIfMissing` on purpose.

### Excluding something that is not an auto-configuration

```output
java.lang.IllegalStateException: The following classes could not be excluded because
they are not auto-configuration classes:
```

`exclude` works only on classes listed in an `.imports` file. To remove your own bean, use conditions, profiles or component-scan filters.

### `@EnableWebMvc` and friends turn Boot off

Some `@Enable...` annotations declare the same infrastructure Boot would configure, so Boot backs off completely. `@EnableWebMvc` is the common one: Jackson settings and static resources stop behaving as expected. See *Responses, JSON and DTOs*. In Boot 3 you also do not need `@EnableBatchProcessing`, which likewise disables the auto-configuration.

### Unused starters are not free

Every starter adds jars, startup work and sometimes new behaviour or security exposure. Add what you use, and check `mvn dependency:tree` when something surprising appears. Overriding a single managed version by hand can also break the tested set, with a `NoSuchMethodError` at runtime.

:::interview
"How does Spring Boot auto-configuration work?" `@EnableAutoConfiguration` loads class names from the `AutoConfiguration.imports` files. Each class carries `@Conditional...` annotations checked against classpath, properties and existing beans. User beans are registered first, so auto-configuration backs off. `--debug` shows every decision.
:::

## Recap

- Starters are curated dependency sets; versions come from Boot's dependency management.
- Auto-configuration classes are ordinary conditional `@Configuration`, listed in `AutoConfiguration.imports`.
- Your beans are processed first, so `@ConditionalOnMissingBean` lets Boot back off.
- Override with a property, a customizer, your own bean, or an exclusion, in that order.
- Use `--debug` or `/actuator/conditions` to find out why something did or did not load.
- Bean conditions belong in auto-configuration, not in application configuration.
- A custom starter needs the code, the conditions, the `.imports` file and tests.

## Check yourself

:::qa You define your own `DataSource` bean. What does Boot's default pool configuration do?
It backs off, because it is conditional on no such bean existing. Your bean is used, so you must configure it yourself.
:::

:::qa A library has `spring.factories` listing its auto-configuration. Why are its beans missing on Boot 3?
Boot 3 reads auto-configuration only from `META-INF/spring/...AutoConfiguration.imports`. The old key is ignored silently.
:::

:::qa How can you find out why a particular auto-configured bean was not created?
Start with `--debug` and read the condition evaluation report, or call `/actuator/conditions` (if exposed).
:::

:::qa What does `@ConditionalOnProperty("feature.x")` do when `feature.x=no`?
It matches. Without `havingValue`, any value other than `false` counts.
:::

:::qa Why are user beans able to override auto-configuration, but not the other way round?
Auto-configuration classes are processed after user configuration, so their missing-bean conditions can see your definitions.
:::
