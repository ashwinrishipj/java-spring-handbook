---
title: Variables & Data Types
summary: Primitive and reference types, variable kinds and scope, literals, var, constants, and the number traps (overflow, 0.1+0.2, NaN).
level: beginner
---

## Why do we need this?

A program is mostly about remembering things: a user's age, a price, a name, whether a door is open. To remember something, the computer needs to know **how much space** to set aside and **what the bits mean**. The same 32 bits could be the number `1078530011`, the decimal `3.14159...`, or four letters.

Without types, you would have to track all of that by hand:

```java
// ❌ Imagine a language where you must remember what each box holds
box1 = 42;          // is this an age? a price in cents? a letter code?
box2 = box1 + 3.5;  // are we allowed to add a number and a decimal?
box3 = "hello" * 2; // nonsense, but nobody stops you
```

Java is **statically typed**: every variable has a type that is fixed when you write it. The compiler then catches nonsense (`"hello" * 2`) before the program ever runs, picks the right amount of memory, and makes numbers fast.

The price is that you must learn the types and their limits. That is what this topic is about, especially the limits, because numbers in a computer behave differently from numbers in maths class.

:::why
Types tell the compiler how much memory a value needs and what operations make sense, so mistakes are caught at compile time instead of in production.
:::

## The idea in plain words

A **variable** is a labelled box. The **type** is the box's shape: a small box can only hold small numbers, a decimal box holds fractions, and so on. You cannot force a large item into a small box without losing something.

Java has two families of types:

```text
Primitive types                     Reference types
(the value is IN the box)           (the box holds an ADDRESS)

  int age  [ 25 ]                     String name [ ---> "Asha" ]
                                      int[] marks [ ---> [90, 85, 77] ]
```

- **Primitives** hold the actual value. There are exactly eight.
- **Reference types** (classes, arrays, interfaces, enums, records) hold the *address* of an object that lives elsewhere (the heap). Think of it as a house key instead of the house.

That difference explains many "surprises" later: why `==` behaves oddly for objects, why `null` exists, and why changing a parameter inside a method sometimes affects the caller.

## How it works

### The eight primitive types

| Type | Size | Range / values | Default |
|---|---|---|---|
| `byte` | 8 bit | -128 to 127 | `0` |
| `short` | 16 bit | -32,768 to 32,767 | `0` |
| `int` | 32 bit | about -2.1 billion to 2.1 billion | `0` |
| `long` | 64 bit | about -9.2 quintillion to 9.2 quintillion | `0L` |
| `float` | 32 bit | about 7 decimal digits of precision | `0.0f` |
| `double` | 64 bit | about 15-16 decimal digits of precision | `0.0` |
| `char` | 16 bit | 0 to 65,535 (a UTF-16 code unit) | `'\u0000'` |
| `boolean` | JVM-defined | `true` or `false` | `false` |

You can ask Java for the exact limits instead of memorising them:

```java
System.out.println(Integer.MIN_VALUE + " .. " + Integer.MAX_VALUE);
System.out.println(Long.MIN_VALUE + " .. " + Long.MAX_VALUE);
System.out.println(Double.MAX_VALUE + " / " + Double.MIN_VALUE);
```

```output
-2147483648 .. 2147483647
-9223372036854775808 .. 9223372036854775807
1.7976931348623157E308 / 4.9E-324
```

Note that `Double.MIN_VALUE` is the smallest *positive* double, not the most negative one. The most negative is `-Double.MAX_VALUE`.

Rule of thumb: use `int` for whole numbers, `long` when values exceed 2 billion (ids, timestamps, money in cents), `double` for general decimals, `boolean` for yes/no, `char` for a single character. Use `byte`/`short`/`float` rarely (big arrays, binary data).

### Reference types

Anything that is not one of the eight primitives is a reference type: `String`, `int[]`, `ArrayList`, your own `Customer` class. Their default value is `null`, meaning "points to nothing".

```java
String name = "Asha";     // reference to a String object
int[] marks = {90, 85};   // reference to an array object
String missing = null;    // points to nothing
```

### Three kinds of variables

```java title="Kinds.java"
public class Kinds {
    static int counter;       // static variable: one copy for the whole class
    int instanceField;        // instance variable: one copy per object
    static String text;
    static boolean flag;

    public static void main(String[] args) {
        int local = 5;        // local variable: lives inside a method
        Kinds k = new Kinds();
        System.out.println(counter + " " + k.instanceField + " " + flag + " " + text);
    }
}
```

```output
0 0 false null
```

| Kind | Declared | Lives | Default value? |
|---|---|---|---|
| Local | inside a method or block | until the block ends | **No** (must assign before use) |
| Instance | in the class, no `static` | as long as its object | Yes (0, false, null) |
| Static | in the class, with `static` | as long as the class is loaded | Yes |

### Scope: where a variable can be seen

A variable is visible from where it is declared until the closing `}` of its block.

```java
int v = 1;
{
    int w = 2;
    System.out.println(v + w);   // 3: both visible
}
// w is gone here
for (int i = 0; i < 2; i++) { }
int i = 99;                      // fine: the loop's i is already gone
System.out.println(i);
```

```output
3
99
```

### Literals

A **literal** is a value written directly in code.

```java
int million = 1_000_000;   // underscores make big numbers readable
int hex     = 0xFF;        // hexadecimal = 255
int bin     = 0b1010;      // binary = 10
int oct     = 017;         // octal (leading 0!) = 15
long big    = 3_000_000_000L;   // L suffix for long
float f     = 1.5f;        // f suffix for float
double d    = 1e3;         // scientific = 1000.0
char c      = 'A';         // single quotes = char
char u      = '\u0041';    // unicode escape = 'A'
```

```output
1000000 255 10 15 3000000000 1.5 1000.0 AA
```

Whole-number literals are `int` by default; decimal literals are `double` by default. That small fact causes several compile errors, shown below.

### `var`: let the compiler infer the type

Since Java 10, for **local** variables you can write `var` and the compiler works out the type from the right side:

```java
var x = 10;           // int
var y = 10L;          // long
var z = 1.5;          // double
var s = "hi";         // String
var list = new java.util.ArrayList<Integer>();
```

`var` is not "dynamic typing". The type is still fixed at compile time; you just did not write it. Use it when the type is obvious from the right-hand side (`var users = new ArrayList<User>()`), avoid it when it hides information (`var data = process();`).

### Constants with `final`

```java
final int MAX_USERS = 100;
MAX_USERS = 101;     // ❌ compile error
```

```output
E.java:1: error: cannot assign a value to final variable MAX
```

Class-wide constants are usually `public static final` and named in `UPPER_SNAKE_CASE`.

## Edge cases & gotchas

### Integer overflow wraps around silently

An `int` has a fixed range. Go past the maximum and you do **not** get an error; you wrap to the other end like an odometer.

```java
int max = Integer.MAX_VALUE;
System.out.println(max + 1);
System.out.println(Integer.MIN_VALUE - 1);
long wrong = 1000 * 60 * 60 * 24 * 365 * 100;    // 100 years in ms?
long right = 1000L * 60 * 60 * 24 * 365 * 100;
System.out.println(wrong + " vs " + right);
```

```output
-2147483648
2147483647
1094004736 vs 3153600000000
```

The second case is the nasty one: the multiplication happens in `int` **first**, overflows, and only then is the result widened to `long`. Putting `long` on the left of `=` is too late. Fix: make at least one operand a `long` (`1000L`).

To make overflow loud, use `Math.addExact`, `multiplyExact`, `toIntExact`:

```java
Math.addExact(Integer.MAX_VALUE, 1);   // throws ArithmeticException: integer overflow
```

:::edge
`Integer.MAX_VALUE + 1` is `Integer.MIN_VALUE`. No exception, no warning.
:::

### `0.1 + 0.2` is not `0.3`

`float` and `double` store numbers in binary. Just as 1/3 cannot be written exactly in decimal (0.333...), 0.1 cannot be written exactly in binary.

```java
System.out.println(0.1 + 0.2);
System.out.println(0.1 + 0.2 == 0.3);
System.out.println(Math.abs(0.1 + 0.2 - 0.3) < 1e-9);
System.out.println(new java.math.BigDecimal("0.1").add(new java.math.BigDecimal("0.2")));
```

```output
0.30000000000000004
false
true
0.3
```

Never compare floating-point numbers with `==`. Compare with a small tolerance (epsilon). **Never use `double` for money**; use `BigDecimal` (built from a **String**, not from a double) or store whole cents in a `long`. We cover `BigDecimal` in its own topic.

Other precision facts: `float` only has about 7 digits, so `16777217f` prints as `1.6777216E7`, and `(double) 1.1f` is `1.100000023841858`.

### `float f = 1.5;` does not compile

```java
float f = 1.5;
```

```output
E.java:1: error: incompatible types: possible lossy conversion from double to float
```

`1.5` is a `double` literal, and `double` to `float` could lose information, so Java refuses. Write `1.5f`.

### `int x = 3000000000;` does not compile

```java
int x = 3000000000;
```

```output
E.java:1: error: integer number too large
```

The literal is an `int` by default, and 3 billion is more than `Integer.MAX_VALUE`. Fix: `long x = 3000000000L;`. Without the `L` it still fails, even though the target is a `long`, because the literal itself is read as an `int` first.

### Narrowing without a cast

```java
int i = 3.7;      // possible lossy conversion from double to int
long l = 5;
int j = l;        // possible lossy conversion from long to int
short s = 40000;  // possible lossy conversion from int to short
char c = -1;      // possible lossy conversion from int to char
```

Java only allows widening automatically (`byte` -> `short` -> `int` -> `long` -> `float` -> `double`). Going the other way needs an explicit **cast** such as `(int) 3.7`, which says "I know I may lose data". Casting rules have their own topic.

One friendly exception: an `int` **constant** that fits is allowed, which is why `byte b = 10;` and `char c = 65;` compile.

### Local variables have no default value

```java
int x;
System.out.println(x);
```

```output
E.java:1: error: variable x might not have been initialized
```

Fields get defaults (`0`, `false`, `null`); locals do not. Java forces you to assign them first, to stop you reading garbage. The compiler checks *every possible path*, so this also fails:

```java
int y;
if (flag) { y = 1; }
System.out.println(y);   // error: might not have been initialized
```

### `byte b = b + 1` fails, but `b += 1` works

```java
byte b = 10;
b = b + 1;      // ❌ possible lossy conversion from int to byte
b += 5;         // ✅ compiles
System.out.println(b);
byte bb = 127; bb++;
System.out.println(bb);
```

```output
15
-128
```

In arithmetic, `byte`, `short` and `char` are promoted to `int` first, so `b + 1` is an `int`. The compound operators (`+=`, `++`) include a hidden cast back to the variable's type. Convenient, but it hides overflow: `127 + 1` wraps to `-128`.

### `char` is a number

```java
char a = 'a';
System.out.println(a + 1);          // int arithmetic
System.out.println((char) (a + 1)); // cast back to char
a++;
System.out.println(a);
char fromInt = 66;
System.out.println(fromInt);
```

```output
98
b
b
B
```

`'a'` is code 97, so `a + 1` is the `int` 98, not `'b'`. A `char` is an unsigned 16-bit number that *prints* as a letter. It cannot be negative: `char c = -1;` is an error.

### NaN, Infinity and division by zero

Integers and decimals treat division by zero differently:

```java
System.out.println(1.0 / 0);
System.out.println(-1.0 / 0);
System.out.println(0.0 / 0);
System.out.println(1.0 % 0);
try { System.out.println(1 / 0); }
catch (ArithmeticException e) { System.out.println(e); }
```

```output
Infinity
-Infinity
NaN
NaN
java.lang.ArithmeticException: / by zero
```

- Integer `/` or `%` by zero throws `ArithmeticException`.
- Floating-point never throws; you get `Infinity`, `-Infinity` or `NaN` ("not a number").

`NaN` is not equal to anything, not even itself:

```java
double nan = Double.NaN;
System.out.println(nan == nan);
System.out.println(Double.isNaN(nan));
```

```output
false
true
```

Use `Double.isNaN(x)` to test. NaN also silently poisons later calculations: any arithmetic with NaN gives NaN.

### Negative zero

```java
System.out.println(0.0 == -0.0);
System.out.println(-0.0);
System.out.println(Double.valueOf(0.0).equals(-0.0));
```

```output
true
-0.0
false
```

`==` says they are equal, but `Double.equals` and `Double.compare` treat `-0.0` as smaller than `0.0`. This matters when you put doubles in a `HashMap` or sort them.

### `Math.abs(Integer.MIN_VALUE)` is negative

```java
System.out.println(Math.abs(Integer.MIN_VALUE));
System.out.println(-Integer.MIN_VALUE);
```

```output
-2147483648
-2147483648
```

There is one more negative number than positive ones (`-2147483648` vs `+2147483647`), so its positive twin does not fit and wraps back to itself. Watch out in code like `Math.abs(hashCode) % n` for picking a bucket; use `Math.floorMod` or `Math.absExact` (which throws) instead.

### Casting doubles to integers

```java
System.out.println((int) 3.99 + " " + (int) -3.99 + " " + (int) Double.NaN
    + " " + (int) 1e10);
```

```output
3 -3 0 2147483647
```

A cast **truncates** toward zero (it does not round), NaN becomes 0, and huge values clamp to the max. Use `Math.round` if you want rounding.

### `boolean` is not a number

```java
boolean f = 1;     // incompatible types: int cannot be converted to boolean
if (1) { }         // incompatible types: int cannot be converted to boolean
```

Java has no "truthy/falsy" values like C or JavaScript. Conditions must be real `boolean`s. That also kills a classic bug: `if (x = 5)` does not compile for an `int`.

### Shadowing and redeclaring

You cannot declare a local variable twice in overlapping scopes:

```java
int x = 1;
{ int x = 2; }
```

```output
E.java:1: error: variable x is already defined in method main(String[])
```

(In many other languages the inner `x` would shadow the outer.) But a **field** *can* be shadowed by a local variable or parameter with the same name. That is legal and common (`this.name = name`), and also a bug source if you forget `this.`:

```java
class User {
    String name;
    void setName(String name) { name = name; }   // ❌ assigns parameter to itself
}
```

A related error: using an instance variable from a static method (`non-static variable v cannot be referenced from a static context`). Static code has no object, so there is no instance field to read.

### `var` limitations

```java
var a1;                 // cannot use 'var' on variable without initializer
var n = null;           // variable initializer is 'null'
var arr = {1, 2};       // array initializer needs an explicit target-type
var f = () -> 1;        // lambda expression needs an explicit target-type
static var g = 3;       // 'var' is not allowed here (fields)
```

`var` works only for **local** variables with an initializer; not for fields, method parameters or return types. And once inferred, the type is fixed:

```java
var x = 5;
x = "hello";    // error: String cannot be converted to int
var d = 1;
d = 2.5;        // error: possible lossy conversion from double to int
```

:::warn
`var d = 1;` makes an `int`, not a double. If you want a decimal, write `var d = 1.0;`.
:::

## Recap

- Java is statically typed: every variable has a type fixed at compile time.
- Eight primitives hold values directly; everything else is a reference (default `null`).
- Locals have **no default value**; fields and statics do (0, false, null).
- Whole-number literals are `int`, decimals are `double`. Use `L` and `f` suffixes when needed.
- `int` overflow wraps silently; use `Math.*Exact` or `long` when sizes are big.
- Never compare doubles with `==`, and never use `double` for money. NaN != NaN.
- Integer division by zero throws; floating division gives Infinity or NaN.
- `var` is local-only inference, not dynamic typing.

## Check yourself

:::qa What does `System.out.println(Integer.MAX_VALUE + 1);` print?
`-2147483648`. The int wraps around silently to `Integer.MIN_VALUE`. No exception is thrown.
:::

:::qa Why does `byte b = 10; b = b + 1;` not compile, but `b += 1;` does?
`b + 1` is promoted to `int`, and assigning an `int` to a `byte` is a lossy conversion. Compound assignment `+=` includes an implicit cast back to `byte`.
:::

:::qa What are the results of `1 / 0` and `1.0 / 0`?
`1 / 0` throws `ArithmeticException: / by zero`. `1.0 / 0` evaluates to `Infinity` with no error.
:::

:::qa Why does `long x = 60 * 60 * 24 * 365 * 1000 * 100;` give a wrong value?
The multiplication is done with `int` operands, overflows, and the wrapped result is then widened to `long`. Use `1000L` (or `60L`) so the maths is done in `long`.
:::

:::qa Is `var x = 5; x = 5.5;` valid?
No. `var` infers `int`, and the type stays `int`. Assigning `5.5` gives "possible lossy conversion from double to int".
:::
