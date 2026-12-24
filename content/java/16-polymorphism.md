---
title: Polymorphism
summary: One call, many behaviours. Overloading vs overriding, dynamic dispatch, casting, instanceof patterns, and the many places polymorphism does NOT apply.
level: intermediate
---

## Why do we need this?

You are building a drawing app with circles, squares and triangles. You need the total area of everything on the canvas. Without polymorphism your code looks like this:

```java
// ❌ bad: a growing if/else chain
double total = 0;
for (Object shape : shapes) {
    if (shape instanceof Circle)        total += Math.PI * ((Circle) shape).r * ((Circle) shape).r;
    else if (shape instanceof Square)   total += ((Square) shape).s * ((Square) shape).s;
    else if (shape instanceof Triangle) total += 0.5 * ((Triangle) shape).b * ((Triangle) shape).h;
    // add Hexagon? You must edit THIS code, and every other chain like it.
}
```

Every time you add a new shape, you hunt down every `if/else` chain in the program and edit it. Miss one and you get a bug. The code that *uses* shapes knows far too much about each shape.

With **polymorphism** ("many forms") you write against a general type and let each object do the right thing itself:

```java
// ✅ good: ask each shape for its area
double total = 0;
for (Shape shape : shapes) total += shape.area();
```

Adding a `Hexagon` means writing one new class. This loop never changes.

:::why
Polymorphism lets you write code against a general type and have each object behave correctly for its real type, so new types can be added without editing old code.
:::

## The idea in plain words

Imagine you are at a restaurant and say to the waiter: "bring me the **dish of the day**". You use the same request in every restaurant. In an Italian place you get pasta, in a Japanese place you get sushi. You do not need to know which restaurant it is: *the restaurant decides how to fulfil the request*.

Same thing in Java. You hold a reference of a general type (`Shape`). You call `area()`. The *actual object* behind the reference (`Circle`, `Square`...) decides which `area()` code runs.

Java has two kinds of polymorphism:

| | Compile-time (static) | Runtime (dynamic) |
|---|---|---|
| Mechanism | **Overloading** | **Overriding** |
| Same name, different... | parameters | class (same parameters) |
| Decided by | the compiler, using **declared types** | the JVM, using the **real object** |
| Decided when | compile time | while the program runs |

A good memory trick: *overloading is decided by what you wrote; overriding is decided by what you built.*

## How it works

### Overloading (compile-time)

```java
class Cal {
    int add(int a, int b)       { return a + b; }
    double add(double a, double b) { return a + b; }
}
Cal cal = new Cal();
System.out.println(cal.add(1, 2) + " " + cal.add(1, 2.5) + " " + cal.add(1L, 2));
```

```output
3 3.5 3.0
```

The compiler looks at the argument types and picks the best match. `add(1, 2.5)` uses the `double` version (the `1` widens to double). `add(1L, 2)` has a `long`, which fits `double` but not `int`, so again the `double` version runs.

### Overriding and dynamic dispatch (runtime)

```java
class Animal { void sound() { System.out.println("..."); } }
class Dog extends Animal { @Override void sound() { System.out.println("woof"); } }
class Cat extends Animal { @Override void sound() { System.out.println("meow"); } }

Animal[] zoo = { new Dog(), new Cat(), new Animal() };
for (Animal a : zoo) a.sound();
```

```output
woof
meow
...
```

The variable type is always `Animal`, but the method that runs depends on the object. This is **dynamic dispatch**. Intuition: every object carries a hidden pointer to its class, and each class has a table (a *vtable*) of its method implementations. At a call like `a.sound()` the JVM looks in the real class's table. A `Dog`'s table says `sound -> Dog's code`.

### The classic example: a call inside an inherited method

```java
class Parent {
    void check()   { display(); }
    void display() { System.out.println("test"); }
}
class child extends Parent {
    @Override void display() { System.out.println("test2"); }
}

new Parent().check();
Parent c = new child();
c.check();
```

```output
test
test2
```

`child` does **not** override `check()`. It simply inherits it. But inside `check()`, the call `display()` really means `this.display()`, and `this` is the **real object**. When the real object is a `child`, `this.display()` finds `child`'s version. So the inherited code of the parent ends up calling the child's code. This is how frameworks work ("template method"): the parent defines the steps, children fill in the details.

### Upcasting and downcasting

```java
Dog d = new Dog();
Animal a = d;            // upcast: always safe, no cast needed
Dog back = (Dog) a;      // downcast: needs an explicit cast, checked at runtime
```

- **Upcast** (child to parent): automatic. You lose access to child-only methods through that variable.
- **Downcast** (parent to child): explicit, and it can fail at runtime with `ClassCastException`.

### `instanceof` and pattern matching

Before casting, check. Since Java 16 you can check and cast in one step:

```java
Object obj = Integer.valueOf(5);

if (obj instanceof String s) System.out.println("string");
else System.out.println("not a string");

if (obj instanceof Integer n && n > 3) System.out.println("n=" + n);
```

```output
not a string
n=5
```

`obj instanceof Integer n` tests the type and, if true, binds `n` as an `Integer` variable that you can use straight away. No separate cast line.

### Covariant return types

An overriding method may return a more specific type:

```java
class Animal { Animal reproduce() { return new Animal(); } }
class Dog extends Animal { @Override Dog reproduce() { return new Dog(); } }   // Dog is an Animal
```

Callers holding a `Dog` get a `Dog` back without casting.

### Polymorphic collections

```java
List<Shape> shapes = List.of(new Circle(1), new Sq(2), new Tri(3, 4));
double total = 0;
for (Shape s : shapes) total += s.area();
System.out.printf("%.2f%n", total);
```

```output
13.14
```

One list, three different classes, one loop. (`Shape` is an interface; `Circle`, `Sq`, `Tri` are records that implement it. Interfaces get a full topic next.)

## Edge cases & gotchas

### 1. Fields are NOT polymorphic

```java
class A { String name = "A-field"; }
class B extends A { String name = "B-field"; }

A a = new B();
System.out.println(a.name + " " + ((B) a).name);
```

```output
A-field B-field
```

Field access uses the **declared type**. Only instance *methods* are dispatched dynamically. This is one more reason to keep fields `private` and use getters: a getter *is* polymorphic.

### 2. Static methods are NOT polymorphic

```java
class A { static void s() { System.out.println("A.s"); } }
class B extends A { static void s() { System.out.println("B.s"); } }
A a = new B();
a.s();
```

```output
A.s
```

Static methods belong to the class, so they are hidden rather than overridden and chosen by the declared type.

### 3. Private methods are not overridden

```java
class A {
    private void priv() { System.out.println("A.priv"); }
    void callPriv() { priv(); }
}
class B extends A {
    private void priv() { System.out.println("B.priv"); }   // unrelated new method
}
A a = new B();
a.callPriv();
```

```output
A.priv
```

A child cannot see the parent's `priv()`, so its own `priv()` is a different method. Contrast this with the `check()`/`display()` example, where `display()` was non-private. Making `priv` non-private would flip the output to `B.priv`.

### 4. Overloading uses the declared type, not the real object

```java
static void print(Object o) { System.out.println("Object"); }
static void print(String s) { System.out.println("String"); }

Object o = "hi";
print(o);
print("hi");
print((Object) "x");
```

```output
Object
String
Object
```

At compile time `o` is an `Object`, so `print(Object)` is chosen, even though the real object is a `String`. Overloads are *not* dispatched dynamically. If you want runtime selection, use overriding (have the object do the work) or a pattern-matching `switch`.

### 5. "Overriding" with different parameters is really overloading

```java
class Base { void m(Object o) { System.out.println("Base.m(Object)"); } }
class Der extends Base { void m(String s) { System.out.println("Der.m(String)"); } }

Base bs = new Der();
bs.m("s");
```

```output
Base.m(Object)
```

`Der.m(String)` has different parameters, so it is a new overload, not an override. The call on a `Base` reference only sees `m(Object)`, which `Der` never replaced. If the author had written `@Override` on `m(String)`, the compiler would have refused: "method does not override or implement a method from a supertype". That one annotation saves you from this bug.

### 6. Calling a child-only method through a parent reference

```java
A x = new B();      // B has only()
x.only();
```

```output
E.java:3: error: cannot find symbol
  symbol:   method only()
  location: variable x of type A
```

The compiler checks against the **declared type**. Cast (after `instanceof`) or redesign so the parent declares the method.

### 7. `ClassCastException` and how `instanceof` prevents it

```java
Object obj = Integer.valueOf(5);
String s = (String) obj;
```

```output
class java.lang.Integer cannot be cast to class java.lang.String (java.lang.Integer and java.lang.String are in module java.base of loader 'bootstrap')
```

The compiler allows the cast (an `Object` *could* be a String), the JVM checks the real object and says no. Guard with `if (obj instanceof String s)`. Casting between unrelated *classes* (`(Dog) new Cat()` with static types known) is a compile error; casts that *might* work are runtime-checked.

### 8. `null instanceof Anything` is false

```java
System.out.println(null instanceof Object);
```

```output
false
```

So `instanceof` doubles as a null check: `if (o instanceof Dog d)` is safe even when `o` is null. A plain cast of `null` succeeds (`(String) null` is fine), so the exception shows up later, when you use it.

### 9. Calling an overridable method from a constructor

```java
class Pa { Pa() { show(); }  void show() { System.out.println("Pa.show"); } }
class Ch extends Pa {
    String s = "ready";
    @Override void show() { System.out.println("Ch.show s=" + s); }
}
new Ch();
```

```output
Ch.show s=null
```

Dynamic dispatch works even while the object is still under construction, but the child's field `s` has not been initialised yet (the parent's constructor runs first). Never call overridable methods from constructors.

### 10. Arrays are covariant (and unsafe); generics are not

```java
Object[] arr = new String[2];
arr[0] = 1;                      // compiles!
```

```output
ASE java.lang.Integer
```

An array remembers its real element type at runtime and throws `ArrayStoreException` if you store the wrong thing. Generics were designed to avoid this: `List<Object> lo = new ArrayList<String>();` simply does not compile ("incompatible types: ArrayList<String> cannot be converted to List<Object>"). Use `List<? extends Animal>` when you need a read-only list of "some kind of animal" (see the *Generics* topic).

### 11. `super` call inside an overridden method

```java
class A { String who() { return "A"; } }
class B extends A { @Override String who() { return "B>" + super.who(); } }
System.out.println(new B().who());     // reached through an A reference too
```

```output
B>A
```

`super.who()` is the one call that is *not* dynamically dispatched: it always goes to the parent's version. That is how a child extends rather than fully replaces behaviour.

### 12. Interfaces, abstract classes and default methods

Polymorphism works the same through interfaces and abstract classes: a `Shape` variable can hold any class that implements `Shape`. For `default` methods in an interface, the dispatch picks the most specific implementation of the real object:

```java
interface Greeter { default String hi() { return "default hi"; } }
class G1 implements Greeter { }
class G2 implements Greeter { public String hi() { return "G2 hi"; } }

Greeter g = new G2();
System.out.println(new G1().hi() + " / " + g.hi());
```

```output
default hi / G2 hi
```

### 13. Pattern matching `switch` (preview of a modern idea)

```java
static String describe(Object o) {
    return switch (o) {
        case null -> "null!";
        case Integer i when i > 10 -> "big int " + i;
        case Integer i -> "int " + i;
        case String s -> "string of length " + s.length();
        case Circle c -> "circle r=" + c.r();
        default -> "something else";
    };
}
```

```output
big int 42
int 7
string of length 5
circle r=2.0
something else
null!
```

This is for *closed* sets of types or data-like objects. For open-ended behaviour you will add types to later, prefer overriding (an `area()` method) rather than a growing `switch`. Pattern-matching `switch` is final since Java 21.

### 14. "Polymorphism is slow" is a myth

A virtual call looks like extra work, but the JIT compiler watches which types actually show up at each call site. If there is only one (or two) it **inlines** the method and removes the lookup entirely. Write clear polymorphic code first; measure before you worry.

## Recap

- Polymorphism = same call, different behaviour depending on the object. It removes `if/else instanceof` chains and lets you add types without editing old code.
- **Overloading** is decided at compile time by *declared* types; **overriding** is decided at runtime by the *real* object (dynamic dispatch).
- An inherited method that calls an overridable method uses the real object's version (the `check()` / `display()` example).
- Fields, static methods and private methods are **not** polymorphic.
- Upcasting is automatic; downcasting needs a cast and can throw `ClassCastException`: guard with `instanceof` (pattern matching: `obj instanceof Dog d`). `null instanceof X` is false.
- Different parameters mean overload, not override: use `@Override`.
- Arrays are covariant (runtime `ArrayStoreException`); generics are invariant (compile error).
- Never call overridable methods from a constructor.

## Check yourself

:::qa Given `Parent` with `check()` calling `display()` and `child extends Parent` overriding only `display()`, what does `Parent c = new child(); c.check();` print and why?
It prints the child's `display()` text (`test2`). `check()` is inherited, but inside it `display()` means `this.display()`, resolved against the real object (a `child`).
:::

:::qa `static void print(Object o)` and `static void print(String s)` exist. `Object o = "hi"; print(o);` calls which one?
`print(Object)`. Overload resolution uses the declared (compile-time) type of the argument, not the runtime object.
:::

:::qa Why does `Object[] arr = new String[2]; arr[0] = 1;` compile but fail at runtime?
Arrays are covariant, so the assignment compiles, but the array knows it is really a `String[]` and throws `ArrayStoreException` when you store an `Integer`.
:::

:::qa A child declares `void m(String s)` and the parent has `void m(Object o)`. A parent-typed variable holding the child calls `m("x")`. Which runs?
The parent's `m(Object)`. The child's method is an overload, not an override. Adding `@Override` would have caused a compile error and revealed the mistake.
:::

:::qa What is the result of `(String) obj` when `obj` is an `Integer`, and how do you avoid it?
`ClassCastException` at runtime. Check first with `if (obj instanceof String s) { ... }`.
:::
