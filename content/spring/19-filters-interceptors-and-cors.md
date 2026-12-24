---
title: Filters, Interceptors & CORS
summary: Run code on every request with Filters and Interceptors, know where each sits, and finally understand why browsers block your API calls (CORS).
level: intermediate
---

## Why do we need this?

Think of a large office building. Every visitor passes the front desk (sign in, show ID), then maybe a floor receptionist, and only then reaches the person they want to see. Imagine instead that *every employee* had to personally check IDs, write down arrival times and hand out visitor badges. Chaos, and one employee will always forget.

Web apps have the same need. Some work must happen for **every request**, no matter which controller handles it:

- logging "who called what, how long it took"
- attaching a **correlation ID** so one request can be traced across logs
- checking an auth token or an API key
- rate limiting
- adding security headers or **CORS headers**

Without a shared place, you paste this into every controller:

```java
@GetMapping("/orders")
List<Order> orders(@RequestHeader("X-Api-Key") String key) {
    long start = System.nanoTime();               // ❌ repeated in 80 methods
    if (!keys.valid(key)) throw new ForbiddenException();
    MDC.put("requestId", UUID.randomUUID().toString());
    try {
        return service.all();
    } finally {
        log.info("took {} ms", (System.nanoTime() - start) / 1_000_000);
        MDC.clear();
    }
}
```

**Filters** and **interceptors** are the front desk: you write the cross-cutting logic once, and it wraps every request automatically. And **CORS** is the rule that decides whether a web page from one website may call your API on another - something every front-end developer hits on day one.

:::why
Filters and interceptors let you run shared code around every request in one place; CORS tells browsers which other websites are allowed to call your API.
:::

## The idea in plain words

A request travels through several layers, like a package through a sorting facility:

```text
 Browser / client
       |
       v
 +-----------------------------+
 | Servlet Filter 1            |   raw HTTP: headers, body bytes
 |  +------------------------+ |   (Tomcat level, knows nothing about Spring MVC)
 |  | Servlet Filter 2       | |
 |  |  +-------------------+ | |
 |  |  | DispatcherServlet | | |   <- Spring MVC starts here
 |  |  |  Interceptor 1    | | |   knows WHICH controller method will run
 |  |  |   Interceptor 2   | | |
 |  |  |    Controller     | | |
 |  |  |      |            | | |
 |  |  |      v  (AOP proxy around service: @Transactional, @Cacheable...)
 |  |  |    Service        | | |
 |  |  +-------------------+ | |
 |  +------------------------+ |
 +-----------------------------+
       |
       v
  response travels back out the same layers, in reverse order
```

- **Filter** (from the Servlet spec): the outermost layer. Sees the raw request/response. Can stop the request or replace it with a wrapper. Runs even for requests that no controller handles.
- **HandlerInterceptor** (Spring MVC): runs inside `DispatcherServlet`, *after* Spring found the target controller method, so it knows which method is about to be called.
- **AOP aspect**: wraps *bean method calls* (services), not HTTP at all. Sees method arguments and return values.

Rule of thumb: need raw HTTP, or to block early (security, CORS, compression)? **Filter**. Need to know the controller method? **Interceptor**. Need business-method arguments or results? **AOP**.

## How it works

### A Servlet filter

`OncePerRequestFilter` is Spring's convenience base class: it guarantees your logic runs once per request.

```java title="RequestTimingFilter.java"
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.slf4j.*;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class RequestTimingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RequestTimingFilter.class);

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
            throws ServletException, IOException {
        long start = System.nanoTime();
        try {
            chain.doFilter(request, response);       // hand over to the next layer
        } finally {
            long ms = (System.nanoTime() - start) / 1_000_000;
            log.info("{} {} -> {} ({} ms)", request.getMethod(),
                     request.getRequestURI(), response.getStatus(), ms);
        }
    }
}
```

Everything *before* `chain.doFilter` is "on the way in", everything *after* is "on the way out". A filter that is a Spring `@Component` is picked up by Boot and applied to **all URLs**.

### Registering with a URL pattern and order

To control URL patterns or order, don't use `@Component`; register explicitly:

```java
@Configuration
class FilterConfig {

    @Bean
    FilterRegistrationBean<ApiKeyFilter> apiKeyFilter() {
        FilterRegistrationBean<ApiKeyFilter> reg = new FilterRegistrationBean<>(new ApiKeyFilter());
        reg.addUrlPatterns("/api/*");               // servlet-style pattern
        reg.setOrder(10);                           // lower = earlier
        return reg;
    }
}
```

(If you both `@Component` it *and* register it, it runs twice. Pick one.) Alternatively use `@Order(...)` on a `@Component` filter, or override `shouldNotFilter(request)` to skip some paths.

### A correlation-ID filter (MDC)

The **MDC** (Mapped Diagnostic Context) is a per-thread map that logging frameworks can print in every log line.

```java title="CorrelationIdFilter.java"
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class CorrelationIdFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-Correlation-Id";

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res,
                                    FilterChain chain) throws ServletException, IOException {
        String id = req.getHeader(HEADER);
        if (id == null || id.isBlank() || id.length() > 64) {
            id = UUID.randomUUID().toString();           // never trust blindly: cap length
        }
        MDC.put("correlationId", id);
        res.setHeader(HEADER, id);                        // echo back to the caller
        try {
            chain.doFilter(req, res);
        } finally {
            MDC.clear();                                  // thread goes back to the pool!
        }
    }
}
```

```properties title="application.properties"
logging.pattern.level=%5p [%X{correlationId}]
```

Now every log line from that request carries the ID, and your error responses (see the Exception Handling topic) can include it too.

### A `HandlerInterceptor`

```java title="AuditInterceptor.java"
@Component
public class AuditInterceptor implements HandlerInterceptor {

    private static final Logger log = LoggerFactory.getLogger(AuditInterceptor.class);

    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        if (handler instanceof HandlerMethod hm) {
            log.info("About to call {}#{}", hm.getBeanType().getSimpleName(),
                     hm.getMethod().getName());
        }
        req.setAttribute("startNs", System.nanoTime());
        return true;                    // true = continue, false = I handled it, stop
    }

    @Override
    public void postHandle(HttpServletRequest req, HttpServletResponse res,
                           Object handler, ModelAndView mav) {
        // after the controller returned normally, before the view is rendered
    }

    @Override
    public void afterCompletion(HttpServletRequest req, HttpServletResponse res,
                                Object handler, Exception ex) {
        long ns = System.nanoTime() - (long) req.getAttribute("startNs");
        log.info("finished in {} ms (exception: {})", ns / 1_000_000, ex);
    }
}
```

Register it:

```java
@Configuration
class WebConfig implements WebMvcConfigurer {

    private final AuditInterceptor audit;
    WebConfig(AuditInterceptor audit) { this.audit = audit; }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(audit)
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/health", "/api/public/**")
                .order(1);
    }
}
```

The three callbacks:

| Method | Runs when | Typical use |
|---|---|---|
| `preHandle` | before the controller | auth checks, start timers; return `false` to stop |
| `postHandle` | after the controller, only if **no exception** | tweak the model (view apps) |
| `afterCompletion` | always, after the response is done | cleanup, timing, error logging |

### Filter vs Interceptor vs AOP

| | Servlet Filter | HandlerInterceptor | AOP aspect |
|---|---|---|---|
| Belongs to | Servlet container | Spring MVC | Spring AOP |
| Runs for static files / unmatched URLs | yes | only when a handler mapping matches | no |
| Raw request/response and body | yes (wrap them) | yes (but body usually already needed) | no |
| Knows the controller method | no | yes (`HandlerMethod`) | yes (join point) |
| Sees method arguments / return value | no | no (not the return value) | yes |
| Can swap request/response objects | yes (wrappers) | no | no |
| Sees exceptions from controller | only as thrown out | `afterCompletion(ex)` | yes (`@AfterThrowing`) |
| Reaches `@ControllerAdvice` for its own exceptions | no | yes (inside MVC) | yes |
| Best for | security, CORS, encoding, MDC, gzip | logging handlers, locale, per-handler checks | transactions, caching, auditing of services |

### Ordering

Filters are ordered by `@Order`/`Ordered`/`setOrder` (lower first). Boot already registers some:

| Boot filter | What for | Roughly |
|---|---|---|
| `characterEncodingFilter` | request/response encoding | very first |
| `ServerHttpObservationFilter` | metrics/tracing | very early |
| `formContentFilter` | `PUT`/`PATCH` form bodies | order -9900 |
| `requestContextFilter` | `RequestContextHolder` | order -105 |
| Spring Security `springSecurityFilterChain` | authentication, authorization, CORS, CSRF | order -100 |

So a filter with `Ordered.HIGHEST_PRECEDENCE` runs before Security; a filter with order 0 runs *after* it. If you need the authenticated user, you must run after Security; if you need to log every request including rejected ones, run before.

Interceptors run in the order registered (or `.order(n)`); `preHandle` goes forward, `postHandle`/`afterCompletion` go in reverse.

### CORS in depth

#### The browser rule behind it

Browsers apply the **same-origin policy**: JavaScript on `https://shop.com` may freely call `https://shop.com/api`, but not `https://api.other.com` - unless that server explicitly agrees. An **origin** is *scheme + host + port*, so `http://localhost:3000` and `http://localhost:8080` are different origins. That's why your React app on port 3000 can't call Spring on 8080 by default.

**CORS** (Cross-Origin Resource Sharing) is the handshake that lets the server say "I allow that origin". It is enforced **by the browser**, to protect users.

Simple requests (`GET`/`HEAD`/`POST` with plain headers and form/text content) are sent straight away and the browser checks the response's `Access-Control-Allow-Origin`. Anything else - `PUT`, `DELETE`, `Content-Type: application/json`, an `Authorization` header - first triggers a **preflight**: an automatic `OPTIONS` request asking permission.

```http
OPTIONS /api/orders HTTP/1.1
Origin: http://localhost:3000
Access-Control-Request-Method: PUT
Access-Control-Request-Headers: content-type,authorization
```

```http
HTTP/1.1 200
Access-Control-Allow-Origin: http://localhost:3000
Access-Control-Allow-Methods: PUT
Access-Control-Allow-Headers: content-type,authorization
Access-Control-Max-Age: 1800
Vary: Origin
```

Only if that answer looks right does the browser send the real `PUT`. `Max-Age` lets it cache the answer so it doesn't ask every time.

#### `@CrossOrigin`

```java
@RestController
@CrossOrigin(origins = "http://localhost:3000")        // class or method level
class OrderController { ... }
```

Defaults when you leave attributes out: all origins, all headers, the methods of the mapping, `maxAge` 1800 seconds, and **credentials not allowed**.

#### Global configuration

```java
@Configuration
class CorsConfig implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins("https://shop.com", "http://localhost:3000")
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("Authorization", "Content-Type")
                .exposedHeaders("X-Correlation-Id")       // headers JS is allowed to read
                .allowCredentials(true)                    // cookies / auth headers
                .maxAge(3600);
    }
}
```

#### With Spring Security

Once Spring Security is present, MVC-level CORS config is not enough, because Security's filters run first. Enable CORS *inside* the security chain with a `CorsConfigurationSource` bean:

```java
@Bean
SecurityFilterChain chain(HttpSecurity http) throws Exception {
    http.cors(Customizer.withDefaults())          // uses the bean named corsConfigurationSource
        .csrf(csrf -> csrf.disable())              // only if you truly are stateless
        .authorizeHttpRequests(a -> a.anyRequest().authenticated());
    return http.build();
}

@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration c = new CorsConfiguration();
    c.setAllowedOrigins(List.of("https://shop.com"));
    c.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
    c.setAllowedHeaders(List.of("Authorization", "Content-Type"));
    c.setAllowCredentials(true);
    c.setMaxAge(3600L);
    UrlBasedCorsConfigurationSource src = new UrlBasedCorsConfigurationSource();
    src.registerCorsConfiguration("/**", c);
    return src;
}
```

The `Access-Control-*` headers at a glance:

| Header | Direction | Meaning |
|---|---|---|
| `Origin` | request | where the calling page lives |
| `Access-Control-Request-Method/-Headers` | preflight request | what the real request will use |
| `Access-Control-Allow-Origin` | response | the one origin (or `*`) allowed |
| `Access-Control-Allow-Methods/-Headers` | preflight response | allowed verbs / headers |
| `Access-Control-Allow-Credentials` | response | cookies/auth allowed (`true`) |
| `Access-Control-Expose-Headers` | response | extra response headers JS may read |
| `Access-Control-Max-Age` | preflight response | seconds to cache the preflight |

## Edge cases & gotchas

### Forgetting `chain.doFilter(...)`

```java
protected void doFilterInternal(...) {
    log.info("hello");
    // ❌ no chain.doFilter(request, response)
}
```

The request goes nowhere: the controller never runs and the client gets an empty `200` (or hangs, depending on the container). Every code path of a filter must either call `chain.doFilter` *or* deliberately write a response (e.g. `res.sendError(401)`).

### Reading the body in a filter steals it

```java
String body = new String(request.getInputStream().readAllBytes());   // ❌ consumed!
chain.doFilter(request, response);   // controller: "Required request body is missing"
```

A request body is a stream you can read **once**. Also, calling `request.getParameter(...)` on a form post reads the body. To log or inspect bodies, wrap the request:

```java
ContentCachingRequestWrapper wrapped = new ContentCachingRequestWrapper(request);
chain.doFilter(wrapped, response);
byte[] body = wrapped.getContentAsByteArray();   // ✅ available AFTER the controller read it
```

Note that `ContentCachingRequestWrapper` caches *as the stream is read downstream*; reading its cache **before** `doFilter` gives you nothing. If you must inspect the body *before* the controller (e.g. HMAC signature check), write your own wrapper that reads all bytes into an array in the constructor and serves a new `ByteArrayInputStream` each time `getInputStream()` is called. Don't do this for huge uploads - it loads everything in memory. Logging bodies also means logging passwords and card numbers; mask them.

### `preHandle` returning `false` means *you* answer

```java
public boolean preHandle(...) {
    if (!allowed) return false;      // ❌ client gets an empty 200
    return true;
}
```

Returning `false` stops the chain, and nothing writes a response for you. Do `res.sendError(403)` or write a body, then return `false`.

### `afterCompletion` is where cleanup belongs

`postHandle` is **skipped if the controller throws**, and for `@ResponseBody`/`ResponseEntity` the response is usually already committed by then so you can't add headers. `afterCompletion` always runs (for interceptors whose `preHandle` returned true), even on exceptions - the right place for `MDC.clear()` or releasing resources.

### `OncePerRequestFilter` and async/error dispatches

A single user request can enter the servlet container several times: the original dispatch, an **async** dispatch (after `DeferredResult`, `Callable`, `SseEmitter`), and an **error** dispatch to `/error`. `OncePerRequestFilter` skips async and error dispatches by default (`shouldNotFilterAsyncDispatch()` and `shouldNotFilterErrorDispatch()` return `true`). Override them to `false` if your filter must also run there, for instance if you add headers to error responses.

### Interceptors also see static resources

`addInterceptor(x)` with no patterns matches `/**`, including `/css/app.css` served by the resource handler. There the `handler` is a `ResourceHttpRequestHandler`, not a `HandlerMethod`, so an unguarded `(HandlerMethod) handler` cast throws `ClassCastException`. Use `addPathPatterns("/api/**")`/`excludePathPatterns("/static/**")` and `instanceof HandlerMethod`.

### Exceptions in filters bypass `@ControllerAdvice`

Advice only exists inside Spring MVC; a filter that throws produces the container's default `/error` response. See the Exception Handling topic for the `HandlerExceptionResolver` trick. Interceptor exceptions, in contrast, *are* handled by advice.

### Filter order ties and Boot's built-ins

Two filters with the same order run in an undefined-but-stable order. Don't rely on it; give them distinct numbers. And never set a custom filter to `Ordered.HIGHEST_PRECEDENCE` blindly - it will run *before* Boot's `characterEncodingFilter` and before tracing starts, so your logs lack trace IDs and your body may be decoded wrongly.

### `allowCredentials(true)` and `allowedOrigins("*")` don't mix

```java
registry.addMapping("/**").allowedOrigins("*").allowCredentials(true);   // ❌
```

```output
java.lang.IllegalArgumentException: When allowCredentials is true, allowedOrigins cannot
contain the special value "*" since that cannot be set on the "Access-Control-Allow-Origin"
response header. To allow credentials to a set of origins, list them explicitly or consider
using "allowedOriginPatterns" instead.
```

The browser refuses `Access-Control-Allow-Origin: *` when cookies/credentials are involved. List real origins, or use `allowedOriginPatterns("https://*.shop.com")`. Same rule for browsers: `*` in `Allow-Headers`, `Allow-Methods` and `Expose-Headers` is treated literally (not as a wildcard) when credentials are in play, so list them explicitly if you see odd failures.

### CORS is enforced by the browser, not the server

`curl` and Postman never show CORS problems: they don't care about the policy. That is why "it works in Postman but fails in the browser" is *the* CORS symptom. The server only supplies headers. (One twist: when a request carries an `Origin` header that is not allowed, Spring itself replies `403` with the body `Invalid CORS request`. You can see it with `curl -H "Origin: http://evil.com" ...`.)

### Preflight blocked by Spring Security (401 on `OPTIONS`)

Browsers send the preflight **without** credentials. If Security requires authentication for everything and CORS is not enabled in the security chain, the `OPTIONS` request gets `401`, and the browser reports a CORS failure even though your `WebMvcConfigurer` looked correct. Fix: `http.cors(...)` with a `CorsConfigurationSource`, as shown above.

### Error responses have no CORS headers, so the real error is hidden

The browser console says "No 'Access-Control-Allow-Origin' header is present", but the true problem is a 401 from Security or a 500 from the `/error` page, which was produced *outside* the CORS handling. Open the Network tab, look at the actual status, or call it with `curl` to see the real answer. Configuring CORS in the security chain (so the CORS filter runs first) fixes most of these.

### Duplicate CORS config: `@CrossOrigin` vs global vs gateway

Multiple layers adding CORS headers can lead to:

```text
The 'Access-Control-Allow-Origin' header contains multiple values
'http://localhost:3000, http://localhost:3000', but only one is allowed.
```

This typically happens when both your gateway/nginx **and** Spring add the header. Configure CORS in exactly **one** place. (Spring combines `@CrossOrigin` with global mappings, merging their values; that's a feature, but it makes "why is this origin allowed?" harder to answer.)

### `Vary: Origin` and caches

If a response varies by `Origin` (you echo different allowed origins), it must carry `Vary: Origin`, or a shared cache/CDN may serve a response with origin A's header to origin B. Spring adds it for you; when you write CORS headers manually in a filter, add it too.

## Recap

- Filters (servlet level) wrap *everything*; interceptors (MVC level) know the controller method; AOP wraps bean methods.
- Always call `chain.doFilter` (or write a response yourself); in interceptors `preHandle` returning `false` means you must respond.
- Put cleanup (`MDC.clear()`, timers) in `finally` / `afterCompletion`.
- Wrap the request (`ContentCachingRequestWrapper` or a custom wrapper) if you need the body; reading it directly consumes it.
- Control filter order explicitly; remember Spring Security's chain sits at order -100.
- CORS is a browser rule: preflight `OPTIONS`, `Access-Control-*` headers; configure it once, and in the Security chain if Security is present.
- `allowCredentials(true)` needs explicit origins or `allowedOriginPatterns`, never `"*"`.

## Check yourself

:::qa A filter reads `request.getInputStream()` for logging, then calls `chain.doFilter`. The controller says the body is missing. Why, and how do you fix it?
The stream can be read only once, so the filter consumed it. Wrap the request in a `ContentCachingRequestWrapper` (and read the cache after the chain ran) or in a custom wrapper that buffers the bytes first.
:::

:::qa Which runs first, a `HandlerInterceptor.preHandle` or a servlet `Filter`, and which one can see the `HandlerMethod` that will be invoked?
The filter runs first (outside `DispatcherServlet`). Only the interceptor can see the `HandlerMethod`.
:::

:::qa A request works in Postman but the browser reports a CORS error. Is the server broken?
Not necessarily. CORS is enforced by the browser; Postman ignores it. The server just needs to send the right `Access-Control-Allow-*` headers (and answer the preflight `OPTIONS`) for the page's origin.
:::

:::qa You configured CORS with `addCorsMappings`, but after adding Spring Security every preflight returns 401. Why?
Security's filters run before MVC and the preflight has no credentials. Enable `http.cors(...)` with a `CorsConfigurationSource` so the CORS filter handles preflights first.
:::

:::qa Your controller throws, so does `postHandle` run? Does `afterCompletion`?
`postHandle` is skipped; `afterCompletion` runs with the exception as its last argument.
:::
