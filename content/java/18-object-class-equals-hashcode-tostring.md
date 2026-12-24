---
title: The Object Class, equals(), hashCode() & toString()
summary: Every class inherits from Object. Learn what it gives you and how to write equals, hashCode and toString correctly.
level: intermediate
---

## Why do we need this?

Create a tiny class and print one:

```java
class Plain { int x = 1; }

Object o = new Plain();
System.out.println(o);
System.out.println(o.equals(new Plain()));
```

```output
Plain@15db9742
false
```

Two problems already. First, printing gives a useless `Plain@15db9742` instead of something readable. Second, two `Plain` objects that hold exactly the same data are **not equal**, because Java defaults to asking "is it the very same object in memory?".

Now imagine putting your own `User` class in a `HashSet` or using it as a `HashMap` key. If Java cannot tell that two `User("ann")` objects represent the same person, you get duplicates, failed lookups, and bugs that appear only in production.

All of this comes from one place: the class `java.lang.Object`, the **root of every Java class**. It gives every object a few basic abilities (print yourself, compare yourself, produce a hash number), but its default versions are very generic. To make your classes work properly with collections, logging and debugging, you must know when and how to **override** them.

:::why
`Object` guarantees every class can be printed, compared and hashed, but the defaults only know about *identity*. You override `toString`, `equals` and `hashCode` so your objects behave by their *content*.
:::

## The idea in plain words

Think of a **library**. Every book has a unique **barcode sticker** on its cover. By default, the library decides "are these two books the same?" by comparing barcodes. Two copies of the same novel have different barcodes, so by default they are "different".

But when a reader asks "do you have *Harry Potter*?", the library does not care about the barcode, it cares about **title and author**. That is *equality by content*.

- Default `equals` = compare barcodes (same object in memory?).
- Your override of `equals` = compare title and author (same data?).
- `hashCode` = a **shelf number** computed from the title and author. The library puts books on shelves by this number so it can find them fast. If two books count as "equal", they **must** get the same shelf number, otherwise the librarian looks on the wrong shelf and says "we don't have it".
- `toString` = the **label** the library prints for a book: "Harry Potter by J.K. Rowling" instead of "Book@15db9742".

```text
 Object (root of everything)
   |-- toString()   : text description
   |-- equals(o)    : "same as o?"
   |-- hashCode()   : int used for hash tables
   |-- getClass()   : runtime type
   |-- clone()      : copy (protected, awkward)
   `-- wait/notify  : thread coordination
```

## How it works

### Everything extends Object

If a class has no `extends`, Java secretly adds `extends Object`. So all classes (and arrays too) inherit these methods:

| Method | What it does by default | Override it? |
|---|---|---|
| `toString()` | `ClassName@hexHashCode` | Yes, almost always |
| `equals(Object)` | `this == other` (same reference) | Yes, for value-like classes |
| `hashCode()` | a number based on the object's identity | Yes, **whenever** you override `equals` |
| `getClass()` | the runtime `Class` object | No (`final`) |
| `clone()` | shallow copy, if `Cloneable` | Rarely; prefer a copy constructor |
| `finalize()` | cleanup hook, **deprecated for removal** | Never |
| `wait()` / `notify()` / `notifyAll()` | thread signalling (see the threads topics) | No (`final`) |

That is why you can write a method `void log(Object o)` and pass literally anything.

### toString

`System.out.println(x)`, string concatenation (`"a" + x`) and every logger call `toString()` for you.

```java
class Point {
    final int x, y;
    Point(int x, int y) { this.x = x; this.y = y; }

    @Override
    public String toString() { return "Point(" + x + "," + y + ")"; }
}
```

Now `System.out.println(new Point(1, 2))` prints `Point(1,2)`. Good `toString` output is short, readable, and contains the fields you need when debugging.

### equals: the contract

`equals` must follow five rules. Break one and collections start behaving strangely.

1. **Reflexive**: `x.equals(x)` is always `true`.
2. **Symmetric**: if `x.equals(y)` then `y.equals(x)`.
3. **Transitive**: if `x.equals(y)` and `y.equals(z)` then `x.equals(z)`.
4. **Consistent**: repeated calls give the same answer while nothing changed.
5. **Non-null**: `x.equals(null)` is always `false` (never throws).

A solid recipe (Java 16+ pattern matching makes it short):

```java
@Override
public boolean equals(Object o) {
    if (this == o) return true;                 // fast path, also handles reflexive
    if (!(o instanceof Point p)) return false;  // handles null AND wrong type
    return x == p.x && y == p.y;                // compare the meaningful fields
}
```

`instanceof` returns `false` for `null`, so the null rule is handled for free.

### hashCode: the contract

1. If `a.equals(b)` is `true`, then `a.hashCode() == b.hashCode()` **must** be true.
2. If `a.equals(b)` is `false`, the hash codes *may* still be equal (that is called a **collision** and it is perfectly legal, just slower).
3. Within one run of the program, `hashCode()` must give the same value as long as the fields used in `equals` do not change.

```java
@Override
public int hashCode() { return Objects.hash(x, y); }
```

`Objects.hash(...)` mixes any number of fields into one `int`. `Objects.equals(a, b)` is the matching helper that compares two values and is safe when either one is `null`.

:::tip Always override equals and hashCode together
Use the same fields in both. Most IDEs generate them for you (IntelliJ: *Generate > equals() and hashCode()*). Libraries like Lombok (`@EqualsAndHashCode`, `@Data`) generate them at compile time. And a **record** (a few topics ahead) gives you all three for free.
:::

### How HashMap and HashSet use them

A `HashSet` is like a set of **buckets** (shelves). To add or find an object:

1. Call `hashCode()` and use the number to pick a bucket.
2. Inside that bucket, call `equals()` against the objects stored there.

```text
 key.hashCode() ──► bucket #5 ──► [ ann ]─[ bob ]   <- equals() decides which one
                    bucket #6 ──► [ cat ]
```

That is why `hashCode` must be consistent with `equals`: if two equal objects return different hashes, they land in different buckets and `equals` never even gets a chance to say "yes".

### getClass() and instanceof

`getClass()` returns the *exact* runtime type. `o.getClass() == Point.class` is true only for a real `Point`, not for a subclass. `instanceof Point` is true for `Point` **and** subclasses. We will see why this choice matters in the edge cases.

## Edge cases & gotchas

### Override equals but not hashCode

```java
class NoHash {
    final String id;
    NoHash(String id) { this.id = id; }
    @Override public boolean equals(Object o) {
        return o instanceof NoHash n && n.id.equals(id);
    }
    // forgot hashCode()!
}

Set<NoHash> s = new HashSet<>();
s.add(new NoHash("a"));
s.add(new NoHash("a"));
System.out.println("size = " + s.size() + ", equals = "
    + new NoHash("a").equals(new NoHash("a")));
```

```output
NoHash set size = 2, equals = true
```

:::edge Surprise: a "Set" with duplicates
The two objects are `equals`, yet the set holds both. They inherited the identity-based `hashCode`, so they landed in different buckets and `equals` was never asked. (Occasionally two random hashes share a bucket, so this bug can even appear to "work" sometimes. That is what makes it nasty.)
:::

### Mutating a field used in hashCode while the object is in a HashSet

```java
class Mut {
    String name;
    Mut(String n) { name = n; }
    @Override public boolean equals(Object o) { return o instanceof Mut m && m.name.equals(name); }
    @Override public int hashCode() { return name.hashCode(); }
}

Set<Mut> ms = new HashSet<>();
Mut m = new Mut("bob");
ms.add(m);
m.name = "alice";                                   // mutate after adding
System.out.println(ms.contains(m) + ", size " + ms.size());
System.out.println(ms.contains(new Mut("bob")));
```

```output
contains after mutation: false, size 1
contains original equal: false
```

The object is still *inside* the set (size 1) but you can never find it: it sits in the "bob" bucket, but searching with `alice` looks in the "alice" bucket, and searching for `bob` finds an object that no longer equals `bob`. It is lost until the program ends.

**Fix:** use immutable fields (`final`) in `equals`/`hashCode`, or never mutate objects used as map keys.

### Overloading equals instead of overriding it

```java
class Overload {
    int v;
    Overload(int v) { this.v = v; }
    public boolean equals(Overload o) { return o != null && o.v == v; }   // overload!
}
Overload a = new Overload(1), b = new Overload(1);
Object bo = b;
System.out.println(a.equals(b) + " " + a.equals(bo));
System.out.println(List.of(a).contains(b));
```

```output
true false
false
```

`equals(Overload)` is a *different method* from `equals(Object)`. Collections and `Object`-typed references call the `Object` one. **Always add `@Override`**, and the compiler catches it:

```output
Main.java:1: error: method does not override or implement a method from a supertype
```

### Symmetry breaks with inheritance (Point and ColorPoint)

```java
class ColorPoint extends Point {
    final String color;
    ColorPoint(int x, int y, String c) { super(x, y); color = c; }
    @Override public boolean equals(Object o) {
        if (!(o instanceof ColorPoint cp)) return false;
        return super.equals(o) && color.equals(cp.color);
    }
}
Point p = new Point(1, 2);
ColorPoint cp = new ColorPoint(1, 2, "red");
System.out.println(p.equals(cp) + " " + cp.equals(p));
```

```output
true false
```

`p.equals(cp)` says true (a `ColorPoint` *is* a `Point` with the same x,y) but `cp.equals(p)` says false. Symmetry is violated, and `HashSet`/`List.contains` give different answers depending on which side you ask from.

There is no perfect fix with inheritance. Your options:

- Use **`getClass()`** comparison (subclasses are never equal to parents; symmetric, but breaks the Liskov rule).
- Use **composition** instead of inheritance (`ColorPoint` *has a* `Point`).
- Make the class **`final`** or a record.

### getClass() vs instanceof

```java
// getClass version
if (o == null || getClass() != o.getClass()) return false;

// instanceof version
if (!(o instanceof Money2 m)) return false;
```

```java
System.out.println(new Money(5).equals(new SubMoney(5)));    // getClass version
System.out.println(new Money2(5).equals(new SubMoney2(5)));  // instanceof version
```

```output
false true
```

| | `getClass()` | `instanceof` |
|---|---|---|
| Subclass equals parent? | never | yes |
| Symmetry/transitivity safe? | yes | risky if subclasses add fields |
| Works with proxies (JPA lazy proxies, Spring CGLIB)? | **breaks** (proxy is a subclass) | works |

Rule of thumb: make the class `final` and use `instanceof`. If it must be extended, use `getClass()` unless you know proxies are involved.

### null handling

`equals(null)` must return `false`, never throw. Calling `a.equals(b)` where **`a`** is null throws `NullPointerException`, which is why you use the null-safe helper:

```java
System.out.println(Objects.equals(null, null) + " " + Objects.equals("a", null));
System.out.println(Objects.hash() + " " + Objects.hashCode(null));
```

```output
true false
1 0
```

`Objects.hash(fieldThatIsNull)` also works (it treats `null` as 0).

### equals on arrays is identity

```java
int[] a1 = {1, 2}, a2 = {1, 2};
System.out.println(a1.equals(a2) + " " + Arrays.equals(a1, a2) + " " + Arrays.hashCode(a1));
```

```output
false true 994
```

Arrays do not override `equals`/`hashCode`/`toString` (the latter gives `[I@<hex>`). Use `Arrays.equals`, `Arrays.hashCode`, `Arrays.toString` (or `deepEquals` for nested). A class with an array field needs these inside its own `equals`/`hashCode`.

### Comparing double and float fields

```java
System.out.println(Double.NaN == Double.NaN);
System.out.println(Double.valueOf(Double.NaN).equals(Double.NaN));
System.out.println(0.0 == -0.0);
System.out.println(Double.valueOf(0.0).equals(-0.0));
```

```output
false
true
true
false
```

`==` and `Double.equals` disagree on `NaN` and on `0.0` vs `-0.0`. For `equals` use **`Double.compare(a, b) == 0`** (this is what `Double.equals` and records do) and `Double.hashCode`.

### Hash collisions are legal

```java
System.out.println("Aa".hashCode() + " " + "BB".hashCode());
Set<String> hs = new HashSet<>(List.of("Aa", "BB"));
System.out.println(hs.size());
```

```output
2112 2112
2
```

Different strings, same hash. The set still works because `equals` separates them inside the bucket. A legal-but-terrible `hashCode` that returns `42` always would be *correct* but slow (everything in one bucket).

### hashCode is not stable across runs

The contract only promises stability **within one execution**. Default `Object.hashCode()` changes from run to run (so does `Plain@15db9742`), and never use it for persistence, sharding or anything stored on disk. `String.hashCode()` *is* specified and stable (`"hello"` is always `99162322`), and `String` caches its hash after the first computation, so repeated lookups are cheap.

### Default toString and cyclic references

```java
class Person {
    String name; Person friend;
    Person(String n) { name = n; }
    @Override public String toString() { return "Person{" + name + ", friend=" + friend + "}"; }
}
Person x = new Person("x"), y = new Person("y");
x.friend = y; y.friend = x;
System.out.println(x);   // x -> y -> x -> y -> ...
```

```output
StackOverflowError!
```

(the example catches the `StackOverflowError` to print that line). Two objects that print each other recurse forever. Same trap exists in `equals`/`hashCode` and Lombok `@Data` on bidirectional JPA entities. **Fix:** in `toString` print only the friend's `name` (or id), not the whole object.

### clone is shallow, and Cloneable is considered broken

```java
class Team implements Cloneable {
    String name; List<String> members = new ArrayList<>(); int[] scores = {1,2};
    @Override public Team clone() {
        try { return (Team) super.clone(); }
        catch (CloneNotSupportedException e) { throw new AssertionError(e); }
    }
}
Team t1 = new Team("A");  t1.members.add("ann");
Team t2 = t1.clone();
t2.name = "B"; t2.members.add("bob"); t2.scores[0] = 99;
System.out.println(t1.name + " " + t1.members + " " + t1.scores[0]);
```

```output
A [ann, bob] 99
```

`clone()` copied the references, not the objects: the new team **shares** the same list and array. You must deep-copy yourself. Without `implements Cloneable`, `super.clone()` throws `CloneNotSupportedException`. The mechanism is awkward (the interface has no `clone` method, `Object.clone` is protected, it bypasses constructors), so the common advice is to use a **copy constructor** or **static factory**:

```java
Money(Money other) { this(other.cents); }
static Money copyOf(Money m) { return new Money(m.cents); }
```

### finalize() is deprecated for removal

```output
F.java:1: warning: [removal] finalize() in Object has been deprecated and marked for removal
```

`finalize()` ran unpredictably (or never), slowed GC and could even resurrect objects. To release resources use **try-with-resources** (`AutoCloseable`) and, as a safety net for native resources, `java.lang.ref.Cleaner`.

### Previews you will meet later

- **Records** generate `equals`, `hashCode`, `toString` from all components: `P[x=1, n=a]`.
- **JPA entities**: equality on a generated `@Id` is tricky because the id is `null` before saving and proxies are subclasses. Keep a stable business key or a constant `hashCode`; see the JPA topics.
- **Comparable consistency**: if `compareTo` returns 0, `equals` should be `true`, or `TreeSet` (uses `compareTo`) and `HashSet` (uses `equals`) disagree. Example: `BigDecimal("1.0")` and `BigDecimal("1.00")` are not `equals` but `compareTo` is 0.

:::interview Why must you override hashCode when you override equals?
Because `HashMap`/`HashSet` use `hashCode` to pick a bucket first and only then call `equals`. Equal objects with different hashes land in different buckets, so lookups fail and sets show duplicates.
:::

## Recap

- Every class extends `Object`, which supplies `toString`, `equals`, `hashCode`, `getClass`, `clone`, `wait/notify`.
- The defaults are identity-based (`==` and an identity hash). Override them to compare by **content**.
- `equals` must be reflexive, symmetric, transitive, consistent and return `false` for `null`.
- Equal objects **must** have equal hash codes. Unequal objects may collide.
- Always use `@Override`, `Objects.equals` and `Objects.hash`, and base both methods on the same **immutable** fields.
- Inheritance and `equals` do not mix well: prefer `final` classes, records or composition.
- Avoid `clone()` and `finalize()`; use copy constructors, try-with-resources and `Cleaner`.

## Check yourself

:::qa What does `new Object().equals(new Object())` return, and why?
`false`. `Object.equals` is just `this == other`, and these are two different objects in memory.
:::

:::qa You override `equals` using `id` but not `hashCode`. You add two equal objects to a `HashSet`. What can happen?
The set can contain both (size 2). Both inherit the identity hash code, so they usually go to different buckets and `equals` is never compared. Fix: also override `hashCode` using `id`.
:::

:::qa You add an object to a `HashSet`, then change a field used in `hashCode`. What happens to `contains(obj)`?
It returns `false`. The object is still stored in its old bucket, but the lookup now computes a different hash and checks a different bucket. Do not mutate fields used in `hashCode` for objects stored in hash-based collections.
:::

:::qa Why does `public boolean equals(Point p)` not work in a `HashSet<Point>`?
It overloads instead of overriding. The set calls `equals(Object)`, which is still the identity version. Use `equals(Object o)` with `@Override`.
:::

:::qa Does `Double.valueOf(0.0).equals(-0.0)` return true?
No, it returns `false`, while `0.0 == -0.0` is `true`. `Double.equals` compares the bit patterns (via `Double.compare`), so it distinguishes `0.0` from `-0.0`, and treats `NaN` as equal to itself.
:::
