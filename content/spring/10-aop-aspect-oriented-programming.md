---
title: AOP – Aspect-Oriented Programming
summary: Run shared code (logging, timing, security, transactions) around many methods without touching them, and learn why proxies make it work.
level: intermediate
---

## Why do we need this?

Imagine a service with 50 methods. Your manager says: "log every call, measure how long it takes, and check the user is allowed to call it." Without AOP, you write this:

```java
public Order placeOrder(OrderRequest req) {
    log.info("placeOrder started");                    // logging
    long start = System.nanoTime();                    // timing
    if (!securityService.canPlaceOrder()) {            // security
        throw new AccessDeniedException("no");
    }
    try {
        Order order = doTheRealWork(req);              // <- the ONLY business line
        return order;
    } catch (RuntimeException e) {
        log.error("placeOrder failed", e);             // logging again
        throw e;
    } finally {
        log.info("placeOrder took {} ms",
                 (System.nanoTime() - start) / 1_000_000);
    }
}
```

Now copy-paste that into the other 49 methods. Three things go wrong:

- The real logic is buried under noise. You can't see what the method does.
- When the logging format changes, you edit 50 places and forget two.
- Every new developer must remember to paste the boilerplate. They won't.

Things like logging, timing, security, transactions and caching are called **cross-cutting concerns**. They *cut across* many classes, but none of those classes is really "about" them.

**Aspect-Oriented Programming (AOP)** lets you write that code once, in one class, and say "run it around every method that matches this rule." Your service goes back to containing only business logic. In fact, `@Transactional`, `@Cacheable`, `@Async` and Spring Security's `@PreAuthorize` are all built on AOP. If you understand this topic, you understand why those annotations sometimes mysteriously do nothing.

:::why
AOP moves repeated "around the method" code (logging, timing, security, transactions) into one place, so business methods stay clean and the extra behaviour is applied automatically.
:::

## The idea in plain words

Think of a hotel. Guests (callers) ask the room-service chef (your method) for a meal. The hotel wants every order to be written down, timed, and checked for the guest's room number. You don't teach the chef to do all that. Instead you put a **receptionist** between the guest and the chef. The guest talks to the receptionist, who writes things down, passes the order to the chef, times the answer, and hands the meal back. The guest *thinks* they talked to the chef.

In Spring, that receptionist is a **proxy**: a stand-in object that looks exactly like your bean but does extra work around each call.

Here is the vocabulary, in hotel terms:

| Term | Plain meaning | Hotel version |
|---|---|---|
| **Aspect** | A class holding the shared behaviour | The receptionist's job description |
| **Join point** | A moment you could hook into. In Spring AOP: always "a method call" | Any moment an order is passed to the chef |
| **Pointcut** | A rule selecting which join points you care about | "Only room-service orders, not laundry" |
| **Advice** | The code to run at those points | "Write it down, then time it" |
| **Target** | The real object being wrapped | The chef |
| **Proxy** | The stand-in object Spring creates | The receptionist |
| **Weaving** | Connecting aspects to targets | Hiring the receptionist and seating them in front of the chef |

```text
 caller ──► [ PROXY ] ──► [ TARGET bean ]
              │   ▲
              ▼   │
          advice code (before / after / around)
```

## How it works

### Setup

Add the starter. It brings Spring AOP and AspectJ's annotation library (the `@Aspect`, `@Around`... annotations come from AspectJ, but Spring runs them with its own simpler, proxy-based engine).

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-aop</artifactId>
</dependency>
```

With the starter on the classpath, Boot's auto-configuration switches on `@EnableAspectJAutoProxy` for you. Nothing else to enable.

### Your first aspect

```java title="LoggingAspect.java"
import org.aspectj.lang.JoinPoint;
import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.annotation.Before;
import org.springframework.stereotype.Component;

@Aspect
@Component          // an aspect must ALSO be a Spring bean
public class LoggingAspect {

    @Before("execution(* com.example.shop.service.*.*(..))")
    public void logCall(JoinPoint jp) {
        System.out.println("Calling " + jp.getSignature().toShortString()
            + " with " + java.util.Arrays.toString(jp.getArgs()));
    }
}
```

- `@Aspect` says "this class contains advice". It does **not** make it a bean, so `@Component` is also required.
- The string is the **pointcut expression**: "any method (`*` return type), in any class directly in the `service` package, with any name, any arguments (`..`)".
- `JoinPoint` gives you the method signature, arguments, and the target object.

### The five advice types

| Annotation | Runs | Can change result? |
|---|---|---|
| `@Before` | before the method | No (but can throw to block the call) |
| `@AfterReturning` | after normal return | Can see the result, not replace it |
| `@AfterThrowing` | after an exception | Can see the exception, not stop it |
| `@After` | after either (like `finally`) | No |
| `@Around` | wraps the call; you decide if and when it runs | Yes, fully |

```java title="AdviceDemo.java"
@Aspect
@Component
public class AdviceDemo {

    @Before("execution(* com.example.shop.service.OrderService.place(..))")
    public void before() { /* before */ }

    @AfterReturning(
        pointcut = "execution(* com.example.shop.service.OrderService.place(..))",
        returning = "order")                      // name must match the parameter
    public void afterReturning(Object order) { /* got result */ }

    @AfterThrowing(
        pointcut = "execution(* com.example.shop.service.OrderService.place(..))",
        throwing = "ex")
    public void afterThrowing(RuntimeException ex) { /* only for RuntimeException */ }

    @After("execution(* com.example.shop.service.OrderService.place(..))")
    public void after() { /* always, like finally */ }
}
```

`@Around` is the most powerful, and the one most others could be written with:

```java title="TimingAspect.java"
@Around("execution(* com.example.shop.service.*.*(..))")
public Object time(ProceedingJoinPoint pjp) throws Throwable {
    long start = System.nanoTime();
    try {
        return pjp.proceed();            // call the real method
    } finally {
        long ms = (System.nanoTime() - start) / 1_000_000;
        System.out.println(pjp.getSignature().toShortString() + " took " + ms + " ms");
    }
}
```

`pjp.proceed()` is the line that says "now run the real method". Skip it and the real method never runs (handy for caching or blocking). `proceed(Object[] args)` lets you swap the arguments.

### Pointcut expressions

| Designator | Matches | Example |
|---|---|---|
| `execution(...)` | method signature | `execution(public * com.example..*Service.*(..))` |
| `within(...)` | all methods in a type or package | `within(com.example.shop.service..*)` |
| `@annotation(...)` | methods carrying an annotation | `@annotation(com.example.Timed)` |
| `@within(...)` | methods of classes carrying an annotation | `@within(org.springframework.stereotype.Service)` |
| `args(...)` | by runtime argument types | `args(Long, ..)` |
| `bean(...)` | by Spring bean name (Spring-only) | `bean(*Service)` |
| `this` / `target` | proxy type / target type | `target(com.example.Auditable)` |

The `execution` pattern reads as: `execution(modifiers? return-type declaring-type? method-name(params) throws?)`. In it, `*` is "anything in one position", `..` in the package means "this package and sub-packages", and `..` in the parameters means "any number of arguments".

Combine with `&&`, `||` and `!`:

```java
@Around("within(com.example.shop..*) && !within(com.example.shop.config..*)")
```

Name a pointcut once and reuse it with `@Pointcut`:

```java title="Pointcuts.java"
@Aspect
@Component
public class Pointcuts {
    @Pointcut("within(@org.springframework.stereotype.Service *)")
    public void inService() {}                 // empty body, only the name matters

    @Pointcut("execution(public * *(..))")
    public void publicMethod() {}

    @Pointcut("inService() && publicMethod()")
    public void servicePublic() {}
}

@Aspect
@Component
class Audit {
    @Before("com.example.shop.aop.Pointcuts.servicePublic()")
    void audit() { /* ... */ }
}
```

You can also *bind* values from the call into your advice method:

```java
@Before("execution(* com.example..*Service.find*(..)) && args(id)")
public void logId(Long id) { /* id is the first argument */ }
```

### A complete example: a custom `@Timed` annotation

Pointcuts based on package names break when you rename packages. A custom annotation is clearer: you mark the methods you care about.

```java title="Timed.java"
import java.lang.annotation.*;

@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)     // must be RUNTIME or Spring can't see it
public @interface Timed {
    String value() default "";          // optional label
}
```

```java title="TimedAspect.java"
@Aspect
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 10)
public class TimedAspect {

    private static final Logger log = LoggerFactory.getLogger(TimedAspect.class);

    @Around("@annotation(timed)")                       // binds the annotation
    public Object measure(ProceedingJoinPoint pjp, Timed timed) throws Throwable {
        String label = timed.value().isEmpty()
                ? pjp.getSignature().toShortString() : timed.value();
        long start = System.nanoTime();
        try {
            return pjp.proceed();
        } finally {
            log.info("{} took {} ms", label, (System.nanoTime() - start) / 1_000_000);
        }
    }
}
```

```java title="ReportService.java"
@Service
public class ReportService {
    @Timed("monthly-report")
    public Report build(YearMonth month) {
        // ... slow work, no timing code in sight
        return new Report(month);
    }
}
```

```output
INFO  TimedAspect : monthly-report took 412 ms
```

The service has zero logging code. Add `@Timed` to any other bean method and it just works.

### How it really works: proxies

When the container creates a bean, a special `BeanPostProcessor` (named `AnnotationAwareAspectJAutoProxyCreator`) looks at it. It asks: "does any pointcut match any method of this bean?" If yes, it **does not put your bean in the container**. It puts a *proxy* there instead. Everyone who injects `ReportService` receives the proxy. (More on bean creation in the *Bean Scopes and Lifecycle* topic.)

Spring has two ways of building a proxy:

| | JDK dynamic proxy | CGLIB proxy |
|---|---|---|
| Needs | the bean to implement an interface | nothing (works on plain classes) |
| How | generates a new class implementing the same interfaces | generates a **subclass** of your class |
| Proxy type | only the interface type | your class type (it *is* a subclass) |
| Limits | injection by concrete class fails | `final` classes and methods can't be overridden |

Spring Boot sets `spring.aop.proxy-target-class=true`, so it uses **CGLIB by default**, even when your bean has an interface. This avoids a lot of "injected by class, got ClassCastException" trouble.

You can see the idea in about 25 lines of plain Java. Here is a JDK dynamic proxy doing what Spring does for a `@Around`:

```java title="ProxyDemo.java"
import java.lang.reflect.*;

public class ProxyDemo {
    interface Greeter { String greet(String name); String greetTwice(String name); }

    static class RealGreeter implements Greeter {
        public String greet(String name) { return "Hello, " + name; }
        public String greetTwice(String name) {
            return greet(name) + " / " + greet(name);   // calls this.greet(...)
        }
    }

    public static void main(String[] args) {
        Greeter target = new RealGreeter();
        InvocationHandler handler = (proxy, method, a) -> {
            System.out.println("[before] " + method.getName());
            Object result = method.invoke(target, a);   // call the real object
            System.out.println("[after]  " + method.getName());
            return result;
        };
        Greeter proxy = (Greeter) Proxy.newProxyInstance(
                Greeter.class.getClassLoader(), new Class<?>[] {Greeter.class}, handler);

        System.out.println(proxy.greet("Ana"));
        System.out.println("---");
        System.out.println(proxy.greetTwice("Ana"));
        System.out.println("---");
        System.out.println(proxy instanceof RealGreeter);
    }
}
```

```output
[before] greet
[after]  greet
Hello, Ana
---
[before] greetTwice
[after]  greetTwice
Hello, Ana / Hello, Ana
---
false
```

Look closely at the second block. `greetTwice` is advised, but the two `greet` calls *inside it* are not. That single observation explains the biggest AOP trap, covered next. Also look at the last line: the proxy is a `Greeter` but **not** a `RealGreeter`.

### Ordering several aspects

When two aspects match the same method, put `@Order(n)` on each aspect class (or implement `Ordered`). **Lower number = higher priority = outermost.** It runs first on the way in and last on the way out:

```text
@Order(1) Security   ┐
@Order(2) Timing     │  ┐
        real method  │  │
@Order(2) Timing     │  ┘
@Order(1) Security   ┘
```

Without `@Order`, the order is undefined, and that is rarely what you want.

### Spring AOP vs full AspectJ

| | Spring AOP (proxies) | AspectJ (weaving) |
|---|---|---|
| Works on | Spring beans only | any object, even `new` |
| Join points | method execution on beans | methods, constructors, field get/set, static init... |
| Setup | automatic with Boot | compiler plugin or load-time weaving agent |
| Self-invocation | not advised | advised |
| Speed | tiny proxy overhead per call | code is woven in, no proxy |

For 95% of apps, Spring AOP is enough. Reach for AspectJ only when you truly need to advise non-beans or internal calls.

## Edge cases & gotchas

### Self-invocation: calling `this.method()` skips the proxy

This is *the* AOP trap. Remember the demo: the proxy wraps the target, but code **inside** the target calls `this`, which is the raw object, not the proxy.

```java
@Service
public class OrderService {

    public void checkout(Cart cart) {
        // ...
        sendReceipt(cart.getEmail());      // ❌ bad: this.sendReceipt(...)
    }

    @Async                                 // silently NOT async when called above
    public void sendReceipt(String email) { /* slow */ }

    @Transactional                         // silently NOT transactional either
    public void saveAudit() { /* ... */ }
}
```

No error, no warning. The method just runs without its advice. The same applies to `@Transactional`, `@Cacheable`, `@Async`, `@Retryable`, `@PreAuthorize` and your own `@Around`.

Three fixes, best first:

1. **Move the method into another bean** (cleanest). The call now crosses a bean boundary and goes through the proxy.

```java
@Service
public class ReceiptService {
    @Async
    public void sendReceipt(String email) { /* ... */ }
}

@Service
public class OrderService {
    private final ReceiptService receipts;
    public OrderService(ReceiptService receipts) { this.receipts = receipts; }

    public void checkout(Cart cart) { receipts.sendReceipt(cart.getEmail()); }  // ✅
}
```

2. **Inject yourself** (works, but smells). Use `@Lazy` to avoid a circular-reference failure:

```java
@Service
public class OrderService {
    @Autowired @Lazy
    private OrderService self;               // this is the PROXY

    public void checkout(Cart cart) { self.sendReceipt(cart.getEmail()); }  // ✅
}
```

3. **Ask for the current proxy**, or switch to AspectJ mode. `AopContext.currentProxy()` only works if you enabled `@EnableAspectJAutoProxy(exposeProxy = true)`:

```java
((OrderService) AopContext.currentProxy()).sendReceipt(email);
```

It couples your business code to Spring AOP, so use it as a last resort. The "real" fix for internal calls is AspectJ weaving (`@EnableTransactionManagement(mode = AdviceMode.ASPECTJ)`, `@EnableAsync(mode = AdviceMode.ASPECTJ)`, plus `spring-aspects` and a weaver).

:::edge Surprise
Self-invocation also bites inside `@PostConstruct`. The proxy is created *after* initialisation, so calling an advised method from `@PostConstruct` runs it without advice, even from a different method.
:::

### Private, static and final methods are not advised

CGLIB works by **overriding** methods in a subclass. You can't override `private`, `static` or `final` methods, so the proxy can't intercept them. JDK proxies only know interface methods.

```java
@Service
public class ReportService {
    @Timed
    private void secret() { }          // ❌ never advised

    @Timed
    public final void sealed() { }     // ❌ not advised (CGLIB can't override)

    @Timed
    public static void util() { }      // ❌ static methods belong to the class
}
```

All three silently run without the aspect (the `final` case may log a warning at startup). Make the method `public` (or `protected` / package-private for CGLIB), non-`final`, non-`static`.

A **`final` class** is worse: CGLIB can't subclass it, so startup fails with an `AopConfigException: Could not generate CGLIB subclass of class ...: Common causes of this problem include using a final class or a non-visible class`. Note that Java **records** are implicitly `final`, so never make a record an advised bean (use a record for data, a class for beans). Kotlin classes are `final` by default for the same reason.

### Only Spring beans get advised

```java
ReportService svc = new ReportService();   // ❌ no proxy, no advice
svc.build(month);                          // @Timed does nothing
```

Spring only wraps objects *it creates*. If you build an object with `new`, or get one from a library, no proxy is created. Likewise, objects you return from `@Bean` methods are advised (they are beans), but entities loaded by JPA are not.

### You can't advise constructors, fields or static initialisers

A join point in Spring AOP is always a **method call on a bean**. There's no `@Before` for "when a field is read" or "when a constructor runs". That needs AspectJ.

### `@Around` must return what `proceed()` returns, and must rethrow

```java
@Around("@annotation(Timed)")
public Object bad(ProceedingJoinPoint pjp) throws Throwable {
    try {
        pjp.proceed();                  // ❌ result thrown away
        return null;                    // caller gets null!
    } catch (Exception e) {
        log.error("failed", e);         // ❌ exception swallowed
        return null;
    }
}
```

Four problems hide in there:

- If the target returns `String` and you return `null`, callers get an unexpected `null` and a `NullPointerException` later.
- If the target returns a primitive (`int`, `boolean`), returning `null` blows up with `AopInvocationException: Null return value from advice does not match primitive return type for: ...`.
- If you return a value of the wrong type, you get a `ClassCastException`.
- Swallowing the exception means a `@Transactional` further out never sees the failure, so it **commits** instead of rolling back.

The rule: `return pjp.proceed();`, and if you catch exceptions, rethrow them (or deliberately return a correct fallback).

### `@Around` must declare `throws Throwable`

`proceed()` is declared `throws Throwable`, because the target may throw a *checked* exception. If your advice only declares `throws Exception`, it won't compile. Use `throws Throwable` and don't wrap checked exceptions in `RuntimeException`, or callers who `catch (IOException e)` will suddenly get a different type (and Spring may even throw `UndeclaredThrowableException` for a checked exception the interface method does not declare).

### `@After` vs `@AfterThrowing`

`@After` is a `finally`: it runs on both success and failure. `@AfterReturning` and `@AfterThrowing` are the "success only" and "failure only" versions. If `@After` itself throws, **its exception replaces** the original result or exception, and the caller never learns what really happened. Keep `@After` code tiny and never let it throw.

```java
@AfterThrowing(pointcut = "...", throwing = "ex")
public void log(IOException ex) { }   // only fires for IOException (and subclasses)
```

The parameter type of an `@AfterThrowing` method is a filter: other exception types skip the advice.

### Injecting by implementation class fails with a JDK proxy

If `proxyTargetClass` is `false` (a legacy setup, or you set `spring.aop.proxy-target-class=false`) and the bean implements an interface, Spring builds a JDK proxy that implements **only the interface**:

```java
@Autowired
private OrderServiceImpl service;      // ❌ asks for the class
```

```output
BeanNotOfRequiredTypeException: Bean named 'orderServiceImpl' is expected to be of type
'com.example.OrderServiceImpl' but was actually of type 'jdk.proxy2.$Proxy58'
```

Fix: inject the interface (`OrderService`), or keep the Boot default (CGLIB). Casting `(OrderServiceImpl) ctx.getBean(...)` fails the same way with a `ClassCastException`.

### A typo in the pointcut matches nothing, silently

```java
@Around("execution(* com.example.shop.servcie.*.*(..))")   // "servcie"
```

The app starts fine and the aspect never fires. A common cousin: the aspect class lacks `@Component`, so it isn't a bean and is ignored. Debug with:

```java
@Autowired ApplicationContext ctx;

Object bean = ctx.getBean(ReportService.class);
System.out.println(AopUtils.isAopProxy(bean));          // true if advised
System.out.println(AopUtils.isCglibProxy(bean));        // true for CGLIB
System.out.println(bean.getClass().getName());          // ...ReportService$$SpringCGLIB$$0
System.out.println(AopProxyUtils.ultimateTargetClass(bean)); // the real class
```

If `isAopProxy` is `false`, no pointcut matched that bean. Note the `$$SpringCGLIB$$0` suffix (older Spring versions print `$$EnhancerBySpringCGLIB$$...`). That is why `bean.getClass() == ReportService.class` is `false`, and why `getClass().getSimpleName()` gives odd names in logs. Use `AopUtils.getTargetClass(bean)` when you need the real class.

### Expensive or too-wide pointcuts slow startup

`execution(* *(..))` forces Spring to test **every method of every bean** against your pointcut, and then wraps every matching bean in a proxy (including framework beans you didn't mean to touch). Narrow it: use `within(com.example.shop..*)` first, or an annotation, and keep `execution` patterns specific. A smaller pointcut means a faster start and fewer weird proxies.

### Aspect ordering vs `@Transactional`

`@Transactional` is itself AOP advice. Its default order is `Ordered.LOWEST_PRECEDENCE`, which means *innermost*. If your custom aspect has the same default order, who wraps whom is undefined. Decide deliberately:

- Aspect should run **outside** the transaction (for example audit that must still record rollbacks): give it a *lower* number, like `@Order(Ordered.HIGHEST_PRECEDENCE + 100)`.
- Aspect should run **inside** the transaction (for example it writes rows that must roll back together): give it a number *higher* than the transaction order, or set `@EnableTransactionManagement(order = ...)` explicitly.

A classic bug: a `@Around` retry aspect placed *inside* the transaction. The transaction is already marked rollback-only after the first failure, so retries are doomed. Retry must be **outside** the transaction.

### Multiple aspects chain; each sees the previous one's result

With two `@Around` aspects, the outer `proceed()` calls the inner aspect, not the target. If the inner one returns a different object or swallows an exception, the outer one sees *that*. Keep each aspect honest, and write an integration test for the combined behaviour.

### `@Async`, `ThreadLocal` and mutated arguments

- An aspect that sets a `ThreadLocal` in `@Before` and clears it in `@After` works on the caller's thread. If the advised method is `@Async`, the real work runs on **another thread** and doesn't see that value.
- Set and clear thread-bound state in one `@Around` with `try / finally`, so an exception can't leak it into the next request handled by the pooled thread.
- `pjp.proceed(newArgs)` replaces arguments. The array length and types must match the method exactly. If you instead mutate an argument object in place (for example `args[0]` is a `List` you `clear()`), the caller's own object is changed too.

### Don't put business logic in aspects

Aspects are for technical, cross-cutting rules that apply the same way everywhere. "Give a 10% discount to gold customers" is business logic. Hidden inside an aspect, nobody finds it when debugging, and unit tests of the service won't exercise it.

:::interview
"Why doesn't `@Transactional` work when I call one method of my class from another?" Answer: Spring AOP works through proxies. The internal call is `this.method()`, which goes straight to the target and never touches the proxy. Fix by moving the method to another bean, self-injection, or AspectJ mode.
:::

## Recap

- AOP removes repeated cross-cutting code (logging, timing, security, transactions) from business methods by applying advice through a rule called a pointcut.
- Spring AOP is **proxy based**: callers talk to a proxy (CGLIB by default in Boot) that runs advice and then the real method.
- Five advice types: `@Before`, `@AfterReturning`, `@AfterThrowing`, `@After`, `@Around`. In `@Around`, always `return pjp.proceed()` and rethrow errors.
- An aspect needs both `@Aspect` and `@Component`. A mistyped pointcut matches nothing and says nothing.
- Self-invocation (`this.method()`), `private`, `static` and `final` methods, `final` classes, and `new`-ed objects bypass or break advice.
- Use `@Order` to control multiple aspects, especially around `@Transactional` (retry outside, audit usually outside).
- Check `AopUtils.isAopProxy(bean)` when advice "doesn't work".

## Check yourself

:::qa Why does `@Cacheable` on `getUser()` do nothing when it is called from another method of the same class?
The cache works through a proxy. A call from inside the class is `this.getUser()`, which goes directly to the raw target and skips the proxy, so the cache advice never runs. Move `getUser()` to another bean, inject the proxy into itself, or use AspectJ mode.
:::

:::qa An `@Around` advice calls `pjp.proceed()` inside `try`, catches `Exception`, logs it, and returns `null`. The advised method returns `int`. What happens when the target throws?
The advice returns `null` for a primitive return type, so Spring throws `AopInvocationException: Null return value from advice does not match primitive return type`. Even for object return types, swallowing the exception hides the failure from outer advice such as `@Transactional`, which would commit instead of rolling back. Rethrow the exception.
:::

:::qa Two aspects, `@Order(1)` and `@Order(2)`, both use `@Around`. In which order do the "before" and "after" parts run?
Order 1 is outermost: its before-part runs first, then order 2's before-part, then the method, then order 2's after-part, then order 1's after-part. Lower number means higher priority and wraps everything with a higher number.
:::

:::qa You mark a method `private` and add `@Timed`. The aspect never fires and there is no error. Why?
CGLIB proxies work by overriding methods in a subclass, and `private` methods can't be overridden. The proxy never sees the call, so nothing happens. Make the method non-private (and non-final, non-static), and call it from another bean.
:::

:::qa What does `proxy instanceof RealGreeter` print for a JDK dynamic proxy, and why does that matter in Spring?
It prints `false`. A JDK proxy implements the interfaces only, it is not a subclass of the implementation. If you inject by implementation class when a JDK proxy is used, Spring throws `BeanNotOfRequiredTypeException`. Inject by interface, or use CGLIB (Boot's default).
:::
