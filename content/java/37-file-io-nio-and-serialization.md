---
title: File I/O, NIO.2 & Serialization
summary: Read and write files safely with Path/Files, streams and readers, charsets, try-with-resources, and why Java serialization is risky.
level: intermediate
---

## Why do we need this?

Variables live in memory, and memory is wiped when the program ends. Real programs must **remember things** (save a report, load a config, read a CSV, write a log) and **exchange data** with other programs (upload a file, send an object over a network).

That means talking to the outside world: files, the console, network sockets. And the outside world is messy:

- the file might not exist, be a folder, or be locked,
- the disk might be full or the network share might disconnect,
- the text might be in a different encoding than you assume,
- you might forget to close the file and leak a handle until the server runs out.

Java gives you tools for all of it: **streams** (a flow of bytes or characters), **`Path` and `Files`** (the modern file API), and **serialization** (turning an object into bytes and back). The skill is using them *safely*:

```java
// One line, handles opening, reading, closing, and UTF-8
String text = Files.readString(Path.of("notes.txt"));
```

:::why
Programs need to persist and exchange data. Java's I/O classes do this, but you must close resources, choose encodings on purpose, and treat file paths and serialized bytes as untrusted input.
:::

## The idea in plain words

Think of **plumbing**. A *stream* is a pipe. Data flows through it in one direction, in order, and you cannot "go back" in the pipe. Pipes come in two sizes:

- **Byte streams** (`InputStream` / `OutputStream`) move raw bytes: images, zip files, anything.
- **Character streams** (`Reader` / `Writer`) move text. They sit on top of a byte stream and add a **charset** (the translation table between bytes and letters, like UTF-8).

You can **snap pipes together** (the decorator idea): a `FileInputStream` reads bytes from disk, an `InputStreamReader` turns them into characters, a `BufferedReader` collects them into a bucket so it can hand you whole lines quickly.

```text
disk file --> FileInputStream --> InputStreamReader(UTF-8) --> BufferedReader --> your code
 (bytes)         (bytes)              (characters)               (lines, fast)
```

Two plumbing rules: **close the tap when finished** (otherwise it leaks), and **flush the bucket** (buffered data is not on disk until flushed or closed).

Since Java 7 there is a newer, friendlier toolbox in `java.nio.file` (**NIO.2**): `Path` describes *where* a file is, `Files` has static methods that do common jobs in one call.

## How it works

### Legacy `File` vs modern `Path` / `Files`

| | `java.io.File` (old) | `java.nio.file.Path` + `Files` (use this) |
|---|---|---|
| Errors | many methods return `false` silently | throw descriptive `IOException`s |
| Copy / move | not available | `Files.copy`, `Files.move` |
| Walk a tree | manual recursion | `Files.walk` |
| Symbolic links, attributes | weak | full support |
| Read whole file | write a loop | `Files.readString(path)` |

Use `Path`/`Files` in new code. `File` still appears in older libraries; convert with `file.toPath()` / `path.toFile()`.

### The everyday `Files` methods

```java
Path dir = Path.of("work");
Path f = dir.resolve("hello.txt");

Files.writeString(f, "line1\nline2\nCafé ☕\n");          // creates or overwrites, UTF-8
String all = Files.readString(f);                         // whole file as String
List<String> lines = Files.readAllLines(f);               // [line1, line2, Café ☕]
try (Stream<String> s = Files.lines(f)) {                 // lazy, one line at a time
    System.out.println(s.filter(l -> l.startsWith("l")).count());   // 2
}
Files.exists(f); Files.size(f);                           // true, 22
Files.copy(f, dir.resolve("copy.txt"));
Files.move(dir.resolve("copy.txt"), dir.resolve("moved.txt"));
Files.delete(dir.resolve("moved.txt"));
Path tmp = Files.createTempFile("data", ".tmp");
```

### Streams, readers and buffering

When you need to process data piece by piece, use a buffered reader/writer in a try-with-resources block:

```java
try (BufferedReader br = Files.newBufferedReader(f)) {      // UTF-8 by default
    String line;
    while ((line = br.readLine()) != null) {                // null means end of file
        System.out.println(line);
    }
}

try (BufferedWriter bw = Files.newBufferedWriter(dir.resolve("out.txt"))) {
    bw.write("a");
    bw.newLine();     // platform-correct line separator
    bw.write("b");
}
```

Without a `Buffered...` wrapper, every `read()` or `write()` can hit the operating system. Buffering batches them, which is often 10x to 100x faster for small reads.

Binary data uses `InputStream`/`OutputStream` (for example `Files.newInputStream(path)`, `readAllBytes`). `try (var in = new ByteArrayInputStream(...))` is a handy in-memory stream for tests; `in.read()` returns a byte as `0..255`, or `-1` at the end.

### try-with-resources: always

Anything that implements `AutoCloseable` (readers, writers, streams, `Scanner`, `Files.lines`, `Files.walk`) should be opened in the parentheses of `try`. Java closes it for you, even on exceptions, in reverse order.

```java
try (var in = Files.newInputStream(src);
     var out = Files.newOutputStream(dst)) {
    in.transferTo(out);
}   // both closed here, out first
```

### Console: `System.in`, `System.out`, `System.err`, `Scanner`

`System.out` is standard output, `System.err` is standard error (a separate channel, so logs and results can be redirected independently), `System.in` is the keyboard as a raw byte stream. Wrap it for convenience:

```java
Scanner sc = new Scanner(System.in);
int n = sc.nextInt();
String line = sc.nextLine();
```

`BufferedReader(new InputStreamReader(System.in))` is the faster alternative for large inputs.

### Charsets: say UTF-8 out loud

A **charset** maps bytes to characters. `é` is two bytes in UTF-8, one byte in ISO-8859-1. Read with the wrong one and you get *mojibake* (`CafÃ©`).

```java
byte[] utf8 = "Café".getBytes(StandardCharsets.UTF_8);
System.out.println(utf8.length);                                         // 5 (the é took 2 bytes)
System.out.println(new String(utf8, StandardCharsets.ISO_8859_1));       // CafÃ©
System.out.println(new String(utf8, StandardCharsets.UTF_8));            // Café
```

The `Files.*String/Lines` and `newBufferedReader/Writer` methods default to UTF-8. Older constructors (`new FileReader(path)`, `new FileWriter(path)`, `new String(bytes)`) use the **platform default**, which changed in Java 18 (see the edge cases). Always pass `StandardCharsets.UTF_8` explicitly.

### Serialization in a nutshell

**Serialization** turns an object graph into bytes (to save or send), and **deserialization** rebuilds it.

```java
class User implements Serializable {
    private static final long serialVersionUID = 1L;
    String name;
    transient String password;   // not saved
    static int counter = 5;      // not saved (belongs to the class)
    int age;
}

ByteArrayOutputStream bos = new ByteArrayOutputStream();
try (ObjectOutputStream oos = new ObjectOutputStream(bos)) {
    oos.writeObject(new User("ann", "secret", 30));
}
try (ObjectInputStream ois = new ObjectInputStream(new ByteArrayInputStream(bos.toByteArray()))) {
    System.out.println("restored: " + ois.readObject());
}
```

```output
restored: ann/null/30/99
```

`password` came back `null` (`transient` fields are skipped and reset to the default), and `counter` shows `99` because static fields are not part of the object (we changed it before reading). **But modern advice is: do not use Java serialization for new designs.** Use JSON (Jackson) or another explicit format. Reasons are in the edge cases.

### Properties files

Simple key=value config. `Properties` can load and store through a `Reader`/`Writer` so you control the charset:

```java
Properties p = new Properties();
try (Reader r = Files.newBufferedReader(Path.of("app.properties"))) { p.load(r); }
p.getProperty("db.url");                    // the value
p.getProperty("missing", "default");        // default
p.getProperty("missing");                   // null
```

In Spring Boot you will use `application.properties`/`application.yml` instead; this is the plain-Java version of the same idea.

### Other tools (mentions)

`FileChannel`/`ByteBuffer` and memory-mapped files (`FileChannel.map`) give very fast, low-level access for huge files. `RandomAccessFile` allows seeking. `WatchService` notifies you about file changes. You rarely need them, but know they exist.

## Edge cases & gotchas

### Forgetting to close: resource leaks

```java
// ❌ bad: if readLine() throws, close() is never reached
BufferedReader br = new BufferedReader(new FileReader("a.txt"));
String line = br.readLine();
br.close();
```

An unclosed file keeps an OS file handle open. Do it often enough and you hit "Too many open files". On Windows it also keeps the file locked so you cannot delete it. Fix: **always** use try-with-resources.

### `FileNotFoundException` has three different causes

```java
new FileReader("work/missing.txt");   // work/missing.txt (No such file or directory)
new FileReader("work");               // work (Is a directory)
new FileReader(noPermissionFile);     // work/ro.txt (Permission denied)
```

All three throw `FileNotFoundException` with the cause in the message, so read the message in parentheses. The NIO methods are more precise:

```output
java.nio.file.NoSuchFileException: work/missing.txt
java.nio.file.AccessDeniedException: work/ro.txt
```

### Default charset and mojibake

Before Java 18, the default charset was the **OS setting** (`windows-1252` on many Windows machines, UTF-8 on most Linux). Code like `new FileReader(path)` worked on your Mac and broke on a customer's Windows PC. Since Java 18 (JEP 400) the default is UTF-8 everywhere, but the habit still matters: older JVMs exist, and you can override it with `-Dfile.encoding`. Simulating an ISO-8859-1 default:

```java
Files.writeString(Path.of("work/cs.txt"), "Café");    // always UTF-8
new FileReader("work/cs.txt");                        // uses the default charset
new FileReader("work/cs.txt", StandardCharsets.UTF_8) // explicit
```

```output
default=ISO-8859-1
CafÃ©
Café
```

(That was `java -Dfile.encoding=ISO-8859-1`. On a normal Java 21 run both lines print `Café`.) Moral: always name the charset.

### `readAllLines` / `readString` on huge files

These load the **entire file** into memory (and `readAllLines` creates one `String` per line). A 4 GB log file gives `OutOfMemoryError: Java heap space`. Stream it instead:

```java
try (Stream<String> lines = Files.lines(path)) {       // lazy; MUST be closed
    long errors = lines.filter(l -> l.contains("ERROR")).count();
}
```

`Files.lines` and `Files.walk`/`Files.list` hold an open file or directory handle until the stream is closed, so use try-with-resources. If a stream's lambda throws a hidden `UncheckedIOException`, you will see it wrapped.

### `Files.delete` vs `deleteIfExists`, and `File.delete()` returns `false`

```java
Files.delete(Path.of("work/nope.txt"));        // throws NoSuchFileException: work/nope.txt
Files.deleteIfExists(Path.of("work/nope.txt")); // false, no exception
new File("work/nope.txt").delete();            // false, and you cannot tell why
```

The old `File.delete()` returns `false` for "does not exist", "permission denied" and "directory not empty" alike, and most people never check. `Files.delete` tells you what went wrong (including `DirectoryNotEmptyException`).

### `Files.copy` / `move` fail if the target exists

```java
Files.copy(f, dir.resolve("out.txt"));
```

```output
java.nio.file.FileAlreadyExistsException: work/out.txt
```

Opt in to overwriting: `Files.copy(src, dst, StandardCopyOption.REPLACE_EXISTING)`. Also, `Files.copy` on a *directory* creates only an empty directory, not its contents.

### Relative paths resolve against the working directory

`Path.of("work/hello.txt")` is relative to **where the JVM was started** (`System.getProperty("user.dir")`), not to the source file or the jar. It works in your IDE and fails when the app is launched from a different folder or a Docker container. Print `path.toAbsolutePath()` when debugging; for deployments use absolute, configured paths (and in Spring, `ClassPathResource` for bundled files).

### Separators: use `Path.of`, not string concatenation

Windows uses `\`, Linux/macOS use `/`. Never glue paths with `"dir" + "/" + name`. `Path.of("a", "b", "c.txt")` gives `a/b/c.txt` on Unix and `a\b\c.txt` on Windows. `File.separator` is `"/"` here. Helpers: `getFileName()` (`c.txt`), `getParent()` (`a/b`), `normalize()` (`a/b/../c` becomes `a/c`).

### The `resolve` trap and path traversal attacks

```java
Path.of("/data/uploads").resolve("report.txt");        // /data/uploads/report.txt
Path.of("/data/uploads").resolve("/etc/passwd");       // /etc/passwd  <- absolute argument REPLACES the base!
Path.of("/data/uploads").resolve("../../etc/passwd").normalize();  // /etc/passwd
```

If the second part of `resolve` is absolute, the first part is thrown away. And `..` walks out of the folder. If a user supplies a filename (`?file=../../etc/passwd`), a naive `base.resolve(userInput)` lets them read any file. The safe pattern:

```java
Path base = Path.of("/data/uploads").toAbsolutePath().normalize();
Path target = base.resolve(userInput).normalize();
if (!target.startsWith(base)) {
    throw new SecurityException("Path traversal attempt: " + userInput);
}
```

```java
System.out.println(base.resolve("../../etc/passwd").normalize().startsWith(base));
```

```output
false
```

The check says `false` for the attack path, so the request is rejected.

:::warn
Never trust file names from users. Normalize first, then check `startsWith(base)`. (Even better: generate your own file names and ignore the uploaded one.)
:::

### Buffered data is lost if you do not flush/close

```java
BufferedWriter bw = new BufferedWriter(new FileWriter("work/lost.txt"));
bw.write("important");
System.out.println("size before close: " + new File("work/lost.txt").length());
bw.close();
System.out.println("size after close: " + new File("work/lost.txt").length());
```

```output
size before close: 0
size after close: 9
```

The text was sitting in the buffer. If the program had crashed before `close()`/`flush()`, the data would be gone. Try-with-resources closes (and flushes) for you. `flush()` pushes data to the OS; it does not guarantee it hit the physical disk (`FileChannel.force(true)` does).

### `mkdir` vs `mkdirs`, and `createDirectory`

```java
new File("work/x/y/z").mkdir();                  // false: parents x/y missing
new File("work/x/y/z").mkdirs();                 // true: creates the whole chain
Files.createDirectories(Path.of("work/x/y/z"));  // creates all, OK if it already exists
Files.createDirectory(Path.of("work/p/q"));      // NoSuchFileException: work/p/q (parent missing)
```

`mkdir` returns `false` quietly; `Files.createDirectories` is the one you want.

### `Scanner.nextInt()` then `nextLine()` returns an empty string

```java
Scanner sc = new Scanner("42\nAlice\n");
int n = sc.nextInt();
String name = sc.nextLine();
System.out.println("n=" + n + " name='" + name + "'");
```

```output
n=42 name=''
```

`nextInt` reads `42` but leaves the newline behind, so `nextLine` returns the *rest of the first line*, which is empty. Fix: call `sc.nextLine()` once to eat the leftover newline, or read everything with `nextLine()` and parse with `Integer.parseInt`. Other `Scanner` errors: `nextInt()` on `"abc"` throws `InputMismatchException`; `nextLine()` on empty input throws `NoSuchElementException: No line found`.

### Atomic writes: temp file, then move

If you write straight into `config.json` and the program crashes halfway, you are left with a half-written file. The safe pattern:

```java
Path tmp = Files.createTempFile(dir, "data", ".tmp");        // same folder = same file system
Files.writeString(tmp, "new content");
Files.move(tmp, dir.resolve("final.txt"),
        StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
```

Readers see either the complete old file or the complete new file, never a mix. The temp file must be on the same file system for `ATOMIC_MOVE` to work.

### Serialization: the rules and surprises

**`transient` and `static` fields are not saved.** `password` came back `null`, and `counter` took whatever the *current* value was (see "How it works").

**A non-serializable parent must have a no-arg constructor.** For `class Child extends Base implements Serializable`, the fields of `Base` are not stored. On deserialization Java *runs `Base()`* to initialise them (the child's constructor does **not** run):

```output
  Base() no-arg ctor ran
  Base() no-arg ctor ran
child base=7 c=5
```

The first line came when we created the `Child`, the second during deserialization.

We had set `baseVal = 100` before saving, but got back `7`. If `Base` has no accessible no-arg constructor, deserialization fails with `InvalidClassException: no valid constructor`.

**Non-serializable fields fail loudly:** `writeObject(new Object())` throws `NotSerializableException: java.lang.Object`. Every object reachable from the one you write must be serializable (or `transient`).

**`serialVersionUID` mismatch.** Java stamps each stream with a version number of the class. If the class changes incompatibly and the number differs:

```output
java.io.InvalidClassException: Acct; local class incompatible: stream classdesc serialVersionUID = 1, local class serialVersionUID = 2
```

If you do not declare one, Java computes it from the class structure, so *any* small change (even adding a method) can break old data. Declare it explicitly (`private static final long serialVersionUID = 1L;`) and bump it only when you intend to break compatibility.

**Singletons break.** Deserialization creates a **new** object, bypassing the private constructor:

```output
singleton same? false fixed same? true
```

The fixed version adds `private Object readResolve() { return INSTANCE; }`. (An `enum` singleton is immune, another reason to prefer it.)

### Never deserialize untrusted data

Deserialization runs code on the classes found in the byte stream (constructors for non-serializable parents, `readObject` methods, and so on). An attacker can send a crafted stream that chains existing library classes ("gadgets") into **remote code execution**. This is one of the most famous Java vulnerability classes. Rules: never call `ObjectInputStream.readObject` on data from outside your trust boundary, use a JSON library with explicit DTOs, and if you must use serialization, install an `ObjectInputFilter` allow-list. This is also why Spring Boot apps pass JSON, not serialized Java objects, over HTTP.

:::interview
"Why avoid Java serialization?" Four answers: security (gadget attacks), fragility (`serialVersionUID`, class evolution), it is Java-only and not human-readable, and it silently exposes internal state (private fields). Alternatives: JSON/Jackson, Protocol Buffers, Avro.
:::

## Recap

- A stream is a one-way pipe. Bytes: `InputStream`/`OutputStream`. Text: `Reader`/`Writer`, decorated with `Buffered...` for speed.
- Use `Path` + `Files` (`readString`, `writeString`, `lines`, `walk`, `copy`, `move`, `deleteIfExists`) in new code; `File` swallows errors.
- **Always** use try-with-resources, including for `Files.lines` and `Files.walk`. Always flush/close writers.
- Name the charset (`StandardCharsets.UTF_8`); the platform default differed before Java 18.
- Do not read huge files into memory. Stream them.
- Relative paths follow the working directory; build paths with `Path.of`; `resolve` with an absolute argument replaces the base; guard against `../` with `normalize()` + `startsWith`.
- Write files atomically with a temp file + `ATOMIC_MOVE`.
- Serialization skips `transient` and `static` fields, needs `serialVersionUID`, can break singletons, and is a security risk for untrusted data. Prefer JSON.

## Check yourself

:::qa Why does `sc.nextInt()` followed by `sc.nextLine()` return an empty string?
`nextInt()` consumes only the digits and leaves the line break in the input. The next `nextLine()` reads from the current position to that line break, i.e. an empty string. Call `nextLine()` once more to discard it, or parse whole lines yourself.
:::

:::qa What does `Path.of("/data/uploads").resolve("/etc/passwd")` return, and why is it dangerous?
`/etc/passwd`. When the argument is absolute, `resolve` returns it unchanged and ignores the base. With user-supplied names this allows reading arbitrary files. Normalize and verify `target.startsWith(base)`.
:::

:::qa A class has `transient String password` and `static int counter`. What happens to each on serialization and deserialization?
Neither is written. After deserialization `password` is `null` (default value) and `counter` is whatever the class's static currently holds, because statics belong to the class and not the object.
:::

:::qa Your service reads a 6 GB log with `Files.readAllLines`. What happens and what is the fix?
It tries to load all lines into the heap and fails with `OutOfMemoryError`. Use `try (Stream<String> s = Files.lines(path)) { ... }` or a `BufferedReader` loop, and close the stream.
:::

:::qa What happens if you write to a `BufferedWriter` and the program crashes before `close()`?
Data still in the buffer is lost, so the file may be empty or truncated. Use try-with-resources (which closes and flushes) and, for important files, write to a temp file and move it into place atomically.
:::
