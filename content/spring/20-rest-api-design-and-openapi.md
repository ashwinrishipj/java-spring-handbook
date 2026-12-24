---
title: REST API Design & OpenAPI
summary: Design APIs that other people can use for years - URLs, methods, status codes, pagination, versioning - and document them with springdoc/OpenAPI.
level: intermediate
---

## Why do we need this?

An API is not just code; it is a **contract**. Once a mobile app, a partner company or another team's service starts calling it, you can no longer change it freely. Every sloppy decision becomes permanent.

Here is what a "we'll figure it out as we go" API looks like:

```text
POST /createNewUser            -> 200 {"success": false, "msg": "email exists"}
GET  /getUserById?id=5         -> 200 {"data": null}              (user missing, still 200!)
POST /user/delete/5            -> 200
GET  /users/list?p=3&n=20      -> 200 [...]                       (no total, no way to know the end)
GET  /user_orders/5/get_all    -> 200 [...]
```

Nothing is predictable. Every endpoint has its own naming, its own error style, and `200` means everything. Clients write special cases for each one, caches and proxies can't help (they rely on correct HTTP semantics), and the first rename of a field breaks every app in the wild.

Good REST design gives you a **shared vocabulary**: nouns for things, HTTP methods for actions, status codes for outcomes, and conventions for paging, filtering and versioning. Someone who has used one well-designed API can guess how yours works. And **OpenAPI** documentation turns the contract into something machines can read - generating docs pages, client SDKs and tests.

:::why
APIs are long-lived contracts used by many clients; consistent conventions keep them predictable and let you evolve them without breaking anyone.
:::

## The idea in plain words

Imagine a library. The library holds **things** (books, members, loans). You don't say "call the getBookById procedure"; you walk to the shelf marked *books*, find book 5, and then **do a standard action**: look at it, replace it, remove it. The set of standard actions is small and everybody knows it.

REST works the same way:

- Everything interesting is a **resource** with an address (URL): `/books/5`.
- You act on it with a small, fixed set of **verbs** (HTTP methods): `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.
- What you send and receive is a **representation** of the resource (usually JSON).
- The server remembers **nothing** between requests (**stateless**): each request carries everything needed (token, parameters). That is why you can run ten copies behind a load balancer.
- The outcome is told by a **status code**, understood by browsers, proxies and caches.

The REST "constraints" in short: client-server, stateless, cacheable, uniform interface, layered system. Leonard Richardson's **maturity model** is a handy ladder: level 0 = one URL and POST for everything; level 1 = separate resources; level 2 = proper HTTP verbs and status codes (where 95% of "REST" APIs live, and a good target); level 3 = **HATEOAS** (responses carry links telling the client what it can do next).

## How it works

### Naming resources

- Use **nouns, plural**: `/users`, `/orders/17`. Not `/getUser`, `/createOrder`.
- The method is the verb: `POST /orders` creates, not `POST /orders/create`.
- Express relationships by **nesting, but only 1-2 levels**: `/users/5/orders` (orders of user 5). Beyond that, give the child its own top-level URL: `/orders/17/items` is fine, `/users/5/orders/17/items/3/options` is not.
- For things that aren't CRUD, model the **action as a sub-resource** or a noun: `POST /orders/17/cancellation`, `POST /payments/42/refunds`, `POST /users/5/password-reset`.
- Style: lowercase, hyphens (`/purchase-orders`), no trailing slash, no file extensions, JSON field names consistently `camelCase` (or `snake_case`, just don't mix).

### Method semantics

Two key properties: **safe** = doesn't change server state; **idempotent** = doing it many times has the same effect as doing it once.

| Method | Meaning | Safe | Idempotent | Body |
|---|---|---|---|---|
| `GET` | read | yes | yes | no |
| `POST` | create / run an action | no | **no** | yes |
| `PUT` | replace the whole resource | no | yes | full representation |
| `PATCH` | partially update | no | not guaranteed | only changes |
| `DELETE` | remove | no | yes | no |

Idempotency matters because networks fail: a client that did not get a response will *retry*. Retrying a `PUT` is harmless; retrying a `POST /payments` charges the customer twice.

### Status codes by operation

```java
@RestController
@RequestMapping("/api/v1/books")
class BookController {

    @GetMapping("/{id}")                       // 200, or 404 if missing
    BookDto one(@PathVariable UUID id) { return service.get(id); }

    @PostMapping                               // 201 Created + Location header
    ResponseEntity<BookDto> create(@Valid @RequestBody CreateBook req) {
        BookDto created = service.create(req);
        URI location = ServletUriComponentsBuilder.fromCurrentRequest()
                .path("/{id}").buildAndExpand(created.id()).toUri();
        return ResponseEntity.created(location).body(created);
    }

    @PutMapping("/{id}")                       // 200 with body, or 204 without
    BookDto replace(@PathVariable UUID id, @Valid @RequestBody ReplaceBook req) {...}

    @DeleteMapping("/{id}")                    // 204 No Content
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) { service.delete(id); }
}
```

| Situation | Code |
|---|---|
| OK with body | `200` |
| Created | `201` + `Location: /api/v1/books/<id>` |
| Accepted but processing later | `202` |
| Success, nothing to return | `204` |
| Malformed request / failed validation | `400` |
| Not logged in | `401` |
| Logged in but not allowed | `403` |
| Doesn't exist | `404` |
| Method not allowed on this URL | `405` |
| State conflict (duplicate, stale version) | `409` |
| Syntactically fine but business-invalid | `422` |
| Too many requests | `429` + `Retry-After` |
| Server bug | `500`; downstream down `502/503/504` |

**400 vs 409 vs 422:** `400` = "I can't understand your request" (bad JSON, missing field). `422` = "I understood it, but it makes no sense" (end date before start date). `409` = "valid, but conflicts with current state" (username taken, version mismatch). Pick a convention and document it; don't agonise.

### PUT vs PATCH

`PUT` replaces the whole resource, so the client must send **all fields**. Fields it leaves out are overwritten with `null`/default.

`PATCH` sends only changes. Two standard flavours:

```http
PATCH /users/5
Content-Type: application/merge-patch+json

{ "phone": "555-0100", "nickname": null }
```

JSON **Merge Patch** (RFC 7396): present field = set, `null` = remove, absent = leave alone. Easy and good enough in 90% of cases. JSON **Patch** (RFC 6902) is a list of operations (`[{"op":"replace","path":"/phone","value":"..."}]`): more powerful (arrays, moves), more complex.

### Pagination

Returning every row is a time bomb. Two styles:

| | Offset (page/size) | Cursor / keyset |
|---|---|---|
| Request | `?page=2&size=20` | `?after=<cursor>&limit=20` |
| Jump to page N | easy | not possible |
| Speed on deep pages | slows down (`OFFSET 1000000` scans & discards rows) | constant |
| Stable under inserts | no (rows shift) | yes |
| Use for | admin tables, small data | feeds, big/changing data, exports |

Spring Data gives offset paging nearly for free:

```java
@GetMapping
Page<BookDto> list(Pageable pageable) {          // ?page=0&size=20&sort=title,asc
    return repo.findAll(pageable).map(BookDto::from);
}
```

`Page` also runs a `COUNT(*)` query (total pages); `Slice` skips it and only knows "is there a next page?", which is cheaper. Settings worth knowing:

```properties
spring.data.web.pageable.default-page-size=20
spring.data.web.pageable.max-page-size=100
spring.data.web.pageable.one-indexed-parameters=false
```

Keyset in SQL: `WHERE (created_at, id) < (:lastCreatedAt, :lastId) ORDER BY created_at DESC, id DESC LIMIT 20` - the database uses an index and never counts skipped rows.

Tell clients how to continue: either fields in the body (`nextCursor`, `total`) or an RFC 8288 `Link` header (`<...?page=3>; rel="next"`).

### Filtering, sorting, searching

Keep it boring and consistent: `GET /books?author=tolkien&status=AVAILABLE&sort=-publishedAt` or `sort=publishedAt,desc` (Spring's style). Whitelist sortable/filterable fields (never pass the raw name to JPQL). For rich search with complex filters, a dedicated endpoint is fine: `POST /books/search` with a JSON body.

### Versioning and compatibility

Eventually you need breaking changes. Options:

| Strategy | Example | Notes |
|---|---|---|
| URI | `/api/v1/books` | most common, visible, easy to route and cache |
| Header | `X-API-Version: 2` | clean URLs, hidden from browsers/logs |
| Media type | `Accept: application/vnd.acme.v2+json` | "purest", harder to try by hand |

Whichever you pick, the stronger discipline is **backward compatibility**: only make *additive* changes inside a version (new optional fields, new endpoints). Tell clients to **ignore unknown fields**. When retiring something, announce it with `Deprecation` and `Sunset` headers and a changelog, and keep the old version running for a stated period.

### Errors, bulk operations, long-running work

- Errors: one consistent format, ideally `application/problem+json` (see the Exception Handling topic).
- Bulk: `POST /orders/bulk` returning per-item results (`207`-style or a result list); keep batch sizes capped.
- Long jobs: return `202 Accepted` with `Location: /exports/99`; the client polls `GET /exports/99` (`status: RUNNING|DONE`) and eventually gets a result URL.
- Rate limiting: `429 Too Many Requests` with `Retry-After: 30` (and optionally `X-RateLimit-Remaining`).
- Safe retries for `POST`: let clients send an `Idempotency-Key: <uuid>` header; the server stores the key with the result, and a repeat returns the stored result instead of acting twice (that is how payment APIs work).

### Caching GETs with ETags

```java
@GetMapping("/{id}")
ResponseEntity<BookDto> one(@PathVariable UUID id) {
    BookDto b = service.get(id);
    return ResponseEntity.ok()
        .eTag("\"" + b.version() + "\"")
        .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePrivate())
        .body(b);
}
```

If the client sends `If-None-Match` with the same ETag, Spring answers `304 Not Modified` with no body (it checks automatically for `ResponseEntity` results). The same ETag with `If-Match` on `PUT` gives you cheap optimistic locking (`412 Precondition Failed`).

### HATEOAS in one paragraph

With `spring-boot-starter-hateoas` you return `EntityModel`s containing links (`self`, `orders`, `cancel`), so clients follow links instead of hard-coding URLs. It shines for discoverable, evolving APIs, but most teams skip it and document URLs in OpenAPI instead. Know it exists.

### Documenting with springdoc-openapi

**OpenAPI** is a standard JSON/YAML description of an API; **Swagger UI** is a web page generated from it where you can try endpoints. `springdoc-openapi` scans your controllers and builds both.

```xml title="pom.xml"
<dependency>
  <groupId>org.springdoc</groupId>
  <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
  <version>2.5.0</version>   <!-- use the current 2.x release -->
</dependency>
```

Run the app and open:

- `http://localhost:8080/v3/api-docs` - the OpenAPI JSON (add `.yaml` for YAML)
- `http://localhost:8080/swagger-ui.html` - interactive UI (redirects to `/swagger-ui/index.html`)

Enrich the generated docs with annotations:

```java
import io.swagger.v3.oas.annotations.*;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;

@Tag(name = "Books", description = "Manage the catalogue")
@RestController
class BookController {

    @Operation(summary = "Get a book by id")
    @ApiResponse(responseCode = "200", description = "Found")
    @ApiResponse(responseCode = "404", description = "No such book")
    @GetMapping("/books/{id}")
    BookDto one(@PathVariable UUID id) { ... }
}

@Schema(description = "A book in the catalogue")
record BookDto(
    @Schema(example = "7c9e6679-7425-40de-944b-e07fc1f90ae7") UUID id,
    @Schema(description = "Title", example = "The Hobbit") String title) {}
```

**Code-first** (generate the spec from code, as above) is quick and always matches the code. **Contract-first** (write the OpenAPI file by hand, then generate controller interfaces/clients with the OpenAPI Generator) is better when several teams must agree *before* coding. Either is valid; the failure is having docs that drift from reality.

## Edge cases & gotchas

### POST used for search is acceptable

A search with 40 filters, or a list of 500 ids, may not fit in a URL (servers and proxies commonly limit URLs to 2-8 KB). `POST /books/search` with a JSON body is a widely accepted compromise. Just remember it's not cacheable by default and document that it is read-only.

### `DELETE` twice: 204 or 404?

`DELETE` is idempotent in *effect*: after the first call the resource is gone, and after the second it is still gone. Whether the second call answers `404` ("it doesn't exist") or `204` ("goal achieved") is a debate. `404` is more informative; `204` is friendlier to retrying clients. Choose one and document it - and don't call the 404 a failure of idempotency.

### `PUT` with a partial body nulls fields

```http
PUT /users/5
{ "name": "Ann" }        // client forgot "email" and "phone"
```

If your code copies the body onto the entity, `email` and `phone` become `null`. Either validate that `PUT` has all required fields (so it is a 400) or admit you wanted `PATCH`.

### `PATCH`: absent vs `null`

With a plain DTO (`record Patch(String phone)`), `{}` and `{"phone": null}` both give `phone == null`: you can't tell "leave alone" from "clear it". Solutions: use JSON Merge Patch with a `JsonNode`/`Map`, `Optional<String>` wrappers (a field-presence-aware type), or Jackson's `JsonNullable` from the `jackson-databind-nullable` library.

### Deep pagination is slow

`SELECT ... ORDER BY id LIMIT 20 OFFSET 1000000` makes the database walk and discard a million rows. Page 50,000 of a feed is 50,000 times slower than page 1. Use keyset pagination for big datasets, and cap how deep clients may go.

### Unstable sort breaks paging

```sql
ORDER BY created_at DESC     -- many rows share the same second
```

When sort values tie, the database may return tied rows in a different order each query, so pagination shows **duplicates** on page 2 and **skips** other rows. Always add a unique tie-breaker: `ORDER BY created_at DESC, id DESC`. With Spring: `Sort.by("createdAt").descending().and(Sort.by("id"))`.

### `Pageable` is 0-based; `size` is attacker-controlled

`?page=1` is the **second** page; frontends often assume 1-based. (Spring can flip with `one-indexed-parameters=true`, but then `Page.getNumber()` surprises you.) And `?size=1000000` would load the whole table - Spring silently caps `size` at `max-page-size` (default 2000, still large), so set it to something sane like 50-100.

### Exposing sequential IDs

`/orders/1001` invites `/orders/1002`. If you only check "is the user logged in?" and not "does this order belong to this user?", anyone can read everyone's orders: an **IDOR** (insecure direct object reference), one of the most common real-world vulnerabilities. Always authorize access to the specific object; random UUIDs additionally stop guessing and leaking business volume.

### "Bug fixes" that break clients

Renaming `userName` to `username`, changing `status` from `ACTIVE` to `active`, turning a number into a string, making an optional field required, removing an enum value, or changing a default sort - all **breaking changes**, even when they feel like cleanups. Clients that deserialize strictly (enums!) crash when you *add* an enum value, so tell them to handle unknown values.

### Dates, trailing slashes, casing

Send timestamps as **ISO-8601 in UTC**: `"2025-03-01T10:15:30Z"`. Don't send epoch millis in one place and `dd/MM/yyyy` in another. In Boot 3 the trailing slash is *not* matched any more: `GET /books/` returns 404 if only `/books` is mapped. Pick the no-trailing-slash style and keep paths case-consistent (URL paths are case-sensitive).

### `200` vs `201` + `Location`

Returning `200` for creation works but loses information: `201 Created` plus a `Location` header tells clients the new URL. Clients (and generated SDKs) rely on it.

### Query-string limits and secrets in URLs

URLs get logged by proxies, browsers, load balancers and analytics tools. **API keys or tokens in the query string** (`?apiKey=...`) leak into those logs and into `Referer` headers. Use `Authorization` headers. Also expect URL-length limits (often ~8 KB) for big filters (see the `POST` search above).

### Springdoc mix-ups with Spring Boot 3

The old artifact `springdoc-openapi-ui` (1.x) is for Boot 2 and `javax.*`; with Boot 3 it fails to start or simply shows nothing. Use `springdoc-openapi-starter-webmvc-ui` 2.x (or `-webflux-ui` for WebFlux). Springdoc 2.x versions track Spring Boot versions, so check the compatibility table when you upgrade.

### Swagger UI in production

Left on, `/swagger-ui.html` and `/v3/api-docs` hand attackers a complete map of your API, including internal endpoints. Disable them in production:

```properties title="application-prod.properties"
springdoc.api-docs.enabled=false
springdoc.swagger-ui.enabled=false
```

or put them behind authentication / an internal network.

## Recap

- An API is a contract: consistent nouns, standard methods, correct status codes.
- Know safe/idempotent: `GET`/`PUT`/`DELETE` retry safely; `POST` needs an `Idempotency-Key` when duplicates hurt.
- `201` + `Location` for creation, `204` for empty success, `400/409/422` chosen consistently.
- `PUT` = full replace; `PATCH` = partial (watch absent vs `null`).
- Paginate everything, cap page size, add a unique tie-breaker to sorts, and use keyset paging for deep/large data.
- Evolve with additive changes; use versioning plus `Deprecation`/`Sunset` for breaking ones.
- Document with springdoc (`springdoc-openapi-starter-*`), and turn Swagger UI off in production.
- Authorize per object, not just per login (IDOR).

## Check yourself

:::qa Why is `POST /payments` dangerous to retry, and how do real APIs make it safe?
`POST` isn't idempotent, so a retry after a timeout may create a second payment. Clients send an `Idempotency-Key` header; the server stores the key and result and returns the stored result for repeats.
:::

:::qa A client requests `?page=1&size=20` with Spring Data defaults. Which rows does it get?
Rows 21-40, because `page` is zero-based (page 0 is the first page).
:::

:::qa Page 2 of a sorted list shows an item that was already on page 1. What's the likely cause and fix?
The sort key has ties (e.g. same `created_at`), so the order isn't stable between queries. Add a unique tie-breaker such as `id` to the sort.
:::

:::qa What's the difference between `PUT` and `PATCH` if the body is `{"name":"Ann"}`?
`PUT` means "this is the full resource", so unspecified fields would be reset/cleared (or rejected). `PATCH` means "change only name", leaving other fields as they are.
:::

:::qa You added springdoc with Boot 3 but get no Swagger UI. What did you probably use?
The old `springdoc-openapi-ui` 1.x. Boot 3 needs `springdoc-openapi-starter-webmvc-ui` 2.x.
:::
