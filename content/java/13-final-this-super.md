---
title: final, this & super
summary: Three small keywords with big jobs - lock things down with final, point at the current object with this, and reach the parent with super.
level: beginner
---

## Why do we need this?

Three small problems keep showing up in every Java program.

**Problem 1: things change when they should not.** You write `double PI = 3.14159;`. Somewhere, deep in a 5,000-line program, a teammate writes `PI = 3;`. Your area calculations are now wrong and nothing warns you. The same happens to classes: someone extends your carefully designed `String`-like class and breaks its rules by overriding a method.

**Problem 2: name clashes.** A constructor takes a parameter `name` and the class also has a field `name`. Which one does `name = name;` mean?

**Problem 3: a child class wants to reuse the parent.** `Dog` overrides `sound()`, but it still wants to run the parent's `sound()` first and then add "woof". How does it reach the version it just replaced?

Java has one keyword for each:

- `final` says "this will not change".
- `this` says "the current object".
- `super` says "the parent part of this object".

:::why
`final` protects things from being changed, `this` lets an object talk about itself, and `super` lets a child reach into its parent: together they give you control and clarity inside classes.
:::

## The idea in plain words

**`final`** is a "do not touch" sign. Stick it on a variable and it can be assigned only once. Stick it on a method and children cannot override it. Stick it on a class and nobody can extend it. Like laminating a document: you can still read it, you just cannot rewrite it.

**`this`** is you saying "me". Inside a method, every object can refer to itself as `this`. When your friend says "I'll call *my* mum", `this.mum` is exactly that: not anyone else's mum, mine.

**`super`** is "my parent's side of me". A child object contains a parent part inside it (like a Russian doll). `super` lets you speak to that inner part: call its methods, read its fields, or run its constructor.

```text
   Dog object
  +--------------------------+
  |  Animal part  <-- super  |
  |  Dog part                |   this = the whole object
  +--------------------------+
```

## How it works

### `final` in all its places

| Where | Meaning |
|---|---|
| `final` local variable | Assigned once; cannot be changed afterwards |
| `final` parameter | The method cannot re-assign it |
| `final` field | Must be assigned once (at declaration, in an initializer block, or in every constructor) |
| `final` method | Cannot be overridden by subclasses |
| `final` class | Cannot be extended (`String`, `Integer`, all records) |

```java
class Circle {
    static final double PI = 3.14159;   // constant: shared, never changes
    final double radius;                // set once per object

    Circle(double radius) { this.radius = radius; }
    double area() { return PI * radius * radius; }
}
```

A **blank final** is a final variable declared without a value; you assign it later, but only once.

```java
final int late;
if (args.length > 5) late = 1; else late = 2;   // OK: exactly one assignment on every path
System.out.println(late);
```

```output
2
```

### `this` in four jobs

```java
class Counter {
    int n;

    Counter(int n) { this.n = n; }            // 1. field vs parameter
    Counter()      { this(0); }               // 2. call another constructor
    Counter add(int x) { n += x; return this; }   // 3. return yourself (chaining)
    void register(Registry r) { r.add(this); }    // 4. pass yourself to someone else
}

int total = new Counter().add(1).add(2).add(3).n;
System.out.println(total);
```

```output
6
```

Returning `this` is what makes "fluent" chaining like `sb.append("a").append("b")` or builders possible.

### `super` in three jobs

```java
class Animal {
    String name = "animal";
    Animal(String n) { System.out.println("Animal(" + n + ")"); }
    void sound() { System.out.println("generic"); }
}
class Dog extends Animal {
    String name = "dog";
    Dog() { super("d"); System.out.println("Dog()"); }   // 1. parent constructor
    void sound() { super.sound(); System.out.println("woof"); }  // 2. parent method
    void names() { System.out.println(name + " " + this.name + " " + super.name); } // 3. parent field
}
Dog d = new Dog(); d.sound(); d.names();
```

```output
Animal(d)
Dog()
generic
woof
dog dog animal
```

- `super("d")` runs the parent constructor first (see *Constructors*). If you do not write it, Java inserts `super();` for you.
- `super.sound()` calls the version in the parent, even though `Dog` replaced it.
- `super.name` reads the parent's field, which is a *separate* field hidden by the child's `name`.

## Edge cases & gotchas

### 1. `final` reference is not an immutable object

```java
final List<String> list = new ArrayList<>();
list.add("x");                   // ✅ allowed: the list object is changing
list = new ArrayList<>();        // ❌ not allowed: the reference is changing
```

```output
E.java:7: error: cannot assign a value to final variable l
```

`final` locks the **variable** (the remote control), not the **object** it points to. Likewise, `final int[] arr = {1,2,3}; arr[0] = 99;` is perfectly legal: the output was `[x] [99, 2, 3]` in our test. For a truly unchangeable object you need an immutable class (`String`, records, `List.of(...)`), covered in *Encapsulation*.

:::edge
"final means constant" is only fully true for primitives and Strings. For objects it only means "this variable will always point to the same object".
:::

### 2. Final local assigned later (definite assignment)

You can declare a `final` local and assign it later, but the compiler must be able to prove it is assigned **exactly once** on every path:

```java
final int z; z = 1; z = 2;
```

```output
E5.java:1: error: variable z might already have been assigned
```

And reading it before any assignment gives "might not have been initialized".

### 3. Final fields must be set in every constructor

```java
class G { final int z; G(int a) { z = a; }  G() { } }
```

```output
E3.java:1: error: variable z might not have been initialized
```

If a constructor calls `this(...)`, the called one does the assignment, so the first one is fine. A final field with an initializer (`final int x = 1;`) cannot be assigned again in a constructor.

### 4. `final` methods can be overloaded, not overridden

```java
class P {
    final void f() { System.out.println("final f"); }
    void f(int x)  { System.out.println("overload " + x); }   // different signature: allowed
}
class C extends P {
    void f() { }     // ❌ cannot override
}
```

```output
E.java:4: error: f() in A3 cannot override f() in A2
  overridden method is final
```

```java
P p = new C();   // (with the bad override removed)
p.f(); p.f(3);
```

```output
final f
overload 3
```

`final` fixes one exact signature. A new method with the same name and different parameters is a new method, so it is fine.

### 5. Private methods and `final`

A `private` method cannot be overridden anyway (the child cannot even see it), so marking it `final` is redundant. If a child declares a method with the same name, it is a brand new, unrelated method:

```java
class P { private void priv() { ... } }
class C extends P { void priv() { ... } }   // not an override, no error
```

### 6. `final` class: the `String` story

```java
final class A4 { }
class A5 extends A4 { }
```

```output
E.java:6: error: cannot inherit from final A4
```

`String`, `Integer`, `LocalDate` and others are final so nobody can subclass them and break guarantees such as immutability, or security checks that rely on a `String` really being a plain string. The cost is flexibility: you cannot mock them by subclassing, and you cannot "improve" them. Design your own classes as final unless you intentionally design them for inheritance.

### 7. Effectively final and lambdas (preview)

Lambdas and anonymous classes can read local variables only if they are `final` or *effectively final* (never changed after assignment):

```java
int y = 1;
y++;                                         // y changes...
Runnable r = () -> System.out.println(y);    // ❌
```

```output
E7.java:1: error: local variables referenced from a lambda expression must be final or effectively final
```

Without `y++`, the same code compiles even if you never typed `final`. Why? The lambda gets a *copy* of the value; if the original could change, the two would go out of sync. We revisit this in the lambdas topic.

### 8. `final` parameters

```java
void m(final int p) { p = 2; }
```

```output
E6.java:1: error: final parameter p may not be assigned
```

Marking parameters `final` is a style choice; it prevents accidentally re-assigning an argument. It makes no difference to callers.

### 9. `static final` constants and recompiling

Constants named in `UPPER_SNAKE_CASE` that are `static final` primitives or Strings are copied into every class that uses them at compile time. Change the constant, recompile only its own class, and users still see the old value. (We showed this with real output in the *static keyword* topic.) `static final` = one copy for the class; plain `final` field = one copy per object, each possibly different.

### 10. `super.method()` goes up exactly one level

```java
class GP { void hello() { System.out.println("GP"); } }
class GM extends GP { void hello() { System.out.println("GM"); } }
class GC extends GM { void hello() { super.hello(); } }
new GC().hello();
```

```output
GM
```

`super.hello()` finds the nearest parent version, which is `GM`'s. There is no `super.super.hello()`: it is a syntax error (`<identifier> expected`). If you need the grandparent's version, it usually means the design needs rethinking (or put a helper method in `GM`).

### 11. Missing parent constructor: implicit `super()` fails

```java
class B1 { B1(int a) { } }
class B2 extends B1 { B2() { System.out.println(); } }   // ❌
```

```output
E.java:11: error: constructor B1 in class B1 cannot be applied to given types;
  required: int
  found:    no arguments
```

Java inserted `super();` at the top of `B2()`, but `B1` has no no-arg constructor. Fix: write `super(5);` explicitly.

### 12. `this` in a static context

```java
class A8 { int z; static void s() { this.z = 1; } }
```

```output
E.java:9: error: non-static variable this cannot be referenced from a static context
```

Static methods run without any object, so there is no `this` (nor `super`).

### 13. `this` leaking from a constructor

Passing `this` to another object (a listener list, a thread) from inside a constructor publishes an object that is not finished yet; its fields and `final` fields may still be default values when the other code reads them. Do the registration after construction, for example in a static factory method.

### 14. `super.field` vs hidden fields

Fields are not overridden, they are *hidden*. A `Dog` object has **two** `name` fields: one from `Animal` and one from `Dog`. `name`/`this.name` mean the child's, `super.name` means the parent's. Which field is read depends on the **declared type** of the variable: `Animal a = new Dog(); a.name` gives `"animal"`. (More in *Polymorphism*.)

### 15. `final` does not mean thread-safe

`final` guarantees one thing in multi-threading: once the constructor has finished, other threads will see the correct values of the **final fields** (the "final field freeze"). It does *not* make the objects those fields point to thread-safe. A `final List` shared between threads still needs synchronisation.

## Recap

- `final` variable = assign once; `final` field = set in every constructor; `final` method = no override; `final` class = no subclass.
- `final` locks the reference, not the object it points to. Use immutable classes for real immutability.
- Final methods can be overloaded; private methods are never overridden, so `final` on them is pointless.
- `this` = the current object: disambiguate names, call `this(...)`, return `this` for chaining, pass yourself along. Not available in static code.
- `super` = the parent part: `super(...)` for the constructor, `super.m()` for a method, `super.f` for a hidden field. Only one level up.
- If a parent has no no-arg constructor, every child constructor must call `super(args)`.
- Do not leak `this` from constructors; `final` is not a synonym for thread-safe.

## Check yourself

:::qa Is this legal? `final int[] a = {1, 2}; a[0] = 5;`
Yes. `final` stops `a` from pointing at a different array, but the elements of the array can still be changed.
:::

:::qa A class has `final int x;` and two constructors, but only one assigns `x`. What happens?
Compile error: "variable x might not have been initialized" for the constructor that does not assign it (unless that constructor starts with `this(...)` to one that does).
:::

:::qa `Animal a = new Dog();` where both classes have a field `name`. What does `a.name` read, and why?
`Animal`'s `name`, because field access is decided by the declared type (`Animal`) at compile time. Fields are hidden, not overridden.
:::

:::qa Why can a lambda not use a local variable that you changed with `y++`?
The lambda captures a copy of the value. If the variable could change afterwards, the two would disagree, so Java insists the variable be final or effectively final.
:::

:::qa How do you call the grandparent's version of a method from the grandchild?
You cannot with `super.super`. `super.m()` goes only one level up. Add a helper method in the parent class that calls its own `super.m()`, or redesign.
:::
