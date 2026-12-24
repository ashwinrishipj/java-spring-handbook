---
title: Classes & Objects
summary: A class is a blueprint, an object is a thing built from it. Learn references, null, this, garbage collection and the traps around them.
level: beginner
---

## Why do we need this?

Imagine you are writing a school app without classes. You need to store a student's name, age and marks. So you make three separate variables. Now you have 500 students. You make three arrays: `String[] names`, `int[] ages`, `int[] marks`. Everything is tied together only by "index 7 means student 7". Then someone sorts `names` but forgets to sort `ages`... and now Asha has Ravi's age.

```java
// ❌ bad: data for ONE student is scattered over three arrays
String[] names = new String[500];
int[] ages = new int[500];
int[] marks = new int[500];

static void printReport(String[] names, int[] ages, int[] marks, int i) { ... }
```

Data lives in one place, the functions that work on it live somewhere else, and nothing forces them to stay in sync. This is the pain of *procedural* style at scale.

Object-oriented programming fixes this by letting you **bundle data and the behaviour that uses it into one unit**. You write the design once (a *class*), and then create as many real things (*objects*) from it as you like. Each `Student` carries its own name, age and marks, and knows how to print its own report.

:::why
Classes let you model real things as one bundle of data + behaviour, so related information stays together and your program is built from small, understandable pieces.
:::

## The idea in plain words

A **class** is a blueprint. Think of the architect's drawing of a house: it says "there will be 3 rooms, a door and a kitchen", but you cannot live in a drawing.

An **object** is a house actually built from that drawing. You can build 100 houses from one blueprint. Each house has its own paint colour and its own furniture, but they all share the same design.

- Class = the design (written once, in your source file).
- Object (also called an *instance*) = a real thing in memory (created with `new`, as many as you want).
- **Fields** = what the object *has* (name, age).
- **Methods** = what the object *can do* (bark, print report).

And one more idea that trips up beginners: your variable does **not** hold the object. It holds a **reference**, which is like a remote control (or an address on an envelope) that points to the object. You can have two remote controls for the same TV.

## How it works

### Writing a class and creating an object

```java title="Dog.java"
public class Dog {
    // fields: what a Dog HAS
    String name;
    int age;

    // method: what a Dog CAN DO
    void bark() {
        System.out.println(name + " says woof");
    }
}
```

```java title="Main.java"
public class Main {
    public static void main(String[] args) {
        Dog d = new Dog();   // build an object
        d.name = "Rex";      // set a field with the dot operator
        d.age = 3;
        d.bark();            // call a method
    }
}
```

```output
Rex says woof
```

`Dog d = new Dog();` is really two steps in one line:

1. `new Dog()` asks the JVM to build a new `Dog` object on the **heap** (the big shared memory area for objects).
2. `Dog d = ...` creates a variable `d` (on the **stack**, where local variables live) that holds a reference to that object.

### Stack and heap picture

```text
   STACK (local variables)              HEAP (objects)

   +-----------+                     +---------------------+
   | d  |  ----+-------------------> | Dog object          |
   +-----------+                     |  name = "Rex" ----> (String object)
                                     |  age  = 3           |
                                     +---------------------+
```

The variable `d` is small (just an address). The object is on the heap and can be large. When you write `d.name`, Java follows the arrow.

### `this`: "the object I am running on"

Inside a method, you often need to say "my own field". The keyword `this` is a reference to the current object.

```java
class Dog {
    String name;

    void setName(String name) {   // parameter 'name' hides the field 'name'
        this.name = name;         // this.name = the field, name = the parameter
    }
}
```

Without `this`, `name = name;` would assign the parameter to itself and do nothing useful (more in edge cases).

### One class, many objects

```java
Dog a = new Dog();  a.name = "Rex";
Dog b = new Dog();  b.name = "Luna";
```

`a` and `b` each have their *own* `name` field. Changing `a.name` never touches `b.name`.

### Default values of fields

Fields get a default value if you do not set them. This is a safety net that **local variables do not get**.

| Type | Default |
|---|---|
| `int`, `long`, `short`, `byte` | `0` |
| `double`, `float` | `0.0` |
| `boolean` | `false` |
| `char` | `'\u0000'` (the "null character") |
| any class type (`String`, `Dog`, arrays...) | `null` |

```java
Dog d = new Dog();
System.out.println(d.name + " " + d.age);
```

```output
null 0
```

### What is `null`?

`null` means "this variable points to no object at all". It is a valid value for any reference variable, and it is the source of Java's most famous exception, `NullPointerException`. We look at it in detail below.

### Objects die quietly: garbage collection

You create objects with `new`, but there is no `delete`. The JVM has a **garbage collector (GC)** that periodically finds objects that nobody can reach any more and frees their memory. An object becomes *unreachable* when no variable (directly or through other objects) points to it. You do not control exactly *when* it runs, and you should never rely on it for anything other than freeing memory.

## Edge cases & gotchas

### 1. Two references, one object (aliasing)

```java
Dog a = new Dog(); a.name = "Rex";
Dog b = a;           // copies the REFERENCE, not the object
b.name = "Max";
System.out.println(a.name + " " + (a == b));
```

```output
Max true
```

There is only **one** `Dog`. `a` and `b` are two remote controls for it. Changing it through `b` is visible through `a`. If you want an independent copy, you need to build a new object and copy the fields (see the copy-constructor idea in the next topic).

### 2. `==` compares references, not contents

```java
Dog c1 = new Dog(); c1.name = "Z";
Dog c2 = new Dog(); c2.name = "Z";
System.out.println(c1 == c2);
```

```output
false
```

`==` asks "are these the very same object?", not "do they look the same?". Two separately built dogs with identical fields are still two objects. To compare by content you write an `equals()` method (we cover that in *Object class: equals, hashCode, toString*). For primitives (`int`, `double`...) `==` compares values as you expect.

### 3. Objects as method arguments: pass-by-value of the reference

Java is **always pass-by-value**. But for objects, the value being copied is the *reference*.

```java
static void change(Box b)   { b.v = 99; }                 // follows the arrow
static void reassign(Box b) { b = new Box(); b.v = 5; }   // re-points the local copy only

Box bx = new Box();
change(bx);    System.out.println(bx.v);
reassign(bx);  System.out.println(bx.v);
```

```output
99
99
```

`change` received a copy of the remote control, and used it to modify the *same* object, so the caller sees `99`. `reassign` pointed its own copy of the remote at a brand new object. The caller's `bx` was never touched, so it still says `99`, not `5`.

:::edge
"Java passes objects by reference" is a myth. It passes the **reference by value**. You can change the object a reference points to, but you cannot make the caller's variable point somewhere else.
:::

### 4. `NullPointerException`: what causes it and how to read it

You get an NPE whenever you use a `null` reference as if it were an object: call a method on it, read or write a field, take its `length`, index it as an array, unbox it, `throw` it, or `synchronized` on it.

```java
String s1 = null;
s1.length();                 // calling a method on null
d.friend.name;               // reading a field of a null field
arr2[1].bark();              // array slot is null
nums[0];                     // array variable itself is null
Integer boxed = null; int z = boxed;   // auto-unboxing null
```

Since Java 14 (on by default since 15) the message tells you *exactly* which part was null ("helpful NPE messages"):

```output
Cannot invoke "String.length()" because "s1" is null
Cannot read field "name" because "d.friend" is null
Cannot invoke "A$Dog.bark()" because "arr2[1]" is null
Cannot load from int array because "nums" is null
Cannot invoke "java.lang.Integer.intValue()" because "boxed" is null
Cannot read field "city" because the return value of "B$User.getAddress()" is null
```

:::tip
Local variable names appear in these messages only if the class was compiled with `javac -g` (Maven and Gradle do this by default). Otherwise you see `"<local4>"` instead of the name, which is still useful: it is the slot number.
:::

How to avoid NPEs: initialise fields, return empty collections instead of `null`, check with `if (x != null)`, use `Objects.requireNonNull(x, "x must not be null")` at entry points, and use `Optional` for "might be absent" return values (covered later).

### 5. Default values for fields, but not for locals

Fields are auto-initialised. Local variables are not, and the compiler refuses to let you read one before you assign it:

```java
int x;
System.out.println(x);
Object o;
o.toString();
```

```output
Bad.java:1: error: variable x might not have been initialized
Bad.java:1: error: variable o might not have been initialized
```

Why the difference? Fields live inside an object that the JVM zeroes at creation. Locals live on the stack, and Java would rather give you a compile error than let you read leftover garbage.

### 6. Creating an object without assigning it (anonymous object)

```java
new Dog().bark();   // builds a Dog, uses it once, never stores a reference
```

```output
null says woof
```

This is legal and handy for one-shot use. The object becomes unreachable right after the statement, so it is eligible for garbage collection. Writing just `new Dog();` also compiles, though it is rarely useful (unless the constructor does something).

### 7. Re-assigning a reference orphans the old object

```java
Dog old = new Dog(); old.name = "old";
old = new Dog();               // the first Dog now has no references
System.out.println(old.name);
```

```output
null
```

The first dog is now unreachable and can be garbage collected. Setting a reference to `null` (`old = null;`) has the same effect. In everyday code you almost never need to do that by hand because locals vanish when the method ends.

### 8. Field vs local/parameter name shadowing

```java
class Shadow {
    int x = 1;
    void set(int x)  { x = 50; }        // assigns to the parameter only
    void set2(int x) { this.x = x; }    // assigns to the field
}
Shadow s = new Shadow();
s.set(7);   System.out.println(s.x);
s.set2(7);  System.out.println(s.x);
```

```output
1
7
```

Inside `set`, the name `x` means the *nearest* variable, which is the parameter. The field is hidden ("shadowed"). The compiler will not warn you. Use `this.x` whenever a parameter has the same name as a field.

### 9. Arrays of objects hold `null`s, not objects

```java
Dog[] arr = new Dog[3];
System.out.println(java.util.Arrays.toString(arr));
```

```output
[null, null, null]
```

`new Dog[3]` builds an array of three *remote controls*, none of them connected. No `Dog` has been created. You must create each one (`arr[i] = new Dog();`) before using it, otherwise `arr[1].bark()` throws an NPE (see edge case 4).

### 10. Creating objects in a loop

```java
for (int i = 0; i < 3; i++) {
    Dog t = new Dog();       // a NEW object each time round
    t.name = "d" + i;
    arr[i] = t;
}
System.out.println(arr[2].name);
```

```output
d2
```

The variable `t` is re-created each iteration, but each `new Dog()` is a separate object, kept alive because the array now references it. A classic bug is creating the object *outside* the loop and adding that single object three times: you end up with three references to **one** dog.

### 11. A class with no fields is fine

```java
class Greeter {
    void hello() { System.out.println("hello"); }
}
```

It has behaviour but no data. Such classes are common (services, utilities). Even an empty `class Empty {}` can be instantiated.

### 12. Printing an object with no `toString()`

```java
System.out.println(new Dog());
```

```output
A$Dog@1f32e575
```

You get `ClassName@hashInHex` (the number differs on each run). It is not useful, so override `toString()` to print something readable. That is a topic of its own later.

## Recap

- A **class** is a blueprint (written once); an **object** is a real instance made with `new` (as many as you like).
- Variables of class type hold **references** (addresses), not the object itself. Objects live on the heap, locals on the stack.
- `b = a` copies the reference, so both point to the same object. `==` compares references, not contents.
- Java is always pass-by-value; for objects the value is the reference, so methods can mutate the object but cannot re-point the caller's variable.
- Fields get default values (`0`, `false`, `null`); local variables get none and must be assigned before use.
- Using a `null` reference gives `NullPointerException`; Java 14+ tells you exactly which expression was null.
- `this` means "the current object" and fixes name clashes between fields and parameters.
- Unreachable objects are cleaned up by the garbage collector; there is no `delete`.

## Check yourself

:::qa What does this print?
```java
Dog a = new Dog(); a.name = "A";
Dog b = a;
b = new Dog(); b.name = "B";
System.out.println(a.name);
```
It prints `A`. `b = a` makes both point to the first dog, but `b = new Dog()` re-points only `b` at a new dog. `a` still points to the first one, whose name is `A`.
:::

:::qa Why does `reassign(bx)` (which does `b = new Box()` inside) not change the caller's `bx`?
Because Java passes a *copy* of the reference. Re-assigning the parameter only changes the local copy. The caller's variable still points to the original object.
:::

:::qa Which of these compile: `int x; print(x);` and a field `int y;` printed in a method?
The first does not compile ("variable x might not have been initialized") because locals have no default value. The second compiles and prints `0` because fields get default values.
:::

:::qa After `Dog[] arr = new Dog[3];`, how many Dog objects exist, and what does `arr[0].bark()` do?
Zero `Dog` objects exist, only an array with three `null` slots. `arr[0].bark()` throws a `NullPointerException`.
:::

:::qa When does an object become eligible for garbage collection?
When it is no longer reachable from any live variable, for example after its only reference was re-assigned, set to `null`, or went out of scope.
:::
