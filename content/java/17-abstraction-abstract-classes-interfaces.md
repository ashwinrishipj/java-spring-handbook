---
title: Abstraction, Abstract Classes & Interfaces
summary: Hide the "how", promise the "what". Learn abstract classes, interfaces, default methods, and when to pick which.
level: intermediate
---

## Why do we need this?

Imagine you write a payment app. At first you only support cards, so your checkout code calls `CardPayment` directly:

```java
// ❌ bad: checkout is glued to one concrete class
class Checkout {
    void pay(CardPayment card, double amount) { card.chargeCard(amount); }
}
```

Next month the boss says: "Add UPI. And PayPal. And cash on delivery." Now you edit `Checkout` every single time, add `if/else` chains, and every change risks breaking the old payment types. Worse, you cannot test `Checkout` without a real card gateway.

The real problem is that `Checkout` knows **too much**. It only needs to know one thing: "this object can take a payment". It does not care *how*.

**Abstraction** fixes that. You describe *what* something can do (a contract), and hide *how* it does it. In Java you do that with **abstract classes** and **interfaces**. `Checkout` talks to a `PaymentMethod` contract, and any new payment type just signs that contract. `Checkout` never changes again.

You have already used this without noticing: when you write `List<String> names = new ArrayList<>();`, your code depends on the `List` contract, not on `ArrayList`.

:::why
Abstraction lets code depend on a **promise** ("I can do X") instead of a **specific class**, so you can add or swap implementations without touching the code that uses them.
:::

## The idea in plain words

Think of a **power socket on a wall**. The socket is a contract: "give me a plug of this shape and I will give you electricity". It does not care whether you plug in a kettle, a laptop or a phone charger. The kettle does not care whether the power comes from coal, solar or nuclear. Both sides only agree on the *shape of the plug*.

- An **interface** is the pure contract: "anything that plugs in here must have these pins". No state, just promises (and, since Java 8, some ready-made helper behaviour).
- An **abstract class** is a *half-built* thing: some parts are finished (fields, constructors, normal methods) and some parts are left as blanks (`abstract` methods) for the child to fill in. You cannot buy a half-built car; you can only finish it first.

```text
        <<interface>>                 abstract class
        PaymentMethod                 Shape
        + pay(amount)                 - name            (state)
             ^                        + describe()      (finished code)
     ________|________                + area()  ......  (blank - children fill)
     |       |       |                     ^
   Card    UPI    PayPal                Circle, Square
```

A class can fill in **many** contracts (many interfaces) but can extend only **one** half-built class (single inheritance).

## How it works

### Abstract classes

Mark a class `abstract` when it is a *concept*, not a complete thing. "Shape" is a concept. You never see a pure "shape" in the real world, only circles and squares.

```java title="Main.java"
abstract class Shape {
    private final String name;

    Shape(String name) {                 // abstract classes CAN have constructors
        this.name = name;
    }

    abstract double area();              // no body: the blank to fill in

    void describe() {                    // normal, finished method
        System.out.println(name + " with area " + area());
    }
}

class Circle extends Shape {
    private double r = 2.0;
    Circle() { super("circle"); }
    double area() { return Math.PI * r * r; }
}
```

What you can put inside an abstract class:

- fields (any kind, including instance state),
- constructors (called through `super(...)` by the child),
- normal methods, `static` methods, `final` methods,
- `abstract` methods (no body, ends with `;`).

An abstract class does **not have to** contain an abstract method. Marking it `abstract` is a design decision: "do not instantiate this".

A child class must either implement **every** abstract method it inherits, or be `abstract` itself.

### Interfaces

An interface is a pure contract. Every method is **public** and **abstract** unless you say otherwise.

```java
interface PaymentMethod {
    void pay(double amount);            // implicitly public abstract
}

class UpiPayment implements PaymentMethod {
    @Override
    public void pay(double amount) {    // must be public!
        System.out.println("Paid " + amount + " via UPI");
    }
}
```

Now `Checkout` becomes:

```java
class Checkout {
    void pay(PaymentMethod method, double amount) { method.pay(amount); }
}
```

Add `PayPal` tomorrow and `Checkout` stays exactly the same. This idea is called **programming to an interface**.

#### What an interface can contain

```java
interface Util {
    int MAX = 10;                              // constant: public static final

    static int twice(int x) { return x * 2; } // static helper, called as Util.twice(4)

    default int useHelper() {                  // default: has a body, implementors may override
        return helper() + MAX;
    }

    private int helper() { return 5; }        // private: shared code between defaults (Java 9+)
}
```

| Member | Allowed? | Notes |
|---|---|---|
| abstract methods | yes | implicitly `public abstract` |
| `default` methods | yes (Java 8) | have a body; inherited by implementors |
| `static` methods | yes (Java 8) | belong to the interface; **not** inherited |
| `private` methods | yes (Java 9) | helpers for default/static methods |
| constants (fields) | yes | always `public static final` |
| instance fields | **no** | interfaces cannot hold per-object state |
| constructors | **no** | nothing to construct |

### Why default methods exist: evolving interfaces

Before Java 8, adding a method to an interface **broke every class that implemented it** (they would suddenly not compile). When Java wanted to add `stream()` to `Collection` or `sort()` to `List`, that would have broken millions of classes in the wild.

The fix: **default methods**. The interface supplies a ready-made body, so old implementors keep compiling.

```java
// inside java.util.List (simplified)
default void sort(Comparator<? super E> c) { /* ready-made code */ }
```

So `default` is mainly a tool for **library authors to grow an interface safely**. Do not use it as a lazy way to turn interfaces into abstract classes.

### Implementing several interfaces

A class extends one class but can implement many interfaces:

```java
class SmartPhone extends Device implements Camera, Phone, MusicPlayer { ... }
```

This is how Java gets the benefits of "multiple inheritance of type" without the dangers of inheriting *state* from multiple parents.

### Functional interfaces (a quick preview)

An interface with **exactly one abstract method** is a *functional interface*. You can implement it with a lambda:

```java
@FunctionalInterface
interface Cmp<T> {
    int compare(T a, T b);
}

Cmp<Integer> c = (a, b) -> a - b;
System.out.println(c.compare(5, 3));
```

```output
2
```

`@FunctionalInterface` is optional, but it makes the compiler check your promise. We cover lambdas fully in the *Lambdas and Functional Interfaces* topic.

### Marker interfaces

A **marker interface** has no methods at all. It only "tags" a class: `Serializable`, `Cloneable`, `RandomAccess`. Code elsewhere checks `obj instanceof Serializable` and acts differently. Today annotations do the same job in most new code, but you will still meet markers in the JDK.

### Abstract class vs interface

| | Abstract class | Interface |
|---|---|---|
| Instance fields (state) | yes | no (constants only) |
| Constructors | yes | no |
| Method bodies | any | only `default`, `static`, `private` |
| A class can use | only **one** (`extends`) | **many** (`implements`) |
| Access modifiers on methods | any | public (private for helpers) |
| Models | "is-a" with shared code/state | "can-do" capability |
| Lambda-friendly | no | yes, if single abstract method |

**Rule of thumb:** start with an interface. Reach for an abstract class only when subclasses truly share **state** or a skeleton of logic (the *template method* pattern). Often you use both: an interface for the contract and an abstract class as an optional base (`List` and `AbstractList`).

### Programming to an interface

```java
List<String> x = new ArrayList<>();   // ✅ variable type is the contract
x = new LinkedList<>(x);              // swap the implementation, other code unchanged
```

```output
[hi] LinkedList
```

Declare **variables, parameters and return types** with the interface. Only the `new` mentions the concrete class.

## Edge cases & gotchas

### You cannot instantiate an abstract class or an interface

```java
abstract class Animal { abstract void sound(); }
Animal x = new Animal();
```

```output
Main.java:2: error: Animal is abstract; cannot be instantiated
```

The same message appears for an interface (`I is abstract; cannot be instantiated`). But an **anonymous class** is allowed, because it creates a *new, unnamed subclass* that fills in the blanks:

```java
Shape anon = new Shape("square") { double area() { return 4; } };
anon.describe();
System.out.println(anon.getClass().getName());
```

```output
Shape constructor, area() = 4.0
square with area 4.0
Main$1
```

`Main$1` proves a real (hidden) class was created.

### Abstract classes have constructors, and they run first

Constructors of an abstract class run when a child is created, *before* the child's own fields are set up. Calling an abstract method from that constructor is a famous trap:

```java
abstract class Shape {
    Shape(String name) {
        System.out.println("Shape constructor, area() = " + area());
    }
    abstract double area();
}
class Circle extends Shape {
    private double r = 2.0;
    Circle() { super("circle"); System.out.println("Circle constructor, r = " + r); }
    double area() { return Math.PI * r * r; }
}
new Circle();
```

```output
Shape constructor, area() = 0.0
Circle constructor, r = 2.0
```

:::edge Surprise: area() was 0.0
When `Shape`'s constructor ran, `Circle`'s field `r` had not been assigned `2.0` yet (it still had its default `0.0`). **Never call an overridable or abstract method from a constructor.**
:::

### Illegal modifier combinations

An `abstract` method means "someone else must provide the body". Anything that blocks or hides that is illegal:

| Combination | Why it makes no sense | Compiler message |
|---|---|---|
| `abstract final` | `final` = cannot override, `abstract` = must override | `illegal combination of modifiers: abstract and final` |
| `abstract private` | child cannot even see a private method | `illegal combination of modifiers: abstract and private` |
| `abstract static` | static methods are not overridden | `illegal combination of modifiers: abstract and static` |
| `final abstract class` | `final` = nobody can extend, `abstract` = must be extended | `illegal combination of modifiers: abstract and final` |

### An abstract method in a non-abstract class

```java
class Animal { abstract void sound(); }
```

```output
Main.java:1: error: Animal is not abstract and does not override abstract method sound() in Animal
```

A class holding a blank must itself be `abstract`. Likewise, a concrete subclass that forgets to fill a blank gets the same style of error:

```output
Main.java:2: error: Dog is not abstract and does not override abstract method sound() in Animal
```

### Forgetting `public` when implementing an interface method

```java
interface Walker { void walk(); }
class Dog implements Walker { void walk() { } }   // package-private
```

```output
Main.java:2: error: walk() in Dog cannot implement walk() in Walker
class Dog implements Walker { void walk() { } }
                                   ^
  attempting to assign weaker access privileges; was public
```

Interface methods are implicitly `public`. An overriding method may never be *less* visible than what it overrides, so you must write `public`. This is the most common beginner error with interfaces.

### Interface fields are `public static final`

```java
interface I { int count = 0; }
I.count++;
```

```output
Main.java:2: error: cannot assign a value to static final variable count
```

Even without writing the modifiers, every interface field is a constant. That is why interfaces cannot have *instance state*: there is simply no "per-object" field to declare. If you need state, you need an abstract class.

### The diamond problem with default methods

Two interfaces give the same default method to one class. Java refuses to guess:

```java
interface A { default void hello() { System.out.println("Hello from A"); } }
interface B { default void hello() { System.out.println("Hello from B"); } }
class C implements A, B { }
```

```output
Main.java:3: error: types A and B are incompatible;
class C implements A, B { }
^
  class C inherits unrelated defaults for hello() from types A and B
```

The fix is to **override** in `C`, and optionally pick a parent with `Interface.super.method()`:

```java
class C implements A, B {
    public void hello() { A.super.hello(); B.super.hello(); System.out.println("and C"); }
}
```

```output
Hello from A
Hello from B
and C
```

### The class always wins over an interface default

```java
interface Greeter { default String greet() { return "interface default"; } }
class Base { public String greet() { return "class Base"; } }
class Derived extends Base implements Greeter { }
System.out.println(new Derived().greet());
```

```output
class Base
```

The rule is: **a method inherited from a class beats a default from an interface.** If one interface extends another and re-declares the default, the *more specific* interface wins.

### Interface static methods are not inherited

```java
interface Util { static int twice(int x) { return x * 2; } }
class Impl implements Util { }
Impl.twice(2);
```

```output
Main.java:5: error: cannot find symbol
  symbol:   method twice(int)
  location: class Impl
```

You must call it as `Util.twice(2)`. This avoids another form of diamond conflict.

### Abstract class can implement an interface lazily

```java
abstract class Partial implements Comparable<Partial> { }   // compiles fine
```

An abstract class is allowed to implement an interface and **skip** every method. The first concrete subclass must then provide them all.

### Functional interface rules

The rule is **exactly one abstract method**, but methods that match `public` methods of `Object` (`equals`, `hashCode`, `toString`) do **not** count, because every class already inherits them. Default, static and private methods do not count either.

```java
interface Cmp<T> {
    int compare(T a, T b);
    boolean equals(Object o);   // Object method: does not count
    String toString();          // does not count
}
```

This is exactly why `Comparator` (which declares `equals`) is still a valid functional interface. With two real abstract methods:

```output
Main.java:2: error: incompatible types: Two is not a functional interface
    multiple non-overriding abstract methods found in interface Two
```

### Sealed hierarchies (a preview)

Sometimes you want an abstraction with a **closed** set of implementations. `sealed` does that:

```java
sealed interface Shape permits Circle, Square { }
record Circle(double r) implements Shape { }
record Square(double s) implements Shape { }
record Tri(double s) implements Shape { }       // not allowed
```

```output
Main.java:4: error: class is not allowed to extend sealed class: Shape (as it is not listed in its 'permits' clause)
```

The compiler can then check `switch` statements for completeness. Details are in the *Records and Sealed Classes* topic.

:::interview Abstract class or interface?
Say: "Interface for a capability or contract that unrelated classes may share; abstract class when subclasses share state or a partial implementation. A class can implement many interfaces but extend only one class." Mention default methods exist so interfaces can evolve.
:::

:::tip Name your interfaces by role
`PaymentMethod`, `Comparable`, `Runnable`, `UserRepository`. Avoid the old `IPayment` prefix or `PaymentImpl` suffix when there is only one implementation. In Spring you will inject interfaces everywhere (we use this heavily in the Spring topics).
:::

## Recap

- Abstraction means depending on **what** something does, not **how** it does it.
- An **abstract class** is a partly built class: it may have state, constructors and finished methods, but cannot be instantiated.
- An **interface** is a contract: public abstract methods, plus `default`, `static`, `private` methods and `public static final` constants. No instance state.
- A class extends **one** class but implements **many** interfaces. Implementing methods must be `public`.
- Default methods exist so interfaces can grow without breaking old implementors. Conflicts need an explicit override (`A.super.hello()`), and a class method always beats an interface default.
- A functional interface has exactly one abstract method (`Object` methods do not count), which makes it lambda-ready.
- Declare variables with the interface type: `List<String> x = new ArrayList<>();`.

## Check yourself

:::qa Why does `class Dog implements Walker { void walk() {} }` fail to compile?
Interface methods are implicitly `public`. `Dog.walk()` is package-private, which is *weaker* access than `public`, and an override cannot reduce visibility. Fix: write `public void walk()`.
:::

:::qa Class `Base` has `public String greet()`; interface `Greeter` has `default String greet()`. `class D extends Base implements Greeter {}`. What does `new D().greet()` return?
It returns what `Base.greet()` returns. "Class wins": a method inherited from a superclass takes priority over an interface default method, with no compile error.
:::

:::qa Two interfaces both have `default void hello()`. A class implements both. What happens, and how do you fix it?
Compile error: "class C inherits unrelated defaults for hello()". Override `hello()` in the class. Inside it you can call `A.super.hello()` or `B.super.hello()` to reuse one of the parents.
:::

:::qa Can an abstract class have a constructor, even though you can't instantiate it? When does it run?
Yes. It runs when a concrete subclass is created, via `super(...)`, before the subclass's own field initialisers and constructor body. Because of that, calling an abstract method from it can see uninitialised subclass fields (like `0.0` or `null`).
:::

:::qa Is `interface Cmp<T> { int compare(T a, T b); boolean equals(Object o); }` a functional interface?
Yes. `equals(Object)` matches a public method of `Object`, so it does not count as an abstract method. Only `compare` counts, so there is exactly one.
:::
