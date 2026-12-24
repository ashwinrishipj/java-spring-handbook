---
title: Inheritance
summary: Reuse a class by extending it. How extends, super and constructor chaining work, plus hiding, overriding rules and why composition often wins.
level: beginner
---

## Why do we need this?

Say you are building a zoo app. You write `Dog`, then `Cat`, then `Bird`. All three have `name`, `age`, `eat()` and `sleep()`. Without inheritance you copy and paste those into every class:

```java
// ❌ bad: the same code in three places
class Dog  { String name; int age; void eat() {...} void sleep() {...} void bark() {...} }
class Cat  { String name; int age; void eat() {...} void sleep() {...} void meow() {...} }
class Bird { String name; int age; void eat() {...} void sleep() {...} void fly()  {...} }
```

Now you find a bug in `eat()`. You must fix it in three places and hope you did not miss one. When you add `Fish`, you copy it a fourth time.

**Inheritance** lets you write the shared parts once in a general class (`Animal`) and have specific classes *extend* it, adding only what is different:

```java
class Animal { String name; int age; void eat() {...} void sleep() {...} }
class Dog extends Animal { void bark() {...} }
```

`Dog` automatically has `name`, `age`, `eat()` and `sleep()`. A fix in `Animal.eat()` fixes everybody. And it also models how we think: a Dog **is an** Animal.

:::why
Inheritance lets a class reuse and specialise the code of another class, so shared behaviour lives in one place and "is-a" relationships are expressed directly in code.
:::

## The idea in plain words

Think of a family tree for vehicles. `Vehicle` can move and has wheels. `Car` is a vehicle that also has a boot and doors. `SportsCar` is a car that is also fast. Each level *inherits* everything from above and adds its own details.

- The class being extended is the **superclass** (parent, base class).
- The class doing the extending is the **subclass** (child, derived class).
- The test is the **"is-a" rule**: a `Dog` *is an* `Animal`: yes, inherit. A `Car` *has an* `Engine`: no, that is composition (a field), not inheritance.

Two big rules in Java:

1. A class can extend only **one** class (single inheritance).
2. Every class, directly or indirectly, extends `java.lang.Object`. That is where `toString()`, `equals()`, `hashCode()` come from.

When you create a child, Java builds the parent part first, then the child part. A child cannot exist without its parent part.

## How it works

### `extends` and what you get

```java
class Animal {
    String name = "animal";
    void eat() { System.out.println("eats"); }
}

class Dog extends Animal {
    void bark() { System.out.println("woof"); }
}

Dog d = new Dog();
d.eat();    // inherited from Animal
d.bark();   // its own
```

### What is and is not inherited

| Member | Inherited by child? |
|---|---|
| `public` / `protected` fields and methods | Yes |
| package-private members | Only if the child is in the **same package** |
| `private` members | No (they exist in the object, but the child cannot name them) |
| Constructors | **Never** |
| `static` members | Accessible through the child's name, but behave by *hiding*, not overriding |

### Constructor chaining: parent first

```java
static class Animal { Animal()  { System.out.println("Animal()"); } }
static class Dog extends Animal { Dog()    { System.out.println("Dog()"); } }
static class Puppy extends Dog  { Puppy() { System.out.println("Puppy()"); } }

new Puppy();
```

```output
Animal()
Dog()
Puppy()
```

`Puppy()` starts with an invisible `super();` which calls `Dog()`, which starts with an invisible `super();` which calls `Animal()`, which calls `Object()`. The bodies then finish in reverse order of calling: ground floor first. Details are in the *Constructors* topic.

### Overriding in one minute

A child can replace an inherited method by declaring one with the **same name and parameters**:

```java
class Animal { void sound() { System.out.println("..."); } }
class Dog extends Animal {
    @Override
    void sound() { System.out.println("woof"); }
}
```

Always add `@Override`: if you make a typo in the name or get the parameters wrong, the compiler errors out instead of silently creating a new method (edge case 8). Overriding is the engine behind polymorphism (next topic).

### Why only one parent? The diamond problem

```text
        Animal            if Dog and Cat both had eat() and
        /    \            a class extended BOTH (class Hybrid
      Dog    Cat          extends Dog, Cat), whose eat()
        \    /            does Hybrid inherit?
        Hybrid
```

That ambiguity is the **diamond problem**. Java avoids it by allowing only one parent *class*. But a class can **implement many interfaces**, which gives you multiple "can-do" capabilities without inheriting state or conflicting code (details in *Abstraction*).

### Composition vs inheritance ("has-a")

Inheritance is a very strong link: the child depends on how the parent is *implemented*, not just on what it promises. When you only want to reuse code, prefer **composition**: keep an instance of the other class in a field and forward calls to it.

The classic example: you want a `HashSet` that counts how many elements were ever added.

```java
static class InstrumentedHashSet<E> extends HashSet<E> {
    int count = 0;
    @Override public boolean add(E e) { count++; return super.add(e); }
    @Override public boolean addAll(Collection<? extends E> c) {
        count += c.size();
        return super.addAll(c);
    }
}
InstrumentedHashSet<String> s = new InstrumentedHashSet<>();
s.addAll(List.of("a", "b", "c"));
System.out.println(s.count + " " + s.size());
```

```output
6 3
```

Three elements were added but `count` says 6. Why? Our `addAll` adds 3 to the count and then calls `super.addAll`, and `HashSet`'s `addAll` internally calls `add()` for each element, which is **our overridden** `add` and counts 3 more. We depended on a hidden implementation detail of the parent. This is the **fragile base class problem**: changing the parent's internals (even without changing its public promise) breaks children.

The composition version holds a set and forwards:

```java
static class ForwardingSet<E> {
    private final Set<E> s = new HashSet<>();
    int count = 0;
    boolean add(E e) { count++; return s.add(e); }
    boolean addAll(Collection<? extends E> c) {
        boolean r = false;
        for (E e : c) r |= add(e);     // we control exactly what happens
        return r;
    }
}
```

```output
3
```

:::tip A good rule of thumb
Use inheritance only when the child truly **is a** kind of the parent *and* the parent was designed to be extended. Otherwise, use composition. "Favour composition over inheritance" is one of the most repeated pieces of Java design advice.
:::

## Edge cases & gotchas

### 1. Private members exist but are not inherited

```java
class A { private int s = 5; int get() { return s; } }
class B extends A { int peek() { return s; } }
```

```output
PrivInh.java:2: error: s has private access in A
```

`B` cannot name `s`, but a `B` object still contains it, and `new B().get()` returns `5`. Use a `protected` or `public` getter (or `protected` field, sparingly) to give children access.

### 2. Constructors are not inherited

If `Animal` has `Animal(String name)`, then `new Dog("Rex")` does not compile unless `Dog` declares `Dog(String)`. Each class writes its own constructors and calls up with `super(...)`.

### 3. Parent without a no-arg constructor

```java
class A { A(int x) { } }
class B extends A { }
```

```output
E3.java:2: error: constructor A in class A cannot be applied to given types;
  required: int
  found:    no arguments
  reason: actual and formal argument lists differ in length
```

The compiler writes `B() { super(); }` for you, but `A` has no `A()`. Fix: `class B extends A { B() { super(5); } }`.

### 4. Field hiding vs method overriding

Methods follow the **real object**; fields follow the **declared type**.

```java
Animal a = new Dog();        // Animal has name="animal", Dog has name="dog"
System.out.println(a.name + " " + ((Dog) a).name);
```

```output
animal dog
```

A `Dog` object holds *two* separate fields called `name`. Which one you read depends on the type of the variable you use, not on the object. Avoid reusing a parent's field name in a child; it is almost always a bug waiting to happen.

### 5. Static methods are hidden, not overridden

```java
Animal a = new Dog();
a.s();      // Animal.s() and Dog.s() both exist
```

```output
Animal.s
```

The declared type `Animal` decides. See the *static* topic.

### 6. `final` blocks inheritance

`final class` cannot be extended; `final` method cannot be overridden. `String`, `Integer` and records are final. Use `final` on a class unless you have designed it for subclassing.

### 7. Upcasting hides the child's extras

```java
Animal a = new Dog();
a.bark();       // ❌ does not compile
```

```output
E4.java:3: error: cannot find symbol
  symbol:   method bark()
  location: variable x of type Animal
```

The compiler only knows what the *variable's type* promises. The object really has `bark()`, but through an `Animal` reference you cannot call it. Cast to reach it: `((Dog) a).bark();` (after checking with `instanceof`, see below).

### 8. `@Override` catches mistakes

```java
class A { void m() throws IOException {} Object get() { return null; } public void p() {} }
class D extends A { @Override void mm() {} }       // typo!
```

```output
E2.java:4: error: method does not override or implement a method from a supertype
```

Without `@Override`, `mm()` would be accepted as a new method and the original `m()` would never be overridden: a silent bug. Likewise, `void m(int x)` in a child is an *overload*, not an override.

### 9. Overriding rules summary

```java
class A { void m() throws IOException {}  Object get() { return null; }  public void p() {} }
class B extends A {
    void m() throws Exception {}     // ❌ checked exception broader than the parent's
    String get() { return ""; }      // ✅ covariant return (subtype of Object)
    void p() {}                      // ❌ weaker access
}
```

```output
E2.java:3: error: m() in B cannot override m() in A
  overridden method does not throw Exception
E2.java:3: error: p() in B cannot override p() in A
  attempting to assign weaker access privileges; was public
```

| Rule | Child may |
|---|---|
| Name and parameters | stay exactly the same |
| Access | stay or **widen** (never narrow) |
| Return type | same, or a **subtype** (covariant); primitives must match exactly |
| Checked exceptions | throw the same, narrower, or none (never broader); unchecked are free |
| `static`/`final`/`private` parent methods | cannot be overridden (static/private are hidden or unrelated) |

### 10. Calling an overridable method from the parent's constructor

The parent runs first, so the child's fields are still `0`/`null` when the child's override executes. This was shown with real output in the *Constructors* topic. Keep constructors free of overridable calls.

### 11. `equals`/`hashCode` in hierarchies (preview)

```java
class P {
    int x;
    P(int x) { this.x = x; }
    @Override public boolean equals(Object o) {
        return o instanceof P other && other.x == x;
    }
}
class CP extends P {
    String c;
    CP(int x, String c) { super(x); this.c = c; }
    @Override public boolean equals(Object o) {
        return o instanceof CP q && q.x == x && q.c.equals(c);
    }
}

P p = new P(1);  CP cp = new CP(1, "red");
System.out.println(p.equals(cp) + " " + cp.equals(p));
```

```output
true false
```

`equals` must be **symmetric** (`a.equals(b)` equals `b.equals(a)`), but here it is not. Adding fields in subclasses while keeping a meaningful `equals` is genuinely hard. The usual fix is to compare `getClass()` instead of using `instanceof`, or to avoid inheritance and use composition. We dig in during the *equals/hashCode* topic.

### 12. Liskov preview: `Square extends Rectangle`

```java
static class Rect {
    int w, h;
    void setW(int w) { this.w = w; }
    void setH(int h) { this.h = h; }
    int area() { return w * h; }
}
static class Square extends Rect {
    @Override void setW(int w) { this.w = w; this.h = w; }
    @Override void setH(int h) { this.w = h; this.h = h; }
}
Rect r = new Square();
r.setW(5);
r.setH(2);
System.out.println(r.area());
```

```output
4
```

Code written for `Rect` expects `5 x 2 = 10`. It gets `4`. In maths a square is a rectangle, but in code, a `Square` **cannot be substituted** for a `Rect` without breaking expectations. The **Liskov Substitution Principle** says: if `S` extends `T`, you must be able to use an `S` anywhere a `T` is expected without surprises. "Is-a" must mean "behaves-as-a".

### 13. Class wins over interface default

```java
interface Walker { default String move() { return "interface walk"; } }
class Base { public String move() { return "class move"; } }
class Hybrid extends Base implements Walker { }
System.out.println(new Hybrid().move());
```

```output
class move
```

When a class inherits a method from its superclass and a default method of the same signature from an interface, the **class method wins**. (If two *interfaces* both give a default, you must override and pick one yourself.)

### 14. Cyclic inheritance

```java
class C extends C2 { }
class C2 extends C { }
```

```output
E.java:3: error: cyclic inheritance involving C
```

### 15. Deep hierarchies are a smell

`A -> B -> C -> D -> E -> F` is hard to understand: to know what `F.run()` does you read six files, and a change at the top ripples down. Prefer shallow hierarchies (1-3 levels) plus interfaces and composition.

### 16. `instanceof` and Object as root

```java
Animal a = new Dog();
a instanceof Dog       // true
a instanceof Animal    // true
a instanceof Object    // true, everything is
null instanceof Animal // false, never an error
```

`instanceof` asks about the **real object**. Use it before downcasting (more in *Polymorphism*).

### 17. Protected across packages (link back)

A `protected` member can be used by a child in another package only through the child's own type, not through a parent-typed reference. That was the real-example trap in *Encapsulation & Access Modifiers*.

## Recap

- `class Dog extends Animal` gives Dog all accessible members of Animal. Use it for true "is-a" relationships.
- Single class inheritance avoids the diamond problem; interfaces give multiple capabilities. Everything extends `Object`.
- Private members are not inherited (but exist); constructors are never inherited; the parent constructor always runs first.
- If the parent lacks a no-arg constructor, call `super(args)` yourself.
- Overriding rules: same signature, access cannot shrink, return type may be a subtype, checked exceptions cannot widen. Always use `@Override`.
- Fields and static methods are hidden, not overridden; they follow the declared type.
- Inheritance is fragile (base class changes, equals symmetry, Liskov); prefer composition unless the parent is designed for extension.

## Check yourself

:::qa What does `new Puppy()` print when `Puppy extends Dog extends Animal`, each with a constructor printing its own name?
`Animal()`, then `Dog()`, then `Puppy()`. Parent constructors always complete before the child's body runs.
:::

:::qa Why does `InstrumentedHashSet.addAll(List.of("a","b","c"))` give a count of 6?
Our `addAll` adds 3, then `HashSet.addAll` internally calls the overridden `add()` for each element, adding 3 more. The child relied on a parent implementation detail (fragile base class). Fixing it means using composition or not counting in `addAll`.
:::

:::qa `Animal a = new Dog();` both have a field `name`. What does `a.name` read, and what does `a.eat()` do if Dog overrides `eat()`?
`a.name` reads `Animal`'s field (fields follow the declared type). `a.eat()` runs `Dog`'s version (methods follow the real object).
:::

:::qa Which of these overriding attempts is illegal: widening `protected` to `public`, returning a subtype, throwing a broader checked exception?
Throwing a broader checked exception is illegal. Widening access and covariant (subtype) returns are allowed.
:::

:::qa A class extends `Base` (with `public String move()`) and implements `Walker` (with `default String move()`). Which wins?
The superclass method (`Base.move()`). The "class wins" rule beats interface defaults.
:::
