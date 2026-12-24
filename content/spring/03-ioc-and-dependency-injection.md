---
title: IoC & Dependency Injection
summary: Why classes should not create their own helpers, how the Spring container builds and wires objects, and why constructor injection is the default.
level: beginner
---

## Why do we need this?

Look at a class that builds its own helper:

```java
public class NotificationService {
    // ❌ bad: tight coupling, the class chooses the exact implementation
    private final EmailSender sender = new EmailSender("smtp.company.com", 25);

    public void welcome(String user) {
        sender.send(user, "Welcome!");
    }
}
```

What is wrong?

- **Cannot swap.** To send SMS instead of email, you must edit this class.
- **Cannot test.** A unit test of `NotificationService` sends real emails, because the real `EmailSender` is baked in.
- **Config is buried.** The SMTP host is hard-coded inside a business class.
- **Lifecycle is scattered.** Ten classes each `new` their own `EmailSender`; each opens its own connection. Who shares one? Who closes it?
- **Hidden structure.** To learn what depends on what, you must read every class.

The cure is simple: the class should only say *what it needs* (a `MessageSender`) and let **someone else** decide which one, create it and hand it over.

:::why
Inversion of Control moves the job of creating and connecting objects out of your classes, so each class depends on abstractions it is given, which makes code swappable, testable and easy to configure.
:::

## The idea in plain words

**Inversion of Control (IoC)** is a design principle: instead of *your code* controlling the creation of its collaborators, a **framework or container** controls it. Compare a normal program (you call the library) with a framework (the framework calls you).

**Dependency Injection (DI)** is the technique that implements IoC: the container *injects* (passes in) the dependencies a class needs.

Think of a **film set**. An actor does not hire the lighting crew or build the stage; the director (the container) assembles the crew and gives the actor a stage to work on. The actor just says "I need a stage". Replace the stage with a green screen for a rehearsal, and the actor's performance code does not change.

```text
Without IoC:   OrderService --creates--> EmailSender
With IoC:      Container --creates--> EmailSender
               Container --creates--> OrderService(EmailSender)   (injects it)
```

DI does not *need* Spring. You can do it by hand with plain Java (see below). Spring just automates it for hundreds of classes.

## How it works

### DI by hand, no framework

```java title="Main.java"
interface MessageSender { void send(String to, String text); }

class EmailSender implements MessageSender {
    public void send(String to, String text) {
        System.out.println("EMAIL to " + to + ": " + text);
    }
}

class FakeSender implements MessageSender {              // used in tests
    final java.util.List<String> sent = new java.util.ArrayList<>();
    public void send(String to, String text) { sent.add(to + ":" + text); }
}

class NotificationService {
    private final MessageSender sender;                  // depends on the interface
    NotificationService(MessageSender sender) { this.sender = sender; }
    void welcome(String user) { sender.send(user, "Welcome!"); }
}

public class Main {
    public static void main(String[] args) {
        new NotificationService(new EmailSender()).welcome("ann");
        FakeSender fake = new FakeSender();
        new NotificationService(fake).welcome("bob");
        System.out.println(fake.sent);
    }
}
```

```output
EMAIL to ann: Welcome!
[bob:Welcome!]
```

`NotificationService` never mentions `EmailSender`. `main` plays the container: the one place that decides which concrete classes are connected. In a real app that place would be huge; Spring writes it for you.

### The same with Spring

```java title="NotificationService.java"
@Component
class EmailSender implements MessageSender { /* ... */ }

@Service
class NotificationService {
    private final MessageSender sender;

    // @Autowired is optional when there is exactly one constructor (since Spring 4.3)
    NotificationService(MessageSender sender) { this.sender = sender; }
}
```

Spring sees `NotificationService` needs a `MessageSender`, finds the `EmailSender` bean, and passes it in.

### What is a bean?

A **bean** is simply an object whose creation and wiring is managed by the Spring container. A plain `new Foo()` object you made yourself is *not* a bean, even if `Foo` has `@Component` on it.

### BeanFactory vs ApplicationContext

| | `BeanFactory` | `ApplicationContext` |
|---|---|---|
| Role | Basic container: creates beans, injects dependencies | Extends `BeanFactory` with more |
| Events, i18n, resource loading | No | Yes |
| Eager singleton creation at startup | No (lazy) | Yes (by default) |
| AOP / BeanPostProcessor auto-detection | Manual | Automatic |
| Used in real apps | Almost never directly | Always (Boot creates one) |

When people say "the Spring container" they mean the `ApplicationContext`.

### How the container starts (the phases)

```text
1. Read metadata      : scan @Component classes, read @Configuration/@Bean methods
2. Bean definitions   : build a "recipe" (BeanDefinition) per bean: class, scope, deps
3. Post-process defs  : BeanFactoryPostProcessors may edit recipes (e.g. ${...} placeholders)
4. Instantiate        : call constructors (in dependency order), singletons eagerly
5. Inject             : fill remaining dependencies (setters / fields)
6. Initialize         : @PostConstruct, BeanPostProcessors (proxies for @Transactional etc.)
7. Ready              : ContextRefreshedEvent, then "Started ... in N seconds"
```

Metadata can come from annotations, Java `@Configuration` classes or (legacy) XML. The container builds a graph, so if `A` needs `B` and `B` needs `C`, it creates `C`, then `B`, then `A`. We explore the lifecycle in the *Bean Scopes and Lifecycle* topic.

### The three kinds of injection

```java
@Service
class OrderService {
    // 1. Constructor injection (recommended)
    private final PaymentService payment;
    OrderService(PaymentService payment) { this.payment = payment; }

    // 2. Setter injection (for optional / re-settable deps)
    private AuditLog audit;
    @Autowired(required = false)
    void setAudit(AuditLog audit) { this.audit = audit; }

    // 3. Field injection (discouraged)
    @Autowired
    private StockService stock;
}
```

### Why constructor injection is the default

| Benefit | Why |
|---|---|
| `final` fields | Dependencies cannot be reassigned; object is immutable and thread-safe-friendly |
| Required deps are obvious | You cannot create the object without them; no half-built objects |
| Testable without Spring | `new OrderService(fakePayment)`, no container, no reflection |
| Cycles fail fast | A needs B needs A fails at startup instead of hiding |
| No reflection hacks | Fields stay private and unmodifiable by the framework |
| Smell detector | A constructor with 9 parameters screams "this class does too much" |

With Lombok you can skip writing the constructor: `@RequiredArgsConstructor` generates one for all `final` fields.

```java
@Service
@RequiredArgsConstructor
class OrderService {
    private final PaymentService payment;     // injected through the generated constructor
    private final StockService stock;
}
```

### Program to an interface

```java
public interface PaymentGateway { void charge(long cents); }

@Service class StripeGateway implements PaymentGateway { public void charge(long c) { } }

@Service
class CheckoutService {
    private final PaymentGateway gateway;           // the interface, not StripeGateway
    CheckoutService(PaymentGateway gateway) { this.gateway = gateway; }
}
```

Later a second implementation (`PaypalGateway`) can appear; with several implementations you must tell Spring which one (see the *DI Edge Cases* topic).

### Getting a bean programmatically (and why to avoid it)

```java
ApplicationContext ctx = SpringApplication.run(DemoApplication.class, args);
OrderService svc = ctx.getBean(OrderService.class);   // works, but...
```

This is the *service locator* pattern: your class reaches out and pulls what it needs. It hides dependencies and needs a context in tests. Use it only in framework-like glue code (a `main` method, a test, integration with non-Spring code). Inside beans, inject.

## Edge cases & gotchas

### `new` on a Spring-managed class does not inject anything

The most common mistake of all:

```java
@Service
class ReportService {
    @Autowired private ReportRepository repo;     // filled only for Spring-created instances
    String run() { return repo.findAll().toString(); }
}

class Util {
    String go() {
        ReportService s = new ReportService();    // ❌ you created it, Spring did not
        return s.run();                           // NullPointerException: repo is null
    }
}
```

Spring injects only into objects **it** creates. The `@Autowired` annotation is just a note; the container does the work. Fix: inject `ReportService` into `Util` (and make `Util` a bean too).

### `@Autowired` in a non-bean class does nothing

Same reason: if the class is not a bean (no `@Component`, no `@Bean`, not scanned), the field stays `null`. No error, no warning. Typical case: a plain helper class or an object created by another library, a JPA `@Entity`, or a `new`-ed listener.

### Field injection pitfalls

```java
@Service
class Bad {
    @Autowired private Repo repo;        // can't be final, hidden dependency
}
```

- Cannot be `final`, so the object is mutable and can be seen half-initialised.
- Dependencies are hidden: the constructor signature says nothing.
- Unit tests must use reflection or a Spring runner to set the private field. (Mockito's `@InjectMocks` does this for you, which masks the smell.)
- `new Bad()` compiles, but `repo` is `null` at first use.

### Injection into static fields does not work

```java
@Autowired
private static Repo repo;       // ❌ ignored
```

Spring injects into **instances**. For `static` fields it logs something like `Autowired annotation is not supported on static fields` and leaves them `null`. If you truly need static access, inject into an instance and assign in a `@PostConstruct`, or (better) rethink: static state is exactly what DI tries to avoid.

### Several constructors: mark one with `@Autowired`

```java
@Service
class PricingService {
    PricingService() { }                         // used by tests?
    PricingService(TaxRules rules) { }           // which one does Spring use?
}
```

With **one** constructor Spring uses it. With **several**, Spring needs a hint: put `@Autowired` on exactly one. With several and no hint, Spring tries the **no-arg** one; if there is none you get:

```output
BeanInstantiationException: Failed to instantiate [PricingService]: No default constructor found
```

A `record` has one canonical constructor, so records work as beans without `@Autowired`.

### Circular dependencies: a preview

```java
@Service class A { A(B b) { } }
@Service class B { B(A a) { } }       // A needs B needs A
```

Constructor injection cannot create either one first. Startup fails with something like:

```output
***************************
APPLICATION FAILED TO START
***************************

Description:

The dependencies of some of the beans in the application context form a cycle:

┌─────┐
|  a defined in file [...A.class]
↑     ↓
|  b defined in file [...B.class]
└─────┘

Action:

Relying upon circular references is discouraged and they are prohibited by default.
Update your application to remove the dependency cycle between beans. As a last resort,
it may be possible to break the cycle automatically by setting
spring.main.allow-circular-references to true.
```

Underneath you may see `BeanCurrentlyInCreationException`. Since Boot 2.6 cycles are **prohibited by default**. The correct fix is redesign (extract a third class, use events); the property is a last resort. We cover the options in the *DI Edge Cases* topic.

### Too many constructor parameters

If a constructor takes 8 dependencies, the class has too many responsibilities (Single Responsibility Principle). Constructor injection makes this ugly on purpose. Split the class; do not switch to field injection to hide the problem.

### Setter injection cannot fill `final` fields

`final` fields must be set in the constructor, so setter and field injection are incompatible with `final`. If you want immutability, the constructor is the only way.

### Injecting a prototype into a singleton: a preview

A singleton is built once, so its dependencies are injected once. A prototype bean injected into it is therefore created **once**, not per use. The fix (`ObjectProvider`, scoped proxy) is in the *Scopes* topic.

### Bean not found: the message and the checklist

```output
Description:

Parameter 0 of constructor in com.example.OrderService required a bean of type
'com.example.PaymentGateway' that could not be found.

Action:

Consider defining a bean of type 'com.example.PaymentGateway' in your configuration.
```

Checklist: (1) Does the class have a stereotype (`@Component`, `@Service`...) or a `@Bean` method? (2) Is it in a package **below** the main class? (3) Is it an interface or abstract class (no bean for those unless an implementation exists)? (4) Is it excluded by a `@Profile` or `@Conditional`? (5) Is the dependency's jar actually on the classpath? A programmatic lookup fails with `NoSuchBeanDefinitionException: No qualifying bean of type ... available`.

### Optional dependencies

```java
@Service
class Mailer {
    Mailer(@Autowired(required = false) Metrics metrics) { }        // null if absent
    // or
    Mailer(Optional<Metrics> metrics) { }                           // empty if absent
    // or
    Mailer(ObjectProvider<Metrics> metrics) { metrics.ifAvailable(m -> { }); }
}
```

All three make a missing bean acceptable. `ObjectProvider` is the most flexible (it can also be lazy and handle many/prototype beans).

### Order of initialization

Spring creates beans in **dependency order**, but between independent beans the order is not something to rely on. If bean `X` must be initialised before `Y` without a code-level dependency, use `@DependsOn("x")`. Do not rely on alphabetical or declaration order.

### Pure DI needs no Spring

A `main` method (or a test) that calls constructors is perfect DI, and it is the best way to unit-test: `new OrderService(new FakePayment())`. If a class can only be built by Spring, the design has leaked the framework into the business logic.

### `@Autowired` vs `@Inject` vs `@Resource`

| Annotation | Package | Matching rule | Notes |
|---|---|---|---|
| `@Autowired` | `org.springframework...` | **By type**, then qualifier/name fallback | Has `required` flag |
| `@Inject` | `jakarta.inject` | By type (like `@Autowired`) | Needs the `jakarta.inject-api` dependency; no `required` |
| `@Resource` | `jakarta.annotation` | **By name** first, then by type | Fields and setters only, no constructors |

Prefer `@Autowired` (or none, with one constructor) for consistency.

:::warn
In Boot 3 these JSR annotations live in `jakarta.*` (`jakarta.annotation.Resource`, `jakarta.inject.Inject`). Old `javax.annotation.Resource` imports will not compile.
:::

## Recap

- IoC: the container, not your class, creates and connects objects. DI is how: dependencies are passed in.
- A bean is an object managed by the `ApplicationContext`. `new Foo()` is never a bean.
- Constructor injection is the default: `final` fields, required deps, plain-Java testability, cycles detected early.
- `@Autowired` is optional with a single constructor; with several, annotate one.
- Field injection and static injection are pitfalls: hidden deps, `null` when built with `new`, static ignored.
- Program to interfaces; avoid `ctx.getBean` inside beans.
- Circular constructor dependencies fail at startup (prohibited by default since Boot 2.6): redesign instead of enabling cycles.

## Check yourself

:::qa A class has `@Autowired private Repo repo;` and `Foo f = new Foo(); f.run();` throws `NullPointerException`. Why?
Spring injects only into instances it creates. `new Foo()` bypasses the container, so `repo` is never set. Obtain `Foo` through injection (make it a bean and inject it) instead of `new`.
:::

:::qa Why is constructor injection preferred over field injection?
It allows `final` fields, makes dependencies explicit and mandatory, lets you instantiate and test the class without Spring or reflection, and exposes circular dependencies and bloated classes early.
:::

:::qa A class has two constructors and no `@Autowired`. What does Spring do?
It looks for a no-arg constructor and uses that. If none exists it throws `BeanInstantiationException: ... No default constructor found`. Put `@Autowired` on the constructor you want.
:::

:::qa What is the difference between `BeanFactory` and `ApplicationContext`?
`ApplicationContext` extends `BeanFactory` and adds events, internationalisation, resource loading, automatic post-processor registration and eager singleton creation. Applications always use an `ApplicationContext`.
:::

:::qa Beans A and B inject each other through constructors. What happens on Boot 3?
Startup fails with a "dependencies form a cycle" error (rooted in `BeanCurrentlyInCreationException`), because circular references are prohibited by default. Fix the design; `spring.main.allow-circular-references=true` is only a last resort.
:::
