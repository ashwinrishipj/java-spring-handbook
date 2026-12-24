---
title: Arrays
summary: Fixed-size, indexed collections of values: creation, 2D arrays, the Arrays utility class, and the many ways arrays surprise people.
level: beginner
---

## Why do we need this?

Suppose you want to store the marks of 30 students. With only the variables you know so far, you would write this:

```java
// ❌ 30 separate variables
int mark1 = 90, mark2 = 85, mark3 = 77; // ... up to mark30
int total = mark1 + mark2 + mark3;       // ... + mark30   (and what about 300 students?)
```

You cannot loop over `mark1`, `mark2`, `mark3`, because those are three unrelated names. You need **one name for many values**, with a number to pick which one.

An **array** gives you exactly that: a numbered row of boxes, all holding the same type, laid out side by side in memory.

```java
// ✅ one name, any number of values, loop-friendly
int[] marks = new int[30];
for (int i = 0; i < marks.length; i++) { /* work with marks[i] */ }
```

Because the boxes are side by side and all the same size, the computer can jump straight to box number `i` in one step. Reading `marks[25]` is as fast as reading `marks[0]`.

The trade-off is that an array has a **fixed size** forever. When you need something that grows, you use a `List` (covered in Collections), which is built on top of arrays.

:::why
Arrays store many values of one type under a single name, with instant access by index, so you can process whole groups of data with loops.
:::

## The idea in plain words

Think of a **row of lockers** in a school hallway.

- Every locker is the same size and holds the same kind of thing.
- Lockers are numbered starting from **0**, not 1.
- The number of lockers is decided when the row is built and never changes.
- The variable `marks` is not the lockers: it is a **slip of paper with the address** of the first locker. (Remember: arrays are objects, and variables of object types hold references.)

```text
 int[] marks = new int[4];

 stack                    heap
+-------+            +----+----+----+----+
| marks | ---------> | 0  | 0  | 0  | 0  |   length = 4
+-------+            +----+----+----+----+
                       [0]  [1]  [2]  [3]
```

A new array is filled with **default values** (`0`, `false`, `null`), never garbage. Those two facts, "the variable is a reference" and "the size is fixed", explain almost every edge case below.

## How it works

### Declaring, creating, initializing

```java
int[] a = new int[3];              // 3 zeros
int[] b = {10, 20, 30};            // shortcut: size and values
int[] c = new int[]{1, 2};         // same, usable anywhere
String[] names = new String[2];    // 2 nulls
boolean[] flags = new boolean[2];  // 2 falses
double[] ds = new double[2];       // 2 x 0.0
```

```java
System.out.println(Arrays.toString(a) + Arrays.toString(names)
    + Arrays.toString(flags) + Arrays.toString(ds));
System.out.println(b.length + " " + names.length);
```

```output
[0, 0, 0][null, null][false, false][0.0, 0.0]
3 2
```

| Element type | Default |
|---|---|
| `int`, `long`, `short`, `byte` | `0` |
| `double`, `float` | `0.0` |
| `char` | `'\u0000'` (the "null character") |
| `boolean` | `false` |
| any object (`String`, ...) | `null` |

Reading and writing uses square brackets and a zero-based index: `b[0]` is the first, `b[b.length - 1]` is the last.

### `length` is a field

```java
int[] data = {1, 2, 3};
for (int i = data.length - 1; i >= 0; i--) System.out.print(data[i] + " ");
```

```output
3 2 1 
```

Arrays use `.length` (no parentheses). Strings use `.length()` and collections use `.size()`. We will see the compile errors for mixing these up below.

### Looping: classic and enhanced `for`

```java
int sum = 0;
for (int i = 0; i < b.length; i++) sum += b[i];   // need the index?
for (int v : b) sum += v;                          // just the values
```

Use the enhanced `for` when you only need values; use the index loop when you need positions, want to modify elements, or loop backwards.

### Two-dimensional arrays

A 2D array is **an array of arrays**.

```java
int[][] grid = new int[2][3];     // 2 rows, 3 columns
grid[1][2] = 7;
System.out.println(Arrays.deepToString(grid));
```

```output
[[0, 0, 0], [0, 0, 7]]
```

```text
grid ---> [ row0 ] ---> [0, 0, 0]
          [ row1 ] ---> [0, 0, 7]
```

Because rows are separate arrays, they can have **different lengths** (a **jagged** array):

```java
int[][] jag = new int[3][];                 // rows not created yet
jag[0] = new int[1];
jag[1] = new int[]{1, 2};
System.out.println(Arrays.deepToString(jag));
int[][] lit = {{1}, {2, 3}, {4, 5, 6}};
System.out.println(lit.length + " " + lit[2].length);
```

```output
[[0], [1, 2], null]
3 3
```

`lit.length` is the number of rows; `lit[2].length` is the length of row 2.

### The `Arrays` utility class

`java.util.Arrays` has ready-made helpers. Always `import java.util.Arrays;`.

```java
int[] d = {5, 3, 9, 1};
Arrays.sort(d);
System.out.println(Arrays.toString(d));
System.out.println(Arrays.binarySearch(d, 5));
int[] f = new int[4];
Arrays.fill(f, 7);
System.out.println(Arrays.toString(f));
System.out.println(Arrays.toString(Arrays.copyOf(d, 6)));
System.out.println(Arrays.toString(Arrays.copyOf(d, 2)));
System.out.println(Arrays.toString(Arrays.copyOfRange(d, 1, 3)));
System.out.println(Arrays.equals(new int[]{1, 2}, new int[]{1, 2}));
```

```output
[1, 3, 5, 9]
2
[7, 7, 7, 7]
[1, 3, 5, 9, 0, 0]
[1, 3]
[3, 5]
true
```

| Method | What it does |
|---|---|
| `Arrays.toString(arr)` | readable text like `[1, 2, 3]` |
| `Arrays.deepToString(arr)` | same for nested arrays |
| `Arrays.sort(arr)` | sort in place (ascending); `sort(arr, from, to)` for a range |
| `Arrays.binarySearch(arr, key)` | fast search in a **sorted** array |
| `Arrays.fill(arr, v)` | set every element to `v` |
| `Arrays.copyOf(arr, n)` | new array of length `n` (pads with defaults or truncates) |
| `Arrays.copyOfRange(arr, from, to)` | copy `[from, to)` (to is exclusive) |
| `Arrays.equals(a, b)` / `deepEquals` | compare contents |
| `Arrays.asList(...)` | view an object array as a `List` (see edge cases) |
| `System.arraycopy(src, sp, dst, dp, n)` | fastest raw copy, handles overlap |

### Varargs preview

A method parameter written `int... nums` accepts any number of ints and treats them as an `int[]` inside:

```java
static int sum(int... nums) { int s = 0; for (int n : nums) s += n; return s; }
System.out.println(sum() + " " + sum(1) + " " + sum(1, 2, 3) + " " + sum(new int[]{4, 5}));
```

```output
0 1 6 9
```

We cover varargs properly in the Methods topic.

## Edge cases & gotchas

### `ArrayIndexOutOfBoundsException`

```java
int[] b = {10, 20, 30};
b[3] = 1;
b[-1] = 1;
```

```output
Index 3 out of bounds for length 3
Index -1 out of bounds for length 3
```

Valid indexes are `0` to `length - 1`. There is no "wrap around" and no "just give me zero" as in some languages. Java checks every access, so the program stops with an exception instead of corrupting memory (the C/C++ danger). The usual cause is `<=` instead of `<` in a loop.

### `NegativeArraySizeException`

```java
int[] neg = new int[-1];
```

```output
NASE -1
```

(The message is just the bad size, `-1`.) You can create an array of **size 0** (`new int[0]`); it is valid and empty. Returning an empty array instead of `null` from a method saves callers from NPEs.

### Array size must be an `int`

```java
int[] v = new int[2.5];   // possible lossy conversion from double to int
int[] u = new int[3L];    // possible lossy conversion from long to int
```

Indexes and sizes are `int`s, so the theoretical limit is about 2.1 billion elements. In practice you hit memory first (see below).

### Printing an array gives gibberish

```java
int[] b = {10, 20, 30};
System.out.println(b);                     // prints something like [I@76ed5528
System.out.println(Arrays.toString(b));    // [10, 20, 30]
```

`println(Object)` calls `toString()`, and arrays do not override it. The default `Object.toString()` prints the **type code** and a hash: `[I` means "array of int", `[Ljava.lang.String;` means "array of String", `[[I` means "2D int". The numbers after `@` change between runs. For 1D use `Arrays.toString`; for nested use `Arrays.deepToString`. (A `char[]` is special: `System.out.println(char[])` prints the characters, `hi`.)

:::warn
`Arrays.toString` on a 2D array prints the inner arrays as `[I@...` again. You need `deepToString`.
:::

### `==` and `.equals()` do not compare contents

```java
int[] x = {1, 2, 3}, y = {1, 2, 3};
System.out.println((x == y) + " " + x.equals(y) + " " + Arrays.equals(x, y));
int[][] g1 = {{1}}, g2 = {{1}};
System.out.println(Arrays.equals(g1, g2) + " " + Arrays.deepEquals(g1, g2));
```

```output
false false true
false true
```

`==` compares references (same array?). Arrays do not override `equals`, so `x.equals(y)` is also reference comparison. Use `Arrays.equals` for 1D and `Arrays.deepEquals` for nested arrays. (`Arrays.equals(g1, g2)` is false because it compares the *inner arrays by reference*.)

### Assigning an array copies the reference, not the data

```java
int[] x = {1, 2, 3};
int[] z = x;       // both names point at the SAME array
z[0] = 99;
System.out.println(x[0]);
```

```output
99
```

To get an independent copy use `x.clone()`, `Arrays.copyOf(x, x.length)` or `System.arraycopy`.

### `length` vs `length()` vs `size()`

```java
z.length()        // cannot find symbol: method length()   (array)
s.length          // cannot find symbol: variable length   (String)
list.length      // cannot find symbol: variable length   (List)
```

Array: field `length`. String: method `length()`. Collections: method `size()`. It is an historical inconsistency; you just have to memorise it.

### Arrays are covariant: `ArrayStoreException`

```java
Object[] objs = new String[2];   // legal! a String[] IS-A Object[]
objs[0] = 1;                     // compiles, but...
```

```output
ASE java.lang.Integer
```

The compiler lets you treat a `String[]` as an `Object[]`, so `objs[0] = 1` looks fine. But the real array only accepts Strings, and the JVM checks at runtime and throws `ArrayStoreException`. Generics (`List<String>` is **not** a `List<Object>`) were designed to avoid this problem.

### Arrays of objects start full of `null`

```java
String[] ns = new String[2];
System.out.println(ns[0].length());     // NullPointerException
int[][] holes = new int[2][];
holes[0][0] = 1;                        // NullPointerException (row not created)
```

```output
NPE
NPE2
```

`new String[2]` creates two empty *slots*, not two empty strings. You must put objects into them. The same goes for rows of `new int[2][]`.

### `clone()` is shallow: beware 2D arrays

```java
int[] b = {10, 20, 30};
int[] cl = b.clone(); cl[0] = -1;
System.out.println(b[0] + " " + cl[0]);

int[][] orig = {{1, 2}, {3, 4}};
int[][] shallow = orig.clone();
shallow[0][0] = 100;
System.out.println(orig[0][0]);

int[][] deep = new int[orig.length][];
for (int i = 0; i < orig.length; i++) deep[i] = orig[i].clone();
deep[1][1] = -5;
System.out.println(orig[1][1]);
```

```output
10 -1
100
4
```

For a flat primitive array `clone()` is a true copy. For a 2D array (or an array of objects) it copies only the **outer** array; the inner rows are shared, so changing `shallow[0][0]` changed `orig` too. Fix: clone each row (a "deep copy") as in the last lines. The same shallow behaviour applies to `Arrays.copyOf`.

### `Arrays.asList` surprises

```java
List<String> lst = Arrays.asList("a", "b", "c");
lst.set(0, "z");              // OK: write-through allowed
lst.add("d");                 // UnsupportedOperationException: fixed size!
String[] backing = {"x", "y"};
List<String> view = Arrays.asList(backing);
backing[0] = "CHANGED";
System.out.println(view);
```

```output
[CHANGED, y]
```

`Arrays.asList` does not copy: it returns a **fixed-size list view** over the array. You may `set` elements (and it changes the array), but `add`/`remove` throw `UnsupportedOperationException`. If you want a normal list, wrap it: `new ArrayList<>(Arrays.asList(...))`.

The primitive trap:

```java
int[] prim = {1, 2, 3};
List<int[]> wrong = Arrays.asList(prim);
System.out.println(wrong.size());
Integer[] bx = {1, 2, 3};
System.out.println(Arrays.asList(bx).size());
```

```output
1
3
```

`asList` needs an **object** array. An `int[]` is itself a single object, so you get a `List<int[]>` with **one** element (the whole array). Use `Integer[]`, or `Arrays.stream(prim).boxed().toList()`.

### `binarySearch` needs sorted input

```java
int[] d = {1, 3, 5, 9};
System.out.println(Arrays.binarySearch(d, 5) + " " + Arrays.binarySearch(d, 4)
    + " " + Arrays.binarySearch(d, 100) + " " + Arrays.binarySearch(d, 0));
int[] un = {5, 3, 9, 1};
System.out.println(Arrays.binarySearch(un, 1) + " " + Arrays.binarySearch(un, 9));
```

```output
2 -3 -5 -1
-1 2
```

If found, you get the index. If **not** found, you get `-(insertionPoint) - 1`: so `-3` means "not found; it would go at index 2". On the **unsorted** array, searching for `1` (which *is* in it) returns `-1`, and `9` happens to work by luck. The result is undefined; always `sort` first.

### Sorting objects needs `Comparable` (or a `Comparator`)

```java
Arrays.sort(new Plain[]{new Plain(), new Plain()});
```

```output
CCE class Arr$Plain cannot be cast to class java.lang.Comparable
```

`Arrays.sort(Object[])` uses `compareTo`, so the element class must implement `Comparable`. Otherwise you get a `ClassCastException` at runtime. For custom ordering pass a `Comparator`:

```java
String[] strs = {"pear", "Apple", "fig"};
Arrays.sort(strs);                                       // [Apple, fig, pear]
Arrays.sort(strs, Comparator.comparing(String::length)); // [fig, pear, Apple]
```

Note default String order is by character code, so uppercase letters sort **before** lowercase. Also, to sort primitives in descending order you need boxed types: `Integer[]` with `Collections.reverseOrder()`; there is no `sort(int[], Comparator)`.

### No generic array creation

```java
List<String>[] g = new List<String>[3];   // generic array creation
```

```output
E.java:3: error: generic array creation
```

Because arrays check types at runtime but generics are erased, the combination is unsafe. Use `List<List<String>>` instead, or (with an unchecked warning) `new List[3]`.

### Declaration styles and initializer limits

```java
int[] p, q;      // both are int[]
int r[], s;      // r is int[], s is just int  (!)
```

Put the brackets on the type (`int[]`) to avoid that trap. And the brace-only shortcut works only in the declaration:

```java
int[] y;
y = {1, 2};                 // ❌ illegal start of expression
y = new int[]{1, 2};        // ✅
int[] x = new int[3]{1,2,3};   // ❌ "both dimension expression and initialization"
```

### Running out of memory

```java
int[] big = new int[500_000_000];   // with -Xmx64m
```

```output
OOM: Java heap space
```

Arrays live on the heap and need one continuous block. A huge request throws `OutOfMemoryError`. Asking for near `Integer.MAX_VALUE` elements fails with `Requested array size exceeds VM limit`, since the JVM reserves a few header slots. Arrays are also fixed size: to "grow" one, make a bigger array and copy (`Arrays.copyOf`), which is exactly what `ArrayList` does for you.

### `copyOf` pads and truncates; `copyOfRange` end is exclusive

`Arrays.copyOf(d, 6)` of a 4-element array adds two zeros; `copyOf(d, 2)` keeps only the first two. In `copyOfRange(d, 1, 3)` you get indexes 1 and 2, not 3.

### `System.arraycopy` handles overlap

```java
int[] src = {1, 2, 3, 4, 5};
System.arraycopy(src, 0, src, 1, 4);    // shift right by one
System.out.println(Arrays.toString(src));
```

```output
[1, 1, 2, 3, 4]
```

It copies as if through a temporary buffer, so overlapping is safe. A manual left-to-right loop would smear the first value across everything.

## Recap

- An array is a fixed-size, zero-indexed, same-type sequence stored contiguously on the heap; the variable holds a reference.
- New arrays are filled with defaults: `0`, `false`, `null`.
- `arr.length` (field) for arrays, `s.length()` for Strings, `list.size()` for lists.
- Index errors give `ArrayIndexOutOfBoundsException`; a negative size gives `NegativeArraySizeException`.
- `=` copies the reference. `clone()` and `copyOf` copy one level only, so 2D arrays need a row-by-row copy.
- Use `Arrays.toString`, `deepToString`, `equals`, `deepEquals`, `sort`, `copyOf`.
- `Arrays.asList` returns a fixed-size view, and `Arrays.asList(int[])` gives a one-element list.
- `binarySearch` requires sorted data; object sorting requires `Comparable` or a `Comparator`.

## Check yourself

:::qa What does `System.out.println(new int[3]);` print?
Something like `[I@1b6d3586`: the type code (`[I` = int array) and an identity hash. It is not the contents. Use `Arrays.toString` to see `[0, 0, 0]`.
:::

:::qa After `int[][] a = {{1, 2}, {3, 4}}; int[][] b = a.clone(); b[0][0] = 9;` what is `a[0][0]`?
`9`. `clone()` on a 2D array is shallow: the outer array is copied, but both outer arrays point to the same inner row arrays.
:::

:::qa What is `Arrays.asList(new int[]{1, 2, 3}).size()`?
`1`. `asList` takes an object array; the `int[]` is a single object, so you get a `List<int[]>` containing the whole array. With `Integer[]` the size would be 3.
:::

:::qa `Object[] o = new String[1]; o[0] = 5;` compiles. What happens at runtime?
`ArrayStoreException: java.lang.Integer`. Arrays are covariant at compile time but remember their real element type at runtime and check every store.
:::

:::qa How can you safely add an element to the list returned by `Arrays.asList("a", "b")`?
You cannot: it is a fixed-size view and `add` throws `UnsupportedOperationException`. Copy it first: `new ArrayList<>(Arrays.asList("a", "b"))`.
:::
