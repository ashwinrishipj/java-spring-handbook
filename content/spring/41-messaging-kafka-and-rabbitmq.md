---
title: Messaging with Kafka & RabbitMQ
summary: Decouple services with message brokers - queues, topics, consumer groups, acks, retries, dead letters, idempotency and the outbox pattern.
level: advanced
---

## Why do we need this?

Imagine an online shop. When a customer places an order, your `order-service` has to do four things: save the order, send a confirmation email, tell the warehouse, and update loyalty points. The simple way is to call each service over HTTP, one after the other:

```java
// ❌ bad: the order is only as reliable as the weakest service in the chain
public Order placeOrder(OrderRequest req) {
    Order order = orderRepository.save(new Order(req));
    emailClient.sendConfirmation(order);     // email-service is down? we crash here
    warehouseClient.reserveStock(order);     // slow? the customer waits
    loyaltyClient.addPoints(order);          // never reached
    return order;
}
```

This is **synchronous coupling**. Three things hurt:

- **Coupling in time.** If `email-service` is down for five minutes, nobody can place orders, even though the email is not needed to *take* the order.
- **Slowness adds up.** The customer waits for the sum of all calls.
- **Spikes flow downstream.** A sale starts, 10,000 orders arrive in a minute, and the warehouse service is flattened by the traffic.

What you want is a **post office**. The order service drops a letter ("order 42 was placed") into a mailbox and walks away. The email, warehouse and loyalty services pick up their copies whenever they are ready. If one is closed, the letter waits. If a thousand letters arrive at once, they queue up and are handled at the receiver's own pace.

That post office is a **message broker**, and the two most common ones in the Spring world are **RabbitMQ** and **Apache Kafka**.

:::why
Messaging lets services talk without waiting for each other: the sender hands the message to a broker, which stores it safely until every receiver is ready, giving you buffering, retries and fan-out for free.
:::

## The idea in plain words

Learn six words and the rest is easy.

- **Producer**: the code that sends a message ("order placed").
- **Consumer**: the code that receives and handles it.
- **Broker**: the server in the middle that stores messages (RabbitMQ or Kafka).
- **Queue**: a line of messages. Each message goes to *one* consumer in the line. Think of one pizza order that exactly one cook will make.
- **Topic** (pub/sub): a *broadcast channel*. Every interested subscriber gets its own copy. Think of a newsletter.
- **Acknowledgement (ack)**: the consumer telling the broker "I finished this one, you can forget it."

```text
            +-----------+        +-----------------+        +------------------+
 Producer ->|  Broker   |------->| Consumer A      |        | each copy handled|
 order-svc  | (stores   |------->| Consumer B      |  <---- | once per group   |
            |  messages)|------->| Consumer C      |        +------------------+
            +-----------+
```

Kafka adds three ideas of its own:

- A topic is split into **partitions**, which are separate ordered logs. More partitions means more parallelism.
- Every message in a partition has a number called an **offset** (0, 1, 2, ...). The consumer remembers "I have read up to offset 57". That bookmark is what Kafka stores per group.
- A **consumer group** is a team of consumers sharing a job. Kafka gives each partition to exactly one member of the group. Two *different* groups (email, warehouse) each get every message.

RabbitMQ has a different shape: producers send to an **exchange** (a router), the exchange uses **bindings** and **routing keys** to decide which **queues** get a copy, and consumers read from queues.

## How it works

### Delivery guarantees in one table

Before any code, understand what the broker can promise.

| Semantics | What happens on a crash | Result |
|---|---|---|
| At-most-once | Ack/commit *before* processing | Message may be lost, never duplicated |
| At-least-once | Ack/commit *after* processing | Message never lost, **may be duplicated** |
| Exactly-once | Needs atomic "process + commit" | Possible inside Kafka only; hard elsewhere |

At-least-once is the practical default. It means **your consumers must cope with duplicates**. We come back to that in the edge cases.

### RabbitMQ with Spring AMQP

Add the starter and run a broker (Docker is the easiest way):

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-amqp</artifactId>
</dependency>
```

```bash
docker run -d --name rabbit -p 5672:5672 -p 15672:15672 rabbitmq:3-management
```

```yaml title="application.yml"
spring:
  rabbitmq:
    host: localhost
    port: 5672
    username: guest      # guest only works from localhost by default
    password: guest
```

#### Exchanges, queues, bindings

An **exchange** receives messages and routes them. The type decides how:

| Exchange type | Routing rule | Typical use |
|---|---|---|
| `direct` | Routing key must equal the binding key exactly | Send "error" logs to one queue |
| `topic` | Pattern match: `*` = one word, `#` = zero or more words | `order.created`, `order.*`, `#` |
| `fanout` | Ignores the key, copies to every bound queue | Broadcast events |
| `headers` | Matches message headers, not the key | Rare, special routing |

Declare the topology as beans. Spring creates anything missing when the app connects.

```java title="RabbitConfig.java"
import org.springframework.amqp.core.*;
import org.springframework.amqp.support.converter.Jackson2JsonMessageConverter;
import org.springframework.amqp.support.converter.MessageConverter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RabbitConfig {

    public static final String EXCHANGE = "orders.exchange";
    public static final String QUEUE = "orders.email.queue";
    public static final String DLX = "orders.dlx";
    public static final String DLQ = "orders.email.dlq";

    @Bean
    TopicExchange ordersExchange() {
        return new TopicExchange(EXCHANGE);
    }

    @Bean
    Queue emailQueue() {
        return QueueBuilder.durable(QUEUE)
                .deadLetterExchange(DLX)            // rejected messages go here
                .deadLetterRoutingKey(DLQ)
                .build();
    }

    @Bean
    Binding emailBinding() {
        return BindingBuilder.bind(emailQueue()).to(ordersExchange()).with("order.created");
    }

    @Bean
    DirectExchange deadLetterExchange() {
        return new DirectExchange(DLX);
    }

    @Bean
    Queue deadLetterQueue() {
        return QueueBuilder.durable(DLQ).build();
    }

    @Bean
    Binding dlqBinding() {
        return BindingBuilder.bind(deadLetterQueue()).to(deadLetterExchange()).with(DLQ);
    }

    @Bean
    MessageConverter jsonConverter() {              // Boot wires this into RabbitTemplate
        return new Jackson2JsonMessageConverter();  // and into @RabbitListener containers
    }
}
```

#### Producing and consuming

```java title="OrderEvent.java"
public record OrderEvent(String eventId, Long orderId, Long customerId,
                         String customerEmail, java.math.BigDecimal total) {}
```

```java title="OrderPublisher.java"
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

@Service
public class OrderPublisher {
    private final RabbitTemplate rabbit;

    public OrderPublisher(RabbitTemplate rabbit) { this.rabbit = rabbit; }

    public void orderCreated(OrderEvent event) {
        rabbit.convertAndSend(RabbitConfig.EXCHANGE, "order.created", event);
    }
}
```

```java title="EmailListener.java"
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

@Component
public class EmailListener {

    @RabbitListener(queues = RabbitConfig.QUEUE)
    public void onOrder(OrderEvent event) {
        // send the email; throwing an exception means "this message failed"
    }
}
```

`convertAndSend` turns the record into JSON bytes using the converter bean. `@RabbitListener` starts a background container that reads the queue, converts JSON back into `OrderEvent`, and calls your method.

#### Acks, prefetch, concurrency, retry

By default the listener uses **auto ack**: when your method returns normally Spring acks; when it throws, Spring *rejects* the message. These properties control the rest:

```yaml title="application.yml"
spring:
  rabbitmq:
    listener:
      simple:
        acknowledge-mode: auto          # auto | manual | none
        prefetch: 10                    # unacked messages pushed to one consumer
        concurrency: 3                  # start with 3 consumer threads
        max-concurrency: 8              # scale up to 8 under load
        default-requeue-rejected: false # failed messages are NOT put back in line
        retry:
          enabled: true
          max-attempts: 4
          initial-interval: 1s
          multiplier: 2.0
          max-interval: 10s
```

With retry enabled, Spring retries *inside the listener* (waiting 1s, 2s, 4s) and after the last attempt rejects the message without requeue, so the broker moves it to the dead-letter exchange we configured. For manual acking:

```java
@RabbitListener(queues = RabbitConfig.QUEUE, ackMode = "MANUAL")
public void onOrder(OrderEvent event, com.rabbitmq.client.Channel channel,
                    @org.springframework.messaging.handler.annotation.Header(
                        org.springframework.amqp.support.AmqpHeaders.DELIVERY_TAG) long tag)
        throws java.io.IOException {
    try {
        process(event);
        channel.basicAck(tag, false);
    } catch (Exception e) {
        channel.basicNack(tag, false, false);   // do not requeue -> dead letter
    }
}
```

Message **TTL** (time to live) is set on the queue (`QueueBuilder.durable("q").ttl(60_000)`) or per message. Expired messages are dropped or dead-lettered. Combine a retry queue with a TTL and a dead-letter route back to the main queue and you get delayed retries.

### Apache Kafka with Spring for Apache Kafka

Kafka is not a queue that deletes messages after delivery. It is a **durable, append-only log**. Messages stay for a retention period (7 days by default), and consumers simply move their bookmark (offset). This lets you replay history and add new consumers later.

```xml
<dependency>
  <groupId>org.springframework.kafka</groupId>
  <artifactId>spring-kafka</artifactId>
</dependency>
```

There is no `spring-boot-starter-*` for Kafka in Boot 3.x. You add `spring-kafka` directly, and Boot's auto-configuration plus the BOM handle the rest.

```yaml title="application.yml"
spring:
  kafka:
    bootstrap-servers: localhost:9092
    producer:
      acks: all
      key-serializer: org.apache.kafka.common.serialization.StringSerializer
      value-serializer: org.springframework.kafka.support.serializer.JsonSerializer
      properties:
        enable.idempotence: true
    consumer:
      group-id: inventory-service
      auto-offset-reset: earliest
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
      properties:
        spring.deserializer.value.delegate.class: org.springframework.kafka.support.serializer.JsonDeserializer
        spring.json.trusted.packages: com.shop.events
        spring.json.use.type.headers: false
        spring.json.value.default.type: com.shop.events.OrderEvent
    listener:
      ack-mode: record
      concurrency: 3
```

Each setting earns its place. We explain them in the edge cases, but in short: `acks: all` waits for all in-sync replicas, `ErrorHandlingDeserializer` stops one bad message from looping forever, and the three `spring.json.*` lines make the consumer independent of the producer's Java package names.

#### Topics, producing, consuming

```java title="KafkaConfig.java"
import org.apache.kafka.clients.admin.NewTopic;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.TopicBuilder;

@Configuration
public class KafkaConfig {
    @Bean
    NewTopic ordersTopic() {
        return TopicBuilder.name("orders").partitions(3).replicas(1).build();
    }
}
```

```java title="OrderProducer.java"
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
public class OrderProducer {
    private final KafkaTemplate<String, OrderEvent> kafka;

    public OrderProducer(KafkaTemplate<String, OrderEvent> kafka) { this.kafka = kafka; }

    public void send(OrderEvent e) {
        // key = customer id: all events of one customer land in the same partition
        kafka.send("orders", String.valueOf(e.customerId()), e)
             .whenComplete((result, ex) -> {
                 if (ex != null) { /* log, alert, or retry */ }
             });
    }
}
```

`send` is **asynchronous**: it returns a `CompletableFuture<SendResult>` immediately. If you ignore the result you will never know the send failed.

```java title="OrderConsumer.java"
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class OrderConsumer {

    @KafkaListener(topics = "orders", groupId = "inventory-service")
    public void handle(OrderEvent event) {
        // reserve stock
    }
}
```

#### Partitions, keys and ordering

The producer picks a partition by hashing the **key**: same key, same partition. Inside a partition order is strict; across partitions there is **no** order. So if "created" must be processed before "cancelled" for the same order, use the order id as key.

Inside one consumer group, a partition is read by at most one consumer. With 3 partitions, a 4th consumer sits idle. So partition count is your maximum parallelism.

```text
Topic "orders" (3 partitions)         Group "inventory" (3 consumers)
 P0: [0][1][2][3]  ------------------>  consumer-1
 P1: [0][1][2]     ------------------>  consumer-2
 P2: [0][1][2][3]  ------------------>  consumer-3
                   Group "email" gets its own copy of everything
```

#### Error handling: backoff, dead-letter topic, retryable topics

When a listener throws, `DefaultErrorHandler` decides what next. Configure it with a back-off and a recoverer that publishes the failed record to a **dead-letter topic** (`orders.DLT`):

```java
import org.springframework.kafka.core.KafkaOperations;
import org.springframework.kafka.listener.*;
import org.springframework.util.backoff.ExponentialBackOff;

@Bean
DefaultErrorHandler errorHandler(KafkaOperations<Object, Object> template) {
    var recoverer = new DeadLetterPublishingRecoverer(template);
    var backOff = new ExponentialBackOff(1000L, 2.0);
    backOff.setMaxElapsedTime(15_000L);                 // give up after ~15 seconds
    var handler = new DefaultErrorHandler(recoverer, backOff);
    handler.addNotRetryableExceptions(IllegalArgumentException.class); // no point retrying
    return handler;
}
```

Boot detects a `CommonErrorHandler` bean and plugs it into the default listener container factory. The recoverer publishes to `<topic>.DLT` **using the same partition number**, so the DLT must have at least as many partitions as the source topic (or give the recoverer a custom destination resolver).

The annotation alternative is **non-blocking retry topics**:

```java
@RetryableTopic(attempts = "4",
                backoff = @org.springframework.retry.annotation.Backoff(delay = 1000, multiplier = 2.0))
@KafkaListener(topics = "orders", groupId = "inventory-service")
public void handle(OrderEvent event) { ... }

@DltHandler
public void dead(OrderEvent event) { /* alert, store for manual review */ }
```

Spring creates `orders-retry-0`, `orders-retry-1`... topics. A failing message hops to a retry topic and waits there, so the main topic keeps flowing. The cost: ordering is no longer guaranteed for retried messages.

#### Exactly-once, honestly

Kafka can give exactly-once *inside Kafka*: an **idempotent producer** (`enable.idempotence=true`, retries do not create duplicates) plus **transactions** (read-process-write across topics commits atomically). It does *not* make your database write or your HTTP call exactly-once. In practice the answer is: **at-least-once delivery + an idempotent consumer**.

```java
@Transactional
@KafkaListener(topics = "orders", groupId = "inventory-service")
public void handle(OrderEvent event) {
    // processed_event has a UNIQUE constraint on event_id
    if (!processedEvents.tryInsert(event.eventId())) {
        return;                                  // duplicate, already handled
    }
    inventory.reserve(event);                    // same DB transaction as the insert
}
```

The insert and the business change are in one DB transaction, so either both happen or neither. A redelivered message hits the unique constraint and is skipped.

### The transactional outbox pattern

You save an order to the database **and** publish an event. Two systems, no shared transaction. Whatever order you pick, a crash between them leaves you inconsistent: order saved but no event, or event sent but order rolled back.

The **outbox** fixes this by writing the event into an `outbox` table in the *same* database transaction as the order:

```java
@Transactional
public Order place(OrderRequest req) {
    Order order = orders.save(new Order(req));
    outbox.save(new OutboxEvent("order.created", order.getId().toString(), toJson(order)));
    return order;                     // one commit: both rows or neither
}
```

A separate relay reads unsent rows and publishes them:

```java
@Scheduled(fixedDelay = 1000)
@Transactional
public void publishPending() {
    for (OutboxEvent e : outbox.findTop100ByPublishedFalseOrderByIdAsc()) {
        kafka.send("orders", e.getAggregateId(), e.getPayload()).join();
        e.markPublished();
    }
}
```

If the relay crashes after sending but before marking, the event is sent again, which is why consumers must be idempotent. For high volume, tools like Debezium (change data capture) read the outbox table from the database log instead of polling.

### Kafka vs RabbitMQ

| Question | RabbitMQ | Kafka |
|---|---|---|
| Model | Smart broker, routes messages to queues | Dumb durable log, smart consumers |
| After consuming | Message deleted | Message stays until retention expires |
| Replay old messages | No (unless you republish) | Yes, reset the offset |
| Ordering | Per queue (single consumer) | Per partition |
| Routing | Rich (exchanges, patterns, headers) | Topic + key only |
| Throughput | Tens of thousands/s | Hundreds of thousands to millions/s |
| Best for | Task queues, work distribution, request routing | Event streaming, audit log, analytics, many consumers |

Rule of thumb: "do this job once" suggests RabbitMQ. "Something happened, and many systems may care now or later" suggests Kafka.

### Testing and observability

- **Integration tests**: use Testcontainers. With Boot 3.1+, `@ServiceConnection` wires the container in with no property fiddling.

```java
@SpringBootTest
@org.testcontainers.junit.jupiter.Testcontainers
class OrderFlowTest {

    @org.testcontainers.junit.jupiter.Container
    @org.springframework.boot.testcontainers.service.connection.ServiceConnection
    static org.testcontainers.containers.KafkaContainer kafka =
        new org.testcontainers.containers.KafkaContainer(
            org.testcontainers.utility.DockerImageName.parse("confluentinc/cp-kafka:7.6.1"));

    @org.junit.jupiter.api.Test
    void orderEventIsProcessed() {
        producer.send(new OrderEvent("e-1", 1L, 7L, "a@b.com",
                                   java.math.BigDecimal.TEN));
        org.awaitility.Awaitility.await()
            .atMost(java.time.Duration.ofSeconds(10))
            .untilAsserted(() -> assertThat(stock.reservedFor(1L)).isTrue());
    }
}
```

- **Async means polling**: never `Thread.sleep`. Awaitility retries the assertion until it passes or times out.
- `@EmbeddedKafka` (from `spring-kafka-test`) runs an in-JVM broker for fast tests.
- **Consumer lag** is the number one health metric: how far behind the consumer is.

```bash
kafka-consumer-groups.sh --bootstrap-server localhost:9092 \
  --describe --group inventory-service
```

```output
GROUP              TOPIC   PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG
inventory-service  orders  0          1520            1523            3
inventory-service  orders  1          1498            1498            0
inventory-service  orders  2          1511            1900            389
```

Growing lag means consumers are too slow, stuck on a poison message, or dead. Alert on it. Micrometer exposes Kafka client metrics (including `kafka.consumer.fetch.manager.records.lag.max`) through Actuator, see the Actuator topic.

## Edge cases & gotchas

### Duplicates are normal, not a bug

At-least-once means the same message can arrive twice: a consumer processes it, crashes before acking, and the broker redelivers. A producer that times out and retries can also double-send.

```java
// ❌ bad: running this twice charges the customer twice
public void handle(PaymentRequested e) { gateway.charge(e.customerId(), e.amount()); }

// ✅ good: use a natural/idempotency key so the second run is a no-op
public void handle(PaymentRequested e) {
    if (payments.existsByPaymentId(e.paymentId())) return;
    gateway.charge(e.paymentId(), e.customerId(), e.amount()); // pass the key to the gateway too
    payments.save(new Payment(e.paymentId()));
}
```

:::edge
Surprise: "exactly-once" in a brochure almost never covers your own database or third-party calls. Design every consumer so that handling a message twice is harmless.
:::

### A poison message blocks everything (or loops forever)

A message that can never succeed (bad data, a bug) throws every time. In Kafka, the default handler retries then moves on, but with a custom setup that retries forever, that **partition is stuck**: nothing behind the bad record is processed and lag climbs. In RabbitMQ with `default-requeue-rejected: true` (the old default), the message goes to the front of the queue and is redelivered thousands of times a second, burning CPU.

Fix: bounded retries plus a dead-letter destination.

- RabbitMQ: `default-requeue-rejected: false` (or throw `AmqpRejectAndDontRequeueException`) and configure a DLX.
- Kafka: `DefaultErrorHandler` with a finite back-off and `DeadLetterPublishingRecoverer`.

Also *monitor and drain* the DLQ. A dead-letter queue nobody reads is just a slower way to lose data.

### Ordering exists only inside one partition

Kafka guarantees order per partition only. With no key, messages are spread across partitions and the consumer may see "order cancelled" before "order created".

```java
kafka.send("orders", null, event);                       // ❌ no key: no ordering across events
kafka.send("orders", event.orderId().toString(), event); // ✅ same order id -> same partition
```

Multiple RabbitMQ consumers on one queue also break ordering, because a slow consumer can finish message 1 after a fast one finishes message 2. The same goes for retry topics and `concurrency` greater than one in a context that needs strict order.

### Changing the partition count breaks key mapping

The partition is `hash(key) % numberOfPartitions`. Going from 3 to 6 partitions means key `"cust-7"` may now map to a different partition than before. Old messages sit in the old partition, new ones go elsewhere, and per-key ordering is temporarily lost. **Choose the partition count with growth in mind** (people often start with 6 to 12) because Kafka can add partitions but never remove them.

### Slow processing gets you kicked out of the group

Kafka expects the consumer to call `poll()` again within `max.poll.interval.ms` (default 5 minutes). If handling a batch of up to `max.poll.records` (default 500) takes longer, the broker assumes the consumer is dead and triggers a **rebalance**: the partition goes to someone else, who reprocesses the same records. Your slow consumer then fails to commit.

```yaml
spring:
  kafka:
    consumer:
      max-poll-records: 20            # smaller batches
      properties:
        max.poll.interval.ms: 600000  # or allow more time
```

Better still: keep handlers quick, and hand slow work to a separate worker or another topic. Rebalances also pause *all* consumers in the group for a moment, so frequent restarts or autoscaling flapping hurts throughput.

### Commit before vs after processing

- Commit/ack **before** handling and crash: the message is gone, never processed (**lost**).
- Commit/ack **after** handling and crash: the message comes back (**duplicate**).

Spring's defaults take the safe side: Kafka `ack-mode` is `batch` by default (commit after the whole poll batch was handled) and RabbitMQ auto-ack happens after your method returns. Never switch RabbitMQ to `acknowledge-mode: none` for important data, since the broker then considers a message delivered the moment it hits the wire. If you use manual ack, forgetting to ack is also a bug: unacked messages pile up, and when the consumer connection dies they are redelivered.

### `auto-offset-reset` surprises with a new group

When a consumer group has no saved offset (first time, or offsets expired), `auto-offset-reset` decides where to start.

| Value | New group behaviour |
|---|---|
| `latest` (Kafka default) | Starts from *now*, ignoring everything already in the topic |
| `earliest` | Reads the topic from the beginning |

"My consumer sees nothing" almost always means `latest` plus messages sent before the group existed. Conversely, `earliest` on a topic with a year of history means a huge backlog on first start. Changing `group-id` creates a brand-new group with no offsets, so renaming it replays or skips data.

### JSON deserialization failures loop forever

If the consumer's deserializer throws (malformed JSON, unknown class), the error happens *before* your listener runs. The poll fails, the offset does not advance, and the next poll hits the same bytes. The consumer logs the same exception endlessly.

```yaml
value-deserializer: org.springframework.kafka.support.serializer.ErrorHandlingDeserializer
properties:
  spring.deserializer.value.delegate.class: org.springframework.kafka.support.serializer.JsonDeserializer
```

`ErrorHandlingDeserializer` catches the failure, hands the record to the error handler (and so to the DLT) instead of crashing the poll loop.

### Type headers couple producer and consumer packages

By default `JsonSerializer` adds a header such as `__TypeId__ = com.shop.order.OrderEvent`. The consumer then tries to load *that exact class*. If the consumer lives in another service with a different package, you get "class not found" or:

```text
IllegalArgumentException: The class 'com.shop.order.OrderEvent' is not in the trusted packages:
[java.util, java.lang, com.shop.events]. If you believe this class is safe to deserialize,
please provide its name.
```

Fix: ignore the header and say what to build.

```yaml
spring.json.use.type.headers: false
spring.json.value.default.type: com.shop.events.OrderEvent
spring.json.trusted.packages: com.shop.events
```

Do **not** set `trusted.packages: "*"` in production: it lets a message choose which class to instantiate.

### Sending inside `@Transactional` before commit

```java
@Transactional
public void place(OrderRequest req) {
    Order o = orders.save(new Order(req));
    kafka.send("orders", o.getId().toString(), event(o));   // ❌ sent NOW
    // ... later in this method something throws -> DB rolls back, message already out
}
```

Two bugs: the message is sent but the order is rolled back (a "ghost" event), and a fast consumer may call back for the order *before your transaction commits*, find nothing, and fail. Pick one:

```java
// ✅ option 1: publish only after the commit succeeded
@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
public void onOrderPlaced(OrderPlacedEvent e) { kafka.send(...); }

// ✅ option 2 (safest): the outbox pattern from above
```

`AFTER_COMMIT` still has a gap (crash after commit, before send), so only the outbox is truly airtight. See the Transactions and Application Events topics for how `@TransactionalEventListener` works.

### RabbitMQ requeue loop on exceptions

If the listener throws and `default-requeue-rejected` is `true` (or you `basicNack(tag, false, true)`), the broker puts the message back at the head of the queue and delivers it again immediately. One bad message can generate thousands of failures per second. Set `default-requeue-rejected: false`, or wrap the cause in `AmqpRejectAndDontRequeueException` to say "do not retry this one", and use a DLX.

### Un-acked messages and prefetch fairness

Prefetch is how many unacked messages RabbitMQ pushes to a consumer before waiting for acks. The default (250 in Spring AMQP 2.x+) is high: one slow consumer holds 250 messages while another consumer sits idle. For slow, uneven jobs set `prefetch: 1`: fair, but more network round trips. For tiny fast messages raise it for throughput. If a consumer dies, everything it prefetched but did not ack is redelivered, which is yet another source of duplicates.

### Queues grow without limit

If consumers are slower than producers, a RabbitMQ queue grows until memory or disk alarms fire and the broker *blocks publishers*. Kafka's disk fills too if retention is huge. A queue is a buffer, not a bottomless pit. Set `x-max-length` or `x-message-ttl` on queues, retention (`retention.ms`, `retention.bytes`) on topics, monitor depth and lag, and apply back-pressure upstream when the buffer is filling.

### Messages are bytes: contracts and versioning

The broker knows nothing about your Java classes. Add a field to `OrderEvent` and old consumers, new consumers and old messages in the topic all meet. Rules that save you:

- Only *add* optional fields; never rename or remove.
- Configure Jackson to ignore unknown properties (`spring.jackson.deserialization.fail-on-unknown-properties=false` is the Boot default).
- Include a `version` or event type field in the payload.
- For larger systems use a schema registry with Avro or Protobuf, which checks compatibility when you register a new schema.

### Big messages

Kafka rejects records above about 1 MB by default (`max.request.size` on the producer, `message.max.bytes` on the broker). Raising limits has knock-on effects on memory and replication. Better: store the file in object storage (S3) and send only the URL plus metadata.

This ties to a design choice: **event-carried state** (the message holds all the data, so consumers need not call back) vs **notification** ("order 42 changed", consumer fetches details). Event-carried state decouples services more but makes messages bigger and risks stale data. Notifications are small but bring back synchronous coupling.

### Topic auto-creation and durability settings in production

A typo in a topic name with `auto.create.topics.enable=true` silently creates a new topic with default settings. Turn auto-creation off in production and declare topics as `NewTopic` beans or through infrastructure code. For durability use replication factor 3, producer `acks=all` and broker/topic `min.insync.replicas=2`. A message is then acknowledged only after at least two replicas have it, so losing one broker loses nothing. With replication factor 1 (fine for local Docker) one disk failure loses data.

### Security

A broker on an open port is an open door. Use TLS for encryption in transit and SASL (or mTLS) for authentication, plus ACLs (who can read/write which topic). In Spring: `spring.kafka.security.protocol=SASL_SSL` and `spring.kafka.ssl.*`, or `spring.rabbitmq.ssl.enabled=true`. Never leave RabbitMQ's `guest/guest` user active outside localhost, and never put secrets or full card numbers in messages that sit on disk for days.

### Testing async code with `Thread.sleep`

`Thread.sleep(2000)` makes tests slow when things are fast and flaky when things are slow. Use Awaitility with a timeout, and make consumers idempotent so a test can safely send twice. Also give each test a fresh topic or group id so leftovers from earlier runs do not leak in.

## Recap

- A broker decouples senders from receivers in time, speed and failure: buffering, retries and fan-out come built in.
- RabbitMQ routes messages through exchanges to queues and deletes them after ack. Kafka keeps an ordered, replayable log split into partitions, and consumer groups share the work.
- Defaults give at-least-once delivery, so **duplicates happen**. Make consumers idempotent with a unique event id or a natural key.
- Ordering is guaranteed only within one Kafka partition (use the entity id as key) or one RabbitMQ queue with one consumer.
- Always bound retries and add a dead-letter destination; use `ErrorHandlingDeserializer` for Kafka JSON; set `default-requeue-rejected: false` for RabbitMQ.
- Never publish from inside a transaction directly. Use the transactional outbox (or at least `AFTER_COMMIT`).
- Watch consumer lag, secure the broker, and test asynchronous flows with Testcontainers plus Awaitility.

## Check yourself

:::qa Why can't you make "save to database + send to Kafka" atomic with a plain `@Transactional` method?
A database transaction only covers the database. Kafka is a separate system with its own commit, so a crash or rollback between the two leaves them out of sync (event sent but no row, or row saved but no event). The transactional outbox pattern writes the event to an outbox table in the same DB transaction and a relay publishes it afterwards, giving at-least-once publication.
:::

:::qa A new consumer group starts and processes nothing, even though the topic holds thousands of messages. Why?
`auto-offset-reset` defaults to `latest`, so a group with no stored offset starts at the end and only sees new messages. Set it to `earliest` to read from the beginning.
:::

:::qa You have a topic with 3 partitions and a group of 5 consumers. What happens?
Each partition is assigned to at most one consumer in the group, so 3 consumers work and 2 sit idle. Maximum parallelism is the partition count.
:::

:::qa A listener throws on one malformed message and the RabbitMQ CPU goes to 100% with the same message logged over and over. What is happening and how do you fix it?
The message is rejected with requeue, so the broker immediately redelivers it, an infinite loop. Set `spring.rabbitmq.listener.simple.default-requeue-rejected=false` (or throw `AmqpRejectAndDontRequeueException`), enable bounded retry, and configure a dead-letter exchange so failed messages land in a DLQ.
:::

:::qa Your consumer sometimes processes the same payment event twice. Is this a broker bug? How do you make it safe?
No. At-least-once delivery means redelivery after crashes, rebalances or timeouts is expected. Make the handler idempotent: store each processed event id (or payment id) under a unique constraint in the same DB transaction as the business change, and skip events already seen, or pass the id to the payment gateway as an idempotency key.
:::
