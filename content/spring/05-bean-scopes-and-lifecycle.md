---
title: Bean Scopes & Lifecycle
summary: How many instances Spring creates and for how long, the exact order of init and destroy callbacks, and the singleton, prototype and proxy traps.
level: intermediate
---

## Why do we need this?

Two questions come up the moment you let a framework create your objects:

1. **How many instances should exist?** A stateless `OrderService` can be shared by every request. But an object holding one user's shopping cart must *not* be shared between users, and a "current request" object must live only as long as one HTTP request.
2. **When does setup and cleanup happen?** A connection pool must be opened *after* its settings are injected and closed *before* the application stops. If you do this in the constructor, the injected fields are not there yet; if you forget to close, resources leak.

```java
@Service
class ReportService {
    private final Template template;
    ReportService(Template template) {
        template.load();         // ❌ is the Template fully ready yet? is this the right moment?
    }
}
```

Scopes answer question 1, lifecycle callbacks answer question 2.

:::why
Scopes decide how many instances of a bean exist and who shares them; lifecycle callbacks give you safe hooks to set up after injection and clean up before shutdown.
:::

## The idea in plain words

Think of a coffee shop.

- **Singleton** = the espresso machine. One for the whole shop, everybody shares it, so it had better not remember anyone's order.
- **Prototype** = a paper cup. Every time someone asks, they get a fresh one, and the shop does not clean it up afterwards.
- **Request** = a tray for one customer visit; **session** = a loyalty card for one customer; **application** = the shop sign.

The lifecycle is the **opening and closing routine**: unpack the machine (instantiate), plug it in and connect water (inject), run a test shot (init callback), open for business, and at closing time turn it off (destroy callback).

## How it works

### The scopes

| Scope | Instances | Lives for | Notes |
|---|---|---|---|
| `singleton` (default) | One per container | The whole app | Created eagerly at startup |
| `prototype` | New each time requested | Until you drop it | Spring does **not** manage destruction |
| `request` | One per HTTP request | The request | Web apps only |
| `session` | One per HTTP session | The session | Web apps only |
| `application` | One per `ServletContext` | The web app | Like a singleton at servlet level |
| `websocket` | One per WebSocket session | The socket | Web apps only |

```java
@Component
@Scope("prototype")                // or ConfigurableBeanFactory.SCOPE_PROTOTYPE
class ShoppingCart { }

@Bean
@Scope("prototype")                // works on @Bean methods too
ShoppingCart cart() { return new ShoppingCart(); }

@Component
@RequestScope                      // shortcut for @Scope("request") with proxy
class RequestInfo { }
```

### The lifecycle, step by step

```text
 1. Instantiate           constructor runs
 2. Populate              @Autowired fields/setters injected
 3. Aware callbacks       BeanNameAware, BeanFactoryAware, ApplicationContextAware
 4. BeanPostProcessor     postProcessBeforeInitialization(bean)
 5. Init callbacks        @PostConstruct  ->  afterPropertiesSet()  ->  custom initMethod
 6. BeanPostProcessor     postProcessAfterInitialization(bean)   <- proxies (AOP) created here
 7. READY                 bean is in use
 ----- shutdown -----
 8. Destroy callbacks     @PreDestroy  ->  destroy() (DisposableBean)  ->  custom destroyMethod
```

| Mechanism | Style | Order among init callbacks |
|---|---|---|
| `@PostConstruct` / `@PreDestroy` (`jakarta.annotation`) | Annotation, recommended | 1st (init) / 1st (destroy) |
| `InitializingBean.afterPropertiesSet` / `DisposableBean.destroy` | Spring interface | 2nd |
| `@Bean(initMethod = "...", destroyMethod = "...")` | Config | 3rd, best for 3rd-party classes |

### A printed-trace demo

```java title="TraceBean.java"
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.BeanNameAware;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.InitializingBean;
import org.springframework.stereotype.Component;

@Component
public class TraceBean implements BeanNameAware, InitializingBean, DisposableBean {

    public TraceBean() { System.out.println("1 constructor"); }

    @Override public void setBeanName(String name) {
        System.out.println("2 BeanNameAware: " + name);
    }
    @PostConstruct public void postConstruct() {
        System.out.println("4 @PostConstruct");
    }
    @Override public void afterPropertiesSet() {
        System.out.println("5 afterPropertiesSet");
    }
    @PreDestroy public void preDestroy() {
        System.out.println("6 @PreDestroy");
    }
    @Override public void destroy() {
        System.out.println("7 DisposableBean.destroy");
    }
}
```

A tiny `BeanPostProcessor` prints step 3 for this one bean only (otherwise it would print for every bean in the app):

```java title="TraceBpp.java"
@Component
class TraceBpp implements BeanPostProcessor {
    @Override
    public Object postProcessBeforeInitialization(Object bean, String name) {
        if (name.equals("traceBean")) System.out.println("3 BeanPostProcessor before-init");
        return bean;
    }
}
```

Starting the context and then closing it prints:

```output
1 constructor
2 BeanNameAware: traceBean
3 BeanPostProcessor before-init
4 @PostConstruct
5 afterPropertiesSet
6 @PreDestroy
7 DisposableBean.destroy
```

(A `@Bean(initMethod = "...")` would add one more line right after `afterPropertiesSet`, and a `destroyMethod` one right after `destroy`.) Note `@PostConstruct` is itself implemented by a `BeanPostProcessor` (`CommonAnnotationBeanPostProcessor`), which is why it runs inside step 4-5.

### BeanPostProcessor basics

```java
@Component
class TimingBpp implements BeanPostProcessor {
    @Override
    public Object postProcessAfterInitialization(Object bean, String name) {
        if (bean instanceof ReportService) {
            System.out.println("ReportService is ready");
        }
        return bean;          // may return a WRAPPER/PROXY instead
    }
}
```

A `BeanPostProcessor` sees **every** bean. `@Transactional`, `@Async`, `@Cacheable` all work by returning a proxy from `postProcessAfterInitialization`. This is why proxies appear *after* init callbacks.

### Lazy initialization and `@DependsOn`

```java
@Component
@Lazy                       // created on first use, not at startup
class HeavyReport { }

@Component
@DependsOn("schemaMigrator")   // make sure that bean is initialised first
class OrderLoader { }
```

Globally: `spring.main.lazy-initialization=true`.

### Hooks at startup and shutdown

- `CommandLineRunner` / `ApplicationRunner`: run once after the context is ready (order them with `@Order`).
- `SmartLifecycle`: `start()`, `stop()`, `getPhase()`; for components that run (message listeners, schedulers) and need ordered startup and shutdown.

```java
@Component
class Poller implements SmartLifecycle {
    private volatile boolean running;
    public void start() { running = true; /* begin polling */ }
    public void stop()  { running = false; /* stop cleanly */ }
    public boolean isRunning() { return running; }
    public int getPhase() { return 100; }   // lower phases start first, stop last
}
```

## Edge cases & gotchas

### Singletons are shared, so they must be stateless

```java
@Service
class PriceService {
    private BigDecimal lastTotal;                 // ❌ shared mutable state

    BigDecimal total(Order o) {
        lastTotal = o.sum();                      // request A writes...
        applyDiscount();                          // ...request B overwrites meanwhile
        return lastTotal;                         // A may return B's value!
    }
}
```

All web threads call the **same** instance. Two concurrent requests interleave and read each other's data (a race condition that appears only under load). Fix: keep state in **local variables** or method parameters, make fields immutable (`final`), or use thread-safe types (`AtomicInteger`, `ConcurrentHashMap`) when shared state is genuinely needed.

:::edge
Surprise: this bug passes every single-user test and every manual click-through. It appears in production under load.
:::

### Prototype injected into a singleton is created once

```java
@Component @Scope("prototype") class Cart { }

@Service
class CheckoutService {
    private final Cart cart;
    CheckoutService(Cart cart) { this.cart = cart; }   // ❌ injected ONCE, then shared
}
```

The singleton is built once, so its prototype is requested once. Every checkout shares the same cart. Three fixes:

```java
// 1. ObjectProvider (clearest)
CheckoutService(ObjectProvider<Cart> carts) { this.carts = carts; }
void checkout() { Cart c = carts.getObject(); }        // new each call

// 2. Scoped proxy
@Component @Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)
class Cart { }                                          // every method call goes to a fresh target

// 3. @Lookup method injection
@Lookup Cart newCart() { return null; }                 // Spring overrides it to return a new bean
```

Prefer `ObjectProvider`. A scoped proxy makes **each method call** hit a new prototype, which is rarely what you want for stateful objects.

### Spring does not call `@PreDestroy` on prototypes

Spring creates, injects and initialises a prototype, then **forgets it** (the garbage collector owns it). Destroy callbacks never run. If a prototype holds resources, close them yourself (or manage them from a singleton).

### Request-scoped bean in a singleton needs a proxy

```output
BeanCreationException: Error creating bean with name 'scopedTarget.requestInfo':
Scope 'request' is not active for the current thread; consider defining a scoped
proxy for this bean if you intend to refer to it from a singleton;
nested exception is java.lang.IllegalStateException: No thread-bound request found
```

A singleton is built at startup when no request exists. The fix is a **proxy**: `@Scope(value = WebApplicationContext.SCOPE_REQUEST, proxyMode = ScopedProxyMode.TARGET_CLASS)` or the shortcut `@RequestScope`. The singleton holds the proxy, which looks up the real per-request bean on each call. The same error appears when you touch a request-scoped bean from a background thread or `@Async` method.

### `@PostConstruct` runs before the proxy exists

```java
@Service
class Seeder {
    @Autowired SeedRepository repo;

    @PostConstruct
    void seed() {
        repo.saveAll(defaults());     // ❌ @Transactional on THIS bean is not applied yet
    }
}
```

Transaction, async and cache proxies are created in the **after-init** step, so inside `@PostConstruct` you are talking to the raw object and annotations on it do nothing. Also other beans may not be fully started. Move such work to an `ApplicationRunner` or `@EventListener(ApplicationReadyEvent.class)` method, which run once everything (including proxies) is ready.

### `@PostConstruct` and `@PreDestroy` moved packages

In Boot 3 they live in `jakarta.annotation`. `import javax.annotation.PostConstruct;` no longer compiles on Spring 6 / Boot 3.

### An exception in `@PostConstruct` kills startup

```output
BeanCreationException: Error creating bean with name 'seeder': Invocation of init method failed;
nested exception is java.lang.IllegalStateException: ...
```

One failing init stops the whole context from starting. That is often good (fail fast), but do not do optional or flaky work (calling a remote API) there; catch and log, or defer to a runner.

### `@PreDestroy` is not called on a crash or `kill -9`

Destroy callbacks run on **graceful shutdown**: the context closes via a JVM shutdown hook on `SIGTERM`/Ctrl+C or `System.exit`. `kill -9`, power loss, or an `OutOfMemoryError` crash skip them. Never rely on `@PreDestroy` for data safety. For web apps enable `server.shutdown=graceful` and `spring.lifecycle.timeout-per-shutdown-phase=30s` so in-flight requests finish. Some IDE "stop" buttons kill the process without the hook.

### `@Lazy` hides startup errors until first use

A misconfigured eager bean fails at startup (good: you see it during deployment). With `@Lazy` or `spring.main.lazy-initialization=true` the same error appears when the first user hits that code path, in production, at 3 a.m. Lazy init trades startup time for risk; test the lazily created beans too.

### `destroyMethod` is inferred for `@Bean`

For a `@Bean`, Spring automatically calls a public no-arg `close()` or `shutdown()` method on destroy if one exists. Great for `DataSource`, `ExecutorService`; a surprise if your `close()` should *not* run (a shared resource owned elsewhere). Disable with `@Bean(destroyMethod = "")`.

### "Singleton" means one per container, not per JVM

```java
var ctx1 = new AnnotationConfigApplicationContext(AppConfig.class);
var ctx2 = new AnnotationConfigApplicationContext(AppConfig.class);
ctx1.getBean(Foo.class) == ctx2.getBean(Foo.class);   // false
```

Spring's singleton is not the GoF singleton (one per class loader). Two contexts (parent/child, tests with different configs, DevTools restart) hold separate instances.

### Creation order is not guaranteed without dependencies

Independent beans can be created in any order. If bean B secretly needs A's startup side-effect (migrations, registering a driver), say it: `@DependsOn("a")`, or inject A. `@Order` does **not** control creation order; it only sorts collections and runners.

### Session scope and stateless APIs

Session-scoped beans rely on an HTTP session, usually stored in server memory and tied to a cookie. A stateless REST API with JWTs has no session, and in a multi-instance deployment sessions need sticky routing or a shared store. Avoid session scope for APIs; keep state in the client token or a database.

### Eager singletons slow startup

Every singleton is created at startup. A 400-bean app with heavy init (cache warming, Hibernate scan) takes many seconds. Profile startup, trim unused starters, make slow work asynchronous, and use `@Lazy` selectively.

## Recap

- Default scope is singleton: one shared instance per container, created eagerly. Use prototype, request, session, application or websocket when you need different lifetimes.
- Singletons must be stateless or thread-safe; keep mutable data in locals.
- Lifecycle order: constructor, injection, Aware, BPP before, `@PostConstruct`, `afterPropertiesSet`, `initMethod`, BPP after (proxies), ready, then `@PreDestroy`, `destroy`, `destroyMethod`.
- Prototype inside singleton is injected once: use `ObjectProvider`, `@Lookup` or a scoped proxy. Spring does not destroy prototypes.
- Request/session beans in singletons need a scoped proxy.
- `@PostConstruct` is too early for transactions/proxies and a failure aborts startup; use `ApplicationReadyEvent` or runners for later work.
- Destroy callbacks need graceful shutdown; `@Lazy` delays errors; use `@DependsOn` rather than hoping for an order.

## Check yourself

:::qa A singleton `CheckoutService` has a constructor-injected `@Scope("prototype")` `Cart`. How many carts exist across 100 checkouts, and how do you fix it?
One. The singleton is built once and keeps the same injected `Cart`. Inject `ObjectProvider<Cart>` and call `getObject()` per checkout (or use `@Lookup` / a scoped proxy).
:::

:::qa In which order do `@PostConstruct`, `afterPropertiesSet` and a custom `initMethod` run, and where are AOP proxies created?
`@PostConstruct`, then `afterPropertiesSet()`, then the custom `initMethod`. Proxies are created afterwards in `BeanPostProcessor.postProcessAfterInitialization`.
:::

:::qa Why does `@Transactional` not work for code inside `@PostConstruct` of the same bean?
The transactional proxy is created after initialisation, so during `@PostConstruct` you are executing on the raw target. Run that code later, e.g. in an `ApplicationRunner` or an `ApplicationReadyEvent` listener.
:::

:::qa A `@PreDestroy` method closes a file and flushes data, but the process was killed with `kill -9`. What happens?
It does not run. Destroy callbacks depend on the context closing through a shutdown hook (SIGTERM, Ctrl+C, `System.exit`). `kill -9` or a hard crash skips them, so never rely on it for durability.
:::

:::qa A singleton `AuditService` has a field `private User current;` set on each call. What goes wrong?
The single instance is shared by all request threads, so concurrent requests overwrite each other's `current` (a race). Pass the user as a parameter or use local variables.
:::
