---
title: Date and Time API (java.time)
summary: Why the old Date/Calendar broke everyone, and how LocalDate, Instant, ZonedDateTime, Duration and formatters work, including DST traps.
level: intermediate
---

## Why do we need this?

Dates look simple until you write code for them. The original Java classes (`java.util.Date`, `Calendar`, `SimpleDateFormat`) were so error-prone that almost every project ended up adding a third-party library. Here are real surprises from the old API:

```java
Date d = new Date(2024 - 1900, 0, 31);            // year is "since 1900", month is 0-based
System.out.println(d.getYear() + " " + d.getMonth());

Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
cal.clear(); cal.set(2024, 1, 15);                // you meant January? 1 = FEBRUARY
System.out.println(cal.get(Calendar.MONTH) + " " + cal.getTime().toInstant());

Date a = new Date(0); Date b = a; b.setTime(1000);   // Date is MUTABLE: 'a' changed too
System.out.println(a.getTime());

new SimpleDateFormat("yyyy-MM-dd").parse("2024-13-45");  // month 13, day 45: accepted!
```

```output
124 0
1 2024-02-15T00:00:00Z
1000
```

The last line does not fail; it quietly returns **2025-02-14** (lenient parsing rolls over). On top of this, `Date` is mutable (bugs when shared), `SimpleDateFormat` is not thread-safe, `Date` has no time zone but *prints* one, and nothing separates "a date", "a time" and "a moment in time".

Java 8 added the `java.time` package, which fixes all of that: **immutable** types, **1-based months**, one class per concept, explicit time zones, and thread-safe formatters.

:::why
`java.time` gives you small, immutable, clearly named types ("a date", "a time", "a moment", "an amount of time"), so date bugs become compile errors or obvious exceptions instead of silent wrong answers.
:::

## The idea in plain words

Imagine four different questions about time:

1. *"What day is the meeting?"* A calendar date, no clock and no place: **`LocalDate`**. (Same for `LocalTime`: "closing time is 17:00".)
2. *"When did this happen, for everyone on Earth?"* A single point on the global timeline: **`Instant`**. It has no time zone; it is "UTC seconds since 1970".
3. *"What does the wall clock in Tokyo show at that moment?"* A moment **plus a place and its rules** (daylight saving): **`ZonedDateTime`**.
4. *"How long?"* An amount, not a position: **`Duration`** (exact seconds) or **`Period`** (calendar days/months/years).

```text
Instant  (global moment, UTC)
   |  + ZoneId
   v
ZonedDateTime  (moment + zone rules)  <->  OffsetDateTime (moment + fixed offset +05:30)
   |  drop the zone
   v
LocalDateTime (date + time, NO zone: "2024-03-10T01:30")
   |  split
   v
LocalDate        LocalTime
```

Rule of thumb: keep **moments** as `Instant` (store in UTC), and convert to a zone only when you show them to a human.

## How it works

### The main types

| Type | Holds | Example | Use for |
|---|---|---|---|
| `LocalDate` | date only | `2024-01-31` | birthdays, due dates |
| `LocalTime` | time only | `14:30` | opening hours |
| `LocalDateTime` | date + time, no zone | `2024-03-10T01:30` | "wall clock" values, form input |
| `ZonedDateTime` | date + time + zone | `...-05:00[America/New_York]` | calendar events, DST-aware math |
| `OffsetDateTime` | date + time + fixed offset | `2024-03-10T01:30+05:30` | databases/APIs with an offset |
| `Instant` | point on timeline (UTC) | `2024-05-01T10:15:30Z` | timestamps, logs, audits |
| `Duration` | seconds + nanos | `PT25H` | elapsed time, timeouts |
| `Period` | years/months/days | `P2M5D` | ages, "3 months later" |
| `ZoneId` | a region's rules | `Asia/Kolkata` | convert instants to local time |
| `DayOfWeek`, `Month`, `Year`, `YearMonth` | enums / small values | `MONDAY`, `2024-02` | calendar logic |

### Creating and doing arithmetic

```java
LocalDate ld = LocalDate.of(2024, 1, 31);
System.out.println(ld + " " + ld.getMonth() + " " + ld.getMonthValue() + " " + ld.getDayOfWeek());
LocalDate plus = ld.plusDays(1);
System.out.println(ld + " -> " + plus);

LocalDate.of(2024, 1, 15).with(TemporalAdjusters.lastDayOfMonth());           // 2024-01-31
LocalDate.of(2024, 1, 15).with(TemporalAdjusters.next(DayOfWeek.MONDAY));     // 2024-01-22
YearMonth.of(2024, 2).lengthOfMonth();                                        // 29
```

```output
2024-01-31 JANUARY 1 WEDNESDAY
2024-01-31 -> 2024-02-01
```

`ld` did not change: every `plus*`, `minus*`, `with*` method returns a **new** object. That is what "immutable" means, and it is why these types are safe to share between threads.

### Instants, zones and conversions

```java
Instant now = Instant.parse("2024-05-01T10:15:30Z");
now.atZone(ZoneId.of("Asia/Kolkata"));    // 2024-05-01T15:45:30+05:30[Asia/Kolkata]
now.toEpochMilli();                       // 1714558530000
now.getEpochSecond();                     // 1714558530

LocalDateTime ldt = LocalDateTime.of(2024, 3, 10, 1, 30);
ldt.atZone(ZoneId.of("America/New_York")).toInstant();   // 2024-03-10T06:30:00Z
ldt.toInstant(ZoneOffset.UTC);                           // 2024-03-10T01:30:00Z
```

The same wall-clock time becomes a *different* instant depending on which zone you say it was in. That is exactly why a `LocalDateTime` alone cannot be turned into an instant.

### Duration vs Period

```java
Duration.ofDays(1).getSeconds();    // 86400   (exactly 24 hours)
Period.ofDays(1);                   // P1D     (one calendar day, length depends on DST)
Duration.ofHours(25);               // PT25H
Duration.ofSeconds(3725);           // PT1H2M5S
Period.between(LocalDate.of(2024, 1, 15), LocalDate.of(2024, 3, 20));   // P2M5D
ChronoUnit.DAYS.between(LocalDate.of(2024, 1, 1), LocalDate.of(2024, 1, 2));  // 1
```

`Duration` is "machine time" (seconds). `Period` is "human calendar time" (days, months, years). Use `Duration` with `Instant`/`LocalTime`/zoned times and `Period` with `LocalDate`.

### Formatting and parsing with `DateTimeFormatter`

```java
LocalDateTime t = LocalDateTime.of(2024, 12, 30, 15, 5, 9);
t.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME);                       // 2024-12-30T15:05:09
t.format(DateTimeFormatter.ofPattern("dd/MM/yyyy hh:mm a", Locale.US)); // 30/12/2024 03:05 PM

LocalDate.parse("05/01/2024", DateTimeFormatter.ofPattern("dd/MM/yyyy")); // 2024-01-05
LocalDate.parse("2024-01-05");    // ISO format needs no formatter
```

`DateTimeFormatter` instances are **immutable and thread-safe**: create them once as `static final` constants.

Pattern letters you need: `yyyy` year, `MM` month number (`MMM` = Jan, `MMMM` = January), `dd` day, `HH` hour 0-23, `hh` hour 1-12 (use with `a`), `mm` minutes, `ss` seconds, `SSS` millis, `EEEE` weekday name, `a` AM/PM, `z`/`VV` zone, `XXX` offset.

### Legacy conversion

```java
Date legacy = new Date(1714558530000L);
Instant i = legacy.toInstant();           // Date -> Instant
Date back = Date.from(i);                 // Instant -> Date
LocalDateTime.ofInstant(i, ZoneId.of("UTC"));
java.sql.Date.valueOf(LocalDate.of(2024, 5, 1));   // LocalDate -> java.sql.Date
```

Do this only at the edges where old libraries force it. Inside your code, use `java.time` everywhere.

### Which type should I use?

| Situation | Use |
|---|---|
| Date of birth, holiday, due date | `LocalDate` |
| Store "when it happened" in DB/logs/events | `Instant` (or `OffsetDateTime` in UTC) |
| Show that moment to a user | `instant.atZone(userZone)` then format |
| Future appointment ("9 AM Berlin time") | `ZonedDateTime` (keep the zone, rules may change) |
| Time of day only | `LocalTime` |
| Elapsed time, timeouts, benchmarks | `Duration` |
| "Add 3 months" | `Period` / `plusMonths` |
| Month-year (credit-card expiry) | `YearMonth` |

### Clocks and testing

`now()` methods have overloads taking a `Clock`. Inject a clock instead of calling `now()` directly and tests become deterministic:

```java
Clock fixed = Clock.fixed(Instant.parse("2024-01-01T00:00:00Z"), ZoneId.of("UTC"));
LocalDate.now(fixed);       // 2024-01-01
Instant.now(fixed);         // 2024-01-01T00:00:00Z
LocalDateTime.now(fixed);   // 2024-01-01T00:00
```

In Spring you would define a `Clock` bean and inject it into services that need "now".

## Edge cases & gotchas

### Months: 1-based in `java.time`, 0-based in `Calendar`

`LocalDate.of(2024, 1, 31)` is January. `Calendar.set(2024, 1, 15)` is **February**, and `calendar.get(Calendar.MONTH)` returns `1` for February. Mixing the two while converting is a classic off-by-one-month bug. Prefer the `Month` enum (`LocalDate.of(2024, Month.JANUARY, 31)`) so nobody has to remember.

### Immutability: ignoring the return value

```java
LocalDate ld = LocalDate.of(2024, 1, 31);
ld.plusDays(10);
System.out.println("ignored: " + ld);
```

```output
ignored: 2024-01-31
```

Nothing changed, because `plusDays` returned a new object that we threw away. Write `ld = ld.plusDays(10);`. (The reverse mistake exists with the old `Date`: it *is* mutable, so sharing one instance between objects lets any holder change it for everyone.)

### Daylight saving: `plusDays(1)` is not `plusHours(24)`

In New York, clocks jumped forward on 2024-03-10 (02:00 became 03:00), so that day has only 23 hours.

```java
ZoneId ny = ZoneId.of("America/New_York");
ZonedDateTime before = ZonedDateTime.of(2024, 3, 9, 12, 0, 0, 0, ny);
System.out.println(before + " | +1 day: " + before.plusDays(1) + " | +24h: " + before.plusHours(24));
System.out.println(Duration.between(before, before.plusDays(1)) + " "
    + Period.between(before.toLocalDate(), before.plusDays(1).toLocalDate()));
```

```output
2024-03-09T12:00-05:00[America/New_York] | +1 day: 2024-03-10T12:00-04:00[America/New_York] | +24h: 2024-03-10T13:00-04:00[America/New_York]
PT23H P1D
```

`plusDays(1)` keeps the **wall clock** (12:00 the next day, which is 23 real hours later). `plusHours(24)` adds exact elapsed time and lands on 13:00. Which one you want depends on the question: "same time tomorrow" is `plusDays`; "24 hours from now" is `plusHours`. Also note `Duration.ofDays(1)` is always 86,400 seconds, but `Period.ofDays(1)` is one calendar day.

### DST gaps and overlaps

```java
ZonedDateTime gap = ZonedDateTime.of(2024, 3, 10, 2, 30, 0, 0, ny);       // does not exist!
ZonedDateTime overlap = ZonedDateTime.of(2024, 11, 3, 1, 30, 0, 0, ny);   // exists TWICE
```

```output
gap: 2024-03-10T03:30-04:00[America/New_York]
overlap: 2024-11-03T01:30-04:00[America/New_York] later: 2024-11-03T01:30-05:00[America/New_York]
```

For a **gap** time, Java silently moves it forward by the length of the gap (02:30 became 03:30). For an **overlap** it picks the earlier offset by default; call `withLaterOffsetAtOverlap()` for the other one. No exception in either case, so schedule jobs at "02:30 local time" carefully, or store them in UTC.

### `LocalDateTime` has no zone, so it cannot become an `Instant` by itself

`ldt.toInstant()` does not exist. You must say which zone or offset: `ldt.atZone(zone).toInstant()` or `ldt.toInstant(ZoneOffset.UTC)`. As shown above, the same `2024-03-10T01:30` becomes `06:30Z` in New York but `01:30Z` if you assume UTC. Silently assuming the server's zone is how events end up hours off.

### The pattern letter traps

```java
LocalDateTime t = LocalDateTime.of(2024, 12, 30, 15, 5, 9);
t.format(DateTimeFormatter.ofPattern("yyyy-MM-dd"));   // 2024-12-30
t.format(DateTimeFormatter.ofPattern("YYYY-MM-dd"));   // 2025-12-30  <- wrong year!
t.format(DateTimeFormatter.ofPattern("yyyy-mm-dd"));   // 2024-05-30  <- 'mm' is MINUTES (5)
t.format(DateTimeFormatter.ofPattern("hh:mm", Locale.US)); // 03:05   <- 12-hour clock, no AM/PM
t.format(DateTimeFormatter.ofPattern("HH:mm"));            // 15:05
```

- `YYYY` is the **week-based year**. Dec 30, 2024 belongs to week 1 of 2025, so it prints 2025. It looks right 360 days a year and fails around New Year, which is the worst kind of bug.
- `mm` = minutes, `MM` = month. `hh` = 1-12 (needs `a`), `HH` = 0-23. `dd` = day of month, `DD` = day of year.
- `a` (AM/PM) depends on the **locale**: `h:mm a` printed `3:05 PM` for `Locale.US` but `3:05 pm` for `en-GB`. Always pass a `Locale` when the text matters.

### Locale-sensitive output

```java
LocalDate d = LocalDate.of(2024, 12, 30);
d.format(DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.FRANCE)); // lundi, 30 décembre 2024
d.format(DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy", Locale.US));     // Monday, 30 December 2024
d.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(Locale.US)); // Dec 30, 2024
```

Names of months/days, AM/PM markers and localized styles follow the locale. A server with a different default locale will print different text for the same code. Be explicit.

### Parsing errors, and strict vs lenient

```java
LocalDate.parse("2024-1-5");        // ISO needs two digits
LocalDate.parse("2024-02-30");
```

```output
Text '2024-1-5' could not be parsed at index 5
Text '2024-02-30' could not be parsed: Invalid date 'FEBRUARY 30'
```

Both throw `DateTimeParseException`. With custom patterns the default resolver style is **SMART**, which quietly corrects some invalid days:

```java
var smart = DateTimeFormatter.ofPattern("uuuu-MM-dd");
LocalDate.parse("2023-02-31", smart);     // 2023-02-28  (clamped, no error!)
LocalDate.parse("2023-02-31", smart.withResolverStyle(ResolverStyle.LENIENT));  // 2023-03-03
LocalDate.parse("2023-02-29", smart.withResolverStyle(ResolverStyle.STRICT));   // exception
```

```output
2023-02-28
2023-03-03
STRICT: Text '2023-02-29' could not be parsed: Invalid date 'February 29' as '2023' is not a leap year
```

Use `STRICT` when validating user input. Careful: in STRICT mode use `uuuu` (proleptic year) rather than `yyyy` (year-of-era); with `yyyy` strict parsing fails with "Unable to obtain LocalDate from TemporalAccessor" because there is no era to go with it. The built-in ISO formatters (`LocalDate.parse("2023-02-29")`) are already strict.

### Leap years and end-of-month arithmetic

```java
LocalDate.of(2023, 2, 29);
```

```output
Invalid date 'February 29' as '2023' is not a leap year
```

`DateTimeException`. And adding months **clamps** to the end of the month instead of failing:

```java
LocalDate.of(2023, 1, 31).plusMonths(1);   // 2023-02-28
LocalDate.of(2024, 1, 31).plusMonths(1);   // 2024-02-29 (leap year)
LocalDate.of(2024, 2, 29).plusYears(1);    // 2025-02-28
```

Note that this is **not reversible**: `Jan 31 + 1 month - 1 month` gives Jan 28 if you went through February 28. For monthly billing store the "anchor day" (31) and compute each month from it. `Year.isLeap(2024)` is `true`, `Year.of(1900).isLeap()` is `false` (centuries are not leap unless divisible by 400), `Year.isLeap(2000)` is `true`. Invalid month: `Invalid value for MonthOfYear (valid values 1 - 12): 13`.

### `ChronoUnit.between` is end-exclusive (the "off by one" feeling)

```java
ChronoUnit.DAYS.between(LocalDate.of(2024,1,1), LocalDate.of(2024,1,2));    // 1
ChronoUnit.DAYS.between(LocalDate.of(2024,1,1), LocalDate.of(2024,1,1));    // 0
ChronoUnit.MONTHS.between(LocalDate.of(2024,1,31), LocalDate.of(2024,2,29)); // 0
```

It counts the number of **complete units** from start up to (not including) the end. Booking Mon to Fri is 4 nights. If you need "days inclusive", add 1 yourself. Months between Jan 31 and Feb 29 is `0` because a full month has not elapsed. Also, `Duration.between` only works with time-based types; `Duration.between(LocalDate, LocalDate)` throws `UnsupportedTemporalTypeException: Unsupported unit: Seconds`.

### `Instant.now()` is UTC; `ZoneId.systemDefault()` is a hidden dependency

`Instant` prints with a trailing `Z` (UTC) no matter where you run. But `LocalDate.now()`, `LocalDateTime.now()` and `new Date().toString()` use the **JVM default zone**:

```java
Instant fixedI = Instant.parse("2024-06-01T23:30:00Z");
LocalDate.ofInstant(fixedI, ZoneId.of("UTC"));          // 2024-06-01
LocalDate.ofInstant(fixedI, ZoneId.of("Asia/Tokyo"));   // 2024-06-02
```

The same instant is on different calendar days in different places. On a server (or container) the default zone is whatever the OS says, often UTC but not always. Developer laptop in one zone and production in another is a bug factory. Always pass a `ZoneId` (or a `Clock`) explicitly, and set the server zone to UTC on purpose.

### Epoch milliseconds vs seconds

`Instant.ofEpochSecond(1714558530)` is `2024-05-01T10:15:30Z`, but `Instant.ofEpochMilli(1714558530)` (same number by mistake) is `1970-01-20T20:15:58.530Z`. JavaScript, Java's `System.currentTimeMillis()` and many APIs use **milliseconds**; Unix tools and JWT use **seconds**. A date in January 1970 is the telltale sign.

### `SimpleDateFormat` is not thread-safe

Sharing one `SimpleDateFormat` between threads corrupts its internal calendar. 8 threads each parsing the same valid string 5,000 times:

```output
distinct results: 1117, exceptions: 1067
```

One correct answer should have been the only result. The fix is `DateTimeFormatter` (immutable, thread-safe), not `synchronized` blocks.

### Comparing: `isBefore`/`isAfter`, `equals` and zones

```java
ZonedDateTime a = ZonedDateTime.of(2024,1,1,12,0,0,0,ZoneId.of("UTC"));
ZonedDateTime b = a.withZoneSameInstant(ZoneId.of("Asia/Tokyo"));   // same moment, 21:00 JST
a.equals(b);                      // false
a.isEqual(b);                     // true   (same instant)
a.compareTo(b);                   // -1     (also compares zone IDs as a tie-breaker!)
a.toInstant().equals(b.toInstant());  // true
```

`equals` and `compareTo` on `ZonedDateTime`/`OffsetDateTime` look at the zone too. To ask "is it the same moment?" use `isEqual`, or compare `Instant`s. For `LocalDate` with another chronology (e.g. `JapaneseDate`), `equals` is `false` while `isEqual` is `true`. Use `isBefore`/`isAfter`/`isEqual` for readable ordering checks.

### JSON dates in Spring (preview)

Spring Boot's Jackson setup registers the `java.time` module and turns off numeric timestamps, so a `LocalDate` field is written as `"2024-01-31"` and an `Instant` as an ISO string like `"2024-05-01T10:15:30Z"`. Annotate with `@JsonFormat(pattern = "dd/MM/yyyy")` to customise. Avoid sending `LocalDateTime` between systems in different zones: use `Instant` or `OffsetDateTime`. In JPA, map `Instant`/`LocalDate` directly (Hibernate 6 supports `java.time` types); never use `java.util.Date` in new entities.

:::interview
"What is the difference between `LocalDateTime`, `ZonedDateTime` and `Instant`?" Answer in one breath: `LocalDateTime` is a wall-clock reading with no zone (not a moment), `ZonedDateTime` is a wall-clock reading plus a zone (a real moment, DST-aware), and `Instant` is a real moment with no zone (UTC). Store `Instant`, display `ZonedDateTime`.
:::

## Recap

- Old `Date`/`Calendar`/`SimpleDateFormat` are mutable, 0-based, zone-confusing and not thread-safe. Use `java.time`.
- Pick the type by meaning: `LocalDate`/`LocalTime` (no zone), `Instant` (a global moment), `ZonedDateTime` (moment + zone), `Duration` (exact time) vs `Period` (calendar time).
- All `java.time` types are immutable. `plusDays` returns a new object, and ignoring it is a bug.
- Store timestamps as `Instant`/UTC, convert to a zone only for display, and **always pass a `ZoneId`** instead of relying on the system default.
- DST: `plusDays(1)` keeps the wall clock, `plusHours(24)` keeps elapsed time. Gaps shift forward, overlaps pick the earlier offset by default.
- Formatter letters matter: `yyyy` not `YYYY`, `MM` months vs `mm` minutes, `HH` vs `hh`. Pass a `Locale`. Use `uuuu` + `STRICT` to validate input.
- `plusMonths` clamps to month-end; `ChronoUnit.between` counts complete units, end-exclusive.
- Inject a `Clock` so tests can freeze time.

## Check yourself

:::qa What does `LocalDate.of(2024, 1, 31).plusMonths(1)` give, and what about for 2023?
`2024-02-29` for 2024 (leap year) and `2023-02-28` for 2023. `plusMonths` clamps to the last valid day of the target month instead of throwing.
:::

:::qa A date printed `2025-12-30` for `2024-12-30` when formatted with `"YYYY-MM-dd"`. Why?
`YYYY` is the week-based year. Dec 30, 2024 falls in the first week of 2025, so it prints 2025. Use `yyyy` (or `uuuu`).
:::

:::qa On 2024-03-09 12:00 in New York, what is the difference between `plusDays(1)` and `plusHours(24)`?
`plusDays(1)` gives 2024-03-10 12:00 (wall clock preserved, only 23 real hours later because of the spring-forward). `plusHours(24)` gives 2024-03-10 13:00 (exactly 24 hours of elapsed time).
:::

:::qa Why can't you call `toInstant()` on a `LocalDateTime` directly?
A `LocalDateTime` has no zone or offset, so it does not identify a single moment. You must provide one: `ldt.atZone(zone).toInstant()` or `ldt.toInstant(ZoneOffset.UTC)`.
:::

:::qa `ZonedDateTime a` and `b` represent the same instant in UTC and Tokyo. What do `a.equals(b)` and `a.isEqual(b)` return?
`equals` is `false` (it also compares the zone), `isEqual` is `true` (it compares the instant on the timeline).
:::
