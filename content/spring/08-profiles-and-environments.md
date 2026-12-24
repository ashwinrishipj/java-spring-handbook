---
title: Profiles & Environments
summary: Switch beans and settings between dev, test and prod with profiles, and avoid the silent mistakes that run production with development config.
level: intermediate
---

## Why do we need this?

Your app behaves differently depending on where it runs. On your laptop it should use a small local database and print emails to the console. In production it must use the real database and really send them.

Without a proper tool, you end up with this:

```java
if (System.getenv("ENV").equals("prod")) {       // ❌ NPE if ENV is not set
    mailer = new SmtpMailer();
} else {
    mailer = new FakeMailer();                   // a typo like "prd" lands here
}
```

The same `if` gets copied into many classes. Configuration values get edited by hand before each release, and one day someone ships the test database URL.

A **profile** is a named switch, such as `dev` or `prod`. You label beans and config files with it, then turn it on from outside the application. The code stays the same; only the switch changes.

:::why
Profiles let one build choose a different set of beans and settings for each environment, without editing or rebuilding it.
:::

In *Configuration & Properties* you learned where values come from. Profiles decide **which** of those values and beans are in play.

## The idea in plain words

Think of a **phone's sound modes**: normal, silent, driving. The phone is the same. Choosing a mode changes a bundle of settings at once. You can even combine some ("driving" plus "low battery"), and if two modes disagree about one setting, a fixed rule decides.

```text
                  spring.profiles.active=prod
                              |
          +-------------------+-------------------+
          v                                       v
  application.yml  (always)              beans without @Profile  (always)
  + application-prod.yml (on top)        + beans with @Profile("prod")
```

The **Environment** is Spring's object that holds both things: the list of active profiles and all the property values.

## How it works

### Profile-specific files

Put common settings in `application.yml`. Put only the **differences** in `application-{profile}.yml`.

```yaml title="application.yml"
app:
  url: http://localhost:8080
  color: blue
```

```yaml title="application-prod.yml"
app:
  url: https://shop.example.com
```

With `prod` active, `app.url` comes from the prod file and `app.color` is still `blue`. Values override **key by key**.

`.properties` files work the same way: `application-prod.properties`.

### Turning a profile on

| How | Example |
|---|---|
| Command line | `java -jar app.jar --spring.profiles.active=prod` |
| Environment variable | `SPRING_PROFILES_ACTIVE=prod java -jar app.jar` |
| JVM system property | `java -Dspring.profiles.active=prod -jar app.jar` |
| Maven plugin | `mvn spring-boot:run -Dspring-boot.run.profiles=dev` |
| In code | `new SpringApplicationBuilder(App.class).profiles("dev")` |
| In tests | `@ActiveProfiles("test")` |

Always check the startup log. It tells you which case you are in:

```output
No active profile set, falling back to 1 default profile: "default"
The following 1 profile is active: "dev"
The following 2 profiles are active: "dev", "prod"
```

When **no** profile is active, Spring uses one called `default`. So `application-default.yml` and `@Profile("default")` apply only in that situation.

### Choosing beans with `@Profile`

```java
interface Mailer { String send(); }

@Component
@Profile("dev")
class FakeMailer implements Mailer {
    public String send() { return "fake"; }
}

@Component
@Profile("prod")
class SmtpMailer implements Mailer {
    public String send() { return "smtp"; }
}
```

Code that needs a `Mailer` just asks for one. It never knows which it got.

`@Profile` also works on a `@Configuration` class (all its beans) and on a single `@Bean` method.

### Profile expressions

| Expression | Active when |
|---|---|
| `@Profile("prod")` | `prod` is active |
| `@Profile("!prod")` | `prod` is **not** active |
| `@Profile({"dev", "test"})` | either one is active |
| `@Profile("prod & eu")` | both are active |
| `@Profile("prod & (eu | us)")` | `prod` and at least one of the two |

### Several documents in one YAML file

Instead of separate files, you can divide one file with `---`:

```yaml title="application.yml"
app:
  url: base
---
spring:
  config:
    activate:
      on-profile: dev
app:
  url: doc-dev
---
spring:
  config:
    activate:
      on-profile: "prod & eu"
app:
  url: doc-prod-eu
```

Documents lower down override higher ones. For a `.properties` file the separator is `#---`.

### Groups and includes

A **group** is a short name for several profiles:

```yaml
spring:
  profiles:
    group:
      production: "prod,metrics"
    include: common
```

Starting with `--spring.profiles.active=production` gives:

```output
The following 4 profiles are active: "common", "production", "prod", "metrics"
```

`include` adds profiles on top of whatever is active. `active` is replaced by a higher source such as the command line.

### Asking the `Environment`

```java
@Component
class Banner {
    Banner(Environment env) {
        String[] active = env.getActiveProfiles();           // empty if none
        boolean prod = env.acceptsProfiles(Profiles.of("prod"));
        String url = env.getProperty("app.url");
    }
}
```

Use this sparingly. If you find `if (prod)` inside business code, you probably want two beans, or better, a property.

### Profile or property?

| Use a property when | Use a profile when |
|---|---|
| only a value differs (URL, size, timeout) | a whole bean or setup differs |
| operators should tune it | a named environment bundle helps |
| one feature is switched on or off | several settings change together |

For a single feature flag, `@ConditionalOnProperty(name = "app.audit.enabled", havingValue = "true")` is clearer than inventing an `audit` profile. See *Auto-configuration & Starters* for conditions.

## Edge cases & gotchas

### A typo is accepted silently

```bash
java -jar app.jar --spring.profiles.active=prdo
```

```output
The following 1 profile is active: "prdo"
```

Spring has no list of "valid" profiles. There is no `application-prdo.yml`, so you get only the base settings, and no `prod` bean is created. If your base `application.yml` holds development values, production now runs with them.

:::warn
Keep the base file safe for the worst case. Do not give production-critical settings a harmless-looking default, so that a missing profile fails loudly.
:::

### No bean for the current profile

With only `FakeMailer` (`dev`) and `SmtpMailer` (`prod`), start with no profile and inject `Mailer`:

```output
APPLICATION FAILED TO START
...
Parameter 0 of constructor in com.example.demo.OrderService required a bean of type
'com.example.demo.Mailer' that could not be found.
```

Fix it with `@Profile("!prod")` on the fake one, so it is the fallback everywhere except production.

### Two profiles, two beans

`--spring.profiles.active=dev,prod` creates **both** mailers, and injection fails with `expected single matching bean but found 2`. Profiles do not exclude each other. Mutually exclusive choices need expressions such as `@Profile("dev & !prod")`, or a property instead.

### With several profiles, the last one wins

`application-dev.yml` sets `app.url: dev-url`, and `application-prod.yml` sets `app.url: prod-url`:

```output
--spring.profiles.active=dev,prod   ->  app.url=prod-url
--spring.profiles.active=prod,dev   ->  app.url=dev-url
```

The order of the list matters for property values, though not for which beans exist.

### A file outside the jar beats a profile file inside it

The jar contains `application-prod.yml` with `url: prod-url`. Someone drops a `config/application.yml` next to the jar with `url: external-base`:

```output
--spring.profiles.active=prod   ->  app.url=external-base
```

Surprising, because "prod is more specific". Boot orders config files by **location first**: packaged `application`, packaged `application-{profile}`, external `application`, external `application-{profile}`, each overriding the one before. To beat an external base file, put the value in an external `application-prod.yml`, or use an environment variable.

### The environment variable is replaced, not combined

```bash
SPRING_PROFILES_ACTIVE=dev java -jar app.jar --spring.profiles.active=prod
```

```output
The following 1 profile is active: "prod"
```

The command line replaces the whole list. You do not get `dev,prod`. The same applies to `spring.profiles.active` written in `application.yml`: any higher source wipes it out. Use `spring.profiles.include` or a group when you mean "also".

### `active` and `include` do not belong in profile files

A file for one profile cannot switch on others:

```yaml title="application-prod.yml"
spring:
  profiles:
    active: dev        # ❌ not allowed here
```

```output
InvalidConfigDataPropertyException: Property 'spring.profiles.active' imported from
location 'class path resource [application-prod.yml]' is invalid in a profile specific
resource
```

`include` inside an `on-profile` document fails too, with `InactiveConfigDataAccessException`. Use `spring.profiles.group` instead.

:::edge
Surprise: in a test with Boot 3.5.16, `spring.profiles.active` inside an `on-profile: dev` document raised no error and activated its value even though `dev` was off. Never put it in a conditional document.
:::

### The old `spring.profiles` key

```yaml
spring:
  profiles: dev        # ❌ Boot 2.3 style
```

```output
InvalidConfigDataPropertyException: Property 'spring.profiles' ... is invalid and should
be replaced with 'spring.config.activate.on-profile'
```

You will meet this when copying old tutorials.

### Mixing `&` and `|` without brackets

```java
@Profile("prod & eu | test")    // ❌ which binds first?
```

```output
java.lang.IllegalArgumentException: Malformed profile expression [prod & eu | test]
```

Spring refuses to guess. Write `(prod & eu) | test`.

### Strange characters in profile names

```output
java.lang.IllegalStateException: Profile '-dev' must start and end with a letter or digit
```

Boot 3.5 checks profile names. A stray dash from a shell script, or `dev!`, now stops startup. Stick to letters, digits and dashes in the middle.

### `default` disappears when anything is active

`@Profile("default")` and `application-default.yml` are used **only** when no profile is active. Adding an unrelated profile such as `metrics` turns them all off. Do not treat `default` as "the base"; the base is plain `application.yml` and beans without `@Profile`.

### Profiles are not a place for secrets

`application-prod.yml` in Git with the real password is still a leaked password. A profile chooses settings; it does not protect them. Refer to an environment variable with `${DB_PASSWORD}` as shown in *Configuration & Properties*.

:::interview
"How do you manage configuration for different environments?" A good answer: one artifact, common values in `application.yml`, small profile files for differences, secrets and last-minute overrides from environment variables, activation from outside the jar, and as few profile-specific beans as possible so test and prod stay alike.
:::

## Recap

- A profile is a named switch for beans (`@Profile`) and config (`application-{name}.yml` or `on-profile` documents).
- Activate it from outside: command line, `SPRING_PROFILES_ACTIVE`, or `@ActiveProfiles` in tests.
- Base settings always load; profile settings override them key by key; the last profile in the list wins.
- External files beat packaged files, even packaged profile files.
- `active` is replaced by higher sources; use `group` or `include` to add profiles.
- Misspelled profiles are silently accepted, so read the startup log.

## Check yourself

:::qa No profile is set. Which of `@Profile("dev")`, `@Profile("!prod")`, `@Profile("default")` beans are created?
`!prod` and `default`. The `dev` bean is not.
:::

:::qa With `--spring.profiles.active=prod,dev`, both profile files set `app.url`. Which value wins?
The one in `application-dev.yml`, because `dev` is last in the list.
:::

:::qa `application.yml` says `spring.profiles.active: dev` and the server sets `SPRING_PROFILES_ACTIVE=prod`. What is active?
Only `prod`. The environment variable replaces the file's value.
:::

:::qa What happens if you misspell the profile as `prdo`?
The app starts normally with `prdo` active. No prod file or prod bean applies, so base settings are used, or startup fails only if a required bean or property is then missing.
:::

:::qa How can one name switch on both `prod` and `metrics`?
Define `spring.profiles.group.production: "prod,metrics"` and activate `production`.
:::
