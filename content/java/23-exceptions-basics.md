---
title: Exceptions - The Basics
summary: How Java reports and handles errors with try/catch/finally, checked vs unchecked exceptions, custom exceptions and stack traces.
level: beginner
---

## Why do we need this?

Things go wrong: files are missing, networks drop, users type `abc` where a number is expected, someone divides by zero. The question is: how does the code that *notices* the problem tell the code that *knows what to do about it*?

The old C-style answer was **error codes**:

```java
// ❌ bad: every call returns a code, and every caller must remember to check it
int code = readFile("data.txt");
if (code == -1) { /* file not found */ }
else if (code == -2) { /* permission denied */ }
else {
    code = parse(...);
    if (code != 0) { /* parse error */ }
    // the real logic is buried under checks, and if you forget one, the program carries on with garbage
}
```

Three problems: the happy path is drowned in `if`s, it is easy to forget a check (the error is silently ignored), and a return value cannot also carry *why* it failed or *where*.

**Exceptions** fix all three. When something goes wrong, the code **throws** an exception object that contains the reason and a stack trace. Normal flow stops immediately and jumps to the nearest matching **catch** block, however many method calls up that is. You cannot "forget" an exception: if nobody handles it, the program (or thread) stops with a clear message.

```java
// ✅ good: happy path reads top to bottom; errors are handled in one place
try {
    String text = readFile("data.txt");
    parse(text);
} catch (IOException e) {
    System.out.println("Could not load: " + e.getMessage());
}
```

:::why
Exceptions separate "what should happen" from "what to do when it doesn't", carry the reason and location of the failure, and cannot be silently ignored the way error codes can.
:::

## The idea in plain words

Think of a **fire alarm in a building**. When someone spots smoke (a problem), they do not try to fix it themselves while carrying on with their day. They pull the alarm. The normal activity stops. The alarm travels through the building until someone *trained for fire* (the right handler) takes over. If nobody is trained, the whole building evacuates (the program ends).

- **Throwing** = pulling the alarm.
- **Catching** = being the trained person who handles that kind of alarm.
- **Stack trace** = the log of "who called whom" that shows exactly where the smoke started.
- **finally** = the checklist that must be done no matter what ("turn off the gas, lock the door").

```text
main() calls  a()  calls  b()  calls  c()  ---> throw!
                                           |
        c() has no handler  -> exits  -----+
        b() has no handler  -> exits  -----+
        a() has catch(...)  -> HANDLED here
```

The exception *bubbles up* the call stack until a matching `catch` is found.

## How it works

### The Throwable hierarchy

```text
                 Throwable
                 /       \
            Error         Exception
   (JVM problems:           /        \
   OutOfMemoryError,    RuntimeException    other Exceptions
   StackOverflowError)  (unchecked)         (CHECKED: IOException,
                        NPE, IAE, ...        SQLException, ...)
```

| Type | Meaning | Must you handle it? | Examples |
|---|---|---|---|
| `Error` | Serious JVM-level problem; you usually cannot recover | No | `OutOfMemoryError`, `StackOverflowError` |
| `RuntimeException` and subclasses | **Unchecked**: programming bugs | No | `NullPointerException`, `IllegalArgumentException` |
| Other `Exception` subclasses | **Checked**: expected problems outside your control | **Yes**: catch or declare | `IOException`, `SQLException` |

**Checked** exceptions are enforced by the compiler: either catch them or declare them with `throws`. Think of them as "this can fail for reasons beyond your control, so plan for it" (a file may be missing). **Unchecked** exceptions mean "you made a mistake" (you passed `null`). You fix the code instead of catching.

### try / catch / finally

```java
try {
    int n = Integer.parseInt(input);       // may throw NumberFormatException
    System.out.println(100 / n);           // may throw ArithmeticException
} catch (NumberFormatException e) {
    System.out.println("Not a number: " + e.getMessage());
} catch (ArithmeticException e) {
    System.out.println("Cannot divide by zero");
} finally {
    System.out.println("always runs");     // cleanup
}
```

- Code in `try` runs until something throws.
- The **first** matching `catch` runs; the others are skipped.
- `finally` runs whether or not an exception happened.

**Multi-catch** (Java 7) shares one handler:

```java
try { ... }
catch (NumberFormatException | ArithmeticException e) {
    System.out.println("Bad input: " + e.getMessage());
}
```

### throw vs throws

| Keyword | Where | Meaning |
|---|---|---|
| `throw` | inside a method body | *actually throws* one exception object |
| `throws` | method signature | *warns* callers: "this may throw these checked exceptions" |

```java
static void withdraw(double bal, double amt) throws InsufficientFundsException {
    if (amt > bal) throw new InsufficientFundsException("Need more money", amt - bal);
    System.out.println("ok");
}
```

### Custom exceptions

Extend `Exception` (checked) or `RuntimeException` (unchecked). Provide constructors that pass the message (and cause) to `super`, and add fields for useful data.

```java
static class InsufficientFundsException extends Exception {
    private final double shortBy;
    InsufficientFundsException(String msg, double shortBy) {
        super(msg);
        this.shortBy = shortBy;
    }
    double shortBy() { return shortBy; }
}

try { withdraw(10, 25); }
catch (InsufficientFundsException e) { System.out.println(e.getMessage() + " " + e.shortBy()); }
```

```output
Need more money 15.0
```

### Exception chaining (the cause)

When you catch a low-level exception and throw a higher-level one, pass the original as the **cause** so no information is lost:

```java
static void level3() { int[] a = new int[2]; a[5] = 1; }
static void level2() { level3(); }
static void level1() {
    try { level2(); }
    catch (ArrayIndexOutOfBoundsException e) {
        throw new IllegalStateException("level1 failed", e);   // e is the cause
    }
}
```

### Reading a stack trace

```output
java.lang.IllegalStateException: level1 failed
    at Main.level1(Main.java:16)
    at Main.main(Main.java:20)
Caused by: java.lang.ArrayIndexOutOfBoundsException: Index 5 out of bounds for length 2
    at Main.level3(Main.java:14)
    at Main.level2(Main.java:15)
    ... 2 more
```

How to read it:

1. **First line** = exception type and message of the *outermost* exception.
2. Each `at ...` line is one method call, **most recent first**. The top `at` is where it was thrown or last handled; the bottom is where the call chain started (`main`).
3. `(Main.java:16)` = file and line number.
4. **`Caused by:`** = the original problem. This is usually the line you care about. Read down to the *last* "Caused by".
5. `... 2 more` = frames already shown above (it just saves space).

## Edge cases & gotchas

### Catch order: subclass first

```java
try { Integer.parseInt("x"); }
catch (RuntimeException e) { }
catch (NumberFormatException e) { }     // can never be reached
```

```output
Main.java:4: error: exception NumberFormatException has already been caught
```

`NumberFormatException` is a kind of `RuntimeException`, so the first catch grabs everything. Put the **most specific** type first. In multi-catch you cannot list a class and its own subclass either:

```output
error: Alternatives in a multi-catch statement cannot be related by subclassing
  Alternative FileNotFoundException is a subclass of alternative IOException
```

### Catching a checked exception that cannot be thrown

```java
try { int x = 1; } catch (java.io.IOException e) { }
```

```output
Main.java:2: error: exception IOException is never thrown in body of corresponding try statement
```

For **checked** exceptions the compiler insists the `try` body can really throw them. (This does not apply to `Exception`, `Throwable` or unchecked types, which are always allowed.)

### Unhandled checked exception

```java
static void f() throws java.io.IOException { }
public static void main(String[] a) { f(); }
```

```output
Main.java:3: error: unreported exception IOException; must be caught or declared to be thrown
```

Either wrap in `try/catch` or add `throws IOException` to `main`.

### Catching `Exception` or `Throwable` hides bugs

```java
try { process(); } catch (Exception e) { }      // ❌ swallows NPEs, typos, everything
```

A catch-all treats a *bug* (NullPointerException) the same as an *expected* failure (file not found), and the empty block throws away the evidence. At minimum log it with the stack trace. Catching `Throwable` is worse: it also catches `OutOfMemoryError` and `StackOverflowError`, which you generally cannot handle sensibly.

:::warn Never write an empty catch block
If you truly want to ignore something, write a comment that says why, and still log at debug level. A silent `catch` is the #1 reason bugs take days to find.
:::

### `finally` always runs... almost

```java
try { System.out.println("try"); System.exit(0); }
finally { System.out.println("finally"); }
```

```output
try
```

`finally` does **not** run if the JVM stops (`System.exit`, a crash, killing the process, power loss) or if the `try` loops forever. In every other case (normal end, `return`, `break`, an exception) it runs. The next topic goes deeper into surprises with `finally`.

### Uncaught exceptions in `main` and in other threads

```java
Thread t = new Thread(() -> { throw new IllegalStateException("in thread"); }, "worker-1");
t.start(); t.join();
System.out.println("main continues");
throw new Exception("main dies");
```

```output
Exception in thread "worker-1" java.lang.IllegalStateException: in thread
    at Main.lambda$main$0(Main.java:4)
    at java.base/java.lang.Thread.run(Thread.java:1583)
main continues
Exception in thread "main" java.lang.Exception: main dies
    at Main.main(Main.java:7)
```

An uncaught exception kills **only that thread**. The other thread (`main`) carried on. If `main` itself dies but other non-daemon threads are alive, the JVM keeps running. In a server a worker thread dying quietly can be nasty, so always handle (or log) exceptions in threads.

### Common built-in exceptions

| Exception | Typical cause | Message you see |
|---|---|---|
| `NullPointerException` | calling a method on `null` | `Cannot invoke "String.length()" because "s" is null` |
| `ArithmeticException` | integer `/ 0` | `/ by zero` |
| `ArrayIndexOutOfBoundsException` | `a[5]` on length 2 | `Index 5 out of bounds for length 2` |
| `IndexOutOfBoundsException` | `list.get(5)` | `Index 5 out of bounds for length 2` |
| `ClassCastException` | wrong cast | `class java.lang.String cannot be cast to class java.lang.Integer ...` |
| `NumberFormatException` | `parseInt("12x")` | `For input string: "12x"` |
| `IllegalArgumentException` | caller passed a bad value | your message |
| `IllegalStateException` | method called at the wrong time | your message |
| `UnsupportedOperationException` | `List.of(1).add(2)` | `null` |
| `ConcurrentModificationException` | removing from a list while iterating it | `null` |
| `NoSuchElementException` | `Optional.empty().get()` | `No value present` |

Notes on the output above: the helpful NPE message uses the variable's real name only if compiled with `javac -g`; otherwise you see `"<local1>"`. And `1.0 / 0` does **not** throw: floating-point division gives `Infinity`.

### `throw null` throws a NullPointerException

```java
try { throw null; } catch (NullPointerException e) { System.out.println(e.getMessage()); }
```

```output
Cannot throw exception because "null" is null
```

You can throw only a `Throwable`; `null` is not one, so the JVM throws an NPE instead.

### Rethrow with the cause preserved

```java
catch (SQLException e) {
    throw new RuntimeException("Could not save order");        // ❌ original lost
    throw new RuntimeException("Could not save order", e);     // ✅ chained
}
```

Without the second argument, the stack trace shows only where you *wrapped* it, not the real problem. This is the single most common way people destroy debugging information.

### `printStackTrace()` vs logging

`e.printStackTrace()` writes to standard error, not to your log files, cannot be filtered by level, and has no timestamp. In real applications use a logger and pass the exception as the **last** argument so the stack trace is included:

```java
log.error("Could not save order {}", orderId, e);     // e last: full stack trace in the log
log.error("Failed: " + e.getMessage());               // ❌ loses the stack trace
```

### Exceptions cost something

Creating an exception **fills in the stack trace** (walking all frames), which is far slower than a normal object. In a loop of 100,000 invalid numbers, a `try { parseInt } catch` version was measurably slower than a simple `chars().allMatch(Character::isDigit)` check (we measured `true` for "exceptions slower"). More importantly, using exceptions for **normal control flow** (like stopping a loop or "is the key present") makes code harder to read. Use exceptions for *exceptional* things; use `if`, `Optional` or a boolean-returning method (`map.containsKey`) for expected cases.

### Exceptions inside lambdas (preview)

Lambdas passed to `forEach` or `map` cannot throw *checked* exceptions, because the functional interfaces (`Consumer`, `Function`) do not declare any:

```java
list.forEach(path -> Files.readString(path));   // compile error: unreported IOException
```

Wrap it (`catch (IOException e) { throw new UncheckedIOException(e); }`) inside the lambda. We revisit this in the Lambdas and Streams topics.

:::interview Checked vs unchecked: which do you use?
Checked: recoverable conditions the caller can reasonably handle (file missing, network down). Unchecked: programming errors (null, bad argument, illegal state). Modern frameworks, Spring included, lean towards unchecked exceptions to avoid forcing `throws` through every layer.
:::

## Recap

- Exceptions replace error codes: they carry the reason and location, and cannot be silently forgotten.
- `Throwable` splits into `Error` (JVM problems) and `Exception`; `RuntimeException` and its children are **unchecked**, every other `Exception` is **checked**.
- `try/catch/finally`: first matching catch wins (most specific first), `finally` runs for cleanup, multi-catch `A | B` shares a handler.
- `throw` throws an object; `throws` declares what a method may throw. Custom exceptions extend `Exception` or `RuntimeException`.
- Read a stack trace top-down: type and message first, then calls newest-first, and look for the last `Caused by:`.
- Always preserve the cause (`new X("msg", e)`), never leave an empty `catch`, log with a logger rather than `printStackTrace`.
- Don't catch `Exception`/`Throwable` casually, and don't use exceptions for normal control flow.

## Check yourself

:::qa Why does this fail to compile: `catch (RuntimeException e) {} catch (NumberFormatException e) {}`?
`NumberFormatException` is a subclass of `RuntimeException`, so the first catch already handles it and the second can never run. The compiler reports "has already been caught". Put the subclass first.
:::

:::qa What is the difference between `throw` and `throws`?
`throw` is a statement that actually throws one exception object. `throws` is part of a method signature that declares which checked exceptions the method may throw so callers must handle them.
:::

:::qa What does `System.out.println(1.0 / 0)` print and why is no exception thrown?
`Infinity`. Floating-point arithmetic follows IEEE-754 and has special values (`Infinity`, `-Infinity`, `NaN`). Only **integer** division by zero throws `ArithmeticException: / by zero`.
:::

:::qa A worker thread throws an uncaught exception while `main` is still running. What happens?
Only that thread terminates, and the default handler prints the stack trace to standard error. `main` and other threads keep running, so errors in background threads can go unnoticed unless you handle or log them.
:::

:::qa Why is `throw new RuntimeException("Could not save")` inside a catch block bad practice?
It discards the original exception, so the real cause and stack trace are lost. Use `throw new RuntimeException("Could not save", e)` to chain the cause.
:::
