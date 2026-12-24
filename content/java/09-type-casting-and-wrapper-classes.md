---
title: Type Casting & Wrapper Classes
summary: Widening and narrowing conversions, numeric promotion, wrapper classes, autoboxing, the Integer cache, and the NPE and parsing traps.
level: beginner
---

## Why do we need this?

Java is strict about types. Real programs constantly need to move values between types: a user types `"42"` (text) and you need the number 42; a calculation produces a `double` and you need to show whole rupees; a `List` must hold numbers but lists cannot hold primitives.

Two problems come up:

```java
// ❌ Problem 1: mixing types
int whole = 7 / 2.0;       // compile error: double does not fit into int
int age = "42";            // compile error: text is not a number

// ❌ Problem 2: primitives are not objects
List<int> numbers;         // compile error: generics need objects
Integer maybe = null;      // int can never be "absent", Integer can
```

**Type conversion (casting)** solves problem 1: Java converts automatically when it is safe, and asks you to say so explicitly when data could be lost.

**Wrapper classes** solve problem 2: each of the eight primitives has an object twin (`int` has `Integer`, `double` has `Double`, ...) that can go into collections, hold `null`, and carry useful helper methods like `Integer.parseInt`.

:::why
Casting lets you convert between types safely (and knowingly lose data), and wrapper classes turn primitives into objects so they can live in collections, be `null`, and come with helper methods.
:::

## The idea in plain words

**Casting** is like pouring liquid between containers.

- Pouring a small cup into a big jug always works (**widening**). Java does it silently.
- Pouring a big jug into a small cup may spill (**narrowing**). Java makes you say "I know" by writing the target size in brackets: `(int) 3.9`.

```text
byte -> short -> int -> long -> float -> double       widening: automatic, safe
                  ^
                 char

double -> float -> long -> int -> short -> byte       narrowing: needs (cast), may lose data
```

**Wrapper classes** are like putting each primitive into a **gift box** with a label. The number is still inside, but now it is an object, so it can ride in places that only accept objects (lists, maps, generics). **Autoboxing** is Java wrapping the gift for you; **unboxing** is Java unwrapping it. If the box is empty (`null`), unwrapping fails with a `NullPointerException`.

## How it works

### Implicit widening

When the target type is bigger, Java converts automatically:

```java
int i = 100;
long l = i;       // int -> long
float f = l;      // long -> float
double d = f;     // float -> double
System.out.println(l + " " + f + " " + d);
```

```output
100 100.0 100.0
```

### Explicit narrowing

```java
int x = 130;
byte b = (byte) x;
System.out.println(b);
System.out.println((byte) 128 + " " + (byte) 255 + " " + (byte) 256 + " " + (byte) -129);
System.out.println((int) 3.99 + " " + (int) -3.99);
System.out.println(Math.round(3.5) + " " + Math.round(-3.5) + " " + Math.round(2.5));
```

```output
-126
-128 -1 0 127
3 -3
4 -3 3
```

How does `130` become `-126`? A `byte` has only 8 bits, so Java keeps just the **lowest 8 bits** of the `int`. 130 is `1000 0010`, and in a byte the leading 1 means negative, which reads as -126. Think of a clock that wraps: 127 + 1 goes to -128.

Casting a `double` to an integer **truncates** (chops the decimal part toward zero). `-3.99` becomes `-3`, not `-4`. If you want rounding, use `Math.round`, `Math.ceil` or `Math.floor`.

### Numeric promotion in expressions

Before doing arithmetic, Java promotes the operands:

1. `byte`, `short`, `char` become `int`.
2. If either operand is `long`, `float` or `double`, the other is promoted to match (the widest wins).

```java
byte b1 = 10, b2 = 20;
int sum = b1 + b2;                         // result is int
byte b3 = (byte) (b1 + b2);                // need a cast to go back
System.out.println(((Object) (1 + 1L)).getClass().getSimpleName());    // Long
System.out.println(((Object) (1 + 1f)).getClass().getSimpleName());    // Float
System.out.println(((Object) (1L + 1.0)).getClass().getSimpleName());  // Double
System.out.println(10 / 4 + " " + 10 / 4.0 + " " + (double) 10 / 4 + " " + (double) (10 / 4));
```

```output
Long
Float
Double
2 2.5 2.5 2.0
```

Pay attention to the last line. In `(double) 10 / 4` the cast applies to `10` first, so it is `10.0 / 4`. In `(double) (10 / 4)` the integer division happens first (giving 2), and the cast comes too late.

### The eight wrapper classes

| Primitive | Wrapper | Primitive | Wrapper |
|---|---|---|---|
| `byte` | `Byte` | `float` | `Float` |
| `short` | `Short` | `double` | `Double` |
| `int` | `Integer` | `char` | `Character` |
| `long` | `Long` | `boolean` | `Boolean` |

Why have them?

- **Collections and generics** only work with objects: `List<Integer>`, `Map<String, Double>`.
- They can be **`null`** (meaning "no value"), which a primitive cannot.
- They carry **utility methods and constants**.

### Autoboxing and unboxing

```java
Integer boxed = 5;          // autoboxing: int -> Integer (Integer.valueOf(5))
int un = boxed;             // unboxing: Integer -> int (boxed.intValue())
Integer sumB = boxed + un;  // unbox, add, box again
boxed++;                    // also works
System.out.println(boxed + " " + sumB);
```

```output
6 10
```

The compiler inserts `Integer.valueOf(...)` and `.intValue()` calls for you. That convenience hides real work (and a null-pointer risk), as the edge cases show.

### Creating wrappers and converting from text

```java
System.out.println(Integer.parseInt("42") + " " + Integer.parseInt("-7")
    + " " + Integer.parseInt("+5") + " " + Integer.parseInt("007"));
System.out.println(Integer.valueOf("12") + " " + Double.parseDouble("3.5")
    + " " + Double.parseDouble("1e3"));
System.out.println(Boolean.parseBoolean("TRUE") + " " + Boolean.parseBoolean("yes"));
```

```output
42 -7 5 7
12 3.5 1000.0
true false
```

| Method | Returns | Use |
|---|---|---|
| `Integer.parseInt(s)` | `int` | text to a primitive |
| `Integer.valueOf(s)` or `valueOf(int)` | `Integer` | text/number to an object (uses the cache) |
| `new Integer(5)` | `Integer` | **deprecated for removal**; never use |

`Boolean.parseBoolean` never throws: anything other than "true" (ignoring case) is `false`.

### Handy constants and methods

```java
System.out.println(Integer.MAX_VALUE + " " + Integer.MIN_VALUE + " " + Integer.SIZE + " " + Integer.BYTES);
System.out.println(Integer.compare(3, 5) + " " + Integer.max(3, 5) + " " + Integer.sum(3, 5)
    + " " + Integer.signum(-9) + " " + Integer.bitCount(255));
System.out.println(Integer.toBinaryString(10) + " " + Integer.toHexString(255)
    + " " + Integer.toOctalString(8) + " " + Integer.toString(255, 16));
System.out.println(Integer.parseInt("ff", 16) + " " + Integer.parseInt("1010", 2));
```

```output
2147483647 -2147483648 32 4
-1 5 8 -1 8
1010 ff 10 ff
255 10
```

The **radix** (second argument) is the number base: 2 = binary, 8 = octal, 16 = hex, up to 36.

`Character` helpers:

```java
System.out.println(Character.isDigit('7') + " " + Character.isLetter('x')
    + " " + Character.isLetterOrDigit('_') + " " + Character.isUpperCase('A')
    + " " + Character.isWhitespace(' ') + " " + Character.toUpperCase('b')
    + " " + Character.getNumericValue('7') + " " + Character.digit('f', 16));
```

```output
true true false true true B 7 15
```

## Edge cases & gotchas

### The Integer cache: `==` on boxed values

```java
Integer a1 = 127, a2 = 127, a3 = 128, a4 = 128;
System.out.println((a1 == a2) + " " + (a3 == a4) + " " + a3.equals(a4));
Long l1 = 127L, l2 = 127L, l3 = 128L, l4 = 128L;
System.out.println((l1 == l2) + " " + (l3 == l4));
```

```output
true false true
true false
```

`Integer.valueOf(n)` (which autoboxing calls) keeps a **cache** of objects for -128 to 127. Inside that range two boxes are the *same object*, so `==` is `true`. Outside it, each boxing creates a **new object**, so `==` compares two different references and gives `false`. `Long`, `Short`, `Byte` and `Character` (0 to 127) have similar caches; `Double` and `Float` do not cache at all.

:::edge
`Integer a = 127, b = 127;` is `a == b` true. `Integer a = 128, b = 128;` is `a == b` false. Always compare boxed values with `.equals()` (or unbox: `a.intValue() == b.intValue()`).
:::

Note that `a3 == 128` is `true`: one side is a primitive, so the other is unboxed and compared as numbers.

### `new Integer(5)` is deprecated

```java
Integer x = new Integer(5);
```

```output
warning: [removal] Integer(int) in Integer has been deprecated and marked for removal
```

It always creates a new object (wasting memory and breaking the cache), and the constructors are slated for removal. Use `Integer.valueOf(5)` or just `Integer x = 5;`.

### Unboxing `null` throws `NullPointerException`

```java
Integer nul = null;
int z = nul;                 // NPE
if (nul == 5) { }            // NPE: unboxed to compare with int
Map<String, Integer> m = new HashMap<>();
int cnt = m.get("missing");  // NPE: get returns null
Boolean flag = null;
if (flag) { }                // NPE
```

```output
NPE unboxing
NPE ==
NPE map.get
NPE Boolean
```

Whenever a wrapper meets a primitive, Java unboxes silently, and unboxing `null` is a crash. The `Map.get` case is very common. **Fixes:** `m.getOrDefault("missing", 0)`, check for `null` first, or keep the variable as a wrapper type until you know it is non-null.

### The ternary unboxing trap

```java
Integer t1 = null;
Integer r = true ? t1 : 0;                    // NPE!
Integer r2 = true ? t1 : Integer.valueOf(0);  // fine: result is null
Object o = true ? 1 : 2.0;                    // 1.0 (numeric promotion)
```

```output
NPE ternary
null
1.0
```

If one branch of `?:` is a primitive (`0`) and the other a wrapper, the whole expression becomes a primitive `int`, so `t1` gets unboxed even though you wanted a `null`. Make both sides the same wrapper type. And `true ? 1 : 2.0` gives `1.0` because both branches are promoted to `double`.

### `Integer` is not `Long`: `equals` checks the type too

```java
System.out.println(Long.valueOf(1).equals(1) + " " + Long.valueOf(1).equals(1L));
Integer p = 1;
System.out.println(Integer.valueOf(1).equals(p) + " " + p.equals((short) 1));
System.out.println(Double.valueOf(1.0).equals(1));
```

```output
false true
true false
false
```

`equals` on a wrapper first checks "is the other object the **same class**?". The literal `1` is boxed to an `Integer`, which is never equal to a `Long`. This also breaks `Set<Long>.contains(1)` (the `1` becomes an Integer) and `Map<Long, X>.get(1)`: they silently return "not found". Write `1L`.

### No automatic conversion between wrappers

```java
Integer i = 1;
Long l = i;         // Integer cannot be converted to Long
Long l2 = 1;        // int cannot be converted to Long
Double d = 1;       // int cannot be converted to Double
Integer j = 5L;     // long cannot be converted to Integer
```

```output
E.java:3: error: incompatible types: Integer cannot be converted to Long
E.java:4: error: incompatible types: int cannot be converted to Long
E.java:5: error: incompatible types: int cannot be converted to Double
E.java:6: error: incompatible types: long cannot be converted to Integer
```

Java allows *one* conversion at a time: either widening **or** boxing, not widening then boxing. Fix: `Long l = 1L;`, `Long l = (long) i;` (unbox, widen, box), or `Long l = i.longValue();`. Note `long ok = i;` is fine: unboxing then widening is allowed.

### Casting objects vs primitives

```java
Object o = "str";
Integer bad = (Integer) o;       // ClassCastException at runtime
Object p = 1;
int k = (int) p;                 // works: Object -> Integer -> int
Object q = 1;
long z = (long) q;               // ClassCastException: it's an Integer, not a Long
```

```output
class java.lang.String cannot be cast to class java.lang.Integer (java.lang.String and java.lang.Integer are in module java.base of loader 'bootstrap')
1
CCE long
```

Casting an object does not convert it, it only tells the compiler "trust me, this object *is* that type". If it is not, you get `ClassCastException`. To really convert text to a number, use `parseInt`. `(Integer) "5"` or `(String) 5` do not compile.

### `NumberFormatException` cases

```java
for (String bad : new String[]{" 12", "12 ", "12.0", "", "abc", "1,000", "2147483648", "0x1F"}) {
    try { Integer.parseInt(bad); }
    catch (NumberFormatException e) { System.out.println(e.getMessage()); }
}
```

```output
For input string: " 12"
For input string: "12 "
For input string: "12.0"
For input string: ""
For input string: "abc"
For input string: "1,000"
For input string: "2147483648"
For input string: "0x1F"
```

`parseInt` is strict: no spaces, no decimal point, no commas, no hex prefix, and the value must fit in an `int`. A `null` argument gives `NumberFormatException: Cannot parse null string`, while `Double.parseDouble(null)` throws `NullPointerException`. Interestingly `Double.parseDouble(" 3.5 ")` **does** accept surrounding spaces, but `Integer.parseInt` does not. **Fixes:** `trim()` first; for `"12.0"` use `(int) Double.parseDouble("12.0")`; for hex use `Integer.parseInt("1F", 16)`; always catch `NumberFormatException` for user input.

Radix errors:

```java
Integer.parseInt("12", 1);   // radix 1 less than Character.MIN_RADIX
Integer.parseInt("9", 8);    // For input string: "9" under radix 8
```

### `char` to `int` and back

```java
char ch = '7';
int digit = ch - '0';                  // 7: the trick for digit characters
System.out.println(digit + " " + (int) ch + " " + (char) (digit + '0') + " " + (char) 97);
System.out.println((ch + 1) + " " + (char) (ch + 1));
char cc = 'a'; cc += 2; cc++;
System.out.println(cc);
for (char k = 'a'; k <= 'e'; k++) System.out.print(k);
```

```output
7 55 7 a
56 8
d
abcde
```

`'7'` is the *character code* 55, not the number 7. `(int) '7'` gives 55; `'7' - '0'` gives 7. Or use `Character.getNumericValue('7')`. `ch + 1` is an `int` (56), so cast back with `(char)` for a letter. A `char` is unsigned 16-bit: `(char) -1` is `'\uFFFF'` (65535), and `(short) 70000` wraps to 4464.

### `remove(int)` vs `remove(Object)` on `List<Integer>`

```java
List<Integer> list = new ArrayList<>(List.of(10, 20, 30, 1));
list.remove(1);                       // removes INDEX 1 (the 20)
System.out.println(list);
list.remove(Integer.valueOf(1));      // removes the VALUE 1
System.out.println(list);
list.remove((Object) 30);             // removes the VALUE 30
System.out.println(list);
```

```output
[10, 30, 1]
[10, 30]
[10]
```

`List` has two overloads, `remove(int index)` and `remove(Object o)`. A plain `int` literal picks the index version (no boxing needed, so it wins by the overload rules). To remove a *value*, box it explicitly. This is a famous bug magnet; we meet it again in the Lists topic.

### Comparing doubles: `==` vs `Double.compare` vs `equals`

```java
Double da = Double.NaN, db = Double.NaN;
System.out.println((Double.NaN == Double.NaN) + " " + da.equals(db));
System.out.println(Double.compare(0.0, -0.0) + " " + (0.0 == -0.0));
System.out.println(Double.compare(1.5, 2.5) + " " + Double.compare(Double.NaN, 1.0));
```

```output
false true
1 true
-1 1
```

With primitive `==`, `NaN != NaN` and `0.0 == -0.0`. With `Double.equals` / `Double.compare`, `NaN` equals itself and `-0.0` is considered less than `0.0`. This is so that sorting and hashing stay consistent. For arithmetic comparisons of two decimals use a tolerance; for ordering, use `Double.compare`.

### Mixed boxed arithmetic and performance

```java
Long total = 0L;
for (long k = 0; k < 20_000_000L; k++) total += k;   // unbox, add, box (new Long) each time
```

Each `+=` on a wrapper unboxes `total`, adds, and **boxes a new `Long` object** (values above 127 are not cached). That is millions of short-lived objects the garbage collector must clean up. In hot loops use `long total = 0;`. (Micro-benchmarks like this are noisy because the JIT can sometimes optimise boxing away, but never count on it.) Also remember `List<Integer>` stores **objects**, so it uses much more memory than `int[]`.

### Overflow and exact conversions

```java
Math.toIntExact(3_000_000_000L);        // throws ArithmeticException: integer overflow
System.out.println((int) 3_000_000_000L);   // -1294967296 (silent wrap)
Math.multiplyExact(100_000, 100_000);   // throws too
```

```output
integer overflow
-1294967296
integer overflow
```

A plain narrowing cast of a `long` silently wraps. When wrong numbers would be dangerous (money, ids, array sizes), use `Math.toIntExact`, `addExact`, `multiplyExact`.

### Precision lost when widening to `float`

Widening is "safe" for the *range*, not always the *precision*. `int` to `float` and `long` to `float`/`double` can lose low digits:

```java
int ii = 123456789;
float fi = ii;                 // allowed, no cast
System.out.println(fi + " " + (int) fi);
```

```output
1.2345679E8 123456792
```

A `float` only has about 7 significant digits, so the int `123456789` came back as `123456792`. Use `double` (about 15 digits) or `long` when precision matters.

### Compound assignment hides the cast

`byte bb = 10; bb += 5; bb++;` compiles and gives 16, but `bb = bb + 5;` does not. Compound operators and `++` insert the narrowing cast for you. And constants are the exception to narrowing: `final int K = 10; byte fk = K;` compiles, because the compiler knows the value fits.

## Recap

- Widening (`int` to `long` to `double`) is automatic; narrowing needs an explicit cast and may lose data (wrap or truncate).
- `(byte) 130` is `-126`; `(int) 3.99` is `3` (truncation); use `Math.round` to round.
- In expressions `byte`/`short`/`char` become `int`, and the widest operand type wins.
- Each primitive has a wrapper (`Integer`, `Double`, ...) for collections, generics, `null` and helper methods.
- Autoboxing uses `valueOf`; the Integer cache (-128 to 127) makes `==` unreliable. Use `.equals`.
- Unboxing `null` throws NPE (watch `Map.get`, ternaries, comparisons).
- `Integer` and `Long` are never `equals`; wrappers do not convert into each other automatically.
- `parseInt` is strict and throws `NumberFormatException`; `remove(int)` vs `remove(Object)` is a classic trap.

## Check yourself

:::qa What does `(byte) 200` give and why?
`-56`. A byte keeps only the lowest 8 bits of 200 (`1100 1000`), and in a signed byte the leading 1 makes it negative: 200 - 256 = -56.
:::

:::qa `Integer a = 1000, b = 1000; System.out.println(a == b);` prints what, and how do you fix the comparison?
`false`. 1000 is outside the -128 to 127 cache, so the two boxes are different objects. Use `a.equals(b)`.
:::

:::qa Why does `Long.valueOf(1).equals(1)` return false?
The argument `1` is boxed to an `Integer`, and `Long.equals` returns false for any object that is not a `Long`. Use `1L`.
:::

:::qa What happens with `Map<String, Integer> m = new HashMap<>(); int n = m.get("x");`?
`get` returns `null`, and unboxing `null` to `int` throws `NullPointerException`. Use `getOrDefault("x", 0)`.
:::

:::qa Which of these throw `NumberFormatException`: `parseInt("12.0")`, `parseInt(" 12")`, `parseInt("+12")`, `parseDouble(" 1.5 ")`?
The first two throw. `parseInt("+12")` is fine (12), and `parseDouble` trims surrounding whitespace, so `" 1.5 "` is fine too.
:::
