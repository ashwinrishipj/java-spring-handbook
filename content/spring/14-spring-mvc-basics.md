---
title: Spring MVC Basics
summary: How a web request travels through DispatcherServlet to your @RestController, and the mapping rules and status codes that trip people up.
level: beginner
---

## Why do we need this?

A web app has to receive HTTP requests, work out *which* of your methods should answer, hand that method its inputs, and turn the result into an HTTP response. Before frameworks, you wrote this with raw **Servlets**:

```java
@WebServlet("/users")
public class UsersServlet extends HttpServlet {
    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp)
            throws IOException {
        String idParam = req.getParameter("id");
        if (idParam == null) {
            resp.setStatus(400);
            resp.getWriter().write("{\"error\":\"id required\"}");   // JSON by hand
            return;
        }
        long id = Long.parseLong(idParam);                          // can throw!
        User u = new UserDao().find(id);                            // no DI: new everywhere
        resp.setContentType("application/json");
        resp.getWriter().write("{\"id\":" + u.id() + ",\"name\":\""
                + u.name() + "\"}");                                // quotes in name break it
    }
    // doPost, doPut... and ANOTHER class for /orders, ANOTHER for /products
}
```

The pain:

- One servlet class per URL, plus `if/else` on the HTTP method.
- You parse every parameter, convert every type, and write every status code yourself.
- JSON is built by string concatenation (a name containing `"` produces invalid JSON).
- No dependency injection, no validation, no shared error handling.

**Spring MVC** takes over all of that. You write a plain method, annotate it with a URL, and Spring handles routing, parameter conversion, JSON, status codes and errors.

```java
@GetMapping("/users/{id}")
public User one(@PathVariable long id) { return users.find(id); }
```

:::why
Spring MVC maps URLs to ordinary Java methods and handles parsing, conversion and JSON for you, so you write business code instead of Servlet plumbing.
:::

## The idea in plain words

First, a two-minute HTTP primer. HTTP is a conversation: the client sends a **request**, the server sends a **response**.

```text
GET /users/7?verbose=true HTTP/1.1        <- method, path, query string
Host: shop.example.com                    <- headers
Accept: application/json

(body, optional)
```

```text
HTTP/1.1 200                              <- status code
Content-Type: application/json            <- headers

{"id":7,"name":"Ana"}                     <- body
```

- **Methods** say the intent: `GET` read, `POST` create, `PUT` replace, `PATCH` partly update, `DELETE` remove.
- **Status codes** say how it went: 2xx success, 3xx redirect, 4xx *you* (the client) did something wrong, 5xx *we* (the server) failed.
- **REST** is just a style: URLs name *things* (`/users/7`), methods say what to do, and the body carries data (usually JSON).

Now the Spring part. Spring MVC has one **front desk**, the `DispatcherServlet`. *Every* request enters through it. Like a hotel receptionist, it doesn't do the job itself; it figures out which room (controller method) deals with this guest and passes them on.

```text
Browser / curl
     │  HTTP request
     ▼
 [ Servlet Filters ]            (encoding, security, logging)
     │
     ▼
 DispatcherServlet  ──►  HandlerMapping      "which method handles GET /users/7?"
     │                         │
     │      ◄──── found: UsersController#one()
     ▼
 [ Interceptors: preHandle ]
     │
 HandlerAdapter  ──►  resolve args (@PathVariable ...)  ──►  YOUR CONTROLLER METHOD
     │                                                             │ returns User
     ▼                                                             ▼
 return-value handling: HttpMessageConverter (Jackson) writes JSON  (or ViewResolver for HTML)
     │
 [ Interceptors: postHandle / afterCompletion ]
     ▼
 HTTP response
```

## How it works

### Setup

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

This single starter brings Spring MVC, Jackson (JSON) and an **embedded Tomcat**. Your `main` method starts Tomcat inside your app. No WAR, no separate server install. Tomcat uses **one thread per request** from a pool: a request takes a thread, your controller runs on it, and the thread is returned afterwards. The pool holds 200 threads by default (`server.tomcat.threads.max=200`).

### `@Controller` vs `@RestController`

| | `@Controller` | `@RestController` |
|---|---|---|
| Return value means | a **view name** (an HTML template) | the **response body** (converted to JSON) |
| Equivalent to | | `@Controller` + `@ResponseBody` on every method |
| Use for | server-rendered pages (Thymeleaf) | REST APIs |

### Mapping annotations

| Annotation | Same as |
|---|---|
| `@GetMapping("/x")` | `@RequestMapping(value = "/x", method = GET)` |
| `@PostMapping` | `method = POST` |
| `@PutMapping` | `method = PUT` |
| `@PatchMapping` | `method = PATCH` |
| `@DeleteMapping` | `method = DELETE` |

Put a prefix on the class and the rest on the methods:

```java
@RestController
@RequestMapping("/api/users")          // prefix for all methods in the class
public class UserController {

    @GetMapping                        // GET /api/users
    public List<User> all() { ... }

    @GetMapping("/{id}")               // GET /api/users/7
    public User one(@PathVariable long id) { ... }
}
```

### A complete small CRUD controller

An in-memory "database" so you can run it right away:

```java title="UserController.java"
package com.example.demo;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record User(Long id, String name) { }

@RestController
@RequestMapping("/api/users")
public class UserController {

    private final Map<Long, User> store = new ConcurrentHashMap<>();
    private final AtomicLong ids = new AtomicLong();

    @GetMapping
    public List<User> all() {
        return List.copyOf(store.values());
    }

    @GetMapping("/{id}")
    public User one(@PathVariable Long id) {
        User u = store.get(id);
        if (u == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "no user " + id);
        return u;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public User create(@RequestBody User in) {
        User u = new User(ids.incrementAndGet(), in.name());
        store.put(u.id(), u);
        return u;
    }

    @PutMapping("/{id}")
    public User replace(@PathVariable Long id, @RequestBody User in) {
        if (!store.containsKey(id)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        User u = new User(id, in.name());
        store.put(id, u);
        return u;
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        store.remove(id);
    }
}
```

Try it with `curl`:

```bash
curl -s -X POST localhost:8080/api/users \
     -H 'Content-Type: application/json' -d '{"name":"Ana"}'
curl -s localhost:8080/api/users/1
curl -s -X PUT localhost:8080/api/users/1 \
     -H 'Content-Type: application/json' -d '{"name":"Ana B"}'
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE localhost:8080/api/users/1
curl -s -o /dev/null -w "%{http_code}\n" localhost:8080/api/users/1
```

```output
{"id":1,"name":"Ana"}
{"id":1,"name":"Ana"}
{"id":1,"name":"Ana B"}
204
404
```

Notes on what Spring did for you: it picked the method from the URL and HTTP verb, converted `"1"` into a `Long`, turned the JSON body into a `User` and the returned `User` back into JSON, and used `@ResponseStatus` for the 201 and 204 codes. The controller is a **singleton** (one instance serves all threads), which is why the store is a thread-safe `ConcurrentHashMap`. We'll improve the response handling in the *Responses, JSON and DTOs* topic and the input handling in *Request Handling*.

### Content types and message converters

Spring picks a `HttpMessageConverter` for the body based on the Java type and the `Accept` / `Content-Type` headers. With Jackson on the classpath, objects become `application/json`. You can restrict mappings:

```java
@PostMapping(path = "/import", consumes = "application/json", produces = "application/json")
public Result importUsers(@RequestBody List<User> users) { ... }
```

- `consumes`: what the client may **send** (checked against the request `Content-Type`).
- `produces`: what the method **returns** (checked against the request `Accept`).

### Views in one minute

For server-rendered HTML (add `spring-boot-starter-thymeleaf`), use `@Controller`, put data in the `Model`, and return a template name:

```java
@Controller
public class PageController {
    @GetMapping("/hello")
    public String hello(Model model) {
        model.addAttribute("name", "Ana");
        return "hello";                  // renders src/main/resources/templates/hello.html
    }
}
```

```html
<p th:text="'Hello, ' + ${name}">placeholder</p>
```

The `ViewResolver` turns `"hello"` into the template file. Everything in this handbook focuses on JSON APIs, but the dispatch flow is identical.

## Edge cases & gotchas

### Trailing slash no longer matches (Spring 6)

```java
@GetMapping("/users")
```

`GET /users` works, but `GET /users/` returns **404** in Spring Framework 6 / Boot 3. Older versions matched both. The option exists (`setUseTrailingSlashMatch`) but is deprecated. Fix by calling the URL correctly, or map both paths: `@GetMapping({"/users", "/users/"})`.

### Ambiguous mappings fail at startup

Two methods with the same URL and method:

```java
@GetMapping("/hello") public String a() { ... }   // in AController
@GetMapping("/hello") public String b() { ... }   // in BController
```

```output
java.lang.IllegalStateException: Ambiguous mapping. Cannot map 'BController' method
com.example.BController#b()
to {GET [/hello]}: There is already 'AController' bean method
com.example.AController#a() mapped.
```

The error is thrown during startup, which is lucky: you find it immediately. Make the URLs, HTTP methods, `params`, `headers`, `consumes` or `produces` different.

### 404 vs 405 vs 415 vs 406

| Code | Meaning | When |
|---|---|---|
| **404** Not Found | no handler for this URL | wrong path, trailing slash, wrong context path |
| **405** Method Not Allowed | URL exists, but not for this method | `POST /users/7` when only GET/PUT/DELETE are mapped. Response has an `Allow` header |
| **415** Unsupported Media Type | the request `Content-Type` isn't accepted | sending `text/plain` or form data to a `consumes = "application/json"` endpoint |
| **406** Not Acceptable | the server can't produce what the client's `Accept` asks for | `Accept: application/xml` against a JSON-only endpoint |
| **400** Bad Request | the request itself is malformed | bad JSON, missing parameter (next topic) |

Remember: 404 says "I don't know this URL"; 405 says "I know it, but not with that verb". The default Boot error response looks like:

```json
{"timestamp":"2025-01-10T09:12:03.411+00:00","status":405,
 "error":"Method Not Allowed","path":"/api/users/7"}
```

### `@RestController` returning a `String` is text, not JSON

```java
@GetMapping("/name")
public String name() { return "Ana"; }
```

```output
Content-Type: text/plain;charset=UTF-8
Ana
```

The body is the raw text `Ana`, not the JSON `"Ana"`. This is because the `StringHttpMessageConverter` handles `String` before Jackson. To send JSON, return an object or a `Map`, or set `produces = "application/json"` and quote it yourself.

### Returning `void`

In a `@RestController`, a `void` method returns **200 with an empty body** (use `@ResponseStatus(NO_CONTENT)` for 204). In a **`@Controller`**, `void` means "figure out the view name from the URL", so `GET /api/ping` looks for a template called `api/ping` and you get a confusing template-not-found error. Return `ResponseEntity<Void>` or add `@ResponseBody`/`@ResponseStatus`.

### Controllers are singletons

```java
@RestController
public class CounterController {
    private int visits = 0;                 // ❌ shared by all request threads
    @GetMapping("/visit") public int visit() { return ++visits; }   // race condition
}
```

One instance serves every thread at once. Never keep per-request data in fields. Use method parameters and local variables; for shared counters use `AtomicInteger` or a service.

### `@RequestMapping` without `method` matches everything

```java
@RequestMapping("/users")       // GET, POST, PUT, DELETE... all of them
public List<User> users() { ... }
```

Prefer the composed `@GetMapping` and friends, which make intent clear, and give you a correct 405 for other verbs. `HEAD` and `OPTIONS` are handled for you: `HEAD` runs your `GET` handler without sending a body, and `OPTIONS` answers with an `Allow` header.

### Path pattern rules (`PathPatternParser`)

Since Boot 2.6 the default matcher is `PathPatternParser`:

| Pattern | Matches |
|---|---|
| `/files/*` | one segment: `/files/a.txt` but not `/files/a/b.txt` |
| `/files/**` | everything below, **only at the end** of the pattern |
| `/files/{*path}` | captures the rest of the path, including slashes, into `path` |
| `/users/{id:[0-9]+}` | `id` only if it's digits (else 404) |
| `/a?c` | `?` is exactly one character |

`**` in the middle (`/a/**/b`) throws `PatternParseException: No more pattern data allowed after {*...} or ** pattern element` at startup. If you must have it, set `spring.mvc.pathmatch.matching-strategy=ant_path_matcher` (legacy).

### Context path and servlet path

```yaml
server:
  servlet:
    context-path: /shop
```

Now every URL is prefixed: `/api/users` becomes `/shop/api/users`, and the unprefixed one is a 404. Don't put the prefix inside your `@RequestMapping` too, or it doubles.

### Static resources and the Whitelabel page

Files in `src/main/resources/static` (also `public`, `resources`, `META-INF/resources`) are served as-is: `static/logo.png` is `/logo.png`, and `static/index.html` is the welcome page. A request that matches nothing in a browser shows the **Whitelabel Error Page**; curl and API clients get the JSON error shown earlier. A controller mapping and a static file with the same URL: the controller wins.

### Forward vs redirect (in `@Controller`)

```java
return "redirect:/login";    // browser gets 302 and makes a NEW request, URL changes
return "forward:/login";     // server hands over internally, URL stays
```

After a successful `POST` form, redirect to a `GET` page, so a browser refresh doesn't re-submit the form (the Post/Redirect/Get pattern).

### `@ResponseBody` on a `@Controller`

`@RestController` is shorthand for `@Controller` + `@ResponseBody`. In a plain `@Controller`, put `@ResponseBody` on a method to get JSON from just that method. Forgetting it makes Spring treat your returned `User` as a view name and fail.

### Blocking and the thread-per-request limit

A request holds a Tomcat thread until the response is written. If a controller waits 5 s on a slow service, that thread is parked for 5 s. With 200 threads and many slow requests the pool runs dry, and new requests queue (up to `server.tomcat.accept-count`, 100 by default) and then get connection errors. Speed up the slow call, cache it, add timeouts to remote calls, or turn on virtual threads (`spring.threads.virtual.enabled=true`) for blocking-heavy apps.

### Raw `HttpServletRequest` and other odd URLs

You can still ask for `HttpServletRequest`/`HttpServletResponse` as method parameters when you need low-level control, but you then lose some of the convenience (and testability). Odd URLs: Tomcat collapses `//` to `/`, and an encoded slash (`%2F`) in the path is rejected with a 400 by default. Don't design APIs that put ids containing `/` in the path; use a query parameter.

### Content-Type charset

For `String` responses Spring sends `text/plain;charset=UTF-8`. For JSON it sends plain `application/json` with **no** charset parameter (JSON is always UTF-8; adding one is unnecessary). Boot's `server.servlet.encoding.charset` is `UTF-8` by default.

### Forms and CSRF preview

With Spring Security on the classpath, a `POST` form without a CSRF token is rejected with 403, even if your mapping is perfect. Pure JSON APIs usually disable CSRF and use tokens instead. This is covered in the Security topics.

### Useful `spring.mvc.*` properties

```yaml
spring:
  mvc:
    static-path-pattern: /assets/**       # serve static files under /assets
    format:
      date: yyyy-MM-dd                    # default format for LocalDate parameters
    problemdetails:
      enabled: true                       # RFC 9457 error bodies
```

:::interview
"Walk me through what happens from the moment a request hits Tomcat until JSON comes back." Filters, then `DispatcherServlet`, then `HandlerMapping` finds the method, interceptors' `preHandle`, `HandlerAdapter` resolves arguments and calls it, the return value is written by a `HttpMessageConverter`, interceptors' `postHandle`/`afterCompletion`, filters on the way out.
:::

## Recap

- Spring MVC replaces raw Servlets: one `DispatcherServlet` receives every request and routes it to your annotated methods.
- `@RestController` = `@Controller` + `@ResponseBody`: return values become the body (JSON through Jackson).
- `@GetMapping` and friends are shortcuts for `@RequestMapping(method = ...)`. Put the shared prefix on the class.
- Boot gives you embedded Tomcat: thread-per-request, 200 threads by default.
- 404 = no such URL, 405 = wrong verb, 415 = wrong request `Content-Type`, 406 = can't produce the requested `Accept`.
- Controllers are singletons: no mutable per-request fields.
- Trailing slashes don't match in Spring 6; duplicate mappings fail at startup; a `String` return is `text/plain`.

## Check yourself

:::qa You map `@GetMapping("/users")` and call `GET /users/` on Boot 3. What do you get?
A 404. Spring 6 no longer matches the trailing slash by default. Call `/users`, or map both variants explicitly.
:::

:::qa A client sends `POST /api/users` with `Content-Type: text/plain` to a method that has `consumes = "application/json"`. Which status code?
415 Unsupported Media Type. (405 would be wrong verb for that URL; 406 is about the `Accept` header.)
:::

:::qa A `@RestController` method returns the `String "Ana"`. What does the client receive?
The raw text `Ana` with `Content-Type: text/plain;charset=UTF-8`, not the JSON `"Ana"`. The string converter takes the value before Jackson.
:::

:::qa Why must you not store the "current user's name" in a field of a controller?
Controllers are singletons shared by all request threads. The field would be overwritten by concurrent requests and users would see each other's data. Use parameters and local variables.
:::

:::qa What happens at startup if two controller methods are both `@GetMapping("/hello")`?
Spring throws `IllegalStateException: Ambiguous mapping. Cannot map ... There is already ... mapped` and the application fails to start.
:::
