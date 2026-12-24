---
title: The static Keyword
summary: Shared data and helper methods that belong to the class, not to any object, plus class loading, hiding, and the traps around static.
level: beginner
---

## Why do we need this?

Say you have a `Student` class and you want every student to know the college name, and you want to count how many students have been created. Where do you store them?

```java
class Student {
    String name;
    String college = "ABC College";   // ❌ every object gets its OWN copy
    int count;                        // ❌ each student counts only itself (always 1)
}
```

With 10,000 students, "ABC College" is stored 10,000 times, and changing the college name means updating 10,000 objects. A `count` field inside each object is useless because each object has its own count.

There is a second problem. A function like `Math.max(a, b)` needs no data from any object. Forcing you to write `new Math().max(a, b)` would be silly: you would create an object just to throw it away.

The `static` keyword solves both: it says "this member belongs to the **class itself**, not to any particular object". There is exactly one copy, shared by everyone, and you can use it without creating an object.

:::why
`static` gives you data shared by all objects and helper methods that need no object, with exactly one copy living on the class.
:::

## The idea in plain words

Picture a classroom. Every student has their own notebook (instance fields). But there is also **one whiteboard on the wall** that everyone shares (static field). If someone writes on the whiteboard, all students see the change. And there is a **wall clock** you can read without asking any student (static method).

- **Instance member** (no `static`): one copy per object. Needs an object to use.
- **Static member**: one copy per class. Use it through the class name: `Student.college`.

When does the whiteboard appear? When the class is first *loaded* by the JVM (the first time your program really needs it), not when you create your first student. And it is set up only once.

A static method has no "current object". That is why it cannot use `this` or touch instance fields directly: *which* object would it mean? This single idea explains almost every static compile error.

## How it works

### Static variables

```java
public class Student {
    static String college = "ABC College";   // one copy, shared
    static int count = 0;
    String name;

    Student(String n) { name = n; count++; }   // every new student bumps the counter
    void show() { System.out.println(name + " @ " + college); }
}
```

```java
Student a = new Student("A"), b = new Student("B");
a.college = "XYZ";          // change via one object...
b.show();                   // ...everyone sees it
System.out.println(Student.count);
```

```output
B @ XYZ
2
```

Always write `Student.college` (class name), not `a.college`. The compiler allows both, but the first is honest about what is happening.

### Static methods

```java
static int getCount() { return count; }

System.out.println(Student.getCount());   // no object needed
```

Static methods are perfect for utilities (`Math.sqrt`, `Integer.parseInt`, `Collections.sort`) and for factory methods (`LocalDate.of(...)`). They can use only static members and their own parameters/locals.

### Static blocks

A block that runs **once** when the class is loaded. Use it for setup that needs more than one line.

```java
class Config {
    static final Map<String, String> DEFAULTS = new HashMap<>();
    static {
        DEFAULTS.put("mode", "fast");
        DEFAULTS.put("retries", "3");
    }
}
```

### Static imports

Lets you use static members without the class name:

```java
import static java.lang.Math.*;
import static java.lang.System.out;

out.println(max(3, 7) + " " + PI);
```

```output
7 3.141592653589793
```

Handy but easy to overuse: with too many static imports, readers cannot tell where `max` comes from.

### Static nested classes (preview)

A class declared `static` *inside* another class does not need an outer object. It is just a neighbour class that is namespaced inside the other. The *Inner classes* topic covers this in full.

```java
class Outer {
    static class Helper { }       // new Outer.Helper() works with no Outer object
}
```

### Static members in interfaces

Interfaces can have static methods (since Java 8). They are called through the interface name and are **not** inherited by implementing classes.

```java
interface Util { static int twice(int x) { return x * 2; } }
System.out.println(Util.twice(4));
```

```output
8
```

### Why `main` is static

```java
public static void main(String[] args)
```

When you run `java Student`, no object exists yet. The JVM needs an entry point it can call *without* first creating an instance (it would not know which constructor to use or what arguments to pass). A static method can be called on the class alone, so `main` is static.

## Edge cases & gotchas

### 1. Static methods cannot use instance members or `this`

```java
public class Err {
    int inst = 5;
    void im() { }
    static void sm() {
        System.out.println(inst);     // ❌
        im();                         // ❌
        System.out.println(this);     // ❌
    }
}
```

```output
Err.java:4: error: non-static variable inst cannot be referenced from a static context
Err.java:4: error: non-static method im() cannot be referenced from a static context
Err.java:4: error: non-static variable this cannot be referenced from a static context
```

A static method has no current object, so `inst`, `im()` and `this` have no meaning. To use them, create an object inside: `new Err().inst`. The reverse is fine: instance methods can use static members freely, because the class is always there.

### 2. Static members through an instance, and through `null`

```java
Student n = null;
System.out.println(n.college);   // not a NullPointerException!
```

```output
XYZ
```

The compiler turns `n.college` into `Student.college` using the *declared type* of `n`. The variable is never dereferenced, so `null` does not matter. The same happens with static methods: `n.util()` runs fine. It compiles, but it is misleading, and IDEs warn about it.

### 3. Changing a static variable via one object changes it for all

We saw it above: `a.college = "XYZ"` affected `b`. Think of `a.college` as just another way to write `Student.college`. Because of this, many teams ban access via instances.

### 4. Static methods are hidden, NOT overridden

```java
static class Parent {
    static void hi()  { System.out.println("Parent.hi"); }
    void inst()       { System.out.println("Parent.inst"); }
}
static class Child extends Parent {
    static void hi()  { System.out.println("Child.hi"); }
    @Override void inst() { System.out.println("Child.inst"); }
}

Parent p = new Child();
p.hi();  p.inst();  Child.hi();  Parent.hi();
```

```output
Parent.hi
Child.inst
Child.hi
Parent.hi
```

`p.inst()` is *overridden*: the real object (`Child`) decides. `p.hi()` is *hidden*: it was decided at compile time by the declared type (`Parent`), because static methods belong to classes, not objects. Adding `@Override` to a static method is a compile error, which is a handy way to catch the confusion.

### 5. Same static field, accessed via an instance and via the class

```java
public class Pt {
    private static int v = 0;
    static void test() { v += 10; System.out.println(v); }
    public static void main(String[] a) {
        Pt p = new Pt();
        p.test();     // via an instance
        Pt.test();    // via the class
        Pt q = null;
        q.test();     // via a null reference
    }
}
```

```output
10
20
30
```

All three calls hit the same single method and the same single `v`. There is no per-object copy, so the value just keeps going up: 10, then 20, then 30.

### 6. Class initialization is lazy and happens once

A class's static blocks and static field initializers run the *first time the class is actually used* (a `new`, a static method call, or reading a non-constant static field), not at program start.

```java
static class Lazy {
    static { System.out.println("Lazy loaded"); }
    static final int CONST = 5;
    static int nonConst = 6;
}

System.out.println("start");
System.out.println(Lazy.CONST);
System.out.println("after const");
Class<?> c = Lazy.class;
System.out.println("class literal, no init");
System.out.println(Lazy.nonConst);
System.out.println(Lazy.nonConst);
```

```output
start
5
after const
class literal, no init
Lazy loaded
6
6
```

Three surprises. Reading the *compile-time constant* `CONST` does not trigger loading (the value was copied into the caller, see edge 9). Writing `Lazy.class` does not initialize either. The static block ran only at the first real use, and only once (the second read did not print it again).

### 7. Exceptions in static blocks: `ExceptionInInitializerError` then `NoClassDefFoundError`

```java
static class Bad {
    static int x = 1 / Integer.parseInt("0");
    static void m() { }
}

try { Bad.m(); } catch (Throwable t) { System.out.println(t + " / cause " + t.getCause()); }
try { Bad.m(); } catch (Throwable t) { System.out.println(t); }
```

```output
java.lang.ExceptionInInitializerError / cause java.lang.ArithmeticException: / by zero
java.lang.NoClassDefFoundError: Could not initialize class Init$Bad
```

If static initialization throws, the first use gets `ExceptionInInitializerError` (wrapping the real cause). The class is then marked **broken for the rest of the JVM's life**: every later use throws `NoClassDefFoundError`, which confuses people because the class file is clearly there. When you see that error in logs, search for the *first* failure, the `ExceptionInInitializerError` earlier on.

### 8. Static fields live as long as the class: memory leaks

```java
class Cache {
    static final List<byte[]> ALL = new ArrayList<>();   // never cleaned!
    static void remember(byte[] data) { ALL.add(data); }
}
```

Static fields are reachable from the class, which normally lives as long as the application, so everything they point to is *never* garbage collected. A static `List` or `Map` that only grows is a classic memory leak. Prefer bounded caches (size limit, expiry), remove entries when finished, or avoid static collections entirely.

### 9. `static final` constants are inlined at compile time

```java
public class Lib { public static final String NAME = "v1-"; public static final int N = 1; }
public class Inl {
    public static void main(String[] a) { System.out.println(Lib.NAME + Lib.N); }
}
```

Compile both, run: `v1-1`. Now change `Lib` to `"v2-"` and `2`, recompile **only** `Lib`, and run `Inl` again:

```output
v1-1
v1-1
```

The compiler pasted the constant values straight into `Inl`'s bytecode, so `Inl` never looks at `Lib` again. You must recompile everything that uses a changed constant. Build tools do this for you, but it bites when you patch one class file or one jar. Only compile-time constants (primitives and `String` literals marked `static final`) get inlined; `static final List<...>` or `static final int X = compute();` do not.

### 10. Static and thread-safety

```java
static int c = 0;
// four threads each do: for (int j = 0; j < 100000; j++) c++;
System.out.println(c);
```

```output
114143
```

We expected 400,000. The result is random and almost always smaller. A static variable is shared by *all* threads, and `c++` is three steps (read, add, write) that threads can interleave. Static state is "global state", so guard it with `synchronized`, `AtomicInteger`, or better, avoid shared mutable statics. The concurrency chapter explains this properly.

### 11. `main` must be static, and the static block trick is dead

Before Java 7 you could write a program with only a `static { ... }` block and no `main`, and it would print and then complain. Today the JVM checks for `main` *before* running static init:

```output
Error: Main method not found in class Main2, please define the main method as:
   public static void main(String[] args)
```

The static block is never run, so the old interview trick no longer works.

### 12. Static inside inner (non-static nested) classes

```java
public class Inner {
    class In { static int c = 5; static void m() { System.out.println("static in inner"); } }
}
```

Before Java 16 this was a compile error ("Illegal static declaration in inner class"). From Java 16 on it compiles. Still, a non-static inner class carries a hidden reference to its outer object, so mixing statics into it is rarely a good idea.

:::interview Common interview question
"Can we override a static method?" No. You can *hide* it by declaring one with the same signature in a subclass; which one runs depends on the reference type at compile time, not the object.
:::

## Recap

- `static` means "belongs to the class, one shared copy". Non-static means "one copy per object".
- Access static members through the class name: `Student.college`, `Math.max(...)`.
- Static methods have no `this`, so they cannot touch instance fields or methods directly.
- Static methods are hidden, not overridden; static fields are shared by every instance (and by every thread).
- Static initializers run lazily, once, when the class is first really used. If they throw, the class is unusable afterwards (`NoClassDefFoundError`).
- `static final` primitives/Strings are inlined by the compiler; recompile dependants when they change.
- Static collections can leak memory; static mutable state is not thread-safe.
- `main` is static because the JVM must start the program before any object exists.

## Check yourself

:::qa What does `n.college` print when `Student n = null;` and `college` is static?
It prints the college value and does not throw. The compiler resolves a static member by the declared type (`Student`), so the null reference is never used.
:::

:::qa `Parent p = new Child();` and both classes have a static `hi()`. Which one does `p.hi()` run, and why?
`Parent.hi()`. Static methods are bound at compile time using the declared type of the variable, so there is no overriding, only hiding.
:::

:::qa Why does `static void f() { System.out.println(this); }` not compile?
A static method runs without any object, so there is no `this` to refer to.
:::

:::qa A static block throws an exception. What do you see on the first use of the class, and on the second?
First use: `ExceptionInInitializerError` (with the real exception as its cause). Second and later uses: `NoClassDefFoundError: Could not initialize class ...`.
:::

:::qa You change a `public static final int MAX = 10;` to `20` in class A and recompile only A. Class B uses `A.MAX`. What does B see?
Still `10`, because the compiler copied the constant value into B at compile time. B has to be recompiled too.
:::
