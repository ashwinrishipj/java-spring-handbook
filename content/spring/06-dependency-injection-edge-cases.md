---
title: Dependency Injection Edge Cases
summary: Multiple implementations, @Primary vs @Qualifier, injecting collections, optional beans, @Value, circular dependencies and the other tricky DI situations.
level: intermediate
---

## Why do we need this?

The first DI examples had one implementation per interface. Real projects do not stay that simple:

- You have `StripeGateway` **and** `PaypalGateway`, both implementing `PaymentGateway`. Which one should `CheckoutService` get?
- A dependency exists only in some environments (metrics in prod, not in tests).
- You want **all** implementations (every validator, every notifier), not just one.
- Two services need each other.
- You need plain values (a URL, a timeout), not beans.

```java
@Service
class CheckoutService {
    CheckoutService(PaymentGateway gateway) { }    // two beans of this type exist!
}
```

```output
Parameter 0 of constructor in com.shop.CheckoutService required a single bean,
but 2 were found:
    - paypalGateway: defined in file [.../PaypalGateway.class]
    - stripeGateway: defined in file [.../StripeGateway.class]

Action:

Consider marking one of the beans as @Primary, updating the consumer to accept multiple
beans, or using @Qualifier to identify the bean that should be consumed
```

:::why
Real applications have several candidates, optional parts and cycles, so you need precise rules and tools to tell Spring exactly what to inject.
:::

## The idea in plain words

Imagine ordering "a driver" from a taxi company that has three drivers. Spring runs a short **selection process**:

1. Find all candidates of the required **type**.
2. If you named one (`@Qualifier`), keep only the matching ones.
3. If still several, pick the one marked **primary**.
4. Still several? Try matching the **name** of your parameter/field to a bean name.
5. Still not unique? Throw `NoUniqueBeanDefinitionException`. Zero candidates and the dependency is required? Throw `NoSuchBeanDefinitionException`.

Alternatively you can say "give me *all* the drivers" (`List<PaymentGateway>`), or "maybe, if one is available" (`ObjectProvider`/`Optional`).

## How it works

### Choosing one: `@Primary`, `@Qualifier`, names

```java
@Service
@Primary                                   // the default choice
class StripeGateway implements PaymentGateway { }

@Service("paypal")
class PaypalGateway implements PaymentGateway { }

@Service
class CheckoutService {
    CheckoutService(PaymentGateway gateway) { }          // gets StripeGateway (primary)
}

@Service
class RefundService {
    RefundService(@Qualifier("paypal") PaymentGateway gateway) { }  // explicit
}
```

| Tool | Where | Meaning |
|---|---|---|
| `@Primary` | On a bean | "Use me when nobody is specific" |
| `@Qualifier("name")` | On the injection point | "I want exactly this bean" (by bean name or custom qualifier) |
| Parameter name match | Automatic fallback | A parameter called `paypalGateway` matches the bean `paypalGateway` |
| `@Priority` / `@Order` | On beans | Sorting for collections; `@Priority` also breaks ties for single injection |

**Precedence:** `@Qualifier` is applied first (it narrows the candidates), so a qualifier wins over `@Primary`.

### Custom qualifier annotations

```java
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
@Qualifier
public @interface Fast { }

@Service @Fast class RedisCache implements Cache { }
@Service class Consumer { Consumer(@Fast Cache cache) { } }   // type-safe, no strings
```

### Injecting all implementations

```java
@Service
class PaymentRouter {
    private final Map<String, PaymentGateway> gateways;   // key = bean name
    private final List<Validator> validators;             // ordered by @Order

    PaymentRouter(Map<String, PaymentGateway> gateways, List<Validator> validators) {
        this.gateways = gateways;
        this.validators = validators;
    }

    void pay(String method, long cents) {
        PaymentGateway g = gateways.get(method);          // "stripeGateway", "paypal"...
        if (g == null) throw new IllegalArgumentException("Unknown method " + method);
        g.charge(cents);
    }
}
```

This is the **strategy pattern with zero `if`/`switch`**: adding a new implementation bean automatically adds it to the map. `Set<T>` works too. `List<T>` is sorted by `@Order`/`Ordered`/`@Priority`.

### Optional and lazy lookups

```java
@Service
class ReportService {
    ReportService(ObjectProvider<Metrics> metrics,        // flexible
                  Optional<Cache> cache,                  // empty if none
                  @Autowired(required = false) Audit audit,  // null if none
                  @Nullable Tracer tracer) {              // null if none
        metrics.ifAvailable(m -> m.count("report"));      // run only if present
        Metrics m = metrics.getIfAvailable(() -> Metrics.NOOP);
    }
}
```

`ObjectProvider<T>` methods: `getObject()` (fails if none/many), `getIfAvailable()` (null if none), `getIfUnique()` (null if none or many), `stream()`, `orderedStream()`. The bean lookup happens when you call, so it is also lazy.

### `@Value`: plain values

```java
@Component
class MailConfig {
    private final String host;
    private final int timeoutSeconds;
    private final String user;

    MailConfig(@Value("${mail.host}") String host,
               @Value("${mail.timeout:30}") int timeoutSeconds,          // default 30
               @Value("#{systemProperties['user.name']}") String user) { // SpEL
        this.host = host; this.timeoutSeconds = timeoutSeconds; this.user = user;
    }
}
```

`${...}` reads a property (default after `:`). `#{...}` is a **SpEL** expression evaluated by Spring (math, method calls, bean references like `#{otherBean.name}`). For many related properties use `@ConfigurationProperties` (next topic).

### Lazy injection and generic injection

```java
CheckoutService(@Lazy ExpensiveService expensive) { }   // proxy now, real bean on first call
Users(Repo<User> repo) { }                              // generics are part of the match
```

### Injecting the container itself

`ApplicationContext`, `Environment`, `ResourceLoader`, `BeanFactory` and `ApplicationEventPublisher` are special "resolvable dependencies": just ask for them in a constructor.

```java
Config(Environment env) { String url = env.getProperty("db.url", "jdbc:h2:mem:x"); }
```

### `@Resource` by name, and `@Bean` method parameters

`@Resource(name = "paypal") PaymentGateway g;` matches by **name** first (`jakarta.annotation.Resource`). Parameters of `@Bean` methods are injected with the same rules as constructors, including `@Qualifier`:

```java
@Bean
Notifier notifier(@Qualifier("paypal") PaymentGateway gateway) { return new Notifier(gateway); }
```

### Circular dependencies in depth

```java
@Service class OrderService   { OrderService(InvoiceService i) { } }
@Service class InvoiceService { InvoiceService(OrderService o) { } }
```

They occur when two classes both want to "call back" the other. With constructors neither can be built first. The fixes, **in order of preference**:

1. **Redesign.** Usually one class has two jobs. Extract the shared part into a **third class** (`OrderTotals`) that both depend on, or let one side publish an **event** instead of calling directly.
2. **`@Lazy` on one injection point.** Spring injects a lightweight proxy and resolves the real bean on first call.
3. **Setter (or field) injection** on one side: Spring can create the object first and inject the other later.
4. **`spring.main.allow-circular-references=true`**: last resort; hides a design smell.

```java
@Service
class OrderService {
    OrderService(@Lazy InvoiceService invoices) { }     // breaks the cycle
}
```

## Edge cases & gotchas

### Name fallback needs the `-parameters` compiler flag

`Parameter name == bean name` only works if parameter names exist in the bytecode. Boot's Maven/Gradle setups pass `-parameters` for you; a plain Maven project without the Boot parent, or a mis-configured Gradle, may not. Since Spring Framework 6.1 there is no fallback to debug info, so without the flag the match silently stops working and you get `NoUniqueBeanDefinitionException`. Do not depend on it; write `@Qualifier` explicitly.

### `@Primary` vs `@Qualifier`

```java
@Service @Primary class StripeGateway implements PaymentGateway { }
@Service class PaypalGateway implements PaymentGateway { }

Refunds(@Qualifier("paypalGateway") PaymentGateway g) { }   // gets Paypal
```

The qualifier narrows candidates first, so the primary is ignored when a qualifier matches. `@Primary` on two beans of the same type gives `NoUniqueBeanDefinitionException: more than one 'primary' bean found among candidates`.

### `@Qualifier` and Lombok constructors

```java
@Service
@RequiredArgsConstructor
class RefundService {
    @Qualifier("paypal")
    private final PaymentGateway gateway;    // ❌ qualifier NOT copied to the generated constructor
}
```

Lombok does not copy `@Qualifier` onto the generated constructor parameter by default, so Spring sees an unqualified parameter and may complain about two candidates. Fix with a `lombok.config` file at the project root:

```text
lombok.copyableAnnotations += org.springframework.beans.factory.annotation.Qualifier
```

or write the constructor by hand.

### `@Value` on static fields, non-beans and `final` fields

```java
@Value("${app.name}") private static String name;   // ❌ ignored: stays null
```

`@Value` is processed only on **beans**, and only for instance members. In a class created by `new`, it never runs. A `final` field cannot be set by field injection; use a constructor parameter (shown above). Likewise, `@Value` on a constructor parameter works only for a bean constructor.

### Missing property: `Could not resolve placeholder`

```output
java.lang.IllegalArgumentException: Could not resolve placeholder 'mail.host' in value "${mail.host}"
```

The property is not defined in any source. Define it, or give a default: `${mail.host:localhost}`. An empty default `${x:}` makes the value an empty string.

### `@Value` type conversion failures

`@Value("${mail.timeout}") int t;` with `mail.timeout=abc` gives `Failed to convert value of type 'java.lang.String' to required type 'int'; ... NumberFormatException: For input string: "abc"` and startup fails. Spring converts to numbers, booleans, `Duration`, `List` (`a,b,c` into a list), enums... but the text must be valid.

### Collections with no matching beans

```java
Router(List<Validator> validators) { }      // no Validator beans exist
```

This **fails** (`NoSuchBeanDefinitionException: ... expected at least 1 bean which qualifies as autowire candidate`), because the dependency is required. If empty is fine, make it optional: `@Autowired(required = false)` on the parameter, or inject `ObjectProvider<Validator>` and use `provider.orderedStream().toList()`, which yields an empty list.

### `@Order` affects order, not creation

`@Order(1)` on a bean changes only its position when injected into a `List`/array (and the order of runners, aspects, filters). It does **not** make Spring create that bean first. Use `@DependsOn` for creation order.

### Profile-dependent beans leave holes

```java
@Service @Profile("prod") class RealMailer implements Mailer { }
@Service class Signup { Signup(Mailer mailer) { } }       // no Mailer under "dev"!
```

Under `dev` there is no `Mailer`: `required a bean of type 'Mailer' that could not be found`. Provide a fallback bean for the other profiles (`@Profile("!prod")`), or make the dependency optional.

### Mocks in tests replace beans

`@MockitoBean` (Spring Framework 6.2 / Boot 3.4+) or the older `@MockBean` replaces a bean of that type in the test context. Surprise cases: if two beans of the type exist, mocking by type may replace the wrong one (specify `name`); and the replaced bean's own dependencies are no longer created.

### Self-invocation and self-injection

```java
@Service
class Report {
    @Transactional void a() { }
    void b() { a(); }          // ❌ plain `this.a()`: bypasses the proxy, no transaction
}
```

Proxies work only for calls that come **from outside** the bean. Either move `a()` to another bean, or inject a self reference (`@Lazy @Autowired Report self;` then `self.a()`), which Spring permits only as a last resort. Moving the method is cleaner.

### Prototype beans in collections

```java
@Component @Scope("prototype") class Task { }
Runner(List<Task> tasks) { }       // ONE instance of each prototype, created now
```

Collection injection happens once at construction; you get one instance per prototype bean *at that moment*. For fresh instances later, inject `ObjectProvider<Task>` and call `getObject()`.

### `@Autowired` on `@Bean` factory method parameters

Parameters of `@Bean` methods behave like constructor arguments: they are injected, resolved with qualifiers/primary, and a missing bean fails startup. You do not write `@Autowired` there. This is the best way to wire inside `@Configuration` (rather than calling other `@Bean` methods).

### Qualifier by bean name auto-fallback

If a single candidate by type is not found and the parameter is named `paypal`, Spring tries bean name `paypal`. It is convenient but fragile: renaming a parameter in a refactor silently changes which bean is injected. Prefer explicit `@Qualifier`.

:::warn
Prefer one clear mechanism: `@Primary` for the default, `@Qualifier` for the exceptions. Relying on parameter names or `@Priority` makes behaviour depend on invisible details.
:::

## Recap

- Resolution order: type, then `@Qualifier`, then `@Primary`/`@Priority`, then parameter/field name; otherwise `NoUniqueBeanDefinitionException` (or `NoSuchBeanDefinitionException` when none).
- `@Qualifier` beats `@Primary`. Prefer explicit qualifiers or custom qualifier annotations over name fallback (which needs `-parameters`).
- Inject `List<T>`, `Set<T>` or `Map<String,T>` to get all implementations (strategy pattern); `@Order` sorts them but does not control creation.
- Use `ObjectProvider`, `Optional`, `required=false` or `@Nullable` for optional dependencies; an empty required collection fails.
- `@Value("${key:default}")` for plain values (bean instance members only); a missing key throws `Could not resolve placeholder`.
- Break circular dependencies by redesign first, then `@Lazy` or setter injection; `allow-circular-references` is the last resort.
- Beware Lombok and `@Qualifier`, profile-dependent holes and self-invocation bypassing proxies.

## Check yourself

:::qa Two `PaymentGateway` beans exist, one `@Primary`. A constructor parameter has `@Qualifier("paypal")` naming the non-primary one. Which is injected?
The qualified one (`paypal`). The qualifier narrows the candidates before `@Primary` is considered.
:::

:::qa What is injected into `Router(Map<String, PaymentGateway> gateways)`, and what are the keys?
All `PaymentGateway` beans, keyed by their bean names (for example `stripeGateway`, `paypal`). Adding a new implementation bean adds a new entry with no other code change.
:::

:::qa `@Value("${api.url}")` throws `Could not resolve placeholder 'api.url'`. Name two fixes.
Define `api.url` in a property source (file, env var `API_URL`, command line), or provide a default with `${api.url:http://localhost}`.
:::

:::qa A `@Transactional` method `a()` is called from `b()` in the same class and no transaction starts. Why?
The call is `this.a()`, which bypasses the Spring proxy that adds transactions. Move `a()` to another bean, or call it through an injected proxy reference.
:::

:::qa Order the circular dependency fixes from best to worst.
Redesign (extract a third class or use events), then `@Lazy` on one injection point, then setter/field injection on one side, and finally `spring.main.allow-circular-references=true`.
:::
