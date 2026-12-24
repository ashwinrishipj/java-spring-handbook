---
title: Constructors & Initialization Order
summary: How objects get their first values, the exact order Java initialises static and instance members, and the traps hiding in it.
level: beginner
---

## Why do we need this?

Suppose a `Student` must always have a name. Without constructors you create the object first and fill it in later:

```java
// ❌ bad: the object exists in a half-built state
Student s = new Student();
s.name = "Asha";      // what if we forget this line?
s.marks = 90;
```

Between `new Student()` and the last assignment, the object is *broken*: `name` is `null`, `marks` is `0`. Any code that sees it in that state can crash or, worse, silently do the wrong thing. And every place that creates a `Student` has to remember all the setup steps.

A **constructor** is a special block of code that runs automatically, exactly once, at the moment the object is created. It is the place to say "a Student is not valid until it has a name", and to make that rule impossible to skip.

```java
// ✅ good: you cannot even create a Student without a name
Student s = new Student("Asha", 90);
```

:::why
Constructors guarantee that every object starts life fully set up and valid, so you never have to deal with half-built objects.
:::

## The idea in plain words

Think of buying a new phone. It does not arrive as loose parts; the factory assembles it and switches it on once before it reaches you. The constructor is that factory step for your object.

A few simple facts:

- A constructor has the **same name as the class** and **no return type**.
- You never call it like a normal method. It runs when you write `new ClassName(...)`.
- If you do not write one, Java quietly gives you an empty one (the *default constructor*).
- A class can have several constructors with different parameters (*overloading*), so objects can be built in different ways.
- When a class has a parent, the parent is built **first**, then the child on top. Like building the ground floor before the first floor.

Initialization is the bigger story: before and around the constructor body, Java also runs *static blocks*, *field initializers* and *instance blocks*, in a strict order. That order is the source of many interview questions and nasty bugs, so we trace it with real output.

## How it works

### A basic constructor

```java
class Student {
    String name;
    int marks;

    Student(String name, int marks) {   // no return type, same name as class
        this.name = name;
        this.marks = marks;
    }
}

Student s = new Student("Asha", 90);
```

### The default constructor (and when it disappears)

If you write **no** constructor, the compiler adds `ClassName() { super(); }` for you. The moment you write **any** constructor, the free one is gone:

```java
class Cat {
    Cat(String n) { }
}
new Cat();     // ❌ does not compile
```

```output
Dflt.java:2: error: constructor Cat in class Cat cannot be applied to given types;
public class Dflt { public static void main(String[] a){ new Cat(); } }
                                                         ^
  required: String
  found:    no arguments
  reason: actual and formal argument lists differ in length
```

If you still want a no-argument version, write it yourself.

### Overloading and `this(...)` chaining

You can offer several ways to build the same object. To avoid copy-pasting setup code, make the short constructors call the full one using `this(...)`.

```java
class Student {
    String name; int marks;

    Student(String name, int marks) { this.name = name; this.marks = marks; }
    Student(String name) { this(name, 0); }     // delegates to the 2-arg one
    Student()            { this("Unknown"); }   // delegates to the 1-arg one
}
```

Each constructor passes the work "down" to the most complete one, so the real setup logic lives in exactly one place.

### Copy constructors

A constructor that takes another object of the same class and copies its data:

```java
Student(Student other) {
    this(other.name, other.marks);
    this.subjects = new ArrayList<>(other.subjects);   // copy the list too!
}
```

```java
Student s = new Student("Asha", 90); s.subjects.add("Math");
Student c = new Student(s); c.subjects.add("Art"); c.name = "Copy";
System.out.println(s + " " + c);
```

```output
Asha:90[Math] Copy:90[Math, Art]
```

Because we built a *new* list, adding "Art" to the copy did not touch the original. Had we written `this.subjects = other.subjects`, both students would share one list (aliasing, from the previous topic).

### Field initializers and initializer blocks

```java
class Account {
    int balance = 100;            // field initializer
    List<String> log;

    {                             // instance initializer block
        log = new ArrayList<>();
        log.add("created");
    }

    Account() { log.add("constructor ran"); }
}
```

Instance blocks are copied by the compiler into the **start of every constructor** (just after the `super()` call). They are useful when several constructors must share setup code, though calling `this(...)` is usually cleaner.

A `static { ... }` block is the class-level version: it runs once, when the class is first loaded (more in the *static* topic).

### The FULL initialization order

For `new Child()` where `Child extends Parent`, this is the order. Here is a program that prints each step:

```java
static int say(String s) { System.out.println(s); return 1; }

static class Parent {
    static { say("1. Parent static block"); }
    int p = say("3. Parent field initializer");
    { say("4. Parent instance block"); }
    Parent() { say("5. Parent constructor body"); }
}
static class Child extends Parent {
    static { say("2. Child static block"); }
    int c = say("6. Child field initializer");
    { say("7. Child instance block"); }
    Child() { say("8. Child constructor body"); }
}

say("main starts");
new Child();
say("--- second object ---");
new Child();
```

```output
main starts
1. Parent static block
2. Child static block
3. Parent field initializer
4. Parent instance block
5. Parent constructor body
6. Child field initializer
7. Child instance block
8. Child constructor body
--- second object ---
3. Parent field initializer
4. Parent instance block
5. Parent constructor body
6. Child field initializer
7. Child instance block
8. Child constructor body
```

The rule, in words:

| Step | What runs | How often |
|---|---|---|
| 1 | Static fields and static blocks of **Parent** (top to bottom) | once per class |
| 2 | Static fields and static blocks of **Child** | once per class |
| 3 | Parent instance fields and instance blocks (in source order) | every `new` |
| 4 | Parent constructor body | every `new` |
| 5 | Child instance fields and instance blocks (in source order) | every `new` |
| 6 | Child constructor body | every `new` |

Notice the second `new Child()`: the static parts do **not** run again. Also notice that the parent constructor's body runs *before* the child's field initializers. That one detail is behind the biggest gotcha below.

### Private constructors

Make the constructor `private` and nobody outside the class can call `new`. Two common uses:

```java
// 1. Singleton: exactly one instance
class Sing {
    private static final Sing INSTANCE = new Sing();
    private Sing() { System.out.println("created once"); }
    static Sing get() { return INSTANCE; }
}
System.out.println(Sing.get() == Sing.get());
```

```output
created once
true
```

```java
// 2. Utility class: only static methods, never instantiated
final class MathUtils {
    private MathUtils() { }          // stops "new MathUtils()"
    static int square(int x) { return x * x; }
}
```

## Edge cases & gotchas

### 1. The default constructor vanishes, and subclasses break

```java
class P { P(int x) { } }
class C extends P { }       // ❌
```

```output
E1.java:2: error: constructor P in class P cannot be applied to given types;
class C extends P { }
^
  required: int
  found:    no arguments
  reason: actual and formal argument lists differ in length
```

`C` has no constructor, so the compiler writes `C() { super(); }`. But `P` has no no-arg constructor to call. Fix: give `C` a constructor that calls `super(5)` (or add a no-arg constructor to `P`). This is a very common error when you add a constructor to an existing parent class.

### 2. Constructors are not inherited

`Child` does not automatically get `Parent(int x)`. If you write `new Child(5)` and `Child` has no such constructor, it will not compile. Each class declares its own. A child constructor must *call* a parent constructor with `super(...)`, but that is calling, not inheriting.

### 3. A return type turns it into a method

```java
class Foo {
    void Foo() { System.out.println("I'm a method"); }   // NOT a constructor!
}
new Foo().Foo();
```

```output
I'm a method
```

`Foo` here has `void`, so it is an ordinary method that happens to share the class name. `new Foo()` uses the invisible default constructor, and prints nothing. This compiles without any warning, so watch out for stray `void`s.

### 4. `this(...)` and `super(...)` must be first, and you cannot use both

```java
class D { D() { this(1); super(); }  D(int a) { } }
```

```output
E1.java:3: error: call to super must be first statement in constructor
```

Both calls need to be the *first* statement, so a constructor can have at most one of them. If you use neither, Java inserts `super();` for you. (Exactly one constructor in the `this(...)` chain eventually reaches a `super(...)`.)

:::note
Newer Java versions loosen this slightly: "flexible constructor bodies" (a preview feature from Java 22, made final in Java 25) lets you run some statements, such as validating arguments, *before* `super(...)` or `this(...)`, as long as you do not touch `this`. On Java 21 the rule above is absolute, so write code for it.
:::

### 5. Calling an overridable method from a constructor (the big one)

```java
class Parent {
    Parent() { System.out.println("Parent ctor"); display(); }
    void display() { System.out.println("Parent display"); }
}
class Child extends Parent {
    int x = 10; String name = "child";
    Child() { super(); System.out.println("Child ctor, x=" + x); }
    @Override void display() {
        System.out.println("Child display x=" + x + " name=" + name);
    }
}
new Child();
```

```output
Parent ctor
Child display x=0 name=null
Child ctor, x=10
```

Why? The object is a `Child` from the moment it is allocated, so `display()` picks the child's version (dynamic dispatch). But the parent constructor runs *before* the child's field initializers, so `x` is still the default `0` and `name` is still `null`. The child's method runs on a half-built object.

:::warn Never call overridable methods from a constructor
A subclass can override the method and use fields that are not ready yet. Call only `private`, `static` or `final` methods in constructors, or move that logic into a separate `init()` call after construction.
:::

### 6. Instance blocks run before the constructor body

Field initializers and instance blocks run first (in the order they appear in the file), then the rest of the constructor. So this prints `A` then `B`:

```java
class T {
    { System.out.println("A"); }
    T() { System.out.println("B"); }
}
```

If you mix field initializers and blocks, **source order matters**: a block can only use a field if the field is declared above it (or uses `this.field`, which compiles but reads the default value).

### 7. Exceptions in constructors: you get no object

```java
class Boom { Boom() { throw new IllegalArgumentException("bad"); } }

Boom bb = null;
try { bb = new Boom(); } catch (Exception e) { System.out.println(e.getMessage()); }
System.out.println(bb);
```

```output
bad
null
```

If a constructor throws, `new` never completes and the assignment never happens. The half-built object is thrown away. That is exactly what you want for validation: *throw instead of creating an invalid object*. Constructors can declare checked exceptions too (`throws IOException`), and then the caller must handle them.

### 8. Constructors and `final` fields

A `final` field must be assigned **exactly once** by the time every constructor finishes. If any constructor forgets:

```java
class G { final int z; G(int a) { z = a; }  G() { } }
```

```output
E3.java:1: error: variable z might not have been initialized
```

Assigning it a second time is also an error. This is how you build immutable objects: set everything in the constructor and never again.

### 9. Static fields that depend on each other

```java
static class S {
    static int a = b();     // runs first
    static int b = 5;       // not initialised yet when b() ran
    static int b() { return b; }
}
System.out.println(S.a + " " + S.b);
```

```output
0 5
```

Static fields are initialised in source order. When `a` calls `b()`, the field `b` still has its default `0`. Plain `static int a = b;` would be a compile error (illegal forward reference), but hiding the access inside a method sneaks past the compiler. Order your static fields so that dependencies come first.

### 10. `this` escaping from a constructor

```java
static class Leak {
    static Leak last;
    final int v;
    Leak() { last = this; System.out.println("escaped, v=" + last.v); v = 42; }
}
new Leak();
```

```output
escaped, v=0
```

Handing out `this` (storing it in a static, registering it as a listener, starting a thread with it) *before* the constructor finishes lets other code see a partly built object, even a `final` field with its default value. In multi-threaded code, this can be a real data race. Do all setup first, publish `this` last, or use a static factory method.

### 11. Telescoping constructors and the Builder preview

```java
// ❌ hard to read: which one is the 4th argument?
new Pizza("large", true, false, true, false, 3);
```

When a class needs many optional values, you end up with a pile of overloaded constructors ("telescoping"), and calls full of mystery `true`/`false`. The fix is the **Builder pattern**:

```java
Pizza p = new Pizza.Builder("large").cheese(true).olives(true).build();
```

You name each option, skip the ones you do not need, and `build()` validates the whole thing and calls a private constructor. Spring Boot's and Lombok's `@Builder` follow this idea; we revisit it in the design patterns topic.

### 12. A copy constructor that copies only the reference

`this.list = other.list` shares one list between two objects (a *shallow* copy). Always create a new collection (`new ArrayList<>(other.list)`) and, for mutable elements, copy those too (a *deep* copy).

## Recap

- A constructor has the class name, **no return type**, and runs once per `new` to put the object into a valid state.
- Write no constructor and Java adds an empty default one; write **any** and the default disappears.
- Use overloading plus `this(...)` to avoid repeating setup; `this(...)`/`super(...)` must be the first statement and you cannot use both.
- Initialization order: parent static, child static (once per class), then for each object: parent fields/blocks, parent constructor, child fields/blocks, child constructor.
- Never call overridable methods or leak `this` from a constructor: the object is not fully built yet.
- A constructor that throws gives you no object; `final` fields must be assigned in every constructor.
- Private constructors enable singletons and utility classes; Builders replace telescoping constructors.

## Check yourself

:::qa Class `Animal` has only `Animal(String name)`. Why does `class Dog extends Animal { }` not compile, and how do you fix it?
`Dog` gets an implicit `Dog() { super(); }`, but `Animal` has no no-arg constructor. Fix by writing `Dog() { super("dog"); }` in `Dog`, or by adding a no-arg constructor to `Animal`.
:::

:::qa In what order do these print for `new Child()` the first time: parent constructor, child static block, parent static block, child field initializer?
Parent static block, child static block, parent constructor, child field initializer. Statics first (parent before child), then the parent is fully built before the child's own fields are initialised.
:::

:::qa What is wrong with `class Car { void Car() { ... } }` if you expect it to run on `new Car()`?
`void Car()` is a method, not a constructor, because it has a return type. `new Car()` uses the default constructor and never runs that code.
:::

:::qa Parent constructor calls `display()`, which Child overrides to print its field `x = 10`. What does it print for `x`?
`0`. The parent constructor runs before the child's field initializers, so `x` still has its default value even though the child's version of `display()` is the one called.
:::

:::qa Why might you make a constructor `private`?
To stop outside code from creating instances: for a singleton (the class creates its single instance itself), a utility class with only static methods, or to force callers to use a static factory method or builder.
:::
