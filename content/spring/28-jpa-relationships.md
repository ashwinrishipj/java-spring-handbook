---
title: JPA Relationships
summary: Map foreign keys to object references with @ManyToOne, @OneToMany, @OneToOne and @ManyToMany, and understand owning sides, cascades and fetching.
level: intermediate
---

## Why do we need this?

Real data is connected. A customer has orders. An order has items. A student takes many courses, and a course has many students. In the database these links are **foreign keys** (a number in one table pointing at a row in another). In Java they are **references** (`order.getCustomer()`).

Without a mapping you carry the glue yourself:

```java
// ❌ bad: manual joins and bookkeeping everywhere
Order o = orderDao.findById(5L);
Customer c = customerDao.findById(o.getCustomerId());   // one more query, by hand
List<Item> items = itemDao.findByOrderId(o.getId());     // another
o.setCustomer(c); o.setItems(items);                     // glue code
```

JPA relationship annotations tell Hibernate how the foreign key works, so `order.getCustomer().getName()` just works and `customer.getOrders()` returns the right rows. But relationships are also where **most JPA bugs** live: missing foreign keys, surprising extra queries, deleted rows nobody meant to delete, and `LazyInitializationException`. This topic is long because these details matter.

:::why
Foreign keys connect rows; relationship mappings connect objects. Getting the mapping right decides whether your app saves correctly and runs one query or a thousand.
:::

## The idea in plain words

Think of a **coat-check ticket**. The ticket (a number) lives in your pocket, and the coat hangs on a rack. The **foreign key** is the ticket; the coat is the referenced row. Only one side physically holds the ticket. In a database, only one table has the `customer_id` column. That table is the **owning side**. The other side is just a convenient view: "show me all the coats that ticket-holder X has."

```text
   customers                       orders
  ┌────┬───────┐                 ┌────┬─────────────┬───────┐
  │ id │ name  │ 1         many  │ id │ customer_id │ total │
  │  1 │ Ann   │◄────────────────│  7 │      1      │  50   │   <- FK lives HERE
  └────┴───────┘                 └────┴─────────────┴───────┘
  Customer.orders (inverse side,  Order.customer (owning side,
   mappedBy = "customer")          @ManyToOne + @JoinColumn)
```

The golden rule: **Hibernate writes the foreign key only from the owning side.** If you set `customer.getOrders().add(order)` but forget `order.setCustomer(customer)`, the objects look connected in memory, yet the database column stays `NULL`.

## How it works

### @ManyToOne: the workhorse

Many orders belong to one customer. The `@ManyToOne` side holds the foreign key.

```java title="Order.java"
@Entity
@Table(name = "orders")
public class Order {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    private BigDecimal total;
    protected Order() {}
}
```

`@JoinColumn` names the FK column (default would be `customer_id` anyway). `optional = false` / `nullable = false` mean "an order must have a customer", enforced as `NOT NULL` in the DDL. We explicitly set `LAZY` because the default is `EAGER` (see below).

### @OneToMany(mappedBy): the inverse side

```java title="Customer.java"
@Entity
public class Customer {
    @Id @GeneratedValue(strategy = GenerationType.SEQUENCE)
    private Long id;
    private String name;

    @OneToMany(mappedBy = "customer", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Order> orders = new ArrayList<>();

    public void addOrder(Order o) {          // keep both sides in sync
        orders.add(o);
        o.setCustomer(this);
    }
    public void removeOrder(Order o) {
        orders.remove(o);
        o.setCustomer(null);
    }
}
```

`mappedBy = "customer"` means: "I do not own this relationship; the field `customer` in `Order` does." No extra column or table is created. The **helper methods** `addOrder` / `removeOrder` set both sides every time, so memory and database agree. Always write them for bidirectional relationships, and make the collection getter return the list (or an unmodifiable view) so callers use the helpers.

### Unidirectional vs bidirectional

- **Unidirectional**: only `Order -> Customer` (just the `@ManyToOne`). Simplest; usually enough. You can still list a customer's orders with a repository query.
- **Bidirectional**: both sides have a field. Convenient navigation, but you must keep both sides in sync and watch for JSON/`toString` recursion.

Start unidirectional, add the other side when you truly navigate it.

### @OneToOne

```java
@Entity
public class UserProfile {
    @Id private Long id;                       // same value as the user's id

    @OneToOne(fetch = FetchType.LAZY)
    @MapsId                                    // "my primary key IS the foreign key"
    @JoinColumn(name = "id")
    private User user;
}
```

`@MapsId` implements **shared primary key**: `user_profile.id` is both the PK and the FK to `users.id`. It saves a column and an index, and gives a simple lookup (`find(UserProfile.class, userId)`). The plain alternative is a normal FK column with `@JoinColumn(unique = true)`.

### @ManyToMany, and why you often avoid it

```java
@Entity
public class Student {
    @Id @GeneratedValue private Long id;

    @ManyToMany
    @JoinTable(name = "student_course",
        joinColumns = @JoinColumn(name = "student_id"),
        inverseJoinColumns = @JoinColumn(name = "course_id"))
    private Set<Course> courses = new HashSet<>();
}

@Entity
public class Course {
    @Id @GeneratedValue private Long id;
    @ManyToMany(mappedBy = "courses")
    private Set<Student> students = new HashSet<>();
}
```

Hibernate creates the join table `student_course(student_id, course_id)`. It works until you need **extra columns** on the link ("enrolled on", "grade"). `@ManyToMany` cannot hold them. The better design is an **explicit join entity**:

```java
@Entity
public class Enrollment {
    @Id @GeneratedValue private Long id;
    @ManyToOne(fetch = FetchType.LAZY) private Student student;
    @ManyToOne(fetch = FetchType.LAZY) private Course course;
    private LocalDate enrolledOn;
    private Integer grade;
}
```

Now `Student -> @OneToMany Enrollment <- @ManyToOne Course`, two simple one-to-many relationships. It is easier to query, extend and reason about. Many teams use this by default.

### Cascade types

`cascade` says "when I do X to the parent, do X to the children too."

| CascadeType | Effect |
|---|---|
| `PERSIST` | Saving the parent also persists new children |
| `MERGE` | Merging the parent merges children |
| `REMOVE` | Deleting the parent deletes the children |
| `REFRESH` | Refreshing the parent refreshes children |
| `DETACH` | Detaching the parent detaches children |
| `ALL` | All of the above |

Use cascade for **ownership**: an `Order` *owns* its `OrderItem`s (they have no life without it), so `cascade = ALL` is right. A `Course` is **not owned** by a student: never cascade there.

`orphanRemoval = true` additionally deletes a child that was **removed from the parent's collection** (`order.getItems().remove(item)` runs a `DELETE`). It is cascade-remove for "unlinked", not just "parent deleted".

### Fetch types

| Annotation | Default fetch |
|---|---|
| `@ManyToOne` | **EAGER** |
| `@OneToOne` | **EAGER** |
| `@OneToMany` | LAZY |
| `@ManyToMany` | LAZY |
| `@ElementCollection` | LAZY |

**LAZY** means "load it when first accessed" (a proxy or a lazy collection is placed there). **EAGER** means "load it right away with the parent". Rule of thumb: **set everything to LAZY** and fetch deliberately per use case. Lazy loading itself needs an open session (see gotchas).

### Ordering and collection types

```java
@OneToMany(mappedBy = "order")
@OrderBy("lineNo ASC")                // ORDER BY in SQL when loading
private List<OrderItem> items = new ArrayList<>();

@OneToMany(mappedBy = "playlist")
@OrderColumn(name = "position")       // an index column keeps list order in the DB
private List<Track> tracks = new ArrayList<>();
```

| Java type | Hibernate treats it as | Notes |
|---|---|---|
| `List` (no `@OrderColumn`) | **bag**: unordered, duplicates allowed | Cheap for `@OneToMany(mappedBy)`; bad for `@ManyToMany` |
| `List` + `@OrderColumn` | indexed list | Updates renumber positions |
| `Set` | set: no duplicates | Best for `@ManyToMany`; needs sane `equals/hashCode` |

### Value objects and simple collections

```java
@Embeddable
public class Money { private BigDecimal amount; private String currency; /* ... */ }

@Entity
public class Invoice {
    @Id @GeneratedValue private Long id;
    @Embedded private Money total;                          // columns amount, currency

    @ElementCollection
    @CollectionTable(name = "invoice_tags", joinColumns = @JoinColumn(name = "invoice_id"))
    @Column(name = "tag")
    private Set<String> tags = new HashSet<>();            // separate table, no entity
}
```

`@ElementCollection` is for collections of simple values or embeddables that belong *entirely* to one parent. No ids, no cascade settings; they live and die with the parent.

### Self-referencing relationships (trees)

```java
@Entity
public class Category {
    @Id @GeneratedValue private Long id;
    private String name;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "parent_id")                         // null for root categories
    private Category parent;

    @OneToMany(mappedBy = "parent")
    private Set<Category> children = new HashSet<>();
}
```

Walking a deep tree one level at a time causes many queries. For deep hierarchies use a recursive CTE in a native query, or store a materialised path.

### Inheritance mapping, briefly

| Strategy | Tables | Pros | Cons |
|---|---|---|---|
| `SINGLE_TABLE` (default) | One table, `DTYPE` discriminator column | Fastest queries, no joins | Subclass columns must be nullable; wide table |
| `JOINED` | One table per class, joined by PK | Normalized, NOT NULL possible | Joins on every query |
| `TABLE_PER_CLASS` | One full table per concrete class | No joins for concrete type | Polymorphic queries use `UNION`; rarely good |
| `@MappedSuperclass` | Parent is **not** an entity | Share fields (id, audit columns) | Cannot query or reference the parent type |

```java
@Entity @Inheritance(strategy = InheritanceType.SINGLE_TABLE)
@DiscriminatorColumn(name = "kind")
public abstract class Payment { @Id @GeneratedValue Long id; BigDecimal amount; }

@Entity @DiscriminatorValue("CARD")
public class CardPayment extends Payment { String last4; }
```

## Edge cases & gotchas

### Forgetting mappedBy creates a second FK or a join table

```java
@Entity class Customer {
    @OneToMany                       // ❌ no mappedBy
    private List<Order> orders;
}
```

Now Hibernate sees **two unrelated relationships**: `Order.customer` (FK `customer_id` in `orders`) and `Customer.orders`, for which it invents a join table `customer_orders`. You get extra tables and inconsistent data. Always write `mappedBy` on the inverse side of a bidirectional mapping.

A related surprise: a plain **unidirectional** `@OneToMany` (no `@ManyToOne` on the other side) also creates a join table by default. Add `@JoinColumn(name = "customer_id")` to the `@OneToMany` to use a FK column instead (though a bidirectional mapping generates fewer SQL statements).

### Not setting the owning side: FK is NULL

```java
Customer c = new Customer();
Order o = new Order();
c.getOrders().add(o);        // only the inverse side
customerRepo.save(c);        // cascade saves the order...
```

If the FK column is nullable, the SQL is:

```output
insert into orders (customer_id, total, id) values (null, null, 1)
```

In memory `c.getOrders()` contains `o`, but `o.getCustomer()` is `null`, so the foreign key column is `NULL`. With the `nullable = false` mapping shown earlier you instead get a failure (`not-null property references a null or transient value : com.example.Order.customer`, or `null value in column "customer_id" ... violates not-null constraint` from PostgreSQL). Fix: set the owning side, ideally through `c.addOrder(o)`.

### LazyInitializationException

```java
Customer c = customerRepo.findById(1L).orElseThrow();   // tx ended after this call
c.getOrders().size();
```

```output
org.hibernate.LazyInitializationException: failed to lazily initialize a collection of role: com.example.Customer.orders: could not initialize proxy - no Session
```

The collection is a placeholder that needs an open session to load itself. Real fixes:

1. Fetch what you need in the query: `select c from Customer c join fetch c.orders where c.id = :id`.
2. `@EntityGraph(attributePaths = "orders")` on the repository method.
3. Map to a **DTO** inside a `@Transactional` service method and return the DTO.
4. Make the service method `@Transactional` so access happens inside the session.

Not real fixes: switching everything to `EAGER` (hidden joins, N+1 on every query), `Hibernate.initialize` sprinkled in controllers, or relying on `open-in-view` (it hides the problem and holds connections longer).

### EAGER on @ManyToOne causes hidden queries

`@ManyToOne` is EAGER by default. Loading 100 orders with `findAll()` fires one query for orders **plus** up to 100 queries for their customers (because JPQL ignores the eager hint and loads the association afterwards). Always write `@ManyToOne(fetch = FetchType.LAZY)`. See the N+1 topic for the full story.

### Bidirectional JSON: infinite recursion

Returning a `Customer` from a controller: `Customer -> orders -> Order -> customer -> orders ...`

```output
com.fasterxml.jackson.databind.JsonMappingException: Infinite recursion (StackOverflowError)
```

Fixes: return **DTOs** (best, see the DTO topic), or `@JsonIgnore` / `@JsonManagedReference`+`@JsonBackReference` (quick but couples your entity to your API). Serializing entities also triggers lazy loads.

### CascadeType.REMOVE / ALL on @ManyToMany

```java
@ManyToMany(cascade = CascadeType.ALL)   // ❌ disaster
private Set<Course> courses;
```

Deleting one student cascades a delete to every course they take, even though other students are enrolled in them (you get an FK violation or silently destroyed shared data). **Never cascade REMOVE/ALL across a shared relationship.** At most use `PERSIST`/`MERGE`, and only if you really need them.

### orphanRemoval and replacing the collection

```java
order.setItems(new ArrayList<>(newItems));   // ❌ replaces the managed collection
```

```output
org.hibernate.HibernateException: A collection with cascade="all-delete-orphan" was no longer referenced by the owning entity instance: com.example.Order.items
```

Hibernate tracks the *original collection object*. Swapping it out for a new list looks like "all old children were orphaned and the collection vanished". Fix: mutate the existing one:

```java
order.getItems().clear();
order.getItems().addAll(newItems);
```

### List (bag) with @ManyToMany: remove re-inserts everything

Removing one course from a `List<Course>` mapped with `@ManyToMany` makes Hibernate **delete all rows** of that student from the join table and re-insert the remaining ones, because a bag has no way to identify a single element. Use a `Set`.

### MultipleBagFetchException

```java
select o from Order o join fetch o.items join fetch o.payments   // both are Lists
```

```output
org.hibernate.loader.MultipleBagFetchException: cannot simultaneously fetch multiple bags: [Order.items, Order.payments]
```

Fetching two collections in one query would also produce a cartesian product (items x payments rows). Fixes: change one or both to `Set`; fetch one collection with join fetch and the other in a **second query** inside the same transaction (the persistence context fills the first entity in); or use `@BatchSize`. Do not "fix" it by adding `@OrderColumn` blindly or switching to EAGER.

### equals/hashCode and generated ids in collections

Putting entities with `null` ids into a `HashSet` and then saving them changes their hash codes (see the JPA basics topic). In bidirectional `Set`s this causes "missing" children or duplicates. Use a constant `hashCode` with null-safe id-based `equals`, or a business key.

### TransientPropertyValueException

```java
Order o = new Order();
o.setCustomer(new Customer("Ann"));      // customer never saved, no cascade
orderRepo.save(o);
```

```output
org.hibernate.TransientPropertyValueException: object references an unsaved transient instance - save the transient instance before flushing: com.example.Order.customer -> com.example.Customer
```

(Often wrapped in `InvalidDataAccessApiUsageException`.) Either save the customer first, load an existing one, or add `cascade = PERSIST` where the child genuinely belongs to the parent.

### detached entity passed to persist

```output
org.hibernate.PersistentObjectException: detached entity passed to persist: com.example.OrderItem
```

Happens when `cascade = PERSIST` reaches a child that already has an id but is not managed (for example you loaded it earlier in another transaction). Use `merge`/Spring Data `save` on the parent, or load the child in the current transaction.

### @OneToOne laziness on the inverse side does not work

```java
@OneToOne(mappedBy = "user", fetch = FetchType.LAZY)   // inverse side
private UserProfile profile;
```

Hibernate must know whether to put `null` or a proxy in the field. It cannot know without checking the other table, so it runs a query immediately: **LAZY is effectively EAGER** (and you get N+1). Workarounds: put the FK (owning side) on the side you load most, use `@MapsId`, drop the inverse field and query the profile by user id, or use bytecode enhancement.

### toString, Lombok @Data and entities

```java
@Data @Entity class Customer { ... List<Order> orders; }   // ❌
```

`@Data` generates `toString`, `equals` and `hashCode` over **all** fields. `customer.toString()` loads `orders`, each order's `toString` prints `customer`, which prints `orders`: `StackOverflowError`, plus accidental lazy loads when you log. Use `@Getter`/`@Setter` only, exclude associations (`@ToString.Exclude`), and write `equals/hashCode` by hand.

### Deleting a parent that still has children

```output
ERROR: update or delete on table "customers" violates foreign key constraint "fk_orders_customer" on table "orders"
```

In Spring: `DataIntegrityViolationException`. Without cascade, you must delete the children first. With `cascade = REMOVE` (or `orphanRemoval`), Hibernate deletes children (one `DELETE` each) before the parent. For huge child sets, delete with a bulk query then the parent, or use DB `ON DELETE CASCADE`.

### nullable and optional

`@ManyToOne(optional = false)` and `@JoinColumn(nullable = false)` produce `NOT NULL` in generated DDL and let Hibernate use an inner join. If your migration forgot the `NOT NULL`, the annotation will not enforce it in the DB. Constraints belong in migrations.

### Large collections

`customer.getOrders()` on a customer with 2 million orders loads them all. Do not map unbounded collections at all. Drop the `@OneToMany` and query: `orderRepo.findByCustomerId(id, pageable)`.

### Inheritance trade-offs and @MappedSuperclass

`SINGLE_TABLE` is fast but forces nullable columns for subclass-only fields. `JOINED` adds a join to every query and extra inserts per save. `TABLE_PER_CLASS` hurts polymorphic queries. A `@MappedSuperclass` is **not an entity**: you cannot `select b from BaseEntity b` or have a `@ManyToOne BaseEntity`. Inheritance in entities is often better replaced by composition.

## Recap

- The foreign key lives on one table. That entity is the **owning side**, and only changes there are saved.
- `@OneToMany(mappedBy = "...")` is the inverse side. Always use `mappedBy` and write `add/remove` helpers that update both sides.
- Make every association `LAZY` explicitly (`@ManyToOne` and `@OneToOne` default to EAGER). Fetch what you need with `JOIN FETCH`, `@EntityGraph` or DTOs.
- Cascade only along **ownership** (order to items). Never cascade `REMOVE`/`ALL` on `@ManyToMany`.
- Use `Set` for `@ManyToMany`; use a join entity when the link has its own data.
- Mutate existing collections instead of replacing them when `orphanRemoval` is on.
- Avoid Lombok `@Data` and entity JSON serialization; use DTOs.
- Do not map unbounded collections; query them with paging instead.

## Check yourself

:::qa You add an `Order` to `customer.getOrders()` but never call `order.setCustomer(customer)`. What ends up in the database?
The order row is saved (if cascaded) with `customer_id = NULL`, because the `Order.customer` field is the owning side and only the owning side writes the foreign key. A helper like `customer.addOrder(order)` prevents it.
:::

:::qa Why does a `@OneToMany` without `mappedBy` create a join table?
Without `mappedBy`, Hibernate treats it as a separate unidirectional relationship that owns itself, and the default way to store a unidirectional one-to-many is a join table. With `mappedBy` it uses the existing foreign key on the many side.
:::

:::qa What exactly causes `A collection with cascade="all-delete-orphan" was no longer referenced by the owning entity instance`, and how do you avoid it?
Replacing a managed collection with a new object via `setItems(new ArrayList<>(...))`. Hibernate tracks the original collection instance. Instead call `clear()` and `addAll(...)` on the existing collection.
:::

:::qa Why is `CascadeType.ALL` on a `@ManyToMany` dangerous?
Removing one side cascades `REMOVE` to the other side, which is shared by other rows. It deletes shared data or fails with foreign key violations. Cascade only for owned children.
:::

:::qa `join fetch` of two `List` collections throws `MultipleBagFetchException`. Name two ways to fix it.
Use `Set` for the collections, or fetch only one collection per query and load the second with a separate query (or `@BatchSize`) in the same transaction.
:::
