---
title: NoSQL: MongoDB & Redis
summary: When a relational table is not the best fit, and how to use MongoDB documents and Redis keys from Spring Boot safely.
level: intermediate
---

## Why do we need this?

A relational database such as PostgreSQL is a superb default. But some jobs make it work hard.

Imagine a product catalogue. A laptop has RAM and a screen size. A shirt has a size and a colour. A book has an author. In tables you end up with fifty mostly-empty columns, or a pile of extra tables and joins.

Or imagine your home page asks for the same "top 10 products" 5,000 times per second. Running that query every time is wasteful when the answer changes once a minute.

```text
// painful: the same expensive query, again and again
request 1    -> join 4 tables, sort, 80 ms
request 2    -> join 4 tables, sort, 80 ms
request 5000 -> join 4 tables, sort, 80 ms
```

**NoSQL** is a loose name for databases that do not use the classic table model. Two very popular ones solve the two problems above. **MongoDB** stores flexible JSON-like **documents**. **Redis** keeps simple **key to value** data in memory, so reads and writes are extremely fast.

They usually work *next to* a relational database, not instead of it.

:::why
MongoDB fits data that is naturally one nested object with a varying shape, and Redis fits small pieces of data that must be read or changed very fast.
:::

## The idea in plain words

A relational database is an accountant's office. Every fact is filed in exactly one place, and you combine folders to answer a question.

**MongoDB** is a filing cabinet of complete envelopes. The order envelope already holds the customer name and the list of items. Open one envelope and you have everything.

**Redis** is the sticky notes on your monitor. Instant to read, great for "today's passcode" or "how many visitors so far", but small, and you would not keep your only copy of the company accounts there.

```text
 PostgreSQL          MongoDB                      Redis
 orders + items      one document per order       "cart:42"  -> {...}
 joined by keys      { customer, items: [...] }   "hits"     -> 1057
```

## How it works

### MongoDB basics

| Relational word | MongoDB word |
|---|---|
| Table | Collection |
| Row | Document |
| Column | Field |
| Primary key | `_id` |

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-mongodb</artifactId>
</dependency>
```

```yaml title="application.yml"
spring:
  data:
    mongodb:
      uri: mongodb://localhost:27017/shop
```

A document class looks a lot like a JPA entity, but the annotations are different:

```java title="Order.java"
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.core.mapping.Field;
import org.springframework.data.mongodb.core.mapping.FieldType;

@Document("orders")
public class Order {

    @Id
    private String id;          // stored as _id, generated if null

    private String customer;

    @Field(value = "total_amount", targetType = FieldType.DECIMAL128)
    private BigDecimal total;   // see the gotcha about money below

    private Instant createdAt;

    private List<Item> items;   // embedded inside the order document

    public record Item(String sku, int qty) {}

    // constructors, getters and setters
}
```

Saving an order produces a document like this (from a real save; the generated id will differ for you):

```json
{
  "_id": {"$oid": "6b2c8871df42ca541b6e2ece"},
  "customer": "ann",
  "total_amount": {"$numberDecimal": "19.90"},
  "createdAt": {"$date": "2026-01-15T10:00:00Z"},
  "items": [{"sku": "A1", "qty": 2}],
  "_class": "com.example.shop.Order"
}
```

A generated `String id` is stored as a MongoDB `ObjectId` (an id you set yourself, such as `"acc1"`, stays a string). The extra `_class` field lets Spring know which Java type to rebuild.

### Repositories and templates

The repository style works just like Spring Data JPA:

```java title="OrderRepository.java"
import java.math.BigDecimal;
import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;

public interface OrderRepository extends MongoRepository<Order, String> {

    List<Order> findByCustomer(String customer);             // derived query

    List<Order> findByTotalGreaterThan(BigDecimal amount);

    @Query("{ 'items.sku': ?0 }")                            // look inside the array
    List<Order> containingSku(String sku);
}
```

For precise control, use `MongoTemplate`, especially for **partial updates**:

```java title="OrderService.java"
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private final MongoTemplate mongo;

    public OrderService(MongoTemplate mongo) { this.mongo = mongo; }

    public void addItem(String orderId, Order.Item item) {
        Query byId = new Query(Criteria.where("id").is(orderId));
        Update update = new Update().push("items", item);
        mongo.updateFirst(byId, update, Order.class);   // changes only "items"
    }
}
```

### Embed or reference?

This is the main design decision.

| Embed (put it inside) | Reference (store an id) |
|---|---|
| Read together with the parent | Read on its own |
| Belongs to one parent | Shared by many parents |
| Small and bounded | Can grow without limit |
| Order lines, address | Customer, product |

Copying a little data on purpose is normal. An order keeps the price **as it was** when bought, which is what you want anyway.

### Redis basics

Redis keeps data in memory and runs commands one at a time, so a single command is **atomic**: nobody sees it half done.

| Type | Good for | Sample command |
|---|---|---|
| String | Cache entry, counter, token | `SET`, `INCR` |
| Hash | An object with fields | `HSET` |
| List | Simple queue, recent items | `LPUSH` |
| Set | Unique members, tags | `SADD` |
| Sorted set | Leaderboard, ranking | `ZADD` |

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

```yaml title="application.yml"
spring:
  data:
    redis:
      host: localhost
      port: 6379
      timeout: 2s          # command timeout; do not leave a web request hanging
```

`StringRedisTemplate` stores plain readable strings. It is the best starting point:

```java title="RedisBasics.java"
import java.time.Duration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

@Service
public class RedisBasics {
    private final StringRedisTemplate redis;

    public RedisBasics(StringRedisTemplate redis) { this.redis = redis; }

    public void demo() {
        redis.opsForValue().set("greeting", "hello", Duration.ofMinutes(10));
        redis.opsForValue().increment("hits");              // atomic counter
        redis.opsForHash().put("cart:1", "A1", "2");
        redis.opsForZSet().add("board", "ann", 50);
        redis.opsForZSet().add("board", "bob", 90);
        System.out.println(redis.opsForZSet().reverseRange("board", 0, 1)); // [bob, ann]
    }
}
```

A key with a **TTL** (time to live) deletes itself. Name keys like a path, such as `shop:cart:42`, so they are easy to recognise.

### Caching with Redis

With the Redis starter present and `@EnableCaching` switched on, the `@Cacheable` annotations from the Caching topic store their values in Redis. Configure a TTL and a readable format:

```java title="CacheConfig.java"
import java.time.Duration;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.serializer.GenericJackson2JsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;

@Configuration
@EnableCaching
public class CacheConfig {

    @Bean
    RedisCacheConfiguration redisCacheConfiguration() {
        return RedisCacheConfiguration.defaultCacheConfig()
            .entryTtl(Duration.ofMinutes(5))
            .serializeValuesWith(SerializationPair.fromSerializer(
                new GenericJackson2JsonRedisSerializer()));
    }
}
```

This no-argument serializer has limits. It cannot write `java.time` fields. And if the cached value itself is a list from `List.of(...)` or `stream().toList()`, it is written but fails when read back. Return an `ArrayList`, or wrap the list in your own class or record.

The usual pattern is **cache-aside**: look in the cache, on a miss load from the database, store the result, and delete the entry when the data changes. `@Cacheable` and `@CacheEvict` do exactly this.

### Which database for what?

| Need | Reach for |
|---|---|
| Money, strong rules across many records | PostgreSQL |
| Nested objects with a varying shape | MongoDB (or PostgreSQL `jsonb`) |
| Cache, sessions, counters, rate limits | Redis |
| "We might need to scale one day" | PostgreSQL |

## Edge cases & gotchas

### BigDecimal is stored as a string by default

In Spring Boot 3.x, a `BigDecimal` field with no extra setting is saved as **text**: `"total_amount": "19.90"`. Text is compared letter by letter. I saved totals of 19.90, 9.00 and 100.00, then asked for totals greater than 50:

```output
[9.00]
```

`"9.00"` sorts after `"50"` because `9` is after `5`, and `"100.00"` sorts before it. No error, just wrong results. With `targetType = FieldType.DECIMAL128` on the field, the same query returns:

```output
[100.00]
```

Documents already saved as strings are not converted for you. You must migrate them.

:::edge
Surprise: your money query can silently return the cheapest order. Always set the decimal type.
:::

### save() replaces the whole document

Another service (or an older app version) added a field called `note` to an order. Your class has no `note` field. You load the order and save it again, unchanged:

```java
Order order = mongo.findById(id, Order.class);
mongo.save(order);
```

The `note` field is now **gone**. `save` writes exactly what your Java object knows. **Fix:** use `updateFirst` with `Update.set/inc/push` for partial changes.

### Lost updates

Two threads read an account with balance 100. One subtracts 30 and saves, the other subtracts 50 and saves. Without protection the second save wins and one withdrawal disappears. Add `@Version`:

```java
public class Account {
    @Id private String id;
    private int balance;
    private String owner;
    @Version private Long version;
    // getters and setters
}
```

Now the second `save` throws `OptimisticLockingFailureException` and the balance stays 70. For simple arithmetic an atomic update is even better:

```java
mongo.updateFirst(
    new Query(Criteria.where("id").is("acc1")),
    new Update().inc("balance", -10),
    Account.class);
```

Also note: if you build a **new** object with an existing id and a `null` version, Spring treats it as new, tries to insert, and throws `DuplicateKeyException`. The same happens to documents saved before you added `@Version`: they have no version field, so fill it in with a migration.

### @Indexed does nothing by default

```java
@Indexed(unique = true)
private String sku;
```

Index creation from annotations is **off** by default. I saved two documents with the same `sku` and both went in. No index also means every search scans the whole collection. **Fix:** create indexes in your deployment scripts, or for development set:

```properties
spring.data.mongodb.auto-index-creation=true
```

### Missing fields become null or 0

MongoDB does not force a shape. Old documents simply lack new fields. I inserted `{"_id": "old", "owner": "bo"}` and read it as an `Account`: `balance` came back as `0`, not an error. A renamed Java field behaves the same way: the data is still there under the old name, and your field is empty.

**Fix:** use `@Field("old_name")`, use wrapper types (`Integer`) when "missing" differs from "zero", and write data migrations when the shape changes.

The `_class` value has a similar catch. It holds the full class name, so moving packages can break polymorphic fields. Put `@TypeAlias("order")` on the class to store a short, stable name.

### Transactions are not automatic

Changing **one document** is atomic. Changing two documents is not, unless you use a transaction. That needs two things: MongoDB running as a **replica set** (even a single node), and a transaction manager bean that Boot does not create for you:

```java
@Bean
MongoTransactionManager mongoTransactionManager(MongoDatabaseFactory factory) {
    return new MongoTransactionManager(factory);
}
```

Without it, `@Transactional` does not protect your Mongo writes. There is a sharp edge if the app also uses JPA: once you declare this bean, Boot **no longer creates the JPA transaction manager**, because it only does so when you have none. Declare a `JpaTransactionManager` bean yourself, name it `transactionManager`, mark it `@Primary`, and pick the Mongo one explicitly with `@Transactional("mongoTransactionManager")`. A JPA transaction never rolls back MongoDB.

### Documents have a size limit, and arrays grow

A document may be at most **16 MB**. Embedding "all comments of a post" works in the demo and fails for the popular post. Long before the limit, every read and write drags the whole array around. Keep unbounded lists in their own collection.

### LocalDateTime depends on the server's time zone

MongoDB stores instants in UTC. Spring converts a `LocalDateTime` using the **JVM's default zone**. I saved `10:00` with the zone set to `Asia/Kolkata`. The database held `04:30Z`, and reading it with the zone set to UTC gave `04:30`. **Fix:** use `Instant` for points in time.

### Redis: unreadable keys from RedisTemplate

```java
// User implements Serializable
redisTemplate.opsForValue().set("user:1", new User(1, "Ann"));   // RedisTemplate
stringRedisTemplate.opsForValue().get("user:1");                 // returns null!
```

`RedisTemplate<Object, Object>` uses Java serialization for keys **and** values by default. The key really stored is:

```output
\xac\xed\x00\x05t\x00\x06user:1
```

So the two templates are talking about different keys. **Fix:** set the key serializer to strings and the value serializer to JSON.

```java
@Bean
RedisTemplate<String, Object> jsonRedisTemplate(RedisConnectionFactory factory) {
    RedisTemplate<String, Object> template = new RedisTemplate<>();
    template.setConnectionFactory(factory);
    template.setKeySerializer(RedisSerializer.string());
    template.setValueSerializer(new GenericJackson2JsonRedisSerializer());
    return template;
}
```

The JSON includes the class name, for example `{"@class":"com.example.User","id":1,"name":"Ann"}`, so renaming the class breaks old entries. Also, the no-argument serializer above **cannot write `java.time` types**:

```output
SerializationException: Could not write JSON: Java 8 date/time type `java.time.Instant`
not supported by default ...
```

Pass it an `ObjectMapper` that registers `JavaTimeModule` and keeps type information.

### Redis: INCR on a serialized number

```java
redisTemplate.opsForValue().set("counter", 5);      // Java-serialized bytes
redisTemplate.opsForValue().increment("counter");
```

```output
RedisSystemException: Error in execution
... RedisCommandExecutionException: ERR value is not an integer or out of range
```

`INCR` needs the text `5`. Use `StringRedisTemplate` for counters. A related error, `WRONGTYPE Operation against a key holding the wrong kind of value`, appears when you use a list command on a string key.

### A plain SET removes the TTL

```java
redis.opsForValue().set("greeting", "hello", Duration.ofMinutes(10));
redis.getExpire("greeting");    // 600 (seconds)
redis.opsForValue().set("greeting", "hi");
redis.getExpire("greeting");    // -1: lives forever now
```

`getExpire` returns `-1` for "no expiry" and `-2` for "no such key". Always pass the duration again. Set value and TTL in **one** call: if you call `set` and then `expire`, a crash between them leaves an immortal key.

### KEYS freezes everything

`redis.keys("user:*")` checks every key in the database while all other clients wait. With millions of keys that is a stall. Use `SCAN`, which works in small steps:

```java
ScanOptions options = ScanOptions.scanOptions().match("user:*").count(100).build();
try (Cursor<String> cursor = redis.scan(options)) {
    cursor.forEachRemaining(System.out::println);
}
```

`SCAN` may return the same key twice, so your processing should tolerate that.

### Locks that delete someone else's lock

`setIfAbsent` with a TTL is a simple lock. It returned `true` for the first caller and `false` for the second. The trap is releasing it:

```java
redis.delete("lock:report");   // ❌ bad: your lock may have expired, and
                               // you are now deleting another worker's lock
```

Store a random token and delete only if it still matches, in one atomic script:

```java
private static final RedisScript<Long> UNLOCK = RedisScript.of("""
    if redis.call('get', KEYS[1]) == ARGV[1] then
      return redis.call('del', KEYS[1])
    end
    return 0""", Long.class);

String token = UUID.randomUUID().toString();
Boolean locked = redis.opsForValue()
        .setIfAbsent("lock:report", token, Duration.ofSeconds(30));
if (Boolean.TRUE.equals(locked)) {
    try {
        buildReport();
    } finally {
        redis.execute(UNLOCK, List.of("lock:report"), token);   // ✅ good
    }
}
```

Even then, a long pause can outlive the TTL, and a failover can lose the lock. If two workers running at once would be a disaster, rely on a database constraint or version check too.

### Memory, loss and stampedes

- **Memory is finite.** With a `maxmemory` limit and the default `noeviction` policy, writes start failing with an `OOM command not allowed` error. For a cache, choose a policy such as `allkeys-lru`.
- **Data can be lost.** Snapshots and append-only files reduce the risk, and replication is asynchronous. Do not keep your only copy in Redis unless you have planned for this.
- **Stampede.** A popular key expires and a thousand requests hit the database at once. Use `@Cacheable(sync = true)`, which protects within one instance. If many keys tend to expire together, also add a little random variation to their TTLs.
- **Redis down.** A cache should not take the app with it. Set a short timeout and register a `CacheErrorHandler` (through a `CachingConfigurer`) that logs and continues.

:::interview
"SQL or NoSQL?" Do not answer with a brand. Talk about access patterns: what is read together, what must change atomically, how the data grows, and what happens if a piece is lost.
:::

## Recap

- MongoDB stores documents. Embed data read together, reference data that is shared or unbounded.
- `save` replaces the whole document. Use `Update` operations and `@Version`.
- Set `BigDecimal` fields to `DECIMAL128`, and create indexes deliberately.
- Multi-document transactions need a replica set and a `MongoTransactionManager`.
- Redis is an in-memory key-value store with rich types and atomic single commands.
- Prefer `StringRedisTemplate` or explicit serializers, and give cache keys a TTL.
- Avoid `KEYS`, and release locks only if you still own them.

## Check yourself

:::qa You write a value with `RedisTemplate` and read it with `StringRedisTemplate` using the same key, and get `null`. Why?
`RedisTemplate<Object, Object>` serializes the **key** with Java serialization, so the stored key has extra bytes in front. The string template looks for the plain key. Configure the same serializers on both sides.
:::

:::qa A MongoDB query for `total > 50` returns a 9.00 order. What happened?
The `BigDecimal` was stored as a string, so the comparison is alphabetical. Map the field as `DECIMAL128` and migrate the existing documents.
:::

:::qa What does `getExpire` return after `set("k", "v", Duration.ofMinutes(5))` followed by `set("k", "w")`?
`-1`. A plain `SET` replaces the value and removes the expiry.
:::

:::qa You put `@Indexed(unique = true)` on a field, but duplicates are still saved. Why?
Automatic index creation is disabled by default, so no index exists. Create it explicitly, or enable `spring.data.mongodb.auto-index-creation` in development.
:::

:::qa Should you embed a blog post's comments inside the post document?
Only if the number is small and bounded. Comments can grow forever, making the document heavy and eventually hitting the 16 MB limit. A separate `comments` collection with a `postId` is safer.
:::
