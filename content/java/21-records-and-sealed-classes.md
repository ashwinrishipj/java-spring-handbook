---
title: Records & Sealed Classes
summary: One-line immutable data classes (records) and closed class hierarchies (sealed), which together power exhaustive pattern matching.
level: intermediate
---

## Why do we need this?

You need a little class that just carries two numbers around: a point. Here is what plain Java demands:

```java
// ❌ bad: ~35 lines of ceremony for "a point has x and y"
final class Point {
    private final int x;
    private final int y;

    Point(int x, int y) { this.x = x; this.y = y; }

    int getX() { return x; }
    int getY() { return y; }

    @Override public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Point p)) return false;
        return x == p.x && y == p.y;
    }
    @Override public int hashCode() { return java.util.Objects.hash(x, y); }
    @Override public String toString() { return "Point[x=" + x + ", y=" + y + "]"; }
}
```

Every API response (DTO), every map key, every "return two values from a method" needs this. The code is boring, easy to get wrong (forgot a field in `equals`?), and drowns the one important fact: *a point is an x and a y*.

A **record** says exactly that:

```java
// ✅ good: same behaviour, one line
record Point(int x, int y) { }
```

Then there is the second half of the problem: sometimes you want a set of types to be **closed**: "a `Shape` is a circle, a rectangle or a square, and nothing else". Ordinary inheritance lets anyone add a new subclass anywhere. **Sealed classes** let you list the allowed subtypes.

:::why
Records remove the boilerplate of immutable data carriers; sealed types let you declare "these are *all* the possible kinds", so the compiler can check your `switch` is complete.
:::

## The idea in plain words

A **record** is a *transparent box of values*. You declare what is inside (the **components**), and Java builds the box: constructor, readers, equality, printing. It is *transparent* because the box exists only to carry its contents; there is no hidden internal state.

A **sealed type** is a **guest list at a party**. The host (the sealed class) writes down exactly who may come (`permits`). Nobody else can walk in. Because you know the full list, you can write code that handles every guest and the compiler can confirm you didn't forget anyone.

```text
sealed interface Shape permits Circle, Rect, Square
          |
   +------+-------+---------+
   |              |         |
record Circle  record Rect  non-sealed class Square
(final)        (final)      (open again)
```

Put them together (records for the data, sealed for the closed list) and you get **algebraic data types**, a style borrowed from functional languages: "a Shape is a Circle OR a Rect OR a Square", and a `switch` over it needs no `default`.

## How it works

### Record basics

```java
record Point(int x, int y) { }

Point p = new Point(1, 2);
System.out.println(p + " " + p.x() + " " + p.equals(new Point(1, 2)));
```

```output
Point[x=1, y=2] 1 true
```

From that single line the compiler generates:

- `private final` fields `x` and `y`,
- a **canonical constructor** `Point(int x, int y)`,
- accessors **`x()`** and **`y()`** (not `getX()`),
- `equals`, `hashCode`, `toString` built from **all** components.

The record class itself is implicitly `final` and extends `java.lang.Record`.

### Compact canonical constructor (validation)

To check or tweak values, write the constructor **without** a parameter list:

```java
record Range(int lo, int hi) {
    Range {                                     // compact form: no (int lo, int hi)
        if (lo > hi) throw new IllegalArgumentException("lo > hi: " + lo + " > " + hi);
    }
    int length() { return hi - lo; }            // custom method
    static Range of(int a, int b) {             // static factory
        return new Range(Math.min(a, b), Math.max(a, b));
    }
}

try { new Range(5, 1); } catch (IllegalArgumentException e) { System.out.println(e.getMessage()); }
System.out.println(Range.of(9, 3) + " len " + Range.of(9, 3).length());
```

```output
lo > hi: 5 > 1
Range[lo=3, hi=9] len 6
```

In a compact constructor the parameters are available as local names, and the fields are **assigned automatically at the end**. So you only validate or *normalise* the parameters.

You may also add your own methods, static methods and static fields, and you can write a full (non-compact) canonical constructor, or extra constructors that must call `this(...)`.

### Implementing interfaces, nested and local records

Records cannot extend a class, but can implement interfaces:

```java
record Circle(double r) implements Shape { }
```

They can be nested (implicitly `static`) and even declared **inside a method**, which is perfect for a throwaway "pair" in a stream pipeline:

```java
record Pair(String k, int v) {}
var ps = List.of(new Pair("a", 2), new Pair("b", 1));
System.out.println(ps.stream().sorted(Comparator.comparingInt(Pair::v)).toList());
```

```output
[Pair[k=b, v=1], Pair[k=a, v=2]]
```

### Record patterns (Java 21)

You can take a record apart directly in `instanceof` and `switch`:

```java
Object o = new Point(3, 4);
if (o instanceof Point(int x, int y)) System.out.println("x+y=" + (x + y));
```

```output
x+y=7
```

### Sealed classes and interfaces

```java
sealed interface Shape permits Circle, Rect, Square { }

record Circle(double r) implements Shape { }
record Rect(double w, double h) implements Shape { }
non-sealed class Square implements Shape { double s = 2; }
```

Each permitted subtype must declare one of three modifiers:

| Modifier | Meaning |
|---|---|
| `final` | no more subclasses (records and enums are implicitly final) |
| `sealed` | it is itself sealed, with its own `permits` list |
| `non-sealed` | opens the hierarchy again; anyone may extend it |

### Sealed + records + switch = exhaustive matching

```java
static double area(Shape s) {
    return switch (s) {
        case Circle c                  -> Math.PI * c.r() * c.r();
        case Rect(double w, double h)  -> w * h;
        case Square sq                 -> sq.s * sq.s;
    };                                  // no default needed!
}
```

```output
3.141592653589793 6.0 4.0
```

(for `new Circle(1)`, `new Rect(2, 3)` and a default `Square`). Because `Shape` is sealed, the compiler *knows* these three cases cover everything. If a fourth shape is added later, this `switch` stops compiling until you handle it. That is a feature: the compiler finds every place you forgot.

If the `permits` list is in the same file as the sealed type, you may omit `permits` entirely and the compiler infers it.

## Edge cases & gotchas

### Records are only *shallowly* immutable

The fields are `final`, but if a component is a mutable object (a `List`, an array), its **contents** can still change:

```java
record Leaky(String name, List<String> members) { }

List<String> src = new ArrayList<>(List.of("a"));
Leaky l = new Leaky("x", src);
l.members().add("b");
src.add("c");
System.out.println(l);
```

```output
Leaky[name=x, members=[a, b, c]]
```

Two leaks: the caller's `src` is *shared*, and `members()` hands out the real list. Fix with a **defensive copy** in the compact constructor:

```java
record Team(String name, List<String> members) {
    Team { members = List.copyOf(members); }     // immutable copy (also rejects nulls)
}

Team t = new Team("t", src);
src.add("d");                                   // does not affect t
System.out.println(t);
try { t.members().add("z"); } catch (UnsupportedOperationException e) { System.out.println("UOE"); }
```

```output
Team[name=t, members=[a, b, c]]
UOE
```

### The accessor is `name()`, not `getName()`

Records follow the "component name" convention, not JavaBeans. This matters for libraries that look for `getX()`:

- **Jackson** (2.12+) and Spring MVC handle records correctly.
- Old tools, JSP/EL expressions, and some template/mapping libraries expect `getX()` and will not find the property.
- **JPA/Hibernate** need a no-arg constructor, non-final class and mutable fields, so a record **cannot be an `@Entity`**. It works well as a **DTO** or a query projection (`select new ...`) result.

### You cannot extend, be extended, or add instance fields

```java
class Q extends P { }              // error: cannot inherit from final P
record P(int x) { int y; }         // error: field declaration must be static
record P(int x) extends B { }      // error: '{' expected  (no extends clause at all)
```

```output
Main.java:2: error: cannot inherit from final P
Main.java:1: error: field declaration must be static
  (consider replacing field with record component)
```

All state must be a component. Static fields and static methods are fine.

### No setters, no `p.x = 5`

```output
Main.java:2: error: x has private access in P
```

The field is private and final. To "change" a record you create a new one: `new Point(p.x() + 1, p.y())`. Some people write `withX(int x)` methods for this.

### Compact constructor rules

Do **not** assign the fields in a compact constructor; the compiler does it for you.

```java
record P(int x) { P { this.x = x; } }
```

```output
Main.java:1: error: cannot assign a value to final variable x
```

But you *can* reassign the **parameters**, which is how normalisation works:

```java
record Name(String value) {
    Name { value = value.trim(); }
}
System.out.println(new Name("  bob ").value() + "|");
```

```output
bob|
```

If you write the *explicit* canonical constructor `P(int x) { }` and forget to assign, you get `variable x might not have been initialized`. A canonical constructor must be at least as accessible as the record.

### You can override accessors (carefully)

```java
record P(int x) { public int x() { return 99; } }
System.out.println(new P(1).x());      // 99, but toString/equals still use the field (1)
```

Allowed, but confusing: `equals`, `hashCode` and `toString` use the **fields**, not your accessor. An accessor should return the component as stored.

### `equals` uses every component, with surprises for arrays and doubles

```java
record Arr(int[] data) { }
System.out.println(new Arr(new int[]{1}).equals(new Arr(new int[]{1})));
int[] shared = {1};
System.out.println(new Arr(shared).equals(new Arr(shared)));
System.out.println(new Arr(new int[]{1}));
```

```output
false
true
Arr[data=[I@30dae81]
```

Array components are compared by **reference** (and print as `[I@hash`). Prefer a `List<Integer>`, or override `equals`/`hashCode`/`toString` with `Arrays.equals`. Floating point components compare like `Double.compare`:

```java
record Prices(double p) { }
System.out.println(new Prices(Double.NaN).equals(new Prices(Double.NaN)) + " "
    + new Prices(0.0).equals(new Prices(-0.0)));
```

```output
true false
```

So `NaN` equals `NaN` here (unlike `==`), and `0.0` differs from `-0.0`.

### Null components are allowed

```java
record Opt(String s, Integer n) { }
System.out.println(new Opt(null, null) + " " + new Opt(null, null).equals(new Opt(null, null)));
```

```output
Opt[s=null, n=null] true
```

Records do not reject nulls. Add `Objects.requireNonNull(s, "s")` in the compact constructor if `null` makes no sense.

### Serialization of records

A record can `implements Serializable`, and deserialization is safer than for normal classes: it calls the **canonical constructor** (so your validation runs) instead of bypassing constructors. `serialVersionUID` defaults to 0 and custom `writeObject`/`readObject` methods are ignored.

```output
ctor runs on deserialize, x=1
ctor runs on deserialize, x=1
P[x=1]
```

(The first line is from `new P(1)`, the second from `readObject`.)

### Sealed rules

```java
sealed interface S permits A { }
class A implements S { }               // error
```

```output
Main.java:2: error: sealed, non-sealed or final modifiers expected
```

- Every permitted subtype must be `final`, `sealed` or `non-sealed` (records are implicitly final).
- A class not in `permits` cannot extend the sealed type:

```output
Main.java:3: error: class is not allowed to extend sealed class: S (as it is not listed in its 'permits' clause)
```

- Permitted subclasses must be in the **same module** (or, with no module, the **same package**), and must directly extend/implement the sealed type.

### A new permitted subtype breaks old switches (on purpose)

```java
sealed interface S permits A, B { }
static String f(S s) { return switch (s) { case A a -> "a"; }; }   // forgot B
```

```output
Main.java:4: error: the switch expression does not cover all possible input values
```

So: *don't add a `default`* to a switch over a sealed type. A `default` would swallow new subtypes silently and hide this helpful error.

### Record inside an interface

```java
interface Holder { record Inner(int v) { } }
System.out.println(new Holder.Inner(3));
```

```output
Inner[v=3]
```

Members of an interface are implicitly `public static`, which fits nicely: the interface acts as a namespace for its related data types (e.g. `Result.Ok` and `Result.Err`).

:::interview Record vs Lombok `@Value`?
Records are built into the language, are final, extend `Record`, and have transparent semantics (all components in `equals`). Lombok's `@Value` is a library annotation processor that works on older Java versions and offers extras (builders, `@With`), but is not a language feature. Records are the default choice on Java 16+.
:::

## Recap

- A **record** (`record Point(int x, int y) {}`) is a final, shallowly immutable data carrier with generated constructor, accessors (`x()`), `equals`, `hashCode` and `toString`.
- Validate or normalise in a **compact canonical constructor**; never assign fields there. Defensive-copy mutable components (`List.copyOf`).
- Records cannot extend classes or add instance fields; they can implement interfaces and hold static members and extra methods.
- Not for JPA entities; great for DTOs, projections, map keys and multiple return values.
- **Sealed** types list their allowed subtypes with `permits`; each subtype must be `final`, `sealed` or `non-sealed`.
- Sealed + records + pattern-matching `switch` gives exhaustive checks without `default`, and new subtypes show up as compile errors.

## Check yourself

:::qa Is a record with a `List<String>` component immutable?
Only shallowly. The reference can't change, but the list contents can (through `members()` or through the original list passed in). Copy with `List.copyOf` in the compact constructor to make it truly immutable.
:::

:::qa What is wrong with `record P(int x) { P { this.x = x; } }`?
In a compact canonical constructor the fields are assigned automatically at the end; assigning `this.x` yourself is a compile error ("cannot assign a value to final variable x"). To change a value, reassign the *parameter*: `x = Math.abs(x);`.
:::

:::qa What does `new Arr(new int[]{1}).equals(new Arr(new int[]{1}))` return for `record Arr(int[] data)`?
`false`. Record `equals` compares each component with its own `equals`, and arrays use reference equality. Use a `List` or override `equals`.
:::

:::qa Why shouldn't you add a `default` branch to a `switch` over a sealed interface?
Without `default`, the compiler checks that every permitted subtype is handled, so adding a new subtype produces a compile error at every switch you must update. A `default` hides that check.
:::

:::qa Why can't a record be a JPA `@Entity`?
Entities need a no-arg constructor, non-final class (for lazy proxies) and mutable fields. Records are final, have only a canonical constructor and immutable fields. Use them as DTOs/projections instead.
:::
