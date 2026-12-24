---
title: Validation
summary: Reject bad input at the door with Jakarta Bean Validation - annotations, @Valid, groups, custom constraints, and every trap around them.
level: intermediate
---

## Why do we need this?

Imagine a club with no bouncer. Anyone walks in: people without tickets, people who are far too young, people holding a ticket for a different club. The staff inside have to check everybody, over and over, in every room.

That is what an API without validation looks like. **Clients lie, make mistakes, or are plain malicious.** A browser form might enforce "email required", but `curl` does not care. If you trust the input, bad data goes straight into your database, or crashes your code with a `NullPointerException` three layers down.

The "do it by hand" version looks like this:

```java
@PostMapping("/users")
public User create(@RequestBody CreateUserRequest r) {
    // ❌ bad: scattered, repetitive, easy to forget, inconsistent messages
    if (r.getName() == null || r.getName().isBlank()) {
        throw new IllegalArgumentException("name required");
    }
    if (r.getEmail() == null || !r.getEmail().contains("@")) {
        throw new IllegalArgumentException("bad email");
    }
    if (r.getAge() != null && (r.getAge() < 18 || r.getAge() > 120)) {
        throw new IllegalArgumentException("age must be 18-120");
    }
    return userService.create(r);
}
```

Every endpoint repeats this. Every developer words the messages differently. Somebody forgets one check, and that is the one the attacker finds.

**Bean Validation** lets you *declare* the rules on the data itself (`@NotBlank`, `@Email`, `@Min(18)`), and Spring runs them automatically before your method body. The rules live in one place, the error format is consistent, and your controller shrinks back to a few lines.

:::why
Validation turns "check everything by hand, everywhere" into "declare the rules once, on the data" - so bad input is rejected at the door with a consistent error, before it touches your logic or database.
:::

## The idea in plain words

Bean Validation (the standard is called **Jakarta Bean Validation**, formerly `javax.validation`) is a *specification*: a set of annotations and a few interfaces. It does nothing by itself. **Hibernate Validator** is the library that actually implements it (nothing to do with Hibernate ORM, just the same team).

Think of a form with sticky notes on it: "required", "max 50 characters", "must look like an email". The notes are the annotations. The *inspector* (the `Validator`) walks around, reads the notes, checks the filled-in form, and hands you a list of **violations** - each one saying which field failed and why.

Spring's job is to call the inspector at the right moment:

```text
HTTP request
   |
   v
Jackson turns JSON into an object   (type errors happen HERE)
   |
   v
@Valid on the parameter?  --yes-->  Validator checks the sticky notes
   |                                    |
   |                            violations? --> MethodArgumentNotValidException --> 400
   v
your controller method runs  (only with valid data)
```

Two ideas to hold on to:

1. Validation is **declarative** - annotations describe what is valid.
2. Validation is **triggered** - nothing happens unless something (`@Valid`, `@Validated`, JPA) asks the inspector to look.

## How it works

### Add the starter

Since Spring Boot 2.3 the web starter no longer includes validation. You must add it yourself:

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

It brings Hibernate Validator and the Jakarta Expression Language implementation it needs for messages.

### Put constraints on a DTO

```java title="CreateUserRequest.java"
import jakarta.validation.constraints.*;
import java.time.LocalDate;

public record CreateUserRequest(
    @NotBlank(message = "Name is required")
    @Size(max = 50)
    String name,

    @NotBlank @Email
    String email,

    @NotNull @Min(18) @Max(120)
    Integer age,

    @Past
    LocalDate birthDate,

    @Pattern(regexp = "[A-Z]{2}\\d{4}", message = "Code looks like AB1234")
    String code,

    @NotNull @DecimalMin("0.00") @Digits(integer = 6, fraction = 2)
    java.math.BigDecimal salary
) {}
```

The common constraints:

| Annotation | Checks | Works on |
|---|---|---|
| `@NotNull` | not `null` | anything |
| `@NotEmpty` | not `null`, length/size > 0 | `String`, collections, maps, arrays |
| `@NotBlank` | not `null`, has at least one non-whitespace char | `String` only |
| `@Size(min, max)` | length or element count in range | `String`, collections, maps, arrays |
| `@Min` / `@Max` | numeric bound (whole numbers) | numbers (not `double`/`float` reliably) |
| `@DecimalMin` / `@DecimalMax` | bound given as a string, exact | numbers, `BigDecimal`, `String` of digits |
| `@Positive` / `@PositiveOrZero` | > 0 / >= 0 | numbers |
| `@Negative` / `@NegativeOrZero` | < 0 / <= 0 | numbers |
| `@Digits(integer, fraction)` | max digits before/after the point | numbers, `String` |
| `@Email` | looks like an email | `CharSequence` |
| `@Pattern(regexp)` | matches a regex | `CharSequence` |
| `@Past` / `@PastOrPresent` | date before now / not after now | date-time types |
| `@Future` / `@FutureOrPresent` | date after now / not before now | date-time types |
| `@AssertTrue` / `@AssertFalse` | boolean is true / false | `boolean`, `Boolean` |

### Trigger it with `@Valid` on `@RequestBody`

```java title="UserController.java"
import jakarta.validation.Valid;

@RestController
@RequestMapping("/users")
class UserController {

    @PostMapping
    ResponseEntity<UserResponse> create(@Valid @RequestBody CreateUserRequest req) {
        // if we get here, the request passed validation
        return ResponseEntity.status(201).body(userService.create(req));
    }
}
```

If validation fails, Spring throws `MethodArgumentNotValidException` *before* your method runs. By default Boot answers `400 Bad Request` with the generic error JSON (no details, because `server.error.include-binding-errors` defaults to `never`).

`@Valid` also works on `@ModelAttribute` parameters (form posts, query-string binding). There, failures raise `MethodArgumentNotValidException` too (in Spring 6 for both; older versions threw `BindException`).

### Build a useful error response

You normally catch the exception in a `@RestControllerAdvice` (full treatment in the *Exception Handling* topic):

```java title="ValidationAdvice.java"
import java.util.*;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

@RestControllerAdvice
class ValidationAdvice {

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<Map<String, Object>> onInvalid(MethodArgumentNotValidException ex) {
        Map<String, String> fields = new TreeMap<>();
        ex.getBindingResult().getFieldErrors().forEach(fe ->
            fields.merge(fe.getField(), fe.getDefaultMessage(), (a, b) -> a + "; " + b));

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", 400);
        body.put("error", "Validation failed");
        body.put("fieldErrors", fields);
        return ResponseEntity.badRequest().body(body);
    }
}
```

Sending `{"name":"","email":"nope","age":10}` would now produce something like:

```json
{
  "status": 400,
  "error": "Validation failed",
  "fieldErrors": {
    "age": "must be greater than or equal to 18",
    "email": "must be a well-formed email address",
    "name": "Name is required"
  }
}
```

`fe.getField()` is the *path* (`address.city`, `items[0].qty`), which tells the client exactly where to show the message. Class-level constraints appear in `getGlobalErrors()` instead (see the password example below).

### `BindingResult`: handle errors yourself

If you declare a `BindingResult` *right after* the validated parameter, Spring does **not** throw. You get to decide:

```java
@PostMapping("/signup")
String signup(@Valid @ModelAttribute SignupForm form, BindingResult result) {
    if (result.hasErrors()) {
        return "signup";          // re-render the HTML form with errors
    }
    userService.register(form);
    return "redirect:/welcome";
}
```

This is the classic server-rendered-form (Thymeleaf) style. For JSON APIs you usually *don't* want it: the exception plus one global handler gives you one consistent error format for every endpoint.

### Validating path variables and request params

`@Valid` only makes sense for objects with fields. For simple values, put the constraint directly on the parameter and enable method validation with **`@Validated`** on the class:

```java
import org.springframework.validation.annotation.Validated;
import jakarta.validation.constraints.*;

@RestController
@Validated                       // turns on method-level validation (AOP proxy)
class ProductController {

    @GetMapping("/products/{id}")
    Product one(@PathVariable @Positive Long id) { ... }

    @GetMapping("/products")
    List<Product> search(@RequestParam @Size(min = 2, max = 30) String q,
                         @RequestParam(defaultValue = "10") @Max(100) int size) { ... }
}
```

A violation throws `jakarta.validation.ConstraintViolationException`, which Boot turns into **500** unless you handle it:

```java
@ExceptionHandler(ConstraintViolationException.class)
ResponseEntity<Map<String, Object>> onConstraint(ConstraintViolationException ex) {
    Map<String, String> errors = new TreeMap<>();
    ex.getConstraintViolations().forEach(v ->
        errors.put(v.getPropertyPath().toString(), v.getMessage()));
    return ResponseEntity.badRequest().body(Map.of("status", 400, "errors", errors));
}
```

The property path looks like `search.q` (method name + parameter name).

#### Spring 6.1+: built-in method validation

Since Spring Framework 6.1 (Boot 3.2), controllers get method validation **without** the AOP proxy, as long as you do **not** put `@Validated` on the class. Constraint annotations on parameters are checked by Spring MVC itself, and a failure throws **`HandlerMethodValidationException`**, which maps to 400 by default (and to a ProblemDetail if you enable it).

```java
@RestController                   // no @Validated here -> built-in validation
class ProductController {
    @GetMapping("/products/{id}")
    Product one(@PathVariable @Positive Long id) { ... }
}
```

```java
@ExceptionHandler(HandlerMethodValidationException.class)
ResponseEntity<Map<String, Object>> onMethodValidation(HandlerMethodValidationException ex) {
    List<String> messages = new ArrayList<>();
    ex.getAllValidationResults().forEach(r ->
        r.getResolvableErrors().forEach(e -> messages.add(e.getDefaultMessage())));
    return ResponseEntity.badRequest().body(Map.of("status", 400, "errors", messages));
}
```

So the rule is: **class-level `@Validated` => `ConstraintViolationException`; no `@Validated` on a 6.1+ controller => `HandlerMethodValidationException`.** Pick one style per project and handle that exception.

### Nested objects and collections

Validation does **not** automatically walk into nested objects. Mark the field with `@Valid` ("cascade"):

```java
public record OrderRequest(
    @NotNull @Valid Address shippingAddress,       // validate the Address's own rules
    @NotEmpty List<@Valid OrderItem> items,        // validate EACH item
    List<@NotBlank @Size(max = 20) String> coupons // constraints on each element
) {}

public record OrderItem(@NotBlank String sku, @Positive int quantity) {}
public record Address(@NotBlank String city, @NotBlank String zip) {}
```

`List<@Valid OrderItem>` (type-use annotations) is the modern spelling. Error paths come out as `items[1].quantity` and `coupons[0]`.

### Validation groups

Same class, different rules: on *create* the `id` must be absent; on *update* it must be present.

```java
public interface OnCreate {}
public interface OnUpdate {}

public class ProductDto {
    @Null(groups = OnCreate.class)
    @NotNull(groups = OnUpdate.class)
    private Long id;

    @NotBlank(groups = {OnCreate.class, OnUpdate.class})
    private String name;
    // getters/setters
}

@PostMapping
Product create(@Validated(OnCreate.class) @RequestBody ProductDto dto) { ... }

@PutMapping("/{id}")
Product update(@Validated(OnUpdate.class) @RequestBody ProductDto dto) { ... }
```

Use Spring's `@Validated(Group.class)` here, because the standard `@Valid` cannot name groups. Many teams avoid groups and write two DTOs (`CreateProductRequest`, `UpdateProductRequest`) - simpler to read, and the API contract is clearer.

### Custom constraint: annotation + validator

When the built-ins don't fit, make your own. Two pieces: the annotation and the validator.

```java title="StrongPassword.java"
import jakarta.validation.*;
import java.lang.annotation.*;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = StrongPasswordValidator.class)
public @interface StrongPassword {
    String message() default "Password must have 8+ chars, a digit and an uppercase letter";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
```

The three attributes `message`, `groups`, `payload` are **mandatory** for every constraint annotation.

```java title="StrongPasswordValidator.java"
public class StrongPasswordValidator
        implements ConstraintValidator<StrongPassword, String> {

    @Override
    public boolean isValid(String value, ConstraintValidatorContext ctx) {
        if (value == null) return true;          // convention: null is @NotNull's job
        return value.length() >= 8
            && value.chars().anyMatch(Character::isDigit)
            && value.chars().anyMatch(Character::isUpperCase);
    }
}
```

#### Cross-field (class-level) constraint

Comparing two fields needs the annotation on the **class**:

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = PasswordsMatchValidator.class)
public @interface PasswordsMatch {
    String message() default "Passwords do not match";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}

public class PasswordsMatchValidator
        implements ConstraintValidator<PasswordsMatch, RegisterRequest> {

    @Override
    public boolean isValid(RegisterRequest r, ConstraintValidatorContext ctx) {
        if (r.password() == null || r.password().equals(r.confirmPassword())) return true;
        ctx.disableDefaultConstraintViolation();
        ctx.buildConstraintViolationWithTemplate("Passwords do not match")
           .addPropertyNode("confirmPassword")      // attach the error to this field
           .addConstraintViolation();
        return false;
    }
}

@PasswordsMatch
public record RegisterRequest(@NotBlank String username,
                              @StrongPassword String password,
                              String confirmPassword) {}
```

Without the `addPropertyNode(...)` call, the error is a **global (object) error**, not a field error - so it shows in `getGlobalErrors()`, not `getFieldErrors()`. Many handlers forget this and silently drop it.

#### A validator that uses a Spring bean (DB uniqueness)

Spring creates validators through its own factory, so they can be injected:

```java
@Target({ElementType.FIELD, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = UniqueEmailValidator.class)
public @interface UniqueEmail {
    String message() default "Email already registered";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}

public class UniqueEmailValidator implements ConstraintValidator<UniqueEmail, String> {
    private final UserRepository users;

    public UniqueEmailValidator(UserRepository users) {   // injected by Spring
        this.users = users;
    }

    @Override
    public boolean isValid(String email, ConstraintValidatorContext ctx) {
        return email == null || !users.existsByEmail(email);
    }
}
```

Handy, but this is only a *friendly early check*. Two requests can pass it at the same moment; the real guarantee must be a `UNIQUE` constraint in the database (see the edge case below).

### Messages and i18n

Every constraint has a `message`. You can write text directly, or a `{key}` that is looked up in a bundle:

```java
@Size(min = 3, max = 20, message = "{user.name.size}")
String username;
```

```properties title="src/main/resources/messages.properties"
user.name.size=Username must be between {min} and {max} characters
```

- `{min}` / `{max}` are filled from the annotation's own attributes. `${validatedValue}` inserts the rejected value (an EL expression).
- The Bean Validation standard looks in `ValidationMessages.properties`. Spring Boot also plugs your normal `messages.properties` into the validator, so one file can serve both. Add `messages_fr.properties` etc. and the message follows the request's `Locale` (`Accept-Language`).
- Default built-in messages (like "must not be blank") are already translated by Hibernate Validator for many languages.

### Where else does validation run?

**In the service layer.** The web layer isn't the only entrance (messages queues, scheduled jobs, other services). Put `@Validated` on a service and constraints on its method parameters:

```java
@Service
@Validated
class TransferService {
    void transfer(@NotNull @Valid TransferCommand cmd) { ... }
}
```

**On JPA entities.** If Bean Validation is on the classpath, Hibernate validates entities on `persist`/`update` (the `PrePersist`/`PreUpdate` lifecycle events). A violation throws `jakarta.validation.ConstraintViolationException` - but inside a transaction it often surfaces wrapped, for example as a `TransactionSystemException` with the `ConstraintViolationException` as the root cause, at commit time. Treat entity validation as a **safety net**, not your main error-reporting path.

**On configuration.** Put `@Validated` on a `@ConfigurationProperties` class and add constraints; a bad `application.yml` makes the app fail at startup (with a clear "Binding to target ... failed" report), which is exactly what you want:

```java
@ConfigurationProperties(prefix = "mail")
@Validated
public record MailProperties(@NotBlank String host, @Min(1) @Max(65535) int port) {}
```

## Edge cases & gotchas

### `@NotNull` vs `@NotEmpty` vs `@NotBlank`

| Value | `@NotNull` | `@NotEmpty` | `@NotBlank` |
|---|---|---|---|
| `null` | fails | fails | fails |
| `""` | passes | fails | fails |
| `"   "` (spaces) | passes | passes | fails |
| `"abc"` | passes | passes | passes |
| `List.of()` | passes | fails | not allowed on lists |
| `List.of("")` | passes | passes (list not empty) | not allowed on lists |

:::tip
For user-typed text, `@NotBlank` is nearly always what you want. Use `@NotEmpty` for collections and `@NotNull` for everything else (numbers, dates, objects). `@NotBlank` on a non-`String` throws `UnexpectedTypeException`.
:::

### Most constraints treat `null` as valid

```java
public record Dto(@Size(min = 3) String name, @Email String email, @Pattern(regexp = "\\d+") String code) {}
// new Dto(null, null, null)  -> ZERO violations
```

The spec says: *a constraint that isn't about presence considers `null` valid.* Otherwise you could not have optional-but-validated fields (an optional phone number that must be a phone number *if given*).

:::edge Surprise: `@Size(min = 3)` accepts `null`
If the field is required, always combine: `@NotBlank @Size(min = 3)`. The same goes for `@Email`, `@Pattern`, `@Min`, `@Past`, and friends.
:::

### Missing `@Valid` means silent "no validation"

```java
@PostMapping
User create(@RequestBody CreateUserRequest req) { ... }  // ❌ constraints are ignored!
```

Nothing fails, nothing warns. The annotations on the DTO are just decoration until something triggers the inspector. When "validation doesn't work", check this first.

### Nested objects need `@Valid` too

```java
record Order(@NotBlank String id, Address address) {}   // ❌ Address's rules never run
record Order(@NotBlank String id, @Valid Address address) {}   // ✅
```

The same applies to elements: `List<Item>` does not validate the items; `List<@Valid Item>` does. And `@Valid` on a nested field that is `null` is fine (it is skipped) - add `@NotNull` if it is required.

### `@Valid` on `@RequestParam` does nothing

`@Valid` means "cascade into this object's fields". A `String q` has no fields. You need the constraint (`@Size`) **and** either class-level `@Validated` or Spring 6.1's built-in method validation. Without them, `@RequestParam @Size(min = 2) String q` is silently unchecked on older Spring versions.

### Primitives can't be `null`

```java
record Req(@NotNull int age) {}      // useless
```

If the JSON omits `age`, Jackson leaves the primitive at `0`. `@NotNull` sees `0`, which is not null, so it passes - and `@Min(18)` would say "too small" instead of "required". Use the wrapper `Integer` when you need to distinguish "missing" from "zero".

### Validation happens *after* deserialization

If the JSON can't become your object, validation never runs:

```json
{ "name": "Ann", "age": "abc" }
```

Jackson fails first with `HttpMessageNotReadableException` (message like *JSON parse error: Cannot deserialize value of type `java.lang.Integer` from String "abc"*). That is a different exception from `MethodArgumentNotValidException`, so you need a handler for it as well. A client can therefore get a type error first, fix it, and *then* see the validation errors.

### `@Validated` on a class is proxy-based - self-invocation skips it

```java
@Service @Validated
class Svc {
    void a() { b(null); }                 // ❌ direct call, no proxy, no validation
    void b(@NotNull String s) { ... }
}
```

Class-level `@Validated` works through an AOP proxy (same mechanism as `@Transactional`; see the AOP topic). Calling `this.b(...)` from inside the class bypasses the proxy, so the constraint is ignored. `private`/`final` methods and classes have the same problem.

### Wrong constraint on the wrong type

```java
record Bad(@Min(1) String qty, @Size(min = 1) Integer count) {}
```

```output
jakarta.validation.UnexpectedTypeException: HV000030: No validator could be found
for constraint 'jakarta.validation.constraints.Min' validating type
'java.lang.String'. Check configuration for 'qty'
```

`@Size` on a number (or `@Min` on a `String`) is invalid. Note this error appears at **validation time** (when a request arrives), not at startup, so you only see it in a test or in production if you don't exercise the endpoint. Write at least one test per DTO.

### `@Email` is very permissive

`a@b` passes `@Email`: the default pattern doesn't require a dot or a top-level domain. If you need stricter, add a regex:

```java
@Email(regexp = "^[\\w.+-]+@[\\w-]+\\.[\\w.-]+$")
```

Even then, the only real proof an email works is sending a message to it.

### `@Pattern` anchors are implicit

`@Pattern(regexp = "\\d{4}")` uses `matches()`, which must match the **whole** string. `"12345"` fails; `"abc1234"` fails. You do **not** need `^...$`, and you cannot get "contains" behaviour without `.*\\d{4}.*`. Also beware catastrophic regexes (`(a+)+`) - user input plus a bad regex is a ReDoS attack.

### `BindingResult` must immediately follow the validated parameter

```java
@PostMapping
String save(@Valid @ModelAttribute Form f, Model model, BindingResult br) { ... }  // ❌
```

This fails with an error like `An Errors/BindingResult argument is expected to be declared immediately after the model attribute, the @RequestBody or the @RequestPart arguments to which they apply`. Put `BindingResult` right after the `@Valid` parameter. If you add it, you also take responsibility for checking `hasErrors()` - nothing is thrown any more.

### The default group trap

Constraints without `groups` belong to the **`Default`** group. If you call `@Validated(OnCreate.class)`, *only* constraints in `OnCreate` run - your plain `@NotBlank name` is skipped:

```java
interface OnCreate {}                 // ❌ default-group constraints are NOT checked
interface OnCreate extends Default {} // ✅ includes Default (jakarta.validation.groups.Default)
```

For ordered checks ("cheap checks first, DB checks only if those pass") use `@GroupSequence`.

### Time zones with `@Future` / `@Past`

`@Future` on a `LocalDateTime` compares to "now" using the JVM's default time zone and clock. A client in another zone, or a server set to UTC, gives off-by-hours surprises around the boundary. Prefer `Instant`, `OffsetDateTime` or `ZonedDateTime` for absolute moments, and `LocalDate` when the rule is really about a day.

### Message interpolation can be an injection hole

```java
// ❌ bad: user input becomes part of the message TEMPLATE
ctx.buildConstraintViolationWithTemplate("Unknown country: " + userValue)
   .addConstraintViolation();
```

Templates are processed for `{...}` and `${...}` expressions. If `userValue` contains `${...}`, an attacker can evaluate Expression Language inside your server (this was a real class of vulnerability in several projects). Never concatenate user data into templates. Use a fixed template with a parameter (`HibernateConstraintValidatorContext#addMessageParameter`) or escape the value first.

### Records work, but watch getters

Constraints on record components are applied correctly (they propagate to the field/accessor/constructor parameter as the annotation's `@Target` allows). Custom annotations need `ElementType.RECORD_COMPONENT` or `FIELD`/`PARAMETER` in `@Target`.

`@AssertTrue` on a method named `isXxx()` makes `xxx` a **bean property**, and its error is reported under that name:

```java
@AssertTrue(message = "Start must be before end")
boolean isDateRangeValid() { return start == null || end == null || start.isBefore(end); }
// error field name: "dateRangeValid"
```

Jackson may also try to serialise that getter - add `@JsonIgnore` on it.

### Violations are not ordered, and they can be many

The set of violations has no guaranteed order, and one field with `@NotBlank @Size @Pattern` can produce three errors at once. If your API test compares JSON strings, sort the errors (use a `TreeMap` as above) or you'll get flaky tests. If you would rather stop at the first problem per request, enable Hibernate's fail-fast mode (`Validation.byProvider(HibernateValidator.class).configure().failFast(true)` or the `hibernate.validator.fail_fast` property on a custom `LocalValidatorFactoryBean`). Most APIs prefer the opposite: report **all** problems at once so the user fixes them in one go.

### Uniqueness checks race

The `@UniqueEmail` validator checks, then the service inserts. Two simultaneous requests can both pass the check. Always back it with a database `UNIQUE` constraint and translate `DataIntegrityViolationException` into a 409 Conflict.

### Validation is not sanitisation

`@NotBlank` doesn't stop `<script>` in a name, and `@Size(max = 50)` is measured in UTF-16 characters, not bytes (an emoji counts as 2). Validation says "is this shape acceptable?". Escaping output and using parameterised queries is still your job.

## Recap

- Bean Validation is a spec (`jakarta.validation`); Hibernate Validator implements it; `spring-boot-starter-validation` brings it in (not part of the web starter).
- Declare rules with annotations on DTOs; nothing runs until `@Valid`/`@Validated` (or JPA) triggers it.
- Use `@NotBlank` for text, `@NotEmpty` for collections, `@NotNull` for the rest; most other constraints **ignore `null`**.
- Nested objects and collection elements need `@Valid` (`List<@Valid Item>`); path/query params need constraints plus `@Validated` (or Spring 6.1 built-in method validation).
- Handle `MethodArgumentNotValidException`, `ConstraintViolationException` and `HandlerMethodValidationException` in one `@RestControllerAdvice` for a consistent 400.
- Custom constraints = annotation (`message`, `groups`, `payload`) + `ConstraintValidator`; validators can inject Spring beans, but DB uniqueness still needs a real `UNIQUE` index.
- Constraints without a group are in `Default`; type errors from Jackson come before validation errors.

## Check yourself

:::qa What happens when this DTO is posted as `{}` and why?
```java
record Req(@Size(min = 3) String name, @Min(18) Integer age) {}
```
Nothing fails - zero violations (assuming `@Valid` is present). `@Size` and `@Min` treat `null` as valid. Add `@NotBlank` and `@NotNull` to make the fields required.
:::

:::qa Your `@PathVariable @Positive Long id` is never validated. Name three possible reasons.
(1) No class-level `@Validated` on an older Spring version and not using 6.1+ built-in validation; (2) the call happens via `this.method()` so the AOP proxy is skipped; (3) the method is `private`/`final`, or the class is not a Spring-managed bean. Also check that `spring-boot-starter-validation` is on the classpath.
:::

:::qa A client sends `"age": "abc"` for an `Integer age` with `@Min(18)`. Which exception do you get?
`HttpMessageNotReadableException` from Jackson, **not** `MethodArgumentNotValidException`. Deserialization fails before validation can run, so you need a handler for both.
:::

:::qa Why does `@Validated(OnCreate.class)` skip your plain `@NotBlank name`?
Constraints with no `groups` belong to the `Default` group, and only the `OnCreate` group is being validated. Make `OnCreate extends Default`, or list both groups.
:::

:::qa What is the difference between `HandlerMethodValidationException` and `ConstraintViolationException`?
`ConstraintViolationException` comes from the AOP method-validation proxy (class-level `@Validated`). `HandlerMethodValidationException` (Spring 6.1+) comes from MVC's built-in method validation when the controller has constraints on parameters but no class-level `@Validated`. Both should be mapped to 400 by your advice.
:::
