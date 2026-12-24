---
title: Collections Utilities & Complexity
summary: The Collections and Arrays helper classes, their traps, and Big-O so you can pick a data structure that stays fast.
level: intermediate
---

## Why do we need this?

You now know lists, sets, maps and queues. But real code keeps asking the same small questions: sort this, reverse that, find the biggest, give me a read-only version. You *could* write each loop yourself:

```java
int max = list.get(0);                 // crashes on an empty list
for (int x : list) {
    if (x > max) max = x;
}
```

That is four lines, one hidden crash, and someone has to read them all to understand "oh, it finds the maximum". The JDK already ships these chores, tested for decades, in two helper classes: `java.util.Collections` (for collections) and `java.util.Arrays` (for arrays). `Collections.max(list)` says it in one line.

The second problem is speed. Code that runs fine with 100 items can freeze with 100,000, simply because the wrong data structure was chosen. **Big-O** is the small vocabulary that lets you spot this *before* production does.

:::why
Use `Collections` and `Arrays` instead of hand-written loops, and use Big-O to predict how your code behaves when the data gets big.
:::

## The idea in plain words

Think of a kitchen. The collections are your containers: jars, drawers, shelves. `Collections` and `Arrays` are the **kitchen tools** that work on them: the sieve, the peeler, the sorter. You do not build a new peeler for each potato.

```text
Collection   (interface)    the container itself: List, Set, Queue
Collections  (class)        static tools for containers
Arrays       (class)        static tools for plain arrays
```

Big-O answers one question: **if I have 10 times more data, how much more work is it?**

- Looking up a page number in a book you can open anywhere: barely more work.
- Reading every page to find a word: 10 times more work.
- Comparing every page with every other page: 100 times more work.

## How it works

### Sorting, searching and rearranging

```java
List<Integer> n = new ArrayList<>(List.of(5, 1, 4, 2, 3));
Collections.sort(n);                              System.out.println(n);
System.out.println(Collections.binarySearch(n, 4));   // index of 4
Collections.reverse(n);                           System.out.println(n);
Collections.shuffle(n, new Random(42));           System.out.println(n);
Collections.swap(n, 0, 4);                        System.out.println(n);
System.out.println(Collections.min(n) + " " + Collections.max(n));
```

```output
[1, 2, 3, 4, 5]
3
[5, 4, 3, 2, 1]
[4, 3, 2, 1, 5]
[5, 3, 2, 1, 4]
1 5
```

- These methods **change the list you pass in** (except `min`, `max` and `binarySearch`, which only read). The list must be mutable.
- `list.sort(comparator)` does the same job as `Collections.sort`. Orderings are covered in the Comparable and Comparator topic.
- `shuffle` with a fixed `Random` seed gives the same order every run, which is handy in tests. Without a seed, each run differs.

Two more that are fun to know:

```java
List<Integer> r = new ArrayList<>(List.of(1, 2, 3, 4, 5));
Collections.rotate(r, 2);    System.out.println(r);   // everything moves right by 2
Collections.rotate(r, -2);   System.out.println(r);   // and back again
```

```output
[4, 5, 1, 2, 3]
[1, 2, 3, 4, 5]
```

### Counting and building

```java
System.out.println(Collections.frequency(List.of("a", "b", "a"), "a"));
System.out.println(Collections.disjoint(List.of(1, 2), List.of(3, 4)));
System.out.println(Collections.nCopies(3, "ab"));

List<String> all = new ArrayList<>();
Collections.addAll(all, "x", "y");
System.out.println(all);

List<String> w = new ArrayList<>(List.of("pear", "fig", "apple"));
w.sort(Collections.reverseOrder());
System.out.println(w);
Collections.fill(w, "-");
System.out.println(w);
```

```output
2
true
[ab, ab, ab]
[x, y]
[pear, fig, apple]
[-, -, -]
```

`frequency` counts matches using `equals`. `disjoint` is `true` when two collections share no element. `reverseOrder()` gives a comparator that sorts from high to low (here the words were already in reverse alphabetical order).

### The Arrays toolbox

Arrays have very little built in (a `length` field, `clone()`, and the basic `Object` methods), so the tools live in `Arrays`.

```java
int[] a = {5, 1, 4, 2, 3};
System.out.println(Arrays.toString(a));          // printing a directly shows [I@1b6d...
Arrays.sort(a);                                  System.out.println(Arrays.toString(a));
System.out.println(Arrays.binarySearch(a, 4));

int[] b = Arrays.copyOf(a, 7);                   System.out.println(Arrays.toString(b));
System.out.println(Arrays.toString(Arrays.copyOfRange(a, 1, 3)));  // from 1, up to 3

int[] c = new int[5];
Arrays.setAll(c, i -> i * i);                    System.out.println(Arrays.toString(c));
Arrays.fill(c, 7);                               System.out.println(Arrays.toString(c));

System.out.println(Arrays.mismatch(new int[]{1, 2, 3}, new int[]{1, 9, 3}));
System.out.println(Arrays.stream(a).sum());
```

```output
[5, 1, 4, 2, 3]
[1, 2, 3, 4, 5]
3
[1, 2, 3, 4, 5, 0, 0]
[2, 3]
[0, 1, 4, 9, 16]
[7, 7, 7, 7, 7]
1
15
```

`copyOf` with a bigger length pads with the default value (`0`, `false` or `null`). `mismatch` returns the first index where two arrays differ, or `-1` if they are equal.

There is also `Arrays.parallelSort`, which splits a very large array across CPU cores. For small arrays it simply sorts normally, so measure before assuming it helps.

### Wrappers: read-only and thread-safe

| Method | What you get |
|---|---|
| `Collections.unmodifiableList(x)` | read-only **view** of `x` |
| `List.copyOf(x)` | independent immutable **copy** |
| `Collections.synchronizedList(x)` | each single call is locked |
| `Collections.emptyList()` | shared immutable empty list |
| `Collections.singletonList(e)` | immutable list of one element |

In new code, `List.of()` and `List.of(e)` cover the last two, but the older names are everywhere in existing projects. There are matching versions for sets and maps.

### Big-O in five minutes

Big-O describes how the number of steps grows as the size `n` grows. It ignores constants and focuses on the shape.

| Big-O | Name | Example | Steps for n = 1,000,000 |
|---|---|---|---|
| O(1) | constant | `HashMap.get` | about 1 |
| O(log n) | logarithmic | binary search | about 20 |
| O(n) | linear | `ArrayList.contains` | 1,000,000 |
| O(n log n) | "linearithmic" | sorting | about 20,000,000 |
| O(n²) | quadratic | loop inside a loop | 1,000,000,000,000 |

You can see the "about 20" for yourself by counting comparisons:

```java
List<Integer> big = new ArrayList<>();
for (int i = 0; i < 1_000_000; i++) big.add(i);

int[] count = {0};
Comparator<Integer> counting = (x, y) -> { count[0]++; return x.compareTo(y); };
Collections.binarySearch(big, 999_999, counting);
System.out.println("binary search comparisons: " + count[0]);
```

```output
binary search comparisons: 20
```

Each comparison throws away half of what is left, like guessing a number between 1 and a million with "higher or lower".

**Amortized O(1)** deserves a word. `ArrayList.add` is usually instant, but when the internal array is full it must copy everything into an array about 1.5 times bigger. That copy is O(n), yet it happens so rarely that the *average* cost per `add` stays constant.

### The full cheat sheet

| Operation | `ArrayList` | `LinkedList` | `ArrayDeque` |
|---|---|---|---|
| get by index | O(1) | O(n) | no index |
| add at end | O(1) amortized | O(1) | O(1) amortized |
| add / remove at front | O(n) | O(1) | O(1) amortized |
| insert in the middle | O(n) | O(n) | not supported |
| `contains` | O(n) | O(n) | O(n) |

| Operation | `HashSet` / `HashMap` | `LinkedHash...` | `TreeSet` / `TreeMap` |
|---|---|---|---|
| add / put | O(1) average | O(1) average | O(log n) |
| contains / get | O(1) average | O(1) average | O(log n) |
| remove | O(1) average | O(1) average | O(log n) |
| iteration order | none promised | insertion order | sorted |

| Operation | `PriorityQueue` |
|---|---|
| `offer` / `poll` | O(log n) |
| `peek` | O(1) |
| `contains` / `remove(obj)` | O(n) |

Hash operations are only O(1) *on average*. With many colliding keys a `HashMap` bucket turns into a tree, which gives O(log n) for comparable keys (see the Map topic).

`Collections.sort` and `List.sort` are O(n log n). Sorting objects uses a **stable** merge sort variant (TimSort). Sorting primitive arrays uses a quicksort variant (Dual-Pivot Quicksort), where stability has no meaning because equal `int`s are indistinguishable.

### Choosing a structure

- Need order and access by position? `ArrayList`.
- Need "is it in there?" very often? `HashSet`.
- Need key to value? `HashMap`.
- Need things kept sorted, or "the next one bigger than x"? `TreeSet` / `TreeMap`.
- Need a queue or a stack? `ArrayDeque`.
- Need "always give me the smallest next"? `PriorityQueue`.

## Edge cases & gotchas

### `binarySearch` on an unsorted list gives nonsense

```java
List<Integer> u = List.of(9, 1, 8, 2, 7);
System.out.println(Collections.binarySearch(u, 9));   // 9 is at index 0!
```

```output
-6
```

No exception, just a wrong answer. Binary search *assumes* the data is sorted and throws away halves based on that. If you sorted with a comparator, you must pass the **same** comparator to `binarySearch`.

:::edge
Surprise: `binarySearch` never checks that the list is sorted. Checking would cost O(n) and defeat the purpose.
:::

### A negative result is not just "not found"

```java
List<Integer> s = new ArrayList<>(List.of(10, 20, 30, 40));
for (int key : new int[]{5, 25, 99}) {
    int i = Collections.binarySearch(s, key);
    System.out.println(key + " -> " + i + " (insert at " + (-i - 1) + ")");
}
int i = Collections.binarySearch(s, 25);
s.add(-i - 1, 25);
System.out.println(s);
```

```output
5 -> -1 (insert at 0)
25 -> -3 (insert at 2)
99 -> -5 (insert at 4)
[10, 20, 25, 30, 40]
```

A missing key returns `-(insertionPoint) - 1`. The extra `- 1` is there so that "insert at 0" is still negative. Test with `if (i < 0)`, never `if (i == -1)`. With duplicates, there is no promise *which* matching index you get: searching `2` in `{1, 2, 2, 2, 3}` returned `2` here, not the first one.

### `Collections.copy` does not grow the destination

```java
List<Integer> dst = new ArrayList<>(10);          // capacity 10, size 0
Collections.copy(dst, List.of(1, 2, 3));
```

```output
java.lang.IndexOutOfBoundsException: Source does not fit in dest
```

`copy` overwrites existing positions, so the destination's **size** (not capacity) must be at least the source's. If you just want a copy, write `new ArrayList<>(source)`.

### `nCopies` and `fill` repeat one reference

```java
List<List<String>> grid = Collections.nCopies(3, new ArrayList<>());
grid.get(0).add("X");
System.out.println(grid);

int[][] rows = new int[3][];
Arrays.fill(rows, new int[2]);
rows[0][0] = 1;
System.out.println(Arrays.deepToString(rows));
```

```output
[[X], [X], [X]]
[[1, 0], [1, 0], [1, 0]]
```

There is only **one** inner list and **one** inner array, seen three times. To get separate ones, create them in a loop, or use `Arrays.setAll(rows, i -> new int[2])`.

### `Arrays.asList` with a primitive array

```java
int[] prim = {1, 2, 3};
System.out.println(Arrays.asList(prim).size());
System.out.println(Arrays.asList(new Integer[]{1, 2, 3}).size());
System.out.println(Arrays.stream(prim).boxed().toList());
```

```output
1
3
[1, 2, 3]
```

Generics cannot hold primitives, so the whole `int[]` becomes the single element of a `List<int[]>`. Use `Arrays.stream(prim).boxed().toList()`.

Remember too that `asList` is a **view** of the array. Writes go both ways, and it cannot grow:

```java
String[] src = {"a", "b"};
List<String> view = Arrays.asList(src);
view.set(0, "z");    System.out.println(src[0]);   // z
src[1] = "q";        System.out.println(view);     // [z, q]
view.add("c");       // UnsupportedOperationException
```

### Printing and comparing arrays

```java
int[][] g = {{1, 2}, {3}};
System.out.println(new int[]{1, 2}.equals(new int[]{1, 2}));
System.out.println(Arrays.equals(g, new int[][]{{1, 2}, {3}}));
System.out.println(Arrays.deepEquals(g, new int[][]{{1, 2}, {3}}));
```

```output
false
false
true
```

An array's own `equals` compares identity. `Arrays.equals` compares one level deep, so for nested arrays it still compares the inner arrays by identity. Use `deepEquals`, `deepToString` and `deepHashCode` for nested arrays.

### Empty input to `min` and `max`

```java
Collections.max(List.<Integer>of());
```

```output
java.util.NoSuchElementException
```

There is no sensible maximum of nothing. Check `isEmpty()` first, or use `list.stream().max(...)`, which returns an `Optional`.

### A read-only view still changes, and is only one level deep

```java
List<String> real = new ArrayList<>(List.of("a"));
List<String> view = Collections.unmodifiableList(real);
List<String> copy = List.copyOf(real);
real.add("b");
System.out.println(view + " " + copy);

List<List<String>> deep = List.of(new ArrayList<>(List.of("a")));
deep.get(0).add("b");
System.out.println(deep);
```

```output
[a, b] [a]
[[a, b]]
```

The view blocks writes *through itself* only. And even `List.of` only freezes the list, not the objects inside it. To hand out data safely, copy it (`List.copyOf`) and make the elements immutable, for example records.

### `synchronizedList` does not protect your loops

```java
List<Integer> sy = Collections.synchronizedList(new ArrayList<>(List.of(1, 2, 3)));
for (Integer x : sy) {
    sy.add(x);
}
```

```output
java.util.ConcurrentModificationException
```

Each *single call* is locked, but a loop is many calls. With several threads you must hold the lock yourself for the whole iteration: `synchronized (sy) { for (...) ... }`. The same applies to "check then act", such as `if (!sy.contains(x)) sy.add(x);`. The concurrent collections topic shows better options.

### `subList` is a window, not a copy

```java
List<Integer> m = new ArrayList<>(List.of(0, 1, 2, 3, 4, 5));
List<Integer> sub = m.subList(1, 4);
sub.set(0, 100);   System.out.println(m);
sub.clear();       System.out.println(m);

List<Integer> sub2 = m.subList(0, 2);
m.add(6);                                 // structural change to the parent
System.out.println(sub2);
```

```output
[0, 100, 2, 3, 4, 5]
[0, 4, 5]
java.util.ConcurrentModificationException
```

Changes through the window reach the parent (`m.subList(a, b).clear()` is a neat way to delete a range). But if the parent grows or shrinks directly, the old window is broken. For an independent piece, use `new ArrayList<>(m.subList(a, b))`.

### `remove(1)` versus `remove(Integer.valueOf(1))`

```java
List<Integer> rm = new ArrayList<>(List.of(10, 20, 30));
rm.remove(1);                        System.out.println(rm);
rm.remove(Integer.valueOf(10));      System.out.println(rm);
```

```output
[10, 30]
[30]
```

On a `List<Integer>`, an `int` argument means **index** and an `Integer` argument means **value**. This is overloading (see the Methods topic) and it catches nearly everyone once.

### Hidden O(n²)

```java
for (Key k : keys) {
    if (lookup.contains(k)) { ... }    // lookup is a List: scans from the start each time
}
```

With 10,000 keys, all present in `lookup` as equal but separate objects, counting the calls to `equals` gives:

```output
list equals calls: 50005000
set equals calls: 10000
```

Fifty million against ten thousand, just by changing `lookup` from a `List` to a `HashSet`. The same trap hides in `list1.removeAll(list2)`, which calls `list2.contains` for every element: pass a set instead.

:::interview
"How would you find the common elements of two large lists?" Put one into a `HashSet` (O(n)), then scan the other (O(m)). Total O(n + m), instead of O(n × m) with nested loops.
:::

### `null` and the utilities

```java
List.of(1).contains(null);                                  // NullPointerException
new ArrayList<>(List.of(1)).contains(null);                 // false
Collections.sort(new ArrayList<>(Arrays.asList("b", null))); // NullPointerException

List<String> nl = new ArrayList<>(Arrays.asList("b", null, "a"));
nl.sort(Comparator.nullsLast(Comparator.naturalOrder()));
System.out.println(nl);                                     // [a, b, null]
```

Immutable lists from `List.of` reject `null` even in *queries*. Natural ordering cannot compare `null`, so say where nulls should go with `nullsFirst` or `nullsLast`.

## Recap

- `Collections` and `Arrays` cover sorting, searching, copying, filling and wrapping. Use them before writing a loop.
- `binarySearch` needs sorted data with the same ordering. A negative result encodes where the value would be inserted.
- `asList`, `subList` and `unmodifiable*` are **views**. `List.copyOf` and `new ArrayList<>(x)` make real copies.
- `nCopies` and `fill` repeat one reference. Nested arrays need the `deep*` methods.
- O(1) < O(log n) < O(n) < O(n log n) < O(n²). Pick the structure that makes your most frequent operation cheap.
- `contains` inside a loop over a list is the classic slow code. Switch to a `HashSet`.
- Synchronized wrappers lock single calls only, not loops or check-then-act.

## Check yourself

:::qa `Collections.binarySearch(List.of(2, 4, 6), 5)` returns what?
`-3`. The value `5` would be inserted at index 2, and the result is `-(2) - 1`.
:::

:::qa What is the size of `Arrays.asList(new int[]{1, 2, 3})`?
`1`. The list contains a single element, the `int[]` itself. With an `Integer[]` it would be 3.
:::

:::qa You call `contains` on a list of 100,000 items inside a loop that runs 100,000 times. What is the complexity, and how do you fix it?
O(n²), up to 10 billion comparisons. Copy the list into a `HashSet` once (O(n)) and check the set, giving O(n) overall.
:::

:::qa What does this print? `var a = new ArrayList<>(List.of(1)); var v = Collections.unmodifiableList(a); a.add(2); System.out.println(v);`
`[1, 2]`. The unmodifiable list is a view of `a`, so changes made to `a` show through. Use `List.copyOf(a)` for a snapshot.
:::
