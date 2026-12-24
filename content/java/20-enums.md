---
title: Enums
summary: A fixed set of named constants that are type-safe, can hold data and behaviour, and make switches and singletons easy.
level: beginner
---

## Why do we need this?

Before enums, people used plain numbers or strings as constants:

```java
static final int RED = 0, GREEN = 1;

static void paint(int color) { System.out.println("painting " + color); }

paint(RED);     // fine
paint(42);      // compiles too! 42 is not a color
```

```output
painting 42
```

The compiler cannot help you here, because to Java a "color" is just an `int`. Typos in strings (`"actvie"`), swapped arguments (`paint(GREEN, RED)`), and meaningless numbers all slip through and explode at runtime, or worse, silently do the wrong thing. Printing `1` in a log also tells you nothing about what it meant.

An **enum** fixes this. It says: "a `Color` can be exactly one of **these** values, and nothing else". The compiler rejects everything else, printing gives readable names, and you can attach data and behaviour to each value.

:::why
An enum is a type with a **fixed, named set of values**, so the compiler can stop invalid values and typos before your program ever runs.
:::

## The idea in plain words

Think of a **traffic light**. It can only ever be `RED`, `YELLOW` or `GREEN`. You cannot invent a fourth light on the fly. An enum is that closed list.

But enum values are smarter than plain labels. Each value is a real **object** and can carry its own data (how long to stay lit) and its own behaviour (what to do next). Under the hood the JVM creates **exactly one** object for each constant when the enum class loads, and they live for the whole program. That is why you compare them with `==`.

```text
enum Level { LOW(1), MEDIUM(5), HIGH(10) }

   Level.LOW   ──►  [ object: name="LOW",    ordinal=0, weight=1  ]
   Level.MEDIUM──►  [ object: name="MEDIUM", ordinal=1, weight=5  ]
   Level.HIGH  ──►  [ object: name="HIGH",   ordinal=2, weight=10 ]
   (only these three objects will ever exist)
```

An enum class implicitly extends `java.lang.Enum`, which gives each constant `name()`, `ordinal()`, `compareTo()`, and so on.

## How it works

### Basics

```java
enum Day { MON, TUE, WED }

Day d = Day.TUE;
System.out.println(d);                       // TUE
```

By convention constants are `UPPER_SNAKE_CASE`. The constants go **first**, separated by commas; a `;` is needed only if members follow.

### Fields, constructors and methods

```java
enum Level {
    LOW(1), MEDIUM(5), HIGH(10);          // calls the constructor for each constant

    private final int weight;
    Level(int w) { weight = w; }          // implicitly private
    int weight() { return weight; }
}

for (Level l : Level.values())
    System.out.println(l + " " + l.name() + " " + l.ordinal() + " " + l.weight());
```

```output
LOW LOW 0 1
MEDIUM MEDIUM 1 5
HIGH HIGH 2 10
```

### The built-in methods

| Method | What it does |
|---|---|
| `values()` | a new array of all constants, in declaration order |
| `valueOf("HIGH")` | the constant with exactly that name (case-sensitive) |
| `name()` | the constant's name as declared (`"HIGH"`) |
| `ordinal()` | position, starting at 0 |
| `compareTo(other)` | difference of ordinals (declaration order) |
| `toString()` | same as `name()` unless you override it |
| `getDeclaringClass()` | the enum type itself |

```java
System.out.println(Level.valueOf("HIGH") + " " + Level.LOW.compareTo(Level.HIGH));
```

```output
HIGH -2
```

### switch with enums

```java
String r = switch (level) {
    case LOW    -> "relax";
    case MEDIUM -> "watch";
    case HIGH   -> "act now";
};                                   // no default needed: all constants covered
```

Inside `case`, you write the bare constant name (`LOW`, not `Level.LOW`). A switch **expression** over an enum must cover every constant (or have a `default`), and the compiler checks it.

### Constant-specific bodies and abstract methods

Each constant can have its own method body. Declare an `abstract` method on the enum and every constant **must** implement it:

```java
enum Op {
    PLUS("+")  { int apply(int a, int b) { return a + b; } },
    TIMES("*") { int apply(int a, int b) { return a * b; } };

    final String sym;
    Op(String s) { sym = s; }
    abstract int apply(int a, int b);
}

System.out.println(Op.PLUS.apply(2, 3) + " " + Op.TIMES.apply(2, 3));
```

```output
5 6
```

This is the **Strategy pattern** with almost no ceremony: the choice of behaviour *is* the constant. It beats a big `if/else` or `switch` on a type code, because adding a new constant forces you to write its behaviour.

### Enums implementing interfaces

An enum cannot extend a class (it already extends `Enum`), but it can implement interfaces:

```java
enum Op implements java.util.function.IntBinaryOperator {
    PLUS  { public int applyAsInt(int a, int b) { return a + b; } },
    TIMES { public int applyAsInt(int a, int b) { return a * b; } }
}
```

This lets you pass enum constants wherever the interface is expected, even though the set is closed.

### EnumMap and EnumSet

These are special collections made for enums. They store data in a plain array indexed by `ordinal()`, so they are **fast and compact**.

```java
EnumMap<Level, String> em = new EnumMap<>(Level.class);
em.put(Level.HIGH, "h");
em.put(Level.LOW, "l");
System.out.println(em);

EnumSet<Level> es = EnumSet.of(Level.HIGH, Level.LOW);
System.out.println(es + " " + EnumSet.complementOf(es) + " "
    + EnumSet.allOf(Level.class) + " " + EnumSet.range(Level.LOW, Level.MEDIUM));
```

```output
{LOW=l, HIGH=h}
[LOW, HIGH] [MEDIUM] [LOW, MEDIUM, HIGH] [LOW, MEDIUM]
```

Both iterate in **declaration order**, whatever order you inserted. Use them instead of `HashMap<Level, ...>` and `HashSet<Level>` whenever the key is an enum. `EnumSet` is the modern replacement for the old "bit flags" trick.

### Enum singleton

The safest, shortest way to build a singleton (recommended by Joshua Bloch in *Effective Java*):

```java
enum Singleton {
    INSTANCE;
    int hits;
    void hit() { hits++; }
}

Singleton.INSTANCE.hit();
Singleton.INSTANCE.hit();
System.out.println(Singleton.INSTANCE.hits);
```

```output
2
```

The JVM guarantees one instance, creation is thread-safe, and (see below) neither reflection nor serialization can create a second one.

## Edge cases & gotchas

### `valueOf` throws on a bad name

```java
Level.valueOf("high");     // lowercase
```

```output
No enum constant Level.high
```

That is an `IllegalArgumentException`. `valueOf(null)` throws `NullPointerException`. For user input, write a safe lookup helper:

```java
static Optional<Level> find(String s) {
    for (Level l : values()) if (l.name().equalsIgnoreCase(s)) return Optional.of(l);
    return Optional.empty();
}

System.out.println(Level.find("high") + " " + Level.find("nope"));
```

```output
Optional[HIGH] Optional.empty
```

### Never persist `ordinal()`

```java
enum Status   { ACTIVE, BLOCKED }            // version 1
enum StatusV2 { NEW, ACTIVE, BLOCKED }       // version 2: NEW inserted at top

int stored = Status.BLOCKED.ordinal();       // saved as 1 in the database
System.out.println(StatusV2.values()[stored]);
System.out.println(StatusV2.valueOf(Status.BLOCKED.name()));
```

```output
DB value 1 read back by v2 code = ACTIVE
by name: BLOCKED
```

:::edge Surprise: blocked users become active
Inserting or reordering constants changes every ordinal, silently corrupting data you saved earlier. Store the **name** (or an explicit code you control). In JPA that means `@Enumerated(EnumType.STRING)`, never the default `ORDINAL`. We meet this again in the JPA topics.
:::

### The constructor is implicitly private; you cannot `new` or extend an enum

```java
new Color();                    // error: enum classes may not be instantiated
class Sub extends Color { }     // error: cannot inherit from final Color
public Color() { }              // error: modifier public not allowed here
```

All three are compile errors. The set of constants is closed by design.

### Compare with `==`

Each constant is a singleton, so `==` is correct, null-safe (`null == X` is just `false`) and checked at compile time (comparing two different enum types does not compile). `.equals()` also works (it is `==` internally, and `final`), but `a.equals(b)` throws NPE when `a` is null.

### `switch` on a null enum throws NPE

```java
Level lv = null;
switch (lv) { case LOW -> System.out.println("low"); default -> System.out.println("other"); }
```

```output
NPE in switch
```

Even with a `default`, a `null` selector throws `NullPointerException` (in the example it was caught and printed). Check for `null` first. (Java 21 allows `case null ->` in pattern switches.)

### Adding a constant silently breaks old-style switches

```java
enum Color { RED, GREEN, BLUE }
static String old(Color c) {
    switch (c) { case RED: return "r"; case GREEN: return "g"; }
    return "?";
}
System.out.println(old(Color.BLUE));
```

```output
?
```

A switch **statement** need not be exhaustive, so a new `BLUE` quietly falls through to `?`. A switch **expression** is checked:

```output
Main.java:4: error: the switch expression does not cover all possible input values
```

So: prefer arrow-style switch *expressions* without `default`. Adding a constant then produces a compile error at every place you must update. A `default` throwing `IllegalStateException` is the next best defence.

### Using a static field inside an enum constructor

```java
enum Color { RED, GREEN;
    static int count = 0;
    Color() { count++; }        // error!
}
```

```output
Main.java:3: error: illegal reference to static field from initializer
```

The constants are created **first**, before static fields are initialised, so `count` would not exist yet. Workarounds:

- Use a **static initializer block** *after* the constants, which runs once everything exists.
- Or put the static state in a **nested holder class**.

```java
enum Planet {
    EARTH, MARS;
    private static final Map<String, Planet> BY_NAME = new HashMap<>();
    static { for (Planet p : values()) BY_NAME.put(p.name().toLowerCase(), p); }
    static Planet of(String s) { return BY_NAME.get(s); }   // O(1) lookup helper
}
```

Constants that are compile-time constants (`static final int X = 5;`) are allowed, since they are inlined.

### Mutable enum fields are global state

```java
enum Config { INSTANCE; String url = "a"; }
Config.INSTANCE.url = "changed";
System.out.println(Config.INSTANCE.url);   // prints "changed" - for the whole JVM
```

There is only one `INSTANCE` for the entire program, so a mutable field is effectively a **global variable**: shared by every thread, hard to test, and not reset between unit tests. Keep enum fields `final` and immutable.

### `values()` returns a fresh copy every call

```java
System.out.println(Level.values() == Level.values());
```

```output
false
```

Because arrays are mutable, each call clones the internal array. Calling `values()` inside a hot loop allocates every time. Cache it (`private static final Level[] ALL = values();`) or use `EnumSet.allOf`.

### `toString()` vs `name()`

`toString()` may be overridden (for display) while `name()` is `final` and always the declared identifier.

```java
enum Day { MON, TUE;
    @Override public String toString() { return name().charAt(0) + name().substring(1).toLowerCase(); } }
System.out.println(Day.MON + " " + Day.MON.name() + " " + Day.valueOf("MON"));
```

```output
Mon MON Mon
```

`valueOf` uses `name()`, not `toString()`. Do not write logic or persistence against `toString()`.

### Serialization and reflection cannot break an enum singleton

```java
Constructor<S> c = S.class.getDeclaredConstructor(String.class, int.class);
c.setAccessible(true);
c.newInstance("X", 1);
```

```output
IllegalArgumentException: Cannot reflectively create enum objects
```

Serialization writes only the constant's **name**; reading looks up the existing constant, so `readObject` returns the same object (`true` when compared with `==`). A hand-written singleton class needs extra code (`readResolve`) to achieve this; an enum gets it free.

### Enum in HashMap vs EnumMap

Both work. `HashMap<Level, V>` calls `hashCode` (identity-based and different on each JVM run, so the iteration order may differ between runs). `EnumMap` always iterates in ordinal order, uses less memory, and is faster. Prefer `EnumMap`.

:::interview Why is an enum the best singleton?
It gives thread-safe lazy-ish initialization from the class loader, serialization safety (only the name is written), and protection from reflection attacks (the JVM forbids creating enum instances reflectively). Drawback: it cannot extend another class and it loads eagerly with the enum class.
:::

## Recap

- An enum is a type with a fixed set of named constants, each a single shared object.
- Constants can have fields, constructors (implicitly `private`), methods, abstract methods with per-constant bodies, and can implement interfaces.
- Use `values()`, `valueOf()`, `name()`, `ordinal()`, `compareTo()`; compare with `==`.
- `valueOf` throws `IllegalArgumentException` for unknown names; write a safe lookup for user input.
- Never store `ordinal()`; store the name (JPA: `@Enumerated(EnumType.STRING)`).
- Prefer arrow `switch` expressions without `default` so new constants cause compile errors; a `null` selector throws NPE.
- `EnumMap` and `EnumSet` are the fast, ordered collections for enums. A single-constant enum is the safest singleton.

## Check yourself

:::qa Why can't you do `static int count; Color() { count++; }` in an enum?
The enum constants are created first during class initialisation, before the static field is set up, so referencing it from the constructor is illegal ("illegal reference to static field from initializer"). Use a `static { ... }` block after the constants, or a nested holder class.
:::

:::qa A column stores `status.ordinal()`. A teammate inserts a new constant at the top of the enum. What happens?
Every existing stored number now maps to a different constant (e.g. old `1` = BLOCKED now reads as ACTIVE). Data is silently misinterpreted. Persist `name()` instead (in JPA, `@Enumerated(EnumType.STRING)`).
:::

:::qa What does `Level.valueOf("high")` do if the constant is `HIGH`?
It throws `IllegalArgumentException: No enum constant Level.high`. `valueOf` is case-sensitive and requires the exact name. `valueOf(null)` throws `NullPointerException`.
:::

:::qa Why is a switch expression better than a switch statement for enums?
A switch expression must be exhaustive, so adding a new constant produces a compile error wherever it is missing. A switch statement just skips unhandled constants silently.
:::

:::qa Which should you use for a map keyed by an enum, `HashMap` or `EnumMap`, and why?
`EnumMap`: it is backed by an array indexed by ordinal, so it is faster, smaller, and iterates in declaration order.
:::
