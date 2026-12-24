---
title: Regex & Text Utilities
summary: Search, validate and rewrite text with regular expressions, plus the handy text tools in the JDK and their surprising traps.
level: intermediate
---

## Why do we need this?

Programs spend a lot of their life chewing on text: log lines, form input, CSV files, dates, IDs. Suppose you must pull the year out of every date in a sentence. With only `indexOf` and `substring` you end up with something like this:

```java
int i = text.indexOf('-');
String year = text.substring(i - 4, i);   // no '-'? two dates? a typo?
```

Each new requirement adds another `if` and another off-by-one bug. A **regular expression** (regex) lets you *describe the shape* of the text instead: "four digits, a dash, two digits, a dash, two digits". The engine does the searching.

```java
Pattern.compile("(\\d{4})-(\\d{2})-(\\d{2})")
```

The JDK also has a set of smaller text tools (joining, formatting, checking characters) that save you from reinventing them.

:::why
A regex describes what text *looks like*, so you can find, check, extract and rewrite it without hand-written index arithmetic.
:::

## The idea in plain words

A regex is a **stencil**. You slide it along the text and see where the text shows through the holes. `\d` is a hole shaped like a digit, `.` is a hole that fits almost any character, and `+` means "as many of the previous hole as you like, at least one".

Java splits the job into two objects:

```text
Pattern   the compiled stencil        (make once, share freely)
Matcher   one pass over one text      (remembers where it is, not shareable)
```

Compiling is like cutting the stencil. It costs something, so you cut it once and reuse it. Each time you apply it to a new text you get a fresh `Matcher`, which keeps track of the current position and what was captured.

## How it works

### The building blocks

| Syntax | Means |
|---|---|
| `abc` | exactly those characters |
| `.` | any character except a line break |
| `\d` `\w` `\s` | digit, word char (`a-zA-Z0-9_`), whitespace |
| `\D` `\W` `\S` | the opposites |
| `[abc]` `[a-z]` `[^0-9]` | one from a set, a range, not in the set |
| `^` `$` `\b` | start, end, word boundary |
| `*` `+` `?` | 0 or more, 1 or more, 0 or 1 |
| `{3}` `{2,5}` `{2,}` | exactly 3, 2 to 5, 2 or more |
| `a\|b` | `a` or `b` |
| `(...)` | group and capture |
| `(?:...)` | group without capturing |

Because a Java string treats `\` as special too, you write `\d` as `"\\d"` in source code.

### Pattern and Matcher

```java
Pattern date = Pattern.compile("(\\d{4})-(\\d{2})-(\\d{2})");
Matcher m = date.matcher("Released 2023-09-19, patched 2024-01-16.");
while (m.find()) {
    System.out.println(m.group() + " year=" + m.group(1)
        + " at " + m.start() + ".." + m.end());
}
```

```output
2023-09-19 year=2023 at 9..19
2024-01-16 year=2024 at 29..39
```

`find()` jumps to the next match. `group()` (or `group(0)`) is the whole match and `group(1)`, `group(2)`... are the parenthesised parts, counted by their opening bracket. `end()` is exclusive, like `substring`.

### Three ways to ask "does it match?"

| Method | The pattern must match |
|---|---|
| `matches()` | the **whole** input |
| `lookingAt()` | a prefix (from the start) |
| `find()` | **anywhere**, and can be repeated |

```java
Pattern d = Pattern.compile("\\d+");
System.out.println(d.matcher("123abc").matches()    + " "
    + d.matcher("123abc").lookingAt() + " "
    + d.matcher("abc123").find()      + " "
    + d.matcher("abc123").lookingAt());
```

```output
false true true false
```

For a one-off check there is also `"text".matches(regex)`, which behaves like `matches()`.

### Named and non-capturing groups

Numbers are hard to read and shift when you edit the pattern. Name the groups instead:

```java
Pattern log = Pattern.compile("(?<level>INFO|WARN|ERROR)\\s+(?<msg>.*)");
Matcher m = log.matcher("ERROR   disk full");
if (m.matches()) {
    System.out.println(m.group("level") + " | " + m.group("msg"));
}
```

```output
ERROR | disk full
```

Use `(?:ab)+` when you only need grouping. It does not take up a group number.

### Greedy, reluctant and possessive

Quantifiers are **greedy** by default: they grab as much as possible, then give characters back until the rest fits. Add `?` to make them **reluctant** (take as little as possible).

```java
String html = "<b>one</b> and <b>two</b>";
for (String re : new String[]{"<b>.*</b>", "<b>.*?</b>", "<b>[^<]*</b>"}) {
    System.out.println(re + " -> " + Pattern.compile(re).matcher(html)
        .results().map(MatchResult::group).toList());
}
```

```output
<b>.*</b> -> [<b>one</b> and <b>two</b>]
<b>.*?</b> -> [<b>one</b>, <b>two</b>]
<b>[^<]*</b> -> [<b>one</b>, <b>two</b>]
```

The third one says precisely what can be inside (anything but `<`), which is usually clearer and faster than `.*?`. A trailing `+` (`.*+`) is **possessive**: it grabs and never gives back.

(This is a demo. Do not parse real HTML with regex: use a proper parser.)

### Streams and predicates

```java
System.out.println(Pattern.compile("\\d+").matcher("a1b22c333")
    .results().map(MatchResult::group).toList());          // Java 9
System.out.println(Pattern.compile("\\s*,\\s*")
    .splitAsStream("a , b,c").toList());

System.out.println(Stream.of("ann", "bob42", "cy")
    .filter(Pattern.compile("\\d").asPredicate()).toList());        // find
System.out.println(Stream.of("ann", "bob42", "cy")
    .filter(Pattern.compile("[a-z]+").asMatchPredicate()).toList()); // whole
```

```output
[1, 22, 333]
[a, b, c]
[bob42]
[ann, cy]
```

### Replacing

In the replacement text, `$1` means "group 1" and `${name}` means a named group.

```java
System.out.println("2024-01-16".replaceAll("(\\d+)-(\\d+)-(\\d+)", "$3/$2/$1"));
System.out.println("John Smith"
    .replaceAll("(?<first>\\w+) (?<last>\\w+)", "${last}, ${first}"));
System.out.println(Pattern.compile("\\w+").matcher("hello big world")
    .replaceAll(r -> r.group().substring(0, 1).toUpperCase()
                   + r.group().substring(1)));             // a function (Java 9)
System.out.println("a.b.c".replace(".", "-") + " "
    + "a.b.c".replaceAll(".", "-") + " "
    + "a.b.c".replaceFirst("\\.", "-"));
```

```output
16/01/2024
Smith, John
Hello Big World
a-b-c ----- a-b.c
```

Note the last line: `replace` is **literal**, `replaceAll` and `replaceFirst` take a **regex**.

### Lookahead and lookbehind

These check what comes next (or before) **without including it** in the match.

| Syntax | Meaning |
|---|---|
| `(?=x)` / `(?!x)` | followed by / not followed by `x` |
| `(?<=x)` / `(?<!x)` | preceded by / not preceded by `x` |

```java
System.out.println(Pattern.compile("\\d+(?= USD)").matcher("5 EUR, 10 USD")
    .results().map(MatchResult::group).toList());
System.out.println(Pattern.compile("(?<=\\$)\\d+").matcher("cost $40, qty 7")
    .results().map(MatchResult::group).toList());
System.out.println("1234567".replaceAll("\\B(?=(\\d{3})+$)", ","));
```

```output
[10]
[40]
1,234,567
```

### Flags

| Flag | Inline | Effect |
|---|---|---|
| `CASE_INSENSITIVE` | `(?i)` | ignore case (ASCII only by default) |
| `MULTILINE` | `(?m)` | `^` and `$` match at every line |
| `DOTALL` | `(?s)` | `.` also matches line breaks |
| `COMMENTS` | `(?x)` | ignore spaces, allow `#` comments |
| `UNICODE_CHARACTER_CLASS` | `(?U)` | `\w`, `\d`, `\s` follow Unicode |

`COMMENTS` mode with a text block makes long patterns readable:

```java
Pattern phone = Pattern.compile("""
    (\\d{3})   # area
    -          # dash
    (\\d{4})   # number
    """, Pattern.COMMENTS);
System.out.println(phone.matcher("555-1234").matches());   // true
```

### Other text utilities

```java
System.out.println(String.join(", ", "a", "b", "c"));

StringJoiner sj = new StringJoiner(", ", "[", "]");
System.out.println(sj);
sj.setEmptyValue("(none)");
System.out.println(sj);
sj.add("x").add("y");
System.out.println(sj);

System.out.println(Stream.of("a", "b").collect(Collectors.joining(" | ", "<", ">")));
System.out.println("x\ny\r\nz".lines().toList());
System.out.println("Hi %s, you are %d".formatted("Ann", 30));
System.out.println(String.format("|%-6s|%6.2f|%05d|", "ab", 3.14159, 42));
```

```output
a, b, c
[]
(none)
[x, y]
<a | b>
[x, y, z]
Hi Ann, you are 30
|ab    |  3.14|00042|
```

- `lines()` splits on `\n`, `\r\n` or `\r`, so Windows files are handled.
- `strip`, `repeat`, `isBlank` and format specifiers are covered in the Strings topic.

The `Character` class answers questions about single characters, and `Scanner` can pull matches out of text:

```java
System.out.println("a1 B_2".chars().filter(Character::isDigit).count());   // 2
System.out.println(Character.isLetter('é') + " " + Character.isLetterOrDigit('_')
    + " " + Character.toUpperCase('q') + " " + ('7' - '0'));       // true false Q 7

Scanner sc = new Scanner("age: 42, height: 180");
System.out.println(sc.findAll("\\d+").map(MatchResult::group).toList()); // [42, 180]
```

## Edge cases & gotchas

### Double escaping

```java
System.out.println("\\d".length());                       // 2: a backslash and a d
System.out.println("a\\b".matches("a\\\\b"));             // true
System.out.println("C:\\tmp\\x".split("\\\\").length);    // 3
```

There are two layers. Java turns `"\\\\"` into the two characters `\\`, and the regex engine reads those as "one literal backslash". So matching a single backslash needs **four** in source code.

### `matches` checks the whole string

```java
System.out.println("abc123".matches("\\d+") + " "
    + Pattern.compile("\\d+").matcher("abc123").find());
```

```output
false true
```

People coming from other languages expect "contains". Use `find()` for that. On the flip side, for validation `matches()` is what you want: with `find()`, the input `"123; DROP TABLE"` would pass a digits check.

### Calling `group()` before a match

```java
Pattern d = Pattern.compile("\\d+");
d.matcher("123").group();
```

```output
java.lang.IllegalStateException: No match found
```

`group()` reports the result of the **last** match attempt, and you have not made one. Always check the boolean from `matches()` or `find()` first. Each `find()` moves forward, so calling it twice in a condition skips a match.

### `split` with regex characters

```java
System.out.println(Arrays.toString("a.b".split(".")));                  // []
System.out.println(Arrays.toString("a.b".split("\\.")));                // [a, b]
System.out.println(Arrays.toString("a|b".split("|")));                  // [a, |, b]
System.out.println(Arrays.toString("a|b".split(Pattern.quote("|"))));   // [a, b]
```

`.` means "any character" and `|` means "or". The Strings topic covers the rest of `split`'s habits, such as dropping trailing empty strings.

### User input inside a regex

```java
String user = "1+1";
System.out.println("what is 1+1?".matches(".*" + user + ".*") + " "
    + "what is 1+1?".matches(".*" + Pattern.quote(user) + ".*"));
"a".matches("(");
```

```output
false true
java.util.regex.PatternSyntaxException: Unclosed group near index 1
(
```

`+` was read as a quantifier. Text from users must be wrapped in `Pattern.quote`, which makes every character literal. Otherwise it gives wrong results, crashes, or lets someone send a deliberately slow pattern.

### `$` and `\` in the replacement string

```java
"price: X".replaceAll("X", "$5");     // IndexOutOfBoundsException: No group 5
"a".replaceAll("a", "c:\\");          // IllegalArgumentException
System.out.println("price: X".replaceAll("X", Matcher.quoteReplacement("$5")));
```

```output
price: $5
```

The replacement has its own mini-language where `$` and `\` are special. Use `Matcher.quoteReplacement` for any replacement that comes from data, or use `replace` if you do not need a regex at all.

### Catastrophic backtracking

This looks harmless: "eleven comma-ended fields, then `P`".

```java
Pattern slow = Pattern.compile("(.*,){11}P");
Pattern fast = Pattern.compile("([^,]*,){11}P");
```

Call `matches()` with both on `"1,"` repeated `n` times (no `P`, so both fail). Counting how many characters the engine reads (by passing in a custom `CharSequence` that counts `charAt` calls) gives:

```output
fields=10 slow=6138 fast=50
fields=15 slow=193510 fast=56
fields=20 slow=4783332 fast=56
fields=25 slow=71957634 fast=56
```

`.*` can swallow commas, so there are countless ways to divide the text into eleven pieces, and the engine tries them all before giving up. `[^,]*` cannot cross a comma, so there is only one way. A request handler with a pattern like the first can be frozen by one crafted input (called **ReDoS**).

Java's engine has shortcuts that rescue some famous examples such as `(a+)+b`, but do not count on them. Avoid nested or overlapping repetition, be specific about what each part may contain, and limit input length.

:::warn
A regex that passes your tests with short input can take seconds or hours on a slightly longer one that *almost* matches.
:::

### `StackOverflowError` on long input

```java
"a".repeat(100_000).matches("(a|b)*");    // java.lang.StackOverflowError
"a".repeat(100_000).matches("[ab]*");     // true
```

A repeated **group** with alternatives uses recursion, one level per repetition. A character class does the same job in a simple loop.

### Patterns that match nothing

```java
System.out.println("abc".replaceAll("x*", "-"));
System.out.println(Pattern.compile("a*").matcher("baaa").results()
    .map(r -> "'" + r.group() + "'@" + r.start()).toList());
```

```output
-a-b-c-
[''@0, 'aaa'@1, ''@4]
```

`x*` happily matches zero characters, so it "matches" between every pair of letters. If empty matches make no sense, use `+`.

### `\w`, `\d` and `\s` are ASCII by default

```java
System.out.println("é".matches("\\w") + " " + "é".matches("(?U)\\w") + " "
    + "é".matches("\\p{L}"));
System.out.println("\u00A0".matches("\\s") + " " + "\u00A0".isBlank());
System.out.println("😀".matches(".") + " " + "😀".length());
```

```output
false true true
false false
true 2
```

A name validator built on `\w` rejects "José". Use `\p{L}` (any letter) or the `(?U)` flag. The non-breaking space `\u00A0`, common in text copied from web pages, is not whitespace for either `\s` or `isBlank`. An emoji is one character to the regex but two `char`s to `length()`.

Case-insensitive matching has the same ASCII default: `Pattern.compile("ärger", Pattern.CASE_INSENSITIVE)` does not match `"ÄRGER"` unless you also add `Pattern.UNICODE_CASE`.

### `$` also matches before a final line break

```java
System.out.println("abc\n".matches("abc$") + " "
    + Pattern.compile("abc$").matcher("abc\n").find());
```

```output
false true
```

With `find()`, `$` accepts a trailing newline. For strict validation use `matches()`, or end the pattern with `\z` ("the very end").

### Compiling in a loop

```java
// ❌ bad: compiles the pattern on every call
boolean ok = line.matches("\\d{4}-\\d{2}-\\d{2}");

// ✅ good: compile once
private static final Pattern DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
boolean ok = DATE.matcher(line).matches();
```

`String.matches` and `replaceAll` compile a new `Pattern` each time, and so does `split` unless the delimiter is a simple single character such as `","` or `"\\."`. `Pattern` is immutable and thread-safe, so a `static final` constant is ideal. `Matcher` is **not** thread-safe: never share one.

### Locale changes case and number formats

```java
System.out.println("TITLE".toLowerCase(Locale.forLanguageTag("tr")) + " "
    + "TITLE".toLowerCase(Locale.ROOT));
System.out.println(String.format(Locale.GERMANY, "%.2f", 3.5) + " "
    + String.format(Locale.US, "%.2f", 3.5));
```

```output
tıtle title
3,50 3.50
```

Without an explicit locale these methods use the machine's setting, so code can work on your laptop and fail on a server. For protocols, keys and files, pass `Locale.ROOT`.

### `MessageFormat` eats single quotes

```java
System.out.println(MessageFormat.format("It's {0}", "fine"));
System.out.println(MessageFormat.format("It''s {0}", "fine"));
System.out.println(MessageFormat.format("{0} items", 1234567));
```

```output
Its {0}
It's fine
1,234,567 items
```

In `MessageFormat` a single quote starts "literal mode", so the placeholder was never replaced. Double the quote. It also formats numbers for the locale, which surprises people when the number is an ID.

### Text that looks equal but is not

```java
String a = "caf\u00e9";       // é as one character
String b = "cafe\u0301";      // e plus a combining accent
System.out.println(a + " " + b + " " + a.equals(b) + " " + a.length() + " " + b.length());
System.out.println(Normalizer.normalize(b, Normalizer.Form.NFC).equals(a));
```

```output
café café false 4 5
true
```

Unicode allows two spellings of the same visible letter. If you compare or store user names, normalise them first with `java.text.Normalizer`.

:::interview
"Why is `.*` risky?" It is greedy and can match almost anything, so it over-matches and may cause heavy backtracking. Prefer a negated class such as `[^,]*`.
:::

## Recap

- `Pattern` is the compiled, reusable, thread-safe rule. `Matcher` is one stateful pass over one text.
- `matches()` = whole input, `lookingAt()` = start, `find()` = anywhere. Check the result before calling `group()`.
- Quantifiers are greedy by default. Prefer a precise class like `[^<]*` over `.*`.
- Escape user data with `Pattern.quote`, and replacement data with `Matcher.quoteReplacement`.
- Nested or overlapping repetition can explode on input that almost matches. Keep patterns specific and inputs bounded.
- `\w`, `\d`, `\s` and case-insensitivity are ASCII-only unless you ask for Unicode.
- Give `Locale.ROOT` to case conversion and formatting of machine-readable text.
- Do not use regex for HTML, JSON or other nested formats: use a parser.

## Check yourself

:::qa What is the difference between `matches()` and `find()`?
`matches()` succeeds only if the whole input fits the pattern. `find()` looks for the next place anywhere in the input and can be called repeatedly.
:::

:::qa What does `"a.b.c".replaceAll(".", "-")` print?
`-----`. The `.` is a regex meaning any character, so all five are replaced. Use `replace(".", "-")` or `"\\."` to replace only the dots.
:::

:::qa How many backslashes does a Java string need to match one literal backslash with a regex?
Four: `"\\\\"`. Java turns them into two, and the regex engine reads those two as one literal backslash.
:::

:::qa Why should a `Pattern` be a `static final` field but a `Matcher` not?
A `Pattern` is immutable, thread-safe and costly to compile, so sharing it is ideal. A `Matcher` holds the current position and captured groups, so sharing it between threads corrupts results.
:::
