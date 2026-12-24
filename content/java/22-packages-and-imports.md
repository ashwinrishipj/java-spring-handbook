---
title: Packages & Imports
summary: How Java organises classes into folders-with-names, how import really works, and the classpath/module traps that bite beginners.
level: beginner
---

## Why do we need this?

Imagine one giant folder with 5,000 files. Two teams each wrote a class called `Date`. Another wrote `User`, and so did the payments team, and the admin team. Which `User` do you mean? Who is allowed to touch which class? Where do you even look?

Without any structure:

- **Name clashes**: two classes named `Date` or `User` cannot live side by side.
- **Chaos**: nobody can find anything, and everything can reach everything.
- **No privacy**: there is no way to say "this helper is for my team only".

A **package** is a *named folder for classes*. The full name of a class becomes `package + class name`, for example `java.util.Date` vs `java.sql.Date`. Two different classes, same simple name, no conflict. Packages also give you an access level (package-private) so teammates in the same package can share things the rest of the world cannot see.

The `import` statement then saves you from typing the long names every time.

:::why
Packages give every class a unique full name, group related classes together, and set a boundary for access control. `import` is only a typing shortcut for those long names.
:::

## The idea in plain words

Think of **postal addresses**. "Main Street" exists in thousands of towns. The full address (`12 Main Street, Springfield, USA`) makes it unique. A package is the "town and country" part of a class's address:

```text
com.example.shop.model.Item
 \_______________/ \___/ \__/
   reverse domain   area  class
```

And `import` is like telling the postman: "when I just say *Item*, I mean the one at `com.example.shop.model`". The postman does not carry any new mail; you only gave a shortcut for the address.

Two rules tie it all together:

1. A class declares its package on the first line: `package com.example.shop.model;`
2. The folder structure on disk must **match** the package name: `com/example/shop/model/Item.java`.

By convention packages are written in **lowercase**, and start with your **reversed domain name** (`example.com` becomes `com.example`) so that, worldwide, two companies' packages never collide.

## How it works

### A tiny two-package project

```text
src/
  com/example/shop/model/Item.java
  com/example/shop/app/Main.java
```

```java title="src/com/example/shop/model/Item.java"
package com.example.shop.model;

public class Item {
    private final String name;
    double price;              // package-private (no modifier)
    protected int stock = 3;

    public Item(String name, double price) { this.name = name; this.price = price; }
    public String getName() { return name; }
}
```

```java title="src/com/example/shop/app/Main.java"
package com.example.shop.app;

import com.example.shop.model.Item;
import static java.lang.Math.max;

public class Main {
    public static void main(String[] args) {
        Item i = new Item("pen", 2.5);
        System.out.println(i.getName() + " " + max(3, 7));
    }
}
```

Compile everything into an `out` folder (the `-d` flag creates the package folders for you) and run it by its **fully-qualified name** from the folder holding the classes:

```bash
mkdir out
javac -d out $(find src -name '*.java')
find out -name '*.class'
java -cp out com.example.shop.app.Main
```

```output
out/com/example/shop/app/Main.class
out/com/example/shop/model/Item.class
pen 7
```

`-cp out` (the **classpath**) tells the JVM where the root of the package tree is. You run the class as `com.example.shop.app.Main` (dots), not as a file path.

### The import statement

| Form | Example | Meaning |
|---|---|---|
| Single-type import | `import java.util.List;` | just that class |
| On-demand (wildcard) | `import java.util.*;` | every class directly in `java.util` |
| Static import | `import static java.lang.Math.max;` | a static member, usable without `Math.` |
| Static wildcard | `import static java.lang.Math.*;` | all static members |

You can skip imports entirely by using the **fully-qualified name**: `java.util.List<String> xs = new java.util.ArrayList<>();`. Nobody does this routinely, but it is how you resolve clashes (see below).

`java.lang.*` (`String`, `Object`, `Math`, `Integer`, `System`...) is imported automatically. Everything in your **own** package is visible without an import too.

### Access control and packages

| Modifier | Same class | Same package | Subclass (other pkg) | Everyone |
|---|---|---|---|---|
| `private` | yes | no | no | no |
| *(none)* package-private | yes | yes | no | no |
| `protected` | yes | yes | yes | no |
| `public` | yes | yes | yes | yes |

Trying to read `Item.price` or `Item.stock` from another package:

```output
Bad.java:3: error: price is not public in Item; cannot be accessed from outside package
Bad.java:3: error: stock has protected access in Item
```

`protected` outside the package only works through **inheritance** (inside a subclass), not through a plain reference like `i.stock`.

### Classpath vs module path (overview)

- **Classpath** (`-cp`, `CLASSPATH`): a list of folders and `.jar` files where the JVM looks for packages. Simple, but anything on it can see everything public in everything else.
- **Module path** (Java 9+): named *modules* with a `module-info.java` that says which packages are visible. Stronger encapsulation. Most Spring Boot apps still run on the classpath; the JDK itself is modular.

### Jar basics

A **JAR** is a zip file of `.class` files (plus resources). The build tools (Maven, Gradle) create them for you:

```bash
jar --create --file shop.jar --main-class com.example.shop.app.Main -C out .
java -jar shop.jar
```

```output
pen 7
```

### Layout conventions you will meet

- **Maven/Gradle/Spring Boot**: `src/main/java/com/example/app/...` for code, `src/main/resources` for config, `src/test/java` for tests. Everything after `src/main/java` is the package path.
- Spring Boot's main class sits in the **root** package (e.g. `com.example.demo`) so component scanning finds all sub-packages below it. Moving it up or into a sibling package changes what gets scanned.

## Edge cases & gotchas

### `import` does not load or include any code

```java
import java.util.*;
import java.io.*;
public class U { public static void main(String[] a) { System.out.println("ok"); } }
```

`javap -c U.class` shows **zero** references to `java/util`. An import is resolved by the compiler into full names and then vanishes; it does not copy code, does not load classes, and does not slow startup. Classes are loaded lazily when first used. Therefore:

- an **unused import is harmless** (IDEs just grey it out),
- importing a class does **not** make the library available at runtime. The jar must still be on the classpath, otherwise you get `NoClassDefFoundError` later.

### Wildcards do not include sub-packages

```java
import java.util.*;
ConcurrentHashMap<String, String> m = null;     // lives in java.util.concurrent
```

```output
Main.java:2: error: cannot find symbol
  symbol:   class ConcurrentHashMap
  location: class Main
```

`java.util.*` covers only classes *directly* in `java.util`. Packages are not truly hierarchical; `java.util.concurrent` is simply a different package that happens to share a prefix. Add `import java.util.concurrent.*;`.

### Two classes with the same simple name

```java
import java.util.*;
import java.sql.*;
Date d = null;
```

```output
Main.java:3: error: reference to Date is ambiguous
  both class java.sql.Date in java.sql and class java.util.Date in java.util match
```

Two wildcard imports both offer `Date`. Three ways out:

```java
import java.util.*;
import java.sql.Date;       // explicit import wins over wildcard
// ...
Date d = new Date(0L);                       // java.sql.Date
java.util.Date u = new java.util.Date(0L);   // fully-qualified for the other one
```

```output
java.sql.Date
java.util.Date
```

The priority is: classes in the **same package/declared in the file**, then **single-type imports**, then **wildcard imports**. You can import only one `Date` explicitly and spell the other in full.

### The default package trap

A class with no `package` line is in the **unnamed (default) package**. It works for "hello world" but:

- **No other package can import it.**

```output
pk/UsesHelper.java:2: error: '.' expected
import Helper;
```

(and just using `Helper` from a packaged class gives `cannot find symbol`).

- Frameworks like Spring component scanning, and many tools, do not work well with it (Spring Boot even warns about it at startup).

**Rule:** always put real code in a named package.

### Folder must match the package

`javac` is forgiving when you hand it a file directly, but the **JVM is strict**. Say `Main.java` declares `package com.example.shop.app;` yet sits in a plain folder:

```bash
cd wrong                # contains only Main.java
javac Main.java         # works: Main.class is created right next to the source
java Main
```

```output
Error: Could not find or load main class Main
Caused by: java.lang.NoClassDefFoundError: Main (wrong name: com/example/shop/app/Main)
```

The class's real name is `com.example.shop.app.Main`, but the JVM found it filed under the name `Main`, so it refuses. Running `java com.example.shop.app.Main` from the same folder fails too (`ClassNotFoundException`), because there is no `com/example/shop/app/` folder tree there. And from the right root you must use the **full name**:

```bash
java -cp out Main                          # wrong: not the full name
java -cp out com.example.shop.app.Main     # right
```

```output
Error: Could not find or load main class Main
Caused by: java.lang.ClassNotFoundException: Main
```

Fix: compile with `javac -d out ...` (it builds the folder tree for you) or let Maven/Gradle do it.

When `javac` has to *find* a class itself (`-sourcepath`), a mismatch shows up as a plain `cannot find symbol ... location: package b`, because it looks for `b/Thing.java`, and a file named `Wrong.java` holding `Thing` does not count. Related: a `public class NotWrong` in `Wrong.java` fails with

```output
y/Wrong.java:1: error: class NotWrong is public, should be declared in a file named NotWrong.java
```

### Package-private is decided by name

"Same package" means the same package **name** (and, at runtime, the same class loader). Anyone can add a class with `package com.example.shop.model;` in their own jar and, on the classpath, read your package-private fields. Modules (and sealed jars) exist partly to prevent this kind of snooping.

### Split packages across jars

On the classpath the same package name may appear in two jars. It "works" (class loading finds the first match) but is fragile:

```output
class p.A class p.B
```

On the **module path** it is forbidden:

```output
app/module-info.java:1: error: module app reads package p from both m1 and m2
```

This is a common pain when migrating old libraries to modules.

### Circular package dependencies

Package `a` uses `b`, and `b` uses `a`. Java allows it:

```output
circular packages compile fine
```

but it is a design smell: you cannot understand, test or reuse either package alone. Aim for a one-way flow, e.g. `controller -> service -> repository -> model`.

### Static import ambiguity and readability

```java
import static java.lang.Math.*;
import static java.lang.Integer.*;
System.out.println(max(1, 2));
```

```output
Main.java:3: error: reference to max is ambiguous
  both method max(int,int) in Math and method max(int,int) in Integer match
```

Static imports are great for constants and DSLs (`assertEquals` in tests, `Collectors.toList`), but wildcard static imports make it unclear where a name comes from. Prefer single-member static imports and use them sparingly.

### Typos in package names

```output
Main.java:1: error: package java.utill does not exist
Main.java:1: error: package com.example does not exist      (for import com.example.Missing;)
```

"Package does not exist" almost always means a typo, a missing dependency/jar on the classpath, or the wrong source root.

### Module basics and strong encapsulation

A `module-info.java` at the source root declares what a module needs and shares:

```java title="lib/module-info.java"
module com.lib {
    exports com.lib.api;          // only this package is visible outside
}
```

```java title="app/module-info.java"
module com.app {
    requires com.lib;             // I depend on com.lib
}
```

With `com.lib.internal.Secret` **not** exported, importing it fails even though the class is `public`:

```output
app/com/app/Main.java:2: error: package com.lib.internal is not visible
  (package com.lib.internal is declared in module com.lib, which does not export it)
```

Forgetting `requires` gives `(package com.lib.api is declared in module ..., but module com.app does not read it)`. At runtime, reflection into JDK internals is blocked too:

```output
java.lang.reflect.InaccessibleObjectException: Unable to make field private final byte[] java.lang.String.value accessible: module java.base does not "opens java.lang" to unnamed module
```

Some old libraries need `--add-opens` flags for this reason when you upgrade Java.

### Case-insensitive file systems

macOS (default) and Windows treat `Util/` and `util/` as the same folder. Java package `util` does not equal `Util`. Code can compile on your Mac with a mismatched folder case and then fail on a Linux CI server (`package does not exist`) or when deployed. Keep package folders lowercase and exactly equal to the package name, and be careful when renaming only the case of a folder under Git.

### Naming conventions

- Lowercase, no underscores: `com.example.orderservice`, not `com.example.Order_Service`.
- Do not start with `java.` or `javax.` (reserved).
- Reverse a domain you own (`com.acme.billing`), or an unambiguous project name.
- Group by **feature** (`order`, `payment`) or by **layer** (`controller`, `service`); stay consistent across the project.

:::interview Does `import java.util.*` make the program slower or bigger?
No. Imports only tell the compiler how to resolve simple names; they leave no trace in the bytecode. Classes load on first use. Wildcard vs explicit is purely a style/readability choice.
:::

## Recap

- A **package** is a named namespace: full name = package + class (`java.util.Date`). The folder tree must match the package name.
- Use reverse-domain, lowercase names (`com.example.shop`). Never rely on the default package.
- `import` is only a name shortcut: no code is copied or loaded, unused imports are harmless, and the jar must still be on the classpath at runtime.
- `import pkg.*` does not include sub-packages. Single-type imports beat wildcards when names clash; otherwise use the fully-qualified name.
- Package-private (no modifier) means "same package only"; `protected` adds subclasses.
- Compile with `javac -d out`, run with `java -cp out full.package.Main`; a JAR is a zip of that tree.
- Modules (`module-info.java`) add `exports`/`requires` and strong encapsulation; split packages are illegal on the module path.

## Check yourself

:::qa Does `import java.util.*;` let you use `java.util.concurrent.ConcurrentHashMap` as `ConcurrentHashMap`?
No. Wildcards import only classes directly in that package, not sub-packages. You need `import java.util.concurrent.*;` or the single-type import.
:::

:::qa You import both `java.util.*` and `java.sql.*` and use `Date`. What happens, and how do you fix it?
Compile error: "reference to Date is ambiguous". Add an explicit `import java.sql.Date;` (explicit beats wildcard) or use the fully-qualified name for one of them.
:::

:::qa Why does `java Main` fail with "wrong name: com/example/shop/app/Main" for a class declared `package com.example.shop.app;`?
The class's real name includes its package. You must put the class files under a matching folder tree and run the full name from the root: `java -cp out com.example.shop.app.Main`.
:::

:::qa Does an unused `import java.io.*;` slow down your program?
No. Imports vanish at compile time; classes load only when used. Unused imports are only noise.
:::

:::qa Why is `public class Secret` in an unexported package still unreachable from another module?
Modules add a layer above `public`: a package is visible outside its module only if `module-info.java` `exports` it (and the other module `requires` the module). Otherwise: "package ... is not visible".
:::
