---
title: Generics
summary: Write one class or method that works safely with many types, and let the compiler catch type mistakes before the program runs.
level: intermediate
---

## Why do we need this?

Imagine a row of unlabelled boxes in a warehouse. You put a shoe in one, a laptop in another, and a cat in a third. Later someone asks for "the shoe box", grabs the cat box by mistake, and gets scratched. That is what Java collections were like before Java 5.

Before generics, a list could hold *anything*, so it only promised to give you back an `Object`:

```java
// ❌ bad: the "raw" way (pre-Java 5 style)
List names = new ArrayList();
names.add("Asha");
names.add(42);                      // compiler: "sure, why not"
String first = (String) names.get(0);   // cast needed every time
String second = (String) names.get(1);  // 💥 ClassCastException at RUNTIME
```

Two pains: you must write a **cast** every time you read, and a wrong type is only discovered when that exact line runs, maybe on a customer's machine at 3 a.m.

The other option was to write `IntBox`, `StringBox`, `DogBox`... one copy per type. That is a lot of copy-paste.

Generics fix both. You write the class **once** with a placeholder type (`T`), and each user says which type they want: `List<String>`. Now the compiler checks every `add` and `get`, so wrong types become **compile errors**, and the casts disappear.

:::why
Generics move type mistakes from "crash at runtime" to "red squiggle at compile time", and let you write one piece of code that works for many types without casts or copy-paste.
:::

## The idea in plain words

Think of a **labelled storage box**. The box design is the same for everyone, but when you buy one you stick a label on it: "SHOES ONLY". From then on, the box refuses anything else, and when you open it you already know what is inside, so there is no guessing.

In Java:

- `Box<T>` is the *box design*. `T` is a blank on the label (a **type parameter**).
- `Box<String>` is a box with the label filled in (a **parameterized type**).
- The compiler is the warehouse guard who checks labels.

There is one twist you must understand to survive the edge cases: **the label only exists at compile time.** After the guard has checked everything, the labels are peeled off and the JVM only sees plain `Object` boxes. This is called **type erasure**. Almost every strange rule about generics (no `new T()`, no `List<int>`, no `instanceof List<String>`) comes from this one fact.

```text
 source code                 compile                 at runtime (JVM)
 List<String>   --------->  checks types  ------->  List   (label gone)
 Box<Integer>   --------->  adds casts    ------->  Box    (holds Object)
```

## How it works

### A generic class

```java title="Box.java"
public class Box<T> {
    private T value;
    public Box(T value) { this.value = value; }
    public T get() { return value; }
    public void set(T value) { this.value = value; }
}
```

```java
Box<String> b = new Box<>("hi");   // <> is the "diamond": compiler infers String
System.out.println(b.get().length());  // no cast needed
```

```output
2
```

`T` is just a name. By convention: `T` type, `E` element, `K`/`V` key/value, `N` number, `R` result. You can have several: `Pair<A, B>`.

The `<>` on the right side is the **diamond**. You do not repeat `String`; the compiler infers it from the left. With `var` you can also write `var m = new HashMap<String, List<Integer>>();`.

### A generic method

A method can have its own type parameter, written **before the return type**. It does not need a generic class.

```java
static <T> List<T> listOf(T a, T b) {
    return new ArrayList<>(Arrays.asList(a, b));
}

List<String> ls = listOf("x", "y");              // T inferred as String
List<String> e  = Collections.<String>emptyList(); // explicit "type witness" (rarely needed)
```

A **static generic factory method** (like `List.of(...)`, `Optional.of(...)`) is the same idea: the class itself is not generic, but the method is.

### Bounded types: "T must be something specific"

Plain `T` could be anything, so you can only call `Object` methods on it. If you need `compareTo`, say so with a **bound**:

```java
static <T extends Comparable<T>> T max(T a, T b) {
    return a.compareTo(b) >= 0 ? a : b;
}

System.out.println(max(3, 7) + " " + max("apple", "banana"));
```

```output
7 banana
```

`extends` here means "is, or implements" (it is used for both classes and interfaces). Calling `max(new Object(), new Object())` fails at compile time:

```output
error: method mx in class E14 cannot be applied to given types;
  reason: inference variable T has incompatible bounds
    upper bounds: Comparable<T>
    lower bounds: Object
```

You can require several things with `&`: `<T extends Number & Comparable<T>>` means "T is a Number *and* Comparable". (Class first, then interfaces.)

### Generic interfaces

```java
interface Repo<T, ID> {
    T find(ID id);
    void save(T t);
}
class UserRepo implements Repo<User, Long> { /* ... */ }
```

`Comparable<T>`, `Comparator<T>`, `List<E>`, `Function<T, R>` are all generic interfaces. You will meet this pattern constantly in Spring (`JpaRepository<User, Long>`).

### Wildcards: `?`, `? extends`, `? super`

Sometimes you do not care *which* type a list holds, or you want to accept a *family* of types.

| Syntax | Meaning | You can... |
|---|---|---|
| `List<?>` | list of "something unknown" | read as `Object`; add only `null` |
| `List<? extends Number>` | list of Number **or a subtype** | **read** as `Number`; cannot add (except `null`) |
| `List<? super Integer>` | list of Integer **or a supertype** | **add** `Integer`; reads come out as `Object` |

```java
static double sum(List<? extends Number> nums) {   // accepts List<Integer>, List<Double>...
    double s = 0;
    for (Number n : nums) s += n.doubleValue();
    return s;
}
System.out.println(sum(List.of(1, 2.5, 3L)));

static void addInts(List<? super Integer> out) {  // accepts List<Integer>, List<Number>, List<Object>
    out.add(1); out.add(2);
}
```

```output
6.5
```

### PECS: Producer Extends, Consumer Super

A memory trick. If a parameter **produces** values for you to read, use `? extends`. If it **consumes** values you hand it, use `? super`.

```java
static <T> void copy(List<? super T> dest, List<? extends T> src) {
    for (T t : src) dest.add(t);     // src produces, dest consumes
}

List<Object> objs = new ArrayList<>();
copy(objs, List.of("a", "b"));       // copy Strings into a List<Object>
System.out.println(objs);
```

```output
[a, b]
```

Without wildcards, `copy(List<T>, List<T>)` would refuse `List<Object>` + `List<String>`. PECS is how `Collections.copy` and `Collections.addAll` are declared in the JDK.

### Type inference

The compiler works out type arguments from context: the diamond `<>`, method arguments (`listOf("x","y")` gives `T = String`), and lambda targets. You only write them explicitly when inference fails or you want to be clear.

## Edge cases & gotchas

### 1. Type erasure: the JVM never sees `List<String>`

The compiler checks the labels, inserts casts where needed, then **erases** the type arguments. `T` becomes its bound (or `Object`). You can see it with reflection:

```java
static <T extends Comparable<? super T>> T maxOf(Collection<? extends T> c) { ... }
// toGenericString()  -> the source-level signature (kept as metadata)
// toString()         -> what the JVM really has
```

```output
static <T extends java.lang.Comparable<? super T>> T G2.maxOf(java.util.Collection<? extends T>)
  static java.lang.Comparable G2.maxOf(java.util.Collection)
```

Also, two lists of different "types" are the *same class* at runtime:

```java
System.out.println(new ArrayList<String>().getClass() == new ArrayList<Integer>().getClass());
```

```output
true
```

:::edge Surprise: generics are a compile-time feature
There is no `List<String>` class in the running JVM. Everything below follows from this.
:::

### 2. You cannot do `new T()`

```java
static <T> T make() { return new T(); }
```

```output
error: unexpected type
  required: class
  found:    type parameter T
```

At runtime `T` is gone, so the JVM would not know which constructor to call. **Fix:** pass a `Class<T>` token, which *is* available at runtime:

```java
static <T> T create(Class<T> c) throws Exception {
    return c.getDeclaredConstructor().newInstance();
}
System.out.println(create(StringBuilder.class).append("made"));
```

```output
made
```

This "type token" pattern is everywhere in Spring and Jackson: `mapper.readValue(json, User.class)`, `ctx.getBean(Foo.class)`.

### 3. No generic array creation

```java
static <T> T[] make() { return new T[3]; }          // error: generic array creation
List<String>[] l = new List<String>[2];             // error: generic array creation
```

Why? Arrays are **reified** (they know their element type at runtime and check stores), but generics are erased. Mixing them would let you cheat the checks. **Fixes:** use `List<List<String>>`, `ArrayList<T>`, or (if you must) an unchecked cast: `(List<String>[]) new List[2]` with `@SuppressWarnings("unchecked")`.

### 4. No primitives as type arguments

```java
List<int> l;   // error: unexpected type; required: reference, found: int
```

Type arguments must be reference types because erasure turns them into `Object`. Use wrappers: `List<Integer>`. Java **autoboxes** `int` to `Integer` for you, but that costs memory and time (see the wrapper-classes topic). For heavy numeric work, prefer `int[]` or `IntStream`.

### 5. `instanceof List<String>` is illegal

```java
Object o = new ArrayList<String>();
if (o instanceof List<String>) { }
```

```output
error: Object cannot be safely cast to List<String>
```

At runtime the `<String>` part does not exist, so the JVM could only check `instanceof List`. Use `o instanceof List<?>` (always legal).

### 6. Overloads that clash after erasure

```java
static void m(List<String> l)  { }
static void m(List<Integer> l) { }
```

```output
error: name clash: m(List<Integer>) and m(List<String>) have the same erasure
```

Both become `m(List)`. Rename one of them.

### 7. `List<Object>` is NOT a supertype of `List<String>` (invariance)

```java
List<Object> lo = new ArrayList<String>();
```

```output
error: incompatible types: ArrayList<String> cannot be converted to List<Object>
```

Why is this good? If it were allowed, you could write `lo.add(42)` and sneak an `Integer` into a list that is really a list of Strings. For the same reason `List<Apple>` is not a `List<Fruit>`. Use `List<? extends Fruit>` when you only need to read.

**Arrays are the opposite**: they are *covariant* (`String[]` is an `Object[]`), and that hole is plugged only at runtime:

```java
Object[] arr = new String[1];
arr[0] = 1;   // compiles!
```

```output
java.lang.ArrayStoreException: java.lang.Integer
```

:::interview
"Why are arrays covariant but generics invariant?" Arrays were designed in Java 1.0 before generics and check stores at runtime (`ArrayStoreException`). Generics are erased, so they cannot check at runtime, so the compiler must be strict.
:::

### 8. Raw types, unchecked warnings and heap pollution

A **raw type** is a generic class used without type arguments (`List` instead of `List<String>`). It exists only for old code. It switches the generic checks off, and the compiler warns: `unchecked call to add(E) as a member of the raw type List`.

```java
List<String> strs = new ArrayList<>();
List raw = strs;               // legal, just warns
raw.add(42);                   // the list is now "polluted"
System.out.println("added 42 to List<String>, size=" + strs.size());
String s = strs.get(0);        // the hidden cast fails HERE, far from the real bug
```

```output
added 42 to List<String>, size=1
class java.lang.Integer cannot be cast to class java.lang.String (java.lang.Integer and java.lang.String are in module java.base of loader 'bootstrap')
```

This is **heap pollution**: a variable of type `List<String>` holds something that is not all Strings. The crash happens on a *later, innocent* line. **Rule:** never use raw types in new code, and treat every unchecked warning as a possible bug. If you must suppress one, use `@SuppressWarnings("unchecked")` on the smallest possible scope with a comment explaining why it is safe.

### 9. Static members cannot use the class's `T`

```java
public class Box<T> { static T shared; }
```

```output
error: non-static type variable T cannot be referenced from a static context
```

`T` belongs to each *instance* (`Box<String>` vs `Box<Integer>`), but a static field is shared by all of them. A static *method* can declare its own `<T>`, independent of the class's.

### 10. No generic exceptions, no `catch (T e)`

```java
class MyEx<T> extends Exception { }   // error: a generic class may not extend java.lang.Throwable
try { } catch (T e) { }               // error: unexpected type
```

The JVM picks a `catch` block by runtime class, which would be erased. (You *can* write `<X extends Throwable> void f() throws X`, a trick used by `Optional.orElseThrow`.)

### 11. Wildcards: you cannot write to `? extends`, and `?` cannot swap

```java
List<? extends Number> l = new ArrayList<Integer>();
l.add(1);   // error: int cannot be converted to CAP#1
```

The compiler only knows "some unknown subtype of Number". It might be a `List<Double>`, so adding `1` could corrupt it. `CAP#1` is the compiler's name for that unknown type, called a **capture**.

The same limit blocks a simple swap on `List<?>`:

```java
static void swap(List<?> l) { l.set(0, l.get(1)); }   // error: Object cannot be converted to CAP#1
```

**Fix: the wildcard-capture helper.** Delegate to a generic method; the compiler then captures `?` as a named type `E`:

```java
static void swapAny(List<?> l) { swapHelper(l); }
private static <E> void swapHelper(List<E> l) {
    E t = l.get(0); l.set(0, l.get(1)); l.set(1, t);
}
// swapAny(List.of(1,2,3) as ArrayList) -> [2, 1, 3]
```

For `? super Integer`, reads come back only as `Object`: `Integer i = l.get(0)` fails to compile.

### 12. Recursive bounds and `T extends A & B`

`<T extends Comparable<T>>` mentions T inside its own bound. That is fine: it reads "T can be compared to other Ts". A popular form is the self-typed builder:

```java
abstract class Animal<SELF extends Animal<SELF>> implements Comparable<SELF> {
    int age;
    abstract SELF self();
    SELF older() { age++; return self(); }      // chain keeps the subtype
    public int compareTo(SELF o) { return Integer.compare(age, o.age); }
}
class Dog extends Animal<Dog> { Dog self() { return this; } }

System.out.println(new Dog().older().older().age);   // 2
```

For more flexibility the JDK writes `<T extends Comparable<? super T>>` so that a `Child` can be compared using its `Parent`'s `compareTo` (this is PECS again: the comparable *consumes* a T).

With an intersection (`Number & Comparable<T>`), the erasure uses the **first** bound, so put the class first.

### 13. "Reified generics don't exist": the TypeReference trick

`List<String>` is erased, so a library like Jackson cannot learn "list of String" from `List.class`. The trick: an anonymous subclass `new TypeRef<List<String>>() {}` *does* keep its parent's type arguments in the class file, and reflection can read them:

```java
static abstract class TypeRef<T> {
    final Type type;
    protected TypeRef() {
        type = ((ParameterizedType) getClass().getGenericSuperclass())
                   .getActualTypeArguments()[0];
    }
}
System.out.println(new TypeRef<List<String>>() {}.type);
```

```output
java.util.List<java.lang.String>
```

The `{}` matters: it makes a real subclass, and subclass declarations keep their generic information. Jackson's `TypeReference<T>` and Spring's `ParameterizedTypeReference<T>` (used with `RestTemplate`) work exactly this way.

### 14. `var` with diamond and anonymous classes

`var x = new ArrayList<>();` infers `ArrayList<Object>` (there is nothing to infer from), so give a target type or arguments. Since Java 9, diamond is allowed with anonymous classes (`new Comparator<>() { ... }`). And `var` can hold an anonymous type with extra members:

```java
var anon = new Object() { int hidden = 5; };
System.out.println(anon.hidden);   // 5 – only possible with var
```

:::tip
When in doubt about wildcards: use `List<? extends T>` as a parameter you only **read**, `List<? super T>` as one you only **write**, and a plain `List<T>` when you do both.
:::

## Recap

- Generics give **compile-time type safety** and remove casts; one class serves many types.
- Declare `<T>` on a class or **before the return type** of a method. Bounds: `T extends Comparable<T>`, `T extends A & B`.
- **Invariance:** `List<Dog>` is not a `List<Animal>`. Use wildcards: `? extends` to read (producer), `? super` to write (consumer). That is PECS.
- **Type erasure:** type arguments vanish at runtime, so no `new T()`, no `new T[]`, no `instanceof List<String>`, no `List<int>`, no static use of `T`, and same-erasure overloads clash.
- Raw types switch the checks off and cause **heap pollution**: the `ClassCastException` shows up on a later line. Avoid them; respect unchecked warnings.
- To get runtime type info, pass a `Class<T>` token or use the anonymous-subclass trick (`TypeReference`).

## Check yourself

:::qa Why does this fail to compile, and how would you read from it safely? `List<? extends Number> l = new ArrayList<Integer>(); l.add(5);`
The compiler only knows the list holds "some subtype of Number". It could really be a `List<Double>`, so adding an `Integer` could break it. Reading is safe: `Number n = l.get(0);`. If you need to write, use `List<? super Integer>` or `List<Number>`.
:::

:::qa What does this print, and where does the exception happen? `List<String> s = new ArrayList<>(); ((List) s).add(42); System.out.println(s.size()); String x = s.get(0);`
It prints `1` (the raw `add` succeeds because after erasure the list stores `Object`). The `ClassCastException` is thrown on the last line, when the compiler-inserted cast `(String)` runs. This is heap pollution.
:::

:::qa Why can't you write `new T[10]` or `new ArrayList<String>[10]`?
Arrays must know their exact element type at runtime to check every store (`ArrayStoreException`). Generics are erased, so `T` or `List<String>` is not a real runtime type, and the array could not enforce its promise. Use `List<T>`, or an unchecked cast from `new Object[10]` / `new List[10]` if you really must.
:::

:::qa Do `void m(List<String> a)` and `void m(List<Integer> a)` count as valid overloads?
No. After erasure both are `m(List)`, so the compiler reports a "name clash: same erasure". Rename one method.
:::

:::qa Which wildcard do you use for `Collections.copy(dest, src)` and why?
`copy(List<? super T> dest, List<? extends T> src)`. The source *produces* values (extends), the destination *consumes* them (super). That is PECS, and it lets you copy `List<String>` into `List<Object>`.
:::
