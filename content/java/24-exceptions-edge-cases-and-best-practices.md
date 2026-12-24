---
title: Exceptions - Edge Cases & Best Practices
summary: finally vs return, try-with-resources, suppressed exceptions, static-init failures, threads, and a sane exception strategy for real apps.
level: intermediate
---

## Why do we need this?

Basic `try/catch` looks simple, and then production teaches you the rest:

```java
// ❌ bad: looks harmless, hides a bug
static int load() {
    try {
        return readConfig();          // throws IOException
    } finally {
        return -1;                    // ...and the exception vanishes
    }
}
```

You call `load()`, get `-1`, and never learn that the file was unreadable. Other real-life surprises:

- A resource is opened, an exception hits, and the connection is **never closed**, until the server runs out of connections.
- The error you catch is the *second* one (from cleanup code), and the **original** one is lost.
- A task submitted to a thread pool throws, and **nothing is printed anywhere**.
- You log an exception and rethrow it, and now every error shows up three times in the logs.
- A class fails in its `static` initializer, and later calls fail with a *different*, confusing error.

Knowing these traps, and a few simple rules, is what separates "it works on my machine" from code you can trust in production.

:::why
Exceptions interact with `finally`, resources, threads and class loading in surprising ways. Knowing the traps (and a clear strategy for layers of an app) keeps errors visible instead of lost.
:::

## The idea in plain words

Imagine a **hospital**. When something goes wrong, three things matter:

1. **Never lose the patient's file.** The original problem must always be recorded, even if later paperwork also fails (that is *suppressed exceptions* and *cause chaining*).
2. **Always clean up the room**, whatever happened (that is `finally` and *try-with-resources*).
3. **Tell the right person in the right words.** A nurse reports to a doctor in medical terms; the hospital tells the patient's family in plain language. Internal details do not go to the public (that is *exception translation* and not leaking internals through an API).

The rest of this topic is these three rules, applied to real code, plus the weird corners where Java surprises people.

```text
 controller  <-- friendly error response (HTTP 4xx/5xx), no internals
     |
 service     <-- business exceptions (OrderNotFound, OutOfStock)
     |
 repository  <-- translates SQL/IO errors into your own exceptions (with cause)
```

## How it works

### try-with-resources and AutoCloseable

Anything that must be closed (files, sockets, DB connections) implements `AutoCloseable`. Declare it in the `try (...)` header and Java closes it for you, in **reverse order**, even on exceptions.

```java
static class Res implements AutoCloseable {
    final String name; final boolean failClose;
    Res(String n, boolean f) { name = n; failClose = f; System.out.println("open " + n); }
    void use() { throw new RuntimeException("use failed"); }
    public void close() {
        System.out.println("close " + name);
        if (failClose) throw new IllegalStateException("close failed " + name);
    }
}

try (Res a = new Res("A", true); Res b = new Res("B", true)) {
    a.use();
} catch (Exception e) {
    System.out.println("caught " + e.getMessage());
    for (Throwable s : e.getSuppressed()) System.out.println("  suppressed: " + s.getMessage());
}
```

```output
open A
open B
close B
close A
caught use failed
  suppressed: close failed B
  suppressed: close failed A
```

What happened:

- Resources open top to bottom (`A`, then `B`) and close in **reverse** (`B`, then `A`), like stacking and unstacking plates.
- The body threw `use failed`. Then both `close()` calls also threw. Java keeps the **first (primary)** exception and attaches the others as **suppressed** exceptions, readable with `getSuppressed()`. Nothing is lost.
- A `catch` or `finally` attached to a try-with-resources runs **after** the resources are closed.

You can also reuse an existing effectively-final variable: `try (res) { ... }` (Java 9+).

### Custom exception design

A practical rule of thumb:

| Question | Choose |
|---|---|
| Can the caller realistically *recover* (retry, ask the user, use a fallback)? | **Checked** (`extends Exception`) |
| Is it a bug or a situation the caller cannot fix? | **Unchecked** (`extends RuntimeException`) |
| Are you writing a Spring/web app? | Mostly **unchecked**, caught centrally |

Good custom exceptions:

```java
public class OrderNotFoundException extends RuntimeException {
    private final long orderId;
    private final String errorCode = "ORD-404";

    public OrderNotFoundException(long orderId) {
        super("Order " + orderId + " not found");
        this.orderId = orderId;
    }
    public OrderNotFoundException(long orderId, Throwable cause) {   // always offer a cause constructor
        super("Order " + orderId + " not found", cause);
        this.orderId = orderId;
    }
    public long getOrderId() { return orderId; }
    public String getErrorCode() { return errorCode; }
}
```

Tips: put the **useful data** in fields (ids, error codes), make the message human-readable, always offer a constructor that takes a cause, and name it after the *problem* (`InsufficientFundsException`), not the layer.

### Exception translation

Do not let low-level exceptions (`SQLException`, `IOException`) leak out of the layer that understands them. Translate them into a meaningful exception of your own and keep the original as the cause:

```java
static String load(String id) {
    try { return readUser(id); }
    catch (FileNotFoundException e) {
        throw new DataAccessException("cannot load user " + id, e);
    }
}
```

```output
cannot load user 7 <- FileNotFoundException
```

Spring does this for you in its data layer: JDBC's checked `SQLException` becomes unchecked `DataAccessException` subclasses.

### Fail fast

Check inputs **at the start** and throw immediately, close to the cause, rather than letting a bad value travel and blow up far away:

```java
public Order(String customer, int qty) {
    this.customer = Objects.requireNonNull(customer, "customer must not be null");
    if (qty <= 0) throw new IllegalArgumentException("qty must be positive: " + qty);
}
```

`Objects.requireNonNull(x, "message")` throws a clear `NullPointerException` with your message. Later, `Optional` (a separate topic) can express "may be absent" without `null` in return types.

### Retry

For transient failures (network blips), retry a small, fixed number of times, then give up with a clear exception:

```java
static String retry() {
    for (int i = 1; i <= 3; i++) {
        try {
            if (++attempts < 3) throw new IOException("flaky " + attempts);
            return "ok after " + attempts;
        } catch (IOException e) {
            System.out.println("attempt " + i + " failed: " + e.getMessage());
        }
    }
    throw new IllegalStateException("gave up");
}
```

```output
attempt 1 failed: flaky 1
attempt 2 failed: flaky 2
ok after 3
```

In real code add a small **backoff** (wait longer between tries) and only retry exceptions that are actually transient. Spring offers `@Retryable` for this later.

### Rethrowing precise types (Java 7)

```java
static void rethrow() throws IOException {
    try {
        if (System.nanoTime() < 0) throw new IOException("io");
    } catch (Exception e) {
        throw e;           // allowed: compiler knows only IOException can arrive here
    }
}
```

If `e` is effectively final, the compiler tracks the *actual* types thrown in the `try`, so `throws IOException` is enough, even though you caught `Exception`.

## Edge cases & gotchas

### `finally` overrides `return`

```java
static int f1() { try { return 1; } finally { return 2; } }
```

```output
2
```

The `finally` runs *after* the `try`'s return value is computed, and its own `return` replaces it. Never `return`, `break` or `continue` out of a `finally`. The compiler warns (`-Xlint:finally`) for a reason.

### `finally` can swallow an exception

```java
static int f2() { try { throw new RuntimeException("lost"); } finally { return 3; } }
System.out.println(f2());
```

```output
3
```

The exception disappears. Likewise, a `throw` inside `finally` **replaces** the one in flight:

```java
static void f5() {
    try { throw new RuntimeException("first"); }
    finally { throw new IllegalStateException("second"); }
}
```

```output
java.lang.IllegalStateException: second suppressed=0
```

`first` is gone, with not even a suppressed record. This also happens with cleanup code that fails:

```output
saw: cleanup problem
```

(from `try { throw new Exception("real problem"); } finally { cleanup(); }` where `cleanup()` throws). **Fix:** use try-with-resources (which keeps the original and suppresses the rest), or wrap the cleanup in its own `try/catch` and log it.

### `finally` modifying a returned value: primitive vs object

```java
static int f3() { int x = 10; try { return x; } finally { x = 99; } }
static StringBuilder f4() {
    StringBuilder sb = new StringBuilder("a");
    try { return sb; } finally { sb.append("-changed"); }
}
System.out.println(f3() + " " + f4());
```

```output
10 a-changed
```

`return x` copies the **value** `10` before `finally` runs, so changing `x` later has no effect. For an object, the **reference** is copied, so mutating the object in `finally` *is* visible to the caller.

### Exception in a static initializer

```java
static class Boom {
    static int v = compute();
    static int compute() { throw new RuntimeException("init failed"); }
}
try { System.out.println(Boom.v); } catch (Throwable t) { System.out.println(t + " / cause " + t.getCause()); }
try { System.out.println(Boom.v); } catch (Throwable t) { System.out.println(t); }
```

```output
java.lang.ExceptionInInitializerError / cause java.lang.RuntimeException: init failed
java.lang.NoClassDefFoundError: Could not initialize class Main$Boom
```

The first use fails with `ExceptionInInitializerError` (the real error is the *cause*). The class is now permanently marked broken, so **every later use** throws `NoClassDefFoundError: Could not initialize class ...` with no hint of the original reason. When you see that, search the logs for the *first* failure.

### Exception in a constructor

```java
Conn c = null;
try { c = new Conn(null); }
catch (IllegalArgumentException e) { System.out.println("ctor failed: " + e.getMessage() + ", c=" + c); }
```

```output
ctor failed: url required, c=null
```

If a constructor throws, the object is never assigned, so you hold `null`. Half-built objects must not escape: validate first, and if the constructor already grabbed a resource before failing, release it in the constructor's own `try/catch` (a `finalize()` is not a safety net; it is deprecated).

### Overriding methods and `throws`

An overriding method may throw **fewer or narrower** checked exceptions, never broader ones:

```java
class P { void m() { } }
class C extends P { @Override void m() throws java.io.IOException { } }
```

```output
Main.java:2: error: m() in C cannot override m() in P
  overridden method does not throw IOException
```

Reason: code written against `P` has no `try/catch` for `IOException`. A subclass sneaking one in would break it. (Narrowing, like `Child.m()` declaring nothing, is fine; unchecked exceptions are unrestricted.) The same error appears for `throws Exception` overriding `throws IOException`.

### StackOverflowError and OutOfMemoryError

```java
try { recurse(1); } catch (StackOverflowError e) { System.out.println("SOE caught, program alive"); }
```

```output
SOE caught, program alive
```

Both are `Error`s, so catching them is *possible*, but rarely wise:

- **StackOverflowError**: the thread's stack is full (runaway recursion). Catch it only at a very high level to log and fail the request, then fix the recursion.
- **OutOfMemoryError**: the heap (or another memory area) is exhausted. In a test with `-Xmx64m` a loop of big arrays gave `caught OOM: Java heap space`, and the next small allocation worked, but the state of your program is unknown (half-updated data, other threads failing). The usual best response is to let the process die and be restarted (`-XX:+ExitOnOutOfMemoryError`), and capture a heap dump. A huge single array fails differently: `Requested array size exceeds VM limit`.

### InterruptedException: restore the flag

```java
Thread.currentThread().interrupt();
try { Thread.sleep(10); }
catch (InterruptedException e) {
    System.out.println("interrupted, flag now: " + Thread.currentThread().isInterrupted());
    Thread.currentThread().interrupt();                 // ✅ restore it
}
System.out.println("after restore: " + Thread.currentThread().isInterrupted());
```

```output
interrupted, flag now: false
after restore: true
```

Throwing `InterruptedException` **clears** the thread's interrupted flag. If you swallow it, the code above you (a thread pool shutting down, say) never learns that someone asked the thread to stop. Either rethrow it, or call `Thread.currentThread().interrupt()` before returning.

### Exceptions in threads and executors are silent

```java
ExecutorService ex = Executors.newFixedThreadPool(1);
Future<Integer> fut = ex.submit(() -> { throw new IllegalArgumentException("task bad"); });
try { fut.get(); }
catch (ExecutionException e) { System.out.println("EE: " + e.getMessage() + " | cause=" + e.getCause()); }

ex.submit(() -> { throw new IllegalArgumentException("silent"); });   // nobody calls get()
```

```output
EE: java.lang.IllegalArgumentException: task bad | cause=java.lang.IllegalArgumentException: task bad
executor done, no trace printed for 'silent'
```

`submit` captures any exception inside the `Future`. It only comes out as an **`ExecutionException`** (real error in `getCause()`) when someone calls `get()`. If nobody does, **nothing is printed anywhere**. Always check the future, or catch and log inside the task. (`execute(Runnable)` behaves differently: the exception reaches the thread's uncaught handler.)

### Global handler for uncaught exceptions

```java
Thread t = new Thread(() -> { throw new RuntimeException("handled by default handler"); });
t.setUncaughtExceptionHandler((th, e) ->
    System.out.println("handler got: " + e.getMessage() + " from " + th.getName()));
t.start(); t.join();
```

```output
handler got: handled by default handler from Thread-0
```

`Thread.setDefaultUncaughtExceptionHandler(...)` installs one for **all** threads (a good place to log "something escaped"). It is a last-resort net, not a substitute for proper handling. In Spring web apps `@ControllerAdvice` plays this role (see the Spring exception-handling topic).

### Log **or** rethrow, never both

```java
catch (SQLException e) {
    log.error("db failed", e);         // ❌ logs the stack trace...
    throw new RuntimeException(e);     // ...and the caller's handler logs it again
}
```

Each layer that logs and rethrows adds a duplicate stack trace, so one failure fills the log with the same trace three times. Rule: **handle it** (and log it once) at the layer that can do something useful, or **wrap and rethrow** with the cause and let the top layer log it.

### Never swallow, never expose internals

```java
catch (Exception e) { }                          // ❌ swallowed
return ResponseEntity.status(500).body(e.toString());   // ❌ leaks internals (SQL, paths, class names)
```

Clients should get a **stable, friendly error** (`{"code":"ORD-404","message":"Order not found"}`) while the full stack trace goes only to your logs. Leaking stack traces helps attackers.

### Assertions vs exceptions

```java
static void assertDemo() { assert 1 > 2 : "math broke"; }
```

Run normally: nothing happens. Run with `java -ea Main`: `AssertionError: math broke`. In our test, a helper that sets a flag inside `assert` printed `asserts enabled? false` normally and `true` with `-ea`. Assertions are **off by default**, so never use them to validate user input or public arguments (use exceptions) and never put side effects in them. Use `assert` only for internal sanity checks ("this can't happen").

### Is it a bug or an expected failure?

| Situation | Use |
|---|---|
| Argument from caller is invalid | `IllegalArgumentException` |
| Object is in the wrong state for this call | `IllegalStateException` |
| Required value is `null` | `Objects.requireNonNull` (NPE with a message) |
| Operation not supported (e.g. read-only) | `UnsupportedOperationException` |
| Expected business outcome ("user not found") | a domain exception, or `Optional` return |

:::interview What happens if both try and finally throw an exception?
The exception from `finally` replaces the one from `try`, which is lost. With try-with-resources the primary exception is kept and exceptions from `close()` are attached via `addSuppressed` (read with `getSuppressed()`).
:::

:::tip A simple layered strategy
- **Repository/integration layer:** catch technical exceptions (SQL, IO), translate to your own with the cause attached.
- **Service layer:** throw domain exceptions (`OrderNotFoundException`, `OutOfStockException`); do not log and rethrow.
- **Web layer:** one central handler (in Spring, `@RestControllerAdvice`) converts exceptions into HTTP responses and logs once.
:::

## Recap

- A `return` or `throw` inside `finally` overrides what the `try` did; never do it. A primitive return value is copied before `finally`, an object reference is not.
- Use **try-with-resources**: resources close in reverse order, the first exception wins, and the rest are available via `getSuppressed()`.
- A failed static initializer gives `ExceptionInInitializerError`, then `NoClassDefFoundError` forever after; look for the first error.
- An overriding method cannot throw broader checked exceptions than the one it overrides.
- Catch `Error`s (`StackOverflowError`, `OutOfMemoryError`) only at the very top, if at all. Restore the interrupt flag after catching `InterruptedException`.
- Exceptions in executor tasks stay hidden inside the `Future` until `get()` (an `ExecutionException`); install an uncaught-exception handler as a safety net.
- Translate low-level exceptions with the cause attached, fail fast, log **or** rethrow (not both), and never leak internals to API clients.

## Check yourself

:::qa What does `f()` return? `static int f() { try { return 1; } finally { return 2; } }`
`2`. The `finally` block's return replaces the value from `try`. Any exception thrown in the try would also be discarded. Avoid `return` inside `finally`.
:::

:::qa A try-with-resources body throws `A`, and `close()` throws `B`. Which one does the caller catch?
`A` (the primary). `B` is attached as a suppressed exception: `e.getSuppressed()[0]`. In a plain `try/finally`, `B` would have replaced `A`.
:::

:::qa A class's static initializer throws once. What do the first and second uses of the class throw?
The first throws `ExceptionInInitializerError` (the original exception is its cause). Every later use throws `NoClassDefFoundError: Could not initialize class X`, since the class is marked as failed.
:::

:::qa You submit a task to an `ExecutorService` that throws an exception, and never call `future.get()`. What do you see?
Nothing. The exception is stored in the `Future`. Calling `get()` would throw an `ExecutionException` whose cause is the original exception. Catch and log inside the task, or always check the future.
:::

:::qa Why must you call `Thread.currentThread().interrupt()` after catching `InterruptedException` (if you do not rethrow)?
Catching it clears the interrupted flag. Restoring the flag lets callers and thread pools see that the thread was asked to stop, instead of the request silently disappearing.
:::
