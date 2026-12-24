---
title: Application Events
summary: Let one part of your app announce "something happened" and let others react, without the announcer knowing who is listening.
level: intermediate
---

## Why do we need this?

A user registers. Now you need to: save the user, send a welcome email, add a row to the statistics table, notify the sales team on Slack, and create a default workspace. Without events, `UserService` ends up like this:

```java
@Service
public class UserService {
    private final UserRepository users;
    private final EmailService emails;
    private final StatsService stats;
    private final SlackNotifier slack;
    private final WorkspaceService workspaces;
    // ... 5 constructor parameters

    public User register(SignupRequest req) {
        User user = users.save(new User(req.email()));
        emails.sendWelcome(user);          // what if email is down?
        stats.countSignup(user);
        slack.notifySales(user);
        workspaces.createDefault(user);
        return user;
    }
}
```

What hurts here?

- `UserService` knows about *every* follow-up. Each new requirement ("also tell the CRM") means editing it again.
- It is tightly coupled: the class that registers users depends on email, stats, Slack and workspaces.
- Testing `register` means mocking five collaborators.
- If one of the extras throws, the whole signup breaks.

With **application events**, `UserService` does its one job and then shouts: "A user was registered!" Anyone interested listens. The service does not know, or care, who they are.

```java
public User register(SignupRequest req) {
    User user = users.save(new User(req.email()));
    publisher.publishEvent(new UserRegistered(user.getId(), user.getEmail()));
    return user;
}
```

:::why
Events decouple "what happened" from "what should happen next", so you can add or remove reactions without touching the code that triggers them.
:::

## The idea in plain words

Think of a school announcement system. The principal says "School is closing early!" into the microphone. The principal doesn't phone the bus company, the cafeteria and the sports coach. They just announce. Anyone who cares has a speaker in their room and acts on it.

In Spring:

- The **event** is the announcement (a small object describing what happened).
- The **publisher** is whoever makes the announcement (`ApplicationEventPublisher`).
- The **listeners** are the speakers. Each is a method that says "call me when an event of this type happens".
- The **multicaster** is the wiring in between. It receives each event and calls every matching listener.

```text
UserService ──publishEvent(UserRegistered)──► ┌───────────────┐
                                              │  Multicaster  │
                                              └──┬────┬────┬──┘
                                                 ▼    ▼    ▼
                                           EmailListener  StatsListener  SlackListener
```

One important thing to take away early: by default this is just **a method call in the same thread**, in the same JVM. It is not a message queue. Most of the gotchas below come from forgetting that.

## How it works

### Defining an event

Since Spring 4.2 an event can be any object. A Java record is perfect: small, immutable, no boilerplate.

```java title="UserRegistered.java"
public record UserRegistered(Long userId, String email) { }
```

(The older style, `extends ApplicationEvent`, still works but is no longer required.)

### Publishing

Inject `ApplicationEventPublisher` and call `publishEvent`:

```java title="UserService.java"
@Service
public class UserService {
    private final UserRepository users;
    private final ApplicationEventPublisher publisher;

    public UserService(UserRepository users, ApplicationEventPublisher publisher) {
        this.users = users;
        this.publisher = publisher;
    }

    @Transactional
    public User register(String email) {
        User user = users.save(new User(email));
        publisher.publishEvent(new UserRegistered(user.getId(), email));
        return user;
    }
}
```

### Listening with `@EventListener`

```java title="WelcomeEmailListener.java"
@Component
public class WelcomeEmailListener {

    @EventListener
    public void on(UserRegistered event) {
        System.out.println("Sending welcome email to " + event.email());
    }
}
```

The method's parameter type decides which events it receives. Any bean can have as many `@EventListener` methods as it wants, and one event can have many listeners.

You can also name the event types in the annotation, which lets the method take no parameter or listen to several types:

```java
@EventListener({ContextRefreshedEvent.class, ContextClosedEvent.class})
public void onLifecycle() { }
```

The older interface style does the same job (useful when you register listeners programmatically):

```java
@Component
public class StatsListener implements ApplicationListener<UserRegistered> {
    @Override
    public void onApplicationEvent(UserRegistered event) { /* ... */ }
}
```

### Built-in lifecycle events

Spring publishes events about itself too. These are the ones you'll actually use:

| Event | When |
|---|---|
| `ApplicationStartingEvent` | very first, before anything is created |
| `ApplicationEnvironmentPreparedEvent` | environment ready, context not yet created |
| `ContextRefreshedEvent` | context fully initialised (all singletons created) |
| `ApplicationStartedEvent` | context refreshed, **before** `CommandLineRunner`s |
| `ApplicationReadyEvent` | app fully started, runners finished; ready for traffic |
| `ApplicationFailedEvent` | startup failed |
| `ContextClosedEvent` | shutdown begins |

```java
@Component
public class Warmup {
    @EventListener(ApplicationReadyEvent.class)
    public void warmCaches() { /* load reference data once the app is ready */ }

    @EventListener(ContextClosedEvent.class)
    public void goodbye() { /* flush buffers before shutdown */ }
}
```

### Conditional listeners

`condition` takes a SpEL expression evaluated against the event. The listener runs only if it is `true`:

```java
@EventListener(condition = "#event.email.endsWith('@vip.com')")
public void vipWelcome(UserRegistered event) { /* ... */ }
```

In the expression, `#event` (or `#root.event`) is the event, and `#a0` / `#p0` are the first method argument. For a record, `#event.email` calls the `email()` accessor (SpEL knows how to read record components).

### Ordering

With several listeners for one event, use `@Order` (lower number runs first):

```java
@EventListener @Order(1)
public void saveAuditRow(UserRegistered e) { }

@EventListener @Order(2)
public void sendEmail(UserRegistered e) { }
```

### Async listeners

By default each listener runs one after another in the publisher's thread. To free the publisher from slow work, add `@Async` (and `@EnableAsync` somewhere; see the *Async and Scheduling* topic):

```java
@Configuration
@EnableAsync
class AsyncConfig { }

@Component
public class WelcomeEmailListener {
    @Async
    @EventListener
    public void on(UserRegistered event) { /* runs in another thread */ }
}
```

### Chaining: return an event from a listener

If a listener method returns a non-`void` value, Spring publishes the returned object as a **new event**. Return a collection or array to publish several.

```java
@EventListener
public WorkspaceNeeded on(UserRegistered e) {
    return new WorkspaceNeeded(e.userId());     // published automatically
}
```

### `@TransactionalEventListener`

Normal listeners run the moment `publishEvent` is called, even if the surrounding transaction later rolls back. That's a bug waiting to happen: you emailed a user who was never saved. `@TransactionalEventListener` ties the listener to the transaction's outcome:

```java
@Component
public class WelcomeEmailListener {

    @TransactionalEventListener   // default phase = AFTER_COMMIT
    public void on(UserRegistered event) {
        // runs only if the transaction committed
    }
}
```

| Phase | Runs |
|---|---|
| `BEFORE_COMMIT` | just before commit (still inside the transaction) |
| `AFTER_COMMIT` (default) | after a successful commit |
| `AFTER_ROLLBACK` | after a rollback |
| `AFTER_COMPLETION` | after either commit or rollback |

### Events vs a message broker

| | Spring events | Kafka / RabbitMQ |
|---|---|---|
| Scope | one JVM | across services and machines |
| Delivery | immediate method call | stored in a broker, delivered later |
| Survives a crash? | no, in memory only | yes (persisted) |
| Retries, replay | none built in | yes |
| Cost | almost zero | infrastructure and operations |
| Use for | decoupling modules inside one app | integration between services |

A common pattern is: Spring event inside the service, and a listener that forwards it to Kafka.

## Edge cases & gotchas

### Events are synchronous, in the publisher's thread and transaction

```java
@EventListener
public void on(UserRegistered e) {
    throw new IllegalStateException("email server down");
}
```

```java
@Transactional
public User register(String email) {
    User u = users.save(new User(email));
    publisher.publishEvent(new UserRegistered(u.getId(), email));  // throws here!
    return u;
}
```

The exception travels back up through `publishEvent`, out of `register`, and the **transaction rolls back**. A broken listener has just cancelled signup. Also: if three listeners exist and the first throws, the others are never called.

Fixes: catch exceptions inside the listener, use `@Async`, or use `@TransactionalEventListener(AFTER_COMMIT)` for non-critical reactions (exceptions there are logged and do not roll anything back).

### `@Async` listeners lose the transaction, security and request context

An async listener runs on another thread, so:

- the publisher's transaction does **not** extend to it,
- `SecurityContextHolder` and request-scoped beans are not visible,
- if the publisher hasn't committed yet, the listener may read the database and **not find the new row** (it runs in a race with the commit).

An uncaught exception is **swallowed**: it is just logged by the async exception handler, and the publisher never learns about it. Combine `@Async` with `@TransactionalEventListener` to avoid the commit race:

```java
@Async
@TransactionalEventListener   // waits for commit, then runs on another thread
public void on(UserRegistered e) { }
```

### `@TransactionalEventListener` does nothing without a transaction

```java
public void register(String email) {            // no @Transactional!
    publisher.publishEvent(new UserRegistered(1L, email));
}
```

The listener is **silently skipped**: there is no transaction to wait for. Either make the publisher transactional, or opt in to fall back to immediate execution:

```java
@TransactionalEventListener(fallbackExecution = true)
```

### An `AFTER_COMMIT` listener can't write to the database (by default)

At `AFTER_COMMIT` the original transaction is finished, but its resources are still bound to the thread. A `save()` there joins that dead transaction and its changes are **never committed**. Open a fresh one:

```java
@TransactionalEventListener
@Transactional(propagation = Propagation.REQUIRES_NEW)
public void on(UserRegistered e) {
    audit.save(new AuditRow(e.userId()));        // ✅ own transaction
}
```

Recent Spring 6.x versions even check this at startup and refuse a plain `@Transactional` on such a listener. Only `REQUIRES_NEW` (or `NOT_SUPPORTED`) is allowed.

### Listener ordering is not guaranteed without `@Order`

Two listeners for the same event may run in any order (usually bean registration order, which you shouldn't rely on). If order matters, add `@Order`. If order matters a lot, that is a hint the two things belong in one method, or one listener should *return* an event that triggers the next.

### Events live only in memory

If the JVM crashes after the transaction committed but before the listener ran, the reaction is **lost forever**. There's no retry and no persistence. For cross-service messages you cannot afford to lose, use the **transactional outbox** pattern (write the message to an outbox table in the same transaction and have a relay publish it to Kafka) or a broker directly. And a Spring event never crosses to another service by itself.

### `ApplicationReadyEvent` vs `ContextRefreshedEvent`

`ContextRefreshedEvent` fires when a context finishes refreshing. That can happen **more than once**: with a parent and a child context (for example Spring Cloud bootstrap or a web child context), the parent's listeners also receive the child's refresh event. Calling `refresh()` manually fires it again. Your "initialise data" code then runs twice.

```java
@EventListener
public void on(ContextRefreshedEvent e) {
    if (e.getApplicationContext().getParent() != null) return;   // skip child contexts
}
```

For "run once when the Boot app is up", prefer `ApplicationReadyEvent`. Note that `ApplicationStartingEvent` and `ApplicationEnvironmentPreparedEvent` happen *before* the context exists, so an `@EventListener` bean can't receive them. Register those with `SpringApplication.addListeners(...)` or `META-INF/spring.factories`.

### Event generics are erased

```java
public record EntityCreated<T>(T entity) { }

@EventListener
public void on(EntityCreated<User> e) { }    // also receives EntityCreated<Order>!
```

Because of type erasure, Spring can't tell `EntityCreated<User>` from `EntityCreated<Order>` at runtime. Have the event class implement `ResolvableTypeProvider` to expose its real generic type, or just create concrete events (`UserCreated`, `OrderCreated`).

### Publishing a non-`ApplicationEvent` object

When you publish a plain object, Spring wraps it in a `PayloadApplicationEvent<T>` and unwraps it for listeners declared with the payload type. That's why `@EventListener void on(UserRegistered e)` works with a record. If you need the wrapper (rare), listen for `PayloadApplicationEvent<UserRegistered>` and call `getPayload()`.

### Infinite loops

```java
@EventListener
public OrderChanged on(OrderChanged e) {      // returns the same type!
    return new OrderChanged(e.id());          // publishes again... forever
}
```

A listener that publishes the same event type it listens for (directly, or through a chain of events) recurses until `StackOverflowError`, because everything is synchronous. Draw the chain on paper. Break cycles with a guard condition or a different event type.

### Listeners on non-singleton, lazy or hand-made beans

- An object you create with `new` is not a bean, so its `@EventListener` methods are **never registered**.
- A `@Lazy` bean isn't created at startup; Spring creates it when the first matching event arrives.
- Putting listeners on `prototype` beans is confusing (a new instance can be created per event). Keep listeners in singletons.
- `@EventListener` on a `private` method can work on a plain bean, but breaks if the bean gets proxied (AOP, `@Transactional`). Make listener methods non-private. Also remember the *self-invocation* trap from the AOP topic: `@Async` on a listener works because Spring calls it through the proxy, but calling the listener from the same class does not.

### Many listeners and performance

`publishEvent` does a lookup of matching listeners (cached) and calls them one by one. It's cheap per event, but a `condition` SpEL expression is evaluated on every event, and 20 slow listeners mean a slow `publishEvent`. For heavy fan-out, make listeners `@Async`, or configure an executor on the multicaster by defining a bean named exactly `applicationEventMulticaster` with a `TaskExecutor`. That makes **all** plain listeners async, with every downside listed above (no transaction, no security context, errors only logged). Use with care.

### Testing events

Spring's test support can record the events published during a test:

```java
@SpringBootTest
@RecordApplicationEvents
class UserServiceTest {

    @Autowired UserService service;
    @Autowired ApplicationEvents events;       // injected by the annotation

    @Test
    void publishesEvent() {
        service.register("a@b.com");
        assertThat(events.stream(UserRegistered.class)).hasSize(1);
    }
}
```

Remember that `@TransactionalEventListener` won't fire inside a test method wrapped in `@Transactional` that rolls back at the end (AFTER_COMMIT never happens). Test those with `@Commit`, or without the test transaction.

:::interview
"What is the difference between `@EventListener` and `@TransactionalEventListener`?" The first fires immediately when the event is published. The second waits for a transaction phase (after commit by default) and is skipped if there is no transaction, unless `fallbackExecution = true`.
:::

## Recap

- Events decouple "something happened" from "who reacts". The publisher doesn't know its listeners.
- Any object can be an event (records are ideal). Publish with `ApplicationEventPublisher`, listen with `@EventListener`.
- By default everything is synchronous: same thread, same transaction. A listener exception reaches the publisher and can roll back the work.
- `@Async` makes a listener non-blocking but loses transaction, security and request context, and swallows errors.
- `@TransactionalEventListener` runs after commit by default; it needs an active transaction, and DB writes inside it need `REQUIRES_NEW`.
- Spring events are in-memory only. For reliability across crashes or services, use an outbox and a broker.
- Use `@Order` for ordering, `ApplicationReadyEvent` for "app is up", and `@RecordApplicationEvents` in tests.

## Check yourself

:::qa A listener for `UserRegistered` throws a `RuntimeException`. The publishing method is `@Transactional`. What happens to the user row?
The listener runs synchronously inside `publishEvent`, so the exception propagates out of the `@Transactional` method and the transaction rolls back. The user is not saved. To avoid this, handle exceptions in the listener, use `@Async`, or use `@TransactionalEventListener(AFTER_COMMIT)`.
:::

:::qa You publish an event from a method with no `@Transactional`. Your `@TransactionalEventListener` never runs. Why, and how do you fix it?
There is no active transaction to attach to, so the listener is skipped silently. Make the publisher transactional, or set `fallbackExecution = true` on the listener so it runs immediately when there is no transaction.
:::

:::qa Why does `ContextRefreshedEvent` sometimes trigger your init code twice?
It fires for every context refresh, and events from a child context are also delivered to the parent's listeners. Check `getApplicationContext().getParent()`, or use `ApplicationReadyEvent`, which fires once when the Boot app is ready.
:::

:::qa An `AFTER_COMMIT` listener calls `repository.save(...)` but nothing appears in the database. Why?
The original transaction has already committed, but the thread still has its resources bound, so the new `save` joins the finished transaction and its changes are never committed. Annotate the listener with `@Transactional(propagation = Propagation.REQUIRES_NEW)` to start a new one.
:::

:::qa Is a Spring `ApplicationEvent` a good replacement for Kafka between two microservices?
No. Spring events stay inside one JVM, live only in memory, and have no retries or persistence. They are great for decoupling modules in one app. Between services, use a broker (with an outbox if you can't lose messages).
:::
