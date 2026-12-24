---
title: Your First Program & Program Structure
summary: Hello World line by line, how to compile and run it, naming rules, comments, keywords, and the file rules that trip up beginners.
level: beginner
---

## Why do we need this?

Every language has a "front door": the exact place where the computer starts running your code. In some languages you just write a statement at the top of a file and it runs. In Java, the front door has a very specific shape, and if you get even one word wrong, nothing runs.

```java
// ❌ This is NOT a valid Java program
System.out.println("Hello");
```

Java also has strict rules about how you name things and how files relate to classes. These rules look fussy at first, but they exist for a good reason: when a project has 5,000 classes, the compiler and the JVM need a *predictable* way to find each one. If the class `Invoice` always lives in `Invoice.java`, nobody has to search.

Learning the structure early saves you hours of confusing errors such as `class Hello is public, should be declared in a file named Hello.java` or `Main method not found`.

:::why
Java needs one precise starting point (`main`) and strict naming rules so the compiler and JVM can find your code without guessing.
:::

## The idea in plain words

Think of a Java program as a **building with rooms**.

- A **class** is a room with a name on the door. All your code must live inside some room.
- The **`main` method** is the front door. When you run the program, the JVM walks in through this one door and nothing else.
- A **file** holds rooms. The rule: a room marked `public` must have its name on the file, so visitors can find it in the directory.
- **Comments** are sticky notes for humans; the compiler ignores them.
- **Keywords** (like `class`, `public`, `int`) are reserved words with fixed meanings, like signs reading "Exit" that you cannot reuse as room names.

```text
Hello.java
+---------------------------------+
| public class Hello {            |   <- room (class) name = file name
|     public static void main(..) |   <- front door (entry point)
|     {                           |
|         System.out.println(..); |   <- what happens inside
|     }                           |
| }                               |
+---------------------------------+
```

## How it works

### Hello World, line by line

```java title="Hello.java"
public class Hello {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
```

| Piece | Meaning |
|---|---|
| `public` | Anyone can access this class. The JVM (outside your code) needs to reach it. |
| `class Hello` | Declares a class named `Hello`. Everything lives inside classes. |
| `{ ... }` | Curly braces mark the start and end of a block (the class body, method body). |
| `public static void main(String[] args)` | The entry point. The JVM looks for exactly this. |
| `public` (on main) | The JVM must be able to call it from outside. |
| `static` | Belongs to the class, not to an object. The JVM can call it **without creating an object** first. |
| `void` | The method returns nothing. |
| `main` | The special name the JVM searches for. |
| `String[] args` | An array of text values passed on the command line. |
| `System.out.println(...)` | `System` is a class, `out` is a static field (a `PrintStream`), `println` is a method that prints and moves to a new line. |
| `;` | Every statement ends with a semicolon. |

### Compile and run

```bash
javac Hello.java    # creates Hello.class
java Hello          # runs it (no .class here!)
```

```output
Hello, World!
```

Since Java 11 you can also run a single source file directly:

```bash
java Hello.java
```

This compiles in memory and runs. It is perfect for small experiments. No `.class` file is left behind.

### Printing: `print`, `println`, `printf`

```java title="Print.java"
public class Print {
    public static void main(String[] args) {
        System.out.print("A");
        System.out.print("B");
        System.out.println("C");   // prints C then a newline
        System.out.println();      // just an empty line
        System.out.printf("%s is %d years, pi=%.2f%n", "Ravi", 30, Math.PI);
    }
}
```

```output
ABC

Ravi is 30 years, pi=3.14
```

- `print` writes text and stays on the same line.
- `println` writes text then a line break.
- `printf` fills in placeholders: `%s` text, `%d` whole number, `%.2f` decimal with two digits, `%n` platform-correct newline. We cover formatting more in the Strings topic.

### Comments

```java
// single-line comment

/* multi-line
   comment */

/**
 * Javadoc comment: used to generate HTML documentation.
 * @param args command-line arguments
 */
```

Use comments to explain **why**, not what. `i++; // add one to i` helps nobody.

### Command-line arguments (`args`)

The `args` array holds whatever you type after the class name:

```java title="Args.java"
public class Args {
    public static void main(String[] args) {
        System.out.println("count = " + args.length);
        for (int i = 0; i < args.length; i++) {
            System.out.println(i + ": " + args[i]);
        }
        if (args.length > 0) {
            int n = Integer.parseInt(args[0]);
            System.out.println("double = " + n * 2);
        }
    }
}
```

```bash
java Args
java Args 21 "hello world" x
```

```output
count = 0
count = 3
0: 21
1: hello world
2: x
double = 42
```

With no arguments, `args` is an **empty array**, not `null`. Quotes keep `hello world` as one argument. Arguments are always `String`s, so convert numbers yourself with `Integer.parseInt`.

### Naming conventions

The compiler does not enforce these, but every Java developer expects them:

| What | Style | Example |
|---|---|---|
| Class, interface, enum, record | `PascalCase` (UpperCamelCase) | `BankAccount` |
| Method, variable, parameter | `camelCase` | `calculateTotal`, `userName` |
| Constant (`static final`) | `UPPER_SNAKE_CASE` | `MAX_RETRIES` |
| Package | all lowercase, dots | `com.example.shop` |
| Generic type parameter | single capital letter | `T`, `E`, `K`, `V` |

### Identifiers and keywords

An **identifier** is a name you choose (class, variable, method). Rules:

- Can contain letters, digits, `_` and `$`.
- Cannot **start** with a digit.
- Cannot be a **keyword** (`class`, `int`, `if`, `for`, `static`, `new`, ...).
- Cannot be the literals `true`, `false`, `null`.
- Has no length limit, and is **case-sensitive**.

Legal: `count`, `_temp`, `$price`, `total2`. Illegal: `2total`, `my-name`, `class`, `my name`.

## Edge cases & gotchas

### The public class name must match the file name

```java title="Greeter.java"
public class Hello {
    public static void main(String[] args) {
        System.out.println("Hi");
    }
}
```

```output
Greeter.java:1: error: class Hello is public, should be declared in a file named Hello.java
public class Hello {
       ^
1 error
```

**Why:** when other code says `new Hello()`, the compiler finds `Hello.java` by name instead of scanning every file. **Fix:** rename the file or the class. A class *without* `public` can have any file name, but do not rely on that.

:::edge
Matching is case-sensitive. A class `Hello` in `hello.java` fails on most systems, even if your OS (macOS, Windows) does not care about file-name case.
:::

### Only one public top-level class per file

```java title="Two.java"
public class Two {
}
public class Other {
}
```

```output
Two.java:3: error: class Other is public, should be declared in a file named Other.java
public class Other {
       ^
1 error
```

A file can contain many classes, but at most **one** can be `public`, and it must match the file name. Beginners often put a few helper classes (without `public`) in one file. That compiles, but real projects keep one class per file.

### Missing `main`, or a wrong `main`

The launcher looks for the exact signature `public static void main(String[] args)`. Change any part and it complains. Real messages:

```java
public class NoMain {
    public void main(String[] args) { }          // not static
}
```

```output
Error: Main method is not static in class NoMain, please define the main method as:
   public static void main(String[] args)
```

```java
public class Static {
    static void main(String[] args) { }          // not public
}
```

```output
Error: Main method not found in class Static, please define the main method as:
   public static void main(String[] args)
or a JavaFX application class must extend javafx.application.Application
```

```java
public class Ret {
    public static int main(String[] args) { return 0; }   // returns int
}
```

```output
Error: Main method must return a value of type void in class Ret, please 
define the main method as:
   public static void main(String[] args)
```

Notice the important thing: **it compiles fine**. `javac` has no idea you meant this to be a program. The error appears only when you run it.

:::note Java 21 preview
Java 21 has a *preview* feature (instance main methods and unnamed classes) that relaxes these rules for beginners. It needs `--enable-preview` and is not final, so treat the classic signature as the real rule.
:::

### Allowed variations of `main`

These all work:

```java
public static void main(String[] args)        // classic
public static void main(String... args)       // varargs: same thing
public static void main(final String[] args)  // final param
public static void main(String args[])        // C-style array brackets
static public void main(String[] args)        // modifier order doesn't matter
```

The parameter name does not have to be `args`. You can call it `x`. Also, you can **overload** `main` with other parameter lists. Only the standard one is used as the entry point:

```java
public class M {
    public static void main(String[] args) { System.out.println("1"); }
    public static void main(String[] args, int x) { }   // just a normal method
}
```

If a file has several classes with `main`, you choose which one runs by class name:

```output
1
2
```

(the first from `java M`, the second from `java Second`, where `Second` was another class in the same file).

### Running with the wrong name or from the wrong place

`java Hello.class` fails with "Could not find or load main class". Use `java Hello`. Also, `java` searches the **classpath** (by default the current folder) for the class, so you must be in the folder that holds `Hello.class` (or pass `-cp`). We meet packages later; they change this slightly because you then run `java com.example.Hello` from the root folder.

### Single-file launch ignores the file-name rule

```java title="Odd.java"
public class Hello {
  public static void main(String[] a){ System.out.println("Hi from Hello"); }
}
```

```bash
java Odd.java
```

```output
Hi from Hello
```

In source-launch mode the first class in the file is run, and the file name does not have to match. This is only for scripts. `javac Odd.java` on the same file would fail.

### Case sensitivity everywhere

`Main`, `main` and `MAIN` are three different names. `String` is the class; `string` is not. `System.out.Println` is wrong; it is `println`.

```java
public class Wrong {
    public static void main(String[] args) {
        system.out.println("x");
        Int x = 3;
        System.out.Println("y");
    }
}
```

```output
Wrong.java:3: error: package system does not exist
        system.out.println("x");
              ^
Wrong.java:4: error: cannot find symbol
        Int x = 3;
        ^
  symbol:   class Int
  location: class Wrong
Wrong.java:5: error: cannot find symbol
        System.out.Println("y");
                  ^
  symbol:   method Println(String)
  location: variable out of type PrintStream
3 errors
```

"cannot find symbol" is the compiler's way of saying "I do not know that name." First suspect: a typo or wrong capitalisation.

### Syntax errors: read the first one only

```java
String s = "a"        // missing semicolon
int class = 5;        // keyword used as a name
```

```output
Wrong.java:4: error: ';' expected
        String s = "a"
                      ^
Wrong.java:5: error: not a statement
        int class = 5;
        ^
Wrong.java:5: error: ';' expected
        int class = 5;
           ^
Wrong.java:5: error: <identifier> expected
        int class = 5;
                 ^
4 errors
```

One real mistake can produce several errors, because the compiler gets confused after it. Always fix the **first** error, then recompile. The caret `^` shows where the compiler noticed the problem, which is often just *after* the real mistake (here, the missing `;` is reported at the end of the previous line).

### `print` vs `println` vs `printf`, and a char surprise

```java
System.out.println('a' + 'b');       // chars are numbers when added
System.out.println("" + 'a' + 'b');  // string first, so it joins
```

```output
195
ab
```

`'a'` is 97 and `'b'` is 98, so `'a' + 'b'` is the **number** 195. Starting with `""` makes it a String concatenation. Details in the Operators topic.

Another trap: `printf` does **not** add a newline by itself. Add `%n` (preferred) or `\n`.

### Unicode identifiers and `$`, `_`

Java source is Unicode, so these are legal:

```java
int größe = 5;
String 名前 = "Ken";
int $dollar = 1, _under = 2;
System.out.println(größe + 名前 + $dollar + _under);
```

```output
5Ken12
```

Legal does not mean wise. Keep names in plain English letters so every teammate can type them. Avoid `$` (used in generated code). A lone `_` is not allowed as a name: it was an error from Java 9, and in Java 21 it is a preview feature for "unnamed variables", so it is still rejected unless you enable previews.

### `var` is not a keyword

Since Java 10 you can write `var x = 10;` and the compiler infers the type. But `var` is a **reserved type name**, not a keyword, so this still compiles:

```java
var list = new java.util.ArrayList<String>();
var n = 10;
int var = 3;            // legal, but please don't
System.out.println(list + " " + n + " " + var);
```

```output
[x] 10 3
```

You cannot use `var` as a class name, though. More on `var` limits in the Variables topic.

:::warn
The compiler error shows the **first** place it got confused, not necessarily the real cause. If a line looks fine, check the line before it for a missing `;`, `)` or `}`.
:::

## Recap

- Execution starts at `public static void main(String[] args)`. Each word has a reason.
- `javac File.java` compiles; `java ClassName` runs; `java File.java` does both for one file.
- A `public` class must live in a file with the same name (case-sensitive); one public class per file.
- A wrong `main` signature compiles but fails at launch with a clear message.
- `args` is an empty array (not null) when no arguments are given; all values are Strings.
- Names are case-sensitive; classes are `PascalCase`, methods and variables `camelCase`, constants `UPPER_SNAKE`.
- Fix the first compiler error first; the others are often side effects.
- `println` adds a newline, `print` does not, `printf` needs `%n`.

## Check yourself

:::qa Why is `main` declared `static`?
The JVM needs to call it before any object exists. A `static` method belongs to the class, so the JVM can call `Hello.main(args)` without creating a `Hello` object.
:::

:::qa A file `Test.java` contains `public class Demo { ... }`. What happens and why?
The compiler fails with `class Demo is public, should be declared in a file named Demo.java`. A public class must live in a file with the same name so the compiler can find it by name.
:::

:::qa What does `System.out.println('a' + 'b');` print?
`195`. Both are `char`s, so `+` adds their numeric codes (97 + 98). To get `ab`, start with a string: `"" + 'a' + 'b'`.
:::

:::qa You run `java Args` with no arguments and the code reads `args[0]`. What happens?
`args` is an empty array, so `args[0]` throws `ArrayIndexOutOfBoundsException`. Always check `args.length` first.
:::

:::qa Does `public static int main(String[] args)` compile? Does it run?
It compiles (it is just a method) but `java` refuses to start it: "Main method must return a value of type void".
:::
