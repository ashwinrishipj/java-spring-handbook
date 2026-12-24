---
title: Capstone - Building a Complete API
summary: A small shop API from empty folder to container: REST, validation, JPA, transactions, JWT security, errors, tests and deployment.
level: advanced
---

## Why do we need this?

You have met controllers, beans, repositories, transactions and security one at a time. In a real project they all run at once, and the hard questions live *between* them. Where does the rule "you cannot sell more than you have" go? What happens if the client's network drops and it sends the order twice? Can Bob read Alice's order by guessing its number?

A typical first attempt answers none of them:

```java
@PostMapping("/orders")                              // ❌ everything wrong at once
Order place(@RequestBody Order order) {              // entity straight from the client
    for (OrderLine line : order.getLines()) {        // no validation
        Product p = products.findById(line.getProduct().getId()).get();
        p.setStock(p.getStock() - line.getQuantity());   // can go negative
        products.save(p);                            // half saved if line 2 fails
    }
    return orders.save(order);                       // client chose customer and price
}
```

It works in a demo and fails in the first week of real use. This capstone builds the same feature properly, and shows how the earlier topics fit together.

:::why
A complete API is not more features but the right answers to the awkward cases: bad input, retries, concurrency, other people's data, and failure half way through.
:::

## The idea in plain words

Think of a well run shop. The **door staff** check who you are (security). The **counter** checks that your order form is filled in properly (validation). The **clerk** applies the shop's rules (service). The **stockroom ledger** records everything, and either the whole order is written down or none of it (database and transaction). When something goes wrong, you get a polite, clear slip, not the manager's private notes (error handling).

```text
request
  |
  v
RequestIdFilter -> Security filters -> Controller      HTTP, validation, DTOs
                                           |
                                           v
                                        Service        rules + transaction
                                           |
                                           v
                                       Repository      JPA queries
                                           |
                                           v
                                      PostgreSQL       constraints (last line)

expected errors from Controller and below -> ApiExceptionHandler -> problem+json
```

Each layer has one job and trusts the others to do theirs. The database is the safety net that holds even when the code is wrong.

## How it works

### What we are building

| Method and path | Who | Result |
|---|---|---|
| `POST /api/token` | username + password | a short-lived JWT |
| `GET /api/products` | anyone | a page of products |
| `POST /api/products` | `ADMIN` | 201, or 409 for a duplicate SKU |
| `POST /api/orders` | `CUSTOMER` | 201; needs `Idempotency-Key` |
| `GET /api/orders/{id}` | the owner | the order with its lines |
| `GET /api/orders` | `CUSTOMER` | only *your* orders |
| `GET /actuator/health` | anyone | `UP` / `DOWN` |

### Project layout

Packages follow **features** (`catalog`, `order`), not technical layers.

```text
shop/
  pom.xml
  compose.yaml   Dockerfile
  src/main/java/com/example/shop/
    ShopApplication.java
    catalog/    Product, ProductRepository, ProductService,
                ProductController, ProductDtos
    order/      Order, OrderLine, OrderRepository, OrderService,
                OrderController, OrderDtos, OrderPlaced, OrderNotifications
    security/   SecurityConfig, SecurityProperties, TokenController
    common/     DomainException, ApiExceptionHandler, RequestIdFilter, Sorting
  src/main/resources/
    application.yml   application-local.yml
    db/migration/V1__init.sql
  src/test/java/com/example/shop/
    TestContainersConfig.java
    catalog/ProductTest.java
    order/OrderControllerTest.java   order/OrderFlowTest.java
```

Imports are included in every file, so you can copy them as they are.

### Step 1: the build file

Generate a project at start.spring.io (which also gives you the `mvnw` wrapper), then make the dependencies match:

```xml title="pom.xml"
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>

  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.16</version>
  </parent>

  <groupId>com.example</groupId>
  <artifactId>shop</artifactId>
  <version>1.0.0</version>

  <properties>
    <java.version>21</java.version>
  </properties>

  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-data-jpa</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-oauth2-resource-server</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-actuator</artifactId>
    </dependency>
    <dependency>
      <groupId>org.flywaydb</groupId>
      <artifactId>flyway-core</artifactId>
    </dependency>
    <dependency>
      <groupId>org.flywaydb</groupId>
      <artifactId>flyway-database-postgresql</artifactId>
    </dependency>
    <dependency>
      <groupId>org.postgresql</groupId>
      <artifactId>postgresql</artifactId>
      <scope>runtime</scope>
    </dependency>

    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.springframework.security</groupId>
      <artifactId>spring-security-test</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-testcontainers</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.testcontainers</groupId>
      <artifactId>junit-jupiter</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.testcontainers</groupId>
      <artifactId>postgresql</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>

  <build>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
```

No versions on the starters: the Spring Boot parent manages them. See [auto-configuration and starters](#/spring/09-auto-configuration-and-starters).

```java title="ShopApplication.java"
package com.example.shop;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class ShopApplication {

    public static void main(String[] args) {
        SpringApplication.run(ShopApplication.class, args);
    }
}
```

### Step 2: configuration

```yaml title="application.yml"
spring:
  application:
    name: shop
  threads:
    virtual:
      enabled: true
  datasource:
    url: ${DB_URL:jdbc:postgresql://localhost:5432/shop}
    username: ${DB_USER:shop}
    password: ${DB_PASSWORD}
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
    properties:
      hibernate:
        order_updates: true
  data:
    web:
      pageable:
        max-page-size: 100

logging:
  pattern:
    level: "%5p [%X{requestId:-}]"

app:
  security:
    jwt-secret: ${JWT_SECRET}
    token-ttl: 15m

server:
  shutdown: graceful

management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics
  endpoint:
    health:
      probes:
        enabled: true
```

```yaml title="application-local.yml"
# Only for your laptop: run with SPRING_PROFILES_ACTIVE=local
spring:
  datasource:
    password: shop
app:
  security:
    jwt-secret: local-only-secret-change-me-0123456789
    users:
      - { username: alice, password: "{noop}alice123", role: CUSTOMER }
      - { username: bob,   password: "{noop}bob123",   role: CUSTOMER }
      - { username: admin, password: "{noop}admin123", role: ADMIN }
logging:
  level:
    org.hibernate.SQL: debug
```

What matters here:

- **No secrets in the main file.** `DB_PASSWORD` and `JWT_SECRET` come from the environment. The `local` [profile](#/spring/08-profiles-and-environments) holds throwaway values for your laptop only.
- `open-in-view: false` keeps database access inside services.
- `ddl-auto: validate` means Hibernate checks the schema but never changes it.
- `max-page-size` stops `?size=1000000`.
- `threads.virtual.enabled` runs requests on [virtual threads](#/spring/44-performance-and-virtual-threads).
- There is no `spring.mvc.problemdetails.enabled` here. That switch adds Spring's own problem+json handler, and it backs off when you already have a `ResponseEntityExceptionHandler`, as we will in step 4.

### Step 3: the database schema

[Flyway](#/spring/32-database-migrations-flyway-liquibase) runs this once and remembers that it did.

```sql title="db/migration/V1__init.sql"
create table product (
    id       bigint generated always as identity primary key,
    sku      varchar(40)    not null unique,
    name     varchar(120)   not null,
    price    numeric(12, 2) not null check (price > 0),
    stock    integer        not null check (stock >= 0),
    version  bigint         not null default 0
);

create table orders (
    id              bigint generated always as identity primary key,
    customer        varchar(80)    not null,
    idempotency_key varchar(80)    not null,
    total           numeric(12, 2) not null,
    created_at      timestamptz    not null,
    constraint uq_orders_idempotency unique (customer, idempotency_key)
);

create table order_line (
    id         bigint generated always as identity primary key,
    order_id   bigint         not null references orders (id),
    product_id bigint         not null references product (id),
    quantity   integer        not null check (quantity > 0),
    unit_price numeric(12, 2) not null
);

create index ix_orders_customer on orders (customer, created_at desc);
create index ix_order_line_order on order_line (order_id);
```

The `check` and `unique` constraints repeat rules the Java code also enforces. That is deliberate: code has bugs, and other programs may write to the same tables.

### Step 4: errors first

Decide how failures look before writing features. Business code throws a `DomainException` that knows its status:

```java title="common/DomainException.java"
package com.example.shop.common;

import org.springframework.http.HttpStatus;

public class DomainException extends RuntimeException {

    private final HttpStatus status;

    private DomainException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public static DomainException badRequest(String message) {
        return new DomainException(HttpStatus.BAD_REQUEST, message);
    }

    public static DomainException notFound(String message) {
        return new DomainException(HttpStatus.NOT_FOUND, message);
    }

    public static DomainException conflict(String message) {
        return new DomainException(HttpStatus.CONFLICT, message);
    }

    public static DomainException rejected(String message) {
        return new DomainException(HttpStatus.UNPROCESSABLE_ENTITY, message);
    }

    public HttpStatus status() {
        return status;
    }
}
```

One advice class turns the failures we expect into `application/problem+json`. It extends `ResponseEntityExceptionHandler`, so Spring's own 400, 404, 405 and 415 keep their correct statuses. See [exception handling](#/spring/18-exception-handling).

```java title="common/ApiExceptionHandler.java"
package com.example.shop.common;

import java.util.Map;
import java.util.TreeMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.method.ParameterErrors;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(DomainException.class)
    ProblemDetail domain(DomainException ex) {
        return ProblemDetail.forStatusAndDetail(ex.status(), ex.getMessage());
    }

    @ExceptionHandler(OptimisticLockingFailureException.class)
    ProblemDetail stale(OptimisticLockingFailureException ex) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "Someone else changed this data. Please retry.");
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail constraint(DataIntegrityViolationException ex) {
        log.warn("Constraint violation: {}", ex.getMostSpecificCause().getMessage());
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "The request conflicts with existing data.");
    }

    // Invalid @Valid @RequestBody, when no other parameter has constraints
    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers,
            HttpStatusCode status, WebRequest request) {
        Map<String, String> errors = new TreeMap<>();
        ex.getBindingResult().getFieldErrors().forEach(e ->
                errors.putIfAbsent(e.getField(), e.getDefaultMessage()));
        ProblemDetail body = ex.getBody();
        body.setProperty("errors", errors);
        return handleExceptionInternal(ex, body, headers, status, request);
    }

    // Used instead when a method has constraints such as @NotBlank on a header
    @Override
    protected ResponseEntity<Object> handleHandlerMethodValidationException(
            HandlerMethodValidationException ex, HttpHeaders headers,
            HttpStatusCode status, WebRequest request) {
        Map<String, String> errors = new TreeMap<>();
        ex.getParameterValidationResults().forEach(result -> {
            if (result instanceof ParameterErrors bean) { // the request body
                bean.getFieldErrors().forEach(e ->
                        errors.putIfAbsent(e.getField(), e.getDefaultMessage()));
            } else { // a header, path variable or query parameter
                String name = result.getMethodParameter().getParameterName();
                result.getResolvableErrors().forEach(e ->
                        errors.putIfAbsent(name, e.getDefaultMessage()));
            }
        });
        ProblemDetail body = ex.getBody();
        body.setProperty("errors", errors);
        return handleExceptionInternal(ex, body, headers, status, request);
    }
}
```

Why **two** validation methods? See the edge cases.

`?sort=` is user input too:

```java title="common/Sorting.java"
package com.example.shop.common;

import java.util.Set;

import org.springframework.data.domain.Pageable;

public final class Sorting {

    private Sorting() {
    }

    /** ?sort= is user input: allow only the fields we mean to support. */
    public static void allow(Pageable pageable, Set<String> fields) {
        pageable.getSort().forEach(order -> {
            if (!fields.contains(order.getProperty())) {
                throw DomainException.badRequest(
                        "Cannot sort by " + order.getProperty());
            }
        });
    }
}
```

### Step 5: the catalog

```java title="catalog/Product.java"
package com.example.shop.catalog;

import java.math.BigDecimal;

import com.example.shop.common.DomainException;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Version;

@Entity
public class Product {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String sku;
    private String name;
    private BigDecimal price;
    private int stock;

    @Version
    private long version;

    protected Product() {
    }

    public Product(String sku, String name, BigDecimal price, int stock) {
        this.sku = sku;
        this.name = name;
        this.price = price;
        this.stock = stock;
    }

    /** The stock rule lives with the data, so nobody can forget it. */
    public void reserve(int quantity) {
        if (quantity > stock) {
            throw DomainException.rejected(
                    "Only " + stock + " left of " + sku);
        }
        stock -= quantity;
    }

    public Long getId() { return id; }
    public String getSku() { return sku; }
    public String getName() { return name; }
    public BigDecimal getPrice() { return price; }
    public int getStock() { return stock; }
}
```

There is no `setStock`. The only way to take stock is `reserve`, which enforces the rule. `@Version` switches on [optimistic locking](#/spring/31-locking-optimistic-and-pessimistic): an `UPDATE` succeeds only if nobody changed the row since we read it. `BigDecimal` is used for money, never `double` (see [BigDecimal](#/java/38-bigdecimal-math-and-numbers)).

```java title="catalog/ProductRepository.java"
package com.example.shop.catalog;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductRepository extends JpaRepository<Product, Long> {

    boolean existsBySku(String sku);
}
```

[Records](#/java/21-records-and-sealed-classes) make compact DTOs. Entities never cross the HTTP boundary.

```java title="catalog/ProductDtos.java"
package com.example.shop.catalog;

import java.math.BigDecimal;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public final class ProductDtos {

    private ProductDtos() {
    }

    public record NewProduct(
            @NotBlank @Size(max = 40) String sku,
            @NotBlank @Size(max = 120) String name,
            @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2)
            BigDecimal price,
            @NotNull @PositiveOrZero Integer stock) {
    }

    public record ProductView(
            Long id, String sku, String name, BigDecimal price, int stock) {

        static ProductView from(Product p) {
            return new ProductView(p.getId(), p.getSku(), p.getName(),
                    p.getPrice(), p.getStock());
        }
    }
}
```

`stock` is `Integer`, not `int`, so that a missing field is an error instead of a silent zero.

```java title="catalog/ProductService.java"
package com.example.shop.catalog;

import com.example.shop.catalog.ProductDtos.NewProduct;
import com.example.shop.catalog.ProductDtos.ProductView;
import com.example.shop.common.DomainException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class ProductService {

    private final ProductRepository products;

    public ProductService(ProductRepository products) {
        this.products = products;
    }

    public Page<ProductView> list(Pageable pageable) {
        return products.findAll(pageable).map(ProductView::from);
    }

    @Transactional
    public ProductView create(NewProduct in) {
        if (products.existsBySku(in.sku())) {
            throw DomainException.conflict("SKU already exists: " + in.sku());
        }
        Product saved = products.save(
                new Product(in.sku(), in.name(), in.price(), in.stock()));
        return ProductView.from(saved);
    }
}
```

```java title="catalog/ProductController.java"
package com.example.shop.catalog;

import java.net.URI;
import java.util.Set;

import com.example.shop.catalog.ProductDtos.NewProduct;
import com.example.shop.catalog.ProductDtos.ProductView;
import com.example.shop.common.Sorting;
import jakarta.validation.Valid;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.data.web.PagedModel;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/products")
public class ProductController {

    private final ProductService service;

    public ProductController(ProductService service) {
        this.service = service;
    }

    @GetMapping
    PagedModel<ProductView> list(
            @PageableDefault(size = 20, sort = "id", direction = Sort.Direction.ASC)
            Pageable pageable) {
        Sorting.allow(pageable, Set.of("id", "name", "price"));
        return new PagedModel<>(service.list(pageable));
    }

    @PostMapping
    ResponseEntity<ProductView> create(@Valid @RequestBody NewProduct body) {
        ProductView created = service.create(body);
        return ResponseEntity.created(URI.create("/api/products/" + created.id()))
                .body(created);
    }
}
```

The service is read-only by default, and writing methods opt in. `PagedModel` gives a stable JSON shape for pages instead of serialising Spring's `Page` internals.

### Step 6: orders, the heart of it

```java title="order/Order.java"
package com.example.shop.order;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import com.example.shop.catalog.Product;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;

@Entity
@Table(name = "orders") // ORDER is a reserved word in SQL
public class Order {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String customer;
    private String idempotencyKey;
    private BigDecimal total = BigDecimal.ZERO;
    private Instant createdAt;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderLine> lines = new ArrayList<>();

    protected Order() {
    }

    public Order(String customer, String idempotencyKey, Instant createdAt) {
        this.customer = customer;
        this.idempotencyKey = idempotencyKey;
        this.createdAt = createdAt;
    }

    public void addLine(Product product, int quantity) {
        OrderLine line = new OrderLine(this, product, quantity);
        lines.add(line);
        total = total.add(line.subtotal());
    }

    public Long getId() { return id; }
    public String getCustomer() { return customer; }
    public BigDecimal getTotal() { return total; }
    public Instant getCreatedAt() { return createdAt; }
    public List<OrderLine> getLines() { return Collections.unmodifiableList(lines); }
}
```

```java title="order/OrderLine.java"
package com.example.shop.order;

import java.math.BigDecimal;

import com.example.shop.catalog.Product;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;

@Entity
public class OrderLine {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    private Order order;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    private Product product;

    private int quantity;
    private BigDecimal unitPrice; // copied: later price changes must not rewrite history

    protected OrderLine() {
    }

    OrderLine(Order order, Product product, int quantity) {
        this.order = order;
        this.product = product;
        this.quantity = quantity;
        this.unitPrice = product.getPrice();
    }

    public BigDecimal subtotal() {
        return unitPrice.multiply(BigDecimal.valueOf(quantity));
    }

    public Product getProduct() { return product; }
    public int getQuantity() { return quantity; }
    public BigDecimal getUnitPrice() { return unitPrice; }
}
```

`Order` owns its lines: `cascade` saves them with it. Both `@ManyToOne` associations are `LAZY`, because the default is eager. See [JPA relationships](#/spring/28-jpa-relationships).

```java title="order/OrderRepository.java"
package com.example.shop.order;

import java.util.Optional;

import com.example.shop.order.OrderDtos.OrderSummary;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface OrderRepository extends JpaRepository<Order, Long> {

    // One query for order + lines + products: no N+1
    @EntityGraph(attributePaths = {"lines", "lines.product"})
    Optional<Order> findByIdAndCustomer(Long id, String customer);

    @EntityGraph(attributePaths = {"lines", "lines.product"})
    Optional<Order> findByCustomerAndIdempotencyKey(String customer, String key);

    // A list screen needs no lines, so do not load them
    @Query(value = """
            select new com.example.shop.order.OrderDtos$OrderSummary(
                o.id, o.total, o.createdAt)
            from Order o
            where o.customer = :customer
            """,
            countQuery = "select count(o) from Order o where o.customer = :customer")
    Page<OrderSummary> summaries(String customer, Pageable pageable);
}
```

Two different reads, two different queries. The detail view needs everything, so `@EntityGraph` fetches it in one go. The list view needs three columns, so it selects exactly those. This is how you avoid [N+1 queries](#/spring/29-n-plus-one-and-jpa-performance).

```java title="order/OrderDtos.java"
package com.example.shop.order;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public final class OrderDtos {

    private OrderDtos() {
    }

    public record NewOrder(
            @NotEmpty @Size(max = 50) List<@Valid @NotNull Item> items) {
    }

    public record Item(
            @NotNull Long productId,
            @NotNull @Positive @Max(1000) Integer quantity) {
    }

    public record OrderView(
            Long id, BigDecimal total, Instant createdAt, List<LineView> lines) {

        static OrderView from(Order o) {
            return new OrderView(o.getId(), o.getTotal(), o.getCreatedAt(),
                    o.getLines().stream()
                            .map(l -> new LineView(l.getProduct().getSku(),
                                    l.getQuantity(), l.getUnitPrice()))
                            .toList());
        }
    }

    public record LineView(String sku, int quantity, BigDecimal unitPrice) {
    }

    public record OrderSummary(Long id, BigDecimal total, Instant createdAt) {
    }
}
```

Notice what the client **cannot** send: no price, no total, no customer name. The server decides those.

```java title="order/OrderService.java"
package com.example.shop.order;

import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.TreeMap;

import com.example.shop.catalog.Product;
import com.example.shop.catalog.ProductRepository;
import com.example.shop.common.DomainException;
import com.example.shop.order.OrderDtos.Item;
import com.example.shop.order.OrderDtos.NewOrder;
import com.example.shop.order.OrderDtos.OrderSummary;
import com.example.shop.order.OrderDtos.OrderView;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class OrderService {

    private final OrderRepository orders;
    private final ProductRepository products;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public OrderService(OrderRepository orders, ProductRepository products,
            ApplicationEventPublisher events, Clock clock) {
        this.orders = orders;
        this.products = products;
        this.events = events;
        this.clock = clock;
    }

    /** All or nothing: every stock change and the order commit together. */
    @Transactional
    public OrderView place(String customer, String idempotencyKey, NewOrder request) {
        var previous = orders.findByCustomerAndIdempotencyKey(customer, idempotencyKey);
        if (previous.isPresent()) {
            return OrderView.from(previous.get()); // a retry: do not order twice
        }

        // Merge duplicate products; TreeMap gives a stable locking order
        Map<Long, Integer> wanted = new TreeMap<>();
        for (Item item : request.items()) {
            wanted.merge(item.productId(), item.quantity(), Integer::sum);
        }

        Order order = new Order(customer, idempotencyKey,
                clock.instant().truncatedTo(ChronoUnit.MICROS));
        wanted.forEach((productId, quantity) -> {
            Product product = products.findById(productId).orElseThrow(
                    () -> DomainException.rejected("Unknown product " + productId));
            product.reserve(quantity); // dirty checking writes this UPDATE
            order.addLine(product, quantity);
        });

        orders.save(order);
        events.publishEvent(
                new OrderPlaced(order.getId(), customer, order.getTotal()));
        return OrderView.from(order);
    }

    public OrderView find(String customer, Long id) {
        return orders.findByIdAndCustomer(id, customer)
                .map(OrderView::from)
                .orElseThrow(() -> DomainException.notFound("Order " + id + " not found"));
    }

    public Page<OrderSummary> list(String customer, Pageable pageable) {
        return orders.summaries(customer, pageable);
    }
}
```

Walking through `place`:

1. **Idempotency.** An *idempotent* request has the same effect whether sent once or five times. The client invents a key per purchase and reuses it on retry. If we have seen it, we return the existing order.
2. **Merge and sort.** The same product listed twice becomes one line. A fixed order (by id) means two orders lock rows in the same sequence, which avoids [deadlocks](#/spring/31-locking-optimistic-and-pessimistic).
3. **Reserve.** We never call `products.save`. The entity is managed, so Hibernate writes the change at commit.
4. **One [transaction](#/spring/30-transactions).** An unknown product on the last line throws a `RuntimeException`, and every earlier stock change is rolled back.
5. **Event.** Side effects are announced, not performed inline.

```java title="order/OrderPlaced.java"
package com.example.shop.order;

import java.math.BigDecimal;

public record OrderPlaced(Long orderId, String customer, BigDecimal total) {
}
```

```java title="order/OrderNotifications.java"
package com.example.shop.order;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
public class OrderNotifications {

    private static final Logger log = LoggerFactory.getLogger(OrderNotifications.class);

    // Runs only after the database commit succeeded
    @TransactionalEventListener
    void on(OrderPlaced event) {
        log.info("Order {} placed by {} for {}",
                event.orderId(), event.customer(), event.total());
    }
}
```

`@TransactionalEventListener` runs after a successful commit, so nobody gets an email for an order that was rolled back. See [application events](#/spring/11-application-events).

```java title="order/OrderController.java"
package com.example.shop.order;

import java.net.URI;
import java.util.Set;

import com.example.shop.common.Sorting;
import com.example.shop.order.OrderDtos.NewOrder;
import com.example.shop.order.OrderDtos.OrderSummary;
import com.example.shop.order.OrderDtos.OrderView;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.data.web.PagedModel;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/orders")
public class OrderController {

    private final OrderService service;

    public OrderController(OrderService service) {
        this.service = service;
    }

    @PostMapping
    ResponseEntity<OrderView> place(
            Authentication caller, // the identity comes from the token, never the body
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 80) String key,
            @Valid @RequestBody NewOrder body) {
        OrderView order = service.place(caller.getName(), key, body);
        return ResponseEntity.created(URI.create("/api/orders/" + order.id()))
                .body(order);
    }

    @GetMapping("/{id}")
    OrderView one(Authentication caller, @PathVariable Long id) {
        return service.find(caller.getName(), id);
    }

    @GetMapping
    PagedModel<OrderSummary> mine(
            Authentication caller,
            @PageableDefault(size = 20, sort = "createdAt",
                    direction = Sort.Direction.DESC) Pageable pageable) {
        Sorting.allow(pageable, Set.of("createdAt", "total"));
        return new PagedModel<>(service.list(caller.getName(), pageable));
    }
}
```

### Step 7: security

Settings are a validated, typed object, so a missing or short secret stops startup:

```java title="security/SecurityProperties.java"
package com.example.shop.security;

import java.time.Duration;
import java.util.List;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("app.security")
public record SecurityProperties(
        @NotNull @Size(min = 32) String jwtSecret,
        @DefaultValue("15m") Duration tokenTtl,
        @DefaultValue List<DemoUser> users) {

    public record DemoUser(String username, String password, String role) {
    }
}
```

```java title="security/SecurityConfig.java"
package com.example.shop.security;

import java.nio.charset.StandardCharsets;
import java.time.Clock;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {

    // Chain 1: only the token endpoint accepts a password
    @Bean
    @Order(1)
    SecurityFilterChain login(HttpSecurity http) throws Exception {
        return http
                .securityMatcher("/api/token")
                .csrf(csrf -> csrf.disable())
                .sessionManagement(s ->
                        s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a.anyRequest().authenticated())
                .httpBasic(Customizer.withDefaults())
                .build();
    }

    // Chain 2: everything else accepts only a bearer token
    @Bean
    @Order(2)
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        return http
                .csrf(csrf -> csrf.disable()) // safe: no cookies or sessions are used
                .sessionManagement(s ->
                        s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/actuator/health/**", "/error").permitAll()
                        .requestMatchers("/actuator/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.GET, "/api/products").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/products").hasRole("ADMIN")
                        .requestMatchers("/api/orders/**").hasRole("CUSTOMER")
                        .anyRequest().authenticated())
                .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))
                .build();
    }

    @Bean
    JwtDecoder jwtDecoder(SecurityProperties props) {
        return NimbusJwtDecoder.withSecretKey(key(props))
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
    }

    @Bean
    JwtEncoder jwtEncoder(SecurityProperties props) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(key(props)));
    }

    // Read authorities from our "roles" claim: "ADMIN" becomes "ROLE_ADMIN"
    @Bean
    JwtAuthenticationConverter jwtAuthenticationConverter() {
        var authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName("roles");
        authorities.setAuthorityPrefix("ROLE_");
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(authorities);
        return converter;
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    // Demo users from configuration. A real system keeps users in a database
    // or delegates login to an identity provider.
    @Bean
    UserDetailsService users(SecurityProperties props) {
        var manager = new InMemoryUserDetailsManager();
        props.users().forEach(u -> manager.createUser(User.withUsername(u.username())
                .password(u.password())
                .roles(u.role())
                .build()));
        return manager;
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    private static SecretKey key(SecurityProperties props) {
        byte[] bytes = props.jwtSecret().getBytes(StandardCharsets.UTF_8);
        return new SecretKeySpec(bytes, "HmacSHA256");
    }
}
```

- **Two filter chains.** Passwords are accepted on `/api/token` only. Everywhere else needs a bearer token.
- The **resource server** verifies signature and expiry for us. No hand-written token filter. See [JWT](#/spring/35-jwt-and-stateless-authentication).
- URL rules say *which role*. They cannot say *whose order*: that check is `findByIdAndCustomer`.
- `JwtDecoder` and `JwtEncoder` share one HMAC secret. That is fine when one application both issues and checks tokens. With several services, use a key pair or an identity provider.

```java title="security/TokenController.java"
package com.example.shop.security;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class TokenController {

    private final JwtEncoder encoder;
    private final SecurityProperties props;
    private final Clock clock;

    public TokenController(JwtEncoder encoder, SecurityProperties props, Clock clock) {
        this.encoder = encoder;
        this.props = props;
        this.clock = clock;
    }

    record Token(String accessToken, long expiresInSeconds) {
    }

    @PostMapping("/api/token")
    Token token(Authentication login) {
        List<String> roles = login.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_"))
                .map(a -> a.substring("ROLE_".length()))
                .toList();
        Instant now = clock.instant();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .subject(login.getName())
                .issuedAt(now)
                .expiresAt(now.plus(props.tokenTtl()))
                .claim("roles", roles)
                .build();
        var header = JwsHeader.with(MacAlgorithm.HS256).build();
        String value = encoder.encode(JwtEncoderParameters.from(header, claims))
                .getTokenValue();
        return new Token(value, props.tokenTtl().toSeconds());
    }
}
```

### Step 8: observability

```java title="common/RequestIdFilter.java"
package com.example.shop.common;

import java.io.IOException;
import java.util.UUID;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE) // before security, so 401s get an id too
public class RequestIdFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request,
            HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String id = UUID.randomUUID().toString().substring(0, 8);
        MDC.put("requestId", id);
        response.setHeader("X-Request-Id", id);
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove("requestId");
        }
    }
}
```

With the `logging.pattern.level` setting, every log line of a request carries the same id, and the client receives it in `X-Request-Id`:

```output
INFO [0268b99d] 19490 --- [shop] [mcat-handler-11] c.example.shop.order.OrderNotifications
  : Order 1 placed by alice for 19.00
```

(Line wrapped, timestamp removed.) Actuator provides `health`, `info` and `metrics`, and the probes `/actuator/health/liveness` and `/readiness`. See [Actuator](#/spring/38-actuator-and-monitoring) and [Logging](#/spring/39-logging).

### Step 9: tests

Three levels, as described in [testing](#/spring/40-testing-spring-boot-apps). The domain rule needs no Spring:

```java title="catalog/ProductTest.java"
package com.example.shop.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;

import com.example.shop.common.DomainException;
import org.junit.jupiter.api.Test;

class ProductTest {

    private final Product mug =
            new Product("MUG-1", "Mug", new BigDecimal("9.50"), 2);

    @Test
    void reservingTheLastItemsIsAllowed() {
        mug.reserve(2);

        assertThat(mug.getStock()).isZero();
    }

    @Test
    void cannotOversell() {
        assertThatThrownBy(() -> mug.reserve(3))
                .isInstanceOf(DomainException.class)
                .hasMessage("Only 2 left of MUG-1");
        assertThat(mug.getStock()).isEqualTo(2);
    }
}
```

The HTTP rules need only the web layer:

```java title="order/OrderControllerTest.java"
package com.example.shop.order;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.shop.security.SecurityConfig;
import com.example.shop.security.SecurityProperties;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(OrderController.class)
@Import(SecurityConfig.class) // our rules, not Boot's defaults
@EnableConfigurationProperties(SecurityProperties.class)
@TestPropertySource(properties =
        "app.security.jwt-secret=test-secret-test-secret-test-secret")
class OrderControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean OrderService service;

    @Test
    void anonymousCallersGet401() throws Exception {
        mvc.perform(post("/api/orders"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }

    @Test
    void emptyOrderIsRejectedBeforeTheServiceRuns() throws Exception {
        mvc.perform(post("/api/orders")
                        .with(jwt().authorities(
                                new SimpleGrantedAuthority("ROLE_CUSTOMER")))
                        .header("Idempotency-Key", "k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"items": []}"""))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors.items").value("must not be empty"));
        verifyNoInteractions(service);
    }
}
```

The promises that involve the database (rollback, idempotency, privacy) need the real thing:

```java title="TestContainersConfig.java"
package com.example.shop;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.containers.PostgreSQLContainer;

@TestConfiguration(proxyBeanMethods = false)
public class TestContainersConfig {

    @Bean
    @ServiceConnection // fills in url, username and password for us
    PostgreSQLContainer<?> postgres() {
        return new PostgreSQLContainer<>("postgres:17-alpine");
    }
}
```

```java title="order/OrderFlowTest.java"
package com.example.shop.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;

import com.example.shop.TestContainersConfig;
import com.example.shop.catalog.Product;
import com.example.shop.catalog.ProductRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@SpringBootTest(properties =
        "app.security.jwt-secret=test-secret-test-secret-test-secret")
@AutoConfigureMockMvc
@Import(TestContainersConfig.class)
class OrderFlowTest {

    @Autowired MockMvc mvc;
    @Autowired ProductRepository products;

    private static RequestPostProcessor customer(String name) {
        return jwt().jwt(j -> j.subject(name))
                .authorities(new SimpleGrantedAuthority("ROLE_CUSTOMER"));
    }

    @Test
    void orderReducesStockOnceAndStaysPrivate() throws Exception {
        Product mug = products.save(
                new Product("IT-MUG", "Mug", new BigDecimal("9.50"), 5));
        String body = """
                {"items": [{"productId": %d, "quantity": 2}]}""".formatted(mug.getId());

        // same key twice = one order
        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(post("/api/orders").with(customer("alice"))
                            .header("Idempotency-Key", "it-1")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(body))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.total").value(19.0));
        }
        assertThat(products.findById(mug.getId()).orElseThrow().getStock())
                .isEqualTo(3);

        // bob cannot see alice's orders
        mvc.perform(get("/api/orders").with(customer("bob")))
                .andExpect(jsonPath("$.page.totalElements").value(0));
    }

    @Test
    void oneBadLineRollsBackTheWholeOrder() throws Exception {
        Product pen = products.save(
                new Product("IT-PEN", "Pen", new BigDecimal("1.20"), 10));
        String body = """
                {"items": [{"productId": %d, "quantity": 4},
                           {"productId": 999999, "quantity": 1}]}"""
                .formatted(pen.getId());

        mvc.perform(post("/api/orders").with(customer("alice"))
                        .header("Idempotency-Key", "it-2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isUnprocessableEntity());

        assertThat(products.findById(pen.getId()).orElseThrow().getStock())
                .isEqualTo(10);
    }
}
```

`OrderFlowTest` is deliberately **not** `@Transactional`. We want real commits and real rollbacks, so each test uses its own SKUs. Run with `./mvnw test` while Docker is running.

### Step 10: run it

```yaml title="compose.yaml"
services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_DB: shop
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: shop
    ports:
      - "5432:5432"
```

```bash
docker compose up -d
SPRING_PROFILES_ACTIVE=local ./mvnw spring-boot:run
```

In a second terminal (`jq` pulls one field out of JSON):

```bash
token() { curl -s -u "$1" -X POST localhost:8080/api/token | jq -r .accessToken; }
ADMIN=$(token admin:admin123)
ALICE=$(token alice:alice123)

curl -X POST localhost:8080/api/products -H "Authorization: Bearer $ADMIN" \
     -H 'Content-Type: application/json' \
     -d '{"sku":"MUG-1","name":"Mug","price":9.50,"stock":5}'

curl -X POST localhost:8080/api/orders -H "Authorization: Bearer $ALICE" \
     -H 'Idempotency-Key: a-1' -H 'Content-Type: application/json' \
     -d '{"items":[{"productId":1,"quantity":2}]}'
```

```output
{"id":1,"sku":"MUG-1","name":"Mug","price":9.50,"stock":5}
{"id":1,"total":19.00,"createdAt":"2026-12-24T02:40:30.283590Z",
 "lines":[{"sku":"MUG-1","quantity":2,"unitPrice":9.50}]}
```

Now misbehave. Responses from a run (your timestamps and ids will differ):

| You do | You get |
|---|---|
| send the same order with key `a-1` again | 201, the **same** order 1 |
| order 50 mugs | 422 `Only 3 left of MUG-1` |
| order quantity 0 | 400 with an `errors` map |
| omit `Idempotency-Key` | 400 `Required header ... is not present.` |
| Bob reads `/api/orders/1` | 404 `Order 1 not found` |
| admin calls `/api/orders` | 403 `insufficient_scope` |
| no token | 401 `WWW-Authenticate: Bearer` |
| `?sort=nope` | 400 `Cannot sort by nope` |

A validation failure looks like this:

```json
{"type":"about:blank","title":"Bad Request","status":400,
 "detail":"Validation failure","instance":"/api/orders",
 "errors":{"items[0].quantity":"must be greater than 0"}}
```

### Step 11: package and ship

```dockerfile title="Dockerfile"
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -q dependency:go-offline
COPY src ./src
RUN mvn -q package -DskipTests

FROM build AS extract
WORKDIR /app
RUN cp /build/target/shop-1.0.0.jar app.jar \
 && java -Djarmode=tools -jar app.jar extract --layers --destination extracted

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=extract /app/extracted/dependencies/ ./
COPY --from=extract /app/extracted/spring-boot-loader/ ./
COPY --from=extract /app/extracted/snapshot-dependencies/ ./
COPY --from=extract /app/extracted/application/ ./
USER 1000
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

Dependencies (about 60 MB here) change rarely and your code (under 100 KB) changes often. In separate layers, a code change re-uploads only the small one. Tests are skipped in the image build because they need Docker; run them in CI *before* it. Pass `DB_URL`, `DB_USER`, `DB_PASSWORD` and `JWT_SECRET` at run time, never in the image. See [Docker and deployment](#/spring/43-docker-and-deployment).

### Where each topic shows up

| Topic | In this project |
|---|---|
| [Dependency injection](#/spring/03-ioc-and-dependency-injection) | constructor injection everywhere, injected `Clock` |
| [Configuration](#/spring/07-configuration-and-properties) | `SecurityProperties`, environment variables |
| [Request handling](#/spring/15-request-handling) | path, header, body, `Pageable` |
| [DTOs](#/spring/16-responses-json-and-dtos) and [validation](#/spring/17-validation) | records with constraints |
| [REST design](#/spring/20-rest-api-design-and-openapi) | nouns, 201 + `Location`, pagination |
| [Repositories](#/spring/27-spring-data-jpa-repositories) | derived, `@Query`, `@EntityGraph` |
| [Security practices](#/spring/37-security-best-practices) | ownership checks, no mass assignment |

### Where to go next

Add OpenAPI docs, cancel-order with stock return, users stored in the database, [caching](#/spring/13-caching) for the product list, and an outbox table that feeds [Kafka](#/spring/41-messaging-kafka-and-rabbitmq).

## Edge cases & gotchas

### Twenty customers, five mugs

Twenty orders for one mug each, sent at the same moment, gave this in one run:

```output
201 Created : 3
409 Conflict: 17   "Someone else changed this data. Please retry."
stock left  : 2
```

Nothing was oversold, which is the point of `@Version`. But 17 customers were refused while mugs remained. Optimistic locking **detects** conflicts; it does not queue them. Under heavy contention on one row, retry a few times (around the transaction, not inside it), or take a pessimistic lock, or use a single atomic statement:

```sql
update product set stock = stock - 1, version = version + 1
where id = 1 and stock >= 1;      -- 0 rows updated means sold out
```

### The same key, twenty times at once

```output
201 Created : 7    (all the same order)
409 Conflict: 13   "The request conflicts with existing data."
stock left  : 4
```

The `if (previous.isPresent())` check is not enough on its own: several requests can pass it before any has committed. The **unique constraint** is what guarantees one order. The losers roll back completely, including their stock change. A client that retries after the 409 gets the existing order. Counts vary from run to run.

:::edge The rule
"Check, then insert" is always a race. Let the database constraint be the judge, and treat its violation as a normal outcome.
:::

### The same key with a different body

If a client reuses `a-1` for a *different* basket, this code returns the old order with 201. That can hide a client bug. Stricter APIs store a hash of the request body next to the key and answer 422 when it differs. A failed order stores nothing (it rolled back), so its key can be used again.

### Adding one constraint changes which exception you get

```java
@RequestHeader("Idempotency-Key") @NotBlank @Size(max = 80) String key,
@Valid @RequestBody NewOrder body
```

With `@Valid` alone, a bad body raises `MethodArgumentNotValidException`. As soon as **any** parameter of the method has its own constraint, Spring 6.1+ validates the whole method and raises `HandlerMethodValidationException` instead. A handler that overrides only the first one produced:

```json
{"type":"about:blank","title":"Bad Request","status":400,
 "detail":"Validation failure","instance":"/api/orders"}
```

No field names at all. Handle both.

### Sorting by a field that does not exist

Without `Sorting.allow`, `?sort=nope` produced **500** on both list endpoints: `PropertyReferenceException` for `findAll`, and `InvalidDataAccessApiUsageException` for the `@Query`. An allow-list gives a clean 400 and also stops clients sorting by columns you never indexed.

### Why 404 and not 403 for Bob

A 403 would confirm that order 1 exists, letting an attacker count your orders. Querying by id **and** owner makes "not yours" and "not there" identical. It also means you cannot forget the check: there is no code path that loads the order first.

### Prices change, history must not

`OrderLine.unitPrice` copies the price at the moment of purchase. Reading `product.getPrice()` when displaying an old order would silently rewrite past invoices.

### Time precision differs between Java and the database

`Instant` can carry more decimal places than a PostgreSQL `timestamptz`, which keeps microseconds. Without `truncatedTo(ChronoUnit.MICROS)`, the first response may show a `createdAt` that differs from what a retry reads back.

### The event is not a reliable queue

`AFTER_COMMIT` runs in memory. If the process dies between commit and listener, the order exists but the notification is lost. For anything that must happen, write an **outbox** row in the same transaction and publish it from there.

### Tokens cannot be recalled

A JWT stays valid until it expires, even if you delete the user. That is why `token-ttl` is 15 minutes. Also, `{noop}` passwords and the demo user list are for your laptop: real users need a database with BCrypt hashes, and a login endpoint needs rate limiting.

### A forgotten secret fails at startup, on purpose

Start without `JWT_SECRET` and you get:

```output
    Property: app.security.jwtSecret
    Value: "${JWT_SECRET}"
    Reason: size must be between 32 and 2147483647
```

The `@Size` check is doing real work: the unresolved text `${JWT_SECRET}` is only 13 characters. See [troubleshooting](#/spring/45-common-errors-and-troubleshooting).

### `IDENTITY` ids switch off insert batching

Hibernate must run each `INSERT` immediately to learn the generated id. That is fine for orders with a few lines. For bulk imports, use a database sequence with an `allocationSize`.

:::interview Design question
"How do you stop double orders and overselling?" An idempotency key backed by a unique constraint, optimistic (or pessimistic) locking or a conditional update for stock, and one transaction around both.
:::

## Recap

- Organise by feature. Controllers handle HTTP, services own rules and transactions, repositories query.
- Never bind or return entities. Let the server decide prices, totals and identity.
- Put rules in code **and** constraints in the database.
- Make "create" requests idempotent, and protect shared rows with a version or a lock.
- Check ownership in the query, not only the role in the URL rules.
- One consistent error format, secrets from the environment, and tests at three levels.

## Check yourself

:::qa The third line of an order names an unknown product. What happens to the stock of the first two?
It is unchanged. `DomainException` is a `RuntimeException`, so the whole `place` transaction rolls back.
:::

:::qa Why does `OrderService.place` never call `products.save(product)`?
The product was loaded inside the transaction, so it is a managed entity. Hibernate detects the change and writes the `UPDATE` (with a version check) when it flushes.
:::

:::qa Two requests with the same `Idempotency-Key` arrive together and both find nothing. Why is there still only one order?
The unique constraint on `(customer, idempotency_key)` lets only one insert succeed. The other transaction fails and rolls back, including its stock change.
:::

:::qa A customer sends `"unitPrice": 0.01` in the order JSON. What is charged?
The real price. `Item` has no such field, and `OrderLine` copies the price from the `Product` on the server.
:::

:::qa Why is `OrderFlowTest` not annotated `@Transactional`?
A test transaction would wrap the service's transaction, so nothing would really commit or roll back inside the test, the after-commit listener would not run, and the rollback promise could not be verified.
:::
