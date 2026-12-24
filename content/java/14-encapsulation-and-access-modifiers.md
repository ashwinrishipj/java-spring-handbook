---
title: Encapsulation & Access Modifiers
summary: Hide the insides, expose a small safe surface. private, default, protected and public explained, including the protected cross-package trap.
level: beginner
---

## Why do we need this?

Imagine a bank account class with a public balance:

```java
// ❌ bad: anyone can do anything
public class BankAccount {
    public double balance;
}

account.balance = -50000;        // negative balance? sure, why not
account.balance = account.balance * 1000;   // free money
```

Nothing stops a bug (or a careless teammate) from putting the object into an impossible state. Worse, every line of code in the whole project that touches `balance` now depends on it being a plain `double`. Want to store it in cents as a `long` next year? You must edit hundreds of places.

**Encapsulation** means: keep the data **private**, and let the outside world interact only through a few **public methods** that enforce the rules.

```java
// ✅ good: the class protects its own rules
account.deposit(500);       // checks amount > 0
account.withdraw(100);      // checks enough funds
```

Now invalid states cannot happen, and you are free to change the internals later because nobody outside depends on them.

:::why
Encapsulation protects an object's rules (invariants) from outside interference, and lets you change the insides later without breaking anyone.
:::

## The idea in plain words

Think of a **car**. You use the steering wheel, pedals and gear stick (the public interface). You do not reach into the engine and adjust the fuel injectors while driving. The engine is hidden under the bonnet, so the manufacturer can swap it for a better one and your driving does not change.

Access modifiers are Java's way to put things under the bonnet. There are four levels, from most hidden to most open:

- `private` - only code inside the same class.
- *(nothing)* **package-private** (also called "default") - code in the same package.
- `protected` - same package, plus subclasses (with a special catch, see below).
- `public` - everyone.

A good rule of thumb: **start with `private`, and open up only what you must.** It is easy to make something more visible later and painful to take it back.

## How it works

### The access matrix

| Modifier | Same class | Same package | Subclass in another package | Rest of the world |
|---|---|---|---|---|
| `private` | yes | no | no | no |
| *(default)* | yes | yes | no | no |
| `protected` | yes | yes | yes (through the subclass, see edge 1) | no |
| `public` | yes | yes | yes | yes |

These apply to fields, methods, constructors and nested classes. Top-level classes can only be `public` or package-private.

### Getters and setters with validation

```java
public class Money {
    private int amount;                         // hidden

    public int getAmount() { return amount; }   // read access

    public void setAmount(int amount) {         // controlled write access
        if (amount < 0) {
            throw new IllegalArgumentException("amount must be >= 0, got " + amount);
        }
        this.amount = amount;
    }
}
```

```java
new Money().setAmount(-5);
```

```output
amount must be >= 0, got -5
```

The setter is a *gatekeeper*. Not every field needs both: a field that must never change after creation gets only a getter and a `final` field. A field nobody outside needs gets neither.

### Immutability: the strongest encapsulation

An **immutable** object cannot change after it is built: `String`, `Integer`, `LocalDate`, records. Recipe: make the class `final`, all fields `private final`, set them in the constructor, provide no setters, and make defensive copies of any mutable parts (below). Immutable objects can be shared freely, even between threads.

### Tell, don't ask

Instead of pulling data out of an object and making decisions elsewhere:

```java
// ❌ ask: caller digs into the data
if (account.getBalance() >= amount) { account.setBalance(account.getBalance() - amount); }

// ✅ tell: the object decides
account.withdraw(amount);
```

Behaviour stays next to the data it uses, and the rules live in one place.

## Edge cases & gotchas

### 1. THE `protected` cross-package rule

Everyone assumes "protected = subclasses can use it". It is more subtle. Set up two packages:

```java title="package1/Parent2.java"
package package1;

public class Parent2 {
    protected int x10 = 10;
}
```

```java title="package2/Child2.java"
package package2;

import package1.Parent2;

public class Child2 extends Parent2 {
    void test(Child2 p, Parent2 p1) {
        System.out.println(x10);      // OK: my own inherited field
        System.out.println(p.x10);    // OK: through a Child2 reference
        System.out.println(p1.x10);   // ERROR
    }
}
```

```java title="package2/Test.java"
package package2;

public class Test {
    public static void main(String[] args) {
        new Child2().test(new Child2(), new package1.Parent2());
    }
}
```

The compiler says:

```output
src/package2/Child2.java:9: error: x10 has protected access in Parent2
        System.out.println(p1.x10);     // ERROR
                             ^
1 error
```

With the offending line removed, the program compiles and runs:

```output
10
10
```

**Why?** The rule: code in a subclass in a *different package* may access a protected member only through a reference whose type is **the subclass itself (or one of its subclasses)**. `Child2` is allowed to look at the `x10` that is part of *Child2 objects*. But `p1` is declared as plain `Parent2`: it could be a `Parent2`, or some *other* subclass such as `Sibling3`. If the rule allowed `p1.x10`, then `Child2` code could reach into the protected parts of `Sibling3` objects (which have nothing to do with it), and "protected" would be nearly as open as `public`.

Think of it as a family heirloom: *you* can use the heirloom that was passed to **you**, but you cannot walk into a cousin's house and take theirs.

:::edge
`protected` = package access + "inherited access through your own type". From a different package, `x10` works via `this`, via `Child2` references, but not via a `Parent2`-typed reference.
:::

### 2. `protected` includes package access

Classes in the *same* package as the declaring class can use `protected` members directly, subclass or not. Moving a class into the same package therefore quietly widens access. In our example a class in `package2` that is not a subclass gets an error for both members:

```java
public class Other { void t(Parent2 p) { System.out.println(p.x10); System.out.println(p.pkg); } }
```

```output
Other.java:3: error: x10 has protected access in Parent2
Other.java:3: error: pkg is not public in Parent2; cannot be accessed from outside package
```

(`pkg` was a package-private field of `Parent2`. Notice the different wording of the two messages.)

### 3. Top-level classes cannot be `private` or `protected`

```java
private class TopP { }
protected class TopQ { }
```

```output
Top.java:1: error: modifier private not allowed here
Top.java:2: error: modifier protected not allowed here
```

A top-level class is either `public` (visible everywhere; the file must carry its name) or package-private. Only *nested* classes can be private or protected, because they live inside another class that can control their visibility.

### 4. `private` is per class, not per object

```java
static class Acct {
    private int bal;
    Acct(int b) { bal = b; }
    boolean same(Acct o) { return bal == o.bal; }   // reads ANOTHER object's private field
}
System.out.println(new Acct(5).same(new Acct(5)));
```

```output
true
```

Privacy protects against *other classes*, not against other objects of the same class. That is what makes `equals()` and copy constructors easy to write.

### 5. Private members are not inherited, but they exist in the object

```java
class A { private int s = 5; int get() { return s; } }
class B extends A { int peek() { return s; } }
```

```output
PrivInh.java:2: error: s has private access in A
```

`B` cannot name `s`. But a `new B()` object still *contains* `s` (it needs it so `A`'s code works), and `new B().get()` returns `5`. "Not inherited" means "not accessible by name", not "not there".

### 6. Getters that return mutable internals break encapsulation

```java
static class Bad {
    private final List<String> items = new ArrayList<>(List.of("a"));
    List<String> getItems() { return items; }      // hands out the real list
}
Bad b = new Bad();
b.getItems().clear();
System.out.println(b.size());
```

```output
0
```

The field is `private final`, yet outsiders wiped the list! Returning the internal object gave them the keys to the engine. Three fixes:

```java
List<String> safe() { return Collections.unmodifiableList(items); }  // read-only view
List<String> copy() { return new ArrayList<>(items); }               // independent copy
List<String> view() { return List.copyOf(items); }                   // immutable copy
```

```output
UOE            (b.safe().clear() throws UnsupportedOperationException)
1              (b.copy().clear() clears only the copy; size is still 1)
```

### 7. Defensive copies: `Date`, arrays, lists

`Date` and arrays are mutable, so storing or returning them directly leaks control. Copy **on the way in** (constructor) *and* **on the way out** (getter):

```java
static class Per {                                  // ❌ leaks
    private final Date born;
    Per(Date d) { born = d; }
    Date getBorn() { return born; }
}
Date d = new Date(0);
Per p = new Per(d);
d.setTime(86400000L * 365);          // caller changes THEIR date...
System.out.println(p.getBorn().getTime());
p.getBorn().setTime(1);              // ...or mutates through the getter
System.out.println(p.getBorn().getTime());
```

```output
31536000000
1
```

```java
static class Per2 {                                 // ✅ defensive copies
    private final Date born;
    Per2(Date d) { born = new Date(d.getTime()); }
    Date getBorn() { return new Date(born.getTime()); }
}
Date e = new Date(0);
Per2 p2 = new Per2(e);
e.setTime(5);
p2.getBorn().setTime(9);
System.out.println(p2.getBorn().getTime());
```

```output
0
```

Best of all: use immutable types (`java.time.LocalDate`, `List.copyOf`) so no copying is needed.

### 8. You cannot narrow access when overriding, only widen it

```java
class Par { public void m() {}  protected void n() {}  void k() {} }
class Chi extends Par {
    void m() {}                // ❌ weaker than public
    private void n() {}        // ❌ weaker than protected
    public void k() {}         // ✅ wider than package-private
}
```

```output
Nar.java:2: error: m() in Chi cannot override m() in Par
  attempting to assign weaker access privileges; was public
Nar.java:2: error: n() in Chi cannot override n() in Par
  attempting to assign weaker access privileges; was protected
```

A `Chi` must work everywhere a `Par` works (polymorphism). If `Par` promised `m()` is public, `Chi` cannot take that promise back.

### 9. `private` constructors

A private constructor stops outside `new`. It powers singletons, utility classes (`Math`) and factory methods (`List.of`, `LocalDate.of`). Combined with a `final` class it also blocks subclasses. See the *Constructors* topic.

### 10. Reflection can bypass `private`

```java
var f = Acct.class.getDeclaredField("bal");
f.setAccessible(true);
Acct ac = new Acct(1);
f.set(ac, 99);
System.out.println(f.get(ac));
```

```output
99
```

`private` is a compile-time and normal-use protection, not a security vault. Frameworks like Spring and Hibernate use reflection to set private fields. Since Java 9, the **module system** (`module-info.java`) can restrict this for JDK internals and your own modules by choosing what each module `exports` and `opens`.

### 11. Public fields in DTOs: the debate

For a plain data holder (a request/response object) some teams use public fields or, much better in modern Java, a **record**: `record Point(int x, int y) {}`. It is immutable, concise, and its accessors are the contract. The "everything must have a getter and setter" habit is only useful if the getter/setter does something (validation, lazy loading, a framework needs it). Blind getters+setters on every field give you the *ceremony* of encapsulation with none of its protection.

### 12. Package-private across jars with the same package name

Package-private access is decided by the **runtime package**: same package name *and* same class loader. If a library jar and your code both declare `package com.acme.util;`, on a plain classpath your code can reach the library's package-private members. This is called "split package" and is considered a hack: named modules refuse split packages, and signed or sealed jars can forbid it outright. Do not rely on it.

## Recap

- Encapsulation = private data + a small public surface that enforces the rules.
- `private` < package-private < `protected` < `public`. Start private, widen only as needed.
- `protected` = same package + subclasses, but across packages only through a reference of the subclass type, never through the parent type.
- Top-level classes: `public` or package-private only. Overriding may widen access, never narrow it.
- `private` works per class, so one object can read another instance's private fields; private members exist in subclasses' objects but cannot be named there.
- Never return or store mutable internals directly: use defensive copies, unmodifiable views, or immutable types.
- Reflection can bypass `private`; modules can limit that.
- Tell objects what to do instead of pulling their data out and deciding for them.

## Check yourself

:::qa In package2, `class Child2 extends Parent2` (protected `x10` in package1). Which of `x10`, `this.x10`, `new Child2().x10`, `parentRef.x10` compile inside a Child2 method?
The first three do. `parentRef.x10`, where `parentRef` is declared as `Parent2`, does not: "x10 has protected access in Parent2". Access from another package needs a reference of the subclass type.
:::

:::qa A class has `private final List<String> names` and a getter `return names;`. Is the class immutable?
No. Callers can modify the returned list. Return `List.copyOf(names)` or `Collections.unmodifiableList(names)`, and copy the list in the constructor too.
:::

:::qa Why does `class Chi extends Par { void m() {} }` fail when `Par.m()` is `public`?
An overriding method cannot have weaker access than the one it overrides. Make it `public`.
:::

:::qa Can an instance method read `other.balance` when `balance` is `private` and `other` is another object of the same class?
Yes. `private` is enforced per class, not per object.
:::

:::qa Why can you not declare `private class Foo {}` at the top of a file?
Top-level classes may only be `public` or package-private. Private/protected only make sense for members of an enclosing class.
:::
