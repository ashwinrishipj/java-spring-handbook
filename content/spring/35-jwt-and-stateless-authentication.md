---
title: JWT & Stateless Authentication
summary: How signed tokens replace server sessions: anatomy, a full Spring Security implementation, refresh tokens, and the attacks to avoid.
level: advanced
---

## Why do we need this?

Classic web login works with a **session**. You log in, the server creates a record ("user 42 is logged in") in its memory and gives your browser a cookie with the record's id. On every request the server looks the id up.

That works well for one server and one browser. It hurts when:

- You run **five instances** behind a load balancer. Instance 3 has never heard of the session that instance 1 created. You need sticky sessions or a shared store such as Redis.
- Clients are **mobile apps, single-page apps or other services**, not just browsers. Cookies are awkward for them.
- You have **microservices**. Does every service call the session store for every request?

```text
Session:  client --cookie(id)--> server --lookup--> session store ("who is id 8f3a?")
Token:    client --Bearer token--> any server (the token itself says who you are, signed)
```

A **JSON Web Token (JWT)** flips the idea. After login the server hands you a small signed document that says "this is user 42, roles USER, valid until 10:15". On every request you show the document. Any server that knows the signing key can check the signature and trust the content, with no lookup and no shared memory.

:::why
A JWT lets any server verify "who is calling" by checking a signature, so the server keeps no session state and scales out freely. The price is that you cannot easily take a token back before it expires.
:::

## The idea in plain words

A JWT is like a **concert wristband** with your seat printed on it, stamped with a hologram that only the venue can make. Staff at any gate glance at the hologram (signature check) and the printed seat (claims). They do not call the box office.

Two consequences follow, and most JWT mistakes come from forgetting one of them:

1. The wristband is **readable by everyone**. Signing is not hiding. Never print secrets on it.
2. Once issued, the wristband is **valid until its expiry time**, even if you lose your ticket rights at the box office. To take one back early you need a list of cancelled wristbands, and that list is state again.

Because of the second point, real systems use **two** tokens:

- A short-lived **access token** (5–15 minutes) sent with every API call.
- A long-lived **refresh token** (days) used only to get a new access token. It is stored on the server, so it can be revoked.

```text
 login (user+pass)  --->  access token (15 min) + refresh token (7 days)
 API call           --->  Authorization: Bearer <access>
 access expired?    --->  POST /auth/refresh with refresh token -> new access (+ new refresh)
```

## How it works

### JWT anatomy

A JWT is three base64url strings separated by dots: `header.payload.signature`.

```text
eyJhbGciOiJIUzI1NiJ9 . eyJzdWIiOiJhbGljZSIsInJvbGVzIjpbIlVTRVIiXSwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE3MDAwMDA5MDB9 . 3q9...signature
```

Decoded:

```json
// header
{ "alg": "HS256", "typ": "JWT" }

// payload (the "claims")
{ "sub": "alice", "roles": ["USER"], "iss": "https://api.example.com",
  "aud": "shop-api", "iat": 1700000000, "exp": 1700000900 }
```

The signature is `HMAC-SHA256(base64url(header) + "." + base64url(payload), secret)`. Change one character in the payload and the signature no longer matches.

| Claim | Meaning |
|---|---|
| `sub` | Subject: who the token is about (user id or username) |
| `iss` | Issuer: who created it |
| `aud` | Audience: which API it is meant for |
| `iat` | Issued at (**seconds** since 1970) |
| `exp` | Expiry (**seconds** since 1970) |
| `nbf` | Not valid before |
| `jti` | Unique id of this token, handy for revocation lists |
| `roles` etc. | Your own custom claims |

:::warn Base64 is not encryption
Paste any JWT into a decoder and you can read every claim. Never put passwords, card numbers or personal data in the payload. If you truly need a secret payload, you want JWE (encrypted JWT), which is rarely the right tool.
:::

### Signing algorithms

| Algorithm | Key | Who can create tokens | Who can verify |
|---|---|---|---|
| **HS256** (HMAC) | One shared secret | Anyone holding the secret | Anyone holding the secret |
| **RS256** (RSA) | Private + public key pair | Only the private-key holder | Anyone with the public key |
| **ES256** (ECDSA) | Private + public key pair | Only the private-key holder | Anyone with the public key |

Use HS256 when one app both issues and checks its own tokens. Use RS256/ES256 when **many services verify** tokens issued by one identity provider. The verifiers get only the public key, so a compromised verifier cannot forge tokens. For HS256 the secret must be at least 256 bits (32 bytes) of randomness. Modern libraries refuse shorter keys.

### Implementation 1: `JwtService` with JJWT 0.12.x

```xml title="pom.xml"
<dependency><groupId>io.jsonwebtoken</groupId><artifactId>jjwt-api</artifactId><version>0.12.6</version></dependency>
<dependency><groupId>io.jsonwebtoken</groupId><artifactId>jjwt-impl</artifactId><version>0.12.6</version><scope>runtime</scope></dependency>
<dependency><groupId>io.jsonwebtoken</groupId><artifactId>jjwt-jackson</artifactId><version>0.12.6</version><scope>runtime</scope></dependency>
```

```yaml title="application.yml"
app:
  jwt:
    secret: ${JWT_SECRET}            # base64 of 32+ random bytes, from env or secret store
    issuer: https://api.example.com
    access-ttl: 15m
    refresh-ttl: 7d
```

Generate a secret once with `openssl rand -base64 32` and put it in your environment or secret manager. Do not commit it.

```java title="JwtProperties.java"
@ConfigurationProperties(prefix = "app.jwt")
public record JwtProperties(String secret, String issuer,
                            Duration accessTtl, Duration refreshTtl) {}
```

```java title="JwtService.java"
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

@Service
public class JwtService {

    private final JwtProperties props;
    private final SecretKey key;

    public JwtService(JwtProperties props) {
        this.props = props;
        this.key = Keys.hmacShaKeyFor(Decoders.BASE64.decode(props.secret()));
    }

    public String generateAccessToken(UserDetails user) {
        Instant now = Instant.now();
        return Jwts.builder()
            .issuer(props.issuer())
            .subject(user.getUsername())
            .claim("roles", user.getAuthorities().stream()
                    .map(GrantedAuthority::getAuthority).toList())
            .id(UUID.randomUUID().toString())
            .issuedAt(Date.from(now))
            .expiration(Date.from(now.plus(props.accessTtl())))
            .signWith(key)                      // HS256 chosen from the key size
            .compact();
    }

    /** Throws JwtException (expired, malformed, bad signature...) if invalid. */
    public Claims parse(String token) {
        return Jwts.parser()
            .verifyWith(key)                    // pins the key (and so the algorithm family)
            .requireIssuer(props.issuer())
            .clockSkewSeconds(30)
            .build()
            .parseSignedClaims(token)           // "Signed" = refuses unsigned tokens
            .getPayload();
    }
}
```

Enable the properties class with `@ConfigurationPropertiesScan` or `@EnableConfigurationProperties(JwtProperties.class)`. Notice `Date.from(Instant)`: JJWT turns it into **seconds** for `exp`. Two details matter: `parseSignedClaims` rejects unsigned tokens, and `verifyWith(key)` means only your key is trusted.

### Implementation 2: the filter

The filter runs on each request. It reads the header, validates the token and, if valid, puts an `Authentication` into the `SecurityContext`. Everything after that (`authenticated()`, `hasRole`, `@AuthenticationPrincipal`) works as usual.

```java title="JwtAuthenticationFilter.java"
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    public JwtAuthenticationFilter(JwtService jwtService) { this.jwtService = jwtService; }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
            throws ServletException, IOException {

        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7);
            try {
                Claims claims = jwtService.parse(token);
                @SuppressWarnings("unchecked")
                List<String> roles = claims.get("roles", List.class);
                var authorities = roles.stream()
                        .<GrantedAuthority>map(SimpleGrantedAuthority::new).toList();

                var auth = UsernamePasswordAuthenticationToken
                        .authenticated(claims.getSubject(), null, authorities);
                auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                SecurityContextHolder.getContext().setAuthentication(auth);
            } catch (JwtException | IllegalArgumentException e) {
                SecurityContextHolder.clearContext();   // stay anonymous
                // do NOT throw: the entry point answers 401 where login is required
            }
        }
        chain.doFilter(request, response);
    }
}
```

`OncePerRequestFilter` guarantees one run per request even with forwards. The `import jakarta.servlet.*` types are used (Spring Boot 3).

### Implementation 3: the filter chain

```java title="SecurityConfig.java"
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain api(HttpSecurity http, JwtAuthenticationFilter jwtFilter,
                            AuthenticationEntryPoint entryPoint,
                            AccessDeniedHandler deniedHandler) throws Exception {
        http
            .csrf(csrf -> csrf.disable())                         // Bearer header, no cookies
            .cors(Customizer.withDefaults())
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/auth/**", "/error").permitAll()
                .requestMatchers("/admin/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint(entryPoint)             // 401
                .accessDeniedHandler(deniedHandler))              // 403
            .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    @Bean
    AuthenticationManager authenticationManager(AuthenticationConfiguration cfg)
            throws Exception {
        return cfg.getAuthenticationManager();
    }

    @Bean PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }
}
```

The `UserDetailsService` is the same JPA-backed one from the Spring Security basics topic.

### Implementation 4: JSON 401 and 403 responses

By default you get an empty 401/403 or an HTML page. APIs should answer with JSON:

```java title="SecurityErrorHandlers.java"
@Component
public class JsonAuthenticationEntryPoint implements AuthenticationEntryPoint {
    @Override
    public void commence(HttpServletRequest req, HttpServletResponse res,
                         AuthenticationException ex) throws IOException {
        res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.getWriter().write("{\"error\":\"unauthorized\",\"message\":\"Missing or invalid token\"}");
    }
}

@Component
public class JsonAccessDeniedHandler implements AccessDeniedHandler {
    @Override
    public void handle(HttpServletRequest req, HttpServletResponse res,
                       AccessDeniedException ex) throws IOException {
        res.setStatus(HttpServletResponse.SC_FORBIDDEN);
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        res.getWriter().write("{\"error\":\"forbidden\",\"message\":\"Not allowed\"}");
    }
}
```

`@RestControllerAdvice` cannot catch these. Security exceptions are thrown in filters, *before* Spring MVC runs. That is why they need their own handlers.

### Implementation 5: login and refresh

```java title="AuthController.java"
public record LoginRequest(@NotBlank String username, @NotBlank String password) {}
public record TokenResponse(String accessToken, String tokenType, long expiresIn) {}

@RestController
@RequestMapping("/auth")
public class AuthController {

    private final AuthenticationManager authManager;
    private final JwtService jwtService;
    private final RefreshTokenService refreshTokens;
    private final UserDetailsService userDetailsService;
    // constructor omitted

    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(@Valid @RequestBody LoginRequest req) {
        Authentication auth = authManager.authenticate(
            UsernamePasswordAuthenticationToken.unauthenticated(req.username(), req.password()));
        UserDetails user = (UserDetails) auth.getPrincipal();

        String access = jwtService.generateAccessToken(user);
        String refresh = refreshTokens.issue(user.getUsername());   // stored hashed in DB

        ResponseCookie cookie = ResponseCookie.from("refresh_token", refresh)
            .httpOnly(true).secure(true).sameSite("Strict")
            .path("/auth/refresh").maxAge(Duration.ofDays(7)).build();

        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, cookie.toString())
            .body(new TokenResponse(access, "Bearer", 900));
    }

    @PostMapping("/refresh")
    public ResponseEntity<TokenResponse> refresh(
            @CookieValue("refresh_token") String presented) {
        RefreshResult r = refreshTokens.rotate(presented);   // validate, revoke old, issue new
        UserDetails user = userDetailsService.loadUserByUsername(r.username());
        String access = jwtService.generateAccessToken(user);

        ResponseCookie cookie = ResponseCookie.from("refresh_token", r.newToken())
            .httpOnly(true).secure(true).sameSite("Strict")
            .path("/auth/refresh").maxAge(Duration.ofDays(7)).build();
        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, cookie.toString())
            .body(new TokenResponse(access, "Bearer", 900));
    }
}
```

A wrong password makes `authenticate` throw `BadCredentialsException`. Map that to 401 in your `@RestControllerAdvice` (it happens inside the controller, so MVC advice *does* see it).

### Refresh tokens: how to do them safely

```text
refresh_token table:  id | user | token_hash | family_id | expires_at | revoked | replaced_by
```

- Generate the refresh token with `SecureRandom` (a long random string, not a JWT, unless you want one) and store only its **hash**, like a password.
- On `/auth/refresh`: look it up by hash; check it is not expired or revoked; **revoke it and issue a new pair** (*rotation*).
- **Reuse detection**: if a token that is already revoked shows up again, someone copied it. Revoke the entire family so the thief and the real user are both logged out.
- **Logout** = revoke the refresh token server-side, and let the client drop the access token (it dies in minutes).

### The built-in alternative: Spring's resource server

Writing your own filter is educational, but for production Spring has a vetted implementation built on the Nimbus library:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-oauth2-resource-server</artifactId>
</dependency>
```

```java
@Bean
SecurityFilterChain api(HttpSecurity http) throws Exception {
    http
        .csrf(csrf -> csrf.disable())
        .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(a -> a.requestMatchers("/auth/**").permitAll()
                                     .anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()));
    return http.build();
}
```

Tell it how to verify tokens. For an external identity provider:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://idp.example.com/realms/shop   # discovers the public keys
          # or: jwk-set-uri: https://idp.example.com/.well-known/jwks.json
```

For your own HS256 secret, declare a decoder bean that pins the algorithm:

```java
@Bean
JwtDecoder jwtDecoder(JwtProperties props) {
    SecretKey key = Keys.hmacShaKeyFor(Decoders.BASE64.decode(props.secret()));
    NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key)
            .macAlgorithm(MacAlgorithm.HS256).build();
    decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(props.issuer()));
    return decoder;
}
```

By default Spring maps the `scope` claim to authorities with a `SCOPE_` prefix. To use your own `roles` claim as `ROLE_...`:

```java
@Bean
JwtAuthenticationConverter jwtAuthenticationConverter() {
    var granted = new JwtGrantedAuthoritiesConverter();
    granted.setAuthoritiesClaimName("roles");
    granted.setAuthorityPrefix("ROLE_");
    var converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(granted);
    return converter;
}
// then: .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(jwtAuthenticationConverter())))
```

The OAuth2 topic covers the identity-provider side in detail.

### Where does the client keep the token?

| Storage | Stolen by XSS? | Needs CSRF protection? | Notes |
|---|---|---|---|
| JavaScript memory (variable) | Hard to steal persistently | No | Lost on page reload, so pair it with a refresh cookie |
| `localStorage` / `sessionStorage` | **Yes**, any injected script can read it | No | Convenient but risky |
| `HttpOnly; Secure; SameSite` cookie | No (JS cannot read it) | **Yes** if sent automatically (`SameSite=Strict/Lax` helps a lot) | Good home for the refresh token |

A common balanced design: access token in memory, refresh token in an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/auth/refresh`.

## Edge cases & gotchas

### You cannot revoke a JWT before it expires

The server keeps no state, so "log this user out everywhere" or "this employee was fired" has no direct answer. Your options and their trade-offs:

| Strategy | Cost |
|---|---|
| Short access TTL (5–15 min) + revocable refresh token | Up to TTL minutes of delay. The standard answer |
| Deny-list of `jti` values (Redis, with TTL = token's remaining life) | One lookup per request, so partially stateful again |
| `tokenVersion` claim compared with a counter in the user row | A DB/cache read per request, but cheap to invalidate all tokens of a user |
| Change the signing key | Logs out *everybody* |

:::edge
Surprise: "stateless" and "instantly revocable" are opposites. Every revocation scheme brings back a little state. Choose how much you can afford.
:::

### `alg: none` and algorithm confusion

The header is attacker-controlled. Old libraries read `alg` from it and obeyed:

```json
{ "alg": "none" }          // "no signature needed"
```

or switched an RS256 token to `HS256` and used the *public* key (which is public!) as the HMAC secret. Defences: use a modern library and its **safe parse methods** (`parseSignedClaims` refuses unsigned tokens), always pass the expected **key** (`verifyWith(key)`), and pin the algorithm (`MacAlgorithm.HS256`, or `jws-algorithms` for resource servers). Never "detect the algorithm from the token".

### A weak, short or hard-coded secret

```java
// ❌ bad: guessable, short, and in Git forever
private static final String SECRET = "mysecret";
```

A weak HS256 secret can be brute-forced offline from any one captured token, and then the attacker can mint admin tokens. Use 32+ random bytes, load it from an environment variable or secret manager, and rotate it. A related confusion: `Keys.hmacShaKeyFor(secret.getBytes())` on a *text* secret versus `Decoders.BASE64.decode(secret)` on a base64 one produce **different keys**. Issuer and verifier must treat the string the same way, or every token fails with a signature error.

### The payload is readable

Anyone can decode it. Put only an id, roles and non-sensitive claims in. Do not add email, address, "isVip" flags you would be embarrassed to leak, or internal database details.

### `exp` is in seconds, not milliseconds

```java
// ❌ bad: expires "far in the future" (in the year ~55,000)
.claim("exp", System.currentTimeMillis() + 900_000)
```

JWT time claims are **seconds since epoch**. Use the library's `.expiration(Date)` which handles it, and never hand-write `exp`. The reverse bug (milliseconds divided wrongly) produces tokens that are "already expired".

### Clock skew

Two servers whose clocks differ by a few seconds may reject each other's fresh tokens as "not yet valid" or "expired". Allow a small tolerance (`clockSkewSeconds(30)` in JJWT, and Spring's `JwtTimestampValidator` allows 60 s by default). Keep your servers on NTP. Do not "fix" skew with large tolerances like an hour, because that extends token life.

### Token in the URL

```text
GET /api/orders?access_token=eyJ...      // ❌
```

URLs end up in server logs, proxy logs, browser history and `Referer` headers sent to third parties. Always use the `Authorization` header. (WebSocket and SSE handshakes are the hard case: use a short-lived, single-use ticket.)

### Forgetting `iss` and `aud`

A valid signature only proves *your key signed it*. If several services share a key or an identity provider, a token meant for service A may be accepted by service B. Always check the **issuer** and, when the provider supplies one, the **audience**. In JJWT use `requireIssuer(...)`/`requireAudience(...)`. In Spring use `JwtValidators.createDefaultWithIssuer(...)` plus an audience validator.

### Stale claims: deleted users and changed roles

Alice is demoted from ADMIN to USER at 10:00. Her token, issued at 09:55 with `roles: [ADMIN]`, stays valid until 10:10. Likewise a deleted or disabled user keeps a working token. Accept the delay for ordinary reads. For critical actions (deleting data, money movement), re-check the user in the database, or keep access tokens very short. Do not put "permissions" you will need to change quickly into long-lived tokens.

### Refresh token theft and reuse

If a refresh token is stolen, the thief has a long-lived key. Rotation plus reuse detection (above) narrows the damage: once the real user or the thief refreshes second, the reuse is detected and the family is killed. Store only hashes of refresh tokens server-side, so a database leak does not hand out working tokens.

### Logout in a stateless world

There is no session to destroy. A proper logout is: (1) the client discards both tokens, (2) the server revokes the refresh token (and optionally deny-lists the current `jti`). Be honest in your API docs: an already-issued access token works until it expires.

### Big tokens

Every request carries the JWT in a header. Servers typically limit headers to 8 KB total (Tomcat's default `max-http-request-header-size` is 8 KB), and some proxies are stricter at 4 KB. Stuffing 100 permissions into `roles` gets you `431 Request Header Fields Too Large` or odd gateway errors. Keep claims small, and use permission ids or look the permission list up server-side.

### CSRF and tokens in cookies

Header-based Bearer tokens are not sent automatically, so CSRF does not apply and disabling it is fine. The moment you transport the token in a **cookie** that the browser sends by itself, CSRF applies again. Use `SameSite=Strict` or `Lax`, and keep CSRF protection on for cookie-authenticated endpoints, such as `/auth/refresh`.

### Exceptions in the filter must not become 500s

```java
// ❌ bad: a malformed token crashes the request
Claims c = jwtService.parse(token);     // throws MalformedJwtException -> 500
```

Catch `JwtException` and `IllegalArgumentException` (empty or null token), clear the context and carry on unauthenticated. Then the entry point returns a clean 401 where login is needed. Also, because the exception is thrown inside a filter, `@ControllerAdvice` can never handle it.

### An invalid token on a public endpoint

If a browser still sends an old expired token to `/auth/login` or `/public/info`, should it fail? With the filter above, the bad token is ignored and the request continues as anonymous, so public pages keep working. That is friendly, and it is what the resource server does as well for `permitAll` paths. A stricter alternative is to reject any request carrying an invalid token with 401, which gives clearer client signals ("your token expired, refresh it"). Either is fine. Be consistent, and make sure `/auth/**` never requires a token. You can also skip the filter for those paths by overriding `shouldNotFilter`.

### CORS preflight has no auth header

The browser's `OPTIONS` preflight never carries your `Authorization` header. If security demands authentication for `OPTIONS`, the browser reports a CORS failure. Enable `http.cors(...)` so the CORS filter answers preflights first, and include `Authorization` in `allowedHeaders`.

### Several instances need the same key

With HS256, every instance must load the **same** secret. If each instance generates a random key at startup (a common "helpful" default), tokens issued by instance 1 are rejected by instance 2, and every restart logs everyone out. With RS256, publish the public key via JWKS and keep the private key only on the issuer.

### Key rotation and `kid`

Keys must change someday. Put a `kid` (key id) in the header, keep a map of `kid -> key` for verification, sign new tokens with the newest key, and keep the old key until the last old token has expired. JWKS endpoints (`jwk-set-uri`) are built for this, and resource servers pick the right key by `kid`.

### Don't roll your own crypto

Hand-built signing, home-made "encrypted tokens" or custom parsing code are where subtle bugs live. A custom filter like the one above is a fine learning tool. For production, prefer Spring's resource server, which handles algorithms, `kid`, validators and timestamps for you. Always call `SecurityContextHolder.clearContext()` when a token fails, so no stale authentication stays on the thread.

## Recap

- A JWT is `header.payload.signature`. It is **signed, not encrypted**, so the payload is public.
- The server verifies the signature and claims (`exp`, `iss`, `aud`) and needs no session store, which makes horizontal scaling easy.
- Use short **access tokens** plus revocable, **rotating refresh tokens** stored hashed on the server.
- Pin the algorithm and key, use a strong secret from the environment, and never trust the header's `alg`.
- A JWT cannot be revoked early without bringing back some state (deny-list, version counter), so keep TTLs short.
- Your filter must turn bad tokens into 401, never 500. Use `AuthenticationEntryPoint` and `AccessDeniedHandler` for JSON errors.
- Stateless Bearer APIs disable CSRF. Cookie transport brings CSRF back.
- For production, prefer `spring-boot-starter-oauth2-resource-server` over a hand-written filter.

## Check yourself

:::qa Why is it dangerous to put a user's home address in a JWT?
The payload is only base64url-encoded, not encrypted. Anyone who sees the token (logs, browser storage, a proxy) can read it. The signature only prevents modification, not reading.
:::

:::qa A user is fired at 10:00, but their access token (TTL 1 hour, issued 09:30) still works at 10:20. Why, and how do you reduce this?
The server verifies the token statelessly and has no idea the user was removed. Options: shorter access TTL with revocable refresh tokens, a `jti` deny-list, a `tokenVersion` check, or re-checking the user in the database for sensitive operations.
:::

:::qa What is the `alg: none` attack and how do you prevent it?
The attacker sets the header to `alg: none` and strips the signature, hoping the library accepts unsigned tokens. Prevent it by using a library's safe signed-token parse method, always supplying the expected key, and pinning the allowed algorithm instead of reading it from the token.
:::

:::qa Your JWT filter throws on an expired token and the client sees a 500 HTML page. What do you change?
Catch `JwtException` (and `IllegalArgumentException`) in the filter, clear the `SecurityContext`, and let the request continue unauthenticated. The `AuthenticationEntryPoint` then returns a JSON 401. `@ControllerAdvice` cannot help because the exception happens inside a filter, before MVC.
:::

:::qa Do you need CSRF protection for an API that reads the JWT only from the `Authorization` header?
No. Browsers never attach that header automatically, so a malicious site cannot make the browser send it. CSRF protection is needed again if the token travels in a cookie that the browser attaches itself.
:::
