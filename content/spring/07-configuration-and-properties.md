---
title: Configuration & Properties
summary: Keep URLs, passwords and ports out of code - application.properties vs YAML, @Value, @ConfigurationProperties, relaxed binding and property precedence.
level: intermediate
---

## Why do we need this?

Look at what happens when settings live inside the code:

```java
class MailClient {
    private final String host = "smtp.test.company.com";   // ❌ test server
    private final String password = "Sup3rSecret!";         // ❌ secret in Git
    private final int port = 2525;
}
```

- To deploy to production you must **edit the code and rebuild**, so the artifact you tested is not the one you ship.
- The password is now in your Git history forever.
- Dev, test and prod each need different values (database, API keys, timeouts), and operations teams should be able to change them **without touching Java**.

The **twelve-factor app** guideline says it directly: store config in the environment, build once, run anywhere. Spring Boot's configuration system lets the same jar read different values depending on where it runs: a file next to it, an environment variable, a command-line flag, or a secret mounted by Kubernetes.

:::why
Externalised configuration lets one build artifact behave differently in dev, test and prod, and keeps secrets and environment details out of your source code.
:::

## The idea in plain words

Think of **settings on a phone**. The apps are the same for everyone, but each phone has its own language, volume and wifi password. The settings can be changed in several places, and if two places disagree, a clear rule says who wins (a parental-control setting beats a user setting).

Spring Boot collects settings from many **property sources**, stacks them in a **priority order**, and lets your code read them either one by one (`@Value`, `Environment`) or all at once as a **typed object** (`@ConfigurationProperties`).

```text
 higher priority wins
 +--------------------------------+
 | command-line args (--x=1)      |
 | environment variables          |
 | application-{profile}.yml      |
 | application.yml                |
 | defaults in code               |
 +--------------------------------+
        |   merged into one Environment
        v
  @Value("${x}")    @ConfigurationProperties(prefix="app")
```

## How it works

### `application.properties` vs `application.yml`

```properties title="application.properties"
server.port=9090
app.name=Shop
app.mail.host=smtp.example.com
app.mail.timeout=5s
app.allowed-origins[0]=https://a.com
app.allowed-origins[1]=https://b.com
```

```yaml title="application.yml"
server:
  port: 9090
app:
  name: Shop
  mail:
    host: smtp.example.com
    timeout: 5s
  allowed-origins:
    - https://a.com
    - https://b.com
```

Both mean the same thing. YAML is hierarchical and nicer for lists and nesting; `.properties` is flat and harder to get wrong. If both exist in the same location, `.properties` wins. A YAML file may hold several **documents** separated by `---` (used for profiles, see the Profiles topic).

### `@Value` for single values

```java
@Value("${app.name}") private String name;
@Value("${app.mail.timeout:3s}") private Duration timeout;   // default after ':'
```

### `Environment` for programmatic access

```java
@Service
class Info {
    Info(Environment env) {
        String host = env.getProperty("app.mail.host");                 // null if absent
        int port = env.getProperty("app.mail.port", Integer.class, 25); // typed default
        String must = env.getRequiredProperty("app.name");              // throws if absent
    }
}
```

### Type-safe `@ConfigurationProperties`

Group related settings into one class instead of scattering `@Value`s. In Boot 3 a **record** is ideal:

```java title="AppProperties.java"
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

import java.time.Duration;
import java.util.List;
import java.util.Map;

@ConfigurationProperties(prefix = "app")
@Validated
public record AppProperties(
        @NotBlank String name,
        @Valid Mail mail,
        List<String> allowedOrigins,
        Map<String, String> features) {

    public record Mail(
            @NotBlank String host,
            @DefaultValue("5s") Duration timeout,
            @DefaultValue("25") int port) { }
}
```

```yaml
app:
  name: Shop
  mail:
    host: smtp.example.com
  allowed-origins: [https://a.com, https://b.com]
  features:
    dark-mode: "true"
    beta: "false"
```

Register it by scanning or explicitly:

```java
@SpringBootApplication
@ConfigurationPropertiesScan            // finds all @ConfigurationProperties classes
public class DemoApplication { }
// or: @EnableConfigurationProperties(AppProperties.class) on any @Configuration
```

Then inject like any bean: `MailService(AppProperties props)`. A record (or a class with a single parameterised constructor) uses **constructor binding**: values are passed in, the object is immutable. A classic class with getters/setters uses **JavaBean binding**.

`Duration` accepts `30s`, `5m`, `2h`, `PT30S` (ISO-8601); `DataSize` accepts `10MB`, `512KB`. Add the optional `spring-boot-configuration-processor` dependency to generate metadata so your IDE auto-completes your own properties.

### Relaxed binding

For `@ConfigurationProperties`, these all bind to the Java property `dbUrl` under prefix `my-app`:

| Source | Form |
|---|---|
| `.properties`/`.yml` (recommended) | `my-app.db-url` (kebab-case) |
| `.properties` alternatives | `my-app.dbUrl`, `my_app.db_url` |
| Environment variable | `MYAPP_DBURL` (UPPER_CASE, dots become `_`, **dashes are removed**) |

Env var rules: replace each `.` with `_`, **remove** any `-`, and uppercase everything. So `my-app.db-url` becomes `MYAPP_DBURL`. Shells cannot hold `-` in names, hence the rule. Boot 3 also still accepts an older style where `-` becomes `_` (`MY_APP_DB_URL`), but prefer the official form; if both are set, `MYAPP_DBURL` wins. List elements use an index between underscores: `MY_ACME_1_OTHER` means `my.acme[1].other`; for a simple list a comma value is easier: `MYAPP_ORIGINS=https://a.com,https://b.com`.

### Where properties come from: precedence (highest first)

1. `@TestPropertySource` and `@SpringBootTest(properties=...)` (tests only)
2. **Command-line arguments** (`--server.port=9000`)
3. `SPRING_APPLICATION_JSON` environment variable (inline JSON)
4. Java system properties (`-Dserver.port=9000`)
5. **OS environment variables** (`SERVER_PORT=9000`)
6. `random.*` values
7. **Config files**, in this order (highest first):
   - profile-specific files *outside* the jar (`./config/application-prod.yml`)
   - application files *outside* the jar (`./config/application.yml`)
   - profile-specific files *inside* the jar (`application-prod.yml` in `src/main/resources`)
   - application files *inside* the jar (`application.yml` in `src/main/resources`)
8. `@PropertySource` annotations on your config classes
9. Defaults set in code (`SpringApplication.setDefaultProperties`)

A higher source overrides a lower one **per key**: the rest of the keys are still read from lower sources.

:::edge Outside beats inside, even across profiles
An external `config/application.yml` (no profile) overrides the `application-prod.yml` packaged in your jar. "Profile files always win" is only true when both files sit in the same place. Topic 08 (Profiles & environments) walks through this with a real run.
:::

### External config locations and imports

Boot automatically looks for `application.*` in these places (later ones override earlier ones): classpath root, `classpath:/config/`, the current directory, `./config/`, and `./config/*/`. So an ops team can drop `config/application.yml` next to your jar to override what is inside it.

```properties
# comma-separated list; "optional:" means "do not fail if it is missing"
# 1st entry: an extra file
# 2nd entry: a folder with one file per key (e.g. mounted Kubernetes secrets)
spring.config.import=optional:file:./secrets.properties,optional:configtree:/run/secrets/
```

```bash
java -jar app.jar --spring.config.additional-location=file:/etc/shop/
java -jar app.jar --spring.config.location=file:/etc/shop/app.yml   # REPLACES default locations
```

### Placeholders, defaults and random values

```properties
app.base-url=https://${app.host:localhost}:${server.port}/api
app.secret=${random.uuid}
app.pin=${random.int(1000,9999)}
```

`${name:default}` falls back to the default; placeholders can reference other properties.

### Secrets

- Never commit passwords, tokens or keys. Do not put them in `application.yml` in Git.
- Provide them at runtime: environment variables (`SPRING_DATASOURCE_PASSWORD`), mounted files (`configtree:`), or a secret manager (HashiCorp Vault, AWS Secrets Manager, Kubernetes secrets via Spring Cloud integrations).
- In the file, reference an env var: `spring.datasource.password=${DB_PASSWORD}`.

### `@PropertySource` and `@RefreshScope`

`@PropertySource("classpath:extra.properties")` loads an extra properties file into the environment. It does **not** support YAML out of the box and is processed late, while the context is refreshing (too late for `logging.*` and `spring.main.*` settings). `@RefreshScope` (Spring Cloud) lets selected beans pick up changed properties at runtime without restart.

## Edge cases & gotchas

### YAML: tabs and indentation

```yaml
server:
	port: 8080          # ❌ a TAB character
```

```output
found character '\t(TAB)' that cannot start any token. (Do not use \t(TAB) for indentation)
```

YAML allows spaces only, and indentation *is* the structure. A key indented wrongly silently ends up under the wrong parent (`port` under `app` instead of `server`) and is ignored.

### YAML boolean and number traps

```yaml
country: NO          # ❌ parsed as boolean false (Norway!)
flag: on             # boolean true
answer: yes          # boolean true
zip: 01234           # leading zero: octal in YAML 1.1
version: 1.10        # a float 1.1, not the string "1.10"
```

Spring's YAML parser follows YAML 1.1, where `yes/no/on/off` (including `NO`) are booleans and `0123` is octal. (The YAML 1.1 spec also lists `y`/`n`, but Spring's parser, SnakeYAML, leaves those as text.) The fix is to **quote**: `country: "NO"`, `zip: "01234"`, `version: "1.10"`. Values starting with `@`, `%`, `*`, `&` or a backtick also need quotes (`@project.version@` from Maven filtering must be quoted).

### Lists in properties files

```properties
# comma separated: fine
app.allowed-origins=https://a.com,https://b.com
# index syntax for objects
app.servers[0].name=a
app.servers[1].name=b
```

Keep comments on their own lines: in `.properties`, a `#` after a value is part of the value. A comma list works for `List<String>` (a comma inside a value needs the index form or YAML). Mixing styles for the same key across files gets confusing, so pick one.

### Lists replace, they do not merge

```yaml
# application.yml           # application-prod.yml
app:                        app:
  allowed-origins:            allowed-origins:
    - a.com                     - c.com
    - b.com
```

With profile `prod`, `allowedOrigins` is `[c.com]` and not `[a.com, b.com, c.com]`. Maps merge key by key; **lists are replaced as a whole**. Same for a list overridden by an env var.

### Setters required (or constructor binding), else silently null

```java
@ConfigurationProperties("app")
class Props {
    private String name;                 // ❌ no setter, no constructor binding
    public String getName() { return name; }
}
```

JavaBean binding needs setters (or Lombok `@Data`/`@Setter`). Without them the field stays `null` with **no error**. (Exception: a `List`, `Map` or nested object that you initialise yourself can be filled through its getter.) Use a record, or add setters.

### Not registered: bean not found

```output
Parameter 0 of constructor in com.shop.MailService required a bean of type
'com.shop.AppProperties' that could not be found.
```

A `@ConfigurationProperties` class is not automatically a bean. Add `@ConfigurationPropertiesScan`, `@EnableConfigurationProperties(AppProperties.class)`, or `@Component` (for a JavaBean-style class).

### Typos are silently ignored

`app.mial.host=...` binds to nothing and no error is printed, because `ignoreUnknownFields` defaults to `true`. Set `@ConfigurationProperties(prefix="app", ignoreUnknownFields=false)` to fail on unknown keys under your prefix (and rely on IDE metadata to spot typos).

### Validation fails startup: a good thing

```output
Binding to target ... AppProperties failed:

    Property: app.name
    Value: ""
    Reason: must not be blank

Action:

Update your application's configuration
```

With `@Validated` (and `spring-boot-starter-validation`) invalid config stops the app at boot instead of failing at 3 a.m. Nested objects need `@Valid` to be validated.

### Precedence surprises: the environment overrides your file

A forgotten `SPRING_DATASOURCE_URL` in your shell or Docker image beats `application.yml`, and a command-line `--server.port` beats both. When "my file change has no effect", check env vars, `-D` flags and the `config/` folder next to the jar. `/actuator/env` (when exposed) shows which source supplied each value.

### `@Value` does not fully relax

```java
@Value("${my-app.db-url}") String a;  // ✅ also finds dbUrl, db_url and MYAPP_DBURL
@Value("${my-app.dbUrl}")  String b;  // ❌ does NOT find my-app.db-url in your file
```

Relaxed matching in `@Value` only works well when the placeholder uses the canonical form: lowercase kebab-case. It also cannot bind maps or lists of objects the way `@ConfigurationProperties` can. So write kebab-case keys in `@Value`, or better, use `@ConfigurationProperties`.

### Env var name rules

```bash
export MY-APP_DB=1     # ❌ bash: export: `MY-APP_DB=1': not a valid identifier
export MYAPP_DB=1      # ✅ binds to my-app.db (dashes removed)
export MY_APP_DB=1     # ⚠ also binds to my-app.db, AND to my.app.db
```

Shells do not allow `-` or `.` in names. The official mapping is mechanical: dots to `_`, dashes removed, uppercase. Spring Boot 3 also checks the older form (dashes to `_`) for backward compatibility, so `MY_APP_DB_URL` does reach `my-app.db-url`. The catch is that the same variable also matches `my.app.db.url`. Stick to the official form, so there is no doubt which key you meant.

### Optional and missing imports

`spring.config.import=file:./secrets.properties` fails startup if the file is missing (`ConfigDataResourceNotFoundException`, with the message `Config data resource ... does not exist`). Prefix with `optional:` if absence is acceptable.

### Duration defaults

A bare number has a unit that depends on the field: `timeout=30` for a `Duration` means milliseconds unless the field has `@DurationUnit(ChronoUnit.SECONDS)`. Always write the unit: `30s`.

### Tests

```java
@SpringBootTest(properties = "app.name=TestShop")
@TestPropertySource(properties = "app.mail.host=localhost")
class Tests {

    @DynamicPropertySource   // values only known at runtime, e.g. Testcontainers
    static void props(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", postgres::getJdbcUrl);   // a static container field
    }
}
```

### Third-party objects with `@ConfigurationProperties` on a `@Bean`

```java
@Bean
@ConfigurationProperties("app.pool")          // sets setters on the returned object
HikariDataSource second() {
    return DataSourceBuilder.create().type(HikariDataSource.class).build();
}
```

### Do not leak secrets through Actuator

`/actuator/env` and `/actuator/configprops` can expose configuration. Since Boot 3 values are masked by default (`management.endpoint.env.show-values=never`), but exposing these endpoints publicly is still dangerous; secure and limit them.

### `$` and `${` in passwords

`password=ab$cd` is fine, but `password=ab${cd}` is read as a placeholder. If `cd` is not defined, `@Value` and `Environment.getProperty` fail with `Could not resolve placeholder 'cd'`, while `@ConfigurationProperties` binding silently keeps the text `${cd}`. If `cd` *is* defined, its value is swapped in without any warning. Avoid `${` in secrets, and in shells quote values with single quotes (`export DB_PASS='p$ss'`).

## Recap

- Externalise config so one build runs everywhere; never hard-code or commit secrets.
- `application.properties` is flat, YAML is hierarchical; quote anything ambiguous (`"NO"`, `"01234"`).
- Use `@Value` for one-offs and `Environment` for dynamic lookups; use `@ConfigurationProperties` (records + `@Validated`) for groups of settings.
- Register properties classes with `@ConfigurationPropertiesScan` or `@EnableConfigurationProperties`.
- Relaxed binding: kebab-case in files, `UPPER_SNAKE_CASE` in env vars.
- Precedence: command line > env vars > config files (external profile > external > packaged profile > packaged) > defaults; lists replace, maps merge.
- Typos and missing setters fail silently unless you validate or set `ignoreUnknownFields=false`.

## Check yourself

:::qa In YAML you write `country: NO` and your app thinks the country is `false`. Why, and how do you fix it?
Spring's YAML parser follows YAML 1.1, which treats `NO`, `no`, `off` and friends as booleans. Quote it: `country: "NO"`.
:::

:::qa `application.yml` has `server.port: 8080` and the environment has `SERVER_PORT=9000`. Which port is used?
9000. Environment variables have higher precedence than `application.yml`.
:::

:::qa A `@ConfigurationProperties` class has getters but no setters and no constructor binding. What do you see at runtime?
The fields silently stay `null` or default, with no error. Add setters, use a record/constructor binding, or Lombok.
:::

:::qa `application.yml` has a 2-element list and `application-prod.yml` a 1-element list for the same key. What is the list under `prod`?
Only the one element from the prod file. Lists are replaced, not merged (maps are merged per key).
:::

:::qa How would you make bad configuration stop startup with a clear message?
Add `@Validated` to the `@ConfigurationProperties` class with constraints such as `@NotBlank`, with `spring-boot-starter-validation` on the classpath (use `@Valid` on nested objects). Binding fails with a `BindValidationException` and the app does not start.
:::
