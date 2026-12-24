---
title: Queue, Deque & Stack
summary: First-in-first-out lines, last-in-first-out stacks and priority queues: when to use ArrayDeque or PriorityQueue, and the ordering traps.
level: intermediate
---

## Why do we need this?

A `List` lets you reach in anywhere, but a lot of real work has a strict *order of processing*:

- A print server handles jobs **in the order they arrived** (first in, first out).
- Your editor's **undo** reverses the **most recent** action first (last in, first out).
- An emergency room treats the **most urgent** patient first, not the one who came first.
- A compiler checking that every `(` has a matching `)` needs "the most recently opened bracket".
- Finding the shortest path in a maze (breadth-first search) needs a waiting line of cells to visit.

You *can* fake these with a list, but it is slow and easy to get wrong:

```java
// ❌ bad: list as a queue
List<String> jobs = new ArrayList<>();
jobs.add("job1");
String next = jobs.remove(0);   // O(n): every other element slides one slot left
```

`Queue`, `Deque` and `PriorityQueue` give each processing order its own small, fast, well-named API (`offer`, `poll`, `push`, `pop`), and they make your intent obvious to the next reader.

:::why
Queues, stacks and priority queues enforce *the order in which things are taken out* (oldest first, newest first, or most important first) with fast operations at the ends, which lists are bad at.
:::

## The idea in plain words

Three real-world pictures:

- **Queue = a line at a coffee shop.** You join at the back (`offer`) and are served from the front (`poll`). Fair, FIFO.
- **Stack = a pile of plates.** You put a plate on top (`push`) and take from the top (`pop`). LIFO.
- **Deque ("deck") = a line you can join or leave from either end.** It can act as a queue *or* a stack, which is why it is the single best general-purpose choice.
- **PriorityQueue = a hospital triage desk.** Whoever is *most urgent* by your rule goes next, regardless of arrival time.

```text
Queue (FIFO)       offer -> [ c | b | a ] -> poll
Stack (LIFO)       push/pop at the same end:   top -> [ c | b | a ]
Deque              addFirst/pollFirst <- [ ... ] -> addLast/pollLast
PriorityQueue      a heap: the smallest (by comparator) is always at the front
```

## How it works

### The Queue interface: two flavours of every method

Each operation exists in a version that **throws** an exception on failure and a version that returns a **special value** (`null` or `false`). That choice is the part most people forget.

| Operation | Throws exception | Returns special value |
|---|---|---|
| insert at tail | `add(e)` | `offer(e)` (`false` if full) |
| remove from head | `remove()` | `poll()` (`null` if empty) |
| look at head | `element()` | `peek()` (`null` if empty) |

```java
Queue<String> q = new ArrayDeque<>();
q.offer("a"); q.offer("b"); q.add("c");
System.out.println(q.peek() + " " + q.poll() + " " + q + " " + q.element() + " " + q.remove() + " " + q.size());

Queue<String> empty = new ArrayDeque<>();
System.out.println(empty.poll() + " " + empty.peek());   // null null
empty.remove();                                            // 💥 NoSuchElementException
```

```output
a a [b, c] b b 1
null null
remove() empty -> NoSuchElementException
```

Rule of thumb: for unbounded queues `add`/`offer` behave the same; use `poll`/`peek` when "empty" is normal, `remove`/`element` when emptiness would be a bug.

### Deque: the double-ended queue

`Deque` adds operations at **both** ends: `addFirst/offerFirst`, `addLast/offerLast`, `removeFirst/pollFirst`, `removeLast/pollLast`, `getFirst/peekFirst`, `getLast/peekLast`. It also adds the stack methods `push`, `pop`, `peek` which work at the **head (front)**.

| Deque method | Same as |
|---|---|
| `push(e)` | `addFirst(e)` |
| `pop()` | `removeFirst()` |
| `peek()` | `peekFirst()` |
| `add(e)` / `offer(e)` | `addLast(e)` / `offerLast(e)` |
| `poll()` | `pollFirst()` |

### ArrayDeque: the default choice

`ArrayDeque` is a **circular array** that grows as needed: add/remove at either end is O(1) amortized, with no node objects. It is faster than `LinkedList` for queue/stack use and faster than `Stack`. It does **not** allow `null` elements and is not thread-safe.

```java
Deque<Integer> stack = new ArrayDeque<>();
stack.push(1); stack.push(2); stack.push(3);
System.out.println(stack + " pop=" + stack.pop());
```

```output
push 1,2,3 -> [3, 2, 1] pop=3
```

(the list prints from the head; top of the stack is the left.)

### PriorityQueue: a binary heap

A `PriorityQueue` is a **binary min-heap** stored in an array: the element that compares *smallest* is always at the front. `offer` and `poll` are O(log n), `peek` is O(1). Order comes from `Comparable` (natural order) or a `Comparator` you pass in. For a **max**-heap, reverse the comparator.

```java
PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 8, 3, 2, 9));
System.out.println(pq + " peek=" + pq.peek());
StringBuilder sb = new StringBuilder();
while (!pq.isEmpty()) sb.append(pq.poll()).append(' ');
System.out.println(sb);

PriorityQueue<Integer> maxHeap = new PriorityQueue<>(Comparator.reverseOrder());
maxHeap.addAll(List.of(5, 1, 8, 3));
System.out.println(maxHeap.poll() + " " + maxHeap.poll());
```

```output
[1, 2, 8, 3, 5, 9] peek=1
1 2 3 5 8 9 
8 5
```

### Legacy `Stack`

`Stack` (Java 1.0) extends `Vector`: it has `push`, `pop`, `peek`, `empty()`, `search()`, but every method is synchronized, and because it *is a* `Vector` it also exposes `get(i)`, `add(i, x)`, `remove(i)` which break the stack idea. Use `ArrayDeque` instead. (Edge case 5.)

### BlockingQueue (preview)

`BlockingQueue` (in `java.util.concurrent`) adds **waiting**: `put(e)` blocks when full, `take()` blocks when empty. It is the backbone of producer-consumer designs and thread pools. Implementations: `ArrayBlockingQueue` (bounded), `LinkedBlockingQueue`, `PriorityBlockingQueue`, `DelayQueue`. Covered in the concurrency topics.

### Classic example 1: balanced brackets (stack)

```java
static boolean balanced(String s) {
    Deque<Character> st = new ArrayDeque<>();
    for (char c : s.toCharArray()) {
        switch (c) {
            case '(', '[', '{' -> st.push(c);
            case ')', ']', '}' -> {
                if (st.isEmpty()) return false;
                char open = st.pop();
                if ((c == ')' && open != '(') || (c == ']' && open != '[')
                        || (c == '}' && open != '{')) return false;
            }
            default -> { }
        }
    }
    return st.isEmpty();
}
System.out.println(balanced("{[()]}") + " " + balanced("([)]") + " " + balanced("(("));
```

```output
true false false
```

### Classic example 2: BFS level by level (queue)

```java
Map<Integer, List<Integer>> g = Map.of(1, List.of(2, 3), 2, List.of(4),
        3, List.of(4, 5), 4, List.of(), 5, List.of());
Queue<Integer> queue = new ArrayDeque<>(); Set<Integer> seen = new HashSet<>();
queue.add(1); seen.add(1);
int level = 0;
while (!queue.isEmpty()) {
    int size = queue.size();                 // everything currently in line = one level
    StringBuilder lv = new StringBuilder();
    for (int i = 0; i < size; i++) {
        int n = queue.poll(); lv.append(n).append(' ');
        for (int nb : g.get(n)) if (seen.add(nb)) queue.add(nb);
    }
    System.out.println("level " + level++ + ": " + lv);
}
```

```output
level 0: 1 
level 1: 2 3 
level 2: 4 5 
```

### Classic example 3: top-K largest with a min-heap

Keep a min-heap of size K. When it grows past K, kick out the smallest. What remains are the K largest, in O(n log K) time and O(K) memory.

```java
int[] data = {5, 12, 7, 1, 20, 9, 3, 15}; int k = 3;
PriorityQueue<Integer> minHeap = new PriorityQueue<>();
for (int x : data) { minHeap.add(x); if (minHeap.size() > k) minHeap.poll(); }
System.out.println("top " + k + ": " + new TreeSet<>(minHeap).descendingSet());
```

```output
top 3: [20, 15, 12]
```

## Edge cases & gotchas

### 1. `PriorityQueue` is NOT sorted when you iterate or print it

```java
PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 8, 3, 2, 9));
System.out.println(pq);          // [1, 2, 8, 3, 5, 9]   <- not sorted!
```

The heap only promises that **the head is the smallest** and that each parent is smaller than its children. The array order is a heap layout. Only repeated `poll()` returns sorted order (`1 2 3 5 8 9`). `toString`, for-each, `iterator()`, `stream()` all follow array order. **Need a sorted view?** Poll everything into a list, or use a `TreeSet`/sorted copy.

### 2. `PriorityQueue` rejects `null` and needs `Comparable` (or a Comparator)

```output
PQ null -> NullPointerException
PQ non comparable -> ClassCastException: class Q1$NC cannot be cast to class java.lang.Comparable (...)
```

On JDK 21 even the *first* `add` of a non-comparable element fails (some older JDKs only failed on the second). Make your class `Comparable<T>` or pass a `Comparator` to the constructor.

### 3. The `a - b` comparator overflow bug

```java
// ❌ bad: subtraction can overflow
new PriorityQueue<Integer>((a, b) -> a - b);
// ✅ good
new PriorityQueue<Integer>(Integer::compare);
```

Polling both from `[MAX_VALUE, -5, 3, MIN_VALUE, 0]`:

```output
a-b: 0 3 2147483647 -2147483648 -5 
compare: -2147483648 -5 0 3 2147483647 
```

`Integer.MAX_VALUE - (-5)` overflows to a negative number, so the comparator says "MAX is smaller than -5", and the heap is built wrongly. It only fails with extreme values, which makes it a nasty production-only bug. Always use `Integer.compare(a, b)` or `Comparator.comparingInt(...)`.

### 4. `PriorityQueue` is not stable (ties come out in a weird order)

Nine tasks, all with priority 1, inserted `A` to `I`:

```output
ties (all prio 1, inserted A..I): AIHGFEDCB
```

Equal priorities have no defined order. If you need "FIFO among equals", add a **sequence number** to the comparator:

```java
record Seq(Task t, long seq) {}
var pq = new PriorityQueue<Seq>(
    Comparator.comparingInt((Seq s) -> s.t().prio()).thenComparingLong(Seq::seq));
// insert with seq = counter++ -> output ABCDEFGHI
```

```output
with seq tiebreak: ABCDEFGHI
```

### 5. Do not use `Stack`

```java
Stack<Integer> st = new Stack<>();
st.push(1); st.push(2); st.push(3);
System.out.println(st + " get(0)=" + st.get(0) + " pop=" + st.pop() + " search(1)=" + st.search(1));
st.add(0, 99);   // legal! inserts at the bottom of a "stack"
```

```output
[1, 2, 3] get(0)=1 pop=3 search(1)=2
insert in middle of a 'stack': [99, 1, 2]
```

Problems: it is a `Vector` (so any index operation works and breaks LIFO), every call takes a lock for nothing, and its `toString` prints **bottom to top** (`[1, 2, 3]`) while `ArrayDeque` prints **top first** (`[3, 2, 1]`). Popping an empty `Stack` throws `EmptyStackException`; an empty `ArrayDeque.pop()` throws `NoSuchElementException`. `Deque<Integer> stack = new ArrayDeque<>()` is the modern replacement.

### 6. `push`/`pop` work at the head, `add` at the tail: mixing them confuses order

```java
Deque<Integer> d2 = new ArrayDeque<>();
d2.add(1); d2.add(2); d2.push(0); d2.addLast(3);
System.out.println(d2 + " pollLast=" + d2.pollLast() + " pop=" + d2.pop());

Deque<Integer> d3 = new ArrayDeque<>();
d3.offer(1); d3.offer(2); d3.offer(3);
System.out.println("queue style " + d3 + " pop (head) = " + d3.pop());
```

```output
[0, 1, 2, 3] pollLast=3 pop=0
queue style [1, 2, 3] pop (head) = 1
```

`push(0)` put 0 at the **front**, even though `add` puts things at the back. `pop()` removes from the front: so after `offer`-ing 1,2,3 `pop()` gives 1 (the *oldest*), which is queue behaviour in stack clothing. **Pick one style per deque:** (`push`, `pop`, `peek`) for a stack, or (`offer`, `poll`, `peek`) for a queue.

### 7. `ArrayDeque` rejects `null`; `LinkedList` allows it

```output
ArrayDeque null -> NullPointerException
LinkedList null ok [null] poll=null
```

`poll()` returns `null` to mean "empty", so a stored `null` would be ambiguous; `ArrayDeque` refuses them. `LinkedList` accepts nulls, and then `poll()` returning `null` can no longer tell you "empty" from "got a null". Another reason to prefer `ArrayDeque`.

### 8. `remove()` vs `poll()` on empty

`remove()`, `element()`, `pop()`, `removeFirst()`, `getFirst()` throw `NoSuchElementException` when empty; `poll()`, `peek()`, `pollFirst()`, `peekLast()` return `null`.

```output
remove() empty -> NoSuchElementException
element() empty -> NoSuchElementException
empty deque pop -> NoSuchElementException
```

### 9. Bounded queues: `offer` returns `false`, `add` throws

```java
BlockingQueue<Integer> bq = new ArrayBlockingQueue<>(2);
System.out.println(bq.offer(1) + " " + bq.offer(2) + " " + bq.offer(3));
bq.add(3);                                  // 💥 IllegalStateException: Queue full
System.out.println(bq.offer(3, 100, TimeUnit.MILLISECONDS)); // waits 100 ms, then false
```

```output
true true false
bounded add -> IllegalStateException: Queue full
false
```

If a producer is faster than the consumer, a bounded queue pushes back (via `put` blocking, or `offer` returning `false`) instead of eating all memory. An *unbounded* `LinkedBlockingQueue` can grow until `OutOfMemoryError`.

### 10. `LinkedList` is both a `List` and a `Deque`: confusing overloads

```java
LinkedList<Integer> both = new LinkedList<>(List.of(1, 2, 3));
both.push(0);                    // head -> [0, 1, 2, 3]
both.get(1);                     // List method -> 1
both.remove(0);                  // remove(int index) -> removes element at index 0 (value 0)
both.remove();                   // Queue method -> removes the head
```

`LinkedList` has `remove()`, `remove(int)` and `remove(Object)`, and for `LinkedList<Integer>` a stray `remove(1)` means *index* 1. Declaring the variable as `Queue<Integer>` or `Deque<Integer>` narrows what you can call, which is the point of programming to an interface.

### 11. Complexity details that surprise people

- `ArrayDeque.size()` and `LinkedList.size()` are O(1). **`ConcurrentLinkedQueue.size()` is O(n)**: it must traverse the nodes because other threads may be changing it. Use `isEmpty()` rather than `size() == 0`.
- `PriorityQueue.contains(x)` and `remove(Object)` are **O(n)** (linear scan, then O(log n) to repair the heap). If you need fast cancellation, use a `TreeSet`/`TreeMap`, or mark items "cancelled" and skip them when polled.
- Building a `PriorityQueue` from a collection (`new PriorityQueue<>(collection)`) is O(n) (heapify), faster than adding one by one (O(n log n)).

### 12. Thread safety and iteration order

`ArrayDeque` and `PriorityQueue` are not thread-safe. Use `ConcurrentLinkedQueue`/`ConcurrentLinkedDeque` (non-blocking), `LinkedBlockingQueue`/`ArrayBlockingQueue` (blocking), or `PriorityBlockingQueue` for a thread-safe priority queue. To walk a deque from tail to head, use `descendingIterator()` (or `reversed()` in Java 21):

```java
for (Iterator<Integer> it = new ArrayDeque<>(List.of(1, 2, 3)).descendingIterator(); it.hasNext();)
    System.out.print(it.next());     // 321
```

:::tip
`Deque<T> stack = new ArrayDeque<>()` for stacks, `Queue<T> queue = new ArrayDeque<>()` for queues, `PriorityQueue<T>` when "most important first" matters. That covers 95% of cases.
:::

## Recap

- **Queue** = FIFO (`offer`, `poll`, `peek`); **Stack** = LIFO (`push`, `pop`, `peek` on a `Deque`); **PriorityQueue** = smallest-first by comparator.
- Every queue method comes in a *throwing* version (`add`, `remove`, `element`) and a *special-value* version (`offer`, `poll`, `peek`).
- `ArrayDeque` is the default for both queues and stacks: fast, no nulls, not thread-safe.
- `PriorityQueue` is a min-heap: only the **head** is guaranteed smallest; printing/iterating shows heap order, not sorted order; ties are unordered; no `null`.
- Never write comparators as `a - b`; use `Integer.compare`.
- Avoid legacy `Stack` (a synchronized `Vector`); `push`/`pop` on a `Deque` act on the **head**.
- Use bounded `BlockingQueue`s between threads; remember `ConcurrentLinkedQueue.size()` is O(n).

## Check yourself

:::qa What does this print? `PriorityQueue<Integer> pq = new PriorityQueue<>(List.of(5, 1, 8, 3)); System.out.println(pq.peek()); System.out.println(pq);`
`1`, then a heap-ordered array such as `[1, 3, 8, 5]`, not `[1, 3, 5, 8]`. Only the head is guaranteed to be the smallest; the rest of the array is just a valid heap layout.
:::

:::qa Why is `Deque<Integer> s = new ArrayDeque<>()` better than `Stack<Integer>`?
`Stack` is an old synchronized `Vector`: slower, and exposes index operations that violate LIFO. `ArrayDeque` is faster, has the clean `push/pop/peek` API and no accidental `get(i)`. (It does not allow `null`.)
:::

:::qa A `Deque` receives `add(1)`, `add(2)`, `add(3)` and then you call `pop()`. What do you get?
`1`. `add` appends at the tail but `pop()` removes from the head, so you get the oldest element. For true stack behaviour, use `push` with `pop`.
:::

:::qa How do you make a `PriorityQueue` return equal-priority items in insertion order?
Give each item an increasing sequence number and break ties with it in the comparator: `comparingInt(prio).thenComparingLong(seq)`. `PriorityQueue` itself is not stable.
:::

:::qa What is the difference between `queue.remove()` and `queue.poll()` on an empty queue?
`remove()` throws `NoSuchElementException`; `poll()` returns `null`. Likewise `element()` throws and `peek()` returns `null`.
:::
