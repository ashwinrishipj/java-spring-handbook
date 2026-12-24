---
title: Spring Security Basics
summary: Authentication, authorization, the filter chain, users, password hashing, CSRF and sessions, and the traps that cause 401s and 403s.
level: intermediate
---

## Why do we need this?

Imagine a bank with no front desk. Anyone can walk in, open any drawer and take any file. Your API is that bank the moment it goes online. Every request raises two questions:

1. **Who are you?** This is *authentication*. You prove your identity with a password, a token or a certificate.
2. **What are you allowed to do?** This is *authorization*. A normal customer may view their own account. Only a manager may close someone else's.

You could answer both questions yourself with `if` statements at the top of every controller method:

```java
// ❌ bad: hand-rolled security, one forgotten line away from a breach
@GetMapping("/orders/{id}")
public Order get(@PathVariable Long id, @RequestHeader("X-User") String user) {
    if (user == null) throw new RuntimeException("login first");   // trusting a header?!
    return orderRepo.findById(id).orElseThrow();                   // no ownership check
}
```

That code trusts a header anyone can fake, stores passwords who-knows-how, and must be repeated on every endpoint. Miss one endpoint and you have a hole. Real attacks (session fixation, CSRF, timing attacks, brute force) are subtle, and each one took the industry years to understand.

**Spring Security** is the battle-tested answer. It sits *in front of* your controllers as a chain of servlet filters. It checks identity and permissions in one place, hashes passwords properly, blocks well-known attacks by default, and lets you describe your rules declaratively.

:::why
Security rules must be applied in one central place, by well-tested code, before any request reaches your business logic. Spring Security is that place.
:::

## The idea in plain words

Think of an office building with a security desk at the entrance.

- The **guard** (the filter chain) stops every visitor before they reach any room.
- The guard asks for an **ID badge** (authentication). The guard hands it to the **ID checker** (`AuthenticationManager`), who looks you up in the **employee directory** (`UserDetailsService`) and compares your **fingerprint** (a hashed password).
- Once you pass, you get a **visitor pass** with your name and your **permissions** (the `Authentication` object with its authorities). The pass stays with you for the visit (`SecurityContext`).
- At each door, a **door reader** (authorization rules) checks whether your pass opens *this* door.
- If you have no pass, the guard sends you to the login desk (**401**). If you have a pass but it does not open this door, you hear "not for you" (**403**).

```text
 HTTP request
     |
     v
 +----------------------------------------------------------+
 | Servlet container (Tomcat)                               |
 |   DelegatingFilterProxy (a bridge to Spring beans)       |
 |        |                                                 |
 |        v                                                 |
 |   FilterChainProxy  --- picks the first matching ---+    |
 |                                                     |    |
 |   SecurityFilterChain  <----------------------------+    |
 |     SecurityContextHolderFilter   (load context)         |
 |     HeaderWriterFilter            (security headers)     |
 |     CsrfFilter                    (CSRF token check)     |
 |     LogoutFilter                                         |
 |     UsernamePasswordAuthenticationFilter (form login)    |
 |     BasicAuthenticationFilter     (Authorization: Basic) |
 |     ExceptionTranslationFilter    (401 / 403 handling)   |
 |     AuthorizationFilter           (the door reader)      |
 +----------------------------------------------------------+
     |
     v
 DispatcherServlet -> your controller
```

## How it works

### Just add the starter

```xml title="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-security</artifactId>
</dependency>
```

Restart the app, and without writing any code:

- **Every endpoint is locked.** Browsers are redirected to a generated login page. Tools like `curl` get `401 Unauthorized`.
- A user named `user` exists. Its password is a random UUID printed once in the startup log:

```output
Using generated security password: 8e557245-73e2-4286-969a-ff57fe326336

This generated password is for development use only. Your security configuration must be updated before running your application in production.
```

- Both **form login** and **HTTP Basic** are enabled. Logout, CSRF protection, session fixation protection and security response headers are on too.

```bash
curl -i localhost:8080/hello                       # 401
curl -u user:8e557245-... localhost:8080/hello     # 200
```

This default is "deny everything". Your next job is to describe who may do what.

### The filter chain

Spring Security is built from **servlet filters**. A filter is code that runs before and after your controller (we cover plain filters in the filters and interceptors topic). The entry point is a single servlet filter, `DelegatingFilterProxy`. It hands every request to a Spring bean called `FilterChainProxy`. That bean holds one or more `SecurityFilterChain` objects and runs the **first** chain whose matcher fits the request. Each chain is an ordered list of filters (about 15 by default):

| Filter | Job |
|---|---|
| `SecurityContextHolderFilter` | Loads the `SecurityContext` (for example from the HTTP session) and clears it afterwards |
| `HeaderWriterFilter` | Adds headers like `X-Content-Type-Options` and `Cache-Control` |
| `CsrfFilter` | Rejects state-changing requests without a valid CSRF token |
| `LogoutFilter` | Handles `POST /logout` |
| `UsernamePasswordAuthenticationFilter` | Handles form login (`POST /login`) |
| `BasicAuthenticationFilter` | Reads `Authorization: Basic ...` |
| `ExceptionTranslationFilter` | Turns security exceptions into 401 (login redirect) or 403 |
| `AuthorizationFilter` | The last filter. It checks your rules (`authorizeHttpRequests`) |

You can see the real order by setting `logging.level.org.springframework.security=DEBUG`. The startup and request logs list the filters.

### The core vocabulary

| Type | Plain meaning |
|---|---|
| `Authentication` | The "visitor pass": who you are (`getPrincipal()`), proof (`getCredentials()`), permissions (`getAuthorities()`), and `isAuthenticated()` |
| `Principal` | The "who". Often a `UserDetails` object, sometimes just a username string |
| `GrantedAuthority` | One permission string, such as `ROLE_ADMIN` or `orders:write` |
| `SecurityContext` | Holder of the current `Authentication` |
| `SecurityContextHolder` | Static access to the context for the current thread (a `ThreadLocal`) |
| `AuthenticationManager` | "Please verify this login". The usual implementation is `ProviderManager` |
| `AuthenticationProvider` | One way of verifying. `DaoAuthenticationProvider` checks username and password against a `UserDetailsService` |
| `UserDetails` | Spring's view of a user: username, hashed password, authorities, and four status flags |
| `UserDetailsService` | One method: `loadUserByUsername(String)`. This is *your* directory lookup |
| `PasswordEncoder` | Hashes passwords and compares a raw password with a stored hash |

The login flow for form or basic auth is:

```text
UsernamePasswordAuthenticationFilter
   -> ProviderManager.authenticate(token)
      -> DaoAuthenticationProvider
           -> userDetailsService.loadUserByUsername(name)
           -> passwordEncoder.matches(rawPassword, user.getPassword())
           -> check locked / disabled / expired flags
   <- fully populated Authentication (with authorities)
-> stored in SecurityContext (and in the HTTP session)
```

### Configuring a `SecurityFilterChain`

Since Spring Security 5.7 (and required in 6), you do not extend `WebSecurityConfigurerAdapter`. You declare a **bean**:

```java title="SecurityConfig.java"
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain web(HttpSecurity http) throws Exception {
        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/", "/error", "/css/**", "/register").permitAll()
                .requestMatchers("/admin/**").hasRole("ADMIN")
                .requestMatchers(HttpMethod.DELETE, "/api/**").hasAuthority("orders:delete")
                .requestMatchers("/api/**").authenticated()
                .anyRequest().denyAll()                  // deny by default
            )
            .formLogin(form -> form
                .loginPage("/login").permitAll()
                .defaultSuccessUrl("/home", true))
            .httpBasic(Customizer.withDefaults())
            .logout(logout -> logout
                .logoutUrl("/logout")
                .logoutSuccessUrl("/login?logout")
                .deleteCookies("JSESSIONID"))
            .sessionManagement(sm -> sm
                .sessionFixation(fix -> fix.changeSessionId())
                .maximumSessions(1));
        return http.build();
    }
}
```

Rules are read **top to bottom, first match wins**. `permitAll()` means "everyone, even anonymous". `authenticated()` means "any logged-in user". `hasRole("ADMIN")` means "must have `ROLE_ADMIN`". The `HttpMethod` import is `org.springframework.http.HttpMethod`.

### Users: in-memory first, then the database

For demos and tests, an in-memory user store is enough:

```java
@Bean
UserDetailsService users(PasswordEncoder encoder) {
    UserDetails alice = User.withUsername("alice")
        .password(encoder.encode("secret"))
        .roles("USER").build();
    UserDetails admin = User.withUsername("admin")
        .password(encoder.encode("admin-secret"))
        .roles("ADMIN", "USER").build();
    return new InMemoryUserDetailsManager(alice, admin);
}

@Bean
PasswordEncoder passwordEncoder() {
    return PasswordEncoderFactories.createDelegatingPasswordEncoder();
}
```

For real apps, users live in a database. Here is a complete JPA-backed setup. First the entity:

```java title="AppUser.java"
@Entity
@Table(name = "app_user")
public class AppUser {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String username;

    @Column(nullable = false)
    private String password;          // always a HASH, never plain text

    private boolean enabled = true;
    private boolean locked = false;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "app_user_roles", joinColumns = @JoinColumn(name = "user_id"))
    @Column(name = "role")
    private Set<String> roles = new HashSet<>();   // "USER", "ADMIN" (no ROLE_ prefix)

    // getters and setters omitted
}

public interface AppUserRepository extends JpaRepository<AppUser, Long> {
    Optional<AppUser> findByUsername(String username);
    boolean existsByUsername(String username);
}
```

Then the `UserDetails` wrapper. It carries the `id` so controllers can use it later:

```java title="AppUserDetails.java"
public class AppUserDetails implements UserDetails {
    private final AppUser user;
    public AppUserDetails(AppUser user) { this.user = user; }

    public Long getId() { return user.getId(); }

    @Override public Collection<? extends GrantedAuthority> getAuthorities() {
        return user.getRoles().stream()
            .map(r -> new SimpleGrantedAuthority("ROLE_" + r))
            .toList();
    }
    @Override public String getPassword() { return user.getPassword(); }
    @Override public String getUsername() { return user.getUsername(); }
    @Override public boolean isAccountNonExpired()     { return true; }
    @Override public boolean isAccountNonLocked()      { return !user.isLocked(); }
    @Override public boolean isCredentialsNonExpired() { return true; }
    @Override public boolean isEnabled()               { return user.isEnabled(); }
}
```

And the lookup service:

```java title="AppUserDetailsService.java"
@Service
public class AppUserDetailsService implements UserDetailsService {
    private final AppUserRepository repo;
    public AppUserDetailsService(AppUserRepository repo) { this.repo = repo; }

    @Override
    public UserDetails loadUserByUsername(String username) {
        return repo.findByUsername(username)
            .map(AppUserDetails::new)
            .orElseThrow(() -> new UsernameNotFoundException("User not found"));
    }
}
```

Spring Boot wires this up for you. If there is exactly one `UserDetailsService` bean and one `PasswordEncoder` bean, it builds the `DaoAuthenticationProvider` on its own. Registration must **hash** the password:

```java title="RegistrationService.java"
@Service
public class RegistrationService {
    private final AppUserRepository repo;
    private final PasswordEncoder encoder;
    // constructor omitted

    @Transactional
    public void register(String username, String rawPassword) {
        if (repo.existsByUsername(username)) {
            throw new IllegalArgumentException("Username taken");
        }
        AppUser u = new AppUser();
        u.setUsername(username);
        u.setPassword(encoder.encode(rawPassword));   // ✅ hash on the way in
        u.getRoles().add("USER");
        repo.save(u);
    }
}
```

### Password hashing

Never store passwords, and never "encrypt" them (encryption can be reversed). Store a **slow, salted hash**. A salt is random data mixed in so the same password gives a different hash for each user.

```java
PasswordEncoder bcrypt = new BCryptPasswordEncoder();          // strength 10 by default
String hash = bcrypt.encode("secret");
// $2a$10$N9qo8uLOickgx2ZMRZoMye...   (different every time: random salt)
bcrypt.matches("secret", hash);                                // true
```

The recommended bean is the **delegating encoder**. It prefixes each hash with the algorithm id, so you can change algorithms later without breaking old users:

```text
{bcrypt}$2a$10$N9qo8uLOickgx2ZMRZoMye...
{argon2@SpringSecurity_v5_8}$argon2id$v=19$m=16384,t=2,p=1$...
{noop}plainTextForTestsOnly
```

| Encoder | Notes |
|---|---|
| `BCryptPasswordEncoder` | The classic default. Cost factor (strength) 4 to 31, each +1 doubles the work. Pick a value that takes ~100–300 ms on your server |
| `Argon2PasswordEncoder` | Memory-hard, so it is harder to attack with GPUs. Needs the BouncyCastle library. Use `Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8()` |
| `Pbkdf2PasswordEncoder` / `SCryptPasswordEncoder` | Valid alternatives |
| `NoOpPasswordEncoder` | Plain text. Deprecated. For throwaway tests only |

### Roles vs authorities

An **authority** is any permission string. A **role** is just an authority with the prefix `ROLE_`. So these are equal:

```java
.hasRole("ADMIN")              // checks for authority "ROLE_ADMIN"
.hasAuthority("ROLE_ADMIN")    // the same thing
.hasAuthority("orders:write")  // a fine-grained permission, no prefix
```

A common design is: roles are coarse job titles (`ADMIN`, `SUPPORT`), authorities are fine actions (`orders:delete`). Users get roles, roles map to authorities.

### Getting the current user

```java
@GetMapping("/me")
public Map<String, Object> me(@AuthenticationPrincipal AppUserDetails me,
                              Authentication auth, Principal principal) {
    return Map.of(
        "id", me.getId(),                         // your own UserDetails class
        "name", principal.getName(),              // just the username
        "authorities", auth.getAuthorities().toString());
}

// anywhere, same thread:
Authentication a = SecurityContextHolder.getContext().getAuthentication();
```

`@AuthenticationPrincipal` injects the principal object directly, which is the cleanest option in controllers. In services, prefer to pass the user in as a parameter. It is easier to test than reading a static holder.

### CSRF, sessions and statelessness

**CSRF** (Cross-Site Request Forgery): you are logged into `bank.com`, and your browser stores a session cookie. You then visit `evil.com`, which contains a hidden form that POSTs to `bank.com/transfer`. Browsers attach `bank.com` cookies automatically, so the bank sees a valid session and moves the money. Spring Security defends by requiring a secret **CSRF token** on every `POST`, `PUT`, `PATCH` and `DELETE`. The token is not a cookie, so `evil.com` cannot attach it. Thymeleaf forms include it automatically. For a single-page app you read it from the `XSRF-TOKEN` cookie (`CookieCsrfTokenRepository.withHttpOnlyFalse()`) and send it as the `X-XSRF-TOKEN` header.

The attack only works because cookies are attached *automatically*. If your API uses `Authorization: Bearer ...` headers (which the browser never adds by itself), CSRF cannot happen, so stateless token APIs turn CSRF protection off:

```java
http
  .csrf(csrf -> csrf.disable())                       // only for stateless token APIs!
  .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
```

| | Session-based | Stateless (token) |
|---|---|---|
| State lives | On the server (`JSESSIONID`) | In the token the client sends each time |
| Credential carrier | Cookie (automatic) | `Authorization` header (manual) |
| CSRF protection | **Required** | Not needed |
| Scaling | Needs sticky sessions or a shared session store | Any instance can serve any request |
| Revocation | Easy (delete session) | Hard (see the JWT topic) |

### Multiple filter chains

You can have different rules for different parts of the app, such as a stateless `/api/**` and a form-login website:

```java
@Bean @Order(1)
SecurityFilterChain api(HttpSecurity http) throws Exception {
    http.securityMatcher("/api/**")
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .httpBasic(Customizer.withDefaults())
        .csrf(c -> c.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
    return http.build();
}

@Bean @Order(2)
SecurityFilterChain web(HttpSecurity http) throws Exception {   // no securityMatcher = catch-all
    http.authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .formLogin(Customizer.withDefaults());
    return http.build();
}
```

`FilterChainProxy` tries chains in `@Order`. The first whose `securityMatcher` fits wins. The catch-all must be last.

### Testing

Add `spring-security-test` (test scope):

```java
@WebMvcTest(OrderController.class)
@Import(SecurityConfig.class)
class OrderControllerTest {
    @Autowired MockMvc mvc;

    @Test void anonymousGets401() throws Exception {
        mvc.perform(get("/api/orders")).andExpect(status().isUnauthorized());
    }

    @Test @WithMockUser(roles = "USER")
    void userCanRead() throws Exception {
        mvc.perform(get("/api/orders")).andExpect(status().isOk());
    }

    @Test @WithMockUser(roles = "USER")
    void postNeedsCsrfToken() throws Exception {
        mvc.perform(post("/api/orders").with(csrf())          // adds a valid CSRF token
                .contentType("application/json").content("{}"))
           .andExpect(status().isCreated());
    }
}
```

`@WithMockUser` fakes a logged-in user without touching `UserDetailsService`. For JWT resource servers use `.with(jwt().authorities(new SimpleGrantedAuthority("SCOPE_read")))`. See the testing topic for more.

## Edge cases & gotchas

### The first matching rule wins, so order matters

```java
// ❌ bad: the broad rule hides the specific one
.authorizeHttpRequests(auth -> auth
    .requestMatchers("/api/**").authenticated()
    .requestMatchers("/api/public/**").permitAll()      // never reached!
    .anyRequest().permitAll())
```

`/api/public/info` matches `/api/**` first, so it requires login. Put **specific rules first, general rules last**, and `anyRequest()` at the very end. Spring Security even throws at startup if you put another matcher *after* `anyRequest()`: `Can't configure requestMatchers after anyRequest`.

:::edge
Surprise: you might think "most specific wins". It does not. It is purely **top-to-bottom, first match wins**.
:::

### `permitAll()` still goes through the filter chain

`permitAll()` means "no authorization needed". It does **not** skip the filters. CSRF checks, security headers, session handling and any custom filter you added still run. A `POST` to a `permitAll` endpoint still fails with 403 if the CSRF token is missing. And a broken JWT filter can still reject a public URL.

If you want a path fully outside security (rarely wise), the old way was `web.ignoring()`:

```java
@Bean
WebSecurityCustomizer ignore() {
    return web -> web.ignoring().requestMatchers("/static-docs/**");
}
```

That removes *all* protection, including security headers and the `SecurityContext`, and Spring warns against it. Prefer `permitAll()`. For static files, use `PathRequest.toStaticResources().atCommonLocations()` with `permitAll()`.

### 403 right after adding Spring Security (CSRF)

You add the starter, call `POST /api/items` from Postman and get **403 Forbidden**, even with correct credentials. The cause is CSRF protection, which is on by default and expects a token. For a browser app, send the token. For a stateless API that uses Bearer tokens, disable CSRF *on that chain*. In tests, use `.with(csrf())`.

### 401 vs 403 are different things

| Status | Meaning | Typical cause |
|---|---|---|
| **401 Unauthorized** | "I don't know who you are" (really *unauthenticated*) | No or wrong credentials/token |
| **403 Forbidden** | "I know who you are, and you may not do this" | Missing role, or failed CSRF check |

When you debug, ask "did the app recognize me?" Logged in and still seeing 403 means a role or CSRF problem. Seeing 401 or a redirect to `/login` means authentication failed.

### `There is no PasswordEncoder mapped for the id "null"`

```text
java.lang.IllegalArgumentException: There is no PasswordEncoder mapped for the id "null"
```

The default encoder is the *delegating* one, and it reads the `{id}` prefix. A stored password like `secret` has no `{bcrypt}` prefix, so it fails. Fixes:

- Store hashes created by the same encoder (`encoder.encode(...)` adds `{bcrypt}`).
- If you declare `new BCryptPasswordEncoder()` as your `PasswordEncoder` bean, you must store *raw* bcrypt hashes (`$2a$...`) with no prefix.
- For demo users, write `{noop}secret`. Never do this in production.

### `hasRole("ROLE_ADMIN")` is a bug

```java
.requestMatchers("/admin/**").hasRole("ROLE_ADMIN")   // ❌ looks for ROLE_ROLE_ADMIN
```

`hasRole` adds `ROLE_` for you. Spring Security 6 catches this when the rule is built and throws an `IllegalArgumentException` that says the role should not start with `ROLE_` since it is automatically inserted. Write `hasRole("ADMIN")` or `hasAuthority("ROLE_ADMIN")`. The mirror image also bites: if your authorities are stored as `ADMIN` without prefix, `hasRole("ADMIN")` never matches.

### Never store or log the plain password

Always call `encoder.encode(raw)` before saving. If you skip it, the next login fails. Worse, the database now holds real passwords. Also avoid logging request bodies on `/login` and `/register`.

### Password-hash details: 72 bytes, cost, upgrades

- BCrypt only uses the first **72 bytes** of the password. Anything longer is ignored. Cap your password length (for example 64 characters), or pre-hash long inputs.
- Raise the cost factor over time as hardware gets faster. Old hashes still work because the cost is stored inside the hash.
- Use `PasswordEncoder.upgradeEncoding(hash)`. It returns `true` when a stored hash is weaker than your current settings. With the delegating encoder and a `UserDetailsPasswordService` bean, Spring can **re-hash on next successful login**, so you migrate users silently.

### User enumeration and timing

If the login page says "no such user" for a wrong name and "wrong password" for a wrong password, attackers can learn which usernames exist. Spring's `DaoAuthenticationProvider` helps: `hideUserNotFoundExceptions` is `true` by default, so both cases become `BadCredentialsException` ("Bad credentials"). It also runs a dummy hash comparison when the user does not exist, so response *time* does not give it away. Do not undo this by throwing custom, more specific errors, and keep your registration and password-reset forms from revealing "this email is taken" in the same careless way.

### Account status flags

`UserDetails` has four booleans: `isEnabled`, `isAccountNonLocked`, `isAccountNonExpired`, `isCredentialsNonExpired`. If any is false, login fails with `DisabledException`, `LockedException`, `AccountExpiredException` or `CredentialsExpiredException`. A common bug is returning `false` from all four in a hurried `UserDetails` implementation (IDE-generated stubs return `false`). Then nobody can log in, even with the right password.

### Static resources and `/error` are secured too

Your CSS returns a login redirect. Your validation error page returns 401. Why? `/error` is a normal URL, and Spring Security 6 applies authorization to **every dispatch type**, including the internal forward to `/error`. So an exception in a public controller can turn into a confusing 401 or 403. Permit it:

```java
.requestMatchers("/error").permitAll()
.requestMatchers(PathRequest.toStaticResources().atCommonLocations()).permitAll()
```

### H2 console: frames, CSRF and the matcher error

The H2 console runs in an HTML frame and uses its own servlet. Spring denies framing by default (`X-Frame-Options: DENY`), so you see a blank page. And with several servlets on the classpath, `requestMatchers("/h2-console/**")` fails at startup:

```text
This method cannot decide whether these patterns are Spring MVC patterns or not.
If this endpoint is a Spring MVC endpoint, please use requestMatchers(MvcRequestMatcher);
otherwise, please use requestMatchers(AntPathRequestMatcher).
```

Dev-only fix:

```java
.authorizeHttpRequests(a -> a.requestMatchers(PathRequest.toH2Console()).permitAll()
                              .anyRequest().authenticated())
.csrf(c -> c.ignoringRequestMatchers(PathRequest.toH2Console()))
.headers(h -> h.frameOptions(f -> f.sameOrigin()))
```

`PathRequest` is `org.springframework.boot.autoconfigure.security.servlet.PathRequest`. Never expose the H2 console in production.

### The `SecurityContext` is thread-bound

`SecurityContextHolder` stores data in a `ThreadLocal`. A new thread does not see it:

```java
@Async
public void report() {
    var auth = SecurityContextHolder.getContext().getAuthentication();   // null!
}
```

The same happens with `new Thread(...)`, `CompletableFuture.supplyAsync(...)` and parallel streams. Fixes: wrap your executor with `DelegatingSecurityContextExecutor` (or define a `DelegatingSecurityContextAsyncTaskExecutor` for `@Async`), wrap tasks with `DelegatingSecurityContextRunnable`, or simply **pass the needed user id as a parameter**. The last one is the most robust.

### Matching `/admin` vs `/admin/`

Spring Framework 6 no longer treats `/admin` and `/admin/` as the same URL. A `@GetMapping("/admin")` answers `/admin` only. Spring Security's `requestMatchers("/admin")` follows the same MVC rules when Spring MVC is on the classpath, so the two agree. Problems appear when you mix matcher styles, use another servlet (H2, a custom servlet), or hit one rule with `/admin` and another with `/admin/`. If you want both, write both patterns, or use `/admin/**` (which matches `/admin` as well as everything below). Use `requestMatchers(...)`. The old `antMatchers` and `mvcMatchers` were removed in Spring Security 6.

### Custom login controllers must save the context

In Spring Security 6, `SecurityContextHolderFilter` *loads* the context but no longer *saves* it automatically. If you authenticate manually in your own controller, save it yourself, or the user is "logged in" for one request only:

```java
Authentication auth = authManager.authenticate(
    UsernamePasswordAuthenticationToken.unauthenticated(user, pass));
SecurityContext ctx = SecurityContextHolder.createEmptyContext();
ctx.setAuthentication(auth);
SecurityContextHolder.setContext(ctx);
new HttpSessionSecurityContextRepository().saveContext(ctx, request, response);
```

### Session fixation, concurrent sessions and cookies

Session fixation is an attack where the attacker plants a known session id before you log in, and then rides on it afterwards. Spring's default fixes this by issuing a **new session id on login** (`changeSessionId`). Leave it on. Remember that sessions mean CSRF protection is needed, and cookies should be `HttpOnly` and `Secure` (`server.servlet.session.cookie.http-only=true`, `server.servlet.session.cookie.secure=true`).

### `@Secured` vs `@PreAuthorize`

`@Secured("ROLE_ADMIN")` is the old, simple style: roles only, no expressions, and it is off unless you write `@EnableMethodSecurity(securedEnabled = true)`. `@PreAuthorize("hasRole('ADMIN') and #id == principal.id")` supports SpEL and is on by default with `@EnableMethodSecurity`. Prefer `@PreAuthorize`. See the OAuth2 and method security topic for the full story. Never use `@EnableGlobalMethodSecurity`, which is deprecated.

### CORS must run before security

A browser sends a preflight `OPTIONS` request *without* credentials. If security rejects it, the real request never happens, and you see a "CORS error" that is really a 401. Enable `http.cors(Customizer.withDefaults())` with a `CorsConfigurationSource` bean, so the CORS filter runs first. Details are in the filters, interceptors and CORS topic.

### Actuator endpoints need their own rules

With Spring Security present, actuator endpoints are secured like everything else, but you often want `/actuator/health` public and the rest restricted. Use `EndpointRequest.toAnyEndpoint()` or `EndpointRequest.to("health")` matchers. See the actuator topic.

### Brute force and lockout

The default login has no attempt limit. An attacker can try millions of passwords. Add one or more of: a per-IP/per-user rate limit (a filter with Bucket4j, or the API gateway), a temporary lock after N failures (listen to `AuthenticationFailureBadCredentialsEvent`, then set `locked` on the user), and MFA. Lockout can itself be abused to lock real users out, so prefer short, expiring locks.

## Recap

- Spring Security is a **chain of servlet filters** in front of your controllers. The first matching `SecurityFilterChain` handles each request.
- Authentication answers "who are you" (401 if it fails). Authorization answers "may you" (403 if it fails).
- Define a `SecurityFilterChain` **bean** with the lambda DSL. Rules are **first match wins**: specific first, `anyRequest()` last.
- Store users with a `UserDetailsService`. Always hash passwords with a `PasswordEncoder` (delegating `{bcrypt}` is the default choice). Hash on registration.
- `hasRole("ADMIN")` means authority `ROLE_ADMIN`. Never write `ROLE_` inside `hasRole`.
- Sessions need CSRF protection. Stateless Bearer-token APIs disable CSRF and use `SessionCreationPolicy.STATELESS`.
- `SecurityContextHolder` is thread-bound. Pass the user explicitly or use the `DelegatingSecurityContext...` wrappers for async work.
- Test with `@WithMockUser` and `with(csrf())`.

## Check yourself

:::qa You added `spring-boot-starter-security` and now `POST /api/items` returns 403 with valid credentials. Why, and what are the fixes?
CSRF protection is on by default and the request had no CSRF token, so `CsrfFilter` rejected it (the user is known, hence 403, not 401). For a browser session app, send the token. For a stateless token API, call `csrf(csrf -> csrf.disable())` together with `SessionCreationPolicy.STATELESS`. In tests, add `.with(csrf())`.
:::

:::qa What is wrong with this configuration?
`.requestMatchers("/api/**").authenticated().requestMatchers("/api/public/**").permitAll()`

The first match wins, so `/api/public/**` is already matched by `/api/**` and still requires login. The second rule is dead code. Put the specific `/api/public/**` rule first.
:::

:::qa A user logs in with the right password but gets "Bad credentials" and the stored value is `secret123`. Another time you see `There is no PasswordEncoder mapped for the id "null"`. What is the common root cause?
The stored password was not produced by the configured `PasswordEncoder` (it was saved raw, or without the `{bcrypt}` prefix the delegating encoder expects). Always save `passwordEncoder.encode(raw)` at registration, or match the encoder bean to the stored format.
:::

:::qa Why does `SecurityContextHolder.getContext().getAuthentication()` return null inside an `@Async` method?
The holder uses a `ThreadLocal`. The async method runs on a different thread that never received the context. Wrap the executor with the `DelegatingSecurityContext...` classes, or pass the user's id or name as a method parameter.
:::

:::qa Is `permitAll()` the same as skipping the filter chain?
No. The request still passes through every filter (CSRF, headers, session, your custom filters). `permitAll()` only tells the final `AuthorizationFilter` not to demand authentication. `web.ignoring()` skips the chain entirely, which also removes security headers, and is discouraged.
:::
