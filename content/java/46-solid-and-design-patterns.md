---
title: SOLID & Design Patterns
summary: Five design principles and the patterns you will actually meet, explained with small Java examples and their traps.
level: intermediate
---

## Why do we need this?

Your first programs work, and that feels like enough. Then they grow. A year later one class looks like this:

```java
class OrderManager {
    void placeOrder(Order o) { /* validate, price, discount, save to database,
                                  send email, write PDF invoice, log ... */ }
}
```

Change the email wording and you risk breaking the pricing. Add a new payment type and you edit a 200-line `if` chain. Test anything and you need a real database and a real mail server. The code still works, but every change hurts.

**SOLID** is a set of five principles for keeping code easy to change. **Design patterns** are names for solutions that programmers have found again and again. The names matter: "use a strategy here" says in four words what would otherwise take a whiteboard.

Spring, the framework you will meet next, is built on these ideas. Understanding them makes its "magic" look ordinary.

:::why
SOLID and design patterns exist so that changing one thing does not force you to change, or break, ten others.
:::

## The idea in plain words

Think of a restaurant. The chef cooks, the waiter serves, the cashier takes money. Nobody does all three, so you can replace the cashier without retraining the chef. Waiters take orders from any customer through the same small routine. A new dish goes on the menu without rebuilding the kitchen.

SOLID is that common sense, written for classes:

| Letter | Principle | Plain meaning |
|---|---|---|
| **S** | Single responsibility | one class, one reason to change |
| **O** | Open/closed | add behaviour without editing old code |
| **L** | Liskov substitution | a subclass must behave like its parent |
| **I** | Interface segregation | several small interfaces beat one huge one |
| **D** | Dependency inversion | depend on abstractions, not concrete classes |

Patterns are like recipes: not code to copy, but a proven shape to adapt.

## How it works

### S: Single responsibility

Split `OrderManager` by *who would ask for a change*:

```java
class PriceCalculator { /* pricing rules change here */ }
class OrderRepository { /* database changes here */ }
class OrderMailer     { /* email wording changes here */ }
```

"One responsibility" does not mean "one method". It means one reason to change.

### O: Open/closed

A growing `switch` on a type means every new type edits old, tested code. Put the part that varies behind an interface instead:

```java
interface Discount { double apply(double price); }

class Checkout {
    private final Discount discount;
    Checkout(Discount discount) { this.discount = discount; }
    double total(double price) { return discount.apply(price); }
}
```

```java
System.out.println(new Checkout(p -> p).total(100) + " "
    + new Checkout(p -> p * 0.9).total(100));
```

```output
100.0 90.0
```

A new discount is a new class or lambda. `Checkout` is never touched.

(We use `double` to keep examples short. Real money code uses `BigDecimal`, as in the BigDecimal topic.)

### L: Liskov substitution

Anywhere code expects a parent type, a child type must work **without surprises**. The classic violation: mathematically a square is a rectangle, so `Square extends Rectangle` seems fine.

```java
class Rectangle {
    protected int w, h;
    void setWidth(int w)  { this.w = w; }
    void setHeight(int h) { this.h = h; }
    int area() { return w * h; }
}
class Square extends Rectangle {
    @Override void setWidth(int s)  { w = s; h = s; }
    @Override void setHeight(int s) { w = s; h = s; }
}

static void stretch(Rectangle r) {
    r.setWidth(5);
    r.setHeight(4);
    System.out.println(r.getClass().getSimpleName() + " area = " + r.area());
}

stretch(new Rectangle());
stretch(new Square());
```

```output
Rectangle area = 20
Square area = 16
```

`stretch` is correct for every rectangle and wrong for `Square`. The subclass broke a promise the parent made: width and height are independent. The fix is not to inherit: make both implement a `Shape` interface, preferably as immutable records.

### I: Interface segregation

```java
// ❌ bad: a robot is forced to "eat"
interface Worker { void work(); void eat(); }
class Robot implements Worker {
    public void work() { }
    public void eat() { throw new UnsupportedOperationException(); }
}

// ✅ good: ask only for what you can do
interface Workable { void work(); }
interface Eater    { void eat(); }
```

If you find yourself writing methods that only throw, the interface is too wide.

### D: Dependency inversion

The business class should not create its own tools. It should *receive* them, typed as an interface.

```java
interface Notifier { void send(String msg); }

class Email implements Notifier {
    public void send(String m) { System.out.println("email: " + m); }
}

class OrderService {
    private final Notifier notifier;
    OrderService(Notifier n) { notifier = n; }     // handed in, not "new Email()"
    void place(String item) { notifier.send("ordered " + item); }
}
```

```java
new OrderService(new Email()).place("book");
new OrderService(m -> System.out.println("fake: " + m)).place("pen");   // a test fake
```

```output
email: ordered book
fake: ordered pen
```

Passing dependencies in through the constructor is **dependency injection**. Spring's core job is doing that wiring for you, as you will see in the Spring section.

### Singleton: exactly one instance

For things like a registry or a shared configuration. The simplest safe version is an enum (see the Enums topic):

```java
enum Registry { INSTANCE; int hits; }

Registry.INSTANCE.hits++;
System.out.println(Registry.INSTANCE.hits);   // 1
```

If you need it created only when first used, the **holder idiom** relies on the JVM initialising a class only when it is first needed, in a thread-safe way:

```java
class Lazy {
    private Lazy() { System.out.println("creating Lazy"); }
    private static class Holder { static final Lazy INSTANCE = new Lazy(); }
    static Lazy get() { return Holder.INSTANCE; }
    static void hello() { System.out.println("hello"); }
}
```

```java
Lazy.hello();
System.out.println("first get");
System.out.println(Lazy.get() == Lazy.get());
```

```output
hello
first get
creating Lazy
true
```

Calling `hello()` did not create the instance. Only `get()` touched `Holder`.

### Factory: one place that creates

The caller asks for *what* it wants and does not need to know which class is built.

```java
sealed interface Shape { double area(); }
record Circle(double r) implements Shape {
    public double area() { return Math.PI * r * r; }
}
record Sq(double s) implements Shape {
    public double area() { return s * s; }
}

static Shape shape(String kind, double size) {
    return switch (kind) {
        case "circle" -> new Circle(size);
        case "square" -> new Sq(size);
        default -> throw new IllegalArgumentException("unknown shape: " + kind);
    };
}
```

`shape("square", 3).area()` gives `9.0`. `List.of(...)` and `LocalDate.of(...)` are factory methods too.

### Builder: many optional parts

A constructor with seven parameters, several of the same type, is easy to get wrong. A builder names each step:

```java
final class Pizza {
    private final String size;
    private final List<String> toppings;
    private Pizza(Builder b) {
        size = b.size;
        toppings = List.copyOf(b.toppings);      // defensive copy
    }
    static Builder builder(String size) { return new Builder(size); }
    public String toString() { return size + " " + toppings; }

    static class Builder {
        private final String size;               // required
        private final List<String> toppings = new ArrayList<>();
        private Builder(String size) { this.size = Objects.requireNonNull(size); }
        Builder add(String t) { toppings.add(t); return this; }
        Pizza build() { return new Pizza(this); }
    }
}

Pizza p = Pizza.builder("large").add("basil").build();    // large [basil]
```

`StringBuilder` and `HttpRequest.newBuilder()` follow the same idea.

### Strategy: swappable behaviour

The `Discount` above *is* the strategy pattern. With lambdas, a strategy is often just a function in a map:

```java
Map<String, DoubleUnaryOperator> fees = Map.of(
    "card", x -> x * 0.02,
    "bank", x -> 1.0);

System.out.println(fees.get("card").applyAsDouble(200) + " "
    + fees.get("bank").applyAsDouble(200));
```

```output
4.0 1.0
```

A `Comparator` passed to `sort` is another strategy you already use.

### Observer: tell whoever is interested

```java
class Shop {
    private final List<Consumer<String>> listeners = new ArrayList<>();
    void subscribe(Consumer<String> l)   { listeners.add(l); }
    void unsubscribe(Consumer<String> l) { listeners.remove(l); }
    void sell(String item) { for (var l : listeners) l.accept(item); }
}

Shop shop = new Shop();
shop.subscribe(i -> System.out.println("sold " + i));
shop.subscribe(i -> System.out.println("restock " + i));
shop.sell("apple");
```

```output
sold apple
restock apple
```

The shop does not know who listens. Spring's application events work this way.

### Decorator: wrap to add behaviour

```java
interface Coffee { double cost(); String name(); }
record Espresso() implements Coffee {
    public double cost() { return 2.0; }
    public String name() { return "espresso"; }
}
record Milk(Coffee base) implements Coffee {
    public double cost() { return base.cost() + 0.5; }
    public String name() { return base.name() + " + milk"; }
}
record HalfPrice(Coffee base) implements Coffee {
    public double cost() { return base.cost() / 2; }
    public String name() { return base.name() + " (half price)"; }
}
```

Each wrapper is also a `Coffee`, so they stack. `new BufferedReader(new FileReader(f))` is the JDK's famous decorator chain.

### Adapter: make the shapes fit

```java
class LegacyTemp { int fahrenheit() { return 212; } }
interface Thermometer { double celsius(); }

LegacyTemp old = new LegacyTemp();
Thermometer t = () -> (old.fahrenheit() - 32) * 5 / 9.0;
System.out.println(t.celsius());   // 100.0
```

An adapter does not add features. It translates one interface into another, like a travel plug.

### Template method: fixed steps, variable details

```java
abstract class Report {
    final String render() { return header() + "\n" + body() + "\n-- end --"; }
    String header() { return "REPORT"; }      // may override
    abstract String body();                   // must override
}
class Sales extends Report {
    String body() { return "sales: 10"; }
}
```

```java
System.out.println(new Sales().render());
```

```output
REPORT
sales: 10
-- end --
```

`render` is `final` so subclasses cannot change the order of steps.

### Proxy: a stand-in that controls access

A proxy has the same interface as the real object and does something before or after forwarding the call. The JDK can generate one at runtime (see the Reflection topic):

```java
interface Greeter { String greet(String n); }

Greeter real = n -> "hi " + n;
Greeter proxy = (Greeter) Proxy.newProxyInstance(
    Greeter.class.getClassLoader(),
    new Class<?>[]{Greeter.class},
    (self, method, args) -> {
        System.out.println("-> " + method.getName());
        Object res = method.invoke(real, args);
        System.out.println("<- " + res);
        return res;
    });
proxy.greet("Ann");
```

```output
-> greet
<- hi Ann
```

This is how Spring adds transactions, caching and security to your classes without editing them.

### Which pattern when?

| Problem | Pattern |
|---|---|
| Choose between algorithms at runtime | Strategy |
| Creation logic is repeated or conditional | Factory |
| Many optional parameters | Builder |
| Add features in layers | Decorator |
| Incompatible interface | Adapter |
| Notify several parties | Observer |
| Same steps, different details | Template method |
| Control or wrap access | Proxy |

## Edge cases & gotchas

### Reflection breaks a class-based singleton

```java
class Naive {
    static final Naive INSTANCE = new Naive();
    private Naive() {}
}

Constructor<Naive> c = Naive.class.getDeclaredConstructor();
c.setAccessible(true);
System.out.println(c.newInstance() == Naive.INSTANCE);
```

```output
false
```

`private` stops normal code, not reflection: you now have two "singletons". An enum resists this. Even if you ask for its hidden constructor, `getDeclaredConstructor(String.class, int.class)`, and call `newInstance`, you get:

```output
java.lang.IllegalArgumentException: Cannot reflectively create enum objects
```

### Serialization creates a second instance

For a `Serializable` singleton, writing and reading it back builds a new object. Given `Naive implements Serializable` and a `roundTrip` helper that serializes to bytes and back:

```java
System.out.println(roundTrip(Naive.INSTANCE) == Naive.INSTANCE);         // false
System.out.println(roundTrip(Fixed.INSTANCE) == Fixed.INSTANCE);         // true
System.out.println(roundTrip(Registry.INSTANCE) == Registry.INSTANCE);   // true
```

`Fixed` is the same class with one extra method, `private Object readResolve() { return INSTANCE; }`, which replaces the freshly read copy. Enums get this for free.

### Double-checked locking without `volatile`

```java
class Config {
    private static volatile Config instance;    // volatile is required
    static Config get() {
        if (instance == null) {
            synchronized (Config.class) {
                if (instance == null) instance = new Config();
            }
        }
        return instance;
    }
}
```

Without `volatile`, another thread may see a non-null reference to an object whose fields are not yet visible, because the writes can be reordered. The bug is rare and hard to reproduce, which makes it worse. See the Synchronization topic. Prefer the enum or the holder idiom.

:::note
"One instance" means one per class loader in one JVM. Ten servers have ten singletons. A Spring "singleton" bean is different again: one instance per application context.
:::

### Singletons make testing hard

```java
// ❌ bad: hidden dependency, shared state between tests
void pay() { PaymentGateway.INSTANCE.charge(10); }

// ✅ good: visible, replaceable
Checkout(PaymentGateway gateway) { this.gateway = gateway; }
```

A global mutable object lets one test affect the next, and you cannot swap in a fake. Create one instance and *pass it around*, which is what a Spring container does.

### A removed listener during notification

A listener that unsubscribes itself while `sell` is looping modifies the list being iterated. With three listeners, the outcome depends on its position:

```java
Shop shop = new Shop();
shop.subscribe(i -> System.out.println("A"));
shop.subscribe(new Consumer<String>() {          // second of three
    public void accept(String i) { System.out.println("B"); shop.unsubscribe(this); }
});
shop.subscribe(i -> System.out.println("C"));
shop.sell("x");
```

```output
A
B
```

`C` is **silently skipped**, with no exception. If the self-removing listener is first instead, you get `ConcurrentModificationException`. Iterate over a copy (`List.copyOf(listeners)`) or use `CopyOnWriteArrayList`.

:::edge
Surprise: removing an `ArrayList` element while a for-each loop is on the second-to-last one ends the loop early without any error.
:::

### You cannot unsubscribe a fresh lambda

```java
shop.subscribe(S::log);
shop.unsubscribe(S::log);        // removes nothing
shop.sell("still here");         // log still here
```

Each method reference or lambda expression here creates a different object, and they use identity equality. Keep the reference in a variable and pass the same one to both calls. Forgetting to unsubscribe also keeps listeners alive forever, a common memory leak.

### One failing observer stops the rest

With listeners "print A", "throw `IllegalStateException`" and "print C":

```output
A
java.lang.IllegalStateException: boom
```

`C` never runs. If listeners must be independent, wrap each call in `try/catch` and log the failure.

### Decorator order matters

```java
Coffee c1 = new HalfPrice(new Milk(new Espresso()));
Coffee c2 = new Milk(new HalfPrice(new Espresso()));
System.out.println(c1.name() + " = " + c1.cost());
System.out.println(c2.name() + " = " + c2.cost());
System.out.println(new Milk(new Espresso()).equals(new Espresso()));
```

```output
espresso + milk (half price) = 1.25
espresso (half price) + milk = 1.5
false
```

The same layers in a different order give a different price. And a wrapped object is **not equal** to the original, so lookups in sets or maps can fail after decorating.

### A builder that shares its list

```java
List<String> src = new ArrayList<>(List.of("a"));
Leaky leaky = new Leaky(src);       // stores src itself
src.add("b");
System.out.println(leaky.items);    // [a, b]
```

The "immutable" object changed from outside. `Pizza` avoids this with `List.copyOf`, so reusing its builder is safe:

```java
Pizza.Builder b = Pizza.builder("large").add("basil");
Pizza p1 = b.build();
b.add("olives");
Pizza p2 = b.build();
System.out.println(p1);
System.out.println(p2);
```

```output
large [basil]
large [basil, olives]
```

### Overridable methods called from a constructor

This bites the template method pattern:

```java
abstract class Base {
    Base() { init(); }
    abstract void init();
}
class Child extends Base {
    private String name = "child";
    void init() { System.out.println("init sees name = " + name); }
}
new Child();
```

```output
init sees name = null
```

The parent constructor runs before the child's field initialisers (see the Constructors topic). Never call overridable methods from a constructor.

### Self-calls skip the proxy

```java
interface Service { void outer(); void inner(); }

Service impl = new Service() {
    public void outer() { System.out.println("outer"); inner(); }
    public void inner() { System.out.println("inner"); }
};
// loggingProxy is a Proxy like the one above: print "[log name]", then forward
Service proxy = loggingProxy(impl);
proxy.outer();
```

```output
[log outer]
outer
inner
```

There is no `[log inner]`. Inside `impl`, `inner()` means `this.inner()`, which goes straight to the real object. Remember this: it is why a Spring `@Transactional` method called from within the same class does not start a transaction.

### Too many patterns

An interface with one implementation, a factory that only calls `new`, a strategy for something that never varies: each adds files and jumps without buying anything. Patterns answer a problem you *have*. Start simple and refactor when the second or third case appears.

:::interview
"Which patterns does the JDK or Spring use?" Iterator (collections), Decorator (I/O streams), Strategy (`Comparator`), Factory (`List.of`), Builder (`StringBuilder`), Proxy and Singleton (Spring AOP and beans).
:::

## Recap

- SOLID: one reason to change, extend without editing, subclasses keep promises, small interfaces, depend on abstractions.
- Inject dependencies through constructors. It makes code testable and is the heart of Spring.
- Prefer an enum or the holder idiom for singletons. Double-checked locking needs `volatile`.
- Lambdas turn many patterns (strategy, observer, adapter) into one line.
- Observers: beware modification during notification, exceptions and listeners never removed.
- Proxies only see calls that go through them, not `this.method()` calls.
- Use a pattern to solve a real problem, not to decorate simple code.

## Check yourself

:::qa Why does `Square extends Rectangle` violate Liskov substitution?
Code using a `Rectangle` expects width and height to change independently. `Square` breaks that promise, so a method that works for rectangles gives wrong results for squares.
:::

:::qa Why is an enum a good singleton?
The JVM creates it once, safely across threads. Reflection cannot construct another one, and serialization returns the same constant.
:::

:::qa A listener list is `[A, B, C]` in an `ArrayList`, and `B` removes itself during a for-each notification. What runs?
`A` and `B`. `C` is silently skipped, because after the removal the iterator believes it has already reached the end.
:::

:::qa Strategy and decorator both use an interface. What is the difference?
A strategy **replaces** how one step is done. A decorator **wraps** an object of the same type and adds behaviour around it, and several can be stacked.
:::
