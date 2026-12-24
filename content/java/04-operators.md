---
title: Operators
summary: Arithmetic, relational, logical, bitwise, shift, assignment and ternary operators, precedence, and the classic traps like i = i++.
level: beginner
---

## Why do we need this?

Variables hold data, but a program has to *do* something with it: add prices, check a password length, decide if a user is old enough, flip a flag. Operators are the small symbols (`+`, `>`, `&&`, `?:`) that let you combine and compare values.

Without operators, even adding two numbers would need a method call:

```java
// ❌ imagine a language with no operators
int total = Math.add(price, Math.multiply(qty, tax));
boolean ok = Logic.and(Compare.greater(age, 17), Compare.less(age, 65));

// ✅ with operators
int total = price + qty * tax;
boolean ok = age > 17 && age < 65;
```

But operators come with rules you have to know: which one runs first (**precedence**), what happens with `int` vs `double`, whether the right side is evaluated at all (**short-circuit**), and the surprising behaviour of `i++` versus `++i`. Most "mystery" bugs and almost every tricky interview question about Java basics live here.

:::why
Operators let you write calculations and decisions in a compact, readable way; knowing their exact rules prevents silent wrong answers.
:::

## The idea in plain words

An **operator** is a tiny machine: it takes one, two or three **operands** (the values around it), does one job, and produces a value.

```text
   3  +  4        ->  7          binary operator (2 operands)
   -  x           ->  -x         unary operator  (1 operand)
 a > b ? a : b    ->  bigger one  ternary operator (3 operands)
```

When an expression has several operators, Java has to decide who goes first, just like `2 + 3 * 4` in maths gives 14, not 20, because `*` binds tighter than `+`. That ranking is **precedence**. When two operators have the same rank (like `10 - 2 - 3`), **associativity** decides: most go left to right.

Finally, every operator produces a value of a certain *type*. `7 / 2` is `int / int`, so it is an `int` (3, not 3.5). Always ask "what type does this produce?"

## How it works

### Arithmetic

| Operator | Meaning | Example | Result |
|---|---|---|---|
| `+` | add (or join strings) | `7 + 2` | `9` |
| `-` | subtract | `7 - 2` | `5` |
| `*` | multiply | `7 * 2` | `14` |
| `/` | divide | `7 / 2` | `3` (int division) |
| `%` | remainder | `7 % 2` | `1` |

```java
System.out.println(7 / 2 + " " + 7 % 2 + " " + 7 / 2.0);
System.out.println(5.5 % 2 + " " + -5.5 % 2);
```

```output
3 1 3.5
1.5 -1.5
```

If **both** operands are integers, the result is an integer and the fraction is chopped off. If either is `double`, you get a `double`. `%` also works on decimals.

### Increment and decrement

`++` adds 1, `--` subtracts 1. Written *before* the variable (**prefix**) the change happens first; *after* (**postfix**) the old value is used first.

```java
int a = 5;
int x = a++;    // x gets the OLD a (5), then a becomes 6
int y = ++x;    // x becomes 6 first, then y gets 6
System.out.println("a=" + a + " x=" + x + " y=" + y);
```

```output
a=6 x=6 y=6
```

Walk-through:

| Step | Code | a | x | y |
|---|---|---|---|---|
| start | `int a = 5;` | 5 | - | - |
| 1 | `int x = a++;` (x takes 5, then a++) | 6 | 5 | - |
| 2 | `int y = ++x;` (x++ first, y takes 6) | 6 | 6 | 6 |

### Relational and equality

`<`, `>`, `<=`, `>=`, `==`, `!=` all produce a `boolean`. They work on numbers (and `char`s, which are numbers). `==` on **objects** compares references, not contents (see the edge cases).

```java
System.out.println(10 == 10.0);   // true: int is widened to double
System.out.println('a' == 97);    // true: char is a number
```

### Logical operators

| Operator | Name | Notes |
|---|---|---|
| `&&` | AND | **short-circuit**: stops if left is `false` |
| `\|\|` | OR | **short-circuit**: stops if left is `true` |
| `!` | NOT | flips a boolean |
| `&`, `\|`, `^` | non-short-circuit AND, OR, XOR | always evaluate both sides |

```java
int n = 0;
if (n != 0 && 10 / n > 1) System.out.println("no");
else System.out.println("safe");     // right side never ran
```

```output
safe
```

That is a very common safety idiom: check first, then use (`s != null && s.length() > 3`).

### Bitwise and shift operators

These work on the individual **bits** of integers.

```java
System.out.println((5 & 3) + " " + (5 | 3) + " " + (5 ^ 3) + " " + (~5));
```

```output
1 7 6 -6
```

```text
5 = 0101
3 = 0011
-----------
&   0001 = 1      (both bits 1)
|   0111 = 7      (any bit 1)
^   0110 = 6      (bits differ)
~5  = ...11111010 = -6   (flip every bit)
```

Shifts move bits:

| Operator | Name | What it does |
|---|---|---|
| `<<` | left shift | multiplies by 2 per step (fills with 0) |
| `>>` | signed right shift | divides by 2, keeps the sign bit |
| `>>>` | unsigned right shift | divides by 2, always fills with 0 |

```java
System.out.println((8 >> 1) + " " + (8 << 2) + " " + (-8 >> 1));
System.out.println((-8 >>> 28) + " " + (-8 >>> 1));
```

```output
4 32 -4
15 2147483644
```

`-8 >> 1` is `-4` (sign kept). `-8 >>> 1` is a huge positive number because the leading 1 (sign bit) is replaced by 0.

### Assignment and compound assignment

`=` stores a value. `+=`, `-=`, `*=`, `/=`, `%=`, `&=`, `|=`, `^=`, `<<=`, `>>=`, `>>>=` do the operation and store the result. `x += 5` is *almost* `x = x + 5`; the "almost" is covered in the edge cases.

```java
int d = 10; d -= 2 * 3;   // d = d - (2 * 3) = 4
int e = 2;  e *= 3 + 4;   // e = e * (3 + 4) = 14
```

```output
4
14
```

Note the right side is calculated **in full** first. `e *= 3 + 4` is 14, not 10.

### Ternary operator

`condition ? valueIfTrue : valueIfFalse`: a compact `if/else` that produces a value.

```java
int score = 75;
String grade = score >= 90 ? "A" : score >= 60 ? "B" : "C";
System.out.println(grade);
```

```output
B
```

Nesting works (it is right-associative) but more than two levels is hard to read. Use `if` then.

### `instanceof`

Checks whether an object is of a certain type, and since Java 16 can also declare a variable in one step (**pattern matching**):

```java
Object obj = "text";
System.out.println((obj instanceof String) + " " + (obj instanceof Integer));
if (obj instanceof String str && str.length() > 2) {
    System.out.println(str.toUpperCase());
}
```

```output
true false
TEXT
```

`null instanceof Anything` is always `false`, so the check doubles as a null check.

### Precedence table (highest first)

| Level | Operators | Associativity |
|---|---|---|
| 1 | `a++` `a--` `()` `[]` `.` | left to right |
| 2 | `++a` `--a` `+a` `-a` `!` `~` `(cast)` `new` | right to left |
| 3 | `*` `/` `%` | left to right |
| 4 | `+` `-` | left to right |
| 5 | `<<` `>>` `>>>` | left to right |
| 6 | `<` `<=` `>` `>=` `instanceof` | left to right |
| 7 | `==` `!=` | left to right |
| 8 | `&` | left to right |
| 9 | `^` | left to right |
| 10 | `\|` | left to right |
| 11 | `&&` | left to right |
| 12 | `\|\|` | left to right |
| 13 | `? :` | right to left |
| 14 | `=` `+=` `-=` ... | right to left |

You do not need to memorise it. When in doubt, add parentheses. Readers will thank you.

```java
System.out.println(1 + 2 * 3 - 4 / 2);   // 1 + 6 - 2
System.out.println(2 + 3 << 1);          // + before <<, so (2+3) << 1
System.out.println(1 | 2 & 3);           // & before |, so 1 | (2 & 3)
```

```output
5
10
3
```

## Edge cases & gotchas

### `i = i++` leaves `i` unchanged

```java
int i = 5;
i = i++;
System.out.println(i);
int j = 5;
j = ++j;
System.out.println(j);
```

```output
5
6
```

**Why:** `i++` returns the *old* value (5) and bumps `i` to 6, but then the assignment writes that old value (5) back into `i`, erasing the bump. With `++j` the expression's value is the new value, so assigning it back is harmless. **Fix:** just write `i++;` on its own.

More brain-teasers, evaluated strictly left to right:

```java
int k = 1;
int r = k++ + ++k;     // 1 (k becomes 2) + 3 (k becomes 3)
System.out.println(r + " " + k);
int m = 3;
m = m++ + m++;         // 3 (m=4) + 4 (m=5) -> 7 stored back
System.out.println(m);
```

```output
4 3
7
```

:::warn
Never write code that reads and changes the same variable twice in one expression. Nobody can read it, including you in a month.
:::

### Integer division and modulo with negatives

```java
System.out.println(-7 / 2 + " " + -7 % 3 + " " + 7 % -3 + " " + -7 % -3);
System.out.println(Math.floorMod(-7, 3) + " " + Math.floorDiv(-7, 2));
```

```output
-3 -1 1 -1
2 -4
```

Java's `/` **truncates toward zero** (`-7 / 2` is `-3`, not `-4`), and `%` takes the **sign of the left operand** (`-7 % 3` is `-1`). The rule that ties them together: `(a / b) * b + (a % b) == a`.

A real bug: "is it odd?" written as `n % 2 == 1` is **wrong for negative numbers**, since `-3 % 2` is `-1`. Use `n % 2 != 0`, or `(n & 1) == 1`. And for array wrap-around (`(i - 1) % size`) use `Math.floorMod`, which always returns a non-negative result for a positive divisor.

Another oddity: `Integer.MIN_VALUE / -1` overflows back to `Integer.MIN_VALUE` (no exception).

### Short-circuit `&&` `||` vs non-short-circuit `&` `|`

```java
static boolean t(String n) { System.out.print(n + " "); return true; }
static boolean f(String n) { System.out.print(n + " "); return false; }

boolean res = f("A") && t("B");   // prints: A      => false
res = t("A") || t("B");           // prints: A      => true
res = f("A") & t("B");            // prints: A B    => false
res = t("A") | t("B");            // prints: A B    => true
```

```output
A => false
A => true
A B => false
A B => true
```

With `&&`/`||`, the right side is skipped when the answer is already known. With `&`/`|` both sides always run. That matters when the right side has a side effect or can fail:

```java
int n = 0;
try { if (n != 0 & 10 / n > 1) System.out.println("no"); }
catch (ArithmeticException ex) { System.out.println("boom " + ex.getMessage()); }

int cnt = 0;
if (false && (cnt++ > 0)) { }
System.out.println("cnt=" + cnt);
```

```output
boom / by zero
cnt=0
```

`cnt++` never ran because `&&` skipped it. Use `&&`/`||` for conditions; use `&`/`|`/`^` for bit maths.

### `+` concatenation: order matters

```java
System.out.println("" + 1 + 2);        // string first
System.out.println(1 + 2 + "");        // numbers first
System.out.println(1 + 2 + "x" + 1 + 2);
System.out.println("x" + (1 + 2));
```

```output
12
3
3x12
x3
```

`+` goes left to right. As long as both sides are numbers it adds; the moment one side is a `String`, everything after is joined as text. That is why `1 + 2 + "x" + 1 + 2` is `3x12`: `1 + 2 = 3`, then `"3x"`, then `"3x1"`, then `"3x12"`.

### `char` and `int` with `+`

```java
System.out.println('a' + 'b' + "c");   // 97 + 98 = 195, then "c"
System.out.println("c" + 'a' + 'b');   // string first: cab
System.out.println('a' + 1 + "");      // 98
System.out.println((char) ('a' + 1));  // b
```

```output
195c
cab
98
b
```

A `char` behaves like a number until it meets a `String`. Cast back with `(char)` to get a letter. Also: `null + "x"` is `"nullx"` (no exception), and `1 + 2.0f + "x"` is `3.0x`.

### Compound assignment hides a cast

```java
int c = 10;
c += 3.7;                  // c = (int)(c + 3.7)
System.out.println(c);
byte bt = 10;
bt *= 30;                  // (byte)(10 * 30) = (byte)300
System.out.println(bt);
short sh = 1;
sh += 70000;
System.out.println(sh);
```

```output
13
44
4465
```

`c += 3.7` does `(int)(10 + 3.7)`, which truncates to 13, and no compiler warning appears. `x = x + 3.7` would not compile. So `+=` is *not* always identical to `x = x + y`: it silently narrows. A real source of overflow bugs with `byte`, `short` and `char`.

### Ternary type promotion

```java
System.out.println(true ? 1 : 2.0);
Object o2 = true ? Integer.valueOf(1) : Double.valueOf(2);
System.out.println(o2);
System.out.println(false ? 'a' : 98);
int ii = 98;
System.out.println(false ? 'a' : ii);
```

```output
1.0
1.0
b
98
```

When the two branches are numeric, Java promotes them to a common type. `true ? 1 : 2.0` prints `1.0`, not `1`, because both branches become `double`. Even with boxed `Integer` and `Double`, the result is unboxed and promoted. `false ? 'a' : 98` gives `b` because `98` is a constant that fits in a `char`; with a variable `ii` the result is an `int`.

The nastier trap: unboxing `null`.

```java
Integer nul = null;
int z = true ? nul : 0;     // NullPointerException!
```

```output
NPE
```

When one branch is a primitive (`0`), the other (`nul`) is unboxed, and unboxing `null` throws. With two `Integer` branches, `true ? nul : Integer.valueOf(0)` returns `null` safely.

### Operand evaluation order is left to right

```java
static int v(String n, int x) { System.out.print(n + " "); return x; }
int g = v("a", 1) + v("b", 2) * v("c", 3);
System.out.println("= " + g);
```

```output
a b c = 7
```

Precedence says `*` goes before `+`, but **operands are still evaluated left to right**: `a`, `b`, `c` print in order. Precedence decides how results are *combined*, not the order the operands are *evaluated*. This one is guaranteed by Java (unlike C), so `arr[idx] = idx = 2` is well defined: `arr[0]` is set to `2`.

```java
int idx = 0; int[] arr = new int[3];
arr[idx] = idx = 2;
System.out.println(arr[0] + " " + arr[2] + " " + idx);
```

```output
2 0 2
```

### `==` on objects compares references

```java
String s1 = "hi", s2 = "hi", s3 = new String("hi");
System.out.println((s1 == s2) + " " + (s1 == s3) + " " + s1.equals(s3));
Integer i1 = 127, i2 = 127, i3 = 128, i4 = 128;
System.out.println((i1 == i2) + " " + (i3 == i4) + " " + i3.equals(i4));
```

```output
true false true
true false true
```

For primitives `==` compares values. For objects it asks "are these the *same object*?". `new String("hi")` makes a separate object, so `==` is false even though the text matches. Boxed `Integer`s are cached for -128 to 127, which explains `true`/`false` in the second line. **Always use `.equals()` for objects.** We dig into this in the Strings and Wrapper topics.

### Shifts with large counts

```java
System.out.println((1 << 32) + " " + (1 << 33) + " " + (1L << 32) + " " + (1 << -1));
System.out.println((-1 >>> 33) + " " + (-1L >>> 33));
```

```output
1 2 4294967296 -2147483648
2147483647 2147483647
```

For `int`, only the **low 5 bits** of the shift count are used (count modulo 32), so `1 << 32` is `1 << 0 = 1`, not 0. For `long`, count modulo 64. Negative counts wrap too (`1 << -1` is `1 << 31`). If you want a bit above 31, use a `long`: `1L << 32`.

### Handy bit tricks

```java
System.out.println((7 & 1) == 1 ? "odd" : "even");
int s1 = 3, s2 = 9;
s1 ^= s2; s2 ^= s1; s1 ^= s2;           // swap without a temp variable
System.out.println(s1 + " " + s2);
int pw = 16;
System.out.println((pw & (pw - 1)) == 0);   // power of two?
```

```output
odd
9 3
true
```

Cute, but a plain `temp` variable for swaps is clearer; only use these where bits are the point (flags, masks, hashing).

One more `>>` vs `>>>` trap with `byte`: bytes are promoted to `int` (with sign extension) before shifting, so `>>>` on a negative byte gives a huge number, not what you expected:

```java
byte nb = (byte) 0b1000_0000;     // -128
System.out.println(nb + " " + (nb >> 1) + " " + (nb >>> 1) + " " + ((nb & 0xFF) >>> 1));
```

```output
-128 -64 2147483584 64
```

Mask with `& 0xFF` to treat the byte as unsigned.

### Common compile errors

```java
Integer i = 5;
i instanceof String      // incompatible types: Integer cannot be converted to String
"a" - 1                  // bad operand types for binary operator '-'
1 < 2 < 3                // bad operand types: first type: boolean, second type: int
x++ ++                   // unexpected type: required: variable, found: value
```

`1 < 2 < 3` is the maths-class habit that fails: it becomes `true < 3`. Write `1 < 2 && 2 < 3`.

## Recap

- `int / int` is an integer (fraction dropped); `%` takes the sign of the left operand.
- `x++` yields the old value, `++x` the new one; `i = i++` leaves `i` unchanged.
- `&&` and `||` short-circuit; `&` and `|` do not. Use the short ones for conditions.
- `+` is left to right: once a `String` shows up, the rest is concatenated.
- Compound assignment (`+=`) silently casts back to the variable's type.
- Ternary branches are promoted to a common type, and unboxing a `null` throws NPE.
- `==` on objects compares references; use `.equals()`.
- Shift counts wrap (32 for `int`, 64 for `long`); `>>` keeps the sign, `>>>` does not.
- When in doubt, add parentheses.

## Check yourself

:::qa What are `a`, `x` and `y` after `int a = 5; int x = a++; int y = ++x;`?
`a = 6`, `x = 6`, `y = 6`. `a++` gave `x` the old 5 and bumped `a` to 6; then `++x` raised `x` to 6 and gave that to `y`.
:::

:::qa What does `System.out.println(1 + 2 + "3" + 4 + 5);` print?
`3345`. `1 + 2 = 3`, then `"3" + "3" = "33"`, then `"334"`, then `"3345"`.
:::

:::qa What is `-7 % 3` and `-7 / 2` in Java?
`-1` and `-3`. Division truncates toward zero and the remainder keeps the sign of the dividend.
:::

:::qa What does `int x = 5; x = x++ + ++x;` leave in `x`?
`12`. `x++` gives 5 (x becomes 6), `++x` makes x 7 and gives 7, so `5 + 7 = 12` is stored in `x`.
:::

:::qa Why can `Integer n = null; int z = flag ? n : 0;` crash?
The ternary has one primitive branch (`0`), so the `Integer` branch is unboxed. Unboxing `null` throws `NullPointerException`, even when the `null` branch is the one chosen.
:::
