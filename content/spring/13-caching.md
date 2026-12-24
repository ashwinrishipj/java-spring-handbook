---
title: Caching
summary: Remember the result of an expensive method call so the next identical call is instant, and avoid stale data, leaks and silent misses.
level: intermediate
---

## Why do we need this?

Your product page shows the category list. It comes from a database query that joins four tables and takes 300 ms. The categories change twice a month. Yet every single page view runs that query again.

```java
public List<Category> categories() {
    return jdbc.query(BIG_JOIN_SQL, mapper);     // 300 ms, every time, for the same answer
}
```

With 100 visitors per second, you are asking the database the same question 100 times a second and getting the same answer. The same happens with remote APIs (exchange rates, geo lookups), heavy calculations, and rendered fragments. It wastes database capacity, adds latency for users, and can cost real money (paid APIs).

The fix is a **cache**: a fast memory store. First call: do the work and keep the answer. Next calls: return the kept answer instantly.

Writing this by hand means a `Map`, null checks, expiry, thread safety, and cache code mixed into every method. Spring's **cache abstraction** lets you add one annotation, `@Cacheable`, and swap the storage (in-memory, Caffeine, Redis) with configuration only.

:::why
Caching trades a little memory for a lot of speed by remembering results of slow, repeatable calls, and Spring lets you add it with an annotation instead of hand-written maps.
:::

## The idea in plain words

You are a librarian. Visitors keep asking "what's the phone number of the town hall?" The first time you look it up in a thick directory (slow). Then you write it on a sticky note on your desk. Next time, you glance at the note (fast).

Three questions come with every sticky-note system:

1. **What's on the label?** (the cache **key**: here, "town hall")
2. **When do I throw the note away?** (**eviction**: when the number changes, or after a week)
3. **How many notes fit on my desk?** (**size limit**: or the desk fills up)

This pattern is called **cache-aside**: the code asks the cache first; on a miss it loads from the real source and stores the result.

```text
call getUser(7)
   │
   ▼
 ┌──────────────┐  hit   ┌─────────────────────┐
 │ cache "users"│───────►│ return stored value │
 │   key = 7    │        └─────────────────────┘
 └──────┬───────┘
        │ miss
        ▼
  run real method (slow) ──► store under key 7 ──► return
```

In Spring this is done with a **proxy** (see the AOP topic). The proxy checks the cache before your method body is even entered.

## How it works

### Setup

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-cache</artifactId>
</dependency>
```

```java title="CacheConfig.java"
@Configuration
@EnableCaching
public class CacheConfig { }
```

Without any other setup, Boot uses a simple `ConcurrentHashMap`-based store. Fine for learning, not for production (no expiry, no size limit).

### `@Cacheable`: read through the cache

```java title="CategoryService.java"
@Service
public class CategoryService {

    @Cacheable("categories")                      // cache name
    public List<Category> all() {
        return repo.findAll();                    // only runs on a miss
    }

    @Cacheable(cacheNames = "users", key = "#id")
    public User find(Long id) {
        return repo.findById(id).orElseThrow();
    }
}
```

- The **cache name** (`"users"`) is like a table name: a separate bucket of keys.
- The **key** decides the label. By default: no parameters means a constant key; one parameter means that parameter; several parameters mean a combined key built from all of them.
- If a key is found, the method body is **skipped entirely**.

### Choosing keys with SpEL

```java
@Cacheable(cacheNames = "users", key = "#id")                         // param by name
@Cacheable(cacheNames = "users", key = "#p0")                         // first parameter
@Cacheable(cacheNames = "prices", key = "#sku + ':' + #currency")     // combine
@Cacheable(cacheNames = "orders", key = "#req.customerId")            // a property
@Cacheable(cacheNames = "all",    key = "#root.methodName")           // method name
```

`#id` works because the compiler keeps parameter names. Spring Boot's Maven/Gradle plugins enable `-parameters` for you. If you build without it, use `#p0` / `#a0`.

### `condition` and `unless`

```java
@Cacheable(cacheNames = "users", key = "#id",
           condition = "#id > 0",             // checked BEFORE: only cache for ids > 0
           unless = "#result == null")        // checked AFTER: don't store null results
public User find(Long id) { ... }
```

| | When evaluated | Can use `#result`? | Skips |
|---|---|---|---|
| `condition` | before the method | no | both lookup and store |
| `unless` | after the method | yes | only the store |

### `@CachePut`: always run, then update the cache

```java
@CachePut(cacheNames = "users", key = "#user.id")
public User update(User user) {
    return repo.save(user);               // ALWAYS runs; the result replaces the cached entry
}
```

### `@CacheEvict`: remove entries

```java
@CacheEvict(cacheNames = "users", key = "#id")
public void delete(Long id) { repo.deleteById(id); }

@CacheEvict(cacheNames = "users", allEntries = true)     // wipe the whole cache
public void deleteAllUsers() { repo.deleteAll(); }

@CacheEvict(cacheNames = "users", key = "#id", beforeInvocation = true)
public void risky(Long id) { ... }       // evict even if the method throws
```

By default eviction happens **after** the method succeeds. With `beforeInvocation = true` it happens before.

### `@Caching` and `@CacheConfig`

Combine several operations on one method, and share the cache name across a class:

```java
@Service
@CacheConfig(cacheNames = "users")            // default cache name for the class
public class UserService {

    @Cacheable(key = "#id")
    public User find(Long id) { ... }

    @Caching(
        put   = @CachePut(key = "#result.id"),
        evict = @CacheEvict(cacheNames = "userList", allEntries = true))
    public User create(User u) { return repo.save(u); }
}
```

### Choosing a cache provider

| Provider | Good for | Notes |
|---|---|---|
| `ConcurrentMapCache` (default) | tests, demos | no expiry, no size limit |
| **Caffeine** | one JVM, production | fast, TTL + max size, stats |
| **Redis** | several instances | shared, survives restarts, needs serialization |
| EhCache / JCache | existing setups | supported through JCache |

**Caffeine** (add `com.github.ben-manes.caffeine:caffeine`):

```yaml title="application.yml"
spring:
  cache:
    type: caffeine
    cache-names: users,categories
    caffeine:
      spec: maximumSize=1000,expireAfterWrite=10m,recordStats
```

For different TTLs per cache, declare your own `CacheManager`:

```java
@Bean
public CacheManager cacheManager() {
    CaffeineCacheManager m = new CaffeineCacheManager();
    m.setCaffeine(Caffeine.newBuilder()
        .maximumSize(1_000)
        .expireAfterWrite(Duration.ofMinutes(10))
        .recordStats());
    return m;
}
```

**Redis** (add `spring-boot-starter-data-redis`):

```yaml
spring:
  cache:
    type: redis
    redis:
      time-to-live: 10m
      key-prefix: "shop::"
      cache-null-values: false
```

and store values as JSON instead of Java serialization:

```java
@Bean
public RedisCacheConfiguration redisCacheConfiguration() {
    return RedisCacheConfiguration.defaultCacheConfig()
        .entryTtl(Duration.ofMinutes(10))
        .disableCachingNullValues()
        .serializeValuesWith(RedisSerializationContext.SerializationPair
            .fromSerializer(new GenericJackson2JsonRedisSerializer()));
}
```

### Measuring

With Actuator and Micrometer, caches that record stats publish `cache.gets` (tagged `result=hit` or `result=miss`), `cache.puts` and `cache.evictions`. Hit ratio = hits / (hits + misses). `/actuator/caches` lists caches and lets you clear them. A hit ratio below ~50% usually means the key is wrong or the data isn't repeatable, and the cache is just adding overhead.

## Edge cases & gotchas

### Self-invocation bypasses the cache

```java
@Service
public class UserService {
    public UserDto profile(Long id) {
        User u = find(id);                // ❌ this.find(): proxy skipped, no caching
        return UserDto.from(u);
    }
    @Cacheable("users")
    public User find(Long id) { ... }
}
```

Caching is AOP advice, so a call from the same class doesn't pass through the proxy. Move `find` to another bean (the usual best fix). Details and other fixes are in the AOP topic.

### `@Cacheable` on private, static or final methods

Same reason: the proxy can't intercept them. No error, no caching. Annotate `public` methods called from other beans, and put annotations on the concrete class (not only on an interface) to be safe.

### Null results are cached too

```java
@Cacheable("users")
public User find(Long id) { return repo.findById(id).orElse(null); }
```

The first call for a missing user stores `null` under that id. If the user is created a minute later, `find` still says `null` until the entry expires. Add `unless = "#result == null"` to avoid storing misses (if misses are common and cheap, caching them may actually be what you want, to stop repeated lookups of non-existent ids; choose on purpose).

When the method returns `Optional<T>`, Spring caches the *content* (the unwrapped value) and rewraps it, and treats an empty Optional as `null`.

### Keys from several arguments or objects without `equals`

Many parameters become one composite key built from `equals`/`hashCode`. If a parameter is a custom object **without** `equals`/`hashCode`, every call has a different identity and the cache **never hits**:

```java
@Cacheable("search")
public List<Item> search(SearchCriteria c) { ... }      // SearchCriteria has no equals()
```

Make parameter classes records (free `equals`/`hashCode`), or write a key: `key = "#c.text + '|' + #c.page"`.

If the key expression evaluates to `null`, you get `IllegalArgumentException: Null key returned for cache operation (maybe you are using named params on classes without debug info?)`.

### Mutable cached objects

With in-memory providers (ConcurrentMap, Caffeine) the cache stores a **reference** to the same object, not a copy:

```java
User u = users.find(7L);        // from cache
u.setName("HACKED");            // changes the cached instance for everyone!
```

Anyone who mutates a cached object corrupts the cache. Cache immutable objects (records, `List.copyOf`) or DTOs, and return copies if callers might modify them. Redis stores serialized copies, so this problem "disappears" there, and then shows up as a surprise when you move from Caffeine to Redis and the behaviour differs.

### Stale data and eviction

A cache that never forgets serves stale answers. Choose a strategy:

- **TTL** (`expireAfterWrite=10m`): simple; data is at most 10 minutes old.
- **Explicit evict on update**: `@CacheEvict` or `@CachePut` in the write method. The cache **name and key must match exactly** the ones used by `@Cacheable`, otherwise the evict silently hits nothing (`"user"` vs `"users"`, `#id` vs `#user.id`).
- **Both**: evict on update, TTL as a safety net for changes you forgot (admin edits, other services, SQL scripts).

`@CachePut` must return exactly what the cached getter returns. If `find(id)` caches a `User` but your `@CachePut` method returns a `UserDto`, readers then get a `ClassCastException` or the wrong shape.

### Cache stampede (thundering herd)

When a hot entry expires, 500 concurrent requests all miss and all hit the database at once. `@Cacheable(sync = true)` makes the cache lock per key so only one thread loads the value while the others wait:

```java
@Cacheable(cacheNames = "categories", sync = true)
public List<Category> all() { ... }
```

Limits: `sync = true` locks only inside **one JVM** (three app instances can still all load), allows only one cache name, and doesn't support `unless`. Also consider Caffeine's `refreshAfterWrite` and random TTL jitter.

### `@Cacheable` with `@Transactional`

The cache proxy and the transaction proxy both wrap the bean. A `@CacheEvict` runs when the method **returns**, which may be *before* the transaction commits. Another request in that gap re-reads the old row from the DB and stores it again: stale data that sticks for a full TTL. Use a transaction-aware cache manager (`RedisCacheManager.builder(...).transactionAware()`, or wrap with `TransactionAwareCacheManagerProxy`), or evict in a `@TransactionalEventListener(AFTER_COMMIT)`.

### Redis and serialization

Redis cache values use **JDK serialization** by default, which needs `Serializable`:

```output
java.lang.IllegalArgumentException: DefaultSerializer requires a Serializable payload
but received an object of type [com.example.User]
```

Making classes `Serializable` works but stores unreadable binary, which breaks on class renames. Prefer the JSON serializer shown above. With JSON, generic types and records can deserialize as `LinkedHashMap` if no type info is stored (`GenericJackson2JsonRedisSerializer` adds `@class`, which works but ties data to class names). Evict or version the cache name (`users-v2`) when you change the class.

### Unbounded growth

`ConcurrentMapCache` has no TTL and no max size. Cache `search(String text)` with arbitrary user text and the map grows until you run out of heap: a memory leak that looks like "the app slows down after a week". Always use a provider with `maximumSize` and a TTL for keys with open-ended ranges.

### Several instances, several caches

A local cache (Caffeine) belongs to one JVM. After an update on instance A, instance B still serves the old value until its TTL ends. Fix: use a shared cache (Redis), a short TTL, or publish an "evict" message to all instances. Accept short staleness only for data where that's fine.

### Don't cache user-specific data under a shared key

```java
@Cacheable("dashboard")                     // ❌ no user in the key!
public Dashboard dashboard(Authentication auth) { ... }
```

Here the key comes from the single parameter, a `UsernamePasswordAuthenticationToken` object, which may hit or miss unpredictably. Worse, a method like `currentUserOrders()` (no parameters, reading the user from the security context) gets the constant key, so **the first user's data is shown to everybody**. Always include the user in the key: `key = "#root.target.currentUserId() + ':' + #page"`, or better, pass the user id as a parameter.

### `Page` results and the cache

`@Cacheable` on a method returning `Page<T>`: the key includes the `Pageable` (fine, `PageRequest` has `equals`). But `PageImpl` doesn't deserialize from JSON in Redis, and Spring Data warns that serializing `PageImpl` has no stable structure. Cache a `List<Dto>` plus the total, or your own `PageResponse` record.

### Caching in tests

Tests that call a service twice and expect fresh data will see cached data. Switch the cache off in tests with `spring.cache.type=none`, or clear it in `@BeforeEach`:

```java
cacheManager.getCacheNames().forEach(n -> cacheManager.getCache(n).clear());
```

And test the cache **explicitly** at least once (call twice, verify the repository mock was invoked once).

:::interview
"Why does `@Cacheable` sometimes not cache?" The shortlist: called from within the same class, method isn't public, `@EnableCaching` missing, key varies each time (no `equals`), `condition` is false, or the cache name is spelled differently.
:::

## Recap

- A cache remembers results of slow, repeatable calls. Spring's abstraction adds it via `@EnableCaching` plus `@Cacheable`, `@CachePut`, `@CacheEvict`.
- The **key** and **cache name** must be right: SpEL keys (`#id`, `#p0`), and the same name/key in evict as in get.
- `condition` runs before the call; `unless` runs after and can see `#result`.
- The default store has no expiry or size limit. Use Caffeine (single instance) or Redis (shared) with a TTL and max size.
- Self-invocation, private methods and `new` objects bypass the proxy and therefore the cache.
- Beware of caching `null`, mutable objects, per-user data under shared keys, and stale data after updates.
- Measure hit ratio; a cache that doesn't hit is only cost.

## Check yourself

:::qa A method `find(SearchCriteria c)` is `@Cacheable` but the repository is called every time, even for identical searches. Why?
`SearchCriteria` has no `equals`/`hashCode`, so each instance is a different key and nothing ever hits. Make it a record (or implement them), or give an explicit `key` built from its fields.
:::

:::qa What is the difference between `condition` and `unless`?
`condition` is evaluated before the method runs and can't use `#result`; if false, the cache is skipped entirely (no lookup, no store). `unless` runs after the method and can use `#result`; if true, only the *storing* is skipped.
:::

:::qa You evict `users` with `@CacheEvict("user", key = "#id")` but `@Cacheable` uses the name `"users"`. What happens?
Nothing visible: the evict targets a different cache name, so stale entries stay. No error is raised. Cache names and keys must match exactly.
:::

:::qa Why can an in-memory cache return an object that someone else modified?
Caffeine and ConcurrentMap store references, not copies. If a caller changes the returned object, the cached instance changes for all later readers. Cache immutable values or copies.
:::

:::qa `@Cacheable(sync = true)` is used on three app instances. How many threads load the same missing key?
Up to three: one per instance. `sync` locks only inside a single JVM. For cluster-wide protection use a shared cache with distributed locking or accept the small herd.
:::
