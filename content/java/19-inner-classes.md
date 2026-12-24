---
title: Inner & Nested Classes
summary: Classes inside classes - static nested, inner, local and anonymous - plus the hidden outer reference that causes memory leaks.
level: intermediate
---

## Why do we need this?

Suppose you write a `LinkedList` class. It needs a small helper class `Node` to hold each element. Nobody outside the list should ever use `Node`. If you put `Node` in its own file as a public top-level class, you pollute your project with a class that makes no sense alone:

```java
// ❌ bad: Node.java sits next to everything else, visible to the whole package
class Node { Object value; Node next; }
class MyLinkedList { Node head; }
```

Other situations feel the same:

- A button needs a *tiny* piece of code to run when clicked. Creating a whole named class file for one `println` is heavy.
- A `Pizza` object with ten optional fields needs a `Builder` helper that is only meaningful together with `Pizza`.
- A helper class needs to read the **private** fields of its owner without making them public.

**Nested classes** solve this. You declare a class *inside* another class, so it lives close to the code that uses it, can be hidden (`private`), and (in some forms) can reach the outer class's private members.

:::why
Nested classes let you keep a helper class **next to** the only code that needs it, hide it from the rest of the world, and let it see the owner's private details.
:::

## The idea in plain words

Think of a **house** with rooms. The house is the outer class. A **room** that belongs to the house (a bedroom) is an inner class: it makes no sense without the house, and anyone in the room can walk to the house's kitchen (read its private fields). 

There are four kinds:

```text
class Outer {
    static class StaticNested { }      // 1. like a separate shed in the garden
    class Inner { }                    // 2. a room *inside* the house (needs a house)
    void method() {
        class Local { }                // 3. a temporary room built for one job
        new Runnable() { ... };        // 4. a one-time, nameless room
    }
}
```

| Kind | Needs an outer **object**? | Where declared | Typical use |
|---|---|---|---|
| Static nested | No | in class body, `static` | Builder, `Map.Entry`, helper types |
| Inner (member) | **Yes** | in class body | Iterators, event handlers tied to an instance |
| Local | Yes (if in instance method) | inside a method | One-off helper inside a method |
| Anonymous | Yes (if in instance method) | inline `new Type() { ... }` | One-shot callbacks, quick overrides |

The big difference: a **static nested** class is basically a normal class that happens to live inside another one. The other three carry a **hidden reference to the outer object**. Much of the trouble (and the edge cases) comes from that hidden reference.

## How it works

### 1. Static nested class

```java
public class Main {
    private static int counter = 0;

    static class Nested {
        void hi() { System.out.println("static nested, counter=" + counter); }
    }

    public static void main(String[] args) {
        new Nested().hi();                       // from inside Main
        // new Main.Nested() from outside
    }
}
```

```output
static nested, counter=0
```

It can read the outer class's **static** members (even private ones), but it has no outer *object*, so it cannot touch instance fields. You create it with `new Outer.Nested()`.

A classic JDK example is `Map.Entry` (a nested interface inside `Map`), which you use every time you loop over a map:

```java
Map<String, Integer> m = new HashMap<>(Map.of("a", 1));
for (Map.Entry<String, Integer> e : m.entrySet())
    System.out.println(e.getKey() + "=" + e.getValue());
```

```output
a=1
```

### 2. Inner (member) class

No `static` keyword. Every `Inner` object belongs to **one** `Outer` object.

```java
public class Main {
    private int x = 10;

    class Inner {
        int x = 20;
        void show(int x) {
            System.out.println(x + " " + this.x + " " + Main.this.x);
        }
    }

    public static void main(String[] args) {
        Main outer = new Main();
        Main.Inner in = outer.new Inner();    // outer.new Inner() - weird but real
        in.show(30);
    }
}
```

```output
30 20 10
```

Key syntax:

- **Create:** `outer.new Inner()`. From inside an instance method of `Outer`, plain `new Inner()` works because `this` is the outer.
- **Three `x` values:** the parameter `x` (30), the inner's field `this.x` (20), and the outer's field `Outer.this.x` (10). `Outer.this` is how you name the enclosing object when a name is shadowed.

### 3. Local class

Declared inside a method, visible only there. It can use the method's local variables if they are **effectively final** (never reassigned).

```java
void local() {
    int base = 5;
    class Adder {
        int add(int n) { return n + base + x; }   // base: local; x: outer field
    }
    System.out.println(new Adder().add(1));
}
```

```output
17
```

(`1 + 5 + 10` with `x = 10`.)

### 4. Anonymous class

A class with no name, declared and created in one expression. It either extends a class or implements an interface.

```java
Runnable anon = new Runnable() {
    int calls = 0;
    { System.out.println("anonymous initializer block"); }
    public void run() { calls++; System.out.println("calls=" + calls); }
};
anon.run();
```

```output
anonymous initializer block
calls=1
```

An anonymous class **cannot declare a constructor** (it has no name to give one), but it can have an **initializer block** `{ ... }`, and it passes constructor arguments to its parent: `new Shape("square") { ... }`.

Since Java 8, if the interface has only one abstract method, a **lambda** is shorter: `Runnable r = () -> System.out.println("hi");`. Use an anonymous class only when you need state, several methods, or to extend a class.

### Builder as a static nested class

The classic real-world use. The `Builder` needs access to `Pizza`'s private constructor, and it makes no sense without `Pizza`.

```java
static class Pizza {
    private final String size;
    private final List<String> toppings;
    private Pizza(Builder b) { size = b.size; toppings = b.toppings; }

    static class Builder {
        private String size = "M";
        private final List<String> toppings = new ArrayList<>();
        Builder size(String s)      { size = s; return this; }
        Builder topping(String t)   { toppings.add(t); return this; }
        Pizza build()               { return new Pizza(this); }
    }
    public String toString() { return size + " " + toppings; }
}

System.out.println(new Pizza.Builder().size("L").topping("corn").topping("olive").build());
```

```output
L [corn, olive]
```

### Where do the class files go?

Each nested class becomes its own `.class` file with a `$` in the name:

```output
Main.class            Main$Inner.class        Main$Nested.class
Main$Pizza.class      Main$Pizza$Builder.class
Main$1.class          Main$1Adder.class       (anonymous = number, local = number + name)
```

This matters when you read stack traces, use reflection, or look in a jar.

## Edge cases & gotchas

### The hidden reference and the memory leak

Every inner, local (in an instance method) and anonymous class holds a secret field, `this$0`, pointing at the outer object. As long as the inner object is alive, **the outer object cannot be garbage collected**.

```java
public class Main {
    static final List<Runnable> REGISTRY = new ArrayList<>();   // lives forever

    static class BigScreen {
        private final byte[] pixels = new byte[10_000_000];     // ~10 MB
        void register() {
            REGISTRY.add(new Runnable() {
                public void run() { System.out.println(pixels.length); }
            });
        }
    }
    public static void main(String[] a) {
        try { for (int i = 0; i < 100; i++) new BigScreen().register(); }
        catch (OutOfMemoryError e) { System.out.println("OOM after " + REGISTRY.size() + " screens"); }
    }
}
```

Run with `java -Xmx64m Main`:

```output
OOM after 6 screens
```

Every `BigScreen` we "threw away" is still reachable through its listener's hidden `this$0`, so its 10 MB array stays in memory. `javap -p` on the anonymous class shows the culprit:

```output
class Main$BigScreen$1 implements java.lang.Runnable {
  final Main$BigScreen this$0;
  ...
```

This is the classic leak in Android (a handler/listener outliving an Activity), in GUI code, and in any "register a listener on a static/long-lived object" design.

:::warn Fixes
- Make the callback a **static nested class** or a **non-capturing lambda** (a lambda only captures `this` if its body actually uses it).
- **Unregister** listeners when the owner is done (`removeListener`).
- Use `WeakReference` for caches/listeners that should not keep owners alive.
:::

:::note Newer compilers are smarter
Since JDK 18, `javac` omits `this$0` when the inner class never *uses* the outer instance (and is not serializable). So the leak only bites when the inner class really touches outer state, as above. Don't rely on this: older code and other compilers still keep the field.
:::

### Creating an inner class from a static context

```java
public class Main {
    class Inner { }
    public static void main(String[] args) {
        Inner i = new Inner();
    }
}
```

```output
Main.java:4: error: non-static variable this cannot be referenced from a static context
        Inner i = new Inner();
                  ^
```

`main` is static, so there is no `Main` object to attach the `Inner` to. Either make `Inner` `static`, or create the outer first: `new Main().new Inner()`.

A static nested class touching an outer **instance** field gets a similar error: `non-static variable x cannot be referenced from a static context`.

### Shadowing: `this` vs `Outer.this`

Inside an inner class, a plain name finds the *closest* declaration (parameter, then inner field, then outer field). To reach a shadowed outer field, write `Outer.this.x`. We saw this above: `30 20 10`. In an inner class `this` refers to the inner object, not the outer one.

### Captured variables must be effectively final

```java
int n = 0;
Runnable r = new Runnable() { public void run() { System.out.println(n); } };
n = 2;
```

```output
Main.java:4: error: local variables referenced from an inner class must be final or effectively final
```

Lambdas give the same error with the words "from a lambda expression". Why? The inner object may live on after the method ends, so it gets a **copy** of the variable. If the original could change, the copy would silently go stale. Java refuses to allow that confusion.

**Workaround** when you truly need a counter: wrap it in a one-element array or an `AtomicInteger` (a reference that never changes, while its contents do):

```java
int[] count = {0};
Runnable r = () -> count[0]++;
r.run(); r.run();
System.out.println(count[0]);
```

```output
2
```

Prefer `AtomicInteger` if threads are involved; the array is not thread-safe.

### Anonymous `this` vs lambda `this`

```java
void thisDemo() {
    Runnable l = () -> System.out.println("lambda this = " + this.getClass().getSimpleName());
    Runnable a = new Runnable() {
        public void run() { System.out.println("anon this = " + this.getClass().getName()); }
    };
    l.run(); a.run();
}
```

```output
lambda this = Main
anon this = Main$3
```

In a **lambda**, `this` is the surrounding object. In an **anonymous class**, `this` is the anonymous object itself (the class named `Main$3`). That also means a lambda cannot have its own fields, and variable names in a lambda cannot shadow locals, while an anonymous class can.

### Double-brace initialization is an anti-pattern

```java
List<String> dbl = new ArrayList<>() {{ add("a"); add("b"); }};
System.out.println(dbl + " " + dbl.getClass().getName() + " "
    + (dbl.getClass() == ArrayList.class));
```

```output
[a, b] Main$2 false
```

It looks neat: outer braces create an **anonymous subclass** of `ArrayList`, inner braces are its **initializer block**. But the cost is real:

- An **extra class** file per use, loaded at runtime.
- The list silently holds a hidden `this$0` reference to the enclosing object (leak risk again, and serialization trouble).
- `getClass()` is no longer `ArrayList`, which can break `equals` implementations that use `getClass()` and frameworks (JSON/Gson/Jackson).

Use `List.of("a", "b")` (immutable) or `new ArrayList<>(List.of("a", "b"))`.

### Inner classes and serialization

```java
class Inner implements Serializable { ... }   // inner class of non-serializable Main
out.writeObject(new Main().new Inner());
```

```output
NotSerializableException: Main
```

Serializing an inner object also serializes its hidden outer reference, so the *outer* must be `Serializable` too. The synthetic fields' layout depends on the compiler, so it is fragile across versions. Prefer static nested classes for anything serialized.

### Access to each other's private members (nestmates)

```java
public class Main {
    private int secret = 42;
    class Inner {
        private int hidden = 7;
        int peek() { return secret; }               // inner reads outer private
    }
    int outerPeek(Inner i) { return i.hidden; }     // outer reads inner private
}
```

```output
42 7
```

Outer and nested classes may read each other's `private` members. Before Java 11 the compiler secretly generated *synthetic accessor methods* (`access$000`) to make this work at the bytecode level. Since Java 11, classes in the same **nest** (`NestHost: class Main` in `javap -v`) get direct private access, no accessors needed.

### Static members in inner classes

Before Java 16, an inner (non-static) class could not declare static members except constants. Since Java 16 it can:

```java
class Inner {
    static int created = 0;        // allowed in Java 16+
    Inner() { created++; }
}
```

Static members belong to the *class*, shared by all outer instances (not one per outer object).

### Extending an inner class

An inner class constructor needs an outer instance. A subclass in a different place must supply it using `outerRef.super()`:

```java
class Sub extends Main.Inner {
    Sub(Main m) { m.super(); }      // pass the outer instance to the parent's constructor
}
```

It is rare, but it shows that "who is my outer object?" is part of the object's identity.

### Nested interfaces and enums are implicitly static

```java
class Main {
    interface Callback { void call(); }   // implicitly static
    enum Color { RED }                    // implicitly static
    record Pair(int a, int b) { }         // implicitly static (Java 16+)
}
```

They never capture an outer instance, so you always reference them as `Main.Callback` without any outer object.

:::interview What is the difference between static nested and inner classes?
A static nested class does not hold a reference to an outer instance and can only use outer *static* members directly. An inner class is tied to an outer instance (created via `outer.new Inner()`), holds a hidden reference to it, and can use all outer members, which can cause memory leaks when the inner object outlives the outer one.
:::

:::tip Default to `static`
Make a nested class `static` unless it genuinely needs the outer instance. You get no hidden reference, no leaks, easier testing and cheaper objects.
:::

## Recap

- Nested classes keep helper types **close to** (and hidden behind) their owner.
- Four kinds: **static nested**, **inner**, **local**, **anonymous**. Only static nested has no outer instance.
- `outer.new Inner()` creates an inner object; `Outer.this.x` reaches the outer field; `Outer$Inner.class` is the file name.
- Inner/local/anonymous classes carry a hidden `this$0`, which can keep the outer object alive (memory leak).
- Captured local variables must be **effectively final**; use an `AtomicInteger` or a one-element array to work around it.
- A lambda's `this` is the enclosing object; an anonymous class's `this` is itself. Prefer lambdas for single-method interfaces.
- Avoid double-brace initialization. Nested enums, interfaces and records are always static.

## Check yourself

:::qa Why does `new Inner()` inside `static void main` fail when `Inner` is a non-static inner class?
An inner class instance needs an enclosing object, and a static method has no `this`. Error: "non-static variable this cannot be referenced from a static context". Fix: make `Inner` static, or write `new Outer().new Inner()`.
:::

:::qa An inner class has field `x`, the outer class also has `x`. How do you print the outer one from an inner method?
`Outer.this.x`. A plain `x` finds the inner field (or a local/parameter named `x`), and `this.x` is the inner field.
:::

:::qa Why can an anonymous class not have a constructor, and how do you initialise it?
A constructor must have the class's name, and an anonymous class has none. Use an instance initializer block `{ ... }`, and pass arguments to the *parent's* constructor in `new Parent(args) { ... }`.
:::

:::qa What does `this` print inside a lambda in an instance method versus inside an anonymous class in the same method?
In a lambda, `this` is the enclosing object (e.g. `Main`). In an anonymous class, `this` is the anonymous object itself (class name like `Main$1`).
:::

:::qa A long-lived static list holds an anonymous `Runnable` created inside an Activity-like object. What goes wrong?
The anonymous class holds a hidden `this$0` reference to the creator, so that object (and everything it references) can never be garbage collected while the list holds the runnable. This is a memory leak. Use a static nested class or non-capturing lambda, and unregister the listener when done.
:::
