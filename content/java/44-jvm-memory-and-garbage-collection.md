---
title: JVM Memory & Garbage Collection
summary: How the JVM lays out memory, loads classes and cleans up objects, and why Java apps still run out of memory.
level: advanced
---

## Why do we need this?

In C you call `malloc` to get memory and **must** call `free` to give it back. Forget once and you leak; free twice and you crash; use it after freeing and you corrupt data. Most serious security bugs in C programs come from exactly this.

Java removes that whole class of mistakes: you write `new`, and the JVM figures out when the object is no longer needed and reclaims it. That cleaner is the **garbage collector (GC)**.

But "automatic" does not mean "free of problems". In production you will meet these:

```text
Exception in thread "main" java.lang.OutOfMemoryError: Java heap space
```

- The app pauses for two seconds at random moments (a GC pause).
- Kubernetes kills your container (`OOMKilled`) even though the Java heap looks fine.
- Memory use climbs for days until the service falls over (a **leak**, yes, even in Java).

You cannot debug any of that without a mental model of *where* objects live, *how* the JVM decides what is garbage, and *which knobs* exist.

:::why
The JVM manages memory for you so you cannot forget to free it, but it still needs sensible sizing, and *you* can still hold on to objects you no longer need. Knowing the memory layout and GC basics lets you diagnose pauses, leaks and OutOfMemoryErrors instead of guessing.
:::

## The idea in plain words

Imagine a hotel. Guests (objects) check in at reception (`new`). Rooms are assigned automatically. Nobody checks guests out by hand. Instead, housekeeping (the GC) walks the corridors, and any room whose guest can no longer be reached by *anyone with a key* is cleaned and handed to the next guest.

Two important ideas:

1. **Reachability**: an object is alive if you can reach it by following references starting from "GC roots" (local variables on thread stacks, static fields, active threads). If no path exists, it is garbage.
2. **Most objects die young**: a temporary `String` in a loop lives for microseconds. So the JVM keeps newborn objects in a small nursery cleaned very often, and promotes the survivors to a big "old" area cleaned rarely. This is the **generational hypothesis**.

```text
 GC roots (stack variables, static fields, ...)
        │
        ▼
      [A] ──▶ [B] ──▶ [C]        reachable = alive
      
      [X] ──▶ [Y]                 no path from any root = garbage
```

## How it works

### JVM architecture in three boxes

```text
 .class files ─▶ [ Class Loader Subsystem ] ─▶ [ Runtime Data Areas ] ◀─▶ [ Execution Engine ]
                  load, link, initialise        heap, metaspace,           interpreter, JIT compiler,
                                                stacks, PC registers       garbage collector
```

### Class loading

When your code first needs a class, a **class loader** brings it in. Three phases:

1. **Loading**: find the `.class` bytes and create a `Class` object.
2. **Linking**: *verify* the bytecode is safe, *prepare* static fields (default values), *resolve* symbolic references.
3. **Initialization**: run static initializers and assign static field values.

Loaders form a chain and use **parent delegation**: before loading a class, a loader first asks its parent. That is why you cannot replace `java.lang.String` with your own version.

```text
  Bootstrap loader  (core java.base classes, written in native code)
        ▲
  Platform loader   (other JDK modules, e.g. java.sql)
        ▲
  Application loader (your classpath)
```

We can see this for real:

```java
System.out.println("String loader : " + String.class.getClassLoader());
System.out.println("java.sql loader: " + java.sql.Connection.class.getClassLoader());
System.out.println("My class loader: " + Loaders.class.getClassLoader());
System.out.println("parent of app  : " + Loaders.class.getClassLoader().getParent());
System.out.println("parent of that : " + Loaders.class.getClassLoader().getParent().getParent());
```

```output
String loader : null
java.sql loader: jdk.internal.loader.ClassLoaders$PlatformClassLoader@330bedb4
My class loader: jdk.internal.loader.ClassLoaders$AppClassLoader@2c854dc5
parent of app  : jdk.internal.loader.ClassLoaders$PlatformClassLoader@330bedb4
parent of that : null
```

`null` means the bootstrap loader (it has no Java object). Tomcat, Spring Boot's fat-jar launcher and dev-tools add their own loaders on top.

### Runtime data areas

| Area | Shared? | Holds | Typical error |
|---|---|---|---|
| **Heap** | all threads | All objects and arrays | `OutOfMemoryError: Java heap space` |
| **Metaspace** | all threads | Class metadata (not in the heap; native memory) | `OutOfMemoryError: Metaspace` |
| **Thread stack** | per thread | Frames: local variables, parameters, partial results | `StackOverflowError` |
| **PC register** | per thread | Address of the current bytecode instruction | (none) |
| **Native method stack** | per thread | Frames for native (C) calls | rare |
| **Code cache** | all threads | JIT-compiled machine code | "CodeCache is full" warning |
| **String pool** | all threads | Interned strings (lives on the heap since Java 7) | (part of heap) |

Plus *off-heap* memory used by direct `ByteBuffer`s, the JVM itself, GC data structures, and thread stacks.

**The heap**, with the generational layout used by most collectors:

```text
 Heap
 ┌───────────────────────────── Young generation ───────┬──────── Old generation ────────┐
 │  Eden (new objects)  │ Survivor S0 │ Survivor S1     │  long-lived objects            │
 └──────────────────────────────────────────────────────┴────────────────────────────────┘
   new ─▶ Eden ──minor GC──▶ Survivor ──(age threshold)──▶ Old
```

Each `new` normally just bumps a pointer inside a thread-private chunk of Eden called a **TLAB** (thread-local allocation buffer), so allocation is as cheap as incrementing a number and needs no locking.

**Stack frames**: every method call pushes a frame holding its locals; return pops it. Local primitives live there. A local *reference* variable lives on the stack, but the object it points to usually lives on the heap. With **escape analysis**, the JIT can notice an object never leaves its method and avoid allocating it on the heap at all (scalar replacement).

### Reachability and GC roots

The roots are: local variables and parameters in live stack frames, static fields of loaded classes, active threads, JNI references. Everything reachable from a root is alive. This also means **cycles are not a problem**: two objects pointing at each other but unreachable from roots are both garbage (unlike pure reference counting).

### GC algorithms

- **Mark**: walk from the roots, marking reachable objects.
- **Sweep**: free the unmarked ones (leaves holes: *fragmentation*).
- **Compact**: slide survivors together so free space is contiguous. 
- **Copy**: copy survivors to an empty area and discard the old one (used for young generation).

| Collection | Cleans | Frequency | Pause |
|---|---|---|---|
| **Minor GC** | Young generation only | Often (every few ms to seconds) | Short |
| **Major / mixed GC** | Old (or part of old) | Rare | Longer |
| **Full GC** | Whole heap (and metaspace) | Last resort | Longest |

During some phases the JVM must pause every application thread so objects do not change under the collector. That is a **stop-the-world (STW)** pause. Modern collectors work hard to shrink or avoid it.

### Collectors and when to pick them

| Collector | Flag | Character | Choose when |
|---|---|---|---|
| **Serial** | `-XX:+UseSerialGC` | Single thread, simple | Tiny heaps, single-core containers, CLIs |
| **Parallel** | `-XX:+UseParallelGC` | Many threads, max throughput | Batch jobs where total time matters more than pauses |
| **G1** | `-XX:+UseG1GC` (default since 9) | Heap split into regions, targets a pause time | General-purpose servers (most Spring apps) |
| **ZGC** | `-XX:+UseZGC` (`-XX:+ZGenerational` in 21) | Concurrent, pauses well under a millisecond, huge heaps | Latency-critical, big heaps |
| **Shenandoah** | `-XX:+UseShenandoahGC` | Concurrent compaction, low pauses | Low latency (available in some OpenJDK builds) |

G1 is chosen automatically on machines with at least 2 CPUs and about 1.8 GB of memory; otherwise the JVM picks Serial.

### Important flags

| Flag | Meaning |
|---|---|
| `-Xms512m` / `-Xmx2g` | Initial / maximum heap size |
| `-Xss512k` | Stack size per thread |
| `-XX:MaxMetaspaceSize=256m` | Cap on class metadata |
| `-XX:MaxDirectMemorySize=...` | Cap on direct buffers |
| `-XX:+HeapDumpOnOutOfMemoryError` | Write a heap dump file when OOM happens |
| `-XX:HeapDumpPath=/tmp` | Where to write it |
| `-Xlog:gc` | Print one line per GC (Java 9+) |
| `-XX:MaxRAMPercentage=75` | Heap as % of container memory |

You can see the sizing the JVM picked:

```java
Runtime r = Runtime.getRuntime();
System.out.println("max   = " + r.maxMemory() / 1024 / 1024 + " MB");
System.out.println("total = " + r.totalMemory() / 1024 / 1024 + " MB");
System.out.println("free  = " + r.freeMemory() / 1024 / 1024 + " MB");
```

```output
max   = 4608 MB
total = 292 MB
free  = 289 MB
```

(Run on an 18 GB machine: the default max heap is a quarter of physical RAM.) With `java -Xms64m -Xmx128m Mem`:

```output
max   = 128 MB
total = 66 MB
free  = 63 MB
```

### Watching the GC work

```java
Object o = null;
for (int i = 0; i < 3_000_000; i++) o = new byte[1024];   // lots of short-lived garbage
```

Run with `java -Xmx64m -Xlog:gc Churn`:

```output
[0.003s][info][gc] Using G1
[0.016s][info][gc] GC(0) Pause Young (Normal) (G1 Evacuation Pause) 24M->1M(64M) 0.291ms
[0.020s][info][gc] GC(1) Pause Young (Normal) (G1 Evacuation Pause) 38M->1M(64M) 0.180ms
[0.022s][info][gc] GC(2) Pause Young (Normal) (G1 Evacuation Pause) 38M->1M(64M) 0.134ms
done
```

Read `24M->1M(64M)`: the heap used 24 MB before the GC, 1 MB after (almost everything was garbage), out of 64 MB capacity. The pause was 0.29 ms. This is the generational hypothesis in action.

### Tools

| Tool | Use |
|---|---|
| `jps` | List running Java processes and pids |
| `jcmd <pid> <command>` | Swiss-army knife: `GC.heap_info`, `Thread.print`, `GC.heap_dump`, `VM.flags` |
| `jstat -gcutil <pid> 1000` | GC statistics every second |
| `jmap -histo:live <pid>` | Count objects by class |
| `jmap -dump:live,format=b,file=heap.hprof <pid>` | Heap dump (analyse in Eclipse MAT / VisualVM) |
| `jstack <pid>` | Thread dump (deadlocks, stuck threads) |
| Java Flight Recorder (JFR) | Low-overhead production profiler: `-XX:StartFlightRecording` |
| VisualVM, JConsole | GUI monitoring |

A real `jmap -histo:live` of a program holding 50,000 `Customer` objects with a 1000-byte array each:

```output
 num     #instances         #bytes  class name (module)
-------------------------------------------------------
   1:         57868       51148056  [B (java.base@21.0.12.1)
   2:         50000         800000  Hist$Customer
   3:          1062         414152  [Ljava.lang.Object; (java.base@21.0.12.1)
```

`[B` is a `byte[]`: 51 MB. The histogram points straight at the suspect classes. And `jcmd <pid> GC.heap_info` shows the live layout:

```output
 garbage-first heap   total 204800K, used 52035K [0x00000006e0000000, 0x0000000800000000)
  region size 4096K, 0 young (0K), 0 survivors (0K)
 Metaspace       used 358K, committed 512K, reserved 1114112K
```

### Containers

Modern JVMs read the container's cgroup limits, so `availableProcessors()` and the default max heap (25% of the container limit) respect them. Because 25% is conservative, apps in containers often set `-XX:MaxRAMPercentage=70` or `75`.

## Edge cases & gotchas

### Memory leaks exist in Java

A leak in Java means: objects you no longer need are still **reachable**, so the GC is not allowed to free them. Typical causes:

- **Static collections** that only grow (`static List`, `static Map` used as cache).
- **Caches without eviction** (use Caffeine/Guava with size limits and expiry).
- **Listeners/callbacks never unregistered**.
- **`ThreadLocal` values in thread pools** never removed.
- **Unclosed resources**: streams, connections, sockets (each holds native memory and file handles).
- **Inner class references**: a non-static inner class (or anonymous class/lambda) holds a hidden reference to its outer object and keeps it alive.

The simplest possible leak and what it does:

```java
static final List<byte[]> CACHE = new ArrayList<>();        // lives as long as the class
while (true) CACHE.add(new byte[100 * 1024]);               // never removed
```

```output
after 30 MB: java.lang.OutOfMemoryError: Java heap space
```

(We caught the error to print it; with a 32 MB heap the program died after about 30 MB of cache. Without the catch, the JVM may even fail while trying to print the stack trace, as it did in one of our runs: `OutOfMemoryError thrown from the UncaughtExceptionHandler`.)

### The different `OutOfMemoryError` messages

| Message | Meaning | Typical fix |
|---|---|---|
| `Java heap space` | Heap is full of reachable objects | Find the leak (heap dump), or raise `-Xmx` |
| `GC overhead limit exceeded` | JVM spends >98% of time in GC and recovers <2% | Same as above; a sign you are almost out |
| `Metaspace` | Too many classes (class-loader leak, endless dynamic class generation) | Fix the leak; cap with `MaxMetaspaceSize` |
| `unable to create native thread` | OS refused another thread: too many threads or low process limits/memory | Fewer threads, pools, smaller `-Xss` |
| `Direct buffer memory` | Off-heap `ByteBuffer.allocateDirect` limit reached | Release/reuse buffers, raise `-XX:MaxDirectMemorySize` |

Real messages we triggered:

```output
Exception in thread "main" java.lang.OutOfMemoryError: Metaspace
    at java.base/java.lang.ClassLoader.defineClass1(Native Method)
```

```output
Exception in thread "main" java.lang.OutOfMemoryError: GC overhead limit exceeded
    at java.base/java.lang.Integer.valueOf(Integer.java:1083)
```

```output
Exception in thread "main" java.lang.OutOfMemoryError: Cannot reserve 10485760 bytes of direct buffer memory (allocated: 62914560, limit: 67108864)
```

(The Metaspace run defined the same tiny class again and again in a new class loader with `-XX:MaxMetaspaceSize=16m`; the "GC overhead" run filled a `HashMap` with `-Xmx16m -XX:+UseParallelGC`. Note that `GC overhead limit exceeded` is a Parallel/Serial collector message; G1 usually reports plain `Java heap space`.)

### `StackOverflowError`

Each thread stack has a fixed size. Infinite or very deep recursion fills it:

```java
static int depth = 0;
static void down() { depth++; down(); }
```

```output
StackOverflowError at depth 43163
```

With `-Xss256k` the same code overflowed at depth `1479`; with `-Xss4m` at `95404` (numbers vary by machine and JIT state). Fixes: make the recursion finite, convert to a loop, or (rarely) raise `-Xss`. It is an `Error`, not an `Exception`; do not try to "handle" it.

### `System.gc()` is only a hint

It *requests* a full collection. The JVM may ignore it (`-XX:+DisableExplicitGC`) or do it, causing a long pause. Never sprinkle it in code. Some libraries call it at odd moments, so if you see unexplained Full GCs in logs, search for it.

### Finalizers and `Cleaner`: do not rely on them

`finalize()` is deprecated for removal: no guarantee *when* (or if) it runs, it slows GC, and it can resurrect objects. The replacement `java.lang.ref.Cleaner` runs a cleanup action after an object becomes unreachable (we saw `cleaner action ran`), but timing is still unpredictable. For anything that matters (files, sockets, locks), use try-with-resources and `AutoCloseable`; use `Cleaner` only as a safety net.

### Soft, weak and phantom references

| Type | Cleared when | Use |
|---|---|---|
| Strong | never while reachable | normal references |
| `SoftReference` | memory is tight | memory-sensitive caches |
| `WeakReference` | at the next GC if only weakly reachable | canonicalizing maps, metadata |
| `PhantomReference` | after finalization, for cleanup bookkeeping | what `Cleaner` is built on |

```java
WeakReference<Object> weak = new WeakReference<>(new Object());
SoftReference<Object> soft = new SoftReference<>(new Object());
System.gc();
WeakHashMap<Object, String> wm = new WeakHashMap<>();
Object key = new Object(); wm.put(key, "meta"); wm.put(new Object(), "orphan");
System.gc();   // size is now 1: the orphan key had no strong reference
```

```output
weak after gc: null | soft after gc: still there
WeakHashMap size after gc: 1
after dropping last strong key: 0
```

`WeakHashMap` entries vanish when the key is no longer strongly referenced elsewhere. Careful: if the *value* strongly references the key, the entry never goes away.

### String interning and autoboxing churn

`String.intern()` stores one canonical copy in the string pool (on the heap since Java 7). Interning millions of distinct strings fills the pool (a table that has a fixed number of buckets, tunable with `-XX:StringTableSize`). Boxing in hot loops creates garbage:

```java
Long total = 0L;
for (int i = 0; i < 50_000_000; i++) total += i;   // allocates a new Long almost every iteration
```

Using `long total` removes all that garbage. Typical effect: more frequent minor GCs and slower code. Look for `java.lang.Integer`/`Long` at the top of `jmap -histo`.

### Humongous objects in G1

G1 splits the heap into equal regions (1 to 32 MB; 4 MB in the `jcmd` output above, 1 MB with `-Xmx64m`). Any object larger than **half a region** is *humongous*: it is allocated directly in contiguous old regions, is expensive, and large ones can cause fragmentation and extra Full GCs. If your service reads big files into one `byte[]` or builds huge `ArrayList`s, stream or chunk the data, or raise the region size (`-XX:G1HeapRegionSize`).

### Heap vs container limit: `OOMKilled` with a healthy heap

`-Xmx` limits only the **heap**. The process also uses Metaspace, thread stacks (1 MB x number of threads), code cache, direct buffers, GC structures and native libraries. If heap (say 90% of a 1 GB limit) plus all that exceeds the container limit, the **Linux OOM killer** kills the process, with no Java exception at all: exit code 137, `OOMKilled`. Leave headroom: heap at 50 to 75% of the container memory, and check *non-heap* usage with `jcmd <pid> VM.native_memory` (needs `-XX:NativeMemoryTracking=summary`).

### Production sizing: `-Xms` = `-Xmx` and the tuning warning

Setting initial and maximum heap equal avoids pauses caused by growing/shrinking the heap and makes memory use predictable. But **do not tune first**. The defaults are good. Measure with GC logs and a realistic load, change one flag at a time, and prefer fixing allocation-heavy code over inventing exotic flags.

### Compressed oops and the ~32 GB threshold

With heaps under about 32 GB, the JVM stores object references in 32 bits ("compressed oops") instead of 64, saving a lot of memory. Cross the threshold and every reference doubles in size:

```bash
java -Xmx16g -XX:+PrintFlagsFinal -version | grep UseCompressedOops
java -Xmx40g -XX:+PrintFlagsFinal -version | grep UseCompressedOops
```

```output
     bool UseCompressedOops     = true     {product lp64_product} {ergonomic}
     bool UseCompressedOops     = false    {product lp64_product} {default}
```

(Columns trimmed; first line is the 16 GB run, second the 40 GB run.) A 40 GB heap can hold *less* than a 31 GB one in some workloads. Stay at or below roughly 31 GB unless you truly need more, or consider ZGC.

### Class-loader leaks and hot redeploy

A class stays loaded as long as its class loader is reachable, and a loader is kept alive by *any* object of its classes. In an application server, redeploying a WAR creates a new loader. If something outside the app (a static in the server, a thread, a `ThreadLocal`, a JDBC driver registration) still references one of your objects, the entire old loader and *all its classes* stay in Metaspace. Repeat a few redeploys and you get `OutOfMemoryError: Metaspace`. Spring Boot DevTools' restart loader has the same risk. Remedy: clean up threads, drivers, `ThreadLocal`s and listeners on shutdown.

### Benchmarks lie without warm-up

The JVM starts by *interpreting* bytecode, then the JIT compiles hot methods, then it recompiles more aggressively. A quick `System.nanoTime()` around a loop mostly measures the interpreter and JIT, and the JIT may delete code whose result you never use (our primitive-sum loop reported `0 ms` for exactly that reason). Use **JMH** (Java Microbenchmark Harness) for honest numbers.

### Class initialization is lazy and exact

```java
static class A { static { System.out.println("A initialized"); }
                 static final int CONST = 5; static int x = 7; }
System.out.println("constant: " + A.CONST);
System.out.println("now x: " + A.x);
```

```output
constant: 5
A initialized
now x: 7
```

`CONST` is a compile-time constant, inlined by `javac`, so reading it does not even load `A`. Touching a normal static field does.

## Recap

- The JVM allocates objects on the heap and frees them when they are unreachable from GC roots; cycles are fine.
- Memory areas: heap (young + old), Metaspace (class metadata), thread stacks, code cache, and off-heap buffers.
- Most objects die young, so minor GCs are cheap and frequent; Full GCs are rare and costly. Stop-the-world pauses are what you tune for.
- G1 is the default; use Parallel for throughput, ZGC/Shenandoah for very low pauses.
- Java leaks = unintended references (static collections, caches, listeners, `ThreadLocal`, class loaders).
- Know the OOM messages: heap space, GC overhead, Metaspace, native thread, direct buffer. `StackOverflowError` is a different thing.
- `-Xmx` is not the whole process memory; leave headroom in containers.
- Tools: `-Xlog:gc`, `jcmd`, `jmap -histo`, `jstat`, `jstack`, heap dumps, JFR. Do not tune before measuring.

## Check yourself

:::qa Two objects reference each other, and nothing else references them. Are they garbage collected?
Yes. Java collectors use reachability from GC roots, not reference counting. A cycle that is not reachable from any root is garbage.
:::

:::qa Your Spring Boot container has a 1 GB limit and `-Xmx900m`. It gets killed with exit code 137 but no `OutOfMemoryError` in the logs. Why?
The Linux OOM killer ended the process because total memory (heap + Metaspace + thread stacks + code cache + direct buffers + native) exceeded the container limit. The Java heap itself was not exhausted, so no Java exception occurred. Lower `-Xmx` (or use `MaxRAMPercentage` around 60 to 75) to leave room for non-heap memory.
:::

:::qa How can a Java program that is "garbage collected" still have a memory leak?
If unneeded objects remain reachable, for example through a static collection, a cache without eviction, a registered listener, a `ThreadLocal` in a pooled thread, or a class loader that is still referenced. The GC only frees *unreachable* objects, so reachable-but-useless ones accumulate until `OutOfMemoryError`.
:::

:::qa What is the difference between `OutOfMemoryError: Java heap space` and `StackOverflowError`?
The first means the heap (where objects live) is full of reachable objects. The second means one thread's call stack overflowed, usually from runaway recursion; it is governed by `-Xss`. Raising `-Xmx` does nothing for a stack overflow.
:::

:::qa Does `System.gc()` guarantee that garbage is collected right now?
No. It is a request the JVM may ignore (and it can be disabled with `-XX:+DisableExplicitGC`). If honoured, it usually triggers a full, stop-the-world collection, which is exactly what you want to avoid. Design code so it is never needed.
:::
