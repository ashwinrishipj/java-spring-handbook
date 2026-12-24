---
title: Set: HashSet, LinkedHashSet & TreeSet
summary: Collections with no duplicates. Learn how HashSet, LinkedHashSet and TreeSet decide "same or different", and why that causes famous bugs.
level: intermediate
---

## Why do we need this?

Suppose you read 10,000 email addresses from a sign-up file and want to know how many *different* people there are. With a list you would write a loop inside a loop:

```java
// ❌ bad: manual de-duplication, O(n²)
List<String> unique = new ArrayList<>();
for (String email : emails) {
    if (!unique.contains(email)) {     // scans the whole list each time
        unique.add(email);
    }
}
```

That is slow (every `contains` walks the list) and it is easy to forget. Other everyday questions have the same shape: "has this user already voted?", "which tags appear on this post?", "which IDs are in both lists?".

A `Set` is a collection whose one rule is: **no duplicates**. Adding something that is already there simply does nothing. Because it only has to answer "is this in here?", clever implementations can answer in constant time (`HashSet`) or while keeping everything sorted (`TreeSet`).

```java
Set<String> unique = new HashSet<>(emails);   // done, and fast
```

:::why
A `Set` guarantees uniqueness and answers "is it in there?" very fast, so de-duplicating and membership checks become one line instead of a slow nested loop.
:::

## The idea in plain words

A `Set` is like a **guest list at a party door**. Each person's name is on it once. Asking "Is Asha on the list?" is quick. Writing Asha a second time changes nothing.

The important question is: **how does the set decide that two things are "the same"?** It depends on the implementation:

- `HashSet` and `LinkedHashSet` use `hashCode()` then `equals()`. ("Same hash bucket, then equal.")
- `TreeSet` uses `compareTo()` (or a `Comparator`). Two elements are "the same" if the comparison returns **0**; `equals` is not consulted at all.

Many set bugs come from not realising which rule is in use.

| Class | Order of iteration | Same-ness test | Speed (add/contains/remove) |
|---|---|---|---|
| `HashSet` | no guarantee | `hashCode` + `equals` | O(1) average |
| `LinkedHashSet` | insertion order | `hashCode` + `equals` | O(1) average |
| `TreeSet` | sorted | `compareTo` / `Comparator` | O(log n) |

## How it works

### The `Set` contract and `add`'s return value

```java
Set<String> s = new HashSet<>();
System.out.println(s.add("a") + " " + s.add("a"));
```

```output
true false
```

`add` returns `true` if the set changed and `false` if the element was already present. That is a handy way to detect duplicates while looping: `if (!seen.add(x)) { /* duplicate */ }`.

### Three sets, same data

```java
List<Integer> dup = List.of(3, 1, 3, 2, 1);
System.out.println(new HashSet<>(dup) + " " + new LinkedHashSet<>(dup) + " " + new TreeSet<>(dup));
```

```output
[1, 2, 3] [3, 1, 2] [1, 2, 3]
```

`LinkedHashSet` kept first-seen order (3, 1, 2). `TreeSet` sorted. `HashSet` happened to look sorted (see edge case 6 for why not to trust that).

### HashSet is a HashMap in disguise

`HashSet` stores each element as a *key* in an internal `HashMap` (all values are one shared dummy object). So everything you learn about hashing in the Map topic applies: the hash code picks a bucket, `equals` settles collisions, the table doubles when it gets 75% full. `LinkedHashSet` adds a linked list through the entries to remember insertion order.

### TreeSet and the `NavigableSet` methods

`TreeSet` keeps elements in a **red-black tree** (a self-balancing sorted tree), so it can find the neighbours of any value quickly.

```java
TreeSet<Integer> ts = new TreeSet<>(List.of(10, 20, 30, 40, 50));
System.out.println(ts.first() + " " + ts.last() + " floor(25)=" + ts.floor(25)
    + " ceiling(25)=" + ts.ceiling(25) + " lower(20)=" + ts.lower(20)
    + " higher(20)=" + ts.higher(20) + " floor(5)=" + ts.floor(5));
System.out.println("head(30)=" + ts.headSet(30) + " head(30,true)=" + ts.headSet(30, true)
    + " tail(30)=" + ts.tailSet(30) + " sub(20,40)=" + ts.subSet(20, 40)
    + " desc=" + ts.descendingSet());
System.out.println(ts.pollFirst() + " " + ts);
```

```output
10 50 floor(25)=20 ceiling(25)=30 lower(20)=10 higher(20)=30 floor(5)=null
head(30)=[10, 20] head(30,true)=[10, 20, 30] tail(30)=[30, 40, 50] sub(20,40)=[20, 30] desc=[50, 40, 30, 20, 10]
10 [20, 30, 40, 50]
```

| Method | Meaning |
|---|---|
| `floor(x)` | greatest element **<=** x (or `null`) |
| `lower(x)` | greatest element **<** x |
| `ceiling(x)` | smallest element **>=** x |
| `higher(x)` | smallest element **>** x |
| `headSet(x)` / `tailSet(x)` | elements `< x` / `>= x` (flags make the end inclusive/exclusive) |
| `subSet(from, to)` | `from` inclusive, `to` exclusive |
| `descendingSet()` | reverse-ordered view |
| `pollFirst()` / `pollLast()` | remove and return the smallest / largest |

Typical uses: "nearest available time slot after 3 pm" (`ceiling`), "highest score below 100" (`lower`), leaderboards.

### Set operations (union, intersection, difference)

The bulk methods map to set maths. They **modify the set they are called on**, so copy first.

```java
Set<Integer> a = new TreeSet<>(List.of(1, 2, 3, 4)), b = new TreeSet<>(List.of(3, 4, 5));
Set<Integer> u = new TreeSet<>(a); u.addAll(b);        // union
Set<Integer> i = new TreeSet<>(a); i.retainAll(b);     // intersection
Set<Integer> d = new TreeSet<>(a); d.removeAll(b);     // difference a - b
System.out.println("union=" + u + " inter=" + i + " diff=" + d
    + " subset=" + a.containsAll(i) + " disjoint=" + Collections.disjoint(a, Set.of(9)));
```

```output
union=[1, 2, 3, 4, 5] inter=[3, 4] diff=[1, 2] subset=true disjoint=true
```

### Immutable and enum sets

`Set.of("a", "b")` is an immutable set. For enums, `EnumSet` is a compact bit-set: very fast and always in enum declaration order.

```java
enum Day { MON, TUE, WED, THU, FRI, SAT, SUN }
EnumSet<Day> weekend = EnumSet.of(Day.SAT, Day.SUN);
System.out.println(weekend + " " + EnumSet.complementOf(weekend) + " "
    + EnumSet.range(Day.TUE, Day.THU) + " " + EnumSet.noneOf(Day.class)
    + EnumSet.allOf(Day.class).size());
```

```output
[SAT, SUN] [MON, TUE, WED, THU, FRI] [TUE, WED, THU] []7
```

## Edge cases & gotchas

### 1. A class without `equals`/`hashCode` gives duplicates

```java
class NoEq { String n; NoEq(String n) { this.n = n; } }
Set<NoEq> set = new HashSet<>();
set.add(new NoEq("a")); set.add(new NoEq("a"));
System.out.println(set.size());
```

```output
no equals: size=2
```

Without overriding, `equals` and `hashCode` use **object identity**: two `new` objects are always different, even with identical fields. The set cannot know you consider them the same. With both overridden (or with a `record`, which does it for you) the size is `1`.

Overriding only `equals` is *also* broken:

```output
only equals: size=2
```

Equal objects must have equal hash codes. Otherwise they land in different buckets and never get compared. **Rule: override both together** (the Object class topic has the full contract).

### 2. Mutating an element after inserting it: it gets lost

```java
Set<List<Integer>> sl = new HashSet<>();
List<Integer> k = new ArrayList<>(List.of(1));
sl.add(k);
k.add(2);                       // hash code changes!
System.out.println(sl.contains(k) + " " + sl.contains(List.of(1, 2))
    + " size=" + sl.size() + " remove=" + sl.remove(k) + " " + sl);
```

```output
false false size=1 remove=false [[1, 2]]
```

The set filed `k` in the bucket for hash(`[1]`). After the change, lookups go to the bucket for hash(`[1, 2]`) and find nothing. The element is still there (it even prints!) but you can neither find nor remove it: a **memory leak** with no handle. Same with a user class whose key field changes (`MP99` in my test: `contains` false, `remove` false).

**Fix:** put only *immutable* objects (Strings, records with immutable fields, `List.copyOf(...)`) into hash sets and as map keys. If you must mutate, remove first, change, then add again.

### 3. `TreeSet` uses `compareTo`, not `equals`

```java
Set<String> ci = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
ci.add("Java"); ci.add("JAVA"); ci.add("java");
System.out.println(ci);

Set<BigDecimal> hs = new HashSet<>(List.of(new BigDecimal("2.0"), new BigDecimal("2.00")));
Set<BigDecimal> ts = new TreeSet<>(List.of(new BigDecimal("2.0"), new BigDecimal("2.00")));
System.out.println("HashSet " + hs.size() + " TreeSet " + ts.size() + " " + ts);
```

```output
[Java]
HashSet 2 TreeSet 1 [2.0]
```

The `TreeSet` treats "Java"/"JAVA" as the same because the comparator returns 0, so the later ones are silently dropped. `BigDecimal("2.0").equals(new BigDecimal("2.00"))` is `false` (different scale), so `HashSet` keeps both, but `compareTo` returns 0, so `TreeSet` keeps one. Another example: a `TreeSet` ordered by string length dropped `bb` and `dd` when `aa` was already there:

```output
[c, aa]
```

:::warn A comparator is also your definition of "duplicate"
Sorting by a single field (length, age, score) in a `TreeSet` will throw away every other element that ties. Add a tie-breaker: `comparingInt(String::length).thenComparing(Comparator.naturalOrder())`.
:::

### 4. `null` and non-comparable elements in `TreeSet`

```java
new TreeSet<String>().add(null);          // 💥 NullPointerException
new TreeSet<NC>().add(new NC("a"));       // 💥 ClassCastException (NC is not Comparable)
```

```output
TreeSet null -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because "k1" is null
TreeSet non-comparable -> ClassCastException: class S1$NC cannot be cast to class java.lang.Comparable (S1$NC is in unnamed module of loader 'app'; java.lang.Comparable is in module java.base of loader 'bootstrap')
```

The tree must compare, so elements must implement `Comparable` or you must pass a `Comparator` to the constructor. Mixed types fail too (`add("a")` then `add(1)` throws `ClassCastException`). By contrast `HashSet` allows exactly **one** `null` (adding it twice still gives size 1).

### 5. `Set.of`: duplicates throw, nulls throw, order changes every run

```java
Set.of("a", "b", "a");    // 💥 IllegalArgumentException: duplicate element: a
Set.of("a", null);        // 💥 NullPointerException
Set.of("a").add("b");     // 💥 UnsupportedOperationException
System.out.println(Set.of("one", "two", "three", "four"));
```

```output
Set.of dup -> IllegalArgumentException: duplicate element: a
Set.of null -> NullPointerException
Set.of add -> UnsupportedOperationException
```

And running the same `println` three times in three JVMs gave three different orders:

```output
[three, four, two, one]
[two, one, three, four]
[one, two, four, three]
```

That is deliberate: the JDK randomises iteration order of immutable sets and maps (a per-run salt) so nobody accidentally depends on it. (`new HashSet<>(List.of(...))` does *not* randomise; it still is "no guarantee" though.) If you need predictable order use `LinkedHashSet` or `TreeSet`.

### 6. `HashSet` order is not guaranteed (but looks sorted for small Integers)

```java
System.out.println(new HashSet<>(List.of(5, 3, 9, 1, 7)));
System.out.println(new HashSet<>(List.of(100, 33, 17, 64)));
```

```output
[1, 3, 5, 7, 9]
[64, 33, 17, 100]
```

For small `Integer`s, the hash code is the number itself and the table has 16 slots, so each number lands in slot `n` and they come out "sorted". Add numbers bigger than the table (or Strings) and the illusion breaks. Programs that quietly rely on this stop working after a resize, a Java upgrade, or a data change. Need order? Pick the right class.

### 7. `removeAll(list)` can be O(n × m)

```java
Set<Integer> big = new HashSet<>(/* 100,000 numbers */);
big.removeAll(asSet);    // argument is a Set
big.removeAll(asList);   // argument is a List of the same size
```

```output
removeAll(set) ms=7 removeAll(list) ms=2895
```

When the set is not bigger than the argument, `removeAll` loops over the **set** and asks the argument `contains` for each element. For a `List` argument each `contains` is O(n), so the whole call is O(n × m). **Fix:** wrap the argument in a `HashSet` first. (Same for `retainAll` and `containsAll`.) If the argument is much *smaller* than the set, `removeAll` loops over the argument instead and is fast.

### 8. Sets of arrays or mutable collections

```java
Set<int[]> arrs = new HashSet<>();
arrs.add(new int[]{1}); arrs.add(new int[]{1});
System.out.println(arrs.size());
Set<List<Integer>> lists = new HashSet<>();
lists.add(List.of(1)); lists.add(List.of(1));
System.out.println(lists.size());
```

```output
arrays: 2
lists: 1
```

Arrays use identity `equals`/`hashCode`, so two equal-looking arrays are different. Lists compare by content, so they work (but see edge case 2 about mutating). To store coordinates use a `record Point(int x, int y)` or `List.of(x, y)`.

### 9. `SortedSet` views are live

```java
TreeSet<Integer> t2 = new TreeSet<>(List.of(10, 20, 30, 40, 50));
SortedSet<Integer> sub = t2.subSet(20, 40);
t2.add(25);
System.out.println(sub);    // [20, 25, 30]   sees the new element
sub.add(35);
System.out.println(t2);     // [10, 20, 25, 30, 35, 40, 50]   write-through
sub.add(99);                // 💥 IllegalArgumentException: key out of range
```

```output
[20, 25, 30]
[10, 20, 25, 30, 35, 40, 50]
outside range -> IllegalArgumentException: key out of range
```

`headSet`, `tailSet`, `subSet` and `descendingSet` are **windows**, not copies. Copy with `new TreeSet<>(t2.subSet(20, 40))` if you want a snapshot.

### 10. `contains` cost, and re-adding to a `LinkedHashSet`

`HashSet.contains` is O(1) *on average* (it can degrade if many elements share a hash code); `TreeSet.contains` is O(log n). Re-adding an existing element to a `LinkedHashSet` does **not** change its position (`[a, b, c]` stays `[a, b, c]`); you must remove and add to move it to the end (`[b, c, a]`).

### 11. Thread safety and read-only wrappers

`HashSet` is not thread-safe. For a concurrent set use `ConcurrentHashMap.newKeySet()` (or `CopyOnWriteArraySet` for small, read-mostly sets). `Collections.unmodifiableSet(base)` is a live read-only *view*: after `base.add("b")` the view's size became `2`. Use `Set.copyOf(base)` for an immutable snapshot.

### 12. Equality between different set types

`new HashSet<>(List.of(1, 2)).equals(new LinkedHashSet<>(List.of(2, 1)))` is `true`: set equality only cares about the elements, never about order or class (but a `Set` never equals a `List`).

:::tip
De-duplicate and keep order in one line: `new ArrayList<>(new LinkedHashSet<>(list))`.
:::

## Recap

- A `Set` holds each element at most once; `add` returns `false` for duplicates.
- `HashSet`: fastest (O(1) avg), no order. `LinkedHashSet`: insertion order. `TreeSet`: sorted, O(log n), has `floor/ceiling/headSet/tailSet`.
- Hash sets need consistent `equals` + `hashCode`; **tree sets use `compareTo`/`Comparator` only** and silently drop "ties".
- Never mutate an element's identity fields after adding it to a hash-based set (or using it as a map key): it becomes unfindable.
- `TreeSet` rejects `null` and non-comparable elements; `HashSet` allows one `null`; `Set.of` rejects nulls and duplicates and has randomised order.
- Use `addAll` / `retainAll` / `removeAll` for union / intersection / difference, and pass a *Set* as the argument for speed.
- `headSet`/`subSet`/`tailSet` are live views; `EnumSet` is the best set for enums.

## Check yourself

:::qa A class `Person` has `equals` overridden but not `hashCode`. You add two equal `Person` objects to a `HashSet`. How many elements are there, and why?
Usually 2 (but not guaranteed either way). Equal objects got different identity hash codes, so they land in different buckets and `equals` is never even called. Always override both together.
:::

:::qa What is printed? `Set<String> s = new TreeSet<>(Comparator.comparingInt(String::length)); s.addAll(List.of("aa", "bb", "c")); System.out.println(s);`
`[c, aa]`. Both `aa` and `bb` compare as equal (length 2), so `bb` is treated as a duplicate and dropped. `TreeSet` uses the comparator, not `equals`, to decide sameness.
:::

:::qa Why does `set.contains(x)` return `false` for an element that was clearly added earlier and still prints in the set?
The element was mutated after insertion, changing its `hashCode`. The set looks in the new bucket but the element sits in the old one. Use immutable elements, or remove and re-add around the change.
:::

:::qa How do you compute the intersection of two sets without damaging either of them?
Copy one, then retain: `Set<Integer> inter = new HashSet<>(a); inter.retainAll(b);`. `retainAll` modifies the set it is called on.
:::

:::qa Which would you choose to find "the smallest booking time that is at or after 14:00", and why?
A `TreeSet` (or `TreeMap`) with `ceiling(14:00)`: it keeps data sorted and answers neighbour queries in O(log n), which `HashSet` cannot do at all.
:::
