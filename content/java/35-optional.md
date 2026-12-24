---
title: Optional
summary: A container for "a value or nothing" that makes absence visible in the type, and how to use it without falling into its traps.
level: intermediate
---

## Why do we need this?

Tony Hoare, who invented the null reference in 1965, later called it his "billion-dollar mistake". Here is why. Look at this method:

```java
User findUser(String name)   // what does it return if nobody is found?
```

The signature does not say. It might return `null`. The caller has to *guess*, or read the code, or find out in production as a `NullPointerException`. And the damage spreads:

```java
String city = user.getAddress().getCity().toUpperCase();
//            ^ null?        ^ null?    ^ null?
```

Any one of those calls can blow up. The defensive version is a staircase of `if (x != null)` checks that hides the real logic.

`Optional<T>` fixes the *communication* problem. A method that returns `Optional<User>` says in its type: "I might have no result, so deal with it." The compiler does not let you use the value without going through the Optional first, and its methods let you chain the checks:

```java
String city = findUser("ann")
    .map(User::address)
    .map(Address::city)
    .map(String::toUpperCase)
    .orElse("UNKNOWN");
```

:::why
`Optional` turns "this might be missing" from a hidden convention (null) into something written in the method's type, so callers cannot forget to handle it.
:::

## The idea in plain words

An `Optional` is a **gift box that is either wrapped with one item inside or completely empty**. You cannot look inside without opening it, and opening it forces you to say what to do when it is empty.

```text
Optional<String>
  +----------------+        +----------------+
  | "hello"        |   or   |   (empty)      |
  +----------------+        +----------------+
     isPresent()              isEmpty()
```

Two ideas to keep in mind:

1. It is meant mostly as a **return type** for methods that may legitimately have "no answer" (a search, a lookup, `findFirst`). It is not a general replacement for every nullable variable.
2. The nice part is not `isPresent()`. It is the **transform-and-fallback** style: `map` the value if it is there, `filter` it, and finally decide what to do if it is not (`orElse`, `orElseGet`, `orElseThrow`).

Think of `Optional` as a stream that holds at most one element. That is why it has `map`, `filter`, `flatMap` and `stream()`.

## How it works

### Creating

```java
Optional<String> a = Optional.of("hi");          // value must NOT be null
Optional<String> b = Optional.ofNullable(maybeNull);   // null -> empty
Optional<String> c = Optional.empty();
```

```output
Optional[hi]
Optional.empty
```

Use `of` when you know it is non-null (it fails fast otherwise), `ofNullable` when wrapping something from an old API that might return null, and `empty()` for "no result".

### Getting the value out

| Method | If present | If empty |
|---|---|---|
| `get()` / `orElseThrow()` | the value | throws `NoSuchElementException` |
| `orElse(x)` | the value | `x` |
| `orElseGet(supplier)` | the value | result of the supplier |
| `orElseThrow(supplier)` | the value | throws your exception |
| `ifPresent(consumer)` | runs consumer | does nothing |
| `ifPresentOrElse(c, r)` | runs consumer | runs runnable |
| `or(supplier)` | itself | the supplier's Optional (Java 9) |
| `isPresent()` / `isEmpty()` | true / false | false / true |

```java
Optional<String> present = Optional.of("x"), empty = Optional.empty();

present.ifPresentOrElse(v -> System.out.println("have " + v),
                        () -> System.out.println("none"));      // have x
empty.ifPresentOrElse(v -> System.out.println("have " + v),
                      () -> System.out.println("none"));        // none
empty.or(() -> Optional.of("fallback")).get();                  // fallback
empty.orElseThrow(() -> new IllegalArgumentException("no user"));
// java.lang.IllegalArgumentException: no user
```

### Transforming: `map`, `flatMap`, `filter`

```java
present.map(String::toUpperCase);               // Optional[X]
present.filter(s -> s.length() > 3);            // Optional.empty

Optional<Optional<String>> nested = Optional.of("a").map(s -> Optional.of(s));
// Optional[Optional[a]]   <- map wraps again
Optional<String> flat = Optional.of("a").flatMap(s -> Optional.of(s));
// Optional[a]             <- flatMap does not
```

The rule: if your function **returns a plain value**, use `map`. If it **returns an Optional**, use `flatMap`, otherwise you end up with `Optional<Optional<T>>`.

This is what makes the "null staircase" disappear:

```java
record Address(String city) {}
record User(String name, Address address) {}

find("ann").map(User::address).map(Address::city).orElse("unknown");   // Paris
find("bob").map(User::address).map(Address::city).orElse("unknown");   // unknown
```

If any step is empty, every later step is skipped and you reach `orElse`.

### Primitive versions

`OptionalInt`, `OptionalLong`, `OptionalDouble` hold primitives without boxing. They are what `IntStream.max()`, `average()` and similar return.

```java
IntStream.of(3, 9).max();                 // OptionalInt[9]
IntStream.empty().max().orElse(-1);       // -1
```

They have fewer methods (no `map`, `filter`), so convert with `boxed()` if you want the full API.

### Optionals and streams

`findFirst`, `findAny`, `min`, `max` and `reduce` return an Optional. And `Optional.stream()` (Java 9) turns it into a stream of 0 or 1 element, which is a clean way to drop empties:

```java
Stream.of("a", "bb").filter(s -> s.length() > 5).findFirst();   // Optional.empty
Stream.of(1, 2, 3).max(Integer::compare).get();                 // 3
optionals.stream().flatMap(Optional::stream).toList();
```

## Edge cases & gotchas

### `Optional.of(null)` throws

```java
Optional.of(null);   // NullPointerException
```

`of` insists the value is non-null. If the value might be null, use `ofNullable`. This is a good thing: `of` documents "I am sure".

### `orElse` always evaluates its argument, `orElseGet` does not

```java
static String expensive(String why) {
    System.out.println("  expensive(" + why + ") ran");
    return "default";
}

present.orElse(expensive("orElse"));            // present has a value!
present.orElseGet(() -> expensive("orElseGet"));
empty.orElseGet(() -> expensive("empty"));
```

```output
orElse:
  expensive(orElse) ran
orElseGet:
orElseGet on empty:
  expensive(empty) ran
```

Java evaluates method arguments **before** calling the method, so `orElse(expensive())` runs `expensive()` even when the Optional has a value. If the fallback is a constant (`"N/A"`, `0`), `orElse` is fine. If it calls a database, creates an object, or has side effects, use `orElseGet`.

:::warn
`orElse(repository.save(new User()))` will save a user *every time*, even when one was found. This bug has bitten many teams. Use `orElseGet`.
:::

### `get()` on an empty Optional

```java
empty.get();
```

```output
java.util.NoSuchElementException: No value present
```

`get()` is just as dangerous as a null dereference, only with a different exception. Since Java 10 there is `orElseThrow()` with no arguments, which does the same but its *name* admits it can throw. Prefer `orElseThrow(() -> new NotFoundException(...))` so the error is meaningful.

### The `isPresent()` + `get()` smell

```java
// ❌ bad: same as a null check, just wordier
if (opt.isPresent()) {
    return opt.get().name();
} else {
    return "unknown";
}

// ✅ good
return opt.map(User::name).orElse("unknown");
```

If your code is full of `isPresent()` followed by `get()`, you are using Optional like a nullable with extra steps. Reach for `map`, `filter`, `ifPresent`, `orElse*`.

### `map` returning null becomes empty

```java
Optional.of("x").map(s -> (String) null);   // Optional.empty
```

It does not throw, and it does not produce `Optional[null]` (that cannot exist). The "null becomes empty" rule is why chains like `.map(User::address).map(Address::city)` are safe even when a getter returns null.

### Never return `null` from a method that returns `Optional`

```java
// ❌ the worst of both worlds
Optional<User> find(String name) {
    return null;
}
```

Now the caller has to null-check the Optional, which defeats the whole point (calling `.isPresent()` on null throws NPE). Always return `Optional.empty()`.

### Optional as a field, parameter or collection element is an anti-pattern

```java
// ❌ bad
class Person { Optional<String> nickname; }
void save(Optional<String> nickname) { ... }
List<Optional<String>> names;
```

Why not:

- **Not Serializable.** `Optional` was deliberately designed without it (see the output below), so it does not belong in fields of classes that might be serialized (sessions, caches, messages).
- **Frameworks.** JPA entities cannot map an `Optional` field as a column. Jackson needs an extra module (Spring Boot ships and registers the JDK 8 module for you), and even then `null` vs empty vs missing gets confusing in JSON.
- **Parameters:** callers must wrap values (`save(Optional.of("x"))`), you can still be passed `null`, and an overload (`save()` and `save(String)`) is clearer.
- **Collections:** a `List<Optional<T>>` is a list with holes. Filter the empties out earlier, or use an empty list.

```output
java.io.NotSerializableException: java.util.Optional
```

Store a plain nullable field and expose an Optional through the getter instead: `Optional<String> getNickname() { return Optional.ofNullable(nickname); }`.

### Optional of empty collections: return the empty collection

```java
// ❌ pointless
Optional<List<Order>> findOrders(long id)

// ✅ an empty list already means "none"
List<Order> findOrders(long id)
```

The same goes for arrays, maps and strings (return `""` if it fits). Optional is for "there may be no single answer", and an empty collection already says that.

### Comparing Optionals: `equals`, never `==`

```java
Optional.of(1).equals(Optional.of(1));          // true
Optional.of(1) == Optional.of(1);               // false
Optional.empty().equals(Optional.empty());      // true
```

`equals` compares the contents (and two empties are equal). `==` compares object identity, and the Javadoc explicitly warns that `Optional` is a **value-based class**: do not use it for locking, identity comparison or as map keys by identity. (`Optional.empty() == Optional.empty()` happens to be true because there is a shared instance, but never rely on that.)

### `Optional<Optional<T>>`

This appears when you `map` with a function that already returns an Optional. The fix is `flatMap` (see "How it works"). If you see a double `Optional[Optional[...]]` in a debugger, you used `map` where `flatMap` belongs.

### Do not use Optional for flow control

```java
// ❌ overkill
Optional.ofNullable(flag).ifPresent(f -> { if (f) doIt(); });

// ✅ just say it
if (flag != null && flag) doIt();
```

Optional shines in *return values* and short transform chains. It is not a replacement for every `if`. Also do not wrap just to unwrap in the same method (`Optional.ofNullable(x).orElse(y)` is `x != null ? x : y`, and `Objects.requireNonNullElse(x, y)` says it better).

### Performance: it is fine

Each Optional is a small object, and the JIT can often remove it entirely (escape analysis). Do not avoid Optional for "performance" in business code. In very hot numeric loops, the primitive variants or plain values are the better choice.

### Spring Data: `findById` returns `Optional`

```java
// Spring Data JPA (preview, covered later in the Spring section)
Optional<Customer> found = customerRepository.findById(id);

// ❌ bad: NoSuchElementException with no useful message
Customer c = customerRepository.findById(id).get();

// ✅ good: a meaningful exception
Customer c = customerRepository.findById(id)
        .orElseThrow(() -> new CustomerNotFoundException(id));
```

Also `Optional` return types on repository methods (`Optional<Customer> findByEmail(String e)`) are the idiomatic way to express "zero or one result".

### Alternatives: `Objects.requireNonNull` and `@Nullable`

Optional is not the only tool. For *input checks* (constructor arguments, public method parameters) fail fast with `Objects.requireNonNull`:

```java
Objects.requireNonNull(null, "name must not be null");   // NPE: name must not be null
Objects.requireNonNullElse(null, "dflt");                // dflt
```

For fields and parameters that are allowed to be null, document it with an annotation such as `@Nullable` (Spring has `org.springframework.lang.Nullable`/JSpecify annotations, and IDEs and static analysers will then warn). Use Optional for return values, annotations for the rest.

## Recap

- `Optional<T>` makes "might be absent" part of a method's **type**, so callers cannot ignore it by accident.
- Create with `of` (non-null), `ofNullable` (maybe null), `empty()`. `of(null)` throws NPE.
- Prefer `map`/`flatMap`/`filter` plus `orElse*`/`ifPresent*` over `isPresent()` + `get()`. Use `flatMap` when the function already returns an Optional.
- `orElse(x)` always evaluates `x`; `orElseGet(() -> x)` only when empty. Use `orElseThrow(...)` instead of bare `get()`.
- Use it mainly as a **return type**. Avoid it for fields, parameters, collection elements and anywhere serialization is involved.
- Never return `null` from an Optional-returning method, and return empty collections instead of `Optional<List<T>>`.
- Compare with `equals`, never `==`. Spring Data's `findById` returns an Optional: always handle the empty case with a clear exception.

## Check yourself

:::qa What is the difference between `Optional.of(x)` and `Optional.ofNullable(x)`?
`of` throws `NullPointerException` if `x` is null. `ofNullable` returns `Optional.empty()` for null and wraps anything else. Use `of` when null would be a bug, `ofNullable` when null is a legitimate "no value".
:::

:::qa `opt.orElse(createDefault())` where `opt` has a value. Is `createDefault()` called?
Yes. Arguments are evaluated before the method is called, so `createDefault()` always runs. Use `opt.orElseGet(() -> createDefault())` to run it only when the Optional is empty.
:::

:::qa What does `Optional.of("x").map(s -> (String) null)` return?
`Optional.empty`. If the mapping function returns null, `map` turns it into an empty Optional instead of failing. That is why long `map` chains are null-safe.
:::

:::qa Why is `Optional<String>` as a class field discouraged?
`Optional` is not `Serializable`, JPA cannot map it as a column, JSON handling needs extra configuration, and the field itself can still be null. A plain nullable field with an `Optional` getter is simpler and safer.
:::

:::qa Rewrite `if (o.isPresent()) { return o.get().length(); } else { return 0; }` in one line.
`return o.map(String::length).orElse(0);`
:::
