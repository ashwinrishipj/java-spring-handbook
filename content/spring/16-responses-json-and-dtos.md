---
title: Responses, JSON and DTOs
summary: Control status codes and headers with ResponseEntity, shape JSON with Jackson, and return DTOs instead of leaking your entities.
level: intermediate
---

## Why do we need this?

Returning your database object straight from a controller looks wonderfully short:

```java
@GetMapping("/users/{id}")
UserEntity one(@PathVariable long id) {
    return repository.findById(id).orElseThrow();   // ❌ the entity IS the API
}
```

```json
{"id":7,"email":"ana@x.com","passwordHash":"$2a$10$...","admin":false}
```

Problems appear quickly:

- You just **published the password hash**.
- Renaming an entity field silently renames a JSON field and breaks your clients.
- Related objects can loop forever or trigger surprise database queries.
- The status is always 200, so a client cannot tell "created" from "fetched".

The fix has two parts. Decide the **envelope** (status and headers) with `ResponseEntity`, and decide the **contents** with a small class made for the API, a **DTO** (Data Transfer Object):

```java
record UserResponse(Long id, String email) { }
```

:::why
DTOs and `ResponseEntity` let you choose exactly what leaves your service, so the public contract does not change by accident and secrets do not leak.
:::

## The idea in plain words

Think of a restaurant. The kitchen has raw ingredients, supplier invoices and the chef's notes. The customer gets a **plate**, arranged on purpose, delivered with a clear message: "here it is", "we are out of that", "your order is being cooked".

Your entity is the kitchen. The DTO is the plate. The status code and headers are the waiter's message. **Jackson** is the person who writes the plate down as JSON text so it can travel.

```text
 UserEntity --map--> UserResponse --Jackson--> {"id":7,"email":"..."}
 (database)          (API contract)            + status 200 + headers
```

## How it works

### Three ways to set the status

```java
@GetMapping("/a")
UserResponse plain() { ... }                        // 200

@PostMapping("/b")
@ResponseStatus(HttpStatus.CREATED)                 // fixed status
UserResponse annotated() { ... }

@GetMapping("/c")
ResponseEntity<UserResponse> entity() {             // decided at runtime
    return ResponseEntity.ok()
            .header("X-Total-Count", "1")
            .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS))
            .body(new UserResponse(1L, "ana@x.com"));
}
```

Return a plain object when the answer is always 200. Use `@ResponseStatus` for a fixed other status. Use `ResponseEntity` when status or headers depend on what happened.

| Code | Use it for | Typical call |
|---|---|---|
| 200 OK | successful read or update | `ResponseEntity.ok(body)` |
| 201 Created | new resource | `ResponseEntity.created(uri).body(dto)` |
| 202 Accepted | work queued, not finished | `ResponseEntity.accepted().build()` |
| 204 No Content | success, nothing to say | `ResponseEntity.noContent().build()` |
| 404 Not Found | no such resource | `ResponseEntity.notFound().build()` |

For errors, a central handler is cleaner than building them in every method. See *Exception Handling*.

### 201 with a `Location` header

A well-behaved create endpoint says where the new thing lives:

```java
record CreateUserRequest(@NotBlank String email, @NotBlank String password) { }

@PostMapping("/users")
ResponseEntity<UserResponse> create(@Valid @RequestBody CreateUserRequest request) {
    UserEntity saved = service.create(request);
    URI location = ServletUriComponentsBuilder.fromCurrentRequest()
            .path("/{id}")
            .buildAndExpand(saved.getId())
            .toUri();
    return ResponseEntity.created(location).body(UserResponse.from(saved));
}
```

The response is `201` with `Location: http://localhost:8080/users/7`.

### Request DTOs and response DTOs

Use **different** records for input and output. The input has a `password` but no `id`. The output has an `id` but no `password`.

```java
record UserResponse(Long id, String email, Instant createdAt) {
    static UserResponse from(UserEntity u) {
        return new UserResponse(u.getId(), u.getEmail(), u.getCreatedAt());
    }
}
```

A static `from` method is plenty for small projects. Libraries such as MapStruct generate this code at compile time when you have many fields. Either way the rule is the same: a new column in the entity stays private until you add it to a DTO on purpose.

### How Jackson turns objects into JSON

Jackson does not look at your private fields by default. It looks for **public getters**, public fields, and record components. A method called `getName()` becomes the property `name`.

Spring Boot sets up Jackson with useful defaults:

- unknown properties in requests are ignored,
- Java 8 date and time types work,
- dates are written as ISO-8601 text, not as numbers.

```java
record Times(Instant instant, LocalDate date, LocalDateTime local, Duration duration) { }
```

```output
{"instant":"2025-03-01T10:15:30Z","date":"2025-03-01",
 "local":"2025-03-01T10:15:30","duration":"PT1H30M"}
```

(Line break added for reading.) Prefer `Instant` or `OffsetDateTime` for points in time. A `LocalDateTime` has no time zone, so clients must guess.

### The annotations you will use most

```java
record ProfileDto(
        @JsonProperty("user_name") String name,
        @JsonProperty(access = JsonProperty.Access.WRITE_ONLY) String password,
        @JsonIgnore String internalNote,
        @JsonFormat(pattern = "dd/MM/yyyy") LocalDate born,
        @JsonFormat(shape = JsonFormat.Shape.STRING) long id) { }
```

Serialising `new ProfileDto("ana", "s3cret", "dbg", LocalDate.of(1990, 5, 4), 9007199254740993L)` gives:

```output
{"user_name":"ana","born":"04/05/1990","id":"9007199254740993"}
```

| Annotation | Effect |
|---|---|
| `@JsonProperty("x")` | rename in JSON, both directions |
| `WRITE_ONLY` access | accepted in requests, never sent |
| `READ_ONLY` access | sent, but ignored in requests |
| `@JsonIgnore` | invisible both ways |
| `@JsonFormat` | date pattern, or number as text |
| `@JsonInclude` | skip nulls or empty values |
| `@JsonValue` | use this method's result as the value |

For enums, `@JsonValue` picks the text on the wire:

```java
enum State {
    IN_STOCK("in-stock");
    private final String code;
    State(String code) { this.code = code; }
    @JsonValue public String code() { return code; }
}
```

A field of this type is written as `"in-stock"`.

### Global settings

```yaml
spring:
  jackson:
    property-naming-strategy: SNAKE_CASE      # createdAt -> created_at
    default-property-inclusion: non_null      # leave out null values
    serialization:
      indent_output: true
```

For settings with no property, **customise** Boot's builder rather than replacing the mapper:

```java
@Bean
Jackson2ObjectMapperBuilderCustomizer jsonCustomizer() {
    return builder -> builder.featuresToEnable(SerializationFeature.INDENT_OUTPUT);
}
```

This is the Jackson 2 API used by Boot 3. Boot 4 moves to Jackson 3, where these class and package names change.

### Who picks the format?

Spring chooses a converter from the return type and the request's `Accept` header. This is **content negotiation**. With only Jackson JSON present, you get JSON. Restrict an endpoint with `produces = MediaType.APPLICATION_JSON_VALUE`.

### Caching headers and ETags

An **ETag** is a version tag for a response. The client sends it back in `If-None-Match`:

```java
@GetMapping("/users/{id}")
ResponseEntity<UserResponse> one(@PathVariable long id) {
    UserEntity u = service.get(id);
    return ResponseEntity.ok()
            .eTag("\"" + u.getVersion() + "\"")
            .body(UserResponse.from(u));
}
```

If the tags match on a `GET`, Spring answers `304 Not Modified` with no body. Your method still runs, so this saves bandwidth rather than database work.

For large downloads, return a `Resource` or `StreamingResponseBody` instead of building everything in memory. See *File Upload and Download*.

## Edge cases & gotchas

### No getters means 406

```java
class Note { private String text = "hi"; }      // ❌ no getter

@GetMapping("/note")
Note note() { return new Note(); }
```

```output
HTTP 406
HttpMediaTypeNotAcceptableException: No acceptable representation
```

The status suggests a problem with `Accept`, but Jackson simply found nothing to serialise, so no converter could write the object. Add getters or use a record. Lombok users: check that `@Getter` or `@Data` is really processed.

### Every `getX` method is published

```java
record Person(String name) {
    public String getDisplay() { return "D:" + name; }   // becomes "display"
    public String upper() { return name.toUpperCase(); } // not included
}
```

```output
{"name":"ana","display":"D:ana"}
```

A helper named like a getter appears in your API, and if it loads data lazily it runs during serialisation. Rename it or add `@JsonIgnore`.

### Boolean `is` names differ between classes and records

```java
class Flags {
    private boolean isActive = true;
    public boolean isActive() { return isActive; }
}
record RFlags(boolean isActive) { }
```

```output
Flags   ->  {"active":true}
RFlags  ->  {"isActive":true}
```

In a class, the getter `isActive()` follows the bean convention and drops `is`. A record component keeps its name. Refactoring a class into a record can therefore break clients. Pin the name with `@JsonProperty`.

### Cycles: a 200 with broken JSON

```java
class Author { public String name; public List<Book> books; }
class Book   { public String title; public Author author; }   // points back
```

Returning an `Author` recurses until Jackson hits its nesting limit of 1000:

```output
HttpMessageNotWritableException: Could not write JSON: Document nesting depth (1001)
exceeds the maximum allowed (1000, from `StreamWriteConstraints.getMaxNestingDepth()`)
```

Part of the response has already been sent, so the client can see status **200** and a huge, broken document. The best fix is a DTO without the back reference. Quick fixes are `@JsonIgnore` on `Book.author`, or `@JsonManagedReference` on one side and `@JsonBackReference` on the other.

### Errors during serialisation

An exception thrown by a getter happens **after** your method returned:

```java
public String getB() { throw new IllegalStateException("lazy!"); }
```

For a small response you get a 500. For a large one, the headers may already be gone and the client receives a cut-off body. With JPA this shows up as `LazyInitializationException` or as extra queries while writing JSON (see *JPA Relationships*). Mapping to a DTO inside the service avoids both.

### `null`, empty and absent are different

For `record Nulls(String a, List<String> b, Optional<String> c, int d)` with values `null`, empty list, empty `Optional` and `0`:

| Inclusion setting | Output |
|---|---|
| default | `{"a":null,"b":[],"c":null,"d":0}` |
| `NON_NULL` | `{"b":[],"c":null,"d":0}` |
| `NON_EMPTY` | `{"d":0}` |

`NON_NULL` does **not** remove an empty `Optional`, although it prints as `null`. Use `NON_ABSENT` or `NON_EMPTY`. Also decide what your clients expect: returning `[]` for "no items" is friendlier than `null`, and `NON_EMPTY` would remove the field completely.

### Big numbers lose precision in browsers

JavaScript numbers are exact only up to 2^53 - 1 (9007199254740991). A Java `long` id such as `9007199254740993` is written correctly by Jackson, but `JSON.parse` in a browser rounds it to a neighbour. Send large ids as strings with `@JsonFormat(shape = JsonFormat.Shape.STRING)`.

Money needs care too:

```output
double 0.1 + 0.2           ->  0.30000000000000004
new BigDecimal("10.50")    ->  10.50
new BigDecimal("1E+3")     ->  1E+3
```

Use `BigDecimal` for money. To avoid scientific notation set `spring.jackson.generator.write-bigdecimal-as-plain=true`.

### Your own `ObjectMapper` bean throws away Boot's setup

```java
@Bean
ObjectMapper objectMapper() { return new ObjectMapper(); }   // ❌ bare mapper
```

Boot backs off and uses yours. Now any response with an `Instant` or `LocalDate` fails with a 500:

```output
HttpMessageConversionException: Type definition error: [simple type, class java.time.Instant]
```

All `spring.jackson.*` properties are ignored too. Use a `Jackson2ObjectMapperBuilderCustomizer`, or build from the injected `Jackson2ObjectMapperBuilder`. The same applies to `new ObjectMapper()` written by hand in your code: inject the bean instead.

### `@EnableWebMvc` changes your dates

Adding `@EnableWebMvc` switches off Boot's MVC auto-configuration. A surprising result:

```output
{"instant":1740824130.000000000,"date":[2025,3,1],
 "local":[2025,3,1,10,15,30], ...}
```

Dates become numbers and arrays, and `spring.jackson.*` stops affecting responses. Remove the annotation and implement `WebMvcConfigurer` only.

### Adding XML support changes what browsers see

Put `jackson-dataformat-xml` on the classpath (some library may bring it in) and open an endpoint in a browser:

```output
Content-Type: application/xhtml+xml

<User><id>1</id><name>Ana</name></User>
```

A browser's `Accept` header prefers XML over "anything". Clients asking for `application/json` still get JSON. Set `produces` on your controllers if JSON is the only format you mean to support.

### `ResponseEntity` wins over `@ResponseStatus`

```java
@GetMapping("/x")
@ResponseStatus(HttpStatus.CREATED)          // ❌ ignored
ResponseEntity<String> x() { return ResponseEntity.ok("x"); }   // 200
```

Pick one style per method. Related surprises:

| You return | Client gets |
|---|---|
| `null` object | 200, empty body |
| `Optional.empty()` as the body type | 200 with the text `null` |
| `ResponseEntity.of(Optional.empty())` | 404, empty body |
| `ResponseEntity.status(204).body(user)` | 204, the body is dropped |

For "find or 404", use `ResponseEntity.of(optional)` or throw an exception.

### A wrapping `ResponseBodyAdvice` breaks `String`

A common idea is to wrap every response as `{"data": ...}`:

```java
@RestControllerAdvice
class Wrap implements ResponseBodyAdvice<Object> {
    @Override
    public boolean supports(MethodParameter type,
                            Class<? extends HttpMessageConverter<?>> converter) {
        return true;                                        // ❌ includes String
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter type, MediaType mediaType,
                                  Class<? extends HttpMessageConverter<?>> converter,
                                  ServerHttpRequest request, ServerHttpResponse response) {
        return new ApiResponse<>(body);
    }
}
```

A `String` endpoint now fails with `ClassCastException`: the string converter was chosen **before** the advice changed the type. It also wraps error bodies, so you can see `{"data":{"status":500,...}}`. Exclude it with `return !StringHttpMessageConverter.class.isAssignableFrom(converter);`, or skip envelopes altogether and let the status code do the talking.

### Returning a Spring Data `Page`

Spring Data 3.3+ logs this warning if you return a `PageImpl` directly:

```output
Serializing PageImpl instances as-is is not supported, meaning that there is no
guarantee about the stability of the resulting JSON structure!
```

Return your own DTO, or wrap it: `return new PagedModel<>(page);`, which gives `content` plus a `page` object. You can switch this on globally with `@EnableSpringDataWebSupport(pageSerializationMode = VIA_DTO)`.

:::interview
"Why not expose entities?" Four reasons: security (extra fields, mass assignment), a stable contract independent of the schema, serialisation trouble (cycles, lazy loading), and different shapes for create, update and list views.
:::

## Recap

- Use a plain return for 200, `@ResponseStatus` for a fixed status, `ResponseEntity` when status or headers vary.
- Answer a create with `201` and a `Location` header.
- Expose request and response **DTOs**, never entities.
- Jackson serialises getters and record components; `@JsonProperty`, `@JsonIgnore`, `@JsonInclude` and `@JsonFormat` shape the result.
- Customise Boot's `ObjectMapper`; do not replace it, and do not add `@EnableWebMvc`.
- Cycles and lazy failures can corrupt a response after the status was sent.
- Watch `long` precision, `BigDecimal` notation, and `is` prefixes.

## Check yourself

:::qa Your endpoint returns a class with private fields and no getters. What status does the client get?
406 Not Acceptable. Jackson has no properties to write, so Spring finds no converter. Add getters or use a record.
:::

:::qa A method has `@ResponseStatus(HttpStatus.CREATED)` and returns `ResponseEntity.ok(dto)`. Which status is sent?
200. The status inside `ResponseEntity` wins over the annotation.
:::

:::qa After adding your own `new ObjectMapper()` bean, endpoints returning dates fail. Why?
Boot stops configuring its mapper when you define one. The bare mapper is not set up for `java.time`. Use `Jackson2ObjectMapperBuilderCustomizer`.
:::

:::qa A record is `record R(boolean isAdmin) { }`. What is the JSON key?
`isAdmin`. Records keep the component name, unlike a bean class where `isAdmin()` would produce `admin`.
:::

:::qa How can a client receive status 200 with invalid JSON?
Serialisation failed partway through a large response, for example on a cycle, after the status and first bytes had already been sent.
:::
