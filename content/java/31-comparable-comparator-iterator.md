---
title: Comparable, Comparator & Iterator
summary: How Java knows which object is "smaller" and how for-each walks anything. Sorting rules, comparator chains, custom iterators and their traps.
level: intermediate
---

## Why do we need this?

You have a list of `Person` objects and call `Collections.sort(people)`. What does "smaller" even mean for a person? Youngest? Alphabetical? Highest salary? Java cannot guess. For `Integer` and `String` it is obvious, but for *your* classes you have to say it.

```java
List<Person> people = ...;
Collections.sort(people);   // ❌ compile error: Person does not implement Comparable
```

A second, similar puzzle: how can the for-each loop (`for (X x : something)`) walk through a list, a set, a map's keys, a file's lines, or *your own class*? There must be a standard way for "something" to hand out its items one at a time.

Java answers both with small interfaces:

- **`Comparable<T>`**: the object knows its *own* default ordering ("natural order").
- **`Comparator<T>`**: a separate object that defines *an* ordering from outside. You can have many (by name, by age, by salary...).
- **`Iterable<T>` / `Iterator<T>`**: "I can give you my items one by one". This is what powers for-each.

:::why
Sorting, sorted sets/maps, priority queues and for-each only work because objects can say how they compare (`Comparable`/`Comparator`) and how to walk through their items (`Iterable`/`Iterator`). Learn these once and every collection makes sense.
:::

## The idea in plain words

**Comparable** is like a person's *natural position in a queue by age*: it is built in. If you implement `compareTo`, you are saying "when sorted by default, this is how I rank against another one".

**Comparator** is like a *referee with a rulebook*. You hand the referee to the sorter: "sort these by salary, highest first". The objects stay unchanged; you can swap referees any time.

**Iterator** is a *bookmark moving through a book*: `hasNext()` asks "is there another page?", `next()` hands you the page and moves the bookmark. The **Iterable** is the book that can give you a fresh bookmark (`iterator()`).

```text
compareTo / compare(a, b) returns:
   negative  -> a comes BEFORE b
   zero      -> a and b are "equal" for ordering
   positive  -> a comes AFTER b
```

## How it works

### Comparable: the natural order

```java
class Person implements Comparable<Person> {
    String name; int age;
    Person(String n, int a) { name = n; age = a; }
    @Override public int compareTo(Person o) { return Integer.compare(age, o.age); }
    @Override public String toString() { return name + "(" + age + ")"; }
}
List<Person> ps = new ArrayList<>(List.of(new Person("Cy", 30), new Person("Al", 25), new Person("Bo", 35)));
Collections.sort(ps);
System.out.println(ps);
```

```output
[Al(25), Cy(30), Bo(35)]
```

`String`, `Integer`, `LocalDate`, enums (declaration order) and more are already `Comparable`. This natural order is what `TreeSet`, `TreeMap`, `PriorityQueue`, `Arrays.sort(Object[])` and `list.sort(null)` use by default.

### Comparator: ordering from the outside

```java
ps.sort(Comparator.comparing((Person p) -> p.name).reversed());
System.out.println(ps);
```

```output
[Cy(30), Bo(35), Al(25)]
```

The `Comparator` toolbox (all static/default methods, Java 8+):

| Method | Meaning |
|---|---|
| `Comparator.comparing(keyFn)` | compare by an extracted key (key must be `Comparable`) |
| `comparingInt/Long/Double(fn)` | same, without boxing |
| `.thenComparing(...)` | tie-breaker when the first key is equal |
| `.reversed()` | flips the whole comparator it is called on |
| `Comparator.naturalOrder()` / `reverseOrder()` | use `compareTo` / the opposite |
| `Comparator.nullsFirst(c)` / `nullsLast(c)` | wrap `c` so `null` is allowed |

A realistic chain, sorting employees by department, then salary (highest first), then name:

```java
record Emp(String name, String dept, Integer salary) {}
es.sort(Comparator.comparing(Emp::dept)
        .thenComparing(Emp::salary, Comparator.reverseOrder())
        .thenComparing(Emp::name));
```

```output
Cat Amy Bob Zed 
```

(Data: Zed IT 100, Amy HR 90, Bob IT 100, Cat HR 95. HR first: Cat 95 then Amy 90; IT: Bob and Zed tie at 100, so the name decides.)

### Where orderings are used

| Place | How |
|---|---|
| `Collections.sort(list)` / `list.sort(cmp)` | natural order / comparator (`null` means natural) |
| `Arrays.sort(arr)` / `Arrays.sort(T[], cmp)` | primitives / objects |
| `new TreeSet<>(cmp)`, `new TreeMap<>(cmp)` | sorted structures |
| `new PriorityQueue<>(cmp)` | priority order |
| `stream.sorted()` / `sorted(cmp)`, `Collections.max/min` | streams and utilities |

### Iterator and Iterable: how for-each works

```java
for (String s : list) { ... }
// is rewritten by the compiler into:
for (Iterator<String> it = list.iterator(); it.hasNext(); ) {
    String s = it.next();
    ...
}
```

Any class that implements `Iterable<T>` (one method: `iterator()`) works in for-each. Here is a custom one:

```java
static class Range implements Iterable<Integer> {
    final int from, to;
    Range(int f, int t) { from = f; to = t; }
    public Iterator<Integer> iterator() {
        return new Iterator<>() {
            int cur = from;
            public boolean hasNext() { return cur < to; }
            public Integer next() {
                if (!hasNext()) throw new NoSuchElementException();   // the contract!
                return cur++;
            }
        };
    }
}
for (int i : new Range(1, 4)) System.out.print(i + " ");
```

```output
1 2 3 
```

The `Iterator` has `hasNext()`, `next()`, an optional `remove()` (default: throws `UnsupportedOperationException`) and `forEachRemaining`. `Iterable` also gives you `forEach(lambda)` for free.

### ListIterator

`List.listIterator()` can move both ways and modify the list safely:

```java
List<String> L = new ArrayList<>(List.of("a", "b", "c"));
ListIterator<String> lit = L.listIterator();
while (lit.hasNext()) {
    String s = lit.next();
    if (s.equals("b")) { lit.set("B"); lit.add("b2"); }   // replace, then insert after
}
System.out.println(L + " idx=" + lit.nextIndex());
while (lit.hasPrevious()) System.out.print(lit.previous() + " ");
```

```output
[a, B, b2, c] idx=4
c b2 B a 
```

Extra methods: `hasPrevious`, `previous`, `nextIndex`, `previousIndex`, `set`, `add`.

### Fail-fast vs fail-safe

- **Fail-fast** (`ArrayList`, `HashMap`, `HashSet`...): the iterator checks a `modCount` counter and throws `ConcurrentModificationException` if the collection changed other than through the iterator.
- **Fail-safe / weakly consistent** (`CopyOnWriteArrayList`, `ConcurrentHashMap`): the iterator works on a snapshot or tolerates changes and never throws CME, but may not show the newest changes.

### Spliterator (just a mention)

`Spliterator` is the iterator's big sibling used by **streams**: it can *split* a data source into pieces so parallel streams can process chunks on different threads. You rarely write one yourself; `Iterable.spliterator()` has a default.

## Edge cases & gotchas

### 1. `compareTo` inconsistent with `equals`

```java
class Ver implements Comparable<Ver> {
    int major; String label;
    public int compareTo(Ver o) { return Integer.compare(major, o.major); }   // ignores label
    // equals() compares major AND label
}
Ver a = new Ver(1, "alpha"), b = new Ver(1, "beta");
System.out.println("equals=" + a.equals(b) + " compareTo=" + a.compareTo(b));
Set<Ver> hs = new HashSet<>(List.of(a, b));
Set<Ver> ts = new TreeSet<>(List.of(a, b));
System.out.println("HashSet=" + hs.size() + " TreeSet=" + ts.size() + " " + ts);
```

```output
equals=false compareTo=0
HashSet=2 TreeSet=1 [1alpha]
```

`HashSet` uses `equals`, `TreeSet` uses `compareTo`; with the two disagreeing, the same data gives different sets (and `beta` silently vanished from the `TreeSet`). The rule: **`a.compareTo(b) == 0` should mean `a.equals(b)`**. Compare on *all* fields that `equals` uses (use `thenComparing`), or document the inconsistency (`BigDecimal` does exactly that).

### 2. Subtraction-based compare overflows

```java
// ❌ bad
(p, q) -> p - q
int x = Integer.MAX_VALUE, y = -10;
System.out.println("x - y = " + (x - y) + "  Integer.compare=" + Integer.compare(x, y));
big.sort((p, q) -> p - q);       // list of MAX, -10, 5, MIN, 0 ...
```

```output
x - y = -2147483639  Integer.compare=1
a-b sort: [2147483647, -10, 0, 5, -2147483648]
compare sort: [-2147483648, -10, 0, 5, 2147483647]
```

The difference `MAX - (-10)` is bigger than `int` can hold, wraps to a negative number, and the comparator claims MAX is smaller. The result is a "sorted" list that is not sorted. Typical in code using `a.age - b.age` where ages are small (fine!) and later someone uses it with salaries, timestamps or IDs (broken!). **Always use `Integer.compare`, `Long.compare`, `Double.compare` or `Comparator.comparingInt`.**

### 3. A comparator that breaks the contract: "Comparison method violates its general contract!"

A valid comparator must be **consistent**: if `compare(a,b) < 0` then `compare(b,a) > 0`; it must be transitive; equal elements give `0`. Here is a very common mistake, a comparator that never returns `0`:

```java
List<Integer> l = new ArrayList<>();           // 100 numbers from 0..9, many duplicates
Random r = new Random(1);
for (int i = 0; i < 100; i++) l.add(r.nextInt(10));
l.sort((p, q) -> p <= q ? -1 : 1);             // compare(5, 5) == -1 AND the reverse is -1
```

```output
100 Comparison method violates its general contract!
```

That was an `IllegalArgumentException` from `TimSort`. With 40 elements the same code passed silently (small lists use simple insertion sort, which does not notice). A broken comparator can therefore work in tests and explode in production with more data. Fix: return `0` for equal values (`Integer.compare(p, q)`). Never use `Random` inside a comparator to "shuffle"; use `Collections.shuffle`.

### 4. `null` elements and `null` fields

```java
withNull.sort(Comparator.comparing(Emp::salary));   // one salary is null
```

```output
null field -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because the return value of "java.util.function.Function.apply(Object)" is null
```

Wrap the key comparator with `nullsFirst` / `nullsLast`:

```java
withNull.sort(Comparator.comparing(Emp::salary, Comparator.nullsFirst(Comparator.naturalOrder())));
// names: [B, C, A]   (null salary first, then 20, then 50)
withNull.sort(Comparator.comparing(Emp::salary, Comparator.nullsLast(Comparator.reverseOrder())));
// names: [A, C, B]   (50, 20, then null last)
```

For a list that holds `null` *elements*: `list.sort(Comparator.nullsFirst(Comparator.naturalOrder()))` gives `[null, a, b]`. `TreeSet`/`TreeMap` with natural order never accept `null` keys.

### 5. `reversed()` reverses the *whole* chain so far

```java
// all of: dept ASC, salary ASC   -> then flipped -> dept DESC, salary DESC
Comparator.comparing(Emp::dept).thenComparing(Emp::salary).reversed()
// only dept flipped, salary stays ASC
Comparator.comparing(Emp::dept).reversed().thenComparing(Emp::salary)
```

```output
all reversed: Bob Zed Cat Amy 
dept reversed only: Bob Zed Amy Cat 
```

`reversed()` applies to the comparator it is called on, which is everything before it in the chain. If you want only one key reversed, reverse that key: `thenComparing(Emp::salary, Comparator.reverseOrder())`.

:::warn Type inference trap
`Comparator.comparing(p -> p.name).reversed()` fails to compile (the lambda parameter type is not inferred through `.reversed()`). Write `comparing((Person p) -> p.name)` or use a method reference `comparing(Person::name)`.
:::

### 6. Stable vs unstable sorts

`Collections.sort`, `List.sort`, `Arrays.sort(Object[])` and `stream.sorted()` use **TimSort** (a merge-sort hybrid), which is **stable**: equal elements keep their original order. `Arrays.sort(int[])` and other primitive sorts use **dual-pivot quicksort**, which is not stable (irrelevant for primitives: equal ints are indistinguishable).

```java
// 12 items n0..n11 with group = i % 3, sorted by group only
```

```output
n0,n3,n6,n9,n1,n4,n7,n10,n2,n5,n8,n11
```

Within each group, the original order (n0 before n3 before n6...) is preserved. Stability makes multi-pass sorting work: sort by name first, then by dept, and each dept stays name-sorted. (Prefer one `thenComparing` chain, though.)

### 7. Comparing `double`s: `NaN`, `-0.0`

```java
System.out.println(Double.compare(0.0, -0.0) + " " + (0.0 == -0.0) + " "
    + Double.compare(Double.NaN, 1.0) + " " + (Double.NaN == Double.NaN) + " "
    + Double.valueOf(0.0).equals(-0.0));
double[] da = {3.0, Double.NaN, -0.0, 0.0, -1.0};
Arrays.sort(da);
System.out.println(Arrays.toString(da));
```

```output
1 true 1 false false
[-1.0, -0.0, 0.0, 3.0, NaN]
```

`==` says `0.0 == -0.0` but `Double.compare` orders `-0.0` before `0.0`. `NaN != NaN` with `==`, yet `Double.compare` treats NaN as **largest** and equal to itself, so sorting is well-defined. Never write a double comparator as `(a, b) -> (int) (a - b)`: it truncates (0.5 becomes 0, "equal") and mishandles NaN. Use `Double.compare`.

### 8. `String.compareTo` is lexicographic by UTF-16 code unit

```java
System.out.println("10".compareTo("9") + " " + "apple".compareTo("Banana") + " "
    + "a".compareTo("abc") + " " + "apple".compareToIgnoreCase("Banana"));
List<String> nums = new ArrayList<>(List.of("10", "9", "100", "1"));
Collections.sort(nums);
System.out.println(nums);
nums.sort(Comparator.comparingInt(Integer::parseInt));
System.out.println(nums);
```

```output
-8 31 -2 -1
[1, 10, 100, 9]
[1, 9, 10, 100]
```

- `"10" < "9"`: compares character by character, `'1'` (49) is before `'9'` (57).
- `"apple".compareTo("Banana")` is positive (31): uppercase letters (65-90) sort **before** lowercase (97-122). Use `String.CASE_INSENSITIVE_ORDER` or `compareToIgnoreCase`.
- A shorter prefix sorts first (`"a" < "abc"`, result is the length difference `-2`).
- For human-language ordering (accents, locale), use `java.text.Collator`.

The exact numbers (`-8`, `31`) are implementation detail: rely only on the sign.

### 9. Sorting `List.of` fails; `Arrays.sort(int[])` takes no comparator

`List.of(3, 1, 2).sort(null)` throws `UnsupportedOperationException`. And a custom `Comparator` cannot be given to a primitive array: `Arrays.sort(int[], cmp)` does not exist. Box it (`Integer[]`) or stream:

```java
Integer[] boxed = {3, 1, 2};
Arrays.sort(boxed, Collections.reverseOrder());      // [3, 2, 1]
int[] desc = IntStream.of(3, 1, 2).boxed().sorted(Comparator.reverseOrder())
        .mapToInt(Integer::intValue).toArray();
```

Sorting 1,000,000 boxed `Integer`s is noticeably slower and heavier than an `int[]` (more on that in the utilities topic).

### 10. Comparator lambdas with shared mutable state

A comparator may be called many times, in any order, and from several threads if the sort is parallel. Counting comparisons with a shared counter works in a single-threaded `sort` (`counter[0]++`), but a comparator that *depends* on mutable external data (a map that changes, a random generator, a clock) can violate the contract mid-sort and throw (see edge 3). Keep comparators **pure**: same inputs, same answer, no side effects.

### 11. Iterator rules: `remove()` once per `next()`, and `next()` at the end

```java
Iterator<Integer> it = new Range(1, 2).iterator(); it.next();
it.next();                              // 💥 NoSuchElementException
new Range(1, 3).iterator().remove();    // 💥 UnsupportedOperationException: remove

Iterator<Integer> li = lst.iterator();
li.remove();                            // 💥 IllegalStateException (no next() yet)
li.next(); li.remove();                 // ok
li.remove();                            // 💥 IllegalStateException (already removed)
```

```output
next past end -> NoSuchElementException
remove default -> UnsupportedOperationException: remove
remove before next -> IllegalStateException
remove twice -> IllegalStateException
```

The contract: `remove()` deletes the element **last returned by `next()`**, and can be called at most once per `next()`. When writing your own `Iterator`, `next()` must throw `NoSuchElementException` when there is nothing left (do not return `null` or loop forever), and `hasNext()` must be safe to call repeatedly without moving.

### 12. Modifying during iteration; fail-fast is best effort

Structural changes (add/remove) from outside the iterator throw `ConcurrentModificationException`... usually. Removing the second-to-last element of an `ArrayList` inside for-each just ends the loop quietly:

```output
no exception: [1, 3]
```

(for `[1,2,3]` removing `2`). The JDK says fail-fast behaviour is **best-effort only**: use it to find bugs, never to build logic on top of it. Use `removeIf` or `Iterator.remove()`.

### 13. Iterable objects can be iterated many times; Iterators only once

An `Iterator` is used up after one pass. If you return the *same* `Iterator` object from `iterator()` (a common beginner bug), the second for-each loop over the same `Iterable` finds it empty. Create a **new** iterator on every `iterator()` call, as `Range` above does. (A `Stream` is also single-use.)

:::tip
For "sort by X then Y" always build one comparator chain with `comparing(...).thenComparing(...)`. It is shorter than hand-written `if (a.x != b.x) ... else ...` code and avoids the overflow and contract bugs.
:::

## Recap

- `Comparable<T>.compareTo` = the **natural** order inside the class; `Comparator<T>.compare` = a **custom** order outside it. Negative / zero / positive.
- Build comparators with `comparing`, `comparingInt`, `thenComparing`, `reversed`, `nullsFirst/Last`; never with `a - b`.
- Keep `compareTo` consistent with `equals`, or `TreeSet`/`TreeMap` and `HashSet`/`HashMap` will disagree.
- `reversed()` flips the entire chain so far; reverse a single key by passing `Comparator.reverseOrder()` to that `thenComparing`.
- Object sorts are **stable** (TimSort); a broken comparator can throw "violates its general contract" only for larger inputs.
- `Iterable` gives you for-each; `Iterator` has `hasNext/next/remove`; `remove()` once per `next()`; modify only through the iterator (or `removeIf`).
- Fail-fast iterators are best-effort; use concurrent collections for fail-safe iteration.

## Check yourself

:::qa What does `Comparator.comparing(Emp::dept).thenComparing(Emp::salary).reversed()` sort by?
Department **descending**, then salary **descending**. `reversed()` flips the whole chain built before it.
:::

:::qa Why is `(a, b) -> a - b` a dangerous comparator, and what should you write?
Subtraction can overflow `int` (for example `Integer.MAX_VALUE - (-10)` turns negative), giving a wrong ordering. Use `Integer.compare(a, b)` or `Comparator.comparingInt(...)`.
:::

:::qa Two `Version` objects have `equals == false` but `compareTo == 0`. How many elements are in a `HashSet` vs a `TreeSet` holding both?
`HashSet` holds 2 (uses `equals`/`hashCode`); `TreeSet` holds 1 (uses `compareTo`, treats them as duplicates). Make `compareTo` consistent with `equals` to avoid it.
:::

:::qa What happens if you call `it.remove()` twice in a row after one `it.next()`?
The second call throws `IllegalStateException`. `remove()` may be called only once per `next()`.
:::

:::qa How do you sort a list of names so that `null` names come last and others are case-insensitive A-Z?
`names.sort(Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))`.
:::
