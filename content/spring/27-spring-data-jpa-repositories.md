---
title: Spring Data JPA Repositories
summary: Declare an interface and get CRUD, derived queries, paging, projections and dynamic filters without writing implementations.
level: intermediate
---

## Why do we need this?

Even with JPA, a data-access class for one entity looks like this:

```java
// ❌ bad: the same DAO, copy-pasted for User, Product, Order, Invoice...
@Repository
public class UserDao {
    @PersistenceContext EntityManager em;

    public User save(User u)        { em.persist(u); return u; }
    public User findById(Long id)   { return em.find(User.class, id); }
    public List<User> findAll()     { return em.createQuery("select u from User u", User.class).getResultList(); }
    public User findByEmail(String e) {
        return em.createQuery("select u from User u where u.email = :e", User.class)
                 .setParameter("e", e).getSingleResult();
    }
    public void delete(User u)      { em.remove(em.contains(u) ? u : em.merge(u)); }
}
```

For 30 entities that is 30 near-identical classes, each with chances for typos, forgotten transactions and inconsistent null handling. And paging, sorting, counting and "find by name containing" make each one longer.

**Spring Data JPA** says: *describe what you want as an interface; I will generate the code.* You write `interface UserRepository extends JpaRepository<User, Long>` and instantly get save, find, delete, paging and sorting. Add a method named `findByEmail` and Spring builds the query from the *name*.

:::why
Almost every entity needs the same CRUD plumbing. Spring Data generates it from an interface, so you only write the queries that are actually special.
:::

## The idea in plain words

Imagine a restaurant where you hand the waiter a note: "one pizza, no onions". You do not tell the kitchen *how* to make it. A repository interface is that note. At startup Spring reads each interface, **builds a proxy object** that implements it, and registers it as a bean. When you call `findByEmail("a@b.com")`, the proxy looks at the method name (parsed once at startup), turns it into a JPQL query, runs it through the `EntityManager`, and returns the result.

```text
 UserRepository (interface, you write)
        │  Spring creates at startup
        ▼
 JDK proxy ──► SimpleJpaRepository (provides save/find/delete...)
        │      + query lookup: derived name / @Query / named query
        ▼
   EntityManager ──► Hibernate ──► PostgreSQL
```

Because the name is parsed at **startup**, a typo fails the app immediately instead of surprising you in production. That is a feature.

## How it works

### The repository hierarchy

```text
Repository<T,ID>                      (marker, no methods)
  └─ CrudRepository<T,ID>             save, findById, findAll(Iterable), count, delete...
       └─ ListCrudRepository          same, but returns List instead of Iterable
  └─ PagingAndSortingRepository       findAll(Sort), findAll(Pageable)
JpaRepository<T,ID>  = ListCrudRepository + ListPagingAndSortingRepository
                       + QueryByExampleExecutor + flush(), saveAndFlush(), deleteAllInBatch()...
```

In practice you extend `JpaRepository`. Extend a smaller interface when you want to **expose less** (for example read-only: `extends Repository<Product, Long>` and declare only `find` methods).

```java title="UserRepository.java"
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);
}
```

No `@Repository` needed. Boot's auto-configuration scans for interfaces extending `Repository` under your main application package.

### The CRUD methods you get

| Method | Notes |
|---|---|
| `save(entity)` | Insert **or** update; returns the managed instance |
| `saveAll(entities)` | Loops `save` |
| `findById(id)` | Returns `Optional<T>` |
| `findAll()`, `findAll(Sort)`, `findAll(Pageable)` | Whole table / sorted / one page |
| `findAllById(ids)` | One `IN` query |
| `existsById(id)`, `count()` | Cheap checks |
| `deleteById(id)`, `delete(e)`, `deleteAll()` | Load, then remove |
| `deleteAllInBatch()`, `deleteAllByIdInBatch(ids)` | One `DELETE` statement |
| `getReferenceById(id)` | Lazy proxy, no SELECT yet |
| `flush()`, `saveAndFlush()` | Force SQL out now |

### Derived query methods

Spring splits the method name: a **subject** (`find...By`, `exists...By`, `count...By`, `delete...By`) and **predicates** joined by `And`/`Or`.

```java
public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByEmail(String email);
    List<User> findByLastNameAndActiveTrue(String lastName);
    List<User> findByAgeGreaterThan(int age);
    List<User> findByNameContainingIgnoreCase(String fragment);
    List<User> findByStatusIn(Collection<Status> statuses);
    List<User> findByAgeBetween(int from, int to);
    List<User> findByDeletedAtIsNull();
    List<User> findTop3ByOrderByCreatedAtDesc();
    List<User> findDistinctByLastName(String lastName);
    boolean existsByEmail(String email);
    long countByActiveTrue();
    long deleteByActiveFalse();                // loads, then deletes one by one!
}
```

Common keywords:

| Keyword | Example | JPQL idea |
|---|---|---|
| `And`, `Or` | `findByAAndB` | `a = ?1 and b = ?2` |
| `Is`, `Equals` | `findByName` | `name = ?1` |
| `Not` | `findByNameNot` | `name <> ?1` |
| `GreaterThan`, `LessThanEqual` | `findByAgeGreaterThan` | `age > ?1` |
| `Between` | `findByAgeBetween` | `age between ?1 and ?2` |
| `Like`, `Containing`, `StartingWith`, `EndingWith` | `findByNameContaining` | `like %?1%` |
| `IgnoreCase` | `findByNameIgnoreCase` | `upper(name) = upper(?1)` |
| `In`, `NotIn` | `findByIdIn` | `id in ?1` |
| `IsNull`, `IsNotNull` | `findByEndDateIsNull` | `is null` |
| `True`, `False` | `findByActiveTrue` | `active = true` |
| `OrderBy...Asc/Desc` | `findByAgeOrderByNameAsc` | `order by` |
| `Top`/`First` N | `findTop3By...` | limit N |
| `Distinct` | `findDistinctBy...` | `select distinct` |

You can walk into related entities with property paths: `findByAddressCity(String city)` or, to be explicit, `findByAddress_City`.

### @Query: when the name is too long

```java
@Query("select u from User u where u.email = :email and u.active = true")
Optional<User> findActiveByEmail(@Param("email") String email);

@Query("select u from User u where u.lastName = ?1")          // positional
List<User> byLast(String lastName);

@Query(value = "select * from users where email ilike :pattern", nativeQuery = true)
List<User> searchNative(@Param("pattern") String pattern);
```

Use JPQL for portability and type checks, native SQL for database features such as `ILIKE`, window functions or JSON operators.

### Modifying queries

```java
@Modifying(clearAutomatically = true, flushAutomatically = true)
@Transactional
@Query("update User u set u.active = false where u.lastLogin < :cutoff")
int deactivateOld(@Param("cutoff") Instant cutoff);
```

It returns the number of affected rows. `@Modifying` is mandatory for `UPDATE`/`DELETE` queries; the flags are explained in the gotchas.

### Projections: fetch only what you need

```java
// 1. Interface projection: Spring creates a proxy backed by the selected columns
public interface UserSummary {
    String getName();
    String getEmail();
}

// 2. Record/class DTO projection
public record UserDto(String name, String email) {}

List<UserSummary> findByActiveTrue();
List<UserDto> findByLastName(String lastName);

// 3. Dynamic: caller picks the type
<T> List<T> findByActiveTrue(Class<T> type);

// JPQL constructor expression
@Query("select new com.example.UserDto(u.name, u.email) from User u where u.age > :a")
List<UserDto> adults(@Param("a") int age);
```

A closed projection runs `select name, email from users ...` instead of loading every column and every dirty-checked entity. For read-only lists, projections are faster and sidestep lazy-loading problems.

### Pageable, Sort, Page, Slice

```java
Page<User> findByActiveTrue(Pageable pageable);
Slice<User> findByLastName(String lastName, Pageable pageable);
List<User> findByAgeGreaterThan(int age, Sort sort);

// calling it
Pageable p = PageRequest.of(0, 20, Sort.by("createdAt").descending());   // page index starts at 0
Page<User> page = repo.findByActiveTrue(p);
page.getContent();       // the 20 users
page.getTotalElements(); // from the count query
page.getTotalPages();
```

| Return type | Extra count query? | Knows total? | Use when |
|---|---|---|---|
| `Page<T>` | Yes (`select count(...)`) | Yes | UI needs "page 3 of 17" |
| `Slice<T>` | No (fetches size+1 rows) | Only "has next" | Infinite scroll, "load more" |
| `List<T>` + `Pageable` | No | No | You only need the rows |

### Dynamic filters: Specifications and Query by Example

When filters are optional (name? status? date range?), method names explode (`findByNameAndStatusAndCreatedAtBetween...` and all combinations). Use **Specifications**:

```java
public interface UserRepository
        extends JpaRepository<User, Long>, JpaSpecificationExecutor<User> {}

public class UserSpecs {
    public static Specification<User> nameLike(String name) {
        return (root, query, cb) -> name == null ? cb.conjunction()
            : cb.like(cb.lower(root.get("name")), "%" + name.toLowerCase() + "%");
    }
    public static Specification<User> hasStatus(Status status) {
        return (root, query, cb) -> status == null ? cb.conjunction()
            : cb.equal(root.get("status"), status);
    }
}

Page<User> result = repo.findAll(
    UserSpecs.nameLike(name).and(UserSpecs.hasStatus(status)), pageable);
```

`cb.conjunction()` means "always true", so a missing filter simply disappears. **Query by Example** (`repo.findAll(Example.of(probe))`) is simpler but limited to equality-ish matching.

### @EntityGraph

```java
@EntityGraph(attributePaths = {"orders", "address"})
Optional<User> findWithOrdersById(Long id);
```

Tells Hibernate to load the listed associations in the same query. A clean way to avoid lazy-loading trouble per method.

### Custom repository fragments

For logic that needs a real `EntityManager` or `CriteriaBuilder`:

```java
public interface UserRepositoryCustom {
    List<User> searchComplex(UserFilter filter);
}

public class UserRepositoryCustomImpl implements UserRepositoryCustom {
    @PersistenceContext private EntityManager em;
    public List<User> searchComplex(UserFilter f) { /* criteria or JPQL */ return List.of(); }
}

public interface UserRepository extends JpaRepository<User, Long>, UserRepositoryCustom {}
```

The implementation class is found by the **interface name + `Impl`**.

### Auditing

```java
@Configuration
@EnableJpaAuditing
class AuditConfig {
    @Bean AuditorAware<String> auditor() {
        return () -> Optional.ofNullable(SecurityContextHolder.getContext().getAuthentication())
                             .map(Authentication::getName);
    }
}

@MappedSuperclass
@EntityListeners(AuditingEntityListener.class)
public abstract class Auditable {
    @CreatedDate     @Column(updatable = false) private Instant createdAt;
    @LastModifiedDate                           private Instant updatedAt;
    @CreatedBy       @Column(updatable = false) private String createdBy;
    @LastModifiedBy                              private String updatedBy;
}
```

### SpEL in @Query, return types, soft delete

```java
@Query("select e from #{#entityName} e where e.active = true")
List<T> allActive();                          // handy in a generic base repository

Stream<User> streamByActiveTrue();            // close it! use inside @Transactional
Optional<User> findFirstByEmailOrderByIdAsc(String email);
```

Soft delete (mark instead of remove), with Hibernate 6.3+ annotations:

```java
@Entity
@SQLDelete(sql = "update users set deleted = true where id = ?")
@SQLRestriction("deleted = false")
public class User { /* boolean deleted; */ }
```

Now `repo.delete(user)` runs an UPDATE, and every query automatically adds `where deleted = false`. (`@Where` is the older name.)

## Edge cases & gotchas

### findById returns Optional; .get() can throw

```java
User u = repo.findById(99L).get();
```

```output
java.util.NoSuchElementException: No value present
```

Use `orElseThrow(() -> new UserNotFoundException(99L))` so your error handler maps it to a 404 with a useful message.

### getReferenceById: the exception comes later

`getReferenceById(id)` returns a **lazy proxy** and runs no SQL. If the row does not exist, you only find out when you first touch a field, as `EntityNotFoundException: Unable to find com.example.User with id 99`, possibly outside a transaction (then `LazyInitializationException`). It is useful to *set a foreign key* (`order.setUser(repo.getReferenceById(id))`) without loading the user, not for reading.

### save() is insert OR update, and you must use its return value

```java
User saved = repo.save(user);   // ✅ use `saved`, not `user`
```

`save` checks `isNew()`: for an entity with a `null` id (or a `null` `@Version`) it calls `persist`; otherwise it calls **`merge`**, which does a SELECT first. If you generate ids yourself (UUID, assigned business keys) without a `@Version`, Spring thinks every entity is "not new", so each insert becomes *SELECT then INSERT*. Fix: add a `@Version` field, or implement `Persistable<ID>`:

```java
@Entity
public class Country implements Persistable<String> {
    @Id private String code;
    @Transient private boolean isNew = true;
    @PostLoad @PostPersist void markNotNew() { this.isNew = false; }
    @Override public String getId() { return code; }
    @Override public boolean isNew() { return isNew; }
}
```

### A typo in a derived query fails at startup

```output
Caused by: org.springframework.data.mapping.PropertyReferenceException:
  No property 'emial' found for type 'User'; Did you mean 'email'
```

Wrapped in "Failed to create query for method ... findByEmial(java.lang.String)". Good: fail-fast. Contrast with raw string queries, which blow up only when called (though `@Query` JPQL is also validated at startup).

### Long method names are a smell

`findByFirstNameAndLastNameAndStatusAndCreatedAtAfterOrderByCreatedAtDesc` compiles, but nobody can read it and renaming a field means renaming methods. Past two or three conditions, switch to `@Query` or a Specification.

### @Modifying queries bypass the persistence context

```java
User u = repo.findById(1L).get();         // managed, active = true
repo.deactivateOld(cutoff);               // SQL updates the row directly
u.isActive();                             // still true! the entity is stale
```

The bulk UPDATE goes straight to the database; Hibernate's in-memory copy is unchanged. `clearAutomatically = true` clears the persistence context afterwards (so reloads see the new data, but **unsaved changes to other managed entities are discarded**, so pair it with `flushAutomatically = true`). Also, without a transaction you get:

```output
jakarta.persistence.TransactionRequiredException: Executing an update/delete query
```

Put `@Transactional` on the repository method or (better) the service.

### deleteBy and deleteAll are slow

`deleteByActiveFalse()` and `deleteAll()` **load every entity**, then call `remove` one by one, producing N+1 DELETEs (and running cascades and lifecycle callbacks). For bulk work use `deleteAllInBatch()` or a `@Modifying @Query("delete from User u where u.active = false")`. The catch with bulk deletes: no JPA cascades and no entity callbacks, so delete children first (or rely on DB-level `ON DELETE CASCADE`).

### Paging with JOIN FETCH on a collection

```java
@Query("select u from User u join fetch u.orders")
Page<User> withOrders(Pageable p);
```

```output
HHH90003004: firstResult/maxResults specified with collection fetch; applying in memory
```

(Older Hibernate: `HHH000104`.) Because joining a collection multiplies rows, SQL `LIMIT` cannot cut by parent, so Hibernate loads **everything** and paginates in Java. With big tables that means `OutOfMemoryError`. Fix: page the ids first, then fetch, or use `@BatchSize` (see the N+1 topic).

### Sort from user input

```java
repo.findAll(Sort.by(request.getParam("sort")));   // ❌ user-controlled
```

An unknown property gives `PropertyReferenceException: No property 'foo' found for type 'User'` (a 500 for the caller), and with `JpaSort.unsafe` or native queries it can become real injection. Whitelist allowed property names (`Set.of("name", "createdAt")`).

### One result, none, or many

| Return type | 0 rows | 2+ rows |
|---|---|---|
| `User` | `null` | `IncorrectResultSizeDataAccessException` |
| `Optional<User>` | empty | `IncorrectResultSizeDataAccessException` |
| `List<User>` | empty list | the list |

A missing unique constraint is the usual reason for "2+ rows". Use `findFirstBy...OrderBy...` if you really want "the first one".

### findAll() on a big table

`repo.findAll()` loads every row *and* keeps them all in the persistence context. A million-row table means gigabytes. Use `Pageable`, a `Stream` inside a `@Transactional(readOnly = true)` method, or a projection.

### Empty IN lists

`findByIdIn(List.of())` is handled by Hibernate 6 (it generates a condition that is always false), but do not rely on that across providers and versions. Short-circuit in your code: `if (ids.isEmpty()) return List.of();`. Also, very large lists hit PostgreSQL's 32767 bind-parameter limit; chunk them.

### Page triggers a second query

A `Page` return type runs the data query **and** a `select count(...)`. On a huge table that count is slow. Use `Slice` if you do not need the total. For `@Query` methods you can supply `countQuery = "select count(u) from User u where ..."` to skip joins in the count. Native queries with `Pageable` **require** a `countQuery`, otherwise paging fails or counts incorrectly.

### LIKE, wildcards and case

Derived `Containing`/`StartingWith` methods **escape** `%` and `_` in the argument, so searching for `50%` works. In your own `@Query ... like %:q%`, they are *not* escaped and a user typing `%` matches everything. Also: PostgreSQL `LIKE` is case-sensitive. `IgnoreCase` produces `upper(...)`/`lower(...)` comparisons, which cannot use a plain index on the column (you need a functional index on `lower(name)`). HQL 6 supports `ilike`.

### Interface projections that are not really projections

A **closed** interface projection (only simple getters) selects just those columns. But an **open** projection using `@Value("#{target.firstName + ' ' + target.lastName}")` forces Spring to load the *whole entity*, defeating the purpose. Nested projections over associations may also fetch whole related entities. Check the SQL log.

### Specification joins duplicate rows

Joining a collection in a Specification returns one row per child. Add `query.distinct(true)` inside the specification, and be aware that `Page` counts can then be off. If a count must be exact, use a subquery (`exists`) instead of a join.

### Repository not found

If your repository sits outside the `@SpringBootApplication` package, you get `No qualifying bean of type 'com.x.UserRepository'`. Move it, or declare `@EnableJpaRepositories(basePackages = "com.x")` (and `@EntityScan` for entities). Declaring `@EnableJpaRepositories` turns off Boot's default scanning, so list **all** the packages.

### Transactions come built in

`SimpleJpaRepository` is annotated `@Transactional(readOnly = true)` at class level and `@Transactional` on write methods like `save` and `delete`. So each repository call alone is atomic. But **two** repository calls in a service are two transactions unless the service method itself is `@Transactional`. Derived queries you add run read-only (also a hint to skip dirty checking). Methods taking `Optional<T>` as an *argument* are not supported.

### exists is cheaper than count or find

`existsByEmail` generates a `select ... fetch first 1 rows only`; `count(...) > 0` or `findByEmail(...).isPresent()` do more work. Use `exists` for "is it taken?" checks, and still rely on a unique constraint for races.

### @CreatedBy needs an AuditorAware

With `@EnableJpaAuditing` but no `AuditorAware` bean, `@CreatedDate` and `@LastModifiedDate` still work, but `@CreatedBy` stays `null` silently. And the entity (or its `@MappedSuperclass`) needs `@EntityListeners(AuditingEntityListener.class)`, or nothing is filled in at all.

## Recap

- A repository is an interface; Spring generates a proxy at startup. Extend `JpaRepository` and you get CRUD, paging and sorting for free.
- Derived query names are parsed at startup, so typos fail fast. Use `@Query` once names get long.
- `findById` gives `Optional`; handle the empty case. Use `save`'s return value, and implement `Persistable` for assigned ids.
- `@Modifying` queries need a transaction and bypass the persistence context; `deleteBy`/`deleteAll` delete one by one.
- Use projections for read-only lists, `Slice` when the total is not needed, Specifications for optional filters.
- Never combine `JOIN FETCH` of a collection with paging; never `findAll()` a big table; whitelist user-supplied sort fields.
- Auditing needs `@EnableJpaAuditing`, the entity listener and an `AuditorAware` bean for `@CreatedBy`.

## Check yourself

:::qa You rename the field `email` to `mail` but forget `findByEmail` in the repository. When do you find out?
At **application startup**: Spring parses derived queries when creating the repository bean and fails with `PropertyReferenceException: No property 'email' found for type 'User'`.
:::

:::qa After a `@Modifying` update, you reload the entity in the same transaction and see old values. Why, and what is the fix?
The bulk update bypasses the persistence context, which still holds the old managed instance (first-level cache). Use `@Modifying(clearAutomatically = true)` (with `flushAutomatically = true`) or call `em.clear()`/`refresh`.
:::

:::qa What is the difference between `Page` and `Slice`?
`Page` runs an extra `count` query so it knows the total elements and pages. `Slice` fetches one extra row to learn whether a next slice exists, with no count query. Prefer `Slice` for infinite scroll or when counting is expensive.
:::

:::qa Your entity has an assigned String id and no `@Version`. Every `save` of a brand-new entity runs a SELECT first. Why?
`isNew()` looks at a null id/version. An assigned id is non-null, so Spring calls `merge`, which SELECTs to check for an existing row. Fix with a `@Version` field or by implementing `Persistable` with your own `isNew()`.
:::

:::qa Why is `repo.deleteByActiveFalse()` risky on a table with 100,000 inactive rows?
It loads all matching entities and deletes each individually, so it uses lots of memory and issues 100,000 DELETEs. Use a bulk `@Modifying @Query("delete ...")` or `deleteAllInBatch`, remembering that cascades and entity callbacks will not run.
:::
