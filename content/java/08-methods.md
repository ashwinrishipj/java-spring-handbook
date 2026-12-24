---
title: Methods
summary: Define and call methods, overload and varargs rules, recursion, and why Java is always pass-by-value, with every classic trap.
level: beginner
---

## Why do we need this?

Imagine you need to calculate a discount in five different places of your program. Without methods you would copy and paste the same lines five times:

```java
// ❌ copy-paste
double d1 = price1 > 100 ? price1 * 0.9 : price1;
double d2 = price2 > 100 ? price2 * 0.9 : price2;
double d3 = price3 > 100 ? price3 * 0.9 : price3;
// the rules change to 15% off... now fix it in every copy and hope you found them all
```

A **method** is a named, reusable block of code. You write the logic **once**, give it a name, and call it wherever you need it.

```java
// ✅ one place to read, test and fix
static double discounted(double price) { return price > 100 ? price * 0.9 : price; }
```

Methods give you three big wins:

1. **Reuse**: write once, call many times.
2. **Readability**: `calculateTax(order)` says what happens without showing how.
3. **Testability**: a small method with clear inputs and outputs is easy to check.

Methods are also where one of the most confusing topics in Java lives: what *exactly* happens to your variables when you pass them in. We will settle that for good.

:::why
Methods let you name a piece of logic and reuse it, which keeps code short, readable, and fixable in one place.
:::

## The idea in plain words

A method is a **vending machine**. You put in some coins (the **parameters**), press a button (the **call**), and out comes a snack (the **return value**). You do not need to know what is inside; you only need to know what goes in and what comes out.

```text
 arguments ---> [ methodName(parameters) ] ---> return value
   (3, 4)             add                            7
```

One crucial rule about the coins: when you call a method, Java hands it a **photocopy** of every argument. The method can scribble on the photocopy, but your original is untouched. This is called **pass-by-value**, and Java uses it **always**, with no exceptions.

For objects there is a twist. What gets photocopied is the *address* (the reference), not the object. So the method gets its own copy of the address, and both addresses lead to the **same house**. The method can renovate the house (change the object), but it cannot move your address book entry to a different house.

## How it works

### Anatomy of a method

```java
public static int add(int a, int b) {
    int sum = a + b;
    return sum;
}
```

| Part | Example | Meaning |
|---|---|---|
| Modifiers | `public static` | who can call it, and whether it belongs to the class |
| Return type | `int` | type of the value handed back (`void` = nothing) |
| Name | `add` | `camelCase`, usually a verb |
| Parameters | `(int a, int b)` | inputs: type and name each |
| Body | `{ ... }` | the code |
| `return` | `return sum;` | ends the method and gives the value back |

Calling it:

```java
int r = add(3, 4);      // 3 and 4 are the arguments
System.out.println(r);
```

```output
7
```

*Parameters* are the names in the definition; *arguments* are the actual values at the call. A method that returns `void` can use a bare `return;` to leave early.

### `return`

- The returned value must be compatible with the declared return type.
- Every possible path through a non-void method must return (or throw).
- A method can have several `return` statements.

### Pass-by-value, proved

Primitives first:

```java
static void swap(int a, int b) { int t = a; a = b; b = t; }
static void bump(int x) { x++; }

int a = 1, b = 2;
swap(a, b);
System.out.println(a + " " + b);
int n = 5; bump(n);
System.out.println(n);
```

```output
1 2
5
```

The classic **swap that fails**: `swap` swapped its own photocopies. The caller's `a` and `b` never changed. A method can never change a caller's primitive variable.

Now objects:

```java
static void bumpArr(int[] x) { x[0]++; }
static void reassignArr(int[] a) { a = new int[]{99}; }

int[] arr = {5};
bumpArr(arr);
System.out.println(arr[0]);     // changed!
reassignArr(arr);
System.out.println(arr[0]);     // not replaced
```

```output
6
6
```

- `bumpArr` used its copy of the address to walk to the real array and change an element. The caller sees it.
- `reassignArr` pointed its *own copy* of the address at a brand-new array. The caller's variable still points at the old one.

```text
 caller:  arr ----+
                   +--> [ 6 ]      bumpArr: x[0]++ edits THIS array
 method:  x   ----+

 reassignArr: a -----> [ 99 ]      only the method's copy moves; arr unchanged
```

The same with `StringBuilder`:

```java
static void reassign(StringBuilder sb) { sb = new StringBuilder("new"); }
static void mutate(StringBuilder sb)   { sb.append("!"); }

StringBuilder sb = new StringBuilder("old");
reassign(sb);
System.out.println(sb);
mutate(sb);
System.out.println(sb);
```

```output
old
old!
```

And the object version of the failing swap:

```java
static void swapP(P a, P b) { P t = a; a = b; b = t; }                 // fails
static void swapContents(P a, P b) { int t = a.v; a.v = b.v; b.v = t; } // works

swapP(p1, p2);          // p1.v=1, p2.v=2 : unchanged
swapContents(p1, p2);   // now p1.v=2, p2.v=1
```

```output
1 2
2 1
```

:::edge
Java is **always pass-by-value**. For objects, the value being copied is the *reference*. "Pass by reference" (the method can re-point your variable) does not exist in Java.
:::

Strings behave like primitives here because they are immutable: `static void changeStr(String s) { s = s + "x"; }` leaves the caller's string alone.

### Overloading

Several methods can share a name if their **parameter lists differ** (number, types or order):

```java
static int area(int side)          { return side * side; }
static int area(int w, int h)      { return w * h; }
static double area(double radius)  { return Math.PI * radius * radius; }
```

Java picks the version at **compile time** from the argument types. This is why `println` accepts anything: it has many overloads.

### Varargs

`type... name` accepts zero or more values, and inside the method it is an array:

```java
static int count(String... xs) { return xs.length; }
count();            // 0
count("a", "b");    // 2
count(new String[]{"x"});   // 1: an array is passed straight through
```

Rules: it must be the **last** parameter, and there can be only one.

### Recursion

A method that calls itself. It needs a **base case** (when to stop) and progress toward it.

```java
static int fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }
```

```text
fact(4) = 4 * fact(3)
              = 3 * fact(2)
                    = 2 * fact(1)
                          = 1          <- base case
```

Each call gets its own stack frame holding its own `n`, which is why the calls do not mix up. Great for trees, folders, and divide-and-conquer; for simple counting a loop is usually better.

### Method scope

Parameters and variables declared inside a method exist only while that call runs. Every call gets fresh copies. Two different methods can use the same variable names with no conflict.

### Static methods (preview)

`static` methods belong to the class, so you call them as `Math.max(1, 2)` or just `add(3, 4)` from another static method. Methods without `static` need an object (`obj.method()`). You will meet this in the OOP section. For now, since `main` is static, helper methods you call directly from `main` must be `static` too:

```text
error: non-static method inst() cannot be referenced from a static context
```

## Edge cases & gotchas

### Overload resolution order

When several overloads could fit, Java tries these phases in order and stops at the first that finds a match:

1. **Exact match or widening** (primitive widening, subclass to superclass), no boxing.
2. **Boxing/unboxing** (int to Integer).
3. **Varargs.**

```java
show(5);                    // int
byte bt = 1; show(bt);      // int  (byte widens to int)
char ch = 'c'; show(ch);    // int  (char widens to int)
show(1L);                   // long
show(1f);                   // double (float widens to double)
show(Integer.valueOf(5));   // Integer
show("s");                  // Object
show();                     // varargs
show(1, 2);                 // varargs
```

```output
int
int
int
long
double
Integer
Object
varargs
varargs
```

(with overloads `show(int)`, `show(long)`, `show(double)`, `show(Integer)`, `show(Object)`, `show(int...)`). The most specific one in the earliest phase wins. Other classic results:

```java
static void w(long x)      { System.out.println("w long"); }
static void w(Integer x)   { System.out.println("w Integer"); }
w(5);       // w long: widening beats boxing

static void w2(Integer x)  { System.out.println("w2 Integer"); }
static void w2(int... x)   { System.out.println("w2 varargs"); }
w2(5);      // w2 Integer: boxing beats varargs

static void w3(Object o)   { System.out.println("w3 Object"); }
static void w3(int... x)   { System.out.println("w3 varargs"); }
w3(5);      // w3 Object: boxing+widening beats varargs
```

```output
w long
w2 Integer
w3 Object
```

### Passing `null` to overloaded methods

```java
static void p(String s) { System.out.println("String"); }
static void p(Object o) { System.out.println("Object"); }
p(null);                  // String (most specific)
p((Object) "s");          // Object (the cast decides)
```

```output
String
Object
```

With `String` and `Object`, `null` goes to `String` because `String` is more specific. But with two **unrelated** types the compiler cannot choose:

```java
static void p(String s) { }
static void p(StringBuilder s) { }
p(null);
```

```output
E.java:13: error: reference to p is ambiguous
  both method p(String) in E and method p(StringBuilder) in E match
```

Fix: cast, `p((String) null)`.

### Overloading by return type is not allowed

```java
static int f(int a)    { return a; }
static double f(int a) { return a; }
```

```output
E.java:3: error: method f(int) is already defined in class E
```

The compiler chooses a method from the **call**, and the call (`f(3);`) does not say what return type you want. Parameter types must differ. Changing only parameter *names* or modifiers does not count either.

### Ambiguous calls

```java
static void k(int a, long b) { }
static void k(long a, int b) { }
k(1, 2);      // reference to k is ambiguous
```

```java
static void v(int... a) { }
static void v(Integer... a) { }
v(1, 2);      // reference to v is ambiguous
```

Both overloads fit equally well, so Java refuses to guess. Rename the methods or make the types clearer.

### Varargs with `null`, zero args and arrays

```java
static int count(String... xs) { return xs == null ? -1 : xs.length; }
System.out.println(count() + " " + count("a", "b") + " " + count(new String[]{"x"})
    + " " + count((String[]) null) + " " + count((String) null));
```

```output
0 2 1 -1 1
```

- No arguments gives an **empty** array (never null).
- Passing an array hands it over directly (no wrapping).
- `count((String[]) null)` passes a null array; `count((String) null)` makes an array holding one null. With a bare `count(null)` the compiler warns about the ambiguity and passes a **null array**, which can cause an NPE inside.
- A varargs parameter shares the array with the caller if you pass one, so modifying it inside changes the caller's array.

You can combine fixed and varargs parameters, and `v1(1)` is legal (no extras): `static void v1(int a, String... rest)`.

### Missing return, unreachable code

```java
static int g(int x) { if (x > 0) { return 1; } }
```

```output
E.java:2: error: missing return statement
```

If `x <= 0`, the method falls off the end without returning. Add an `else` or a final `return`. The reverse also fails: a statement after `return` is `unreachable statement`. A method like `static int h() { while (true) { } }` needs no return, because the compiler knows the loop never ends.

### Parameters can be reassigned (unless `final`)

```java
static int add(final int a) { a = 5; return a; }
```

```output
E.java:3: error: final parameter a may not be assigned
```

A parameter is just a local variable initialised with the argument. Reassigning it is legal (it only changes the copy), but many teams mark parameters `final` or avoid reassigning them for clarity.

### Recursion without a base case: `StackOverflowError`

```java
static int noBase(int n) { return noBase(n - 1); }
noBase(5);
```

```output
StackOverflowError null
```

Every call pushes a frame onto the **stack**, a limited chunk of memory (often enough for roughly 10,000 to 20,000 simple calls). With no base case, or a base case that is never reached (for example `n == 0` when `n` starts negative), the stack fills up and Java throws `StackOverflowError`. You can catch it, but you should fix the logic instead.

### Naive recursion can be exponentially slow

```java
static int calls = 0;
static int fibCount(int n) { calls++; return n < 2 ? n : fibCount(n - 1) + fibCount(n - 2); }
fibCount(20);
System.out.println("calls for fib(20) = " + calls);
```

```output
calls for fib(20) = 21891
```

`fib(20)` makes 21,891 calls; `fib(40)` would make over 300 million, because the same sub-problems are recomputed again and again. **Memoization** (remember results you already computed) turns this into linear time:

```java
static long fibM2(int n, long[] cache) {
    if (n < 2) return n;
    if (cache[n] != 0) return cache[n];
    return cache[n] = fibM2(n - 1, cache) + fibM2(n - 2, cache);
}
System.out.println(fibM2(50, new long[51]));
```

```output
12586269025
```

Also watch the **numbers**: `fact(13)` overflows `int` and returns `1932053504`; even `long` overflows at `factL(21)`. For big values use `BigInteger`.

### Return type covariance (preview)

An overriding method may return a **more specific** type:

```java
static class Animal { Animal self() { return this; } }
static class Dog extends Animal {
    @Override Dog self() { return this; }   // narrower return type is allowed
    void bark() { System.out.println("woof"); }
}
new Dog().self().bark();       // no cast needed
```

```output
woof
```

You will use this when we cover inheritance.

### Returning internals exposes them

```java
class Bag {
    private final List<String> items = new ArrayList<>(List.of("a"));
    List<String> getItems() { return items; }             // ❌ leaks internals
    List<String> safe()     { return List.copyOf(items); } // ✅ read-only copy
}
bag.getItems().add("hacked");
System.out.println(bag.getItems());
```

```output
[a, hacked]
```

`private` protects the field *name*, not the object. If a getter returns the list itself, any caller can change it. Return a copy or an unmodifiable view. (`List.copyOf(items).add("x")` throws `UnsupportedOperationException`.) The same applies to returning arrays.

### Long parameter lists smell

```java
createUser("Asha", "Rao", 30, "a@b.com", true, false, "IN", null);   // what is the 6th?
```

When a method takes more than 3 or 4 parameters, the call becomes unreadable and easy to get wrong (two `boolean`s in a row!). Group related values into an object, or use the **Builder** pattern (see the design patterns topic):

```java
User.builder().firstName("Asha").lastName("Rao").age(30).build();
```

### Methods cannot be defined inside methods

Java has no nested named methods (use a lambda or a helper method instead). Also a method must be inside a class, and a `void` method cannot be used as a value: `int r = voidM();` gives `incompatible types: void cannot be converted to int`.

## Recap

- A method has modifiers, return type, name, parameters and a body; every path of a non-void method must return.
- Java is **always pass-by-value**. For objects the copied value is the reference: you can mutate the object, but you cannot re-point the caller's variable.
- A swap method on two `int`s (or two object variables) cannot work; swap contents or return values.
- Overloading means same name, different parameters (never just a different return type); it is resolved at compile time.
- Resolution order: exact/widening, then boxing, then varargs. Ambiguity is a compile error.
- Varargs is an array in disguise: zero args gives an empty array, and `null` needs care.
- Recursion needs a base case, can overflow the stack, and may repeat work (use memoization).
- Do not leak internal mutable objects from getters.

## Check yourself

:::qa Why does a `swap(int a, int b)` method not swap the caller's variables?
Java passes copies of the argument values. `swap` exchanges its own local copies; the caller's variables are untouched.
:::

:::qa What do `reassign(sb)` and `mutate(sb)` do to the caller's `StringBuilder`, given `reassign` does `sb = new StringBuilder("new")` and `mutate` does `sb.append("!")`?
`reassign` changes only the method's local copy of the reference, so the caller sees no change. `mutate` uses the reference to modify the shared object, so the caller sees the appended `!`.
:::

:::qa Which overload runs? `void f(long x)`, `void f(Integer x)`, call `f(5)`.
`f(long)`. Widening (int to long) is tried before boxing (int to Integer).
:::

:::qa Can you have `int f(int a)` and `double f(int a)` in one class? Why or why not?
No. Overloads are chosen by parameter types, not return type. It fails with "method f(int) is already defined".
:::

:::qa What happens with `static int f(int n) { return f(n - 1); }`?
There is no base case, so each call adds a stack frame until the stack is full and a `StackOverflowError` is thrown.
:::
