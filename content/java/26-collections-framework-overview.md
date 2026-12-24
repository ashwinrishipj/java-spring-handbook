---
title: Collections Framework Overview
summary: The family tree of List, Set, Queue and Map: why arrays are not enough, which interface to pick, and the traps shared by all of them.
level: beginner
---

## Why do we need this?

Arrays are the first container you learn, and they hurt quickly:

```java
// ❌ bad: arrays for everything
String[] names = new String[3];
names[0] = "Asha"; names[1] = "Ben"; names[2] = "Chen";
names[3] = "Dev";          // 💥 ArrayIndexOutOfBoundsException: Index 3 out of bounds for length 3
```

An array has a **fixed size** decided at creation. Want to add a fourth name? You must create a bigger array and copy everything yourself. Want to remove the second name? Shift everything left by hand. Want to know if "Chen" is in there? Write a loop. Want each name only once? Write more loops. Want to look up a phone number by name? Two parallel arrays and more loops.

Every program needs these things (grow, shrink, search, de-duplicate, look up by key, process in order), so Java ships a ready-made toolbox: the **Collections Framework**. It is a set of **interfaces** (what you can do) and **classes** (how it is done), all in `java.util`. Each one is already tested and tuned by experts.

:::why
Arrays are fixed-size and dumb. The Collections Framework gives you growable, searchable, de-duplicating, sorted and key-based containers so you stop re-writing loops and focus on your real problem.
:::

## The idea in plain words

Think of different ways to keep things:

- A **shopping list**: ordered, can contain duplicates ("milk" twice). That is a `List`.
- A **stamp collection album**: every stamp appears once; order does not matter. That is a `Set`.
- A **queue at the bank**: first come, first served. That is a `Queue`. (A `Deque` is a queue you can enter and leave from both ends, like a stack of plates when used one-sided.)
- A **phone book**: you look up a *name* to get a *number*. That is a `Map`.

The framework gives each idea an **interface**, then several **implementations** with different speed and memory trade-offs. You pick the interface by *what you need to do*, then the implementation by *how fast it needs to be*.

```text
                    Iterable<E>                     Map<K,V>   (a separate tree!)
                        |                           /    |     \
                  Collection<E>                HashMap  LinkedHashMap  TreeMap
          ______________|______________           |                        |
         |              |              |      (ConcurrentHashMap)    SortedMap > NavigableMap
       List<E>        Set<E>        Queue<E>
      /   |   \       /    \          |     \
ArrayList LinkedList HashSet  SortedSet  PriorityQueue  Deque<E>
 Vector            LinkedHashSet  |                      /     \
                              NavigableSet        ArrayDeque  LinkedList
                                  |
                               TreeSet
```

`LinkedList` appears twice because it implements both `List` and `Deque`.

## How it works

### The main interfaces

| Interface | Main promise | Duplicates? | Order |
|---|---|---|---|
| `List<E>` | indexed sequence | yes | the order you insert |
| `Set<E>` | no duplicates | no | depends on implementation |
| `Queue<E>` | take from the front | yes | FIFO, or by priority |
| `Deque<E>` | add/remove at both ends | yes | both ends |
| `Map<K,V>` | key to value | keys unique, values can repeat | depends on implementation |

### Methods every `Collection` has

```java
Collection<String> c = new ArrayList<>();
c.add("a");               // true if the collection changed
c.addAll(List.of("b","c"));
c.contains("b");          // true
c.remove("a");            // removes first match (true if something was removed)
c.size();                 // 2   (note: size() for collections)
c.isEmpty();              // false
c.removeIf(s -> s.equals("c"));
c.clear();
c.toArray(new String[0]); // to a real array
c.stream();               // for the Streams topic
```

### Iterable and the for-each loop

`Collection` extends `Iterable<E>`, which has just one real method: `iterator()`. The for-each loop is sugar over it. This is why you can write `for (String s : list)` for *any* collection, and also for your own classes (see the Comparable/Comparator/Iterator topic).

```java
Iterable<Integer> it = List.of(1, 2, 3);
it.forEach(x -> System.out.print(x + " "));
```

```output
1 2 3 
```

`Map` is *not* iterable directly. You iterate over `map.keySet()`, `map.values()` or `map.entrySet()`.

### Pick the right interface: decision table

| I need to... | Use |
|---|---|
| keep items in order, access by index, allow repeats | `List` (`ArrayList`) |
| keep each item once, fast "is it there?" | `Set` (`HashSet`) |
| keep each item once and in insertion order | `LinkedHashSet` |
| keep each item once and always sorted | `TreeSet` |
| look up a value by key | `Map` (`HashMap`) |
| look up by key, keep sorted by key | `TreeMap` |
| process things first-in-first-out | `Queue` / `Deque` (`ArrayDeque`) |
| use as a stack (LIFO) | `Deque` (`ArrayDeque`) |
| always process the "smallest/most urgent" next | `PriorityQueue` |
| enum keys | `EnumMap` / `EnumSet` |

### Common implementations at a glance

| Class | Backed by | Ordered? | Allows null? |
|---|---|---|---|
| `ArrayList` | resizable array | insertion | yes |
| `LinkedList` | doubly linked nodes | insertion | yes |
| `HashSet` | `HashMap` | no guarantee | one `null` |
| `LinkedHashSet` | hash table + linked list | insertion | one `null` |
| `TreeSet` | red-black tree | sorted | no (NPE) |
| `HashMap` | hash table | no guarantee | one `null` key, null values |
| `LinkedHashMap` | hash table + linked list | insertion (or access) | yes |
| `TreeMap` | red-black tree | sorted by key | no `null` key |
| `ArrayDeque` | circular array | FIFO/LIFO | **no** |
| `PriorityQueue` | binary heap | by priority (only `poll`) | **no** |

### Collection vs Collections

Easy to mix up, and a classic interview question:

- `Collection` (singular) is an **interface**: the root of `List`, `Set`, `Queue`.
- `Collections` (plural) is a **utility class** full of static helpers: `sort`, `reverse`, `max`, `unmodifiableList`... (see the Collections Utilities topic).

### Mutable, unmodifiable and immutable

| Kind | How you get it | Can you change it? |
|---|---|---|
| Mutable | `new ArrayList<>()` | yes |
| Fixed-size | `Arrays.asList(...)` | `set` yes; `add`/`remove` no |
| Unmodifiable **view** | `Collections.unmodifiableList(x)` | not through the view, **but** changes to `x` show through |
| Immutable | `List.of(...)`, `List.copyOf(x)` | no, ever |

### Fail-fast iterators

Most collection iterators remember how many structural changes (add/remove) the collection had when they started. If the collection is changed behind the iterator's back, the next step throws `ConcurrentModificationException`. It is a smoke alarm, not a lock: it tells you about a bug, it does not make the code safe. More in edge case 5.

### Java 21: sequenced collections

Java 21 added `SequencedCollection`, `SequencedSet` and `SequencedMap`: any collection with a defined first and last element (`List`, `Deque`, `LinkedHashSet`, `TreeSet`, `LinkedHashMap`...) now has `getFirst()`, `getLast()`, `addFirst()`, `addLast()`, `removeFirst()`, `removeLast()` and `reversed()`.

```java
List<Integer> sl = new ArrayList<>(List.of(1, 2, 3));
System.out.println(sl.getFirst() + " " + sl.getLast() + " " + sl.reversed());
sl.addFirst(0);
System.out.println(sl);
LinkedHashSet<String> lh = new LinkedHashSet<>(List.of("a", "b", "c"));
System.out.println(lh.reversed() + " " + lh.getFirst());
```

```output
1 3 [3, 2, 1]
[0, 1, 2, 3]
[c, b, a] a
```

Before Java 21, the last element of a list was `list.get(list.size() - 1)`. `reversed()` returns a **view**, not a copy.

### Quick Big-O cheat sheet

(The next topics explain each one; the full table is in the Utilities topic.)

| Operation | `ArrayList` | `LinkedList` | `HashSet`/`HashMap` | `TreeSet`/`TreeMap` |
|---|---|---|---|---|
| add at end | O(1) amortized | O(1) | O(1) avg | O(log n) |
| get by index | O(1) | O(n) | n/a | n/a |
| contains / get by key | O(n) | O(n) | O(1) avg | O(log n) |
| remove (by value) | O(n) | O(n) | O(1) avg | O(log n) |

### Program to the interface

```java
// ✅ good: the variable type is the interface
List<String> names = new ArrayList<>();
// ❌ less flexible: tied to one implementation
ArrayList<String> names2 = new ArrayList<>();
```

If you later discover that a `LinkedList` or an immutable list suits you better, only the right-hand side changes. Method parameters and return types should almost always be the interface too (`List<User> findAll()`). Spring Data and most libraries follow this rule.

## Edge cases & gotchas

### 1. `Map` is not a `Collection`

```java
Map<String,Integer> m = new HashMap<>();
System.out.println(((Object) m) instanceof Collection);
```

```output
false
```

`Collection` is about single elements; a `Map` holds pairs, so it has its own tree. You cannot pass a `Map` where a `Collection` is expected. Use `map.keySet()`, `map.values()` (a `Collection`) or `map.entrySet()`.

### 2. `Arrays.asList` is fixed-size; `List.of` is immutable

```java
List<String> fixed = Arrays.asList("a", "b", "c");
fixed.set(0, "A");           // ok -> [A, b, c]
fixed.add("d");              // 💥 UnsupportedOperationException
List.of("a", "b").add("c");  // 💥 UnsupportedOperationException
```

```output
[A, b, c]
asList add -> UnsupportedOperationException
List.of add -> UnsupportedOperationException
```

`Arrays.asList` is a thin wrapper around the array: you may overwrite elements (and that writes through to the array), but the size cannot change. `List.of` is truly immutable, including `set`, `sort` and `Collections.sort`. **Fix:** need a growable list? `new ArrayList<>(List.of(...))`.

:::warn
`UnsupportedOperationException` is the collections' way of saying "this method exists on the interface but this particular object refuses it". The code compiles fine, so you only find out at runtime.
:::

### 3. `List.of` and friends reject `null`

```java
List.of("a", null);          // 💥 NullPointerException
List.of("a","b").contains(null);   // 💥 NullPointerException too!
```

```output
List.of null -> NullPointerException
List.of contains(null) -> NullPointerException
```

The immutable factories (`List.of`, `Set.of`, `Map.of`, `List.copyOf`) treat `null` as a bug. Even asking `contains(null)` throws. `Arrays.asList("a", null)` and `ArrayList` accept nulls.

### 4. Unmodifiable *view* vs immutable *copy*

```java
List<String> src = new ArrayList<>(List.of("x", "y"));
List<String> view = Collections.unmodifiableList(src);
List<String> copy = List.copyOf(src);
src.add("z");
System.out.println("view=" + view + " copy=" + copy);
view.add("q");     // 💥 UnsupportedOperationException
```

```output
view=[x, y, z] copy=[x, y]
view add -> UnsupportedOperationException
```

The view is a read-only **window** onto `src`; whoever holds `src` can still change what you see. The copy is a **snapshot**. When a class returns an internal list to callers, return `List.copyOf(items)` (or an unmodifiable view if you want live data) so outsiders cannot corrupt your state.

### 5. `ConcurrentModificationException` while looping

```java
List<Integer> nums = new ArrayList<>(List.of(1, 2, 3, 4));
for (Integer n : nums) {
    if (n == 2) nums.remove(n);   // 💥 ConcurrentModificationException on the next step
}
```

```output
CME -> ConcurrentModificationException
after CME [1, 3, 4]
```

The for-each loop uses an iterator behind the scenes. Calling `nums.remove` directly changes the list without telling that iterator, so the next `next()` notices and complains. **Three correct fixes:**

```java
// 1. iterator.remove()
for (Iterator<Integer> it = n2.iterator(); it.hasNext();)
    if (it.next() % 2 == 0) it.remove();      // [1, 3]
// 2. removeIf (shortest)
n3.removeIf(n -> n % 2 == 0);                 // [1, 3]
// 3. collect what to keep with a stream, or loop over a copy
```

:::edge Surprise: sometimes there is NO exception
If you remove the **second-to-last** element inside for-each, the loop simply ends silently, because `hasNext()` is checked before the modification check. With `[1,2,3]` and `if (n == 2) list.remove(n)`, you get `[1, 3]` and no error. The bug is there either way; fail-fast is "best effort", never a guarantee.
:::

The same exception appears for maps (`for (String k : map.keySet()) map.put(k + "x", 1);`) and it can also happen in a single thread. It has nothing to do with threads by itself.

### 6. `contains` on a list is O(n)

```output
// 100,000 elements; 20,000 lookups of the LAST items
list contains ms=1273 set contains ms=1
```

(Real run on one machine; yours will differ, but the gap will be huge.) `ArrayList.contains` walks the list comparing with `equals`. `HashSet.contains` jumps straight to the right bucket. If you call `contains` inside a loop over a big list, switch the lookup structure to a `Set`.

### 7. Iteration order differs between sets

```output
// same four fruits: banana, apple, cherry, date
HashSet:        [banana, date, apple, cherry]
LinkedHashSet:  [banana, apple, cherry, date]
TreeSet:        [apple, banana, cherry, date]
```

`HashSet` order depends on hash codes and table size: no promise, and it can change between Java versions. `LinkedHashSet` gives insertion order. `TreeSet` gives sorted order. Never write code that depends on `HashSet`/`HashMap` order.

### 8. Which collections allow `null`?

| Collection | `null` allowed? |
|---|---|
| `ArrayList`, `LinkedList` | yes, many |
| `HashSet`, `LinkedHashSet` | yes, one |
| `TreeSet` | no: `NullPointerException` |
| `HashMap`, `LinkedHashMap` | one `null` key, any null values |
| `TreeMap` | no `null` key (null values ok) |
| `Hashtable`, `ConcurrentHashMap` | no `null` keys or values |
| `ArrayDeque`, `PriorityQueue` | no |
| `List.of`, `Set.of`, `Map.of` | no |

Real outputs from one run:

```output
TreeSet null -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because "k1" is null
HashSet null ok [null]
ArrayDeque null -> NullPointerException
PQ null -> NullPointerException
TreeMap null key -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because "k1" is null
Hashtable null -> NullPointerException
ConcurrentHashMap null -> NullPointerException
```

The thread-safe and queue classes reject null because `null` is used as a "nothing here" signal (`poll()` returns `null` when empty), and in a concurrent map `get` returning `null` must clearly mean "absent".

### 9. `size()`, `length` and `length()`

| Thing | How to get its size |
|---|---|
| array | `arr.length` (a field, no parentheses) |
| `String` | `s.length()` (a method) |
| `Collection` / `Map` | `c.size()` |

```java
String[] arr = {"a", "b"};
System.out.println(arr.length + " " + "abc".length() + " " + List.of(1).size());
```

```output
2 3 1
```

Mixing them up is a compile error, but one every beginner hits daily.

### 10. A `List` never equals a `Set`

```java
System.out.println(List.of(1, 2).equals(Set.of(1, 2)));                  // false
System.out.println(new ArrayList<>(List.of(1,2)).equals(Arrays.asList(1,2))); // true
System.out.println(new HashSet<>(List.of(1,2)).equals(new TreeSet<>(List.of(2,1)))); // true
```

```output
false true true
```

`equals` is defined per *interface*: two lists are equal if they have the same elements in the same order (any `List` implementation); two sets are equal if they contain the same elements (any `Set` implementation). A list is never equal to a set, even with the same elements.

### 11. Asking an empty collection for its first element

```java
new ArrayList<String>().getFirst();   // 💥 NoSuchElementException (Java 21)
new ArrayList<String>().get(0);       // 💥 IndexOutOfBoundsException
```

Check `isEmpty()` first, or use an API that returns a "nothing" value (`Queue.poll()`, streams' `findFirst()` returning an `Optional`).

### 12. Sorting immutables

`List.of(3, 1, 2).sort(null)` throws `UnsupportedOperationException` even though the list is "just being sorted". Copy first: `new ArrayList<>(List.of(3,1,2))`.

:::tip
A good default: `ArrayList` for lists, `HashMap` for maps, `HashSet` for sets, `ArrayDeque` for queues and stacks. Change only when you can name the reason (order, sorting, thread safety).
:::

## Recap

- Arrays are fixed-size; collections grow, shrink, search and de-duplicate for you.
- Four families: **List** (ordered, repeats), **Set** (unique), **Queue/Deque** (processing order), **Map** (key to value, *not* a `Collection`).
- Declare variables with the interface (`List<String>`), create with the class (`new ArrayList<>()`).
- `Arrays.asList` is fixed-size, `List.of` is immutable and rejects `null`, `Collections.unmodifiableX` is a live read-only view, `copyOf` is a snapshot.
- Never modify a collection inside for-each: use `Iterator.remove()` or `removeIf`, or you get `ConcurrentModificationException` (or worse, silent misbehaviour).
- Order and null rules differ per class: `HashSet` (none), `LinkedHashSet` (insertion), `TreeSet` (sorted, no null).
- Java 21 adds `getFirst()`, `getLast()` and `reversed()` to ordered collections.

## Check yourself

:::qa Why does `Arrays.asList("a","b").add("c")` fail, and how would you fix it?
`Arrays.asList` returns a fixed-size list backed by the array, so `add` throws `UnsupportedOperationException`. Wrap it: `new ArrayList<>(Arrays.asList("a","b"))`, then `add` works.
:::

:::qa What is the difference between `Collections.unmodifiableList(src)` and `List.copyOf(src)`?
`unmodifiableList` is a read-only view: if `src` changes later, the view shows the changes. `copyOf` makes an independent immutable snapshot (and rejects null elements). Neither lets you modify through the returned object.
:::

:::qa What happens? `List<Integer> l = new ArrayList<>(List.of(1,2,3,4)); for (Integer n : l) if (n == 2) l.remove(n);`
`ConcurrentModificationException` on the next iteration, because the list was structurally modified outside the iterator. Fix with `l.removeIf(n -> n == 2)` or an explicit `Iterator.remove()`.
:::

:::qa Is `Map` a `Collection`? How do you loop over one?
No, it is a separate hierarchy (key-value pairs). Loop over `map.entrySet()` for key and value, `map.keySet()` for keys or `map.values()` for values.
:::

:::qa Which of `TreeSet`, `HashSet`, `ArrayDeque` accept `null`, and why do some refuse?
Only `HashSet` accepts `null`. `TreeSet` must compare elements (null has no `compareTo`), and `ArrayDeque` uses `null` internally as the "empty" signal (`poll()` returns `null` when empty).
:::
