---
title: BigDecimal, Math & Numbers
summary: Why 0.1 + 0.2 is wrong, how to handle money with BigDecimal, the Math class, random numbers, overflow, rounding and number formatting.
level: intermediate
---

## Why do we need this?

Open any Java program and try this:

```java
System.out.println(0.1 + 0.2);
System.out.println(0.1 + 0.2 == 0.3);

double sum = 0;
for (int i = 0; i < 10; i++) sum += 0.1;
System.out.println(sum + " " + (sum == 1.0));
```

```output
0.30000000000000004
false
0.9999999999999999 false
```

This is not a Java bug. `double` stores numbers in **binary**, and just as 1/3 cannot be written exactly in decimal (0.3333...), 0.1 cannot be written exactly in binary. The computer keeps the closest approximation, and small errors pile up. For a game, nobody cares. For **money**, you lose a cent here and there, and an auditor shouts.

There is a second family of problems: **whole numbers have limits too**. `int` runs from about -2.1 billion to +2.1 billion. Go past it and the number silently wraps around to a negative value, with no error at all.

Java gives you tools for both: `BigDecimal` for exact decimal arithmetic, `BigInteger` for unlimited whole numbers, the `Math` class (including `*Exact` methods that *do* complain on overflow), and the right random number class for each job.

:::why
Primitive `double` and `int` are fast but approximate or limited. `BigDecimal`, `BigInteger` and `Math.*Exact` give you correct answers when exactness matters (money, IDs, counts).
:::

## The idea in plain words

Imagine measuring with a ruler marked in thirds of a centimetre. You can measure 1/3, 2/3, 1 exactly, but you can never measure exactly 0.1 cm. You always get something *very close*. A `double` is like that ruler, only the marks are in powers of two (1/2, 1/4, 1/8...). Numbers like 0.5 and 0.25 are exact, but 0.1 and 0.2 are not.

`BigDecimal` uses a different trick. It stores a whole number plus a **scale** (how many digits sit after the decimal point): `19.99` is stored as the integer `1999` with scale `2`. Integers are exact, so decimal arithmetic is exact.

```text
double 0.1   = 0.1000000000000000055511151231257827...   (closest binary fraction)
BigDecimal("0.1") = unscaled 1, scale 1                  (exactly 0.1)
BigDecimal("19.99") = unscaled 1999, scale 2             (exactly 19.99)
```

The cost: `BigDecimal` is **slower** and **wordier** (no `+` operator, you call `add`). So use `double` for science, graphics and statistics, where tiny errors do not matter, and `BigDecimal` (or integer cents) for money.

## How it works

### The `Math` class

| Method | What it does | Example |
|---|---|---|
| `abs`, `min`, `max` | absolute value, smaller, larger | `Math.max(1, 2.5)` is `2.5` |
| `pow(a, b)` | a to the power b (double) | `Math.pow(2, 10)` is `1024.0` |
| `sqrt`, `cbrt` | square root, cube root | `Math.sqrt(-1)` is `NaN` |
| `ceil`, `floor` | round up, round down (to a double) | `Math.ceil(-0.5)` is `-0.0` |
| `round` | nearest `long`/`int`, ties go up | `Math.round(2.5)` is `3` |
| `rint` | nearest, ties go to even | `Math.rint(2.5)` is `2.0` |
| `hypot(x, y)` | sqrt(x squared + y squared) | `Math.hypot(3, 4)` is `5.0` |
| `floorDiv`, `floorMod` | division and modulo that round toward negative infinity | `Math.floorMod(-7, 2)` is `1` |
| `addExact`, `multiplyExact`, `toIntExact`... | arithmetic that **throws** on overflow | see below |
| `clamp(v, lo, hi)` | keep a value in a range (Java 21) | `Math.clamp(15, 0, 10)` is `10` |
| `signum` | -1, 0 or 1 | |

### Random numbers: pick the right class

| Class | Use it for | Notes |
|---|---|---|
| `Math.random()` | quick demos | returns `[0.0, 1.0)`; not for anything important |
| `Random` | simulations and tests | **seedable**: same seed gives same sequence |
| `ThreadLocalRandom.current()` | general use in multithreaded code | fast; no shared lock; cannot be seeded |
| `SecureRandom` | tokens, passwords, keys, salts | unpredictable; slower |

```java
Random r1 = new Random(42), r2 = new Random(42);
System.out.println(r1.nextInt(100) + " " + r1.nextInt(100) + " "
    + r2.nextInt(100) + " " + r2.nextInt(100));
int dice = ThreadLocalRandom.current().nextInt(1, 7);        // 1..6 (upper bound exclusive)
byte[] salt = new byte[8]; new SecureRandom().nextBytes(salt);
```

```output
30 63 30 63
```

Same seed, same numbers. That is great for reproducible tests, and a vulnerability if used for security (an attacker who knows the seed can predict every value).

### BigInteger: whole numbers without limits

```java
BigInteger f = BigInteger.ONE;
for (int i = 2; i <= 25; i++) f = f.multiply(BigInteger.valueOf(i));
System.out.println(f);                       // 25! = 15511210043330985984000000
System.out.println(BigInteger.TWO.pow(100)); // 1267650600228229401496703205376

long fl = 1; for (int i = 2; i <= 25; i++) fl *= i;
System.out.println("long: " + fl);           // overflowed!
```

```output
15511210043330985984000000
1267650600228229401496703205376
long: 7034535277573963776
```

The `long` version silently gave garbage for 25!. `BigInteger` grows as needed (limited only by memory). Like `BigDecimal`, it is immutable and uses methods (`add`, `multiply`, `mod`, `pow`, `compareTo`).

### BigDecimal: the basics

```java
BigDecimal price = new BigDecimal("19.99");
BigDecimal qty   = new BigDecimal("3");

price.multiply(qty);                                              // 59.97
price.multiply(new BigDecimal("0.075"));                          // 1.49925  (tax: scales add up)
price.multiply(new BigDecimal("0.075")).setScale(2, RoundingMode.HALF_EVEN);  // 1.50
price.scale() + " " + price.precision() + " " + price.unscaledValue();       // 2 4 1999
```

| Operation | Result scale |
|---|---|
| `add`, `subtract` | the larger of the two scales |
| `multiply` | the **sum** of the scales (2 + 3 = 5 digits after the point) |
| `divide(x)` | exact, or throws (see below) |
| `divide(x, scale, RoundingMode)` | exactly the `scale` you choose |
| `setScale(n, mode)` | change the number of decimals, rounding if needed |

`MathContext` limits **significant digits** rather than decimals: `new BigDecimal("123.456").round(new MathContext(4))` is `123.5`; `BigDecimal.ONE.divide(three, MathContext.DECIMAL32)` is `0.3333333` (7 digits).

### Rounding modes

| Mode | 2.5 | 3.5 | -2.5 | Notes |
|---|---|---|---|---|
| `HALF_UP` | 3 | 4 | -3 | "school rounding", ties away from zero |
| `HALF_EVEN` | 2 | 4 | -2 | **banker's rounding**, ties to the even neighbour; avoids bias |
| `HALF_DOWN` | 2 | 3 | -2 | ties toward zero |
| `UP` / `DOWN` | 3 / 2 | 4 / 3 | -3 / -2 | away from / toward zero |
| `CEILING` / `FLOOR` | 3 / 2 | 4 / 3 | -2 / -3 | toward +inf / -inf |

Real output: `2.345` to 2 decimals gives `2.35` with `HALF_UP` and `2.34` with `HALF_EVEN`; `2.355` with `HALF_EVEN` gives `2.36`.

### Money: the rules

1. Never use `double`/`float` for money.
2. Either keep **integer cents** (`long cents = 1999`; show as `cents / 100` and `cents % 100`) or use `BigDecimal` built from **Strings**.
3. Pick one scale (2 for most currencies) and one rounding mode for the whole system, and round at defined points (usually when producing a line total or invoice, not after every tiny step).
4. In databases use `DECIMAL(19,2)` columns (`NUMERIC`), not `FLOAT`/`DOUBLE`.

```java
long cents = 1999;
long totalCents = cents * 3;
System.out.println(totalCents / 100 + "." + String.format("%02d", totalCents % 100));   // 59.97
```

For real projects consider the `javax.money` (JSR 354) API or a `Money` class that wraps amount + currency.

### Formatting numbers

```java
new DecimalFormat("0.00").format(2.5);               // 2.50
new DecimalFormat("#,###.00").format(1234567.891);   // 1,234,567.89
NumberFormat.getCurrencyInstance(Locale.US).format(1234.5);       // $1,234.50
NumberFormat.getCurrencyInstance(Locale.GERMANY).format(1234.5);  // 1.234,50 €
NumberFormat.getPercentInstance().format(0.256);                  // 26%
String.format("%,d", 1234567);                                    // 1,234,567
```

`0` means "always show a digit", `#` means "show a digit only if needed". Formatting is for *display*, never for calculation.

### The wrapper helpers (`Integer`, `Long`, `Double`)

```java
Integer.MAX_VALUE;                 // 2147483647
Integer.MIN_VALUE;                 // -2147483648
Long.MAX_VALUE;                    // 9223372036854775807
Integer.bitCount(255);             // 8  (number of 1 bits)
Integer.toBinaryString(10);        // 1010
Integer.toHexString(255);          // ff
Integer.parseInt("ff", 16);        // 255
Integer.toString(255, 2);          // 11111111
Integer.compare(3, 5);             // -1  (safe comparator)
Integer.signum(-9);                // -1
Long.numberOfTrailingZeros(8);     // 3
Integer.parseUnsignedInt("4294967295");  // -1 (same bits as unsigned max)
```

## Edge cases & gotchas

### `new BigDecimal(0.1)` is not 0.1

```java
System.out.println(new BigDecimal(0.1));
System.out.println(BigDecimal.valueOf(0.1) + " " + new BigDecimal("0.1"));
```

```output
0.1000000000000000055511151231257827021181583404541015625
0.1 0.1
```

The constructor taking a `double` faithfully copies the *already-wrong* binary value. The fix is to build from a `String` (`new BigDecimal("0.1")`) or use `BigDecimal.valueOf(double)`, which goes through `Double.toString`. Also: `new BigDecimal("0.1").add(new BigDecimal("0.2"))` prints `0.3`, exactly.

:::warn
`new BigDecimal(double)` is the single most common BigDecimal mistake. If a number has a double in its history, the damage is already done. Take the value as a `String` from the start (JSON, DB, user input).
:::

### Dividing: non-terminating results throw

```java
new BigDecimal(1).divide(new BigDecimal(3));
```

```output
Non-terminating decimal expansion; no exact representable decimal result.
```

An `ArithmeticException`, because 1/3 needs infinite digits. Tell `divide` how to stop:

```java
new BigDecimal(1).divide(new BigDecimal(3), 4, RoundingMode.HALF_UP);       // 0.3333
new BigDecimal(1).divide(new BigDecimal(3), MathContext.DECIMAL32);         // 0.3333333
new BigDecimal("10").divide(new BigDecimal("4"));                           // 2.5 (exact, so no problem)
```

A related error: `new BigDecimal("2.345").setScale(2)` with no rounding mode throws `ArithmeticException: Rounding necessary`.

### `equals` cares about scale, `compareTo` does not

```java
BigDecimal a = new BigDecimal("2.0"), b = new BigDecimal("2.00");
System.out.println(a.equals(b) + " " + a.compareTo(b));
Set<BigDecimal> hs = new HashSet<>(List.of(a));
System.out.println(hs.contains(b));
Set<BigDecimal> ts = new TreeSet<>(List.of(a));
System.out.println(ts.contains(b));
```

```output
false 0
false
true
```

`2.0` and `2.00` have different scales, so `equals` (and `hashCode`) say "different". In a `HashSet`/`HashMap` the key `2.00` is not found. A `TreeSet` uses `compareTo`, so it is found. Rules: **compare values with `compareTo(...) == 0`**; if you need hash keys, normalise first with `stripTrailingZeros()` (note `new BigDecimal("100").stripTrailingZeros()` becomes `1E+2`; use `toPlainString()` to print `100`). Same trap for zero: `new BigDecimal("0.00").equals(BigDecimal.ZERO)` is `false`, while `compareTo(BigDecimal.ZERO) == 0` is `true` (or use `signum() == 0`).

### BigDecimal is immutable: the ignored result

```java
BigDecimal total = new BigDecimal("19.99");
total.add(new BigDecimal("1"));          // result thrown away
System.out.println("ignored: " + total + " ok: " + total.add(BigDecimal.ONE));
```

```output
ignored: 19.99 ok: 20.99
```

Every operation returns a **new** object. Write `total = total.add(...)`. (Same as `String` and `LocalDate`.)

### `Math.round` rounds ties toward positive infinity

```java
Math.round(2.5)    // 3
Math.round(-2.5)   // -2   <- not -3!
Math.round(-2.6)   // -3
Math.rint(2.5)     // 2.0  (ties to even)
Math.rint(3.5)     // 4.0
```

`Math.round(x)` is `floor(x + 0.5)`, so -2.5 becomes -2. For "school" rounding that treats positive and negative symmetrically use `BigDecimal` with `HALF_UP`. For banker's rounding (statistically unbiased, the default of `DecimalFormat`) use `HALF_EVEN`.

### `Math.abs(Integer.MIN_VALUE)` is negative

```java
Math.abs(Integer.MIN_VALUE)   // -2147483648
```

The positive counterpart (2,147,483,648) does not fit in an `int`, so it wraps to itself. `Math.absExact(Integer.MIN_VALUE)` throws `ArithmeticException: Overflow to represent absolute value of Integer.MIN_VALUE`. A famous consequence: `Math.abs(hashCode()) % n` can return a negative index. Use `Math.floorMod(hash, n)`.

### Integer overflow is silent: use the `*Exact` methods

```java
Integer.MAX_VALUE + 1                         // -2147483648
Math.addExact(Integer.MAX_VALUE, 1);          // ArithmeticException: integer overflow
Math.multiplyExact(100000, 100000);           // ArithmeticException: integer overflow
Math.toIntExact(3_000_000_000L);              // ArithmeticException: integer overflow
```

For counters, sizes, prices in cents and anything where "wrong but quiet" is worse than "crash loudly", use the exact methods or widen to `long`/`BigInteger`.

### `int * int` overflows before it widens to `long`

```java
int big = 100_000;
long wrong = big * big;          // 1410065408   (computed as int, THEN widened)
long right = (long) big * big;   // 10000000000
```

Java evaluates the right side with the types on the right side. The assignment target being `long` does not help. Cast **one operand** before multiplying.

### Integer division and `%` with negatives

```java
-7 / 2                  // -3   (truncates toward zero, not floor)
-7 % 2                  // -1   (sign follows the dividend)
7 % -2                  // 1
Math.floorDiv(-7, 2)    // -4
Math.floorMod(-7, 2)    // 1    (always 0..1 for divisor 2)
Math.floorMod(-1, 5)    // 4    (whereas -1 % 5 is -1)
5 / 2                   // 2    (integer division)
5 / 2.0                 // 2.5
```

`%` is the "remainder" and can be negative. For wrap-around (array indexes, clocks, circular buffers), use `floorMod`. `1 / 3 * 3` is `0`, not `1`: integer division happens first.

### Float and double accumulate error

```java
float fs = 0; for (int i = 0; i < 10; i++) fs += 0.1f;   // 1.0000001
1.10 - 1.00                                              // 0.10000000000000009
100 * 1.1                                                // 110.00000000000001
4.35 * 100                                               // 434.99999999999994
Math.round(4.35 * 100)                                   // 435
```

Never compare floating-point numbers with `==`. Compare with a tolerance (`Math.abs(a - b) < 1e-9`), or use `BigDecimal`. Never use a floating-point number as a loop counter or a map key.

### `NaN`, `Infinity` and `-0.0`

```java
1.0 / 0            // Infinity
-1.0 / 0           // -Infinity
0.0 / 0            // NaN
0.0 / 0 == 0.0 / 0 // false   (NaN is not equal to anything, even itself)
Double.isNaN(0.0 / 0)   // true
1 / 0              // ArithmeticException: / by zero  (integers throw!)
5 % 0              // ArithmeticException: / by zero
0.0 == -0.0        // true, but Double.valueOf(0.0).equals(-0.0) is false
```

Floating-point division by zero does **not** throw; it quietly gives `Infinity` or `NaN`, and `NaN` poisons every calculation it touches. Check with `Double.isNaN(x)`, never `x == Double.NaN`. Sorting and `Double.compare` treat NaN as larger than everything, and `Math.min(0.0, -0.0)` is `-0.0`.

### Casting a huge double saturates; casting between ints wraps

```java
(int) 3.99e10        // 2147483647   (clamped to the max)
(int) -3.99e10       // -2147483648
(int) Double.NaN     // 0
(long) 1e30          // 9223372036854775807
(int) -3.99          // -3  (truncates toward zero, does not round)
(byte) 200           // -56 (narrowing integer casts keep only the low bits)
(short) 40000        // -25536
```

Floating-to-integer casts **clamp**, integer-to-narrower-integer casts **wrap**. Both are silent. Large `long` values also lose precision as `double` (`(long)(double) Long.MAX_VALUE` is `9223372036854775807` only because it saturates; `float` cannot even hold 16,777,217 exactly).

### `Integer.parseInt` strictness

```output
For input string: "12.5"
For input string: "3000000000"
For input string: " 5"
Cannot parse null string
```

These are all `NumberFormatException`s: decimals, values outside the `int` range, and **spaces** (call `trim()` first) are rejected. Catch it when parsing user input. For `Integer.valueOf(127) == Integer.valueOf(127)` the wrapper cache story is in the Type Casting & Wrapper Classes topic.

### `Random(seed)` is deterministic; `Math.random()` is not for security

Same seed gives the same sequence (see above). That makes `Random` perfect for repeatable tests and terrible for passwords, session tokens and OTPs: its internal state can be reconstructed from a few outputs. Use `SecureRandom` for anything an attacker could benefit from guessing. A common myth is that `SecureRandom` "blocks forever". On modern JDKs, `new SecureRandom()` uses a non-blocking OS source and is fine; only `SecureRandom.getInstanceStrong()` may use a blocking source on some Linux setups (on my Mac it reported `NativePRNGBlocking`), so do not use that one in a request path.

### `DecimalFormat` rounds `HALF_EVEN` by default

```java
new DecimalFormat("#.##").format(0.125)   // 0.12   (exact tie goes to even)
new DecimalFormat("#.##").format(0.135)   // 0.14   (the double is slightly above 0.135)
new DecimalFormat("#.##").format(2.345)   // 2.35
new DecimalFormat("#.##").format(2.355)   // 2.35   (the double is slightly below 2.355)
```

```java
DecimalFormat dfUp = new DecimalFormat("#.##");
dfUp.setRoundingMode(RoundingMode.HALF_UP);
dfUp.format(0.125);                       // 0.13
```

Two things are going on: the default mode is banker's rounding, *and* the input is a `double` with its own hidden error. For money, format a `BigDecimal` that you already rounded.

### Locale changes the separators

```java
String.format(Locale.US, "%.2f", 1234.5)       // 1234.50
String.format(Locale.GERMANY, "%.2f", 1234.5)  // 1234,50
NumberFormat.getInstance(Locale.FRANCE).format(1234567.89)   // 1 234 567,89
NumberFormat.getCurrencyInstance(Locale.of("en", "IN")).format(1234567.5)  // ₹1,234,567.50
NumberFormat.getInstance(Locale.GERMANY).parse("1.234,5")  // 1234.5
NumberFormat.getInstance(Locale.US).parse("1.234,5")       // 1.234 (stops at the comma!)
```

`String.format("%.2f", x)` without a locale uses the JVM's default, so a server in Germany writes `1234,50` into your CSV or JSON. Pass `Locale.ROOT`/`Locale.US` for machine-readable output. The French grouping separator is a special non-breaking space character, so copying it into code or comparing it as text can surprise you. Parsing with the wrong locale silently stops at the first character it does not understand.

## Recap

- `double` and `float` cannot store most decimals exactly (`0.1 + 0.2 != 0.3`). Never use them for money, and never compare them with `==`.
- Build `BigDecimal` from a **String** or `valueOf`, never `new BigDecimal(double)`. Operations return new objects; `divide` needs a scale and `RoundingMode` unless the result is finite.
- `equals` on BigDecimal compares scale too; use `compareTo(...) == 0` (or `signum()`) for numeric equality.
- Integer overflow is silent. Use `Math.addExact`/`multiplyExact`/`toIntExact`, widen before multiplying, and beware `Math.abs(Integer.MIN_VALUE)`.
- `/` truncates toward zero and `%` can be negative; `floorDiv`/`floorMod` give the mathematical behaviour. `Math.round(-2.5)` is `-2`.
- Floating-point `/ 0` gives `Infinity`/`NaN` without throwing; check with `Double.isNaN`.
- Pick the right random class: `Random` (seeded tests), `ThreadLocalRandom` (general), `SecureRandom` (security).
- Formatting and rounding defaults (`DecimalFormat` is `HALF_EVEN`, `String.format` is locale-sensitive) are for display only; decide them on purpose.

## Check yourself

:::qa What does `new BigDecimal(0.1)` print, and what should you write instead?
It prints `0.1000000000000000055511151231257827021181583404541015625`, the exact value of the binary double. Use `new BigDecimal("0.1")` or `BigDecimal.valueOf(0.1)`.
:::

:::qa `new BigDecimal("1").divide(new BigDecimal("3"))` throws. Why, and how do you fix it?
The result 0.333... has no finite decimal form, so Java throws `ArithmeticException: Non-terminating decimal expansion`. Give a scale and rounding mode: `divide(three, 4, RoundingMode.HALF_UP)` gives `0.3333`.
:::

:::qa Why might a `HashMap<BigDecimal, String>` fail to find the key `2.00` when `2.0` was stored?
`BigDecimal.equals` and `hashCode` include the scale, so `2.0` and `2.00` are different keys, even though `compareTo` returns 0. Normalise with `stripTrailingZeros()` or use a `TreeMap`.
:::

:::qa What do `-7 / 2`, `-7 % 2`, `Math.floorMod(-7, 2)` and `Math.round(-2.5)` print?
`-3`, `-1`, `1` and `-2`. Integer division truncates toward zero, `%` keeps the sign of the dividend, `floorMod` returns a non-negative result for a positive divisor, and `Math.round` rounds ties toward positive infinity.
:::

:::qa `long x = 100_000 * 100_000;` gives `1410065408`. Why?
Both operands are `int`, so the multiplication overflows as an `int` and is only then widened to `long`. Cast one operand first: `(long) 100_000 * 100_000`, or use `Math.multiplyExact` with longs.
:::
