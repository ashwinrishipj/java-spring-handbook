---
title: Strings
summary: How String works: immutability, the string pool, == vs equals, common methods, StringBuilder, text blocks, formatting, and the classic traps.
level: beginner
---

## Why do we need this?

Almost every program handles text: names, emails, messages, file paths, JSON, SQL. Computers only understand numbers, so text has to be stored as a row of character codes. Doing this by hand, with a raw `char[]`, is painful:

```java
// ❌ text as a raw char array
char[] name = {'A', 's', 'h', 'a'};
char[] greeting = new char[6 + name.length];
// ...copy "Hello, " by hand, then copy name, then...
// How do you compare two of these? Search inside one? Convert to upper case?
```

Java gives you the `String` class so that text is easy: you write `"Asha"`, join with `+`, search with `indexOf`, compare with `equals`, and change case with `toUpperCase`.

Because strings are used *everywhere* (map keys, file names, passwords, class names), the Java designers made a very deliberate choice: a `String` can **never change** once created. That single decision gives you safety, thread-safety and speed, but it also creates most of the surprises in this topic: why `s.toUpperCase()` seems to "do nothing", why `==` sometimes works and sometimes does not, and why looping with `+` can be slow.

:::why
`String` makes text easy and safe to handle, and its immutability lets Java share, cache and secure strings, at the cost of a few surprises you must know.
:::

## The idea in plain words

A `String` is like **a sentence printed on a laminated card**. You can read it, copy it, and make a *new* card based on it (upper-cased, trimmed, joined with another). But you cannot erase a letter on the original card. Every "change" gives you a **new card**, and you must hold on to it.

```text
String s = "abc";
s.toUpperCase();         // makes a NEW card "ABC" and throws it away
s = s.toUpperCase();     // makes a new card and stores it in s
```

Because cards never change, Java can safely **share** them. If a hundred places in your program use the word `"hello"`, Java keeps just one card in a special shelf called the **string pool** and hands out the same card to everyone.

When you really need a *changeable* piece of text (building a long message in a loop), you use a **`StringBuilder`**: a whiteboard you can scribble on freely and convert into a card at the end.

## How it works

### Creating strings and the pool

```java
String a = "hello";               // literal: goes to the string pool
String b = "hello";               // same literal: reuses the pooled object
String c = new String("hello");   // new: forces a separate object on the heap
String d = c.intern();            // intern: returns the pooled version
System.out.println((a == b) + " " + (a == c) + " " + a.equals(c) + " " + (a == d));
```

```output
true false true true
```

```text
 Stack            Heap
 a --------+
 b --------+--->  "hello"   (pool)
 d --------+
 c ------------>  "hello"   (separate object)
```

- `==` asks "are these the **same object**?" `a == b` is true (one shared pooled object), `a == c` is false.
- `equals` asks "do they contain the **same characters**?" That is almost always what you want.

Since Java 7 the pool lives on the **heap** (earlier it lived in a special area called PermGen), so unused pooled strings can be garbage-collected.

### Why immutable?

| Reason | Explanation |
|---|---|
| **Security** | Class names, file paths, database URLs and passwords are strings. If another piece of code could change a `String` after you validated it, you would be hacked. |
| **Pooling** | Sharing one object between many variables is only safe if nobody can change it. |
| **Cached hash code** | A `String`'s `hashCode()` is computed once and remembered, so strings are super fast as `HashMap` keys. |
| **Thread safety** | Many threads can read the same string with no locks. |

Internally (since Java 9) strings use **compact strings**: text that is only Latin-1 is stored one byte per character instead of two, saving lots of memory. You never see this, but it explains why Java strings are cheaper than they used to be.

### Everyday methods

```java
String t = "  Hello, World  ";
System.out.println("[" + t.trim() + "][" + t.strip() + "]");
String h = "Hello, World";
System.out.println(h.length() + " " + h.charAt(4) + " " + h.indexOf('o')
    + " " + h.indexOf("o", 5) + " " + h.lastIndexOf('o') + " " + h.indexOf("zz"));
System.out.println(h.substring(7) + " " + h.substring(0, 5));
System.out.println(h.toUpperCase() + " " + h.contains("World")
    + " " + h.startsWith("Hell") + " " + h.endsWith("d"));
System.out.println(h.replace('l', 'L') + " " + h.replace("World", "Java"));
System.out.println(String.join("-", "a", "b", "c") + " " + "ab".repeat(3));
System.out.println("".isEmpty() + " " + "  ".isEmpty() + " " + "  ".isBlank());
```

```output
[Hello, World][Hello, World]
12 o 4 8 8 -1
World Hello
HELLO, WORLD true true true
HeLLo, WorLd Hello, Java
a-b-c ababab
true false true
```

| Method | Notes |
|---|---|
| `length()` | number of chars (UTF-16 units) |
| `charAt(i)` | char at index `i` (0-based); throws if out of range |
| `substring(begin)` / `substring(begin, end)` | `end` is **exclusive** |
| `indexOf(x)` / `lastIndexOf(x)` | position, or `-1` if absent |
| `contains`, `startsWith`, `endsWith` | boolean tests |
| `trim()` / `strip()` | remove surrounding whitespace |
| `isEmpty()` | length is 0; `isBlank()` is empty or only whitespace (Java 11) |
| `replace(a, b)` | replaces **all** occurrences, literal text |
| `replaceAll(regex, b)` | same but the first argument is a **regex** |
| `split(regex)` | split into a `String[]` |
| `join(sep, ...)`, `repeat(n)` | build strings (Java 8 / 11) |
| `toCharArray()`, `chars()` | to chars / to an `IntStream` |
| `equals`, `equalsIgnoreCase`, `compareTo` | comparing |

### Comparing strings

```java
System.out.println("apple".compareTo("banana") + " " + "b".compareTo("a")
    + " " + "apple".compareTo("app") + " " + "Apple".compareTo("apple"));
System.out.println("Java".equalsIgnoreCase("JAVA"));
```

```output
-1 1 2 -32
true
```

`compareTo` returns **negative** if the first comes before, **positive** if after, **0** if equal. It compares character codes, so `"Apple"` < `"apple"` (uppercase codes are smaller; difference `65 - 97 = -32`). If one string is a prefix of the other, the result is the length difference (`"apple"` vs `"app"` gives `2`). Use `compareToIgnoreCase` for human-style sorting.

### `StringBuilder` and `StringBuffer`

```java
StringBuilder sb = new StringBuilder("hello");
sb.append(' ').append("world").append(1).append(2.5).append(true);
System.out.println(sb);
sb.setLength(11);
sb.insert(0, ">> ");
System.out.println(sb);
sb.deleteCharAt(0);
sb.delete(0, 2);
sb.reverse();
System.out.println(sb);
```

```output
hello world12.5true
>> hello world
dlrow olleh
```

`StringBuilder` is a mutable sequence of chars. Its methods **change the same object** and return `this`, so you can chain calls. `StringBuffer` is the old, synchronized (thread-safe but slower) twin. In normal code use `StringBuilder`.

| | `String` | `StringBuilder` | `StringBuffer` |
|---|---|---|---|
| Mutable | No | Yes | Yes |
| Thread-safe | Yes (immutable) | No | Yes (synchronized) |
| Speed for repeated edits | Slow | Fast | Medium |

### Text blocks (Java 15+)

Triple quotes let you write multi-line text without `\n` and escaped quotes:

```java
String json = """
    {
      "name": "Asha",
      "age": 30
    }
    """;
System.out.print(json);
```

```output
{
  "name": "Asha",
  "age": 30
}
```

Java removes the common leading indentation (decided by the closing `"""` and the least-indented line). A trailing backslash `\` joins two lines into one. The opening `"""` must be followed by a line break.

### Formatting

```java
System.out.println(String.format("%5d|%-5d|%05d|%,d|%x|%10.3f|%-8s|%S|%b|%%",
    42, 42, 42, 1234567, 255, 3.14159, "hi", "up", true));
System.out.println("%s has %d items".formatted("cart", 3));
```

```output
   42|42   |00042|1,234,567|ff|     3.142|hi      |UP|true|%
cart has 3 items
```

Common specifiers: `%s` string, `%d` integer, `%f` decimal, `%.2f` two decimals, `%x` hex, `%b` boolean, `%c` char, `%n` newline, `%%` a literal percent. A number before the letter is the **width**, `-` means left-align, `0` pads with zeros, `,` adds thousands separators.

### Converting to and from strings

```java
System.out.println(String.valueOf(12) + String.valueOf(3.5) + String.valueOf(true)
    + String.valueOf(new char[]{'o', 'k'}));
```

```output
123.5trueok
```

`String.valueOf(x)` converts nearly anything. `Integer.parseInt("12")` goes the other way (Wrapper Classes topic).

### `switch` on strings

```java
String cmd = "stop";
switch (cmd) {
    case "go"   -> System.out.println("going");
    case "stop" -> System.out.println("stopping");
    default     -> System.out.println("?");
}
```

```output
stopping
```

It uses `equals` semantics (case-sensitive). Switching on a `null` string throws `NullPointerException` (see Control Flow).

## Edge cases & gotchas

### `==` vs `equals`: literals, `new`, and compile-time constants

```java
String a = "hello", c = new String("hello");
String half = "hel"; String full = half + "lo";
System.out.println(a == full);              // false: built at runtime
System.out.println(a == "hel" + "lo");      // true: folded at compile time
System.out.println(a == full.intern());     // true
final String fh = "hel";
System.out.println(a == fh + "lo");         // true: final constant folding
System.out.println(a == new StringBuilder("hello").toString());   // false
```

```output
false
true
true
true
false
```

Why?

- `"hel" + "lo"` is two literals; the compiler joins them into the literal `"hello"` at compile time, so it is the pooled object.
- `half + "lo"` involves a normal variable, so it is computed at **runtime** into a brand-new object.
- If the variable is `final` and initialised with a literal, it is a **compile-time constant**, so `fh + "lo"` folds again.

:::interview
"How many objects does `String s = new String("hi");` create?" Up to two: the pooled literal `"hi"` (if not already there) and the new heap object. Never rely on `==` for strings. Always `equals`.
:::

### `s.toUpperCase()` returns a new string: ignoring it is a bug

```java
String s = "abc";
s.toUpperCase();
s.replace('a', 'z');
System.out.println(s);
s = s.toUpperCase();
System.out.println(s);
```

```output
abc
ABC
```

The first two calls produced new strings that were thrown away. `s` still points to `"abc"`. Always assign the result. The same applies to `trim`, `substring`, `concat`, `strip`, `replace`...

### `compareTo` vs `equals`

`equals` answers yes/no. `compareTo` answers *ordering* and is case-sensitive: `"Zebra".compareTo("apple")` is **negative**, because `'Z'` (90) comes before `'a'` (97). For user-visible sorting use `String.CASE_INSENSITIVE_ORDER` or a `Collator`. And `compareTo(x) == 0` is true exactly when `equals(x)` is.

### `null` handling

```java
String n = null;
System.out.println(n + "x" + " " + (n + null) + " " + "abc".equals(n));
n.length();          // NullPointerException
n.equals("a");       // NullPointerException
System.out.println(Objects.equals(n, null) + " " + String.valueOf((Object) null));
```

```output
nullx nullnull false
NPE
NPE equals
true null
```

- Concatenating `null` with `+` is **allowed** and gives the text `"null"`. That can hide bugs ("Hello null").
- Calling any method on a null reference throws NPE.
- Put the **literal first**: `"abc".equals(n)` is `false` and safe; `n.equals("abc")` can crash. `Objects.equals(a, b)` handles nulls on both sides.

### `split` surprises

```java
System.out.println(Arrays.toString("a,b,,,".split(",")));          // trailing empties dropped
System.out.println(Arrays.toString("a,b,,,".split(",", -1)));      // keep them
System.out.println(Arrays.toString(",a,b".split(",")));            // leading kept
System.out.println("".split(",").length);                          // 1, not 0!
System.out.println(Arrays.toString("a.b.c".split(".")));           // []
System.out.println(Arrays.toString("a.b.c".split("\\.")));
System.out.println(Arrays.toString("a|b|c".split("|")));
System.out.println(Arrays.toString("a|b|c".split("\\|")));
System.out.println(Arrays.toString("a b   c".split(" ")));
System.out.println(Arrays.toString("a b   c".split("\\s+")));
```

```output
[a, b]
[a, b, , , ]
[, a, b]
1
[]
[a, b, c]
[a, |, b, |, c]
[a, b, c]
[a, b, , , c]
[a, b, c]
```

`split` takes a **regular expression**, not plain text:

- `"."` in regex means "any character", so every character is a separator and everything is empty (trailing empties are removed, giving `[]`). Escape it: `"\\."`.
- `"|"` is regex OR with empty alternatives, which matches the empty string between every character. Escape it: `"\\|"` (or use `Pattern.quote("|")`).
- Trailing empty strings are **dropped** unless you pass a negative limit.
- `"".split(",")` returns an array with one empty string, not an empty array.
- Multiple spaces produce empty strings in the middle; use `"\\s+"`.

### `substring` and `charAt` index rules

```java
"abc".substring(2, 1);     // begin > end
"abc".substring(4);
"abc".charAt(3);
System.out.println("abc".substring(3).length());
```

```output
Range [2, 1) out of bounds for length 3
Range [4, 3) out of bounds for length 3
Index 3 out of bounds for length 3
0
```

All throw `StringIndexOutOfBoundsException`. Rules: `substring(begin, end)` includes `begin` and **excludes** `end`; `begin == length` is allowed and gives `""`; `charAt` needs `0 <= i < length`. The result length is `end - begin`.

### Concatenation in loops is slow

```java
String slow = "";
for (int i = 0; i < 50_000; i++) slow += "x";           // new String each time
StringBuilder fast = new StringBuilder();
for (int i = 0; i < 50_000; i++) fast.append("x");
```

```output
50000 50000 plus=92ms builder=1ms
```

Each `+=` creates a whole new string and copies all previous characters, so `n` appends cost about `n²/2` copies. (Timings vary per machine, but the gap grows fast with size.) Use `StringBuilder` for loops. A single expression like `a + b + c` is fine because the compiler optimises it.

### `chars()` returns ints, not chars

```java
"ab".chars().forEach(x -> System.out.print(x + " "));
System.out.println();
"ab".chars().forEach(x -> System.out.print((char) x + " "));
System.out.println();
System.out.println("hello".chars().filter(ch -> ch == 'l').count());
```

```output
97 98 
a b 
2
```

`chars()` gives an `IntStream` of code units, so cast to `char` to print letters.

### Adding a `char` and an `int` to a string

```java
System.out.println("a" + 1 + 2);        // a12
System.out.println(1 + 2 + "a");        // 3a
System.out.println('a' + 1);            // 98
System.out.println((char) ('a' + 1));   // b
char ch = 'x'; String ss = "" + ch + 1; // x1
```

The operator rules are the same as in the Operators topic: numbers add until a `String` appears. A `char` is a number until it meets one.

### `StringBuilder.equals` is identity, and other builder notes

```java
StringBuilder s1 = new StringBuilder("a"), s2 = new StringBuilder("a");
System.out.println(s1.equals(s2) + " " + s1.toString().equals(s2.toString())
    + " " + (s1.compareTo(s2) == 0));
```

```output
false true true
```

`StringBuilder` does **not** override `equals` (so it is `==`). Compare `toString()` results, `contentEquals`, or `compareTo` (since Java 11). For a quick palindrome check, `new StringBuilder(s).reverse().toString().equals(s)` works. `deleteCharAt(i)` throws if `i` is out of range, and `setLength(n)` truncates or pads with `'\0'`.

### Unicode and `length()`

```java
String emoji = "a😀b";
System.out.println(emoji.length() + " " + emoji.codePointCount(0, emoji.length()));
System.out.println(new StringBuilder(emoji).reverse());
```

```output
4 3
b😀a
```

`length()` counts **UTF-16 code units**, not what people see as characters. An emoji uses two units (a *surrogate pair*), so the string looks like 3 characters but has length 4, and `charAt(1)` returns half an emoji. Use `codePointCount`, `codePoints()` and `codePointAt` for real characters. (Nicely, `StringBuilder.reverse()` keeps surrogate pairs together.)

### `trim` vs `strip`

```java
String nb = "\u2003hi\u2003";     // em-space: a Unicode whitespace
System.out.println(nb.trim().length() + " " + nb.strip().length());
```

```output
4 2
```

`trim()` only removes characters up to ASCII space (code <= 32). `strip()` (Java 11) understands Unicode whitespace. Prefer `strip()`, and `isBlank()` over `trim().isEmpty()`.

### Format errors happen at runtime

```java
String.format("%d", "x");
String.format("%s %s", "x");
```

```output
IllegalFormatConversionException d != java.lang.String
MissingFormatArgumentException Format specifier '%s'
```

The compiler does not check format strings. Wrong type or missing argument throws at runtime. A literal `%` must be written `%%`.

### `hashCode` and collisions

```java
System.out.println("Aa".hashCode() + " " + "BB".hashCode());
```

```output
2112 2112
```

Different strings can share a hash code. That is fine: `HashMap` uses `equals` to tell them apart. Never use `hashCode` as an identity for strings.

### Other small traps

- **`replace` vs `replaceAll`**: `"a.b.c".replace(".", "-")` gives `a-b-c`, but `replaceAll(".", "-")` gives `-----` (regex dot).
- **`toCharArray()` returns a copy**, so editing that array never changes the original string.
- **Passwords**: because a `String` lives in memory until garbage-collected and cannot be wiped, Java security APIs prefer a `char[]` that you can overwrite after use.
- **Escape sequences**: `\n` newline, `\t` tab, `\\` backslash, `\"` quote. In a text block you do not need to escape `"`.
- **`isEmpty()` vs `isBlank()`**: `"  ".isEmpty()` is `false`, `"  ".isBlank()` is `true`.

## Recap

- `String` is **immutable**: methods return new strings. Always keep the return value.
- Literals are pooled and shared; `new String(...)` makes a separate object. Compare content with `equals`, never `==`.
- `"a" + "b"` of literals and `final` constants is folded at compile time; runtime concatenation creates new objects.
- Put the literal first (`"abc".equals(x)`) or use `Objects.equals` to avoid null crashes.
- `split` and `replaceAll` take regexes: escape `.`, `|`, `$`, `*`, `+`, `?`, and note that trailing empties are dropped.
- Use `StringBuilder` for loops and heavy editing; `StringBuffer` only when thread safety is truly needed.
- `length()` counts UTF-16 units; emoji need code-point methods.
- Prefer `strip`, `isBlank`, text blocks and `formatted` in modern code.

## Check yourself

:::qa What does this print? `String a = "hi"; String b = new String("hi"); System.out.println((a == b) + " " + a.equals(b) + " " + (a == b.intern()));`
`false true true`. `b` is a separate object, so `==` is false, but the contents match. `b.intern()` returns the pooled `"hi"`, the same object as `a`.
:::

:::qa Why does `String s = "abc"; s.toUpperCase(); System.out.println(s);` print `abc`?
Strings are immutable. `toUpperCase()` returns a new string, which was ignored. You need `s = s.toUpperCase();`.
:::

:::qa What does `"a.b.c".split(".").length` return, and how do you fix it?
`0`. The argument is a regex where `.` matches any character, so everything is a separator and the empty trailing parts are dropped. Use `split("\\.")` to get 3.
:::

:::qa Why is `s += x` inside a 100,000-iteration loop a performance problem?
Every `+=` allocates a new string and copies all existing characters, so total work grows quadratically. Use one `StringBuilder` and `append`.
:::

:::qa What is `"😀".length()`, and why?
`2`. The emoji is outside the Basic Multilingual Plane, so it is stored as two UTF-16 code units (a surrogate pair). `codePointCount` would give 1.
:::
