---
title: Control Flow
summary: if/else, switch (classic, arrow, expressions, patterns), all loops, break/continue/labels, and the traps around each.
level: beginner
---

## Why do we need this?

Without control flow, a program is a straight line: it runs the first statement, then the second, then the third, and ends. Real programs need to **choose** ("if the password is wrong, show an error") and **repeat** ("for each item in the cart, add its price").

```java
// ❌ no control flow: copy-paste for every item, and no way to decide anything
total += prices[0];
total += prices[1];
total += prices[2];
// ... what if there are 10,000 items? What if some are out of stock?
```

Control-flow statements let the program **branch** (`if`, `switch`) and **loop** (`for`, `while`, `do-while`). They are the "thinking" part of code. They are also where off-by-one errors, infinite loops and forgotten `break`s are born, so it pays to learn exactly how each one behaves.

:::why
Control flow lets a program make decisions and repeat work, so the same few lines can handle any amount of data and any situation.
:::

## The idea in plain words

Imagine a road trip with a map.

- **`if` / `else`** is a fork in the road: "if the bridge is open, go left; otherwise go right."
- **`switch`** is a roundabout with many exits: look at one value (the day number) and take the matching exit.
- **Loops** are laps around a racetrack. A `for` loop says "do exactly 10 laps". A `while` loop says "keep going until the fuel is empty" (it might be zero laps). A `do-while` says "do one lap first, *then* check the fuel".
- **`break`** means "leave the track now", and **`continue`** means "skip the rest of this lap and start the next".

```text
              +-------------+
   start ---> | condition ? | --false--> after the loop
              +------+------+
                  true|
                      v
                 [ loop body ] ---+
                      ^           |
                      +-----------+
```

## How it works

### `if`, `else if`, `else`

```java
int score = 85;
if (score >= 90) {
    System.out.println("A");
} else if (score >= 80) {
    System.out.println("B");
} else {
    System.out.println("C");
}
```

```output
B
```

Conditions are checked top to bottom; the **first true** one wins and the rest are skipped. The condition must be a real `boolean`. Always use `{ }`, even for one-line bodies (the "dangling else" and "empty statement" traps below are why).

### Classic `switch` (with fall-through)

```java
int day = 2;
switch (day) {
    case 1: System.out.println("Mon");
    case 2: System.out.println("Tue");
    case 3: System.out.println("Wed");
    case 4: System.out.println("Thu"); break;
    default: System.out.println("other");
}
```

```output
Tue
Wed
Thu
```

`switch` jumps to the matching `case` and then keeps running **every following line** until it hits `break` (or the end). This is **fall-through**. It is occasionally useful (several cases sharing code) but is usually a bug.

### Arrow `switch` (Java 14+): no fall-through

```java
switch (day) {
    case 1, 7 -> System.out.println("weekend-ish");
    case 2    -> System.out.println("Tue");
    default   -> System.out.println("other");
}
```

```output
Tue
```

With `->` only the matching branch runs. No `break` needed, and several labels can share one branch with commas. Prefer this form in new code.

### `switch` as an expression: it produces a value

```java
String name = switch (day) {
    case 1 -> "Mon";
    case 2 -> "Tue";
    default -> "?";
};
int len = switch (name) {
    case "Mon", "Tue" -> { int t = name.length(); yield t * 10; }
    default -> 0;
};
System.out.println(name + " " + len);
```

```output
Tue 30
```

A switch expression returns a value you can assign. Use a block `{ }` with **`yield`** to return a value from a multi-statement branch. The older colon style also works with `yield`:

```java
int old = switch (day) { case 1: yield 10; case 2: yield 20; default: yield 0; };
```

### Pattern matching in `switch` (Java 21)

You can switch on the **type** of an object and even add a guard with `when`:

```java
Object o = 42;
String desc = switch (o) {
    case Integer i when i > 40 -> "big int " + i;
    case Integer i             -> "int " + i;
    case String str            -> "string " + str;
    default                    -> "other";
};
System.out.println(desc);
```

```output
big int 42
```

This pairs beautifully with `sealed` types and `record`s (covered in the OOP section), where the compiler can check you have handled every case.

### Loops

```java
for (int i = 0; i < 3; i++) {           // known count
    System.out.println("i" + i);
}
int w = 0;
while (w < 3) { w++; }                   // check first, may run 0 times
int n = 10;
do { System.out.println("do runs once"); } while (n < 5);   // run first, check after
```

```output
i0
i1
i2
do runs once
```

| Loop | Checks condition | Minimum runs | Best for |
|---|---|---|---|
| `for` | before each round | 0 | counted loops |
| `while` | before each round | 0 | "until something happens" |
| `do-while` | after each round | 1 | "do once, then maybe again" (menus, input retry) |
| enhanced `for` | n/a | 0 | visiting every element |

A `for` header has three parts: `for (init; condition; update)`. All are optional, and you can have several variables:

```java
for (int i = 0, j = 10; i < j; i += 3, j -= 3) System.out.println(i + " " + j);
```

```output
0 10
3 7
```

### Enhanced `for` (for-each)

```java
int[] arr = {1, 2, 3};
int sum = 0;
for (int v : arr) {
    sum += v;
}
System.out.println(sum);
```

```output
6
```

It works on arrays and anything `Iterable` (lists, sets). Read it as "for each `v` in `arr`". You get no index, and it cannot go backwards. Use the classic `for` if you need the index.

### `break`, `continue` and labels

- `break` ends the nearest loop (or `switch`).
- `continue` skips to the next round of the nearest loop.
- A **label** lets them target an outer loop.

```java
outer:
for (int i = 1; i <= 3; i++) {
    for (int j = 1; j <= 3; j++) {
        if (j == 2) continue outer;   // jump to next i
        if (i == 3) break outer;      // leave both loops
        System.out.println(i + "," + j);
    }
}
```

```output
1,1
2,1
```

Labels are rarely needed. If you reach for one often, extract the loops into a method and use `return` instead.

## Edge cases & gotchas

### Missing `break` causes fall-through

We saw it above: `case 2` printed Tue, Wed **and** Thu. In a real program this looks like "the code runs for the wrong case too". Fixes: add `break`, or switch to arrow syntax `->`, which never falls through.

Also note `default` does not have to be last. This is legal and surprising:

```java
switch (3) { default: System.out.println("default"); case 1: System.out.println("one"); }
```

```output
default
one
```

`default` ran (nothing matched 3), then fell through into `case 1`.

:::edge
`break` inside a `switch` that is inside a loop only leaves the **switch**, not the loop. Use a label or `return` to leave both.
:::

### `switch` on `null` throws NullPointerException

```java
String s = null;
switch (s) { case "a": break; default: System.out.println("d"); }   // NPE
```

```output
NPE
```

The classic switch calls `s.hashCode()` / `s.equals(...)` under the hood, so null explodes. **Fix:** check for null first, or in Java 21 add a `case null`:

```java
String r = switch (s) {
    case null -> "was null";
    case "a"  -> "A";
    default   -> "other";
};
System.out.println(r);
```

```output
was null
```

Without `case null`, a null selector still throws NPE even in Java 21.

### What you can switch on

Allowed selector types: `byte`, `short`, `char`, `int` (and their wrappers), `String`, `enum`, and in Java 21 any object type with patterns. Not allowed: `long`, `float`, `double`, `boolean`.

```output
E.java:5: error: selector type long is not allowed
 switch (l) { case 1: break; }
        ^
```

String and enum cases must be compile-time constants; enum labels are normally written without the enum name (`case RED`).

### Duplicate and mixed case labels

```java
switch (x) { case 1: break; case 1: break; }
```

```output
E.java:3: error: duplicate case label
```

You also cannot mix the two styles in one switch:

```output
E.java:7: error: different case kinds used in the switch
```

### Switch expressions must cover every value

```java
enum C { R, G, B }
String s = switch (c) { case R -> "r"; case G -> "g"; };      // forgot B
int y = switch (x) { case 1 -> 10; case 2 -> 20; };           // no default
```

```output
E.java:5: error: the switch expression does not cover all possible input values
E.java:7: error: the switch expression does not cover all possible input values
```

An expression must always produce a value, so the compiler demands either a `default` or full coverage (all enum constants, or all permitted subtypes of a sealed type). A bonus: for enums, if you cover all constants and later add a new one, the compiler **tells you** about every switch to update. A `default` branch would hide that. Also, a branch block that forgets `yield` fails with `switch rule completes without providing a value`.

Pattern switches also reject unreachable ordering:

```output
E.java:6: error: this case label is dominated by a preceding case label
```

Put specific patterns (`String`) before general ones (`Object`).

### Variables declared in a `case` share one scope

In the colon style the whole switch body is one block. A variable declared in one case is visible (but possibly unassigned) in the next:

```java
switch (s) {
    case "a": int k = 1; break;
    case "b": k = 2; System.out.println(k); break;   // legal!
}
```

It is confusing. Wrap case bodies in `{ }` or use arrow syntax, where each branch has its own scope.

### Dangling `else`

```java
int x = 5;
if (x > 3)
    if (x > 10) System.out.println("big");
    else System.out.println("belongs to inner if");
```

```output
belongs to inner if
```

An `else` attaches to the **nearest** `if`, regardless of how you indent it. Use braces so the structure is obvious.

### Assignment inside an `if`

```java
int x = 1;
if (x = 5) { }
```

```output
E.java:4: error: incompatible types: int cannot be converted to boolean
```

Typing `=` instead of `==` is a classic typo, and Java catches it for `int`. But with a **boolean** it compiles and does the wrong thing:

```java
boolean flag = false;
if (flag = true) System.out.println("assigned true!");
```

```output
assigned true!
```

`flag = true` assigns, and the *value of an assignment is the assigned value*, so the condition is `true`. Just write `if (flag)`.

### The stray semicolon (empty statement)

```java
for (int i = 0; i < 3; i++); { System.out.println("once"); }
int x = 5;
if (x > 100); System.out.println("always prints");
```

```output
once
always prints
```

The `;` right after `)` is an empty body. The loop spins 3 times doing nothing, and the block below is just a normal block that runs once. Same for the `if`. Using braces always does not prevent the typo, but IDEs warn about it.

### Off-by-one errors

```java
int[] arr = {1, 2, 3};
for (int i = 0; i <= arr.length; i++) System.out.print(arr[i] + " ");
```

```output
1 2 3 Index 3 out of bounds for length 3
```

`<=` should be `<`. For `n` items the valid indexes are `0` to `n - 1`. Also be careful with `i < n` vs `i <= n` in ranges: `for (i = 1; i <= 10; i++)` runs 10 times, `i < 10` runs 9. When in doubt, use for-each.

### Infinite loops

```java
for (;;) { if (++w > 5) break; }     // intentional: runs until break
while (true) { /* ... */ }           // same idea
```

An infinite loop is fine when it has a `break` or `return` (servers, game loops). It is a bug when the loop variable never reaches the condition: forgetting `i++`, or decrementing when you should increment. The compiler also notices code after a loop that can never end:

```output
E.java:3: error: unreachable statement
 static void g() { while (true) { } System.out.println("never"); }
```

### Floating-point loop counters

```java
float s = 0;
for (int i = 0; i < 10; i++) s += 0.1f;
System.out.println(s);
for (float f = 0.0f; f != 1.0f; f += 0.1f) { /* count... */ }
```

```output
1.0000001
```

Ten additions of `0.1f` give `1.0000001`, not `1.0`, so `f != 1.0f` is *always true* and the loop never ends (I capped it at 20 iterations when testing). **Fix:** use an `int` counter and compute the decimal from it, or use `<` / `<=` instead of `!=`.

### Modifying a collection inside a for-each

```java
List<Integer> list = new ArrayList<>(List.of(1, 2, 3, 4));
for (Integer v : list) if (v == 2) list.remove(v);
```

```output
CME [1, 3, 4]
```

The for-each uses an iterator that notices the list changed under it and throws `ConcurrentModificationException`. Worse, it is **unreliable**: removing the *second-to-last* element does not throw, but silently skips the last one:

```java
List<Integer> l2 = new ArrayList<>(List.of(1, 2, 3, 4));
for (Integer v : l2) if (v == 3) l2.remove(v);
System.out.println(l2);
```

```output
[1, 2, 4]
```

No exception, yet `4` was never visited. **Fixes:** `list.removeIf(v -> v % 2 == 0)`, use an explicit `Iterator` and call `it.remove()`, or build a new list. We revisit this in the Collections topics.

### The for-each variable is a copy

```java
int[] arr = {1, 2, 3};
for (int v : arr) { v *= 2; }
System.out.println(Arrays.toString(arr));
```

```output
[1, 2, 3]
```

`v` is a copy of each element (for primitives and for the reference itself). Changing `v` does not change the array. Use `arr[i] *= 2` with an index loop.

### Scope of the loop variable

```java
for (int i = 0; i < 3; i++) { }
System.out.println(i);
```

```output
E.java:5: error: cannot find symbol
  symbol:   variable i
```

A variable declared in the `for` header lives only inside the loop. If you need it afterwards, declare it before the loop. (And you may reuse the name `i` in a later loop.)

### Unreachable code and `while (false)`

```java
static int f() { return 1; System.out.println("never"); }
while (false) { r++; }
```

```output
E.java:2: error: unreachable statement
E.java:8: error: unreachable statement
```

Java treats code the program can *never* reach as an error, not a warning. This applies after `return`, `break`, `continue`, `throw`, and `while (true)`.

:::note
The compiler's reachability rules are specific: `while (false) { ... }` is an error, but `if (false) { ... }` is allowed on purpose (it supports "debug flag" code that gets compiled away).
:::

## Recap

- `if`/`else if`/`else` chooses one path; conditions must be `boolean`. Always use braces.
- Classic `switch` falls through unless you `break`; arrow `->` and switch expressions do not.
- Switch expressions produce a value (`yield` in blocks) and must be exhaustive.
- `switch` on `null` throws NPE unless you add `case null` (Java 21).
- `for` for counted loops, `while` for "until", `do-while` runs at least once, for-each for visiting elements.
- `break`/`continue` act on the nearest loop; labels target outer ones.
- Watch for `;` after `if`/`for`, `=` vs `==`, float loop counters and `<=` off-by-one.
- Never remove from a collection while for-each iterates it; use `removeIf` or an `Iterator`.

## Check yourself

:::qa What does this print? `switch (2) { case 1: print("a"); case 2: print("b"); case 3: print("c"); break; case 4: print("d"); }`
`bc`. It jumps to `case 2`, prints `b`, falls through to `case 3`, prints `c`, then `break` stops it.
:::

:::qa Why does `String s = null; switch (s) { ... }` crash, and how do you handle null safely in Java 21?
The classic switch calls methods on `s`, so a null causes `NullPointerException`. Check for null first, or use `case null -> ...` in a Java 21 switch.
:::

:::qa What is wrong with `for (int i = 0; i < 5; i++); { System.out.println(i); }`?
The `;` after the `)` makes an empty loop body, and the block below runs once outside the loop. Since `i` is out of scope there, it does not even compile (`cannot find symbol`).
:::

:::qa Will `for (float f = 0; f != 1.0f; f += 0.1f)` stop?
No. Adding `0.1f` ten times gives `1.0000001`, so `f` jumps past `1.0f` and never equals it. Use an int counter or `<`.
:::

:::qa Why must `int y = switch (x) { case 1 -> 10; case 2 -> 20; };` fail to compile?
A switch expression must produce a value for every possible input. An `int` can be anything, so a `default` branch is required.
:::
