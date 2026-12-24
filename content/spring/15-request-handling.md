---
title: Request Handling
summary: Read path variables, query params, headers, cookies, forms and JSON bodies, and know exactly what happens when a value is missing or wrong.
level: beginner
---

## Why do we need this?

An HTTP request carries data in several places at once: the path, the query string, the headers, cookies and the body. All of it arrives as **text**. In raw Servlet code you dig it out by hand:

```java
String raw = req.getParameter("page");                 // may be null
int page = raw == null ? 0 : Integer.parseInt(raw);    // may throw -> ugly 500
String token = req.getHeader("X-Api-Key");             // may be null
String body = new String(req.getInputStream().readAllBytes(), "UTF-8");
// ...now parse the JSON yourself
```

Every endpoint repeats the same null checks and conversions, and it is easy to forget one. A client typo then becomes a server crash.

Spring MVC lets you **declare** what you need as method parameters. Spring finds the value, converts it to the right Java type, and answers `400 Bad Request` for you when the client sends rubbish:

```java
@GetMapping("/orders/{id}")
Order one(@PathVariable long id,
          @RequestParam(defaultValue = "0") int page,
          @RequestHeader("X-Api-Key") String apiKey) { ... }
```

:::why
Request annotations turn untyped HTTP text into typed Java parameters, with conversion and basic error handling done for you.
:::

In *Spring MVC Basics* you saw how a request reaches your method. Now we look at how its arguments get filled.

## The idea in plain words

Think of a **paper order form** arriving at a shop. Different facts are written in different places: the order number on the envelope (path), tick boxes such as "gift wrap" in the margin (query parameters), the sender's membership card stapled to it (headers and cookies), and the list of items inside (body).

You are the clerk who only wants to say: "give me the order number as a number, the items as a list". Spring is the assistant who opens the envelope and hands each thing over in the right shape.

```text
POST /shops/7/orders?notify=true            path: 7    query: notify=true
X-Tenant: acme                              header
Cookie: session=abc                         cookie
Content-Type: application/json
{"item":"pen","qty":2}                      body
```

## How it works

### The toolbox

| Data lives in | Annotation | Required by default |
|---|---|---|
| Path `/users/{id}` | `@PathVariable` | yes |
| Query string or form field | `@RequestParam` | yes |
| Header | `@RequestHeader` | yes |
| Cookie | `@CookieValue` | yes |
| Body (JSON and friends) | `@RequestBody` | yes |
| Many params or form fields as one object | `@ModelAttribute` | no |
| One part of a multipart upload | `@RequestPart` | yes |

Behind the scenes, `RequestMappingHandlerAdapter` asks a list of **argument resolvers**, "can you supply this parameter?". The first one that says yes wins.

### Path variables and query parameters

```java
@RestController
@RequestMapping("/shops/{shopId}/orders")
class OrderController {

    @GetMapping("/{orderId}")
    String one(@PathVariable long shopId, @PathVariable long orderId) {
        return shopId + "/" + orderId;
    }

    @GetMapping
    String list(@PathVariable long shopId,
                @RequestParam(required = false) String status,
                @RequestParam(defaultValue = "20") int size,
                @RequestParam(name = "q") Optional<String> query) {
        return status + " " + size + " " + query;
    }
}
```

The parameter name must match the template or query name. If it does not, say so with `@PathVariable("shopId") long id`.

A rule of thumb: use the **path** to say *which thing* (`/orders/42`), and the **query string** to say *how you want it* (filtering, sorting, paging).

There are three ways to make a parameter optional:

- `required = false`: you get `null` when it is absent.
- `defaultValue = "20"`: used when it is absent **or empty**. It implies `required = false`.
- `Optional<T>`: you get `Optional.empty()` when it is absent.

### Several values

```java
@GetMapping("/search")
String search(@RequestParam List<String> tag,              // ?tag=a&tag=b
              @RequestParam Map<String, String> all) {     // every param
    return tag + " " + all;
}
```

A `Map<String, String>` keeps only the **first** value of each name. Use `MultiValueMap<String, String>` to keep all of them.

### Headers and cookies

```java
@GetMapping("/me")
String me(@RequestHeader("User-Agent") String agent,
          @RequestHeader(value = "Accept-Language", defaultValue = "en") String lang,
          @RequestHeader HttpHeaders all,                  // every header
          @CookieValue(name = "session", required = false) String session) {
    return agent + " " + lang + " " + session;
}
```

Header names are case-insensitive: `@RequestHeader("X-Api-Key")` also matches `x-api-key`.

### JSON bodies with `@RequestBody`

```java
record NewItem(String name, int qty, List<String> tags) { }

@PostMapping("/items")
NewItem create(@RequestBody NewItem item) {
    return item;
}
```

Spring looks at the request's `Content-Type`, picks a matching `HttpMessageConverter`, and for `application/json` lets **Jackson** build your record. A record is a great fit: short, immutable, and Jackson supports it out of the box.

Important: `@RequestBody` does **not** check your rules. `{}` is accepted and gives `name = null`. To enforce rules add `@Valid` plus constraints, covered in *Validation*.

### Forms and grouped parameters with `@ModelAttribute`

HTML forms send `application/x-www-form-urlencoded`, not JSON. Spring can bind those fields (or query parameters) onto an object:

```java
record ProductFilter(String q, Integer page, Integer size) { }

@GetMapping("/products")          // GET /products?q=pen&page=2
String find(ProductFilter filter) {        // @ModelAttribute is implied
    return filter.toString();
}
```

For a parameter that is not a "simple" type, has no other annotation and is not claimed by another resolver (such as `HttpServletRequest`), Spring assumes `@ModelAttribute`. This is a neat way to avoid ten `@RequestParam`s. A class with setters works too, and nested names are understood: `address.city=Pune` and `lines[0].sku=A`.

| | `@RequestBody` | `@ModelAttribute` |
|---|---|---|
| Reads from | the body, whole | query and form fields, by name |
| Formats | JSON, XML, text... | URL-encoded and multipart |
| Converted by | `HttpMessageConverter` | data binder and converters |
| Typical use | REST APIs | HTML forms, search filters |

### Type conversion

Path, query, header and cookie values are converted by Spring's `ConversionService`. Numbers, booleans, enums, `UUID`, `LocalDate` and many more work out of the box.

```java
@GetMapping("/report")
String report(@RequestParam LocalDate from,                        // 2025-03-01
              @RequestParam @DateTimeFormat(pattern = "dd/MM/yyyy")
              LocalDate to) {                                      // 01/03/2025
    return from + " to " + to;
}
```

You can teach Spring new types with a `Converter`. Boot registers any `Converter` bean automatically:

```java
record Money(BigDecimal amount, String currency) { }

@Component
class MoneyConverter implements Converter<String, Money> {
    @Override
    public Money convert(String source) {
        String[] parts = source.split(":");
        if (parts.length != 2) {
            throw new IllegalArgumentException("Use amount:currency");
        }
        return new Money(new BigDecimal(parts[0]), parts[1]);
    }
}
```

Now `@RequestParam Money price` accepts `?price=10.50:EUR`. A bad value such as `?price=10` produces a 400.

### Custom argument resolvers

When many endpoints need the same derived value (current tenant, current user), write a resolver once:

```java
record Tenant(String id) { }

class TenantResolver implements HandlerMethodArgumentResolver {
    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.getParameterType() == Tenant.class;
    }

    @Override
    public Object resolveArgument(MethodParameter parameter,
                                  ModelAndViewContainer container,
                                  NativeWebRequest request,
                                  WebDataBinderFactory binderFactory) {
        String id = request.getHeader("X-Tenant");
        return new Tenant(id == null ? "public" : id);
    }
}

@Configuration
class WebConfig implements WebMvcConfigurer {
    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new TenantResolver());
    }
}
```

Then any handler can simply declare `String list(Tenant tenant)`. Custom resolvers run **after** the built-in annotation resolvers, so they cannot override what `@RequestParam` does.

### The raw request

You can still ask for `HttpServletRequest`, `HttpServletResponse`, `Principal`, `Locale`, `UriComponentsBuilder` or `InputStream` as parameters. Use them when you really need low-level access; the typed annotations are easier to test.

## Edge cases & gotchas

### Missing vs empty vs wrong

With `@RequestParam Integer age` (required):

| Request | Result |
|---|---|
| no `age` at all | 400, `Required request parameter 'age' ... is not present` |
| `?age=` | 400, `... is present but converted to null` |
| `?age=abc` | 400, `MethodArgumentTypeMismatchException` |

For a `String`, `?x=` is **not** missing: you get `""`. So a required `String` can still be blank. Check it, or use `@NotBlank`.

The default error body does not include those messages. They are in the server log. To show a short explanation to clients, set `spring.mvc.problemdetails.enabled=true`:

```output
{"type":"about:blank","title":"Bad Request","status":400,"detail":"Failed to convert 'age' with value: 'abc'","instance":"/p/integer"}
```

### Optional primitives blow up with a 500

```java
@GetMapping("/prim")
String prim(@RequestParam(required = false) int age) { return "age=" + age; }
```

Call it without `age` and you get **500**, not 400:

```output
java.lang.IllegalStateException: Optional int parameter 'age' is present but cannot be
translated into a null value due to being declared as a primitive type. Consider declaring
it as object wrapper for the corresponding primitive type.
```

An `int` cannot hold `null`. Fix it with `Integer`, or with `defaultValue = "0"`. The one exception is `boolean`: a missing optional `boolean` becomes `false`.

### Primitives in bound objects and bodies behave differently

```java
record Search(String q, int size) { }          // used as a @ModelAttribute
record Item(String name, int qty) { }          // used as a @RequestBody
```

- `GET /search?q=tv` (no `size`): **400**. The binder cannot pass `null` into `int`.
- `POST /items` with `{}`: **200**, with `qty = 0`. Jackson silently fills in the default.

:::edge
In a JSON body a missing `int` becomes `0`, which looks like real data. Use `Integer` plus `@NotNull` when "not sent" must be different from zero.
:::

### Jackson is forgiving by default

With Boot 3 defaults, these all succeed for `record Item(String name, int qty)`:

| Body | Result |
|---|---|
| `{"name":"a","colour":"red"}` | unknown `colour` ignored, `qty` is 0 |
| `{"name":123,"qty":"7"}` | `name="123"`, `qty=7` |
| `{"qty":2.9}` | `qty=2`, the fraction is **cut off** |
| `{"qty":null}` | `qty=0` |

A misspelled field name therefore vanishes without any error. Tighten it if your API should be strict:

```properties
spring.jackson.deserialization.fail-on-unknown-properties=true
spring.jackson.deserialization.fail-on-null-for-primitives=true
spring.jackson.deserialization.accept-float-as-int=false
```

Now the unknown field, the `null` or missing `int`, and the `2.9` each give a 400.

### Comma splitting in lists

```java
@GetMapping("/list")
String list(@RequestParam List<String> tag) { return tag.size() + " " + tag; }
```

```output
?tag=a&tag=b       ->  2 [a, b]
?tag=a,b           ->  2 [a, b]
?tag=a%2Cb         ->  2 [a, b]
?tag=a,b&tag=c     ->  2 [a,b, c]
```

A **single** value is split on commas, even an encoded one, but repeated values are not. A value such as `Smith, John` sent once will be cut in two. If commas are legal data, read a `MultiValueMap` instead. A `String` parameter does the opposite: `?x=a&x=b` gives you `"a,b"`.

### `+` in a query string means space

`?x=a+b` arrives as `a b`. A client that sends an email like `ann+test@x.com` or a time-zone offset like `+05:30` without encoding it will see the plus turn into a space. The client must send `%2B`.

### Enum values are case-sensitive

```java
enum Status { NEW, PAID }

@GetMapping("/orders")
String byStatus(@RequestParam Status status) { return "s=" + status; }
```

`?status=PAID` works, `?status=paid` is a 400. To accept any case:

```java
@Component
class StatusConverter implements Converter<String, Status> {
    public Status convert(String s) {
        return Status.valueOf(s.trim().toUpperCase(Locale.ROOT));
    }
}
```

This affects request parameters and path variables. JSON bodies are Jackson's job and have their own setting, `spring.jackson.mapper.accept-case-insensitive-enums=true`.

### Names disappear without `-parameters`

```output
java.lang.IllegalArgumentException: Name for argument of type [java.lang.String] not
specified, and parameter name information not available via reflection. Ensure that the
compiler uses the '-parameters' flag.
```

Spring 6.1 stopped guessing parameter names from debug information. The Boot Maven parent and the Boot Gradle plugin add `-parameters` for you. If you use a custom build or an IDE's own compiler, you can get a **500** on every `@RequestParam` without an explicit name. Add the flag or write `@RequestParam("x")`.

### Path variable name does not match the template

```java
@GetMapping("/users/{userId}")
User one(@PathVariable Long id) { ... }      // ❌ 'id' is not 'userId'
```

The app starts fine, but every call fails with **500** and `MissingPathVariableException: Required URI template variable 'id' ... is not present`. Rename one side or use `@PathVariable("userId")`.

### The body can be read only once

The body is a stream. Whoever reads it first gets it:

```java
// inside a logging filter                        // ❌ bad:
request.getInputStream().readAllBytes();
chain.doFilter(request, response);
```

Your `@RequestBody` method then answers 400:

```output
HttpMessageNotReadableException: Required request body is missing
```

To log bodies, wrap the request in `ContentCachingRequestWrapper` and read the cached copy **after** the chain has run. See *Filters, Interceptors and CORS*.

### Empty, `null` and wrong-shape bodies

| Request to `@RequestBody Item item` | Status |
|---|---|
| no body, or the literal `null` | 400, body is missing |
| broken JSON such as `{"name":"a",}` | 400, JSON parse error |
| `{"qty":3000000000}` | 400, out of range for `int` |
| no JSON `Content-Type` (curl `-d` alone) | **415** Unsupported Media Type |

`curl -d` sends a form content type unless you add `-H 'Content-Type: application/json'`. This is the most common cause of a surprise 415. With `@RequestBody(required = false)` an empty body gives you `null`.

One more: for a `List<Item>` body, `[null]` is accepted and you get a list that **contains** `null`.

### Sending JSON to a `@ModelAttribute`

If you forget `@RequestBody`:

```java
@PostMapping("/products")
String add(ProductFilter filter) { ... }     // ❌ JSON client, no @RequestBody
```

The JSON is never read. The binder finds no form fields, so you get an object full of `null`s and a **200**. When a POST mysteriously arrives empty, check for a missing `@RequestBody` (also make sure you imported Spring's `org.springframework.web.bind.annotation.RequestBody`, not the Swagger annotation with the same name).

### `@RequestParam` also reads form fields

For a form POST, `@RequestParam` sees query **and** body fields together. If both contain `a`, a `String` gets them joined:

```output
POST /formbody?a=query      body: a=form&b=2
a = "query,form"
```

A JSON body is not included: `@RequestParam` will say the parameter is missing.

### Mass assignment: clients set fields you did not expect

```java
class Account {
    private String name;
    private boolean admin;
    // getters and setters
}

@PostMapping("/account")
String update(Account account) { return account.toString(); }   // ❌
```

```output
POST name=ana&admin=true   ->  Account[name=ana, admin=true]
```

Binding fills every field that has a setter, so a user can promote themselves. The same risk exists when you use an entity as a `@RequestBody`. The best fix is a **request DTO** that contains only the allowed fields. Alternatively restrict the binder:

```java
@InitBinder
void init(WebDataBinder binder) {
    binder.setAllowedFields("name");      // admin now stays false
}
```

### Big list indexes and `BindingResult`

On a class with setters, `lines[300].sku=A` fails with a **500** (`InvalidPropertyException`), because the data binder grows lists to at most 256 elements. This limit protects your memory.

If you want to handle binding errors yourself, put `BindingResult` **immediately after** the bound object:

```java
@GetMapping("/filter")
String filter(@ModelAttribute ProductFilter f, BindingResult errors) {
    return f + " errors=" + errors.getErrorCount();   // no automatic 400
}
```

### Dots and slashes in path variables

`/users/john.doe` gives `john.doe`: Spring 6 has no file-extension magic (old versions could cut off `.doe`). An encoded slash (`/users/a%2Fb`) is rejected by Tomcat with a 400 before Spring sees it. Put such values in a query parameter.

:::interview
"Difference between `@PathVariable`, `@RequestParam` and `@RequestBody`?" Path variable: part of the URL path, identifies a resource. Request param: query string or form field, used for options. Request body: the whole payload, converted by a message converter, and can be consumed only once.
:::

## Recap

- Declare what you need as parameters: `@PathVariable`, `@RequestParam`, `@RequestHeader`, `@CookieValue`, `@RequestBody`, `@ModelAttribute`.
- Most are required by default. Use `required = false`, `defaultValue` or `Optional`, and avoid optional primitives.
- Text is converted by the `ConversionService`; add a `Converter` for your own types.
- JSON is read by Jackson, which ignores unknown fields and defaults missing primitives to `0` unless you configure it.
- Single comma-separated values become lists, `+` means space, and enum matching is case-sensitive.
- The body can be read once. Forgetting `@RequestBody` gives an empty object, not an error.
- Never bind straight into objects with sensitive fields: use request DTOs.

## Check yourself

:::qa `@RequestParam(required = false) int limit` and the client omits `limit`. What happens?
A 500 with `IllegalStateException`: the optional value is `null`, which cannot go into an `int`. Use `Integer` or `defaultValue`.
:::

:::qa A client posts `{"name":"pen","qtty":5}` to a handler taking `record Item(String name, int qty)`. What do you get with default settings?
A 200. The unknown `qtty` is ignored and `qty` is `0`. Enable `fail-on-unknown-properties`, or validate with `@Positive`.
:::

:::qa Your POST handler receives an object whose fields are all `null`, although the client sends correct JSON. Why?
The parameter has no `@RequestBody`, so Spring treats it as `@ModelAttribute` and binds only query and form fields, never the JSON. Add `@RequestBody`.
:::

:::qa What does `@RequestParam List<String> name` receive for `?name=Doe, Jane`?
Two elements, `Doe` and `Jane`: a single value is split at the comma (and each piece is trimmed). Use `MultiValueMap` to keep it whole.
:::

:::qa How do you let endpoints declare a `Tenant` parameter filled from a header?
Implement `HandlerMethodArgumentResolver` and register it in `WebMvcConfigurer.addArgumentResolvers`.
:::
