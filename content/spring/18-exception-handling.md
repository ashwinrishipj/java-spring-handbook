---
title: Exception Handling
summary: Turn exceptions into clean, consistent HTTP errors with @RestControllerAdvice, ProblemDetail and a small exception hierarchy - without leaking secrets.
level: intermediate
---

## Why do we need this?

Picture a restaurant where, whenever the kitchen catches fire, the waiter walks out and reads the fire report aloud to the customers: "Gas line 4 failed, see the engineer's notes, the manager's home phone is...". Scary, confusing, and a security problem.

That is what an API does when exceptions are not handled. A bug deep in your service becomes this for the client:

```json
{
  "timestamp": "2025-03-01T10:15:30.123+00:00",
  "status": 500,
  "error": "Internal Server Error",
  "trace": "org.hibernate.exception.ConstraintViolationException: could not execute statement\n  at com.acme.shop.OrderRepository ... jdbc:postgresql://db-prod-3:5432/orders ..."
}
```

(That `trace` field only appears if somebody turned `server.error.include-stacktrace` on. It does happen.)

The "do it by hand" alternative is a `try/catch` in every controller method:

```java
@GetMapping("/{id}")
ResponseEntity<?> one(@PathVariable Long id) {
    try {
        return ResponseEntity.ok(service.find(id));
    } catch (NotFoundException e) {                       // ❌ repeated in every method
        return ResponseEntity.status(404).body(Map.of("msg", e.getMessage()));
    } catch (Exception e) {
        return ResponseEntity.status(500).body(Map.of("error", "oops"));  // different shape!
    }
}
```

Every developer invents their own error shape, and clients (mobile apps, front ends) have to guess. Spring lets you **throw a meaningful exception from anywhere** and translate it into the right HTTP response **in one central place**.

:::why
Exception handling separates "something went wrong" (a throw, deep in your code) from "what does the client see" (one central, consistent, safe translation into an HTTP error).
:::

## The idea in plain words

Think of a hospital's emergency desk. Doctors (your services) don't phone the patient's family themselves when something goes wrong. They raise an alarm ("cardiac arrest!"), and the **emergency desk** decides who to call, what to say, and in what format. The doctors only need to name the problem accurately.

In Spring:

- Your service code **throws** specific exceptions: `OrderNotFoundException`, `InsufficientStockException`.
- Spring catches them on the way out of the controller and asks a chain of **exception resolvers**: "who knows how to turn this into a response?"
- The first one that says yes wins. Your `@ExceptionHandler` methods (usually collected in one `@RestControllerAdvice` class) are the most important resolver.
- If nobody handles it, the servlet container forwards to `/error`, handled by Boot's `BasicErrorController`, which produces the default JSON.

```text
Controller / Service throws
        |
        v
 ExceptionHandlerExceptionResolver   <- your @ExceptionHandler / @ControllerAdvice
        |  (no match)
        v
 ResponseStatusExceptionResolver     <- @ResponseStatus, ResponseStatusException
        |  (no match)
        v
 DefaultHandlerExceptionResolver     <- Spring's own 400/404/405/415 mappings
        |  (no match)
        v
 container -> /error -> BasicErrorController (default JSON, status 500)
```

## How it works

### Spring's default behaviour

With no code from you, Boot registers `BasicErrorController` at `/error`. For JSON clients the body looks like this:

```json
{
  "timestamp": "2025-03-01T10:15:30.123+00:00",
  "status": 404,
  "error": "Not Found",
  "path": "/users/99"
}
```

Notice there is **no `message`**. Since Boot 2.3 the details are hidden by default, on purpose. Properties to control that:

| Property | Values | Default |
|---|---|---|
| `server.error.include-message` | `never`, `always`, `on_param` | `never` |
| `server.error.include-stacktrace` | `never`, `always`, `on_param` | `never` |
| `server.error.include-binding-errors` | `never`, `always`, `on_param` | `never` |
| `server.error.include-exception` | `true`/`false` | `false` |
| `server.error.path` | URL | `/error` |

`on_param` means "only when the request has `?message=true` / `?trace=true`" - handy locally, never in production. Browsers (Accept `text/html`) get the "Whitelabel Error Page" instead.

### `@ExceptionHandler` inside a controller

```java
@RestController
class UserController {

    @GetMapping("/users/{id}")
    User one(@PathVariable Long id) {
        return repo.findById(id).orElseThrow(() -> new UserNotFoundException(id));
    }

    @ExceptionHandler(UserNotFoundException.class)     // only for THIS controller
    ResponseEntity<Map<String, String>> notFound(UserNotFoundException ex) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                             .body(Map.of("message", ex.getMessage()));
    }
}
```

Handy for one-off cases. For anything shared, go global.

### `@RestControllerAdvice`: one place for the whole app

`@RestControllerAdvice` = `@ControllerAdvice` + `@ResponseBody`. Its `@ExceptionHandler` methods apply to **every controller**:

```java
@RestControllerAdvice
class GlobalExceptionHandler {

    @ExceptionHandler(UserNotFoundException.class)
    ResponseEntity<ApiError> notFound(UserNotFoundException ex, HttpServletRequest req) {
        return ResponseEntity.status(404)
            .body(ApiError.of(404, "USER_NOT_FOUND", ex.getMessage(), req.getRequestURI()));
    }
}
```

You can narrow the scope:

```java
@RestControllerAdvice(basePackages = "com.acme.api.v2")        // by package
@RestControllerAdvice(assignableTypes = {OrderController.class}) // by class
@RestControllerAdvice(annotations = RestController.class)       // by annotation
```

### Handler method signatures

An `@ExceptionHandler` method is flexible. It may take (in any order):

- the exception (or a supertype), `WebRequest`, `HttpServletRequest`/`HttpServletResponse`, `Locale`, `Principal`, `HandlerMethod` (the controller method that failed).

And it may return:

| Return type | Effect |
|---|---|
| `ResponseEntity<T>` | full control: status, headers, body |
| `ProblemDetail` | RFC 9457 JSON (`application/problem+json`) |
| any object (with `@ResponseBody`/`@RestControllerAdvice`) | serialised as the body, status 200 unless `@ResponseStatus` |
| `String` / `ModelAndView` | a view name (HTML apps) |
| `void` + `@ResponseStatus` | just a status |

One handler can list several exceptions: `@ExceptionHandler({A.class, B.class})`. If you omit the value, the parameter's type is used.

### `@ResponseStatus` on an exception

Quickest way to attach a status to your own exception:

```java
@ResponseStatus(HttpStatus.NOT_FOUND)
public class UserNotFoundException extends RuntimeException {
    public UserNotFoundException(Long id) { super("User " + id + " not found"); }
}
```

Throwing it now yields a 404. It is short, but it hard-wires HTTP into a domain class and gives you the *default* error JSON, not your custom format. Fine for tiny apps.

### `ResponseStatusException`: throw a status without a new class

```java
return repo.findById(id)
    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
```

Quick and local. The `reason` appears in the body only if `include-message` allows it (or if you enable ProblemDetail). Use it for prototypes; use your own exception types for real services.

### ProblemDetail (RFC 7807 / 9457)

Spring 6 has first-class support for the standard "problem details" format, so you don't invent your own JSON. Media type: `application/problem+json`.

```json
{
  "type": "https://api.acme.com/problems/out-of-stock",
  "title": "Out of stock",
  "status": 409,
  "detail": "Item SKU-42 has only 3 units left",
  "instance": "/orders/17"
}
```

Use it in a handler:

```java
@ExceptionHandler(OutOfStockException.class)
ProblemDetail outOfStock(OutOfStockException ex) {
    ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
    pd.setTitle("Out of stock");
    pd.setType(URI.create("https://api.acme.com/problems/out-of-stock"));
    pd.setProperty("sku", ex.getSku());          // custom extension field
    return pd;
}
```

Or throw it from anywhere via `ErrorResponseException` (a RuntimeException that *is* an `ErrorResponse`):

```java
ProblemDetail pd = ProblemDetail.forStatus(HttpStatus.CONFLICT);
pd.setDetail("Already exists");
throw new ErrorResponseException(HttpStatus.CONFLICT, pd, null);
```

To make **all of Spring's own exceptions** (405, 415, validation, missing params...) come out as ProblemDetail, add one line:

```properties title="application.properties"
spring.mvc.problemdetails.enabled=true
```

That registers a built-in advice based on **`ResponseEntityExceptionHandler`**, an abstract base class that knows how to handle roughly 20 standard Spring MVC exceptions. You can also extend it yourself, and add your own handlers.

### A custom exception hierarchy

Define *what went wrong in business terms*, and map each to a status once:

```java title="AppException.java"
public abstract class AppException extends RuntimeException {
    private final HttpStatus status;
    private final String code;                       // stable, machine-readable

    protected AppException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
    public HttpStatus status() { return status; }
    public String code() { return code; }
}

public class NotFoundException extends AppException {
    public NotFoundException(String what, Object id) {
        super(HttpStatus.NOT_FOUND, "NOT_FOUND", what + " " + id + " not found");
    }
}
public class ConflictException extends AppException {
    public ConflictException(String message) {
        super(HttpStatus.CONFLICT, "CONFLICT", message);
    }
}
public class BusinessRuleException extends AppException {
    public BusinessRuleException(String code, String message) {
        super(HttpStatus.UNPROCESSABLE_ENTITY, code, message);
    }
}
```

Your service stays HTTP-free in spirit: `throw new NotFoundException("User", id)`. One handler maps all of them.

### A complete, consistent error response

```java title="ApiError.java"
public record ApiError(
    Instant timestamp,
    int status,
    String error,                 // "Not Found"
    String code,                  // "USER_NOT_FOUND" - clients switch on this
    String message,
    String path,
    String traceId,
    List<FieldIssue> fieldErrors  // null/empty if not applicable
) {
    public record FieldIssue(String field, String message) {}

    public static ApiError of(HttpStatus s, String code, String msg, String path,
                              List<FieldIssue> issues) {
        return new ApiError(Instant.now(), s.value(), s.getReasonPhrase(), code, msg,
                            path, MDC.get("traceId"), issues);
    }
}
```

`MDC.get("traceId")` is filled for you when Micrometer Tracing is on the classpath (Boot 3), or by your own correlation filter (see the *Filters, Interceptors and CORS* topic). Putting it in the error lets support staff say "give me the traceId from the error" and find the exact log lines.

```java title="GlobalExceptionHandler.java"
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    // 1. our own exceptions
    @ExceptionHandler(AppException.class)
    ResponseEntity<ApiError> app(AppException ex, HttpServletRequest req) {
        log.info("{} {} -> {} {}", req.getMethod(), req.getRequestURI(), ex.code(), ex.getMessage());
        return ResponseEntity.status(ex.status()).body(
            ApiError.of(ex.status(), ex.code(), ex.getMessage(), req.getRequestURI(), null));
    }

    // 2. @Valid @RequestBody failures
    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers,
            HttpStatusCode status, WebRequest request) {
        List<ApiError.FieldIssue> issues = ex.getBindingResult().getFieldErrors().stream()
            .map(fe -> new ApiError.FieldIssue(fe.getField(), fe.getDefaultMessage()))
            .toList();
        String path = ((ServletWebRequest) request).getRequest().getRequestURI();
        return ResponseEntity.badRequest().body(
            ApiError.of(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED",
                        "Request validation failed", path, issues));
    }

    // 3. @Validated on @PathVariable/@RequestParam (AOP style)
    @ExceptionHandler(ConstraintViolationException.class)
    ResponseEntity<ApiError> constraint(ConstraintViolationException ex, HttpServletRequest req) {
        List<ApiError.FieldIssue> issues = ex.getConstraintViolations().stream()
            .map(v -> new ApiError.FieldIssue(v.getPropertyPath().toString(), v.getMessage()))
            .toList();
        return ResponseEntity.badRequest().body(
            ApiError.of(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED",
                        "Request validation failed", req.getRequestURI(), issues));
    }

    // 4. wrong type in URL: /users/abc where id is Long
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ApiError> typeMismatch(MethodArgumentTypeMismatchException ex,
                                          HttpServletRequest req) {
        String msg = "Parameter '" + ex.getName() + "' has an invalid value";
        return ResponseEntity.badRequest().body(
            ApiError.of(HttpStatus.BAD_REQUEST, "INVALID_PARAMETER", msg, req.getRequestURI(), null));
    }

    // 5. the safety net - LAST resort, never leak details
    @ExceptionHandler(Exception.class)
    ResponseEntity<ApiError> unexpected(Exception ex, HttpServletRequest req) {
        log.error("Unhandled exception on {} {}", req.getMethod(), req.getRequestURI(), ex);
        return ResponseEntity.status(500).body(
            ApiError.of(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
                        "Something went wrong. Quote the traceId to support.",
                        req.getRequestURI(), null));
    }
}
```

Why extend `ResponseEntityExceptionHandler`? Because it already maps `HttpRequestMethodNotSupportedException` (405), `HttpMediaTypeNotSupportedException` (415), `MissingServletRequestParameterException` (400), `HttpMessageNotReadableException` (400), `NoResourceFoundException` (404) and more to the right statuses. Without it, your catch-all in step 5 would swallow them and turn them into 500 (see the edge case below). Override `handleExceptionInternal` to give *those* the same `ApiError` body, so every response has one shape.

### Which exceptions to expect from Spring itself

| Exception | Status | When |
|---|---|---|
| `MethodArgumentNotValidException` | 400 | `@Valid @RequestBody` failed |
| `HandlerMethodValidationException` | 400 | Spring 6.1 method validation (params) |
| `ConstraintViolationException` | 500 by default | class-level `@Validated`; **you** must map to 400 |
| `HttpMessageNotReadableException` | 400 | malformed JSON, wrong type, empty body |
| `MethodArgumentTypeMismatchException` | 400 | `/users/abc` for a `Long` |
| `MissingServletRequestParameterException` | 400 | required `@RequestParam` absent |
| `HttpRequestMethodNotSupportedException` | 405 | POST to a GET-only URL |
| `HttpMediaTypeNotSupportedException` | 415 | wrong `Content-Type` |
| `HttpMediaTypeNotAcceptableException` | 406 | cannot produce what `Accept` asks for |
| `NoResourceFoundException` | 404 | unknown URL (Boot 3.2+/Spring 6.1+) |
| `NoHandlerFoundException` | 404 | only if `spring.mvc.throw-exception-if-no-handler-found=true` and resource handling off |

### Logging rules of thumb

- **5xx** (our fault): log at `ERROR` **with the stack trace**, once, in the handler.
- **4xx** (client's fault): log at `INFO`/`WARN`, **without** stack trace - one line. A bot hammering a bad URL should not fill your disk.
- Never log *and* rethrow at every layer; you get the same trace ten times.

### Security exceptions are a different world

`401 Unauthorized` and `403 Forbidden` from Spring Security are produced inside the **filter chain**, before the request reaches the controller, so `@ControllerAdvice` never sees them. You customise those with an `AuthenticationEntryPoint` (401) and an `AccessDeniedHandler` (403). We cover them in the Security topic.

### Testing your handlers

```java
@WebMvcTest(UserController.class)        // @ControllerAdvice beans are included
class UserControllerErrorTest {

    @Autowired MockMvc mvc;
    @MockBean UserService service;

    @Test
    void unknownUserGives404WithOurShape() throws Exception {
        given(service.find(99L)).willThrow(new NotFoundException("User", 99L));

        mvc.perform(get("/users/99"))
           .andExpect(status().isNotFound())
           .andExpect(jsonPath("$.code").value("NOT_FOUND"))
           .andExpect(jsonPath("$.path").value("/users/99"));
    }
}
```

## Edge cases & gotchas

### Specificity: the most specific handler wins

```java
@ExceptionHandler(RuntimeException.class)        ResponseEntity<?> a(RuntimeException e) {...}
@ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> b(IllegalArgumentException e) {...}
```

Throwing `IllegalArgumentException` calls `b`: Spring picks the handler whose declared type is *closest* in the class hierarchy. Inside **one** class two handlers at the same distance for the same exception cause `IllegalStateException: Ambiguous @ExceptionHandler method mapped for [...]`.

With **several advice classes**, the advice with the highest priority is asked first, and the first advice that has *any* matching handler wins - even a very generic one. So a generic `Exception` handler in a high-priority advice can shadow specific handlers in a lower one. Order them with `@Order` (lower number = higher priority), and keep the catch-all in the lowest-priority advice:

```java
@RestControllerAdvice @Order(Ordered.HIGHEST_PRECEDENCE)       class SpecificAdvice {...}
@RestControllerAdvice @Order(Ordered.LOWEST_PRECEDENCE)        class CatchAllAdvice {...}
```

### A catch-all `Exception` handler can break Spring's own status codes

```java
@RestControllerAdvice
class Bad {
    @ExceptionHandler(Exception.class)               // ❌ also matches Spring's own exceptions
    ResponseEntity<String> any(Exception e) { return ResponseEntity.status(500).body("oops"); }
}
```

A `POST` to a `GET`-only URL should answer `405`, but `ExceptionHandlerExceptionResolver` (yours) runs *before* `DefaultHandlerExceptionResolver` (Spring's mapping), so your handler grabs `HttpRequestMethodNotSupportedException` and answers 500. Same story for 404, 415 and missing parameters. The same trap bites security: an `AccessDeniedException` thrown by `@PreAuthorize` inside a controller will be swallowed and become 500 instead of 403.

:::edge Fix
Extend `ResponseEntityExceptionHandler` (it handles Spring's own exceptions with the right status), and/or add explicit handlers that rethrow or map `AccessDeniedException` to 403.
:::

### Exceptions thrown in filters never reach `@ControllerAdvice`

Advice is part of **Spring MVC**, which starts inside the `DispatcherServlet`. A servlet `Filter` runs before it. If a filter throws (say a JWT parsing filter), the container handles it: you get the default `/error` response, not your `ApiError`.

Options: handle it inside the filter and write the response yourself; or hand the exception to MVC's resolvers:

```java
@Component
class MyFilter extends OncePerRequestFilter {
    private final HandlerExceptionResolver resolver;
    MyFilter(@Qualifier("handlerExceptionResolver") HandlerExceptionResolver resolver) {
        this.resolver = resolver;
    }
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res,
                                    FilterChain chain) throws IOException, ServletException {
        try {
            chain.doFilter(req, res);
        } catch (AppException ex) {
            resolver.resolveException(req, res, null, ex);   // routes to your @ExceptionHandler
        }
    }
}
```

### Never send `e.getMessage()` of unknown exceptions

```java
// ❌ bad: leaks internals
return ResponseEntity.status(500).body(ex.getMessage());
```

For a database failure this might be `could not execute statement [Duplicate entry 'bob@x.com' for key 'users.UK_email'] [insert into users (email, ...)`. That reveals table names, SQL, sometimes class paths. **Rule:** messages of *your own* exceptions (you wrote them for users) can be shown; for everything else send a generic message plus a traceId, and log the real thing.

### `@Transactional` rollback vs handler order

```java
@Transactional
public void pay() throws IOException {
    repo.save(...);
    throw new IOException("disk");     // checked exception
}
```

By default Spring rolls back only on **unchecked** exceptions (`RuntimeException`, `Error`). The checked `IOException` above **commits** the save. To roll back, use `@Transactional(rollbackFor = Exception.class)`. And the order of events is: exception leaves the service -> the transaction proxy commits/rolls back -> *then* the exception reaches your handler. So by the time your handler builds the response, the DB work is already settled; the handler cannot "undo" anything. See the Transactions topic.

### Wrapped exceptions hide the real cause

Jackson errors arrive as `HttpMessageNotReadableException` whose *cause* has the useful details:

```java
@Override
protected ResponseEntity<Object> handleHttpMessageNotReadable(
        HttpMessageNotReadableException ex, HttpHeaders headers,
        HttpStatusCode status, WebRequest request) {
    String msg = "Malformed request body";
    if (ex.getCause() instanceof InvalidFormatException ife) {   // com.fasterxml.jackson.databind.exc
        String field = ife.getPath().isEmpty() ? "?" : ife.getPath().get(0).getFieldName();
        msg = "Invalid value '" + ife.getValue() + "' for field '" + field + "'";
    }
    return ResponseEntity.badRequest().body(
        ApiError.of(HttpStatus.BAD_REQUEST, "MALFORMED_BODY", msg,
                    ((ServletWebRequest) request).getRequest().getRequestURI(), null));
}
```

A bad enum value (`"status": "FOO"`) or a bad date (`"2025-13-45"`) both land in `InvalidFormatException`. Don't echo the raw Jackson message to clients - it exposes your class names (`Cannot deserialize value of type com.acme.Status`).

Also note: in Spring 6 the old `NestedServletException` is gone. Exceptions escaping the controller are wrapped in a plain `jakarta.servlet.ServletException` ("Request processing failed: ...") only if *nobody* handled them, and your handler receives the original exception.

### `@ControllerAdvice` is MVC-only and thread-bound

It does not apply to Actuator endpoints (they have their own handler mapping), to code running on other threads, or to `@Async` methods. For a `void @Async` method, exceptions go to an `AsyncUncaughtExceptionHandler` (configured through `AsyncConfigurer`); with `CompletableFuture`, the exception lives inside the future and is yours to handle with `exceptionally`/`handle`.

### The response may already be committed

If an exception happens *while streaming* a large response (`StreamingResponseBody`, SSE, a file download), status and headers have been sent. You cannot change them to 500 any more; the best you get is a broken body and a log line like *"Unable to handle the Spring Security Exception because the response is already committed"* or a truncated download. Validate and fail **before** you start writing.

### Error responses can fail on `Accept`

A client sends `Accept: application/xml`; your handler returns an `ApiError` and Jackson only writes JSON. Spring cannot find a converter, the error handling itself throws `HttpMediaTypeNotAcceptableException`, and the client sees an empty 406. Fix: set the content type explicitly on the error response, which bypasses negotiation:

```java
return ResponseEntity.status(404)
    .contentType(MediaType.APPLICATION_JSON)       // or APPLICATION_PROBLEM_JSON
    .body(apiError);
```

### Unknown URLs: 404 changed in Boot 3.2

Before Spring 6.1, an unknown URL went to the static resource handler, which quietly returned 404 through `/error`; your advice never saw it. From Spring 6.1/Boot 3.2 the resource handler throws `NoResourceFoundException`, which your advice (and `ResponseEntityExceptionHandler`) *can* handle. If your catch-all handler logs `ERROR` for it, bots scanning `/wp-login.php` will flood your logs - map it to a quiet 404.

### `ResponseStatusException` and `@ResponseStatus` bypass your format

If you have no advice handling them, they go through `ResponseStatusExceptionResolver` -> `sendError` -> `/error`, so clients get the *default* JSON, not your `ApiError`. Extending `ResponseEntityExceptionHandler` (which handles `ErrorResponse`, a supertype of `ResponseStatusException`) or enabling ProblemDetail makes them consistent.

### MockMvc doesn't show the `/error` page

In `@WebMvcTest`/MockMvc tests, an unhandled exception gives you the status but **no default error body**, because MockMvc does not do the container's error forward. A test passing in MockMvc doesn't prove the real body is what you think; use `@SpringBootTest(webEnvironment = RANDOM_PORT)` with `TestRestTemplate` for a true end-to-end check.

### Error codes: do not make clients parse sentences

`"message": "User 5 not found"` is for humans and may change or be translated. Give clients a stable `code` (`USER_NOT_FOUND`) to branch on. For i18n, resolve the human message from a `MessageSource` using the request `Locale` (Spring's built-in ProblemDetail support also looks messages up by codes like `problemDetail.title.<exception class name>`).

## Recap

- Throw meaningful exceptions from services; translate them into HTTP in **one** `@RestControllerAdvice`.
- Design a small hierarchy (`NotFoundException`, `ConflictException`, `BusinessRuleException`) carrying a status and a stable error `code`.
- Use one consistent response shape: `ApiError`, or standard `ProblemDetail` (`spring.mvc.problemdetails.enabled=true`).
- Extend `ResponseEntityExceptionHandler` so a catch-all `Exception` handler does not hijack Spring's own 404/405/415/400.
- Never expose `getMessage()` of unknown exceptions or stack traces; log them (5xx with trace, 4xx short) and return a `traceId`.
- Filter exceptions and 401/403 from Spring Security do not reach advice; use `/error`, `HandlerExceptionResolver`, `AuthenticationEntryPoint`, `AccessDeniedHandler`.
- Handlers run after the transaction has rolled back; checked exceptions don't roll back by default.

## Check yourself

:::qa Your catch-all `@ExceptionHandler(Exception.class)` makes every wrong-method request return 500 instead of 405. Why, and what is the fix?
`ExceptionHandlerExceptionResolver` (your advice) runs before `DefaultHandlerExceptionResolver`, so the catch-all grabs `HttpRequestMethodNotSupportedException`. Extend `ResponseEntityExceptionHandler` so Spring's own exceptions keep their statuses, or add explicit handlers for them.
:::

:::qa A servlet filter throws `AppException`. Does your `@RestControllerAdvice` handle it?
No. Filters run before the `DispatcherServlet`, and advice is an MVC feature. The container handles the exception and forwards to `/error`. Catch it in the filter and write the response, or delegate to the `handlerExceptionResolver` bean.
:::

:::qa A service method annotated `@Transactional` throws a checked `IOException` after saving an entity. Is the save rolled back?
No. By default only `RuntimeException` and `Error` trigger rollback. Use `rollbackFor = Exception.class` (or throw an unchecked exception).
:::

:::qa Why is returning `ex.getMessage()` for an unexpected exception risky?
It can leak SQL statements, table/column names, class names, hostnames or file paths. Return a generic message with a traceId and log the details server-side.
:::

:::qa Two advice classes both handle `RuntimeException` (one `@Order(1)`, one `@Order(2)`). Which handler runs?
The one in the higher-priority advice (`@Order(1)`) - the first advice with a matching handler wins, regardless of how specific the other advice's handler might be.
:::
