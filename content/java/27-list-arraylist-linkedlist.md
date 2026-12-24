---
title: List, ArrayList & LinkedList
summary: The ordered, index-based collection: how ArrayList and LinkedList really work inside, and the many traps of removing, slicing and sorting lists.
level: beginner
---

## Why do we need this?

Most real data is a **sequence**: the items in a shopping cart, the rows returned from a database, the lines of a file, the steps of a recipe. Order matters, duplicates are fine, and you want to say "give me the third one".

With a plain array you have to decide the size up front and do your own shifting:

```java
// ❌ bad: manual array "list"
String[] cart = new String[2];
cart[0] = "milk"; cart[1] = "eggs";
// cart is full. Add "bread"? Allocate a new array, copy, assign. Remove "milk"? Shift by hand.
```

A `List` is an array with brains. It grows when you add, closes the gap when you remove, and can answer `contains`, `indexOf`, `sort`, `subList`... for you. The interface (`List<E>`) is the *promise*; `ArrayList` and `LinkedList` are two different *ways to keep it*, with different strengths. Choosing between them (and knowing the traps of each) is one of the most common practical questions in Java.

:::why
A `List` is a resizable, ordered, index-based container that allows duplicates. `ArrayList` is the right default; `LinkedList` exists for special cases and is slower than people expect.
:::

## The idea in plain words

Two ways to store a row of items:

- **ArrayList = a row of numbered lockers.** Locker 7 is found instantly by arithmetic. Adding at the end is quick. Inserting in the middle means shoving every later item one locker to the right.
- **LinkedList = a treasure hunt.** Each item holds a note saying where the *next* (and *previous*) item is. Inserting between two notes is just rewriting two notes. But to find item number 7 you must follow notes from the start, one by one.

```text
ArrayList (one block of memory)       LinkedList (nodes scattered in memory)
index:  0   1   2   3                  null <- [A] <-> [B] <-> [C] -> null
      +---+---+---+---+---+---+         head                   tail
      | A | B | C | D |   |   |  <- spare room (capacity > size)
      +---+---+---+---+---+---+
```

In practice the lockers win almost every time. Modern CPUs love data stored side by side (it is read in chunks called cache lines), and the treasure-hunt style makes the CPU chase pointers all over memory.

## How it works

### The `List` contract

A `List` keeps **insertion order**, allows **duplicates and nulls** (in most implementations), and lets you use **indexes starting at 0**.

```java
List<String> list = new ArrayList<>();
list.add("a");            // append
list.add(0, "z");         // insert at index 0 -> [z, a]
list.set(1, "b");         // replace -> [z, b]
list.get(0);              // "z"
list.remove(0);           // remove by INDEX -> [b]
list.remove("b");         // remove by OBJECT -> []
list.indexOf("b");        // -1 when missing
list.size();
```

### ArrayList internals

An `ArrayList` wraps a plain `Object[]` array plus a `size` counter. The array length is the **capacity**, which is bigger than the size when there is spare room.

- `new ArrayList<>()` starts with an **empty** array (capacity 0).
- The **first `add`** allocates capacity **10**.
- When it is full, it allocates a new array about **1.5 times** bigger (`old + old/2`) and copies everything over.

I checked this with reflection on JDK 21 (`--add-opens java.base/java.util=ALL-UNNAMED`):

```output
new: size=0 capacity=0
size=1 capacity=10
size=11 capacity=15
size=16 capacity=22
size=23 capacity=33
size=34 capacity=49
after ensureCapacity(100): 100
after trimToSize: 40 size=40
```

So adding at the end is **amortized O(1)**: most adds are cheap, and an occasional add pays for a copy. Two helpers:

- `ensureCapacity(n)`: reserve room up front if you know you will add many elements (avoids repeated copying).
- `trimToSize()`: shrink the array to exactly `size` to save memory once the list stops growing.

### LinkedList internals

`LinkedList` is a chain of `Node` objects, each with `item`, `next` and `prev`. It keeps `first` and `last` pointers. It implements **both `List` and `Deque`**, so it has `addFirst`, `addLast`, `removeFirst`, `peekFirst`, `push`, `pop`... (the Queue topic covers those).

```java
LinkedList<Integer> ll = new LinkedList<>(List.of(1, 2, 3));
ll.addFirst(0);       // [0, 1, 2, 3]  O(1)
ll.addLast(4);        // [0, 1, 2, 3, 4]  O(1)
ll.removeFirst();     // [1, 2, 3, 4]  O(1)
```

Each element costs an extra node object (header + two references), so a `LinkedList` uses a lot more memory than an `ArrayList`.

### ArrayList vs LinkedList

| Operation | `ArrayList` | `LinkedList` |
|---|---|---|
| `get(i)` / `set(i, x)` | O(1) | **O(n)** (walks the chain) |
| `add(x)` at end | O(1) amortized | O(1) |
| `add(0, x)` / `addFirst` | O(n) (shifts all) | O(1) |
| `add(i, x)` in the middle | O(n) | O(n) to *find* i, then O(1) to link |
| `remove(i)` | O(n) (shift) | O(n) to find |
| `remove` via iterator at current position | O(n) | O(1) |
| `contains` / `indexOf` | O(n) | O(n) |
| memory per element | one reference | node + 2 references |
| cache friendliness | excellent | poor |

Textbooks say "LinkedList is great for insertions". In practice, finding the position costs O(n) anyway, and each step is a cache miss. Here are real numbers from one run:

```output
ArrayList get loop ms=1  LinkedList get loop ms=1183      (50,000 get(i) calls)
add(0) x100k ArrayList ms=529 LinkedList ms=7             (insert at front)
append x1M ArrayList ms=34 LinkedList ms=82               (add at end)
```

`LinkedList` only wins when you repeatedly add/remove at the **ends** (front, back), and for that, `ArrayDeque` is usually even better. **Default to `ArrayList`.**

### Legacy and special lists

- `Vector` and `Stack`: old, every method is `synchronized` (slow, and the locking rarely gives the safety you want). Avoid. For a stack, use `ArrayDeque`.
- `CopyOnWriteArrayList` (preview): every write copies the whole array, and iterators work on a snapshot. Safe to iterate while others modify, good for read-heavy lists (listeners, config). Covered in the concurrency topics.
- `List.of(...)`: immutable, no nulls. `Arrays.asList(...)`: fixed-size, write-through to the array. `List.copyOf(c)`: immutable snapshot. `Collections.emptyList()`: a shared immutable empty list.

### Everyday operations

```java
List<String> names = new ArrayList<>(List.of("pear", "Apple", "fig", "banana", "cherry", "Zebra"));

names.sort(null);                        // natural order (null means "use compareTo")
System.out.println(names);
names.sort(String.CASE_INSENSITIVE_ORDER);
System.out.println(names);

names.replaceAll(String::toUpperCase);   // change every element
names.removeIf(s -> s.length() > 5);     // remove by condition

for (String s : names) { }               // read-only loop
for (int i = 0; i < names.size(); i++) { } // when you need the index
ListIterator<String> it = names.listIterator(); // can go back, add, set

String[] array = names.toArray(new String[0]);  // list -> array
List<String> part = names.subList(0, 2);        // a view of items 0 and 1
```

```output
[Apple, Zebra, banana, cherry, fig, pear]
[Apple, banana, cherry, fig, pear, Zebra]
```

Natural `String` order puts all capitals before lowercase (it compares character codes), which is why `Zebra` comes before `banana`. Searching a **sorted** list: `Collections.binarySearch(list, key)`.

## Edge cases & gotchas

### 1. `remove(int)` vs `remove(Object)` on `List<Integer>`

```java
List<Integer> l = new ArrayList<>(List.of(10, 20, 30, 1, 2));
l.remove(1);                    // which one?
System.out.println(l);
l.remove(Integer.valueOf(1));
System.out.println(l);
```

```output
remove(1) index  -> [10, 30, 1, 2]
remove(Integer.valueOf(1)) -> [10, 30, 2]
```

`remove(1)` with a plain `int` picks `remove(int index)`, so it deleted the **second element (20)**, not the value 1. To remove by value use `remove(Integer.valueOf(1))` or `remove((Integer) 1)`.

:::edge Surprise: it compiles either way
Both overloads exist on `List<Integer>`; the compiler picks the exact-match `int` version. No warning. This bug ships to production surprisingly often.
:::

### 2. Removing inside a for-each loop

```java
for (Integer n : nums) if (n == 2) nums.remove(n);   // 💥 ConcurrentModificationException
```

The list's structure changed behind the iterator's back. **Three right ways:**

```java
nums.removeIf(n -> n == 2);                                   // 1. best
for (Iterator<Integer> it = nums.iterator(); it.hasNext();)  // 2. iterator
    if (it.next() == 2) it.remove();
List<Integer> kept = nums.stream().filter(n -> n != 2).toList(); // 3. build a new list
```

Beware: removing the **second-to-last** element in a for-each does *not* throw; the loop just quits early. The bug still exists, so never rely on that.

### 3. Removing in an index loop skips elements

```java
List<String> w = new ArrayList<>(List.of("a", "b", "b", "c"));
for (int i = 0; i < w.size(); i++)
    if (w.get(i).equals("b")) w.remove(i);
System.out.println(w);
```

```output
skip [a, b, c]
```

After removing index 1, the second "b" slides into index 1, but `i` moves on to 2 and never looks at it. **Fix:** loop **backwards** (`for (int i = w.size() - 1; i >= 0; i--)` gives `[a, c]`), or use `removeIf`.

### 4. `subList` is a view, not a copy

```java
List<Integer> base = new ArrayList<>(List.of(1, 2, 3, 4, 5));
List<Integer> sub = base.subList(1, 4);   // elements at index 1,2,3
sub.set(0, 99);
System.out.println(base + " sub=" + sub);
sub.clear();                              // clears that range IN base
System.out.println(base);
```

```output
[1, 99, 3, 4, 5] sub=[99, 3, 4]
[1, 5]
```

Writes through the view change the parent (handy: `list.subList(5, 10).clear()` deletes a range). But if you change the **parent's size** (add/remove) and then touch the old view, you get `ConcurrentModificationException`:

```java
List<Integer> sub2 = base.subList(0, 2);
base.add(100);
System.out.println(sub2);   // 💥 ConcurrentModificationException
```

**Fix:** if you want an independent slice, copy it: `new ArrayList<>(base.subList(0, 2))`. The end index is exclusive. `subList(2, 1)` throws `IllegalArgumentException`.

### 5. `Arrays.asList`: write-through and fixed size

```java
String[] arr = {"x", "y", "z"};
List<String> v = Arrays.asList(arr);
v.set(0, "CHANGED");
System.out.println(Arrays.toString(arr));
arr[1] = "ALSO";
System.out.println(v);
v.add("w");   // 💥 UnsupportedOperationException
```

```output
[CHANGED, y, z]
[CHANGED, ALSO, z]
```

The list *is* the array in disguise: change one and the other changes. You can `set` and `sort`, but never add or remove. Also, `Arrays.asList` on a **primitive** array gives a list with **one** element (the whole array):

```java
int[] prim = {1, 2, 3};
System.out.println(Arrays.asList(prim).size() + " " + Arrays.asList(1, 2, 3).size());
```

```output
1 3
```

`prim` is an `int[]`, which is a single object, so you get `List<int[]>`. Use `Integer[]`, or `IntStream.of(prim).boxed().toList()`.

### 6. `List.of` is immutable and null-hostile

`List.of(1, 2).add(3)` and `.set(...)` and `.sort(null)` throw `UnsupportedOperationException`. `List.of("a", null)` throws `NullPointerException`, and so does `List.of("a").contains(null)`. If you need to build a modifiable copy: `new ArrayList<>(List.of(...))`.

`List.copyOf(c)` returns the *same instance* if `c` is already an immutable list from `List.of`: `List.copyOf(im) == im` is `true`.

### 7. Index errors: `add(index)` and `set(index)` beyond size

```java
new ArrayList<>(List.of(1, 2)).add(5, 9);    // 💥 IndexOutOfBoundsException: Index: 5, Size: 2
List<Integer> x = new ArrayList<>(List.of(1, 2)); x.add(2, 9);  // ok: index == size appends
```

```output
add(5) -> IndexOutOfBoundsException: Index: 5, Size: 2
[1, 2, 9]
```

Valid indexes for `add(i, e)` are `0..size` (inclusive of size), but for `get/set/remove` only `0..size-1`.

### 8. Capacity is not size

```java
List<Integer> cap = new ArrayList<>(10);   // capacity 10, size 0!
System.out.println("size=" + cap.size());
cap.set(5, 1);     // 💥 IndexOutOfBoundsException: Index 5 out of bounds for length 0
```

```output
size=0
set on empty cap -> IndexOutOfBoundsException: Index 5 out of bounds for length 0
```

The constructor argument only reserves storage. The list is still empty. To pre-fill use `new ArrayList<>(Collections.nCopies(10, 0))`. A negative capacity gives `IllegalArgumentException: Illegal Capacity: -1`.

### 9. `contains`, `indexOf`, `remove(Object)` use `equals`

```java
record P(String n) {}            // records generate equals/hashCode
class Q { String n; Q(String n) { this.n = n; } }   // no equals -> identity

new ArrayList<>(List.of(new P("a"))).contains(new P("a"))   // true
new ArrayList<>(List.of(new Q("a"))).contains(new Q("a"))   // false
```

```output
true false
```

Your own classes must override `equals` (and `hashCode`) for these searches to work by value. All of them are O(n).

### 10. Sorting: stability, `sort(null)` and null elements

`List.sort(Comparator)` is **stable** for objects (equal items keep their original relative order): sorting `[a2, b1, c2, d1]` by the number gives `[b1, d1, a2, c2]`, with `b` before `d` and `a` before `c`.

`list.sort(null)` means "natural order", and requires every element to be `Comparable`. A `null` element then throws NPE:

```output
sort null -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because "a[runHi]" is null
```

Use `Comparator.nullsFirst(Comparator.naturalOrder())` for lists that may contain nulls. Sorting `List.of(...)` fails (immutable); sorting `Arrays.asList` works (set is allowed).

### 11. `toArray`: use `new String[0]`

```java
String[] sa = names.toArray(new String[0]);        // ✅ typed array
String[] bad = (String[]) names.toArray();         // 💥 ClassCastException
```

`toArray()` without arguments returns `Object[]`, and you cannot cast an `Object[]` to `String[]` (the array itself remembers its element type). On modern JVMs `toArray(new String[0])` is as fast as pre-sized and is the recommended form. Java 11+ also has `names.toArray(String[]::new)`.

### 12. `ArrayList` is not thread-safe

Two threads adding at once can lose elements or throw `ArrayIndexOutOfBoundsException`. `Collections.synchronizedList(list)` makes each *single call* safe, but a loop is many calls. You must hold the lock yourself while iterating:

```java
List<Integer> sync = Collections.synchronizedList(new ArrayList<>(List.of(1, 2, 3)));
synchronized (sync) {                 // required for iteration
    for (int x : sync) System.out.print(x);
}
```

```output
123
```

For read-heavy sharing use `CopyOnWriteArrayList`:

```java
List<Integer> cow = new CopyOnWriteArrayList<>(List.of(1, 2, 3));
for (Integer x : cow) if (x == 2) cow.add(99);   // no exception: iterator sees a snapshot
System.out.println(cow);                         // [1, 2, 3, 99]
```

The iterator walked the *old* array; the added 99 is only visible to later readers (this is "fail-safe" iteration).

### 13. `LinkedList.get(i)` in a loop is O(n²)

The 50,000-element loop above took over a second for `LinkedList` vs ~1 ms for `ArrayList`. If you must use a `LinkedList`, iterate with for-each or an `Iterator`, never `get(i)`. Better: use `ArrayList`.

### 14. `equals` is order-sensitive, and mutable lists make bad keys

```java
System.out.println(List.of(1, 2).equals(List.of(2, 1)) + " " + List.of(1, 2).hashCode());
List<Integer> key = new ArrayList<>(List.of(1, 2));
Map<List<Integer>, String> m = new HashMap<>();
m.put(key, "v");
key.add(3);
System.out.println(m.get(key) + " " + m.containsKey(List.of(1, 2)) + " " + m.get(List.of(1, 2)));
```

```output
false 994
null false null
```

A list's `hashCode` is computed from its elements. After `key.add(3)` its hash changed, so the map looks in the wrong bucket: the entry is still stored but unreachable. Do not use mutable lists as map keys or set elements; use `List.copyOf` or a record.

### 15. `Collections.emptyList()`, `replaceAll`, `removeIf`

`Collections.emptyList()` is a shared, immutable, size-0 list (`add` throws `UnsupportedOperationException`). Return it instead of `null` from methods: callers can loop without a null check. `replaceAll(UnaryOperator)` transforms in place; `removeIf(Predicate)` removes in a single pass (and on `ArrayList` it is O(n) total, whereas calling `remove(i)` in a loop is O(n²)).

:::tip
Need a "queue" or "stack"? Do not use `List` methods like `remove(0)` / `add(0, x)` on an `ArrayList`: each is O(n). Use `ArrayDeque`.
:::

## Recap

- `List` = ordered, indexed, allows duplicates. Program to `List`, create with `ArrayList` by default.
- `ArrayList` = array inside: capacity 10 on first add, grows ~1.5x; `get` O(1), append O(1) amortized, insert/remove in the middle O(n).
- `LinkedList` = doubly linked nodes; `get(i)` is O(n); only good at the ends, and `ArrayDeque` beats it for that.
- `list.remove(int)` removes by **index**; `remove(Object)` by **value**. For `List<Integer>`, wrap with `Integer.valueOf`.
- Never remove during for-each (use `removeIf` / `Iterator.remove()`), and loop backwards when removing by index.
- `subList` and `Arrays.asList` are **views**; `List.of` is immutable and rejects `null`.
- `contains`/`indexOf` rely on `equals` and cost O(n); `ArrayList` is not thread-safe.

## Check yourself

:::qa What does this print? `List<Integer> l = new ArrayList<>(List.of(5, 6, 7)); l.remove(1); System.out.println(l);`
`[5, 7]`. `remove(1)` with an `int` removes the element at **index** 1 (the value 6). To remove the value 1 you would write `l.remove(Integer.valueOf(1))` (which would remove nothing here, because there is no 1).
:::

:::qa Why is `LinkedList` usually slower than `ArrayList` even for "insert in the middle"?
Finding the position takes O(n) pointer-hopping, and nodes are scattered in memory, causing CPU cache misses. `ArrayList` also takes O(n) to shift but does it with a fast block copy over contiguous memory. `LinkedList` is only clearly better when you already hold an iterator at the spot, or work at the ends (and `ArrayDeque` is better for that).
:::

:::qa `new ArrayList<>(20)` then `list.add(0, "x")` and `list.set(5, "y")`. What happens?
`add(0, "x")` works (index 0 equals size 0). `set(5, "y")` throws `IndexOutOfBoundsException` because the size is 1: the `20` is only the capacity (reserved room), not the number of elements.
:::

:::qa You get a `List<String> view = Arrays.asList(arr)` and then call `view.add("q")`. What happens, and what if you call `view.set(0, "q")`?
`add` throws `UnsupportedOperationException` (fixed size). `set` works and also writes into the original array `arr`.
:::

:::qa How do you safely delete all even numbers from a `List<Integer>` in one pass?
`list.removeIf(n -> n % 2 == 0)`. Removing inside a for-each throws `ConcurrentModificationException`, and removing by index in a forward loop skips elements.
:::
