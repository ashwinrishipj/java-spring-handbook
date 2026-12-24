---
title: What is Java? JDK, JRE & JVM
summary: Why Java was created, how source code becomes bytecode and then machine code, and what the JDK, JRE and JVM each do.
level: beginner
---

## Why do we need this?

Imagine you wrote a program in the early 1990s. You wanted it to run on a Windows PC, a Unix server and a set-top box. With languages like C or C++, you had a painful choice: rewrite parts of the program for every machine, or compile it separately for each one and hope nothing behaves differently.

```text
Your C code  -->  compile for Windows  -->  prog.exe   (works only on Windows)
Your C code  -->  compile for Linux    -->  prog       (works only on Linux)
Your C code  -->  compile for Mac      -->  prog       (works only on Mac)
```

C and C++ also let you poke around in raw memory using **pointers**. That is powerful, but one wrong pointer can crash the whole program, corrupt data, or open a security hole. And you had to free memory yourself; forget once and you leak it, free twice and you crash.

Java was built to fix both problems:

- **Write once, run anywhere.** You compile *once* into a neutral format called **bytecode**. Any computer that has a Java Virtual Machine (JVM) can run that bytecode.
- **Memory safety.** No raw pointers, array bounds are checked, and a **garbage collector** frees unused memory for you.

:::why
Java exists so that you can write a program once, compile it once, and run it on any machine that has a JVM, without being able to corrupt memory by accident.
:::

Everything else in this handbook, from `ArrayList` to Spring Boot, sits on top of this idea.

## The idea in plain words

Think of a **translator at a conference**. You write your speech in one language (Java source). A first translator (`javac`) turns it into a neutral "conference language" (bytecode). In each country, a local interpreter (the JVM) turns the neutral language into what the local audience understands (the machine code of that CPU).

```text
  Hello.java          Hello.class                 CPU instructions
 (you write)   -->   (bytecode, portable)   -->   (Windows / Linux / Mac / ARM / x86)
        javac                       JVM (java command)
```

You only ship the middle part. The interpreter is different on each operating system, but it understands the same neutral language. That is why **your program is platform independent, but the JVM is not**: there is a separate JVM download for Windows, Linux, macOS, x86 and ARM.

Three names you will hear all the time:

- **JVM** (Java Virtual Machine): the engine that runs bytecode.
- **JRE** (Java Runtime Environment): the JVM plus the standard library classes (`String`, `ArrayList`, ...). Enough to *run* programs.
- **JDK** (Java Development Kit): the JRE plus the developer tools (`javac`, `jar`, `javap`, ...). What you install to *write* programs.

## How it works

### JDK, JRE, JVM: the nesting dolls

```text
+------------------------- JDK -------------------------+
|  javac, jar, javadoc, jshell, javap, jdb ...           |
|  +--------------------- JRE ---------------------+     |
|  |  Standard library (java.lang, java.util, ...) |     |
|  |  +---------------- JVM -----------------+     |     |
|  |  | class loader, bytecode verifier,     |     |     |
|  |  | interpreter, JIT compiler, GC        |     |     |
|  |  +--------------------------------------+     |     |
|  +-----------------------------------------------+     |
+--------------------------------------------------------+
```

| Name | Contains | Use it for |
|---|---|---|
| JVM | class loader, interpreter, JIT, garbage collector | Executing bytecode |
| JRE | JVM + core libraries | Running Java programs |
| JDK | JRE + `javac` and other tools | Developing Java programs |

Since Java 11 there is no separate JRE download from most vendors. You install a JDK and that is it. You will still see the word "JRE" in old tutorials and error messages.

### From source to running program

Create a file called `Hello.java`:

```java title="Hello.java"
public class Hello {
    public static void main(String[] args) {
        int a = 2, b = 3;
        System.out.println("Sum = " + (a + b));
    }
}
```

Compile and run it:

```bash
javac Hello.java     # produces Hello.class (bytecode)
java Hello           # starts a JVM and runs the class
```

```output
Sum = 5
```

`javac` is the **compiler**. It checks your code for errors and writes `Hello.class`. `java` is the **launcher**. It starts a JVM, loads `Hello.class` and calls `main`.

### What is inside a `.class` file?

Bytecode is a list of tiny instructions for an imaginary computer. You can look at it with `javap -c`:

```bash
javap -c Hello
```

```output
Compiled from "Hello.java"
public class Hello {
  public Hello();
    Code:
       0: aload_0
       1: invokespecial #1                  // Method java/lang/Object."<init>":()V
       4: return

  public static void main(java.lang.String[]);
    Code:
       0: iconst_2
       1: istore_1
       2: iconst_3
       3: istore_2
       4: getstatic     #7                  // Field java/lang/System.out:Ljava/io/PrintStream;
       7: iload_1
       8: iload_2
       9: iadd
      10: invokedynamic #13,  0             // InvokeDynamic #0:makeConcatWithConstants:(I)Ljava/lang/String;
      15: invokevirtual #17                 // Method java/io/PrintStream.println:(Ljava/lang/String;)V
      18: return
}
```

Read `main` like a recipe: push 2, store it in slot 1 (`a`), push 3, store in slot 2 (`b`), load the print stream, load both numbers, `iadd` adds them, then call `println`. It is not machine code: no real CPU understands `iadd`. The JVM does.

### Compiled or interpreted? Both.

People argue about this, but the honest answer is: **both**.

1. `javac` **compiles** source to bytecode (ahead of time).
2. The JVM starts by **interpreting** bytecode, one instruction at a time. This starts fast.
3. The JVM counts how often each method runs. "Hot" methods are compiled by the **JIT** (Just-In-Time) compiler into real machine code for your CPU, with many optimizations. After that they run at near-native speed.

That is why Java programs feel slow for the first second and then speed up. This is called **warm-up**.

### Platform independence in one picture

```text
              Hello.class  (same file everywhere)
                   |
   +---------------+----------------+
   |               |                |
JVM for Windows  JVM for Linux   JVM for macOS ARM
   |               |                |
x86 machine code  x86 machine code  ARM machine code
```

### Versions and LTS

Java gets a new version every **six months**. Most are short-lived. Every few years one is marked **LTS** (Long-Term Support), which gets years of security updates and is what companies actually run.

| Version | Released | LTS? | Notable additions |
|---|---|---|---|
| 8 | 2014 | Yes | lambdas, streams, `Optional`, new date/time API |
| 11 | 2018 | Yes | `var` for lambdas params, `String.isBlank/strip/repeat`, HTTP client |
| 17 | 2021 | Yes | records, sealed classes, text blocks, switch expressions |
| 21 | 2023 | Yes | virtual threads, pattern matching for `switch`, record patterns |

This handbook uses **Java 21** and Spring Boot 3, which needs at least Java 17.

### Installing and checking

Download a JDK 21 from a vendor such as Eclipse Temurin, Amazon Corretto, or use your package manager (`brew install openjdk@21`, `sdk install java 21-tem` with SDKMAN). Then check:

```bash
java -version
javac -version
```

```output
openjdk version "21.0.12.1" 2026-08-18
OpenJDK Runtime Environment Homebrew (build 21.0.12.1)
OpenJDK 64-Bit Server VM Homebrew (build 21.0.12.1, mixed mode, sharing)
javac 21.0.12.1
```

"mixed mode" in that output means the JVM does both interpretation and JIT compilation, as described above.

## Edge cases & gotchas

### "Platform independent" but the JVM is platform dependent

Your *bytecode* is portable. The *JVM* is a normal native program, so you need the right build for each OS and CPU. A JVM for Windows x86 cannot run on a Mac with an ARM chip. When someone says "Java is platform independent", they mean your `.class` files, not the JDK installation.

:::edge
Java is platform independent; the JVM is not. Same bytecode, different JVM per platform.
:::

### Bytecode is not machine code

A common wrong answer: "javac converts Java into machine code." It does not. `javac` produces **bytecode**, which no CPU runs directly. Machine code appears only later, inside the JVM, when the JIT compiles hot methods. (There is also **GraalVM Native Image**, which can compile ahead of time to a real executable, but that is a different tool and trades away some flexibility.)

### `javac` vs `java`

`javac` takes a **source file name** with the `.java` extension. `java` takes a **class name** without the extension.

```bash
javac Hello.java     # correct
java Hello           # correct

java Hello.class     # wrong
```

```output
Error: Could not find or load main class Hello.class
Caused by: java.lang.ClassNotFoundException: Hello.class
```

The JVM thought `Hello.class` was a class named `class` inside a package named `Hello`. Drop the extension. If you forgot to compile first, or you run from the wrong folder, you see the same kind of message:

```output
Error: Could not find or load main class Missing
Caused by: java.lang.ClassNotFoundException: Missing
```

:::tip Quick shortcut since Java 11
For a single small file you can skip the compile step: `java Hello.java` compiles in memory and runs it. Great for experiments.
:::

### `javac` not found (JAVA_HOME and PATH problems)

Two settings confuse beginners:

- **PATH** tells your terminal where to find the commands `java` and `javac`.
- **JAVA_HOME** is a variable that tools like Maven, Gradle and many IDEs use to find the JDK.

Typical mistakes:

- You installed a **JRE only**, so `java` works but `javac` says "command not found". Install a JDK.
- `JAVA_HOME` points to the `bin` folder, but it should point to the JDK **root** (the folder that *contains* `bin`).
- `JAVA_HOME` points at an old JDK while `java -version` shows a new one, so Maven uses a different Java than your terminal.
- You edited a config file but did not open a new terminal.

On macOS you can print where JDK 21 lives with `/usr/libexec/java_home -v 21`. On Linux, `readlink -f $(which javac)` helps. Always run **both** `java -version` and `javac -version`; if the numbers differ, your PATH has a mismatch.

### Multiple JDKs installed

It is normal to have Java 8, 17 and 21 installed. Only one wins on your PATH. Tools like **SDKMAN** (`sdk use java 21-tem`) or `JAVA_HOME` switching scripts let you change per project. IDEs and Maven/Gradle also have their own "project JDK" setting, so your IDE might compile with 21 while your terminal runs 17. If behaviour differs between IDE and terminal, check the Java version on each side first.

### `UnsupportedClassVersionError`

Each `.class` file records the Java version that created it (the **class file major version**: 52 = Java 8, 55 = Java 11, 61 = Java 17, 65 = Java 21). An older JVM refuses newer bytecode. I simulated it by editing the version number inside `Hello.class` to 70 and running it on JDK 21:

```output
Error: LinkageError occurred while loading main class Hello
    java.lang.UnsupportedClassVersionError: Hello has been compiled by a more recent version of the Java Runtime (class file version 70.0), this version of the Java Runtime only recognizes class file versions up to 65.0
```

In real life you see this when you compile with JDK 21 and run on a server that has Java 11. Fixes:

- Run with a JVM at least as new as the compiler used, or
- Compile for the older target: `javac --release 11 Hello.java`. This also checks that you only used APIs that exist in Java 11.

The reverse is fine: a newer JVM runs old bytecode (Java 8 classes run happily on 21). That is **backward compatibility**.

```bash
javac --release 8 Hello.java
javap -v Hello | grep major
```

```output
  major version: 52
```

### Java is not JavaScript

They share four letters of a name because of 1990s marketing. They are unrelated languages. Java is statically typed and compiled to bytecode; JavaScript is dynamically typed and runs in browsers and Node.js. A good way to remember: Java is to JavaScript what car is to carpet.

### "No pointers" does not mean "no references"

Java hides raw memory addresses, but variables of class types hold **references**, which behave like safe pointers. You can still get a `NullPointerException` if a reference points to nothing. You just cannot do pointer arithmetic or read random memory. We explore this in the next few topics.

### Garbage collection is not magic

The GC frees objects you can no longer reach, so you do not call `free()`. But you can still leak memory by keeping references you no longer need (for example, a forgotten entry in a static `Map`). We cover this in the JVM memory topic.

## Recap

- Java compiles to **bytecode**, which a **JVM** runs on any OS: write once, run anywhere.
- **JDK** = JRE + tools (`javac`); **JRE** = JVM + libraries; **JVM** = the engine.
- Java is both compiled (`javac` to bytecode) and interpreted/JIT-compiled (JVM to machine code).
- Bytecode is portable; the JVM itself is platform specific.
- `javac Hello.java` compiles; `java Hello` runs; `java Hello.java` does both for a single file.
- Use LTS releases (8, 11, 17, 21). This handbook uses 21.
- `UnsupportedClassVersionError` means the JVM is older than the compiler target. Use `--release`.
- Check `java -version` **and** `javac -version`, and make sure `PATH` and `JAVA_HOME` agree.

## Check yourself

:::qa Is Java compiled or interpreted?
Both. `javac` compiles source into bytecode. At run time the JVM first interprets that bytecode and then JIT-compiles frequently used methods into native machine code.
:::

:::qa You get "javac: command not found" but `java -version` works. What is likely wrong?
You have a JRE (or a JDK whose `bin` folder is not on PATH). `java` is found but `javac` is not. Install a full JDK and put its `bin` folder on `PATH`.
:::

:::qa Why does "platform independent" not apply to the JVM?
The JVM is a native program that must talk to a particular OS and CPU, so each platform needs its own JVM build. Only the bytecode is platform independent.
:::

:::qa A program compiled with JDK 21 fails on a server with Java 11. What error do you get and how do you avoid it?
`UnsupportedClassVersionError` (class file version 65.0 vs the 55.0 the old JVM supports). Either upgrade the server's Java or compile with `javac --release 11` (or the equivalent Maven/Gradle setting).
:::

:::qa What is the difference between `java Hello` and `java Hello.class`?
`java Hello` gives the class name, which is correct. `java Hello.class` is read as a class called `class` in package `Hello`, so the JVM prints "Could not find or load main class Hello.class".
:::
