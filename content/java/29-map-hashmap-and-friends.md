---
title: Map: HashMap, LinkedHashMap, TreeMap & Friends
summary: Key-to-value lookup. How HashMap works inside (buckets, hashing, resizing), the other Map types, and the many ways maps surprise you.
level: intermediate
---

## Why do we need this?

You have 50,000 users and you want "the user whose ID is 42,017". With a list you search:

```java
// ❌ bad: look up by scanning
User found = null;
for (User u : users) {
    if (u.getId() == 42_017) { found = u; break; }   // up to 50,000 checks, every time
}
```

Do that for every request and your server crawls. Real programs constantly need to go from a **key** to a **value**: user ID to user, word to count, country code to country name, session token to session, product ID to price.

A `Map` stores **key-value pairs** and finds a value by its key almost instantly, no matter how many entries there are:

```java
Map<Long, User> byId = new HashMap<>();
User found = byId.get(42_017L);    // jumps straight there
```

It is the data structure behind caches, counters, indexes, JSON objects, and Spring's own bean registry.

:::why
A `Map` turns "search through everything" into "jump straight to it" by using the key to compute where the value lives. Counting, grouping, caching and indexing all become short and fast.
:::

## The idea in plain words

A `HashMap` works like a **wall of numbered mailboxes**. When you give it a key (say the word `"apple"`), it runs the key through a **hash function** that turns it into a number, and that number tells it which mailbox (called a **bucket**) to use. To read it back later, it does the same arithmetic and goes straight to the same mailbox, with no searching.

Two different keys can land in the same mailbox (a **collision**). Then the mailbox holds a short chain of entries and `equals` is used to pick the right one.

```text
key "apple" --hashCode()--> 93029210 --spread & mask--> bucket 5
                                                          |
 buckets: [0] [1] [2] [3] [4] [5] [6] [7] ...            v
                                   [apple=3] -> [grape=9]   <- collision: same bucket
```

The other Map types trade this speed for other powers:

| Map | Idea | Order |
|---|---|---|
| `HashMap` | mailboxes (hash table) | none guaranteed |
| `LinkedHashMap` | mailboxes + a string through the entries | insertion (or access) order |
| `TreeMap` | sorted tree | sorted by key |
| `Hashtable` | old synchronized `HashMap` | none |
| `ConcurrentHashMap` | `HashMap` made for many threads | none |
| `EnumMap` | array indexed by enum ordinal | enum order |

## How it works

### The `Map` interface

```java
Map<String, Integer> m = new HashMap<>();
System.out.println(m.put("a", 1) + " " + m.put("a", 2) + " " + m.get("zz")
    + " " + m.getOrDefault("zz", 0) + " " + m.containsKey("zz") + " size=" + m.size());
```

```output
null 1 null 0 false size=1
```

Read it left to right: the first `put` returns the **old value** (`null`, nothing was there); the second `put("a", 2)` replaces the value and returns the old `1`. `get` on a missing key gives `null`; `getOrDefault` gives your fallback (and does **not** insert it).

Key methods: `put`, `get`, `remove`, `containsKey`, `containsValue` (O(n)), `size`, `isEmpty`, `putAll`, `clear`, and three *views*: `keySet()`, `values()`, `entrySet()`.

### Iterating: use `entrySet`

```java
Map<String, Integer> sv = new TreeMap<>(Map.of("a", 1, "b", 2));
for (Map.Entry<String, Integer> e : sv.entrySet()) {
    e.setValue(e.getValue() * 10);          // writes through to the map
}
System.out.println(sv);
sv.forEach((k, v) -> System.out.print(k + "=" + v + ";"));   // also nice
```

```output
{a=10, b=20}
```

Looping over `keySet()` and calling `get(k)` for each key does a lookup per key; `entrySet()` hands you key and value together.

### The "update" methods (Java 8+)

| Method | What it does |
|---|---|
| `putIfAbsent(k, v)` | put only if key missing (or mapped to null); returns the existing value |
| `getOrDefault(k, d)` | read with a fallback, no insert |
| `computeIfAbsent(k, fn)` | if missing, compute the value and store it; returns the value |
| `computeIfPresent(k, fn)` | recompute only if present; **returning `null` removes the key** |
| `compute(k, fn)` | recompute always; `null` result removes |
| `merge(k, v, fn)` | if absent put `v`, else store `fn(old, v)`; `null` result removes |
| `replaceAll(fn)` | transform every value |

### Two idioms you will write every week

**Counting (frequency):**

```java
Map<String, Integer> freq = new TreeMap<>();
for (String w : "to be or not to be".split(" ")) {
    freq.merge(w, 1, Integer::sum);          // best
    // freq.put(w, freq.getOrDefault(w, 0) + 1);   // same result, two lookups
}
System.out.println(freq);
```

```output
{be=2, not=1, or=1, to=2}
```

**Grouping (a multi-map):**

```java
Map<Character, List<String>> groups = new TreeMap<>();
for (String w : List.of("apple", "avocado", "banana"))
    groups.computeIfAbsent(w.charAt(0), k -> new ArrayList<>()).add(w);
System.out.println(groups);
```

```output
{a=[apple, avocado], b=[banana]}
```

### HashMap internals

1. **Hashing.** `key.hashCode()` is "spread" with `h ^ (h >>> 16)` so the high bits also influence the low bits.
2. **Bucket index** = `(n - 1) & hash`, where `n` is the table size (always a power of two, default **16**). The `&` is a fast replacement for modulo.
3. **Collisions.** Entries in the same bucket form a linked list. `equals` is used to find the right one. When a single bucket gets longer than **8** entries *and* the table has at least **64** buckets, that bucket turns into a **red-black tree** (O(log n) instead of O(n)). If the table is smaller than 64, the map resizes instead.
4. **Resize.** When `size > capacity * 0.75` (the **load factor**), the table **doubles** and entries are redistributed. With the defaults that happens when the 13th entry is added to a 16-bucket table.
5. **Cost.** `get`/`put`/`remove` are **O(1) on average**, and O(log n) worst case (tree bucket).

Because the table is a power of two, the iteration order depends on capacity. The same six entries printed with default capacity and with capacity 64:

```output
{banana=6, date=4, apple=5, cherry=6, fig=3, elderberry=10}
{date=4, cherry=6, fig=3, elderberry=10, apple=5, banana=6}
```

### LinkedHashMap: order and an LRU cache

`LinkedHashMap` keeps a doubly linked list through its entries, so iteration follows **insertion order** (re-putting an existing key does not move it).

```java
Map<String, Integer> lhm = new LinkedHashMap<>();
lhm.put("z", 1); lhm.put("a", 2); lhm.put("m", 3); lhm.put("z", 9);
System.out.println(lhm);
```

```output
{z=9, a=2, m=3}
```

With the constructor flag `accessOrder = true`, every `get`/`put` moves the entry to the end, so the **first** entry is the least recently used. Override `removeEldestEntry` and you have an LRU cache in six lines:

```java
class LRU<K, V> extends LinkedHashMap<K, V> {
    private final int max;
    LRU(int max) { super(16, 0.75f, true); this.max = max; }   // true = access order
    @Override protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        return size() > max;                                    // evict when too big
    }
}
LRU<String, Integer> lru = new LRU<>(3);
lru.put("a", 1); lru.put("b", 2); lru.put("c", 3);
lru.get("a");              // "a" is now most recently used
lru.put("d", 4);           // evicts "b", the least recently used
System.out.println(lru);
lru.get("c");
System.out.println(lru);
```

```output
{c=3, a=1, d=4}
{a=1, d=4, c=3}
```

Entries are listed from oldest-used to newest-used. After `lru.get("a")`, the entry `b` was the one nobody had touched for longest, so adding `d` pushed the size to 4 and `b` was evicted. The second line shows that reading `c` moved it to the end.

### TreeMap: sorted, with navigation

`TreeMap` is a red-black tree keyed by `compareTo`/`Comparator`: O(log n) operations and all the `NavigableMap` methods: `firstKey`, `lastKey`, `floorKey`, `ceilingEntry`, `headMap`, `tailMap`, `subMap`, `descendingMap`, `pollFirstEntry`.

```java
TreeMap<Integer, String> tm = new TreeMap<>(Map.of(10, "a", 20, "b", 30, "c"));
System.out.println(tm.floorKey(25) + " " + tm.ceilingEntry(25) + " " + tm.firstKey()
    + " " + tm.headMap(20) + " " + tm.tailMap(20) + " " + tm.descendingMap()
    + " " + tm.pollFirstEntry());
```

```output
20 30=c 10 {10=a} {20=b, 30=c} {30=c, 20=b, 10=a} 10=a
```

### The others

- `Hashtable`: the Java 1.0 map. Every method synchronized, no nulls. Legacy; do not use it in new code.
- `ConcurrentHashMap`: the thread-safe map you actually want in multi-threaded code (details in the concurrent-collections topic).
- `EnumMap`: for enum keys; stored in a small array; iterates in enum order.
- `Map.of(...)`, `Map.ofEntries(Map.entry(k, v), ...)`, `Map.copyOf(m)`: immutable maps.

## Edge cases & gotchas

### 1. Which maps allow `null`?

A `HashMap` happily stores `hm.put(null, "v")` and `hm.put("k", null)`. The others differ:

```output
{null=v, k=null}
TreeMap null key -> NullPointerException: Cannot invoke "java.lang.Comparable.compareTo(Object)" because "k1" is null
TreeMap null value ok {k=null}
Hashtable null key -> NullPointerException: Cannot invoke "Object.hashCode()" because "key" is null
Hashtable null val -> NullPointerException
CHM null key -> NullPointerException
CHM null val -> NullPointerException
Map.of null val -> NullPointerException
Map.of get(null) -> NullPointerException: Cannot invoke "Object.equals(Object)" because "o" is null
```

| Map | null key | null value |
|---|---|---|
| `HashMap`, `LinkedHashMap` | one | yes |
| `TreeMap` | no (NPE), unless the comparator allows it | yes |
| `Hashtable` | no | no |
| `ConcurrentHashMap` | no | no |
| `Map.of`, `Map.entry` | no | no |

`ConcurrentHashMap` bans null because `get` returning `null` must unambiguously mean "absent"; with concurrent writers you cannot afterwards call `containsKey` to find out which it was.

### 2. `get` returning `null`: absent, or present with a null value?

```java
m.put("n", null);
System.out.println(m.get("n") + " " + m.containsKey("n") + " " + m.get("zz") + " " + m.containsKey("zz"));
```

```output
null true null false
```

`get` returns `null` in both cases. Use `containsKey` to tell them apart (or avoid null values). Also beware of auto-unboxing: `int count = map.get("missing");` throws `NullPointerException`. Prefer `getOrDefault`. Note that `getOrDefault("q", 5)` does **not** insert `"q"`: `containsKey("q")` stays `false`.

### 3. A mutable key changed after `put`: the value is lost

```java
Map<List<Integer>, String> mk = new HashMap<>();
List<Integer> key = new ArrayList<>(List.of(1));
mk.put(key, "v");
key.add(2);                       // key's hashCode changes
System.out.println(mk.get(key) + " " + mk.get(List.of(1)) + " " + mk.get(List.of(1, 2)) + " " + mk.size());
```

```output
null null null 1
```

The entry is stored in the bucket of the *old* hash. Lookups with the new content go elsewhere; lookups with the old content find the bucket but `equals` fails. The entry sits in the map unreachable. **Use immutable keys:** `String`, `Integer`, `UUID`, enums, records of immutable fields.

### 4. Key class without `hashCode`/`equals`

```java
class NoKey { int id; NoKey(int id) { this.id = id; } }
Map<NoKey, String> nk = new HashMap<>();
nk.put(new NoKey(1), "a");
System.out.println(nk.get(new NoKey(1)));   // null: different identity
```

```output
null
```

With overridden `equals` and `hashCode` (`Key` class in my test) the same lookup returns `a`. Without them, a different-but-equal object never finds your entry.

### 5. `ConcurrentModificationException` while iterating a map

```java
for (String k : cm.keySet()) cm.put(k + "x", 1);   // 💥 CME  (adds a new key)
for (String k : cm.keySet()) cm.remove(k);         // 💥 CME  (after the first removal)
```

```output
CME put while iterating -> ConcurrentModificationException
CME remove -> ConcurrentModificationException
```

Correct ways to remove while looping:

```java
cm2.entrySet().removeIf(e -> e.getValue() % 2 == 1);            // best -> {b=2}
for (var it = cm3.entrySet().iterator(); it.hasNext();)
    if (it.next().getValue() == 2) it.remove();                  // explicit iterator
```

Replacing the **value** of an existing key (`put` for a key already there, or `entry.setValue`) is *not* a structural change and is allowed during iteration. Adding or removing keys is not.

### 6. `computeIfAbsent` that modifies the map: the Fibonacci memo trap

```java
static Map<Integer, Long> memo = new HashMap<>();
static long fib(int n) {
    if (n < 2) return n;
    return memo.computeIfAbsent(n, k -> fib(k - 1) + fib(k - 2));   // recursion modifies memo!
}
```

```output
fib memo -> ConcurrentModificationException
```

Since Java 9, `HashMap.computeIfAbsent` detects that its mapping function changed the map and throws (before that it could silently corrupt the map or loop forever). `ConcurrentHashMap` is even stricter and can deadlock or throw `IllegalStateException: Recursive update`. **Fix:** do not modify the map inside the lambda; check with `get`, compute, then `put`:

```java
static long fib(int n) {
    if (n < 2) return n;
    Long cached = memo.get(n);
    if (cached != null) return cached;
    long v = fib(n - 1) + fib(n - 2);
    memo.put(n, v);
    return v;
}
```

### 7. `HashMap` is not thread-safe

Two threads writing at the same time can overwrite each other's work and corrupt the internal table. Here four threads each put 10,000 distinct keys; the map should end with 40,000 entries:

```output
expected 40000, got 22958
expected 40000, got 26152
expected 40000, got 20452
```

Entries are *lost* (two threads resized or wrote the same bucket at once). In older JDKs a concurrent resize could even create a cycle in a bucket's chain and make a later `get` spin forever; in my first test with 400,000 keys the program simply never finished. Use `ConcurrentHashMap` (or confine the map to one thread). `Collections.synchronizedMap` makes each single call safe, but iterating still needs manual `synchronized`.

### 8. `ConcurrentHashMap` is not a magic "make everything safe" switch

```java
// ❌ bad: check-then-act is two steps; another thread can slip in between
if (!chm.containsKey("hits")) chm.put("hits", 0);
chm.put("hits", chm.get("hits") + 1);     // lost updates!

// ✅ good: one atomic operation
chm.merge("hits", 1, Integer::sum);
chm.putIfAbsent("k", v);     // atomic
chm.computeIfAbsent("k", k -> create());   // atomic (function runs at most once per absent key)
```

Each individual method is thread-safe; a *sequence* of methods is not. Use the atomic `merge`, `compute*`, `putIfAbsent`.

### 9. `Map.of` and `Map.entry`

```java
Map.of("k", 1, "k", 2);      // 💥 IllegalArgumentException: duplicate key: k
Map.of("k", 1).put("j", 2);  // 💥 UnsupportedOperationException
Map.entry("k", null);        // 💥 NullPointerException
Map.entry("k", 1).setValue(2);   // 💥 UnsupportedOperationException: not supported
```

`Map.of` is immutable, rejects nulls and duplicate keys, and (like `Set.of`) has an **unspecified, per-run randomised iteration order**. It supports up to 10 pairs; beyond that use `Map.ofEntries`. `Map.entry` makes immutable entries (unlike `new AbstractMap.SimpleEntry`, which allows `setValue`).

### 10. `keySet()`, `values()` and `entrySet()` are live views

```java
Set<String> ks = cm3.keySet();
cm3.put("new", 7);
System.out.println(ks.contains("new"));   // true, the view sees the change
cm3.keySet().remove("a");                 // removes the entry from the map itself
cm3.keySet().add("zz");                   // 💥 UnsupportedOperationException (views can't add)
cm3.values().remove(7);                   // removes the first entry with value 7
```

```output
true
keySet add -> UnsupportedOperationException
```

You can remove through a view (`keySet().remove`, `entrySet().removeIf`, `values().removeIf`), but not add. Copy with `new HashSet<>(map.keySet())` for a snapshot.

### 11. `compute*` and `merge` returning `null` remove the key

```java
c.compute("x", (k, v) -> v == null ? 1 : v + 10);     // 11
c.computeIfPresent("x", (k, v) -> v * 2);             // 22
c.computeIfPresent("x", (k, v) -> null);              // removes "x"
System.out.println(c);
```

```output
{}
```

Likewise `computeIfAbsent("k", k -> null)` returns `null` and stores **nothing** (`containsKey("k")` is `false`). Handy for conditional updates, surprising if you did not expect it.

### 12. `TreeMap` with a comparator that ignores case (or is inconsistent)

```java
Map<String, Integer> ci = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
ci.put("Key", 1); ci.put("KEY", 2);
System.out.println(ci + " " + ci.get("key") + " " + ci.containsKey("kEy"));
```

```output
{Key=2} 2 true
```

`TreeMap` identifies keys by the comparator (0 means same key), not by `equals`. The second `put` replaced the value but **kept the first key object** (`Key`). Comparators that disagree with `equals` break the general `Map` contract (documented, but legal and sometimes useful). A comparator that is outright inconsistent (violates symmetry or transitivity) gives unpredictable lookups.

### 13. Iteration order surprises

Never rely on `HashMap` order (see the capacity example above). If you need it **sorted**, copy into a `TreeMap`: `new TreeMap<>(map)`. If you need **insertion order**, use `LinkedHashMap`. To sort by *value*: `map.entrySet().stream().sorted(Map.Entry.comparingByValue())`, which on `{a=3, b=1, c=2}` gives keys `[b, c, a]`.

### 14. Pre-sizing for known sizes

`new HashMap<>(100)` does **not** hold 100 entries without resizing: capacity 128 with load factor 0.75 holds 96. To hold N entries you need capacity `N / 0.75 + 1`. Java 19+ does that arithmetic for you: `HashMap.newHashMap(100)`. Pre-sizing saves several resizes (each copies the whole table) when you load big maps.

### 15. `Collectors.toMap` with duplicate keys

```java
Stream.of("a", "bb", "cc").collect(Collectors.toMap(String::length, s -> s));
// 💥 IllegalStateException: Duplicate key 2 (attempted merging values bb and cc)
Stream.of("a", "bb", "cc").collect(Collectors.toMap(String::length, s -> s, (x, y) -> x + "|" + y));
// {1=a, 2=bb|cc}
```

Pass a **merge function** as the third argument. (The Streams topic covers `groupingBy`, which is often what you really want.)

### 16. Hash-collision attacks and treeification

If an attacker sends thousands of keys with the same `hashCode`, all land in one bucket. That used to turn a map into an O(n) list and enable denial-of-service. Since Java 8 big buckets become balanced trees, giving O(log n), but treeified buckets can only order keys quickly if they are `Comparable`; for non-comparable keys the tree falls back to slower tie-breaking. Good `hashCode` implementations (spread over many values) prevent the problem.

### 17. Two maps are equal if they have the same entries

`new HashMap<>(Map.of("a", 1)).equals(new TreeMap<>(Map.of("a", 1)))` is `true`: `equals` compares entries, not the implementation or order.

:::interview HashMap vs Hashtable vs ConcurrentHashMap
`HashMap`: not thread-safe, allows one null key and null values, fastest. `Hashtable`: legacy, every method synchronized on one lock, no nulls. `ConcurrentHashMap`: thread-safe with fine-grained locking/CAS, no nulls, atomic `compute/merge`, and much better throughput than `Hashtable`.
:::

## Recap

- A `Map` finds a value by key in O(1) average (`HashMap`), O(log n) (`TreeMap`); it is **not** a `Collection`.
- `HashMap` = array of buckets; index `(n-1) & hash`; chain, then tree at 8 per bucket (table >= 64); doubles at 75% full; default capacity 16.
- Keys must be **immutable** and have consistent `equals` + `hashCode`; mutating a key loses the entry.
- `put` returns the old value; `get` returns `null` for missing *and* for null values (use `containsKey`); `getOrDefault` never inserts.
- Prefer `merge`, `computeIfAbsent`, `putIfAbsent` for counting, grouping and caching, but never modify the map inside the lambda.
- Nulls: `HashMap` allows one null key; `TreeMap`, `Hashtable`, `ConcurrentHashMap`, `Map.of` do not.
- Loop with `entrySet()`; remove while iterating only via `Iterator.remove()` or `removeIf`.
- `HashMap` is not thread-safe (lost updates, even hangs); use `ConcurrentHashMap` with atomic methods.

## Check yourself

:::qa What does this print? `Map<String,Integer> m = new HashMap<>(); System.out.println(m.put("a", 1)); System.out.println(m.put("a", 2));`
`null` then `1`. `put` returns the previous value for that key (`null` when there was none).
:::

:::qa Why does `map.get(key)` return `null` right after `map.put(key, value)` in this code? `List<Integer> key = new ArrayList<>(); map.put(key, "v"); key.add(1); map.get(key);`
Changing the list changed its `hashCode`, so `get` looks in a different bucket than where `put` stored the entry. Never mutate a key that is inside a hash-based map.
:::

:::qa How would you build an LRU cache with the JDK only?
Extend `LinkedHashMap` with `accessOrder = true` (`super(16, 0.75f, true)`) and override `removeEldestEntry` to return `size() > maxEntries`. Each access moves the entry to the end, so the eldest is the least recently used.
:::

:::qa What is wrong with `if (!map.containsKey(k)) map.put(k, 0);` on a `ConcurrentHashMap` shared by threads, and what is the fix?
It is a check-then-act race: another thread can insert between the check and the put. Use the atomic `map.putIfAbsent(k, 0)` or `map.merge(k, 1, Integer::sum)`.
:::

:::qa Why does a recursive `computeIfAbsent` memoised Fibonacci throw in Java 9+?
The mapping function modifies the same map while `computeIfAbsent` is in the middle of updating it. `HashMap` detects the structural change and throws `ConcurrentModificationException`. Compute outside the lambda, then `put`.
:::
