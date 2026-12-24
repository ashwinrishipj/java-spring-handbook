---
title: Reflection & Annotations
summary: How frameworks inspect and use classes at runtime, with custom annotations, dynamic proxies and the traps involved.
level: advanced
---

## Why do we need this?

You write `@Component class UserService {}`. At startup Spring finds it, creates an instance, fills its `@Autowired` fields and wires it into other beans. Spring has never seen your class when it was compiled. JUnit finds every method marked `@Test` and runs it. Jackson turns JSON into a `User` object by writing into fields it learned about at runtime.

How? Normal Java code needs to know class and method names **at compile time**:

```java
// ❌ a framework cannot write this: it does not know your class names
UserService s = new UserService();
s.setRepo(new UserRepo());
s.start();
```

A framework author has to write code that works for classes that do not exist yet. They need a way to ask at runtime: "What classes are on the classpath? What fields does this class have? Is this method annotated with `@Test`? Please create an instance and call it."

That ability is **reflection**. The labels you stick on classes to guide frameworks are **annotations**.

:::why
Reflection lets code inspect and use classes it has never seen at compile time; annotations are the metadata that tells frameworks what to do. Together they power Spring, JUnit, Jackson, Hibernate and most "magic" you meet in Java.
:::

## The idea in plain words

Normally you use a machine by pressing its buttons (calling methods you know about). Reflection is the **service manual** attached to every class: it lists all buttons, dials and hidden panels, and lets you press any of them by *name*, even locked ones (private members) if you have the key (`setAccessible`).

- `Class<?>` is the manual of a class.
- `Field`, `Method`, `Constructor` are entries in it.
- An annotation is a **sticky note** on a class, method or field: `@Test`, `@Component`. By itself a sticky note does nothing. Some other code has to read the notes and act.

```text
  your code:        @Component class Repo { }        (sticky note)
                           │
  framework (at runtime):  scan classes ─▶ find notes ─▶ new Repo() ─▶ inject ─▶ register
                           (reflection reads the note and acts on it)
```

## How it works

### Getting a `Class` object (three ways)

```java
Class<?> c1 = Service.class;                       // 1. class literal (compile-time known)
Class<?> c2 = new Service().getClass();            // 2. from an instance
Class<?> c3 = Class.forName("R1$Service");         // 3. from a name string (runtime!)
System.out.println((c1 == c2) + " " + (c2 == c3));
System.out.println(c1.getName() + " / " + c1.getSimpleName());
```

```output
true true
R1$Service / Service
```

There is exactly one `Class` object per class (per class loader), so `==` works. Way 3 is the one frameworks use: they read class names from config or scan files.

### Inspecting a class

```java
c.getDeclaredFields();        // all fields declared in THIS class (any visibility)
c.getDeclaredMethods();       // all methods declared here
c.getDeclaredConstructors();
c.getFields(); c.getMethods();      // PUBLIC only, but including inherited
c.getSuperclass(); c.getInterfaces();
c.getModifiers();             // int bit flags; decode with Modifier.toString / isStatic ...
c.getAnnotations();
c.getRecordComponents();      // for records
```

### Creating objects and calling methods

```java
Object svc = Service.class.getDeclaredConstructor().newInstance();

Method m = Service.class.getMethod("greet", String.class, int.class);
System.out.println(m.invoke(svc, "ab", 3));        // ababab

Method parse = Integer.class.getMethod("parseInt", String.class);
System.out.println(parse.invoke(null, "123"));     // static method: instance is null
```

```output
ababab
123
```

### Private members and `setAccessible`

```java
Field secret = Service.class.getDeclaredField("secret");
secret.setAccessible(true);                  // "I have the key"
System.out.println("secret = " + secret.get(svc));   // secret = 42

Method hidden = Service.class.getDeclaredMethod("hidden");
hidden.setAccessible(true);
System.out.println(hidden.invoke(svc));              // hidden!
```

This is how Jackson sets private fields, how Hibernate fills entities, and how Spring injects `@Autowired private` fields.

### Custom annotations

```java
@Retention(RetentionPolicy.RUNTIME)     // keep it in the .class file AND visible at runtime
@Target(ElementType.METHOD)             // where it may be placed
@interface Test {
    String name() default "";           // element with a default value
}
```

| Meta-annotation | Meaning |
|---|---|
| `@Retention` | `SOURCE` (compiler only), `CLASS` (in `.class` file, **default**, not visible at runtime), `RUNTIME` (visible to reflection) |
| `@Target` | `TYPE`, `FIELD`, `METHOD`, `PARAMETER`, `CONSTRUCTOR`, ... |
| `@Inherited` | A class annotation is inherited by subclasses (classes only!) |
| `@Repeatable` | The annotation may be placed several times |
| `@Documented` | Include in Javadoc |

Annotation elements can only be primitives, `String`, `Class`, enums, other annotations, or arrays of those. No `null` allowed as a default.

### A tiny framework: dependency injection + a test runner

Everything below is reflection plus annotations. It does what Spring and JUnit do, in about 15 lines.

```java
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.TYPE)   @interface Component { }
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.FIELD)  @interface Inject { }
@Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) @interface Test { String name() default ""; }

@Component static class Repo { public String find() { return "data"; } }
@Component static class Service {
    @Inject private Repo repo;
    @Test(name = "finds data") public void t1() { System.out.println("  t1 uses " + repo.find()); }
    @Test public void t2() { throw new IllegalStateException("t2 broke"); }
}

// 1. create every @Component
Map<Class<?>, Object> beans = new LinkedHashMap<>();
for (Class<?> k : List.of(Repo.class, Service.class))
    if (k.isAnnotationPresent(Component.class))
        beans.put(k, k.getDeclaredConstructor().newInstance());

// 2. inject every @Inject field
for (Object bean : beans.values())
    for (Field f : bean.getClass().getDeclaredFields())
        if (f.isAnnotationPresent(Inject.class)) {
            f.setAccessible(true);
            f.set(bean, beans.get(f.getType()));
        }

// 3. run every @Test method
Object svc = beans.get(Service.class);
for (Method m : svc.getClass().getDeclaredMethods()) {
    Test t = m.getAnnotation(Test.class);
    if (t == null) continue;
    try { m.invoke(svc); System.out.println("PASS " + m.getName() + " " + t.name()); }
    catch (InvocationTargetException e) {
        System.out.println("FAIL " + m.getName() + ": real cause=" + e.getCause());
    }
}
```

```output
beans: [Repo, Service]
  t1 uses data
PASS t1 finds data
FAIL t2: wrapper=InvocationTargetException, real cause=java.lang.IllegalStateException: t2 broke
```

Real Spring does the same thing with extra work: it *scans* the classpath for classes instead of using a list, resolves dependency order, handles scopes, and so on.

### Dynamic proxies: the engine behind Spring AOP, `@Transactional`, Spring Data

`java.lang.reflect.Proxy` creates, at runtime, a class that implements your interfaces. Every call goes to one `InvocationHandler`, where you can add behaviour before/after the real call.

```java
interface Greeter { String greet(String n); void fail(); }

static <T> T logging(T target, Class<T> iface) {
    return (T) Proxy.newProxyInstance(iface.getClassLoader(), new Class<?>[]{iface},
        (proxy, m, args) -> {
            System.out.println("-> before " + m.getName());
            try { return m.invoke(target, args); }
            catch (InvocationTargetException e) {
                System.out.println("-> failed: " + e.getCause().getMessage());
                throw e.getCause();                         // rethrow the REAL exception
            }
            finally { System.out.println("-> after " + m.getName()); }
        });
}

Greeter g = logging(new Real(), Greeter.class);
System.out.println(g.greet("Ann"));
g.fail();
```

```output
-> before greet
-> after greet
Hello Ann
-> before fail
-> failed: real failure
-> after fail
caller got real failure
```

Replace the `println`s with "open transaction / commit / roll back" and you have `@Transactional`. Spring Data's `UserRepository extends JpaRepository` works the same way: you only write the interface; Spring generates a proxy whose handler builds the query from the method name.

### Annotation processing at compile time

Reflection reads annotations at **runtime**. *Annotation processors* (`javax.annotation.processing`) read them at **compile time** and can generate new source files or fail the build. **Lombok** (`@Getter`, `@Builder`) and **MapStruct** (`@Mapper`) work this way. Because the generated code is plain Java, it has no runtime reflection cost.

### `ServiceLoader` and method handles (brief)

- `ServiceLoader.load(PaymentProvider.class)` finds implementations listed under `META-INF/services/` (or `provides ... with` in `module-info.java`) at runtime. A plugin mechanism built on the same idea: look up classes by name.
- `MethodHandle` (`java.lang.invoke`) is a faster, type-checked-at-lookup alternative to `Method.invoke`, which the JIT can optimise much better:

```java
MethodHandle mh = MethodHandles.lookup()
    .findVirtual(String.class, "toUpperCase", MethodType.methodType(String.class));
String s = (String) mh.invokeExact("hello");     // HELLO
```

## Edge cases & gotchas

### Reflection is slower and not compile-time checked

A typo in a method name compiles perfectly and blows up at runtime:

```java
c1.getMethod("gret", String.class, int.class);
c1.getMethod("greet", String.class, Integer.class);   // Integer is not int!
```

```output
typo -> NoSuchMethodException: R1$Service.gret(java.lang.String,int)
Integer vs int -> R1$Service.greet(java.lang.String,java.lang.Integer)
```

Refactoring tools do not rename strings, and the compiler cannot help. Performance: in a micro-test of 5 million calls, direct calls took about 2 to 14 ms and `Method.invoke` about 40 to 70 ms (noisy: JIT warm-up affects both, see the JVM topic). Reflection is "slower" but fine for startup wiring; avoid it in tight loops.

**Cache `Method`/`Field` objects.** Looking one up is the expensive part: one million `getMethod` calls took 16 ms in our run, and each returns a *copy* of the method object.

### `setAccessible` and the module system

Without `setAccessible(true)`, touching a private member from *another class* fails:

```java
Constructor<Person> ctor = Person.class.getDeclaredConstructor();   // private Person() {}
ctor.newInstance();
```

```output
private ctor: class R2 cannot access a member of class Person with modifiers "private"
```

Surprise for experiments: if you test from a *nested class of the same outer class* (as in a single-file demo), private access can succeed even without `setAccessible`, because nested classes are "nestmates". Test with separate top-level classes.

Since Java 9 (modules) and strictly since Java 17, you also cannot open the private innards of JDK classes:

```java
Field f = String.class.getDeclaredField("value");
f.setAccessible(true);
```

```output
java.lang.reflect.InaccessibleObjectException: Unable to make field private final byte[] java.lang.String.value accessible: module java.base does not "opens java.lang" to unnamed module @78308db1
```

You can punch a hole with `--add-opens java.base/java.lang=ALL-UNNAMED`; some old libraries require it. Prefer upgrading the library.

### `getMethods()` vs `getDeclaredMethods()`

| | Includes | Excludes |
|---|---|---|
| `getMethods()` | **public** methods, including inherited (from `Object` and superclasses/interfaces) | private, protected, package-private |
| `getDeclaredMethods()` | **all** methods declared in this class | inherited methods |

Our run: `getMethods` had `hashCode` (inherited from `Object`) and no `hidden()`; `getDeclaredMethods` had `hidden()` but not `hashCode`. The same split applies to fields and constructors. To scan a whole hierarchy you must loop up `getSuperclass()` with `getDeclaredFields()`.

### `InvocationTargetException` wraps the real exception

When the method you invoked throws, `invoke` throws `InvocationTargetException`, and the actual error is `getCause()`:

```output
FAIL t2: wrapper=InvocationTargetException, real cause=java.lang.IllegalStateException: t2 broke
```

Always unwrap it, or your error messages will say useless things like `null`. (`e.getMessage()` on the wrapper is `null`.) In proxies, rethrow `e.getCause()` as shown, so callers see the original exception type. Other reflective exceptions: `IllegalAccessException` (no access), `IllegalArgumentException` ("argument type mismatch" for wrong parameter types), `InstantiationException` (abstract class).

### Annotations do nothing by themselves

`@Test` on a method has no effect unless some code reads it. A new Spring developer who adds `@Transactional` to a class that is not a Spring bean gets *no transaction*, and no error. Always ask: "who reads this annotation, and when?"

### Forgetting `@Retention(RUNTIME)`

The default retention is `CLASS`: the annotation is stored in the `.class` file but the JVM does not expose it to reflection:

```java
@interface Forgot { String value(); }                         // default retention
@Retention(RetentionPolicy.RUNTIME) @interface Seen { String value() default "x"; }

@Forgot("hi") @Seen static class Target { }
```

```output
Forgot visible? false, Seen visible? true
default element: x
```

If your framework "does not find" your annotation, check the retention first. The same trap exists with `@Target`: placing an annotation where it is not allowed is a compile error.

### `@Inherited` only works for classes, and annotations on interface methods are not inherited

```java
@Inh @NotInh static class Parent { }          // @Inh is marked @Inherited
static class Child extends Parent { }

interface Api { @Seen("on interface") void run(); }
static class Impl implements Api { public void run() { } }
```

```output
Child @Inherited: true, @NotInh: false
impl method annotation: null
interface method annotation: @R3.Seen("on interface")
```

`@Inherited` applies to *class* annotations, from superclass to subclass only (not from interfaces). Method annotations are never inherited by overriding methods, and annotations on interface methods do not appear on the implementing method. Spring's `AnnotationUtils`/`MergedAnnotations` search the hierarchy for you.

### `@Repeatable` is stored in a container

```java
@Role("admin") @Role("user") static class Multi { }
Multi.class.getAnnotation(Role.class);            // null! it is wrapped in @Roles
Multi.class.getAnnotationsByType(Role.class);     // 2 elements: use this
```

### Generics are erased

At runtime a `List<String>` is just a `List`. Reflection can still read generic information **declared in signatures** (fields, method parameters, superclass declarations), but not the type argument of an *instance*:

```java
class Holder { List<String> names; }
Field names = Holder.class.getDeclaredField("names");
System.out.println("raw: " + names.getType() + " | generic: " + names.getGenericType());
```

```output
raw: interface java.util.List | generic: java.util.List<java.lang.String>
```

That is how Jackson can read `List<User>` from a field but needs a `TypeReference` to deserialize into a local variable's generic type.

### `final` fields and constants

```java
Field id = Person.class.getDeclaredField("id"); id.setAccessible(true);
id.set(p, 99);                                 // allowed for instance final fields (!)
System.out.println(p.getId() + " | " + id.get(p));
Field c = Person.class.getDeclaredField("CONST"); c.setAccessible(true);
c.set(null, "z");                              // static final
```

```output
final field via getId(): 7 | via reflection: 99
static final: Can not set static final java.lang.String field Person.CONST to java.lang.String
```

An instance `final` field can be changed after `setAccessible(true)` (it is not allowed for records, hidden classes, and the JDK may restrict it further in the future). Worse, a `final int id = 7` with a *constant* initializer was **inlined** by the compiler at every use: `getId()` still returned `7` while reflection read `99`. Static `final` fields cannot be changed this way. Do not rely on any of this; it breaks immutability guarantees and the JIT assumptions.

### Reflection breaks singletons, enums stay safe

A "private constructor" is only a compile-time barrier:

```java
ctor.setAccessible(true);
Person another = ctor.newInstance();      // a second "singleton"!
```

Enums are protected by the JVM:

```output
Cannot reflectively create enum objects
```

That is one more reason to implement singletons as enums. Immutable classes are also at the mercy of reflection (above). Treat reflection access as trusted-code only.

### `Class.forName` triggers static initialization

```java
Class<?> c = Class.forName("P1$Stats");   // runs static initializer
Class<?> d = Stats.class;                   // does NOT
```

```output
Stats static init
```

(only one line printed: from `forName`, not from the `.class` literal.) This is how old JDBC code did `Class.forName("com.mysql.jdbc.Driver")` to register a driver. If the name is wrong you get `ClassNotFoundException`; a class whose static initializer throws gives `ExceptionInInitializerError`.

### Proxies: interfaces only (JDK) vs CGLIB for classes

```java
Proxy.newProxyInstance(loader, new Class<?>[]{Real.class}, handler);
```

```output
Proxy of class -> P1$Real is not an interface
```

`java.lang.reflect.Proxy` can only implement **interfaces**; the proxy is not an instance of your `Real` class (`g instanceof Real` is `false`). To proxy a concrete class, Spring uses **CGLIB** (or ByteBuddy), which generates a *subclass*. Consequently a `final` class or `final` method cannot be proxied, and `@Transactional` on a `final` method is silently ignored. A `private` or self-called method (`this.other()`) bypasses the proxy completely, a classic Spring pitfall we meet again in the AOP topic.

### GraalVM native image needs reflection hints

Native image does ahead-of-time analysis and removes everything it cannot prove is used. Reflective access (by name) is invisible to it, so classes used only reflectively must be registered in `reflect-config.json` or via Spring's `RuntimeHints`. This is why Spring Boot's native support has an extra build-time "AOT" phase, and why dynamic code is the main pain of native images.

### Security risks

Reflective **deserialization** (building objects from untrusted JSON/XML/Java serialization by calling constructors and setting fields by name) is a well-known attack vector: an attacker picks a "gadget" class that does something harmful in its constructor or setter. Rules of thumb: never deserialize untrusted data into arbitrary types; avoid `enableDefaultTyping`-style polymorphic settings in Jackson; use allow-lists.

### Varargs and primitives in `getMethod`

`getMethod("greet", String.class, int.class)` needs the **exact** parameter types: `int.class` is not `Integer.class` (see the error above), and varargs `int...` is a `int[].class` parameter:

```java
Constructor<?> vc = c1.getConstructor(String.class, int[].class);
System.out.println(vc.isVarArgs());     // true
```

When invoking a varargs method reflectively you must pass the array yourself. Passing the wrong type gives `IllegalArgumentException: argument type mismatch`.

## Recap

- Reflection (`Class`, `Field`, `Method`, `Constructor`) inspects and uses code at runtime; it is how Spring, JUnit, Jackson and Hibernate work.
- Get a `Class` via `X.class`, `obj.getClass()`, or `Class.forName("...")`.
- `getMethods()` = public including inherited; `getDeclaredMethods()` = everything declared here. `setAccessible(true)` opens private members, except where the module system forbids it.
- Annotations are metadata only. For frameworks to see them they need `@Retention(RUNTIME)`; something must read and act on them.
- `Method.invoke` wraps the real error in `InvocationTargetException`; unwrap `getCause()`.
- Dynamic proxies (interfaces) and CGLIB (subclasses) are how AOP and Spring Data work; `final` blocks proxying.
- Reflection is slower, unchecked at compile time, bypasses encapsulation and needs hints for native images. Cache `Method` objects and use it in framework glue, not in business code.

## Check yourself

:::qa You wrote a custom `@Audit` annotation and your reflection code `m.isAnnotationPresent(Audit.class)` always returns false. What is the most likely cause?
Missing `@Retention(RetentionPolicy.RUNTIME)`. The default retention is `CLASS`, which keeps the annotation in the bytecode but invisible to reflection at runtime. (Also check that `@Target` and the method you inspect are right.)
:::

:::qa What is the difference between `getMethods()` and `getDeclaredMethods()`?
`getMethods()` returns public methods of the class including those inherited from superclasses and interfaces. `getDeclaredMethods()` returns all methods (any visibility) declared directly in that class and excludes inherited ones. Use `setAccessible(true)` before invoking non-public ones.
:::

:::qa A reflectively invoked method throws `IllegalStateException`. What does your `catch` receive, and how do you get the original?
You receive `InvocationTargetException`. Call `e.getCause()` to get the `IllegalStateException`. A common bug is logging only the wrapper, whose own message is `null`.
:::

:::qa Why can Spring not apply `@Transactional` to a `final` method of a class (using the default proxy mechanism)?
For classes without interfaces Spring creates a CGLIB proxy that subclasses your class and overrides methods to add the transaction logic. A `final` method (or final class) cannot be overridden, so the call goes straight to the real method and no transaction is started, usually without any error.
:::

:::qa Why are generics hard to see through reflection, and where can you still read them?
Generic type arguments are erased at compile time, so `new ArrayList<String>().getClass()` carries no `String`. But the *declarations* (field types, method parameter and return types, superclass `extends Base<Foo>`) keep the generic signature in the class file, and `getGenericType()`/`getGenericSuperclass()` can read it.
:::
