---
title: Beans & Stereotype Annotations
summary: How Spring decides which classes to manage - @Component and its siblings, @Configuration with @Bean, component scanning, naming and the full vs lite mode trap.
level: beginner
---

## Why do we need this?

The container cannot manage every class on the classpath: it would also try to build your `String` helpers, DTOs and every library class. So it needs a way to answer one question: **"Which classes are mine to create and wire?"**

Before annotations, the answer was an XML file listing every single class:

```xml
<!-- ❌ the old way: one entry per class -->
<bean id="orderService" class="com.shop.OrderService">
    <constructor-arg ref="orderRepository"/>
</bean>
<bean id="orderRepository" class="com.shop.OrderRepository"/>
<!-- ...and 300 more -->
```

Forget one entry or mistype a class name and you only find out at runtime. Also, you cannot put an annotation on a class you did not write (a `DataSource` from a library, say), so you need another way to register those.

Spring gives you two complementary tools:

- **Stereotype annotations** (`@Component`, `@Service`, ...) on *your own* classes, found automatically by **component scanning**.
- **`@Configuration` + `@Bean` methods** for *third-party* or specially built objects.

:::why
Stereotype annotations and `@Bean` methods tell the container exactly which objects to manage, so you list each bean once, in Java, right next to the code.
:::

## The idea in plain words

Think of a company directory. A **stereotype annotation** is a name badge you pin on your own employees ("I'm staff"). Security (component scanning) walks every floor of the building *you gave it access to* and notes everyone wearing a badge.

A `@Bean` method is for **contractors** who do not wear your badge: you write a note, "here is how to get a `DataSource`", and the container follows the note.

The specialised badges (`@Service`, `@Repository`, `@Controller`) mean "staff, with a specific job". They are all staff badges underneath; they just add meaning and, in a couple of cases, extra behaviour.

```text
@Component                (generic staff)
   |-- @Service           (business logic)
   |-- @Repository        (data access, + exception translation)
   |-- @Controller        (web layer, returns views)
         `-- @RestController   (= @Controller + @ResponseBody)
@Configuration            (also meta-annotated with @Component)
```

## How it works

### Stereotypes

```java
@Component
class EmailValidator { }                   // generic building block

@Service
class OrderService { }                     // business logic

@Repository
class OrderRepository { }                  // data access

@RestController
class OrderController { }                  // HTTP endpoints returning data
```

| Annotation | Layer | Extra behaviour |
|---|---|---|
| `@Component` | Any | None; the base annotation |
| `@Service` | Business | None (semantic only) |
| `@Repository` | Data access | **Exception translation**: vendor exceptions become `DataAccessException` |
| `@Controller` | Web (MVC) | Methods return **view names** (or use `@ResponseBody`) |
| `@RestController` | Web (REST) | `@Controller` + `@ResponseBody`: return values go to the HTTP body (JSON) |
| `@Configuration` | Config | Class is processed for `@Bean` methods (CGLIB proxied) |

`@Service` and `@Component` are **functionally identical**. The value is communication and being able to target them with AOP pointcuts (e.g. "all `@Service` classes"). `@Repository` is the one with a real extra: Spring wraps the bean so JPA/JDBC exceptions (`PersistenceException`, `SQLException`) are rethrown as Spring's unchecked `DataAccessException` hierarchy (`DuplicateKeyException`, `DataIntegrityViolationException`...). Boot registers the needed post-processor automatically.

### `@Configuration` and `@Bean`

Use `@Bean` for classes you **cannot annotate** (third-party) or that need constructing logic:

```java title="AppConfig.java"
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class AppConfig {

    @Bean
    HikariDataSource dataSource() {                  // bean name = "dataSource"
        HikariDataSource ds = new HikariDataSource();
        ds.setJdbcUrl("jdbc:postgresql://localhost/shop");
        return ds;
    }

    @Bean
    OrderService orderService(HikariDataSource ds) { // dependencies as parameters
        return new OrderService(ds);
    }
}
```

| Use `@Component`-family when... | Use `@Bean` when... |
|---|---|
| It is **your own** class | It is a **third-party** class (you can't edit it) |
| Plain construction through the constructor | Construction needs logic, a builder or conditions |
| You want scanning to find it | You want explicit, visible wiring |

### Component scanning

`@SpringBootApplication` includes `@ComponentScan`, which scans the main class's package and everything below it. You can customise:

```java
@Configuration
@ComponentScan(
    basePackages = {"com.shop.orders", "com.shop.billing"},
    excludeFilters = @ComponentScan.Filter(
        type = FilterType.ASSIGNABLE_TYPE, classes = LegacyService.class))
class ScanConfig { }
```

`includeFilters`, `excludeFilters` and `FilterType` (`ANNOTATION`, `ASSIGNABLE_TYPE`, `REGEX`, `ASPECTJ`, `CUSTOM`) let you add or remove candidates. For simple cases prefer `@SpringBootApplication(scanBasePackages = "...")`.

### Bean names

| How defined | Default name |
|---|---|
| `@Component class OrderService` | `orderService` (class name, first letter lower-cased) |
| `@Component("main") class X` | `main` |
| `@Bean Foo makeFoo()` | `makeFoo` (the **method** name) |
| `@Bean(name = {"foo", "f"})` | `foo`, with alias `f` |

### `@Import` and `@ImportResource`

```java
@Configuration
@Import({SecurityConfig.class, CacheConfig.class})   // pull in other config classes
@ImportResource("classpath:legacy-beans.xml")        // load an old XML file
class RootConfig { }
```

`@Import` also accepts an `ImportSelector` or `ImportBeanDefinitionRegistrar` (used by auto-configuration to register beans dynamically).

### Meta-annotations: build your own stereotype

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Service
@Transactional
public @interface TransactionalService { }

@TransactionalService          // behaves as @Service + @Transactional
class TransferService { }
```

Spring's annotation scanning looks through annotations on annotations (this is how `@RestController` works).

### A first look at `@Primary` and `@Conditional`

When two beans have the same type, `@Primary` marks the default. `@ConditionalOnProperty`, `@ConditionalOnClass`, `@ConditionalOnMissingBean` create a bean only when a condition holds. Both come up in depth in the *DI Edge Cases* and *Auto-configuration* topics.

### Full mode vs lite mode

```java
@Configuration                       // full mode: class is CGLIB-proxied
class CarConfig {
    @Bean Engine engine() { return new Engine(); }
    @Bean Car car() { return new Car(engine()); }   // returns the SAME singleton Engine
}
```

In **full mode** (`@Configuration`, default `proxyBeanMethods = true`) Spring subclasses the config class with CGLIB, so calling `engine()` inside `car()` is intercepted and returns the **singleton**. With `@Configuration(proxyBeanMethods = false)` (faster startup, used by Boot's own auto-configs), or when `@Bean` methods are inside a plain `@Component`, you are in **lite mode**: no interception, `engine()` is an ordinary Java call that makes a **new** object each time.

## Edge cases & gotchas

### Lite-mode inter-bean call surprise (real example)

```java
@Component                       // ❌ not @Configuration -> lite mode
class CarConfig {
    @Bean Engine engine() { System.out.println("new Engine"); return new Engine(); }
    @Bean Car car() { return new Car(engine()); }    // plain call!
}
```

```output
new Engine
new Engine
```

The container creates one `Engine` for the `engine()` bean and `car()` calls the method directly and builds a second one. Now the `Car` has a *different* engine from the bean everyone else gets (two database pools, two caches...). Fixes: use `@Configuration`, or better, take the dependency as a parameter, which works in both modes:

```java
@Bean Car car(Engine engine) { return new Car(engine); }   // ✅ always the bean
```

### Duplicate bean names: `BeanDefinitionOverrideException`

```java
@Bean Foo helper() { return new Foo("a"); }
@Bean Foo helper() { ... }              // in another config class, same name
```

```output
The bean 'helper', defined in class path resource [OtherConfig.class], could not be
registered. A bean with that name has already been defined in class path resource
[AppConfig.class] and overriding is disabled.

Action:

Consider renaming one of the beans or enabling overriding by setting
spring.main.allow-bean-definition-overriding=true
```

Plain Spring silently lets the later definition win; **Boot disables overriding** to catch accidents. Rename a bean, or (rarely) enable overriding. Two scanned classes with the same simple name in different packages fail differently: `ConflictingBeanDefinitionException: Annotation-specified bean name 'user' for bean class [a.User] conflicts with existing, non-compatible bean definition of same name and class [b.User]`. Give one a name: `@Component("billingUser")`.

### Default bean name quirks

`OrderService` becomes `orderService`, but a class whose first **two** letters are capitals keeps its name: `URLService` becomes `URLService` (the JDK's `Introspector.decapitalize` rule). If you look beans up by name, this surprises you.

### `static @Bean` for BeanFactoryPostProcessors

```java
@Configuration
class PostProcessorConfig {
    @Bean
    static PropertySourcesPlaceholderConfigurer pspc() {   // ✅ static
        return new PropertySourcesPlaceholderConfigurer();
    }
}
```

Bean *factory* post-processors run very early, before the container can inject into the config class. A non-static method forces Spring to instantiate the config class too early and logs: `@Bean method ... is non-static and returns an object assignable to Spring's BeanFactoryPostProcessor interface. This will result in a failure to process annotations such as @Autowired, @Resource and @PostConstruct within the method's declaring @Configuration class.` Make such methods `static`.

### Component scan misses classes outside the main package

```text
com.example.demo.DemoApplication     -> scans com.example.demo.**
com.example.shared.AuditService      -> NOT scanned
```

Result: `No qualifying bean of type 'AuditService'`. Fix with `scanBasePackages`, `@Import(AuditService.class)` or move the main class to `com.example`.

:::warn
Do not put your own `@ComponentScan` on the main class next to `@SpringBootApplication`. That replaces Boot's built-in scan (and its exclude filters for auto-configuration and test configuration). Use `@SpringBootApplication(scanBasePackages = ...)` or a separate `@Configuration` class.
:::

### `@Component` with no usable constructor

```java
@Component
class Weird {
    Weird(int x, String y) { }   // the only constructor, but int/String are not beans
}
```

A constructor parameter that is **not** a bean (`int`, `String`) cannot be injected unless you use `@Value`: startup fails with `required a bean of type 'java.lang.String' that could not be found`. And with several constructors and none annotated, Spring needs a no-arg one, else `No default constructor found`.

### Interfaces and abstract classes cannot be beans

```java
@Component
interface Greeter { }          // ignored by the scanner, silently
@Component
abstract class Base { }        // also skipped
```

Scanning only registers **concrete** classes. Annotate the implementation instead, and inject by the interface. You still *inject* an interface type; that is fine as long as one implementation bean exists.

### `@Controller` vs `@RestController`

```java
@Controller
class PageController {
    @GetMapping("/home") String home() { return "home"; }      // view name "home"
}
@RestController
class ApiController {
    @GetMapping("/ping") String ping() { return "home"; }      // body text "home"
}
```

`@Controller` treats a returned `String` as a *template name* to render; `@RestController` writes it to the response body. If your JSON endpoint returns a `404` because Spring looks for a template, you used `@Controller` without `@ResponseBody`.

### Generic bean injection by type

```java
@Component class UserRepo implements Repo<User> { }
@Component class OrderRepo implements Repo<Order> { }

@Service class Users { Users(Repo<User> repo) { } }     // gets UserRepo
```

Spring considers **generics** when matching types, so `Repo<User>` and `Repo<Order>` are different candidates. Raw `Repo` injection with two beans would be ambiguous.

### `@Bean` return type controls type-matching

```java
@Bean Object cache() { return new CaffeineCache(); }       // ❌ vague
@Bean CaffeineCache cache() { return new CaffeineCache(); } // ✅ specific
```

Before Spring instantiates the bean it only knows the **declared** return type. Declaring `Object` or a too-narrow interface can make by-type injection or `@ConditionalOnBean` miss it. Return the most specific type you want to be found by.

### Final classes, records and proxies

`@Component` on a `record` or `final class` works for plain injection. But when Spring must **subclass** the bean with CGLIB (for `@Transactional`, `@Async`, `@Cacheable` on a class without interface), it fails with something like `AopConfigException: Could not generate CGLIB subclass of class X`. A `@Configuration` class cannot be final (`@Configuration class 'X' may not be final`) unless `proxyBeanMethods=false`. Prefer non-final classes for beans using AOP features.

### Registering beans programmatically

```java
class MyRegistrar implements ImportBeanDefinitionRegistrar {
    @Override
    public void registerBeanDefinitions(AnnotationMetadata meta,
                                        BeanDefinitionRegistry registry) {
        registry.registerBeanDefinition("clock",
            BeanDefinitionBuilder.genericBeanDefinition(Clock.class,
                Clock::systemUTC).getBeanDefinition());
    }
}

@Configuration
@Import(MyRegistrar.class)
class RegistrarConfig { }
```

Useful for libraries that create a bean per scanned annotation (this is how Spring Data creates repository beans). In application code, `@Bean` is almost always enough.

## Recap

- A bean is an object managed by the container; stereotypes (`@Component`, `@Service`, `@Repository`, `@Controller`) mark your own classes, found by component scanning.
- `@Service` equals `@Component` functionally; `@Repository` adds exception translation; `@RestController` = `@Controller` + `@ResponseBody`.
- Use `@Configuration` + `@Bean` for third-party classes or non-trivial construction; take dependencies as `@Bean` method parameters.
- Default names: class name decapitalised; `@Bean` uses the method name. Duplicates fail (Boot disables overriding).
- Full mode (`@Configuration`) makes inter-bean calls return singletons; lite mode (`@Component`, `proxyBeanMethods=false`) does not.
- Scanning covers the main package and below; interfaces/abstract classes are skipped.
- Use `static` for `@Bean` methods returning `BeanFactoryPostProcessor`s.

## Check yourself

:::qa What is the practical difference between `@Component` and `@Service`?
None in behaviour; `@Service` documents intent and can be targeted by pointcuts. `@Repository` differs: it enables persistence exception translation. `@Controller` differs: it participates in web request mapping.
:::

:::qa A `@Bean` method `car()` calls `engine()` directly. When do you get the same `Engine` as the bean, and when a new one?
Inside a `@Configuration` class in full mode (CGLIB-proxied) you get the singleton bean. In lite mode (`@Component`, or `proxyBeanMethods=false`) you get a new object. Prefer parameters: `car(Engine engine)`.
:::

:::qa What is the default bean name of `@Bean DataSource ds()` in class `AppConfig`, and of a `@Component class PaymentService`?
`ds` (method name) and `paymentService` (decapitalised class name).
:::

:::qa Your Boot app fails with `A bean with that name has already been defined ... and overriding is disabled`. What are your options?
Rename one of the beans (or give an explicit name), or remove the duplicate. As a rare last resort, set `spring.main.allow-bean-definition-overriding=true`.
:::

:::qa You put `@Component` on an interface. What happens?
Nothing: the scanner ignores interfaces and abstract classes. Annotate the concrete implementation and inject by the interface type.
:::
