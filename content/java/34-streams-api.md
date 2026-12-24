---
title: Streams API
summary: Process collections declaratively with filter/map/collect pipelines — lazy, single-use, and full of subtle traps.
level: intermediate
---

## Why do we need this?

Say you have a list of people and you want "the names of all adults, in capitals, sorted". With a plain loop you write *how* to do it, step by step, with a temporary list in the middle:

```java title="The loop way"
List<String> adults = new ArrayList<>();
for (Person p : people) {
    if (p.age() >= 18) {
        adults.add(p.name().toUpperCase());
    }
}
Collections.sort(adults);
```

You have to read the whole loop to see what it does. Add grouping or counting and it becomes a pile of temporary maps and counters.

With streams you describe *what* you want:

```java title="The stream way"
List<String> adults = people.stream()
    .filter(p -> p.age() >= 18)
    .map(p -> p.name().toUpperCase())
    .sorted()
    .toList();
```

```output
[ANN, CID, DEE, EVE]
```

Read it top to bottom like a sentence: take people, keep adults, turn into upper-case names, sort, collect. No temp variables, no index bugs, and (if you need it) switching to multiple CPU cores is a one-word change: `.parallel()`.

:::why
Streams let you express "filter, transform, group, summarise" as a readable pipeline instead of hand-written loops with temporary state.
:::

## The idea in plain words

Think of a **factory conveyor belt**. Items (your data) travel along the belt past stations: one station throws away the bad items (`filter`), another paints each one (`map`), another sorts them. At the end of the belt, a worker boxes everything up (`collect`).

Three facts about the belt:

1. **The belt does not store items.** A stream is not a collection. It just moves elements from a source (a list, an array, a file) through the stations.
2. **Nothing moves until the end worker shows up.** The stations (*intermediate operations*) are only instructions. Work starts when you call a *terminal operation* (`collect`, `count`, `forEach`...). This is **laziness**.
3. **The belt runs once.** After the items have gone through, the belt is finished. You build a new stream for the next run.

```text
source        intermediate ops (lazy)           terminal op (starts it all)
[list] --> filter --> map --> sorted --> collect(toList)
```

Streams also never change the source. `people.stream().filter(...)` leaves `people` exactly as it was.

## How it works

### Creating streams

```java
Arrays.stream(new int[]{1, 2, 3}).sum();              // 6    (IntStream)
Stream.of("a", "b").count();                          // 2
IntStream.rangeClosed(1, 5).boxed().toList();         // [1, 2, 3, 4, 5]
Stream.iterate(1, x -> x * 2).limit(6).toList();      // [1, 2, 4, 8, 16, 32]
Stream.iterate(1, x -> x < 50, x -> x * 3).toList();  // [1, 3, 9, 27]  (with stop condition)
Stream.generate(() -> "z").limit(3);                  // z z z
list.stream();  set.stream();  map.entrySet().stream();
```

`Stream.iterate`/`generate` are **infinite** unless you add a predicate or `limit`.

### Intermediate operations (return another stream)

| Operation | What it does | Example |
|---|---|---|
| `filter(p)` | keep elements matching | `filter(x -> x > 2)` |
| `map(f)` | transform each element | `map(String::length)` |
| `flatMap(f)` | map to a stream, then flatten | lists of lists to one list |
| `distinct()` | remove duplicates (uses `equals`) | |
| `sorted()` / `sorted(cmp)` | sort | |
| `limit(n)` / `skip(n)` | first n / drop first n | paging |
| `peek(c)` | look at each element (debugging) | |
| `takeWhile(p)` / `dropWhile(p)` | take/drop while the test holds (Java 9) | |
| `mapToInt/Long/Double` | switch to a primitive stream | `mapToInt(Person::age)` |

```java
Stream.of(3, 1, 2, 3, 1).distinct().sorted().toList();           // [1, 2, 3]
Stream.of(1, 2, 3, 4, 5, 6).skip(1).limit(3).toList();           // [2, 3, 4]
Stream.of(1, 2, 3, 10, 4).takeWhile(x -> x < 5).toList();        // [1, 2, 3]
Stream.of(1, 2, 3, 10, 4).dropWhile(x -> x < 5).toList();        // [10, 4]
Stream.of(List.of(1, 2), List.of(3), List.<Integer>of())
      .flatMap(List::stream).toList();                           // [1, 2, 3]
Stream.of("a b", "c d e").flatMap(s -> Arrays.stream(s.split(" "))).toList();
// [a, b, c, d, e]
```

`map` is "one in, one out". `flatMap` is "one in, **zero or more** out", and the results are merged into a single stream.

### Terminal operations (start the work)

```java
Stream.of(1, 2, 3, 4).reduce(0, Integer::sum);        // 10
Stream.of(1, 2, 3, 4).reduce(Integer::max);           // Optional[4]
Stream.<Integer>empty().reduce(Integer::sum);         // Optional.empty
people.stream().max(Comparator.comparingInt(Person::age)).get();
```

| Operation | Returns | Notes |
|---|---|---|
| `forEach` | void | side effects only |
| `collect(collector)` | anything | the workhorse |
| `toList()` | immutable `List` | Java 16+ |
| `reduce` | value or `Optional` | combine all into one |
| `count` | long | |
| `min` / `max` | `Optional` | need a comparator |
| `anyMatch` / `allMatch` / `noneMatch` | boolean | short-circuit |
| `findFirst` / `findAny` | `Optional` | short-circuit |

The three `*Match` methods on an **empty** stream: `allMatch` and `noneMatch` return `true`, `anyMatch` returns `false`.

### Collectors: the recipe for the end of the belt

Sample data used below: `Ann(Paris,30) Bob(Rome,17) Cid(Paris,45) Dee(Rome,22) Eve(Oslo,31)`.

```java
people.stream().collect(Collectors.groupingBy(Person::city, Collectors.counting()));
// {Oslo=1, Rome=2, Paris=2}

people.stream().collect(Collectors.groupingBy(Person::city, TreeMap::new,
        Collectors.mapping(Person::name, Collectors.toList())));
// {Oslo=[Eve], Paris=[Ann, Cid], Rome=[Bob, Dee]}

people.stream().collect(Collectors.partitioningBy(p -> p.age() >= 18, Collectors.counting()));
// {false=1, true=4}

people.stream().collect(Collectors.averagingInt(Person::age));       // 29.0
people.stream().collect(Collectors.summingInt(Person::age));         // 145
people.stream().map(Person::name).collect(Collectors.joining(", ", "[", "]"));
// [Ann, Bob, Cid, Dee, Eve]
people.stream().collect(Collectors.collectingAndThen(Collectors.toList(), List::size)); // 5
people.stream().collect(Collectors.teeing(
        Collectors.counting(), Collectors.averagingInt(Person::age),
        (c, a) -> c + " people, avg " + a));                          // 5 people, avg 29.0
```

- `groupingBy(classifier, downstream)`: bucket by key, then reduce each bucket with a *downstream collector* (`counting`, `mapping`, `summingInt`...).
- `partitioningBy`: always gives exactly two buckets, `true` and `false` (both present even when empty).
- `teeing` (Java 12): run two collectors over the same stream and merge their answers.
- `toSet`, `toMap`, `toUnmodifiableList` and friends work as you would expect.

### Primitive streams and summary statistics

`IntStream`, `LongStream` and `DoubleStream` avoid boxing and add `sum()`, `average()`, `summaryStatistics()`. Use `boxed()` to go back to `Stream<Integer>` and `mapToObj` to turn numbers into objects.

```java
people.stream().mapToInt(Person::age).summaryStatistics();
// IntSummaryStatistics{count=5, sum=145, min=17, average=29.000000, max=45}
IntStream.range(0, 3).mapToObj(i -> "i" + i).toList();   // [i0, i1, i2]
```

### Laziness and short-circuiting

Elements travel through the **whole pipeline one at a time**, not "all filter, then all map". And a short-circuit operation like `findFirst` stops the belt as soon as it has its answer:

```java
Stream.of("a", "b", "c", "d")
    .filter(s -> { System.out.println("filter " + s); return true; })
    .map(s -> { System.out.println("map " + s); return s.toUpperCase(); })
    .findFirst().ifPresent(System.out::println);
```

```output
filter a
map a
A
```

Only `"a"` was ever touched. `b`, `c`, `d` were never processed. This is why `limit` makes infinite streams usable.

### Parallel streams

`list.parallelStream()` or `.parallel()` splits the work across threads of the common `ForkJoinPool`. It is a one-word change, but see the edge cases before using it. Most of the time, a sequential stream is the right choice.

## Edge cases & gotchas

### A stream can be consumed only once

```java
Stream<Integer> st = Stream.of(1, 2, 3);
st.forEach(x -> {});
st.forEach(x -> {});   // second use
```

```output
stream has already been operated upon or closed
```

That is an `IllegalStateException`. If you need to traverse twice, build the stream again (store a `Supplier<Stream<T>>` or just call `list.stream()` twice).

### No terminal operation means nothing happens

```java
Stream<String> nt = Stream.of("a").peek(s -> System.out.println("peek " + s));
System.out.println("built, nothing printed");
```

```output
built, nothing printed
```

The `peek` never ran. A very common bug is writing `list.stream().map(this::save);` and wondering why nothing got saved. Add a terminal operation.

### `toMap` with duplicate keys throws

```java
Stream.of("a", "bb", "cc").collect(Collectors.toMap(String::length, s -> s));
```

```output
Duplicate key 2 (attempted merging values bb and cc)
```

It is an `IllegalStateException`. Provide a **merge function** as a third argument to decide what to do:

```java
Stream.of("a", "bb", "cc").collect(Collectors.toMap(String::length, s -> s, (x, y) -> x + "|" + y));
// {1=a, 2=bb|cc}
```

### `toMap` with a null value throws `NullPointerException`

```java
Stream.of("a", "b").collect(Collectors.toMap(s -> s, s -> s.equals("a") ? null : s));
```

```output
NPE null
```

`toMap` uses `HashMap.merge` internally, which refuses null values. The exception message is `null`, which makes it painful to debug. Filter out nulls first, or use `Optional`/a default value. A similar trap: `groupingBy` with a null key throws `NullPointerException: element cannot be mapped to a null key`.

### `groupingBy` gives a `HashMap` (unordered)

```output
{Oslo=1, Rome=2, Paris=2}
```

That order is whatever `HashMap` feels like, not insertion order. If you want sorted keys or encounter order, pass a map supplier: `groupingBy(f, TreeMap::new, downstream)` or `LinkedHashMap::new`. Same for `toSet()` (a `HashSet`) and `toMap` (a `HashMap`).

### `Stream.toList()` vs `Collectors.toList()`

```java
Stream.of(1).toList().add(2);
List<Integer> ml = Stream.of(1).collect(Collectors.toList());
ml.add(2);
```

```output
toList immutable: java.lang.UnsupportedOperationException
[1, 2]
```

`Stream.toList()` (Java 16) returns an **unmodifiable** list and, unlike `List.of`, it **allows nulls** (`Stream.of(1, null).toList()` gives `[1, null]`). `Collectors.toList()` gives a modifiable `ArrayList`, but the spec does not promise that. If you need to mutate, say so explicitly: `Collectors.toCollection(ArrayList::new)`. `Collectors.toUnmodifiableList()` rejects nulls with an NPE.

### `sorted()` on things that are not `Comparable`

```java
record NC(int x) {}
Stream.of(new NC(2), new NC(1)).sorted().toList();
```

```output
class S$1NC cannot be cast to class java.lang.Comparable (S$1NC is in unnamed module of loader 'app'; java.lang.Comparable is in module java.base of loader 'bootstrap')
```

A `ClassCastException` at runtime, not a compile error. Pass a comparator: `sorted(Comparator.comparingInt(NC::x))`.

### `peek` is for debugging, and it may not run

`peek` runs only if the pipeline actually pulls the element through. Since Java 9, `count()` on a stream whose size is known up front can skip the pipeline entirely:

```java
long c  = Stream.of(1, 2, 3).peek(x -> System.out.println("peek " + x)).count();
long c2 = Stream.of(1, 2, 3).filter(x -> true).peek(x -> System.out.println("peek2 " + x)).count();
long c3 = Stream.of(1, 2, 3).map(x -> { System.out.println("map " + x); return x; }).count();
```

```output
count=3
peek2 1
peek2 2
peek2 3
count2=3
count3=3
```

The first `peek` printed nothing, and neither did the `map` in the third. `filter` makes the size unknown, so it ran. Never put real logic (saving, counting, mutating) in `peek` or in `map` when the only terminal operation is `count()`.

### Side effects: `forEach` vs `collect`

```java
List<Integer> out = new ArrayList<>();
numbers.stream().filter(n -> n > 2).forEach(out::add);     // works sequentially, fragile
List<Integer> out2 = numbers.stream().filter(n -> n > 2).toList();   // good
```

Mutating an outside list from a lambda is a code smell and breaks badly with `.parallel()` (lost elements, exceptions). Let the stream *produce* the result with `collect`/`toList`.

### Parallel streams: not a free speed-up

**1. Shared mutable state** in the lambda is a race condition (see the side-effects point above).

**2. Small data is slower.** Splitting and merging costs more than the work. Summing 100 numbers, 10,000 times on my machine:

```output
seq 9 ms, parallel 230 ms for 10000 runs over 100 elements
```

**3. One shared pool.** All parallel streams in the JVM use `ForkJoinPool.commonPool()` (here: parallelism 10, plus the calling thread). One slow or blocking task (an HTTP call, a database query) starves everyone else, including other requests in your server.

**4. Ordering.** `forEach` on a parallel stream has no defined order:

```java
IntStream.rangeClosed(1, 10).parallel().forEach(i -> sb.append(i).append(' '));
IntStream.rangeClosed(1, 10).parallel().forEachOrdered(i -> sb.append(i).append(' '));
```

```output
7 6 9 10 8 2 1 4 3 5 
1 2 3 4 5 6 7 8 9 10 
```

The first line differs every run. `forEachOrdered` keeps the order but gives up some parallelism. Operations like `collect`, `toList` and `reduce` already respect encounter order for you.

**5. Good candidates** are big in-memory collections, CPU-heavy work, no shared state, and cheap splitting (arrays, `ArrayList`, ranges). Poor ones: `LinkedList`, `Stream.iterate`, anything with I/O.

### `reduce` needs a true identity and an associative function

```java
Stream.of(1, 2, 3, 4).reduce(10, Integer::sum);             // sequential: 20
Stream.of(1, 2, 3, 4).parallel().reduce(10, Integer::sum);  // parallel:   50
```

The identity `10` is not an identity of `+` (that would be `0`). Sequentially it is added once; in parallel, each chunk adds it. Likewise a non-associative function like subtraction gives different answers sequentially and in parallel (`0 - 1 - 2 ... - 8` is `-36`, while the parallel run printed `0`). Rules: the identity must leave any value unchanged (`0` for sum, `1` for product, `""` for concat), and `(a op b) op c == a op (b op c)`.

### Infinite streams need a stopper

`Stream.iterate(1, x -> x + 1).filter(x -> x > 5).count()` never finishes (the stream never ends and `count` waits for the end). Add `limit(n)`, `takeWhile`, or use the three-argument `iterate(seed, hasNext, next)`. Note that `filter` then `limit` works: `Stream.iterate(1, x -> x + 1).filter(x -> x % 7 == 0).limit(3).toList()` is `[7, 14, 21]`. But `limit` *before* `filter` limits the number of inputs, not outputs.

### `findFirst` vs `findAny`, `average()` and `min()` return Optionals

`findFirst` respects encounter order (even in parallel, at some cost). `findAny` may return any element, which is cheaper in parallel. On an empty stream:

```output
OptionalDouble.empty OptionalDouble[1.5] 1.5
```

`average()` returns `OptionalDouble` (empty for an empty stream), and `min`/`max`/`reduce` return `Optional`. You must handle empty: `orElse(0)`, `orElseThrow()`, etc.

### `IntStream.sum()` overflows silently

```java
IntStream.of(Integer.MAX_VALUE, 1).sum();                 // -2147483648
IntStream.of(Integer.MAX_VALUE, 1).asLongStream().sum();  // 2147483648
```

The sum of an `IntStream` is an `int`. Switch to `mapToLong` before summing big numbers. For money, see the BigDecimal topic.

### Modifying the source while streaming

```java
src.stream().forEach(x -> { if (x == 2) src.add(99); });
```

```output
CME java.util.ConcurrentModificationException
```

`ArrayList` detects the change and throws `ConcurrentModificationException` (here after the element was already added: `[1, 2, 3, 99]`). Never modify the source collection from inside its own stream. Collect first, then modify.

### `flatMap` with `Optional` and arrays

```java
Stream.of(Optional.of(1), Optional.<Integer>empty(), Optional.of(3))
      .flatMap(Optional::stream).toList();          // [1, 3]
Stream.of(new int[]{1, 2}).count();                 // 1  (a stream of ONE array!)
Stream.of(new Integer[]{1, 2}).count();             // 2
```

`Optional::stream` is a neat way to drop empties. `Stream.of(int[])` makes a stream of one element (the array), because `int[]` is not an `Object[]`. Use `Arrays.stream(int[])` or `IntStream.of`.

### `joining` only joins strings

`Stream.of(1, 2).collect(Collectors.joining(","))` does not compile (it needs `Stream<CharSequence>`). Map first: `.map(String::valueOf).collect(Collectors.joining(","))` gives `1,2`.

### Exceptions inside lambdas

`Stream.of("1", "x").map(Integer::parseInt).toList()` throws `NumberFormatException: For input string: "x"` and the whole pipeline dies. Checked exceptions cannot be thrown from the lambda at all (see the lambdas topic for the wrapper trick). For bad inputs, a `flatMap` that returns an empty stream for failures is a tidy option.

### Readability: do not build a 15-step pipeline

Streams are for clarity. If a pipeline needs nested lambdas, many `flatMap`s and comments to explain, split it: extract named methods (`.filter(this::isEligible)`), or break it into two statements with a well-named variable. A plain `for` loop is still the right tool when you need `break`, mutable state, or checked exceptions.

:::interview
"Difference between `map` and `flatMap`?" is the classic. `map` is 1-to-1 and keeps the nesting (`Stream<List<X>>`), `flatMap` is 1-to-many and flattens (`Stream<X>`). Follow-up: "Why is a stream lazy?" so that short-circuiting and fusing of operations are possible without intermediate collections.
:::

## Recap

- A stream is a **pipeline**: source, lazy intermediate operations, one terminal operation. It stores nothing and never changes the source.
- Nothing runs without a terminal operation, and a stream can be used **only once**.
- Learn the key collectors: `toList`, `toMap` (with a merge function), `groupingBy` (with a downstream and a map supplier), `partitioningBy`, `joining`, `counting`, `teeing`.
- `toList()` is immutable; `groupingBy`/`toMap`/`toSet` give unordered hash-based results unless you supply a map.
- Use primitive streams (`mapToInt`, `IntStream`) for numbers, remembering that `sum` can overflow and `average` returns an `OptionalDouble`.
- `peek` is for debugging only; side effects in `forEach`/`map` are a smell; mutate nothing from inside the pipeline.
- Parallel streams need stateless lambdas, big CPU-bound data, and the awareness that they share one pool. Default to sequential.
- Keep pipelines short and named. Loops are still fine.

## Check yourself

:::qa What does this print? `Stream.of(1, 2, 3).peek(System.out::println).count();`
On a modern JDK (9+) it prints nothing but the count is still 3, because the stream's size is known and `count()` can skip running the pipeline. Add a `filter` and `peek` runs, which is why `peek` must never carry real logic.
:::

:::qa Why does `Stream.of("a","bb","cc").collect(Collectors.toMap(String::length, s -> s))` fail, and how do you fix it?
Both `"bb"` and `"cc"` map to key `2`, so `toMap` throws `IllegalStateException: Duplicate key 2 (attempted merging values bb and cc)`. Pass a merge function as the third argument, e.g. `(a, b) -> a + "|" + b`, or use `groupingBy` to keep all values.
:::

:::qa You call `list.stream().map(this::save)` and no rows are saved. Why?
There is no terminal operation, so the lazy pipeline never runs. Also `map` is the wrong tool for side effects; use `forEach(this::save)` (or better, `saveAll`).
:::

:::qa `Stream.of(1,2,3,4).parallel().reduce(10, Integer::sum)` returns 50 and not 20. Why?
`10` is not an identity for addition. Each parallel chunk starts from the identity, so `10` is added several times. The identity for `+` is `0`; for `*` it is `1`.
:::

:::qa How do you get a `TreeMap` of city to list of names from a stream of people?
`collect(Collectors.groupingBy(Person::city, TreeMap::new, Collectors.mapping(Person::name, Collectors.toList())))`.
:::
