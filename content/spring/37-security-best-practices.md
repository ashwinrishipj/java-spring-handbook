---
title: Security Best Practices
summary: An OWASP-style checklist for Spring Boot apps: access control, secrets, injection, SSRF, headers, dependencies and a production checklist.
level: advanced
---

## Why do we need this?

Most breaches do not involve movie-style hacking. They come from boring mistakes:

- A database password committed to Git.
- An actuator endpoint that dumps environment variables to the whole internet.
- One endpoint where nobody checked that the order belongs to the caller.
- A SQL query built with string concatenation.
- A library with a known hole that was never updated.

The trouble is that each mistake looks harmless while you write it. Everything works in your demo. The hole only matters when someone hostile finds it, usually within hours of exposure, because bots scan the whole internet continuously.

Spring Boot and Spring Security give you good defaults (CSRF protection, password hashing support, secure headers). But defaults cannot protect against code you wrote yourself, or against settings you *loosened* to make development easier and then forgot to tighten.

This topic is a **checklist organised by the OWASP Top 10 (2021)**, the industry's list of the most common web application risks. For each risk you get the bad pattern, the good pattern and the Spring-specific setting. Use it as a review tool before every release.

:::why
Security is the sum of many small habits. A checklist turns "I hope it is safe" into "I checked these specific things", and most real attacks exploit exactly the boring items on it.
:::

## The idea in plain words

Think of your application as a house.

- **Doors and locks** are authentication and access control. Every door must lock by default, and a key to the front door must not open the bedroom safe.
- **Windows** are the inputs: every parameter, header, file and URL a user sends. Assume anything coming through a window might be a crowbar.
- **Spare keys under the mat** are secrets in code, in logs or in config files.
- **The foundation and bricks** are your dependencies and your base image. A cracked brick that the maker announced a recall for must be replaced.
- **Cameras** are logs and monitoring. If somebody gets in, you want to know.

The guiding principles, repeated in every section below:

1. **Deny by default**, allow explicitly.
2. **Least privilege**: give every user, service and database account only what it needs.
3. **Never trust input**: validate, encode, parameterize.
4. **Defence in depth**: several layers, so one mistake is not fatal.
5. **Fail safe and quiet**: errors should not help attackers.

## How it works

### A01 Broken access control

The top risk. The user is logged in but can do things they should not.

```java
// ❌ bad: any logged-in user can read any invoice (IDOR)
@GetMapping("/invoices/{id}")
Invoice get(@PathVariable Long id) { return repo.findById(id).orElseThrow(); }

// ✅ good: the data layer only returns the caller's rows
@GetMapping("/invoices/{id}")
Invoice get(@PathVariable Long id, @AuthenticationPrincipal AppUserDetails me) {
    return repo.findByIdAndOwnerId(id, me.getId()).orElseThrow(NotFoundException::new);
}
```

- **Deny by default.** End your rules with `anyRequest().authenticated()` (or `denyAll()`), so a forgotten endpoint is locked, not open.
- Check ownership on **every** object id in the URL or body.
- Enforce rules on the server. Hiding a button in the UI is not security.
- Add method security (`@PreAuthorize`) on services as a second layer (see the OAuth2 and method security topic).
- Use `GET` only for reads, and keep admin APIs on a separate path, chain or port.

### A02 Cryptographic failures

**In transit: use HTTPS everywhere.** Terminate TLS at a load balancer, or in Boot:

```yaml
server:
  ssl:
    bundle: web                 # Boot 3.1+ SSL bundles
spring:
  ssl:
    bundle:
      jks:
        web:
          key:
            alias: server
          keystore:
            location: file:/etc/app/keystore.p12
            password: ${KEYSTORE_PASSWORD}
            type: PKCS12
```

(The older style is `server.ssl.key-store`, `server.ssl.key-store-password` and `server.ssl.key-store-type`.) Then tell browsers never to use plain HTTP with **HSTS**:

```java
http
  .requiresChannel(c -> c.anyRequest().requiresSecure())     // redirect http -> https
  .headers(h -> h.httpStrictTransportSecurity(hsts -> hsts
        .includeSubDomains(true).maxAgeInSeconds(31_536_000)));
```

Behind a proxy that terminates TLS, set `server.forward-headers-strategy=framework`, or the app thinks every request is plain HTTP and redirects forever.

**At rest:** hash passwords with a slow algorithm (BCrypt/Argon2 via `PasswordEncoder`, see the security basics topic). Encrypt sensitive columns when needed, with a library and managed keys, not home-made crypto. Do not log or store card numbers or tokens.

**Secrets management.** A secret is anything that grants access: DB passwords, API keys, JWT signing keys.

```yaml
# ❌ bad: committed to Git forever
spring.datasource.password: P@ssw0rd!

# ✅ good: injected at runtime
spring.datasource.password: ${DB_PASSWORD}
```

| Where secrets can live | Notes |
|---|---|
| Environment variables | Simple. Visible to anyone who can read the process env, so lock down `/actuator/env` |
| Kubernetes Secrets or Docker secrets mounted as files | Import with `spring.config.import=optional:configtree:/run/secrets/` (each file becomes a property) |
| HashiCorp Vault / cloud secret managers (AWS, GCP, Azure) | Best. Rotation and audit built in (Spring Cloud Vault, or the provider's integration) |
| Spring Cloud Config with `{cipher}...` values | Encrypted in the config repo, decrypted by the config server |

Never put secrets in the Docker image or in a Git repository, even a private one. If a secret ever leaked, **rotate it**. Deleting the commit is not enough.

### A03 Injection

Injection means user input is treated as *code* by some interpreter: SQL, JPQL, a shell, a template, an expression language.

**SQL / JPQL injection.**

```java
// ❌ bad: input becomes part of the query
String sql = "SELECT * FROM users WHERE name = '" + name + "'";
jdbcTemplate.query(sql, mapper);                      // name = "x' OR '1'='1"
em.createQuery("FROM User u WHERE u.name = '" + name + "'");   // JPQL injection too

// ✅ good: parameters travel separately from the query text
jdbcTemplate.query("SELECT * FROM users WHERE name = ?", mapper, name);
em.createQuery("FROM User u WHERE u.name = :n", User.class).setParameter("n", name);
```

```java
public interface UserRepository extends JpaRepository<User, Long> {
    @Query("select u from User u where u.name = :name")   // ✅ named parameter
    List<User> byName(@Param("name") String name);
    List<User> findByName(String name);                   // ✅ derived queries are parameterized
}
```

Two subtle spots: **dynamic sorting** and **table/column names** cannot be parameters, so never pass user text there:

```java
// ❌ bad: ?sort=name;DROP TABLE... or an unexpected column
repo.findAll(Sort.by(request.getParameter("sort")));

// ✅ good: allow-list
private static final Set<String> SORTABLE = Set.of("name", "createdAt");
String col = SORTABLE.contains(sort) ? sort : "createdAt";
repo.findAll(Sort.by(col));
```

**OS command injection.**

```java
// ❌ bad: shell interprets ; and |
Runtime.getRuntime().exec("sh -c 'convert " + filename + " out.png'");

// ✅ good: argument list, no shell, validated input
new ProcessBuilder("convert", safeName, "out.png").start();
```

Better still: avoid shelling out and use a Java library.

**Log injection.** A user name of `bob\nINFO admin logged in` forges a log line. Strip CR/LF before logging user-controlled text (or use JSON structured logging, which escapes them). See the logging topic.

**SpEL injection.** Evaluating user input as a Spring expression allows arbitrary code (`T(java.lang.Runtime).getRuntime().exec(...)`).

```java
// ❌ bad
new SpelExpressionParser().parseExpression(userInput).getValue();

// ✅ good: restricted context, or do not evaluate user input at all
new SpelExpressionParser().parseExpression(userInput)
        .getValue(SimpleEvaluationContext.forReadOnlyDataBinding().build());
```

**Template injection.** In Thymeleaf, `th:utext` prints unescaped HTML and the double-underscore preprocessing syntax can evaluate user-supplied text. Use `th:text` (it escapes) and never build template names or fragment expressions from user input.

### A04 Insecure design

Some problems are design gaps, not coding bugs: there is no rate limit on login, passwords can be reset by guessing a 4-digit code, or a "forgot password" form reveals which emails exist. Counter-measures:

- **Rate-limit** sensitive endpoints (login, reset, OTP, search). A gateway, a reverse proxy, or Bucket4j in a filter does it.
- **Validate everything** with Bean Validation (`@Valid`, `@NotBlank`, `@Size`, `@Pattern`) on every request DTO.
- Ask "how would someone abuse this feature?" while designing it, not after launch.

### A05 Security misconfiguration

The easiest one to get wrong, and the cheapest to fix.

```yaml title="application-prod.yml"
management:
  endpoints:
    web:
      exposure:
        include: health,info          # ✅ not "*"
server:
  error:
    include-stacktrace: never         # ✅ default, never loosen it in prod
    include-message: never
    include-binding-errors: never
springdoc:
  api-docs.enabled: false             # ✅ Swagger UI off (or protected) in prod
  swagger-ui.enabled: false
spring:
  h2.console.enabled: false           # ✅ never in prod
```

- **Actuator**: expose only what you need and protect the rest (see the actuator topic). `heapdump` and `env` can contain secrets.
- **Default credentials**: change the generated `user` password, `admin/admin` seed data, and database defaults.
- **Stack traces** in HTTP responses reveal class names, library versions and SQL.
- **CORS**: `allowedOrigins("*")` with credentials is dangerous. List exact origins.
- **DevTools** must not be on the production classpath. Spring Boot disables it automatically for a fully packaged `java -jar`, but keep it `optional`/development-only.
- **Verbose headers**: strip `Server`/framework version banners at the proxy.

### A06 Vulnerable and outdated components

Your app is 5% your code and 95% other people's code.

- Use **Dependabot** or **Renovate** for automatic update pull requests.
- Run the **OWASP Dependency-Check** plugin (or Snyk, Trivy) in CI, and fail the build on high-severity CVEs.
- `mvn versions:display-dependency-updates` shows what is behind.
- Stay on a supported Spring Boot line. The Boot BOM manages compatible library versions, so overriding a version by hand (`<jackson.version>`) is a risk to be reviewed.
- **Lessons:** *Log4Shell* (2021) was a flaw in a logging library that allowed remote code execution by merely logging a malicious string. *Spring4Shell* (2022) was a flaw in data binding on certain JDK/Tomcat/WAR setups. Both were fixed fast, but only teams that could **update quickly** were safe. Know where each of your dependencies is, so you can patch in hours, not months.

### A07 Identification and authentication failures

- Hash with BCrypt/Argon2. Enforce a sensible minimum length (length beats complexity rules). Check passwords against breached lists if you can.
- **Throttle and lock** repeated failures. Offer **MFA** for important accounts.
- Use the **same message** for "no such user" and "wrong password" (`Bad credentials`) so attackers cannot discover valid accounts. Make password-reset responses equally uniform ("if the email exists, we sent a link").
- Cookies: `HttpOnly` (no JavaScript access), `Secure` (HTTPS only), `SameSite` (limits cross-site sending):

```yaml
server:
  servlet:
    session:
      cookie:
        http-only: true
        secure: true
        same-site: strict
      timeout: 30m
```

- Keep Spring Security's default **session fixation** protection, and invalidate the session on logout.

### A08 Software and data integrity failures

**Unsafe deserialization** turns bytes from outside into live objects, and sometimes into code execution.

```java
// ❌ bad: Java native deserialization of untrusted data
Object o = new ObjectInputStream(request.getInputStream()).readObject();

// ❌ bad: Jackson will instantiate ANY class named in the JSON
mapper.activateDefaultTyping(new LaissezFaireSubTypeValidator(),
                             ObjectMapper.DefaultTyping.NON_FINAL);

// ✅ good: plain JSON into your own DTOs, or an explicit allow-list
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({ @JsonSubTypes.Type(value = Card.class, name = "card"),
                @JsonSubTypes.Type(value = Bank.class, name = "bank") })
sealed interface Payment permits Card, Bank {}
```

If you must read Java serialization, use an `ObjectInputFilter` allow-list (or better, avoid it). Also protect your **supply chain**: use trusted registries, pin dependency versions, verify checksums or signatures where offered, and do not run `curl | bash` in builds.

### A09 Logging and monitoring failures

- Log **security events**: login success/failure, password changes, permission denials, admin actions. Spring publishes them as `AbstractAuthenticationEvent` and `AuthorizationDeniedEvent`. Listen with `@EventListener`.
- Include who, what, when and from where (user id, action, timestamp, IP).
- **Never log** passwords, tokens, card numbers or full personal data.
- Alert on spikes (failed logins, 403s). Logs nobody reads do not stop an attack.

### A10 Server-side request forgery (SSRF)

If your server fetches a URL that a user supplied (image import, webhook, link preview), an attacker can aim it at *your internal network*, or at the cloud metadata service (`http://169.254.169.254/...`), which hands out cloud credentials.

```java
// ❌ bad: fetches whatever the user says
restClient.get().uri(userUrl).retrieve().body(byte[].class);
```

```java
// ✅ good: allow-list scheme and host, then check the resolved address
private static final Set<String> ALLOWED_HOSTS =
        Set.of("images.example.com", "cdn.example.com");

static URI validate(String raw) throws Exception {
    URI uri = new URI(raw);
    if (!"https".equals(uri.getScheme())) throw new IllegalArgumentException("https only");
    String host = uri.getHost();
    if (host == null || !ALLOWED_HOSTS.contains(host.toLowerCase()))
        throw new IllegalArgumentException("host not allowed");
    for (InetAddress a : InetAddress.getAllByName(host)) {
        if (a.isAnyLocalAddress() || a.isLoopbackAddress()
                || a.isLinkLocalAddress() || a.isSiteLocalAddress())
            throw new IllegalArgumentException("internal address");
    }
    return uri;
}
```

```output
127.0.0.1 private=true
169.254.169.254 private=true
10.0.0.5 private=true
192.168.1.1 private=true
8.8.8.8 private=false
```

The output above is what the `InetAddress` checks say for sample IPs. Also **disable or re-validate redirects** (an allowed host could redirect to an internal one), set short timeouts and size limits, and use network-level egress rules as the real wall. On clouds, require the newer, token-based metadata service (IMDSv2).

### Mass assignment (over-posting)

Binding request JSON straight onto an entity lets clients set fields you never meant to expose.

```java
// ❌ bad: client sends {"name":"Eve","role":"ADMIN","enabled":true}
@PostMapping("/users")
User create(@RequestBody User user) { return repo.save(user); }

// ✅ good: a DTO lists exactly the allowed fields
public record CreateUserRequest(@NotBlank String name, @Email String email) {}

@PostMapping("/users")
UserResponse create(@Valid @RequestBody CreateUserRequest req) {
    User u = new User(req.name(), req.email());     // role/enabled set by the server
    return UserResponse.from(repo.save(u));
}
```

If you must expose an entity, mark sensitive fields with `@JsonIgnore` (never serialized or deserialized) or `@JsonProperty(access = JsonProperty.Access.READ_ONLY)` (output only). Responses are over-exposure's mirror image: return DTOs, not entities with `passwordHash`.

### XSS and security headers

**Cross-site scripting** means an attacker's JavaScript runs in your user's browser. A JSON API returning `Content-Type: application/json` is mostly safe, but the front end must still never insert API data with `innerHTML`. In server-rendered pages, use auto-escaping (`th:text`). Add headers as a safety net:

```java
http.headers(h -> h
    .contentSecurityPolicy(csp -> csp.policyDirectives(
        "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'"))
    .frameOptions(f -> f.deny())
    .referrerPolicy(r -> r.policy(
        ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
    .httpStrictTransportSecurity(hsts -> hsts.maxAgeInSeconds(31_536_000)));
```

| Header | Protects against |
|---|---|
| `Content-Security-Policy` | XSS: limits where scripts may load from |
| `X-Content-Type-Options: nosniff` | Browsers guessing a file type (on by default in Spring Security) |
| `X-Frame-Options` / `frame-ancestors` | Clickjacking (your page inside someone's iframe) |
| `Referrer-Policy` | Leaking URLs to other sites |
| `Strict-Transport-Security` | Downgrade to HTTP |
| `Cache-Control: no-store` | Sensitive pages cached (Spring Security adds it by default) |

(`ReferrerPolicyHeaderWriter` is in `org.springframework.security.web.header.writers`.) **CSRF** recap: keep it on for cookie/session apps, and turn it off only for stateless Bearer-token APIs.

### Small habits that matter

```java
// Timing-safe comparison of secrets (API keys, HMACs, tokens)
boolean ok = MessageDigest.isEqual(
        provided.getBytes(StandardCharsets.UTF_8),
        expected.getBytes(StandardCharsets.UTF_8));

// Unpredictable tokens: SecureRandom, not Random / UUID.randomUUID() for secrets
byte[] buf = new byte[32];
new SecureRandom().nextBytes(buf);
String token = Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
```

The `String.equals` method stops at the first different character, and the time it takes can leak how many characters matched. `MessageDigest.isEqual` takes constant time.

- Limit **page size** (`spring.data.web.pageable.max-page-size=100`) and **request size** (`spring.servlet.multipart.max-file-size`, `server.tomcat.max-http-form-post-size`, `server.max-http-request-header-size`), or one request can eat all your memory.
- Validate file uploads (type, size, name) and store them outside the web root (see the file upload topic).
- Beware of catastrophic regular expressions on user input (see the regex topic).
- Run the container as a **non-root user** on a minimal image:

```dockerfile
FROM eclipse-temurin:21-jre
RUN useradd --system --uid 10001 app
USER app
COPY target/app.jar /app/app.jar
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
```

- Give the **database user** only what the app needs. Not the owner and not superuser:

```sql
CREATE USER shop_app WITH PASSWORD '...';
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO shop_app;
-- schema changes run under a separate migration user (Flyway)
```

### Production security checklist

| ✔ | Area | Check |
|---|---|---|
| ✔ | Access control | `anyRequest().authenticated()` or `denyAll()` is the last rule. Ownership checked on every object id |
| ✔ | Transport | HTTPS only, HSTS on, `forward-headers-strategy` set behind a proxy |
| ✔ | Secrets | None in Git or images. Injected from env, a vault or mounted files. Rotated on leak |
| ✔ | Passwords | BCrypt/Argon2 via `PasswordEncoder`. Never logged. Lockout or rate limit on login |
| ✔ | Input | DTOs with `@Valid`. No entity binding. Parameterized queries. Allow-lists for sort/columns |
| ✔ | Output | DTO responses only. Generic error messages. `include-stacktrace=never` |
| ✔ | Actuator | Only `health,info` exposed, or secured on a separate port. No `heapdump`/`env` public |
| ✔ | Dev tools | Swagger, H2 console, DevTools off or protected in prod |
| ✔ | Sessions and cookies | `HttpOnly`, `Secure`, `SameSite`. CSRF on for sessions, off only for stateless APIs |
| ✔ | CORS | Exact origins, no `*` with credentials |
| ✔ | Headers | CSP, `nosniff`, frame options, referrer policy |
| ✔ | Dependencies | Dependabot/Renovate on. CVE scan in CI. Supported Boot version |
| ✔ | Deserialization | No Java native deserialization of untrusted data. No Jackson default typing |
| ✔ | SSRF | User-supplied URLs allow-listed. Internal and metadata ranges blocked |
| ✔ | Logging | Auth and admin events logged. No secrets or PII. Log injection sanitized |
| ✔ | Limits | Max page size, request and upload size, timeouts, rate limits |
| ✔ | Runtime | Container runs as non-root on a minimal image. DB user has least privilege |

## Edge cases & gotchas

### `permitAll` is a decision, not a default

A tempting fix for "I keep getting 401 in dev" is `anyRequest().permitAll()`. It sails into production because the code works. Keep a **deny-by-default** rule at the end, and make exceptions explicit and reviewed.

```java
// ❌ bad
.anyRequest().permitAll()
// ✅ good
.anyRequest().authenticated()
```

### Actuator `include=*` leaks the keys to the kingdom

`management.endpoints.web.exposure.include=*` exposes `env`, `configprops`, `heapdump`, `beans`, `mappings`, `threaddump` and more. A heap dump contains passwords and tokens in memory. Even with value masking, structure and hostnames leak. Expose what you need, secure the rest, or move management to its own port behind a firewall.

### Secrets in logs, URLs and error pages

A request logged as `POST /login?password=hunter2` puts the password in access logs. An exception message like `Failed to connect to jdbc:postgresql://db?user=app&password=...` can end up in a response. Keep secrets out of query strings, mask them in logs and never log the `Authorization` header.

### Validation on the client only

JavaScript validation is a convenience. Anyone can send raw HTTP with `curl`. Validate again on the server, with `@Valid` on every request body and `@Validated` on `@RequestParam`/`@PathVariable` constraints.

### Entities bound directly + `@JsonIgnore` forgotten on a new field

A developer adds `private boolean admin;` to `User`, and every endpoint that binds or returns `User` now exposes it. DTOs prevent this class of bug entirely, because a new entity field is invisible until someone adds it to a DTO on purpose.

### UUIDs are not authorization

Using random UUID ids makes URLs hard to guess, which is nice, but ids leak (emails, logs, referrers). Do the ownership check anyway.

### Unverified redirects

`redirect:` + a `returnUrl` parameter allows phishing through your trusted domain ("open redirect"). Only redirect to relative paths or an allow-list of hosts.

### Same error for different failures

"User not found" vs "Wrong password" lets attackers collect valid usernames. The same goes for response time. Keep Spring's `hideUserNotFoundExceptions` default, and do not add extra branches that respond faster for unknown users.

### Trusting `X-Forwarded-For` blindly

Rate limits and audit logs use the client IP. If the app trusts any `X-Forwarded-For` header, attackers invent their IP and dodge limits. Configure forwarding only from your known proxy and use `server.forward-headers-strategy` consciously.

### Security through obscurity and "internal" endpoints

"Nobody knows this URL" and "only our network can reach it" are not controls. SSRF, a compromised service or a misrouted gateway makes internal endpoints reachable. Authenticate service-to-service calls as well.

### Scanner noise vs real findings

Dependency scanners flag hundreds of CVEs, many not reachable in your usage. Do not ignore them all, and do not panic about all of them. Triage: is the vulnerable code path used, is it exposed, is there a fixed version? Suppress with a recorded reason, and re-check later.

## Recap

- Think in layers: deny by default, least privilege, validate input, escape output, and log security events.
- **Broken access control** is #1. Check ownership on every object, on the server, every time.
- Keep **secrets** out of code and images. Use env vars, mounted files or a vault, and rotate leaks.
- Prevent **injection** with parameters, allow-lists (sort, columns), argument lists (no shell) and restricted expression contexts.
- Use **DTOs**, never raw entities, to avoid mass assignment and data over-exposure.
- Lock down **configuration**: actuator, Swagger, H2 console, stack traces, CORS, DevTools.
- Patch **dependencies** continuously (Log4Shell and Spring4Shell are the lessons).
- Treat user-supplied URLs as dangerous (**SSRF**) and add security headers as a safety net.

## Check yourself

:::qa Why does `anyRequest().authenticated()` at the end of your rules matter?
It makes the policy deny-by-default for anonymous users: any endpoint you forgot to list requires login instead of being open. It must be the last rule because matching is first-match-wins. For stricter setups, end with `denyAll()` and list every allowed route.
:::

:::qa A controller accepts `@RequestBody User user` and saves it. What attack is possible and how do you prevent it?
Mass assignment: a client can add fields like `role` or `enabled` to the JSON and the framework sets them. Use a request DTO that contains only the allowed fields, set sensitive fields on the server, and optionally mark entity fields with `@JsonIgnore`.
:::

:::qa Your service downloads an image from a URL provided by the user. Name the attack and three defences.
Server-side request forgery (SSRF). Defences: allow-list schemes and hosts, resolve the host and block loopback, private, link-local (169.254.x.x metadata) addresses, disable or re-validate redirects, set timeouts and size limits, and restrict egress at the network level.
:::

:::qa Why use `MessageDigest.isEqual` instead of `equals` to compare an API key?
`equals` returns at the first differing character, so response time can reveal how much of the guess was right (a timing attack). `MessageDigest.isEqual` takes the same time regardless of where the difference is.
:::

:::qa What is wrong with `management.endpoints.web.exposure.include=*` in production?
It exposes sensitive endpoints such as `env`, `heapdump`, `threaddump`, `beans`, `configprops` that reveal configuration and memory content (including secrets). Expose only `health` and `info`, secure the rest, or use a separate management port that is not publicly reachable.
:::
