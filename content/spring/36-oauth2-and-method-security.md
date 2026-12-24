---
title: OAuth2, OpenID Connect & Method Security
summary: Login with Google, delegated access and service-to-service tokens with OAuth2, plus fine-grained rules like "only the owner" with method security.
level: advanced
---

## Why do we need this?

Two different problems live in this topic, and both start with a pain you have felt.

**Pain 1: yet another password.** Every site asking you to invent a password means more forgotten passwords, more databases of password hashes to leak, and more work for you to build reset flows, MFA and lockouts. Users prefer "Continue with Google". And when a photo-printing site wants to read your photos from a cloud drive, you should *never* give it your drive password. You want to say "let this app read my photos, nothing else, and I can cancel it later."

**OAuth 2.0** is the standard for exactly that: a way to give an app **limited, revocable access** without sharing your password. **OpenID Connect (OIDC)**, built on top of OAuth2, adds the "who is this person" part, which is what makes social login possible.

**Pain 2: "logged in" is not "allowed".** You protected `/orders/**` with `authenticated()`. Now user 7 calls `GET /orders/99`, and order 99 belongs to user 8. They are logged in, so the URL rule lets them through. Rules like "only the owner may edit" or "only managers may approve over 1000" depend on the *data*, not just the URL. **Method security** lets you attach such rules right on service methods.

```java
// ❌ the classic hole: logged in, but is it THEIR order?
@GetMapping("/orders/{id}")
Order get(@PathVariable Long id) { return repo.findById(id).orElseThrow(); }
```

:::why
OAuth2/OIDC let users and services prove identity or grant limited access through a trusted identity provider without sharing passwords. Method security enforces fine-grained, data-aware rules (like ownership) where the business logic lives.
:::

## The idea in plain words

**The valet key.** Some cars come with a valet key. It starts the engine, but it will not open the trunk or the glove box. You hand it to a stranger without handing over your full key. OAuth2 tokens are valet keys. They have a **scope** (what they open), an **expiry**, and you can invalidate them.

OAuth2 has four roles:

| Role | In the "Login with Google" story |
|---|---|
| **Resource owner** | You, the user |
| **Client** | The app you are logging into (your Spring Boot app) |
| **Authorization server** | Google's login/consent server. It issues tokens |
| **Resource server** | The API that holds data and accepts tokens (Google's API, or *your* API) |

```text
 You (browser)        Your app (client)         Google (auth server)
   |  click "Login"        |                           |
   |---------------------->|  redirect to Google ----->|
   |<------------------------------ login + consent ---|
   |  redirect back with a short-lived CODE             |
   |---------------------->|  CODE + secret/PKCE ----->|
   |                       |<-- ID token + access token|
   |<-- logged in ---------|
```

The browser only carries the temporary *code*. The real tokens travel from server to server. For method security, the mental model is simpler: a **bouncer at each room door** inside the building, who can look at *what is inside* the room ("is this your order?") before letting you in.

## How it works

### Grant types you should know

A *grant type* is the recipe for getting a token.

| Grant | Use for | Status |
|---|---|---|
| **Authorization Code + PKCE** | Web apps, SPAs, mobile apps with a human user | The standard choice |
| **Client Credentials** | Service-to-service, no user (batch jobs, microservices) | Standard |
| Refresh Token | Getting a new access token without logging in again | Standard |
| Implicit | Old SPA flow: token directly in the URL fragment | Deprecated. Leaks tokens, do not use |
| Password (ROPC) | App collects username/password and sends them to the auth server | Deprecated. Defeats the point of OAuth |

**PKCE** (said "pixy") stops a stolen authorization code from being useful. The client invents a random secret (`code_verifier`), sends only its hash (`code_challenge`) at the start, and reveals the secret when exchanging the code. An attacker who intercepts only the code cannot finish the exchange. Spring Security uses PKCE for public clients automatically, and it is recommended even for confidential ones.

### OpenID Connect in one minute

OAuth2 says "this token may read photos". It does *not* say who the user is. OIDC adds:

- The scope **`openid`** (plus `profile`, `email`), which asks for identity.
- An **ID token**: a JWT *for your app* describing the user (`sub`, `email`, `name`...).
- A **`/userinfo`** endpoint for more profile data.
- A **discovery document** at `<issuer>/.well-known/openid-configuration` listing all URLs and keys.

| Token | Audience | Purpose |
|---|---|---|
| **ID token** | Your client app | "This is who just logged in." Do not send it to APIs |
| **Access token** | A resource server (API) | "The bearer may do X." Send as `Authorization: Bearer` |
| **Refresh token** | The authorization server | Obtain new access tokens quietly |

### Your app as an OAuth2 client (social login)

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-oauth2-client</artifactId>
</dependency>
```

Register an OAuth client in Google Cloud Console (type "Web application"), set the redirect URI to `http://localhost:8080/login/oauth2/code/google`, then:

```yaml title="application.yml"
spring:
  security:
    oauth2:
      client:
        registration:
          google:
            client-id: ${GOOGLE_CLIENT_ID}
            client-secret: ${GOOGLE_CLIENT_SECRET}
            scope: openid,profile,email
```

Google is one of the built-in providers (also GitHub, Facebook, Okta), so Spring already knows its URLs. For Keycloak, Auth0 or your own server, add a `provider` entry with `issuer-uri`, and Spring discovers the rest.

```java title="SecurityConfig.java"
@Bean
SecurityFilterChain web(HttpSecurity http) throws Exception {
    http
        .authorizeHttpRequests(a -> a
            .requestMatchers("/", "/error", "/css/**").permitAll()
            .anyRequest().authenticated())
        .oauth2Login(Customizer.withDefaults());
    return http.build();
}
```

That is all you need for a login page with a "Google" button. After login, the principal is an `OidcUser` (for OIDC providers) or an `OAuth2User` (for plain OAuth2 ones like GitHub):

```java
@GetMapping("/me")
public Map<String, Object> me(@AuthenticationPrincipal OidcUser user) {
    return Map.of("name", user.getFullName(),
                  "email", user.getEmail(),
                  "verified", user.getEmailVerified(),
                  "subject", user.getSubject());     // the stable provider-side id
}
```

**Mapping to local users.** Your app still needs its own user row for roles, orders and so on. Hook into the login to find or create it, keyed by `(provider, sub)`:

```java
@Bean
OAuth2UserService<OidcUserRequest, OidcUser> oidcUserService(AppUserRepository repo) {
    OidcUserService delegate = new OidcUserService();
    return request -> {
        OidcUser oidc = delegate.loadUser(request);
        String key = request.getClientRegistration().getRegistrationId() + ":" + oidc.getSubject();
        AppUser local = repo.findByExternalId(key).orElseGet(() -> {
            AppUser u = new AppUser();
            u.setExternalId(key);
            u.setEmail(oidc.getEmail());
            u.getRoles().add("USER");               // roles come from YOUR database
            return repo.save(u);
        });
        var authorities = local.getRoles().stream()
            .<GrantedAuthority>map(r -> new SimpleGrantedAuthority("ROLE_" + r)).toList();
        return new DefaultOidcUser(authorities, oidc.getIdToken(), oidc.getUserInfo());
    };
}
// register it: .oauth2Login(o -> o.userInfoEndpoint(u -> u.oidcUserService(...)))
```

By default `oauth2Login` is **session-based**. The result is stored in the HTTP session like a form login, so it needs CSRF protection and is not stateless.

### Your API as a resource server

When another app (a SPA, a mobile app, another service) calls your API with a token that an identity provider issued, your API just validates it. This is the same starter and DSL as in the JWT topic:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://keycloak.example.com/realms/shop
```

```java
http
  .csrf(csrf -> csrf.disable())
  .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
  .authorizeHttpRequests(a -> a
      .requestMatchers(HttpMethod.GET, "/api/products/**").hasAuthority("SCOPE_products.read")
      .requestMatchers("/api/admin/**").hasRole("ADMIN")
      .anyRequest().authenticated())
  .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(converter())));
```

Spring checks the signature (keys downloaded from the issuer), `exp`, `nbf` and the issuer. Each token **scope** becomes an authority prefixed with `SCOPE_`, such as `SCOPE_products.read`. Roles usually arrive in a provider-specific claim (Keycloak puts them in `realm_access.roles`), so write a converter that maps them to `ROLE_` authorities (see the JWT topic for the `JwtAuthenticationConverter` code).

**Identity providers you can use:** Keycloak (open source, self-hosted), Auth0, Okta, Azure AD / Entra ID, Amazon Cognito, or **Spring Authorization Server** (a library to build your own). Rule of thumb: unless identity is your product, use an existing IdP. Running your own authorization server means owning key rotation, consent screens, MFA and security patches forever.

### Service-to-service with Client Credentials

Service A calls Service B, with no user involved. A is a *client* with an id and a secret:

```yaml
spring:
  security:
    oauth2:
      client:
        registration:
          orders-service:
            provider: keycloak
            client-id: ${ORDERS_CLIENT_ID}
            client-secret: ${ORDERS_CLIENT_SECRET}
            authorization-grant-type: client_credentials
            scope: inventory.read
        provider:
          keycloak:
            issuer-uri: https://keycloak.example.com/realms/shop
```

```java
@Bean
OAuth2AuthorizedClientManager authorizedClientManager(
        ClientRegistrationRepository registrations,
        OAuth2AuthorizedClientService clients) {
    var manager = new AuthorizedClientServiceOAuth2AuthorizedClientManager(registrations, clients);
    manager.setAuthorizedClientProvider(
        OAuth2AuthorizedClientProviderBuilder.builder().clientCredentials().build());
    return manager;
}

@Service
class InventoryClient {
    private final RestClient rest = RestClient.create("https://inventory.internal");
    private final OAuth2AuthorizedClientManager manager;
    InventoryClient(OAuth2AuthorizedClientManager manager) { this.manager = manager; }

    String stock(String sku) {
        var request = OAuth2AuthorizeRequest.withClientRegistrationId("orders-service")
                .principal("orders-service").build();
        String token = manager.authorize(request).getAccessToken().getTokenValue();
        return rest.get().uri("/stock/{sku}", sku)
                .headers(h -> h.setBearerAuth(token))
                .retrieve().body(String.class);
    }
}
```

The manager caches the token and fetches a new one when it is about to expire. Newer Spring Security versions (6.4+) also ship a `RestClient` interceptor (`OAuth2ClientHttpRequestInterceptor`) so you do not write the header by hand. The rest-clients topic shows `RestClient` basics.

### Method security

Request rules (`authorizeHttpRequests`) guard **URLs**. Method security guards **Java methods**, which is where you know about the data. Turn it on once:

```java
@Configuration
@EnableMethodSecurity            // @PreAuthorize/@PostAuthorize/@PreFilter/@PostFilter on
public class MethodSecurityConfig { }
// optional: @EnableMethodSecurity(securedEnabled = true, jsr250Enabled = true)
```

```java title="OrderService.java"
@Service
public class OrderService {

    @PreAuthorize("hasRole('ADMIN')")
    public void deleteAll() { ... }

    // SpEL can read method parameters (#id) and the logged-in user
    @PreAuthorize("hasRole('ADMIN') or @orderSecurity.isOwner(#id, authentication)")
    public Order get(Long id) { ... }

    @PreAuthorize("#order.ownerId == principal.id")      // principal = your UserDetails
    public Order update(Order order) { ... }

    @PostAuthorize("returnObject.ownerId == principal.id")   // checks AFTER running
    public Order find(Long id) { ... }

    @PostFilter("filterObject.ownerId == principal.id")      // trims the returned list
    public List<Order> findAll() { ... }

    @PreFilter("filterObject.ownerId == principal.id")       // trims the incoming list
    public void saveAll(List<Order> orders) { ... }
}

@Component("orderSecurity")
class OrderSecurity {
    private final OrderRepository repo;
    OrderSecurity(OrderRepository repo) { this.repo = repo; }

    public boolean isOwner(Long orderId, Authentication auth) {
        return repo.findById(orderId)
                   .map(o -> o.getOwnerUsername().equals(auth.getName()))
                   .orElse(false);
    }
}
```

| Annotation | Runs | Typical use |
|---|---|---|
| `@PreAuthorize` | Before the method | Almost everything. Role, ownership, parameter-based rules |
| `@PostAuthorize` | After, with `returnObject` | Decide by the loaded object (careful, see edge cases) |
| `@PreFilter` / `@PostFilter` | Before / after, on collections | Quick filtering (but filters in memory, prefer a DB query) |
| `@Secured("ROLE_X")` | Before | Legacy, roles only. Needs `securedEnabled = true` |
| `@RolesAllowed("ADMIN")` | Before | Jakarta standard, needs `jsr250Enabled = true`. No SpEL |

**Meta-annotations** keep rules DRY and readable:

```java
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.METHOD, ElementType.TYPE})
@PreAuthorize("hasRole('ADMIN')")
public @interface IsAdmin { }

@IsAdmin
public void deleteAll() { ... }
```

**Custom permission logic** has two options. The simple one is a bean as above (`@orderSecurity.isOwner(...)`). The structured one is a `PermissionEvaluator` that powers `hasPermission(#id, 'Order', 'read')`. Register it through a `static` `MethodSecurityExpressionHandler` bean (`DefaultMethodSecurityExpressionHandler` with `setPermissionEvaluator`). For full control you can write your own `AuthorizationManager<MethodInvocation>` and wrap it in an `AuthorizationManagerBeforeMethodInterceptor` advisor.

**Role hierarchy.** If every ADMIN should also be allowed what STAFF may do:

```java
@Bean
static RoleHierarchy roleHierarchy() {
    return RoleHierarchyImpl.fromHierarchy("""
            ROLE_ADMIN > ROLE_STAFF
            ROLE_STAFF > ROLE_USER
            """);                       // fromHierarchy: Spring Security 6.3+
}
```

The bean is `static` so it is created early enough for the method-security infrastructure.

## Edge cases & gotchas

### `@PreAuthorize` silently does nothing without `@EnableMethodSecurity`

You annotate a method, test with a normal user and... the call succeeds. No error, no warning. Without the enabling annotation there is simply no proxy applying the rule.

```java
@Configuration
@EnableMethodSecurity          // ✅ do not forget this
class SecurityConfig { ... }
```

Always write a test that proves a forbidden user is actually *denied* (`AccessDeniedException`). A security test that only checks the happy path is not a security test.

### Method security is proxy-based (self-invocation and private methods)

It works through the same Spring AOP proxies as `@Transactional` (see the AOP topic). That means:

```java
@Service
class ReportService {
    public void publicEntry() { adminOnly(); }          // ❌ direct call: no proxy, no check!

    @PreAuthorize("hasRole('ADMIN')")
    public void adminOnly() { ... }
}
```

A call from `publicEntry()` to `adminOnly()` goes `this.adminOnly()`, which skips the proxy. Annotations on `private` or `final` methods, or on non-Spring-managed objects (`new ReportService()`), are not enforced either. Fix: move the protected method to another bean, or protect the entry point. With `@Transactional` also present, remember the order of advisors: security should run **before** the transaction starts (it does by default), so unauthorized calls do not open a transaction.

### `hasRole` vs `hasAuthority`, and prefixes

| Expression | Looks for authority |
|---|---|
| `hasRole('ADMIN')` | `ROLE_ADMIN` |
| `hasAuthority('ROLE_ADMIN')` | `ROLE_ADMIN` |
| `hasAuthority('ADMIN')` | `ADMIN` |
| `hasAuthority('SCOPE_read')` | `SCOPE_read` (from a JWT scope `read`) |
| `hasRole('SCOPE_read')` | `ROLE_SCOPE_read`, never matches |

With OAuth2 tokens, the `SCOPE_` prefix is added by `JwtGrantedAuthoritiesConverter`. If your rule says `hasAuthority('read')` it fails with 403 although the token has the scope. Print `authentication.getAuthorities()` when debugging.

### IDOR / BOLA: logged in is not authorized for THAT object

*Insecure Direct Object Reference* (the API world calls it *Broken Object Level Authorization*) is the number one API vulnerability. `authenticated()` says nothing about *which* orders you may see. Every endpoint that takes an id must check ownership, either in the query (`findByIdAndOwner(id, user)`) or via a rule:

```java
// ✅ good: the database only returns rows the user may see
Order get(Long id, String username) {
    return repo.findByIdAndOwnerUsername(id, username)
               .orElseThrow(NotFoundException::new);   // 404, not 403: do not confirm it exists
}
```

Using random UUIDs instead of sequential ids does not fix this, it only makes guessing harder.

### `@PostAuthorize` runs after the side effects

```java
@PostAuthorize("returnObject.ownerId == principal.id")
public Order cancel(Long id) { ... }        // ❌ the order is ALREADY cancelled when the check runs
```

If the method changes state (writes to the database, sends an email), the damage is done before the check. You may get an `AccessDeniedException`, but a non-read-only transaction has to roll back to undo it, and external effects cannot be undone. Use `@PostAuthorize` only for **reads**. For writes, authorize *before* (`@PreAuthorize`). The same applies to `@PostFilter`, which is also an in-memory filter that loads everything first.

### Scopes are not permissions

A **scope** limits what the *client application* may do on the user's behalf ("this app may read your calendar"). A **role** describes what the *user* may do. A request needs both to be right: an admin user using a read-only app must not be able to delete, and a full-scope app used by a normal user must not delete either. Do not treat `SCOPE_admin` as proof the human is an admin.

### Redirect URIs must match exactly

The authorization server must only redirect to URLs you registered, compared **exactly** (no wildcards, no prefix match). A loose pattern like `https://app.com/*` or an open-redirect endpoint on your own site lets attackers send the code to themselves. Register full, HTTPS URIs. Spring's default `{baseUrl}/login/oauth2/code/{registrationId}` already follows this. Behind a reverse proxy, set `server.forward-headers-strategy=framework` so `baseUrl` is correct, or you get `redirect_uri_mismatch`.

### The `state` parameter and PKCE protect different things

- **`state`**: a random value your app stores before redirecting and checks on return. It stops **login CSRF** (an attacker making you log in as *them*). Spring does this for you. Do not disable it.
- **PKCE**: ties the authorization code to the client that asked for it, defeating code interception.

Neither is optional in a modern setup. They are cheap and Spring enables them.

### Client secrets in Git

`client-secret: abc123` in `application.yml` committed to a repository is a leak. Inject it with `${GOOGLE_CLIENT_SECRET}` from the environment or a secret store. Rotate it if it ever leaked. SPAs and mobile apps **cannot keep a secret**, so they must be *public clients* using PKCE and no secret.

### Tokens in a single-page app: use a BFF

If the access token lives in JavaScript, any XSS can steal it. The **Backend For Frontend** pattern keeps tokens on a server: your Spring Boot backend does the OAuth2 login (`oauth2Login`), stores the tokens in the session, gives the browser only an `HttpOnly` session cookie, and forwards API calls with the token attached (Spring Cloud Gateway's `TokenRelay` does this). The browser never sees a token.

### `invalid_token`: audience and issuer mismatches

A resource server answers `401` with a header like `WWW-Authenticate: Bearer error="invalid_token"` and a description when validation fails. Typical reasons:

- **Issuer mismatch.** `issuer-uri: https://idp.com/realms/shop/` (with a trailing slash) versus the token's `iss` of `https://idp.com/realms/shop`. The comparison is an exact string compare. Copy the value from the discovery document.
- **Audience.** Spring does not validate `aud` unless you set `spring.security.oauth2.resourceserver.jwt.audiences` or add a validator. A token meant for another API might be accepted, or, if the IdP puts a different `aud` than you expect, rejected.
- **Expired token or clock skew.** Spring tolerates 60 seconds by default. Sync your clocks.

Turn on `logging.level.org.springframework.security=DEBUG`; the reason is logged.

### Startup depends on the identity provider

An OAuth2 *client* registration that uses `issuer-uri` fetches the discovery document at startup, so if the IdP is down, your app may fail to start. The resource-server `JwtDecoder` is created lazily in recent Boot versions, so failure shows up on the first authenticated request instead. If you want zero network at boot, configure the explicit `jwk-set-uri` (and endpoints) rather than discovery, but then you must also set up the issuer validation yourself.

### Account linking and unverified email

"Log in with X, and if the email matches an existing account, merge them" is an account-takeover recipe. An attacker creates an account at some provider with *your victim's email address* (unverified), and logs into your app, which links it. Key external identities by `(provider, sub)`, never by email alone. Only trust an email if the provider says `email_verified: true`, and ask the user to confirm before linking to an existing local account.

### Logout is harder than login

Logging out of your app does not log you out of Google, and other apps sharing the identity provider stay logged in. For OIDC "RP-initiated logout", Spring offers `OidcClientInitiatedLogoutSuccessHandler`, which redirects to the provider's end-session endpoint. True **single logout** across apps needs back-channel or front-channel logout support, and is complex and rarely perfect. Plan for it before promising it.

### Refresh tokens in server-side clients

Spring's `OAuth2AuthorizedClientManager` can refresh an expired access token automatically, but only if the provider issued a refresh token (Google needs `access_type=offline` and the `prompt` set accordingly) and the tokens are stored. The default `InMemoryOAuth2AuthorizedClientService` loses everything on restart and does not share across instances. Use a JDBC- or Redis-backed store for multiple instances.

### `permitAll` and method security interplay

`permitAll()` on a URL only removes the *URL* rule. A `@PreAuthorize` on the method behind it still runs, and an anonymous caller is denied (as `AccessDeniedException`, which becomes 401 or 403 depending on whether the user is anonymous). Conversely, a method with no annotation behind an `authenticated()` URL is only as safe as the URL rule. Use both layers: **URL rules as a coarse net, method rules as the precise check** (defence in depth).

### Controller or service?

Annotating only controllers leaves other entry points (scheduled jobs, message listeners, other services calling yours) unprotected, and a refactor that moves logic to a new controller drops the rule. Prefer annotating **service methods** (the business rules), and use URL rules for broad access. Annotating both is fine.

## Recap

- OAuth2 delegates limited, revocable access using tokens. OIDC adds identity (ID token, `openid` scope) on top.
- Use **Authorization Code + PKCE** for user flows and **Client Credentials** for service-to-service. Implicit and Password grants are deprecated.
- Spring Boot can be an **OAuth2 client** (`oauth2Login`, `OidcUser`) and/or a **resource server** (`oauth2ResourceServer(o -> o.jwt(...))`). Map external users to local users by `(provider, sub)`.
- Scopes limit the client, roles describe the user. Scopes become `SCOPE_` authorities.
- Enable method security with `@EnableMethodSecurity`, and prefer `@PreAuthorize` with SpEL for data-aware rules like ownership.
- Method security is proxy-based: self-invocation and private methods bypass it. `@PostAuthorize` runs after side effects.
- Always guard against IDOR/BOLA: authenticated is not authorized for *that* resource.
- Keep secrets out of Git, match redirect URIs exactly, and use a BFF for browser apps.

## Check yourself

:::qa You wrote `@PreAuthorize("hasRole('ADMIN')")` on a service method, but a normal user can call it. List the likely causes.
(1) `@EnableMethodSecurity` is missing. (2) The method is called from another method of the same class (self-invocation bypasses the proxy). (3) The method is `private`/`final` or the object is not a Spring bean. (4) The user actually has the authority `ADMIN` or the check is on a different bean than the one being called.
:::

:::qa What is the difference between `hasRole('ADMIN')` and `hasAuthority('ADMIN')`?
`hasRole('ADMIN')` checks for the authority `ROLE_ADMIN` (the prefix is added automatically). `hasAuthority('ADMIN')` checks for exactly `ADMIN`. JWT scopes appear as `SCOPE_name`, so use `hasAuthority('SCOPE_name')`.
:::

:::qa User 7 calls `GET /orders/99`, which belongs to user 8, and gets the data. The endpoint is `authenticated()`. What is this bug called and how do you fix it?
IDOR / BOLA (broken object-level authorization). Authentication was fine but ownership was never checked. Fix it with a data-aware check: query by id *and* owner, or `@PreAuthorize("@orderSecurity.isOwner(#id, authentication)")`, and return 404 for foreign objects.
:::

:::qa Why is `@PostAuthorize` dangerous on a method that cancels an order?
It runs *after* the method. The cancel has already happened (database write, maybe emails sent) when the check fails. Authorize with `@PreAuthorize` before state-changing code. Use `@PostAuthorize` only for reads.
:::

:::qa Why should a Single Page App not keep OAuth2 access tokens in `localStorage`, and what is the alternative?
Any XSS bug lets injected JavaScript read and steal them. The Backend-For-Frontend pattern keeps tokens on the server (session) and gives the browser only an HttpOnly session cookie, with the backend attaching the token to downstream API calls.
:::
