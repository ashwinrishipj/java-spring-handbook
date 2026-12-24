---
title: Lambdas & Functional Interfaces
summary: Pass behaviour around like data — lambda syntax, built-in functional interfaces, method references, capture rules and the traps.
level: intermediate
---

## Why do we need this?

Imagine you hire a helper and say, "Sort these names, but by length, not alphabetically." You are not handing over data. You are handing over a **rule**. Before Java 8, the only way to pass a rule to a method was to wrap it in an object. That meant an anonymous class:

```java title="Before Java 8"
Collections.sort(names, new Comparator<String>() {
    @Override
    public int compare(String a, String b) {
        return Integer.compare(a.length(), b.length());
    }
});
```

Six lines. Only **one** of them (`Integer.compare(...)`) is the actual idea. The rest is ceremony: the class name, the method name, the annotation, the types, the braces.

With a lambda the same thing is one line:

```java title="Java 8 and later"
names.sort((a, b) -> Integer.compare(a.length(), b.length()));
```

Lambdas are the gateway to the whole "modern Java" toolbox. Streams (`filter`, `map`), `Optional.map`, `CompletableFuture`, Spring's `RestClient`/`JdbcClient` callbacks, and thread pools all take lambdas. If you cannot read a lambda, you cannot read modern Java code.

:::why
A lambda lets you pass a small piece of behaviour (a rule, an action, a calculation) as an argument, without writing a whole class around it.
:::

## The idea in plain words

Think of a **recipe card**. A normal method call says "bake a cake". A lambda is the recipe card itself, which you can hand to someone and say "follow this when you are ready".

A lambda is just a **short, nameless method**. It has parameters, an arrow, and a body:

```text
(a, b)   ->   a.length() - b.length()
 ^^^^         ^^           ^^^^^^^^^^^^^^^^^^^^^
inputs      arrow         what to compute
```

But Java is strictly typed, so every lambda needs a *type*. That type is a **functional interface**: an interface with exactly **one abstract method**. `Comparator<T>` is one (its single abstract method is `compare`). `Runnable` is one (`run`). When you write a lambda, the compiler asks, "Which interface is expected here?" and matches your lambda to that one method.

So:

- **Functional interface** = the *shape* of the recipe card (what goes in, what comes out).
- **Lambda** = one concrete recipe written on a card of that shape.

You never write "implements". The compiler works it out from the context. This is called **target typing**, and it explains many of the edge cases below.

## How it works

### Lambda syntax variants

```java
// no parameters
Runnable r = () -> System.out.println("hi");

// one parameter: parentheses optional
Predicate<String> p1 = s -> s.isEmpty();
Predicate<String> p2 = (s) -> s.isEmpty();

// explicit types (all or nothing; `var` is allowed too)
BinaryOperator<Integer> add = (Integer a, Integer b) -> a + b;
BinaryOperator<Integer> add2 = (var a, var b) -> a + b;

// block body: needs braces, `return`, and semicolons
Function<String, Integer> len = s -> {
    int n = s.length();
    return n;
};
```

Rules of thumb: an **expression body** (`s -> s.length()`) returns its value automatically. A **block body** (`{ ... }`) needs an explicit `return` if the interface method returns something.

### Functional interfaces and `@FunctionalInterface`

```java
@FunctionalInterface
interface Shape {
    double area();                          // the single abstract method
    default String describe() { return "area=" + area(); }  // default methods don't count
    static Shape unit() { return () -> 1.0; }                // static methods don't count
}

Shape square = () -> 4.0;
System.out.println(square.describe());
```

`@FunctionalInterface` is optional. It is a **safety net**: if someone later adds a second abstract method, the compiler complains right on the interface instead of on every lambda that used it. Methods inherited from `Object` (like `equals`) do not count, which is why `Comparator` (which redeclares `equals`) is still functional.

### The built-in set (`java.util.function`)

You rarely need to write your own interface. Java ships the common shapes:

| Interface | Method | Shape | Typical use |
|---|---|---|---|
| `Predicate<T>` | `boolean test(T)` | T → boolean | `filter` |
| `Function<T,R>` | `R apply(T)` | T → R | `map` |
| `Consumer<T>` | `void accept(T)` | T → nothing | `forEach` |
| `Supplier<T>` | `T get()` | nothing → T | lazy values, factories |
| `UnaryOperator<T>` | `T apply(T)` | T → T | `replaceAll` |
| `BinaryOperator<T>` | `T apply(T,T)` | (T,T) → T | `reduce` |
| `BiFunction<T,U,R>` | `R apply(T,U)` | (T,U) → R | `Map.merge`, `compute` |
| `BiConsumer<T,U>` | `void accept(T,U)` | (T,U) → nothing | `Map.forEach` |
| `BiPredicate<T,U>` | `boolean test(T,U)` | (T,U) → boolean | two-arg checks |
| `IntPredicate`, `IntFunction<R>`, `IntUnaryOperator`, `ToIntFunction<T>`, `IntBinaryOperator`... | primitive versions | no boxing | numeric hot paths |

The pattern for names: *what goes in* + *what comes out*. `ToIntFunction<T>` takes a T and returns an `int`. `IntFunction<R>` takes an `int` and returns an R.

### Composition: build big rules from small ones

```java
Function<Integer, Integer> plus1  = x -> x + 1;
Function<Integer, Integer> times2 = x -> x * 2;

System.out.println(plus1.andThen(times2).apply(5));  // plus1 first, then times2
System.out.println(plus1.compose(times2).apply(5));  // times2 first, then plus1

Predicate<String> empty  = String::isEmpty;
Predicate<String> longer = s -> s.length() > 3;
System.out.println(empty.negate().and(longer).test("hello"));
System.out.println(empty.or(longer).test(""));

BiFunction<Integer, Integer, Integer> add = Integer::sum;
System.out.println(add.andThen(x -> x * 10).apply(2, 3));
```

```output
12
11
true
true
50
```

`f.andThen(g)` means "f, then g". `f.compose(g)` means "g, then f". `Predicate` has `and`, `or`, `negate` (and a static `Predicate.not(...)`, handy with method references: `filter(Predicate.not(String::isBlank))`). `Comparator` has the same style: `comparing(...).thenComparing(...).reversed()`.

### Method references: lambdas with a shortcut

When a lambda only calls one existing method, you can name the method instead. There are four kinds:

| Kind | Syntax | Equivalent lambda |
|---|---|---|
| Static method | `Integer::parseInt` | `s -> Integer.parseInt(s)` |
| Bound instance (a specific object) | `prefix::concat` | `s -> prefix.concat(s)` |
| Unbound instance (any object of the type) | `String::length` | `s -> s.length()` |
| Constructor | `ArrayList::new` | `() -> new ArrayList<>()` |

```java
Function<String, Integer> parse = Integer::parseInt;
String prefix = "Hello, ";
Function<String, String> greet = prefix::concat;
Function<String, Integer> len = String::length;
Supplier<List<String>> mk = ArrayList::new;
Function<Integer, int[]> arr = int[]::new;

System.out.println(parse.apply("42") + " " + greet.apply("Sam") + " "
    + len.apply("four") + " " + mk.get() + " " + arr.apply(3).length);
```

```output
42 Hello, Sam 4 [] 3
```

The tricky one is *unbound*: `String::length` becomes `s -> s.length()`. The first parameter of the lambda becomes the object the method is called on.

### Closures and variable capture

A lambda can use variables from the code around it. This is called **capturing**, and a lambda that does is called a **closure**.

```java
int base = 10;
Function<Integer, Integer> addBase = x -> x + base;
System.out.println(addBase.apply(5));   // 15
```

The lambda carries a *copy* of `base` with it. That is why the variable must never change afterwards (see the edge cases).

### Lambdas vs anonymous classes

| | Anonymous class | Lambda |
|---|---|---|
| Can implement | any interface or class | only a functional interface |
| `this` means | the anonymous object itself | the **enclosing** object |
| Can declare own fields/state | yes | no |
| Compiled to | its own `.class` file (`Outer$1.class`) | no separate file; built at runtime via `invokedynamic` |
| Shadowing outer names | allowed | not allowed (same scope as the enclosing method) |

Under the hood the compiler turns the lambda body into a hidden private method, and the first time the line runs, the JVM (through `invokedynamic`) generates a small class to implement the interface. That is why lambdas are not slower than anonymous classes and why you do not get a pile of `$1.class` files.

## Edge cases & gotchas

### Captured locals must be effectively final

```java
int count = 0;
Runnable r = () -> count++;   // does not compile
```

```output
error: local variables referenced from a lambda expression must be final or effectively final
```

"Effectively final" means: you never reassign it after the first assignment, even without writing `final`. Even `count = 1;` *before* the lambda is enough to break it if the variable is assigned twice. The reason: the lambda gets a **copy**. If the original could change, the two copies would silently disagree (and lambdas may run on another thread, much later).

Workarounds when you really need mutable state:

```java
int[] box = {0};                       // a 1-element array...
Runnable inc = () -> box[0]++;         // ...the reference is final, the content is not
inc.run(); inc.run();
System.out.println(box[0]);            // 2

// Better: AtomicInteger (thread-safe) for counters
// Even better: avoid counters; use a stream's count()/reduce()
```

**Fields are fine.** Static and instance fields are not copied; the lambda reads them through the class or `this`. `Runnable r = () -> counter++;` compiles when `counter` is a static field. That does not make it thread-safe.

:::warn
The array and `AtomicInteger` tricks compile, but they are a code smell in stream pipelines. If you need them to make a lambda work, ask whether a `collect` or `reduce` would express it better.
:::

### `this` inside a lambda is the enclosing object

```java
class A {
    int instField = 10;
    void thisDemo() {
        Runnable lam = () -> System.out.println("lambda this = "
            + this.getClass().getSimpleName() + ", instField=" + this.instField);
        Runnable anon = new Runnable() {
            int instField = 99;
            public void run() { System.out.println("anon this = "
                + this.getClass().getName() + ", instField=" + this.instField); }
        };
        lam.run(); anon.run();
    }
}
```

```output
lambda this = A, instField=10
anon this = A$1, instField=99
```

Inside an anonymous class, `this` is the anonymous object. Inside a lambda it is the object whose method contains the lambda. A lambda has no identity of its own, so it also cannot refer to itself with `this`.

### Checked exceptions inside lambdas

`Function.apply` does not declare `throws Exception`, so a body that throws a checked exception will not compile:

```java
List.of("a").forEach(s -> Files.readString(Path.of(s)));
```

```output
error: unreported exception IOException; must be caught or declared to be thrown
```

Options: catch inside the lambda (noisy), or write a tiny wrapper once and reuse it:

```java
@FunctionalInterface
interface ThrowingFn<T, R> { R apply(T t) throws Exception; }

static <T, R> Function<T, R> unchecked(ThrowingFn<T, R> f) {
    return t -> {
        try { return f.apply(t); }
        catch (Exception e) { throw new RuntimeException(e); }
    };
}

Function<String, String> read = unchecked(s -> {
    if (s.isEmpty()) throw new java.io.IOException("empty!");
    return s;
});
try { read.apply(""); }
catch (RuntimeException e) { System.out.println(e.getMessage() + " | cause=" + e.getCause()); }
```

```output
java.io.IOException: empty! | cause=java.io.IOException: empty!
```

### A lambda needs a target type: not `Object`, not `var`

```java
Object o = () -> {};
var v = () -> {};
```

```output
error: incompatible types: Object is not a functional interface
error: cannot infer type for local variable v
  (lambda expression needs an explicit target-type)
```

A lambda has no type of its own; it takes the type of the place it is assigned to. `Object` and `var` give no hint. Add a cast (`(Runnable) () -> {}`) or declare the interface type.

### Overload ambiguity: `Runnable` vs `Callable`

```java
static void submit(Runnable r)       { System.out.println("Runnable chosen"); }
static <T> void submit(Callable<T> c) { System.out.println("Callable chosen"); }

submit(() -> System.out.println("x"));          // Runnable chosen
submit(() -> { return 5; });                    // Callable chosen
submit(() -> 42);                               // Callable chosen
submit(() -> { throw new IllegalStateException(); }); // Callable chosen
```

```output
Runnable chosen
Callable chosen
Callable chosen
Callable chosen
```

The compiler looks at the *shape* of the body: does it return a value, or is it a statement? That is how `ExecutorService.submit(...)` picks. The surprise: a body that only throws fits both, and `Callable` wins. If the choice is truly unclear (e.g. `Supplier<String>` vs `Callable<String>` overloads), the compiler reports "reference to work is ambiguous". Fix it with a cast or an explicit local variable of the type you want.

### Method-reference ambiguity: `Integer::toString`

```java
Function<Integer, String> f = Integer::toString;
```

```output
error: incompatible types: invalid method reference
    reference to toString is ambiguous
      both method toString(int) in Integer and method toString() in Integer match
```

`Integer` has a static `toString(int)` *and* an instance `toString()`. With input `Integer`, both fit. Use a lambda (`i -> Integer.toString(i)`) or pick the unambiguous `Object::toString` / `String::valueOf`.

### A lambda parameter cannot shadow a local

```java
int x = 1;
Function<Integer, Integer> f = x -> x + 1;
```

```output
error: variable x is already defined in method main(String[])
```

A lambda body lives in the same scope as its surrounding method, so you cannot reuse a name. (Anonymous classes *can* shadow, because they are a new scope.)

### Recursion needs a field or holder

A lambda cannot call itself by its own variable name inside its initializer, because the variable is not yet assigned. Use a field (or a holder):

```java
static Function<Integer, Integer> fact;
// ...
fact = n -> n <= 1 ? 1 : n * fact.apply(n - 1);
System.out.println(fact.apply(5));     // 120
```

If you find yourself writing recursive lambdas often, a normal named method is clearer.

### Lambdas have no meaningful identity or equality

```java
Runnable r1 = () -> {}; Runnable r2 = () -> {};
System.out.println(r1.equals(r2) + " " + r1.equals(r1));
```

```output
false true
```

Two identical-looking lambdas are different objects, and the runtime class is a hidden synthetic class with a generated name (like `A$$Lambda/0x...`). Do not rely on `==`, `equals`, `hashCode` or `toString` of a lambda. This matters when you try to *remove a listener* you registered as a lambda: write `listeners.remove(() -> {...})` and nothing is removed. Keep the lambda in a variable.

### Boxing cost: `Function<Integer,...>` vs `IntUnaryOperator`

Generic functional interfaces work only with objects, so `int` is boxed to `Integer` on every call. In a tight loop of 100 million calls on my machine:

```output
boxed ms=55 prim ms=11
```

Your numbers will differ, but the ratio is the point. Use `IntFunction`, `IntPredicate`, `ToIntFunction`, `mapToInt` and friends in hot numeric code. For normal business code the difference is irrelevant, so choose readability first.

### Comparator lambdas that return `int` can overflow

```java
li.sort((x, y) -> x - y);                 // looks clever, is wrong
```

With the list `[-1, MAX_VALUE, 5, -7]` this printed:

```output
[-7, 5, 2147483647, -1]
```

`MAX_VALUE - (-1)` overflows to a negative number, so the sort thinks `MAX_VALUE < -1`. The result is unsorted. Always use `Integer.compare(x, y)` or `Comparator.comparingInt(...)`, which print `[-7, -1, 5, 2147483647]`.

### Runnable lambdas swallow the result

```java
Runnable rr = () -> counter++;   // fine: value of the expression is discarded
Runnable bad = () -> { return 5; };
```

```output
error: incompatible types: bad return type in lambda expression
    unexpected return value
```

An *expression* body can be used with a `void` method (the value is thrown away). A *block* body with `return value;` cannot. And `executor.submit(() -> doWork())` will quietly pick `Callable` if `doWork()` returns something, which changes how exceptions are reported (they are captured inside the `Future`, not printed).

### Lazy evaluation with `Supplier`

A `Supplier` is a way to say "compute this only if needed".

```java
static String expensive() { System.out.println("  expensive() called"); return "computed"; }

System.out.println("orElse:");
Optional.of("x").orElse(expensive());               // argument evaluated eagerly!
System.out.println("orElseGet:");
Optional.of("x").orElseGet(() -> expensive());      // lambda never runs: value present
```

```output
orElse:
  expensive() called
orElseGet:
```

Same idea for logging: `log.debug("data: {}", () -> bigObject.dump())` (supplier-style APIs) or your own `log(boolean, Supplier<String>)` avoids building a string that nobody will read. `Optional` gets its own topic later.

### Stateful lambdas and parallel streams (preview)

```java
List<Integer> out = new ArrayList<>();
IntStream.range(0, 10000).parallel().forEach(i -> out.add(i));
System.out.println(out.size());   // ran twice: 3041, then 3294 (should be 10000)
```

The lambda mutates a shared `ArrayList` from many threads. Elements get lost (and sometimes you get an `ArrayIndexOutOfBoundsException`). Lambdas used in streams should be **stateless and side-effect free**. Use `collect` instead. The Streams topic digs deeper.

### Serialization of lambdas

```java
Runnable nsr = () -> {};
new ObjectOutputStream(new ByteArrayOutputStream()).writeObject(nsr);
```

```output
java.io.NotSerializableException: A$$Lambda/0x0000000501016e58
```

Lambdas are not serializable unless the target type is. You can force it with an intersection cast `(Runnable & Serializable) () -> ...`, but serialized lambdas are fragile (they depend on the exact compiled class layout). Avoid them; treat lambdas as in-memory only.

## Recap

- A lambda is a nameless method; its type is a **functional interface** (exactly one abstract method), chosen by **target typing**.
- Know the core shapes: `Predicate`, `Function`, `Consumer`, `Supplier`, the `Unary`/`Binary` operators, `Bi*` variants, and primitive versions that avoid boxing.
- Method references (`Type::method`, `obj::method`, `Type::new`) are shortcuts when the lambda only calls one method.
- Captured locals must be **effectively final**; fields are exempt. `this` inside a lambda is the enclosing object.
- Lambdas cannot be assigned to `Object` or `var` without a target type, and ambiguous overloads or method references need a cast or a plain lambda.
- Checked exceptions need a wrapper; comparators should use `Integer.compare`; lazy values go in a `Supplier`.
- Keep lambdas short and stateless. If it needs more than a few lines, extract a named method and use a method reference.

## Check yourself

:::qa Why does this fail to compile, and how would you fix it? `int total = 0; list.forEach(n -> total += n);`
`total` is a local variable that is modified, so it is not effectively final and cannot be captured. Fix with `int total = list.stream().mapToInt(Integer::intValue).sum();` (best), or a one-element array/`AtomicInteger` if you truly need a mutable holder.
:::

:::qa What is the difference between `f.andThen(g)` and `f.compose(g)`?
`f.andThen(g)` runs `f` first and then `g` on the result. `f.compose(g)` runs `g` first and then `f`. With `plus1` and `times2` on 5: `plus1.andThen(times2)` is `(5+1)*2 = 12`, while `plus1.compose(times2)` is `5*2+1 = 11`.
:::

:::qa What does `this` refer to inside a lambda, compared with inside an anonymous class?
Inside a lambda, `this` is the enclosing instance (the object whose method contains the lambda). Inside an anonymous class, `this` is the anonymous object itself.
:::

:::qa `Function<Integer,String> f = Integer::toString;` fails with "reference to toString is ambiguous". Why?
`Integer` has both a static `toString(int)` and an instance `toString()`. With an `Integer` argument both are applicable, so the compiler cannot choose. Use `i -> Integer.toString(i)` or `String::valueOf`.
:::

:::qa What does `Optional.of("x").orElse(expensive())` do differently from `orElseGet(() -> expensive())`?
`orElse` evaluates its argument **before** the call, so `expensive()` always runs, even though the Optional has a value. `orElseGet` takes a `Supplier`, which runs only if the Optional is empty.
:::
