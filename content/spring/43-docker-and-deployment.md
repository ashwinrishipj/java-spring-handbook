---
title: Docker & Deployment
summary: Package a Boot app as a fat jar and container image, run it with compose and Kubernetes, shut down gracefully and ship it with CI/CD.
level: intermediate
---

## Why do we need this?

"It works on my machine." Every developer has said it. Your laptop has JDK 21, Postgres 16, a certain timezone and a certain environment variable you forgot you set. The production server has JDK 11, no Postgres client, a different OS and a firewall.

Without containers, deployment looks like a checklist on a wiki:

1. SSH into the server.
2. Install the right JDK (not the other one).
3. Copy the jar. Hope the config file is in the right place.
4. Start it with the right flags. Hope the same steps were done on server 2 and server 3.

Every step is a chance for the servers to **drift apart**, and rollback means "uh, what was the old version again?".

A **container image** fixes this by bundling your app *and* its Java runtime *and* its OS libraries into one sealed, versioned package. The image that passed tests on the CI server is the *same bytes* that runs in production. Starting it is one command, rolling back means starting the previous tag, and running ten copies is just running it ten times.

:::why
A container image packages your app together with everything it needs to run, so what you tested is exactly what you deploy, on any machine, every time.
:::

## The idea in plain words

Think of a **shipping container**. Before standard containers, every cargo (bananas, cars, furniture) needed special handling at every port. After, everything goes in the same steel box, and ports, ships and trucks only need to know how to move *boxes*.

A Docker **image** is the sealed box with your app inside (a recipe plus all ingredients, frozen). A **container** is a running instance of that image. A **registry** (Docker Hub, GitHub Container Registry, AWS ECR) is the warehouse where images are stored and shared.

```text
 source code --build--> app.jar --docker build--> IMAGE --push--> REGISTRY
                                                                      |
                              +---------------------------------------+
                              v                v                      v
                         laptop (run)    docker-compose (run)   Kubernetes (run N copies)
```

Then something has to *run* the containers: on one machine that is Docker or docker-compose, for many machines it is an orchestrator such as **Kubernetes**, which restarts crashed containers, rolls out new versions and scales copies up and down.

## How it works

### The executable (fat) jar

A normal jar holds only your classes. Spring Boot's Maven/Gradle plugin repackages it into an **executable jar** that includes every dependency and a tiny launcher:

```xml title="pom.xml"
<build>
  <plugins>
    <plugin>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-maven-plugin</artifactId>
    </plugin>
  </plugins>
</build>
```

```bash
./mvnw clean package
java -jar target/shop-0.0.1-SNAPSHOT.jar
```

Inside the jar:

```text
shop-0.0.1-SNAPSHOT.jar
├── META-INF/MANIFEST.MF        Main-Class: ...loader.launch.JarLauncher
│                               Start-Class: com.shop.ShopApplication
├── BOOT-INF/
│   ├── classes/                your compiled code + application.yml
│   └── lib/                    all dependency jars (nested!)
└── org/springframework/boot/loader/   the launcher classes
```

`java -jar` starts `JarLauncher`, which knows how to read nested jars, builds a class loader over them, and then calls your `main`. That is why you can run the app with no classpath setup at all.

### Configuration comes from outside (12-factor)

The same image must run in dev, staging and prod, so config must **not** be baked in. Pass it through environment variables, which Spring Boot maps with *relaxed binding*:

| Property | Environment variable |
|---|---|
| `spring.datasource.url` | `SPRING_DATASOURCE_URL` |
| `spring.profiles.active` | `SPRING_PROFILES_ACTIVE` |
| `server.port` | `SERVER_PORT` |
| `app.mail.host` | `APP_MAIL_HOST` |

Dots become underscores and everything is uppercase. See the Configuration and Profiles topics.

### A first Dockerfile (naive)

```dockerfile title="Dockerfile"
FROM eclipse-temurin:21-jre
COPY target/shop-0.0.1-SNAPSHOT.jar app.jar
ENTRYPOINT ["java", "-jar", "app.jar"]
```

```bash
./mvnw clean package -DskipTests
docker build -t shop:1.0 .
docker run -p 8080:8080 -e SPRING_PROFILES_ACTIVE=prod shop:1.0
```

It works, but has problems: it needs a Java build *outside* Docker, runs as root, and every code change rebuilds a layer containing all 50 MB of dependencies.

### Multi-stage build, layers, non-root user

A **multi-stage build** uses one image with the full JDK to build, and a second small image to run. Combined with Boot's **layered jar** support, dependencies (which rarely change) go in a cached layer separate from your code (which changes every commit).

```dockerfile title="Dockerfile"
# ---- stage 1: build ----
FROM eclipse-temurin:21-jdk AS build
WORKDIR /workspace
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
RUN ./mvnw -q dependency:go-offline          # cache dependency downloads
COPY src ./src
RUN ./mvnw -q clean package -DskipTests
RUN java -Djarmode=tools -jar target/*.jar extract --layers --destination extracted

# ---- stage 2: run ----
FROM eclipse-temurin:21-jre
RUN groupadd --system app && useradd --system --gid app --no-create-home app
WORKDIR /app
COPY --from=build /workspace/extracted/dependencies/ ./
COPY --from=build /workspace/extracted/spring-boot-loader/ ./
COPY --from=build /workspace/extracted/snapshot-dependencies/ ./
COPY --from=build /workspace/extracted/application/ ./
USER app
EXPOSE 8080
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0"
ENTRYPOINT ["java", "-jar", "application.jar"]
```

Docker caches each instruction as a layer and reuses it if nothing above changed. Now a code change only rebuilds the small `application/` layer, and pushes/pulls are fast. (Spring Boot 3.2 and earlier use `-Djarmode=layertools ... extract` and start the app with `org.springframework.boot.loader.launch.JarLauncher`. Check your Boot version's docs.)

Always add a `.dockerignore` so you do not send junk into the build:

```text title=".dockerignore"
.git
.idea
target
*.log
.env
```

### Buildpacks: no Dockerfile at all

Spring Boot can build an optimised image for you using Cloud Native Buildpacks (Paketo). It picks the JRE, sets sensible memory flags and layers the jar.

```bash
./mvnw spring-boot:build-image -Dspring-boot.build-image.imageName=shop:1.0
# Gradle: ./gradlew bootBuildImage --imageName=shop:1.0
docker run -p 8080:8080 shop:1.0
```

It needs a running Docker daemon. You trade fine control for convenience, and many teams use it exactly because there is no Dockerfile to maintain.

### The JVM inside a container

Modern JVMs (JDK 10+, and 8u191+) are **container-aware**: they read the container's memory and CPU limits instead of the host's. Key points:

- The default max heap is only **25% of container memory**. For a dedicated app container set `-XX:MaxRAMPercentage=75.0`, or leave headroom (see OOMKilled below).
- Pass flags with `JAVA_TOOL_OPTIONS` (picked up by every JVM, no change to the entrypoint) or in the `ENTRYPOINT`.
- The JVM sizes thread pools and GC threads from the CPU count it sees. A limit of `0.5` CPU makes startup slow, because JIT and GC compete with your code.

### docker-compose with PostgreSQL

Compose describes several containers and how they connect, perfect for local development.

```yaml title="docker-compose.yml"
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_DB: shop
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: ${DB_PASSWORD:-shop}
    volumes:
      - pgdata:/var/lib/postgresql/data      # survive container restarts
    ports:
      - "5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U shop -d shop"]
      interval: 5s
      timeout: 3s
      retries: 10

  app:
    build: .
    ports:
      - "8080:8080"                          # host:container
    environment:
      SPRING_DATASOURCE_URL: jdbc:postgresql://db:5432/shop   # "db" = service name
      SPRING_DATASOURCE_USERNAME: shop
      SPRING_DATASOURCE_PASSWORD: ${DB_PASSWORD:-shop}
      SPRING_PROFILES_ACTIVE: prod
      TZ: UTC
    depends_on:
      db:
        condition: service_healthy           # wait until Postgres accepts connections

volumes:
  pgdata:
```

```bash
docker compose up --build
docker compose logs -f app
docker compose down            # add -v to also delete the DB volume
```

Inside the compose network, containers reach each other by **service name** (`db`), not `localhost`.

### Kubernetes essentials

Kubernetes (K8s) runs and supervises containers across many machines. The pieces you must know:

| Object | Purpose |
|---|---|
| Pod | One or more containers that run together (your app instance) |
| Deployment | "Keep N identical pods running; roll out new versions gradually" |
| Service | Stable name and IP in front of changing pods (load balances) |
| ConfigMap / Secret | Non-secret / secret configuration injected as env vars or files |
| Ingress | HTTP(S) entry from outside, routes hostnames and paths to Services |
| HPA | Horizontal Pod Autoscaler: add/remove pods based on CPU or metrics |

```yaml title="k8s/shop.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shop
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxUnavailable: 0, maxSurge: 1 }   # never drop below 3 ready
  selector:
    matchLabels: { app: shop }
  template:
    metadata:
      labels: { app: shop }
    spec:
      terminationGracePeriodSeconds: 45
      containers:
        - name: shop
          image: ghcr.io/acme/shop:1.0.3        # pinned tag, never :latest
          ports:
            - containerPort: 8080
          envFrom:
            - configMapRef: { name: shop-config }
            - secretRef:    { name: shop-secrets }
          resources:
            requests: { cpu: "500m", memory: "768Mi" }
            limits:   { cpu: "1500m", memory: "1Gi" }
          startupProbe:
            httpGet: { path: /actuator/health/liveness, port: 8080 }
            failureThreshold: 30
            periodSeconds: 5               # allows up to 150s to start
          livenessProbe:
            httpGet: { path: /actuator/health/liveness, port: 8080 }
            periodSeconds: 10
          readinessProbe:
            httpGet: { path: /actuator/health/readiness, port: 8080 }
            periodSeconds: 5
          lifecycle:
            preStop:
              exec: { command: ["sleep", "5"] }   # let the load balancer catch up
---
apiVersion: v1
kind: Service
metadata:
  name: shop
spec:
  selector: { app: shop }
  ports:
    - port: 80
      targetPort: 8080
```

```yaml title="application.yml"
management:
  endpoint:
    health:
      probes:
        enabled: true          # exposes /actuator/health/liveness and /readiness
  endpoints:
    web:
      exposure:
        include: health
server:
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s
```

Three probes, three different questions:

- **Startup**: "has the app finished booting?" Other probes wait for it.
- **Liveness**: "is the process stuck beyond repair?" On failure K8s **restarts** the container.
- **Readiness**: "can this instance take traffic right now?" On failure K8s **stops sending traffic** (no restart).

Apply with `kubectl apply -f k8s/shop.yaml`.

### Graceful shutdown and zero-downtime deploys

When K8s replaces a pod it sends **SIGTERM**, waits `terminationGracePeriodSeconds`, then SIGKILL. With `server.shutdown=graceful`, Boot stops accepting *new* requests, lets *in-flight* ones finish (up to `timeout-per-shutdown-phase`), flips readiness to "refusing traffic" and then closes the context. The `preStop` sleep gives the load balancer a few seconds to stop sending traffic to this pod before shutdown begins.

Zero downtime also needs **database migrations compatible with both old and new code**: while the rolling update is in progress, both versions run against the same schema. Use *expand then contract*: first add the new column (nullable), deploy code that writes both, backfill, later drop the old column. See the Flyway topic.

### Ordinary servers: systemd, nginx, WAR

Not every deployment is Kubernetes. On a plain Linux VM, run the jar as a service:

```properties title="/etc/systemd/system/shop.service"
[Unit]
Description=Shop application
After=network.target

[Service]
User=shop
EnvironmentFile=/etc/shop/shop.env
ExecStart=/usr/bin/java -XX:MaxRAMPercentage=75 -jar /opt/shop/shop.jar
SuccessExitStatus=143
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then `systemctl enable --now shop`. Put **nginx** in front for TLS and compression:

```text title="nginx.conf"
server {
  listen 443 ssl;
  server_name shop.example.com;
  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

```properties
server.forward-headers-strategy=framework
```

That last line makes Spring honour the `X-Forwarded-*` headers so redirects and generated links use `https://shop.example.com`, not `http://127.0.0.1:8080`.

**WAR to an external Tomcat** is the legacy route: set `<packaging>war</packaging>`, make the embedded server `provided`, and extend `SpringBootServletInitializer`:

```java
@SpringBootApplication
public class ShopApplication extends SpringBootServletInitializer {
    @Override
    protected SpringApplicationBuilder configure(SpringApplicationBuilder app) {
        return app.sources(ShopApplication.class);
    }
}
```

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-tomcat</artifactId>
  <scope>provided</scope>
</dependency>
```

Prefer the executable jar unless you are forced into a shared app server.

### Where to host

| Option | Good for |
|---|---|
| One VM + systemd | Small apps, simplest to understand |
| Container platforms (AWS ECS/Fargate, Google Cloud Run, Azure App Service/Container Apps) | Run images without managing servers |
| Kubernetes (EKS, GKE, AKS) | Many services, autoscaling, rolling updates |
| PaaS (Heroku, Render, Fly.io, Railway) | Push code or image and go |

### GraalVM native image

GraalVM can compile your app **ahead of time (AOT)** into a native executable: no JVM, no JIT.

| | JVM jar | Native image |
|---|---|---|
| Startup | 2-10 seconds | ~50-200 ms |
| Memory | Higher | Much lower |
| Peak throughput | Excellent (JIT optimises hot code) | Usually somewhat lower |
| Build time | Seconds | Minutes, several GB of RAM |
| Dynamic features | Free (reflection, proxies) | Must be known at build time |

```bash
./mvnw -Pnative native:compile                       # executable on your OS
./mvnw -Pnative spring-boot:build-image              # native container image
```

Boot's AOT engine pre-computes beans and generates **hints** for reflection, resources and proxies. For your own reflective code add hints:

```java
@Configuration
@ImportRuntimeHints(MyHints.class)
class NativeConfig {}

class MyHints implements RuntimeHintsRegistrar {
    @Override
    public void registerHints(RuntimeHints hints, ClassLoader cl) {
        hints.reflection().registerType(PluginDto.class, MemberCategory.values());
    }
}
```

Good fit: serverless functions, scale-to-zero, short-lived CLI tools. For a long-running service on a big machine, a normal JVM is usually fine (and JDK 21 virtual threads, CDS and lazy init help startup too; see the Performance topic).

### CI/CD pipeline outline

```text
push -> compile & unit tests -> integration tests -> security scan (deps, image)
     -> build image -> push to registry -> deploy to staging -> smoke test -> prod
```

```yaml title=".github/workflows/ci.yml"
name: ci
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
          cache: maven
      - run: ./mvnw -B verify
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: ghcr.io/${{ github.repository }}:${{ github.sha }}
```

Tag images with the git SHA or a version, so each deployment points at an exact, immutable build.

## Edge cases & gotchas

### Running as root in the container

By default, processes in a container are root. If someone exploits your app, they start with root inside the container, which makes escapes much easier. Always add `USER app` (see Dockerfile above), and in Kubernetes set `securityContext: { runAsNonRoot: true, readOnlyRootFilesystem: true }`. If you read-only the root filesystem, mount a writable `emptyDir` at `/tmp` because Tomcat and Boot write temp files there.

### Secrets baked into the image

```dockerfile
ENV SPRING_DATASOURCE_PASSWORD=hunter2      # ❌ stored in the image forever
COPY application-prod.yml /app/             # ❌ same, and probably in git too
```

Anyone who can pull the image can read this with `docker history` or by running it. Images get pushed to registries, copied and cached. Inject secrets **at runtime**: Kubernetes Secrets, a secret manager (Vault, AWS Secrets Manager) or CI-provided variables. Never commit `application-prod.yml` with real credentials, and keep `.env` in `.gitignore` and `.dockerignore`.

### Huge images and slow builds

```text
COPY . .          # ❌ copies .git, target/, IDE files, logs...
```

Without `.dockerignore`, every build ships `.git` and `target/` to the Docker daemon and invalidates the cache on any file change. Use `.dockerignore`, multi-stage builds, layered jars and a JRE (not JDK) base image for runtime.

### The JVM and memory limits

Very old JVMs (before 8u191 / 10) ignored container limits and sized the heap from the host's RAM, then got killed. Modern JVMs respect limits, but the default heap is just **25%** of RAM, which wastes memory on a dedicated container. Setting it too high is worse:

```text
Container limit 1 GiB, -Xmx1g  ->  heap alone fills it
Total JVM memory = heap + metaspace + thread stacks + direct buffers + code cache + GC
```

When the total exceeds the limit, the kernel kills the process with no Java exception, just `OOMKilled` with **exit code 137** (128 + signal 9). Keep heap around 60-75% of the limit (`-XX:MaxRAMPercentage=70`) and remember that more threads and bigger caches use non-heap memory.

```bash
kubectl describe pod shop-7d9f | grep -A3 "Last State"
```

```output
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
```

### CPU limits and slow startup

A CPU limit below one core makes the JVM think it has a single processor: it picks the serial GC, small thread pools and compiles slowly. Startup can take 3x longer. Give at least 1-2 CPUs, or relax the CPU *limit* (keep a *request*), or set `-XX:ActiveProcessorCount=2` deliberately. CPU limits also cause throttling that shows up as random latency spikes, so measure before capping tightly.

### Readiness vs liveness confusion causes restart loops

```yaml
livenessProbe:
  httpGet: { path: /actuator/health, port: 8080 }   # ❌ includes DB, Redis, downstream
```

If the database blips, every pod fails liveness, Kubernetes restarts *all* of them, they all hit the DB again on boot, and a small outage becomes a big one. Liveness should only say "my own process is hopelessly stuck". Dependencies belong in **readiness** (and even there, keep to what you truly need).

A slow booting app (Hibernate, Flyway migrations) can also be killed by a liveness probe *before* it finished starting. That is exactly what `startupProbe` is for: liveness is disabled until startup succeeds once.

### No graceful shutdown drops requests

Without `server.shutdown=graceful`, a rolling update kills pods mid-request: users see 502s or connection resets. Also Kubernetes removes the pod from the Service endpoints *at the same time* it sends SIGTERM, so for a few seconds traffic still arrives. The `preStop: sleep 5` plus graceful shutdown covers both. Make sure `terminationGracePeriodSeconds` is bigger than preStop + shutdown timeout, or Kubernetes will SIGKILL early. Note also that if you start the app through a shell script wrapper, SIGTERM may never reach Java. Use `exec java ...` in scripts, or the JSON-array form `ENTRYPOINT ["java", ...]`.

### `localhost` inside a container

```yaml
SPRING_DATASOURCE_URL: jdbc:postgresql://localhost:5432/shop   # ❌ in compose/K8s
```

`localhost` inside a container means *that container itself*, where no Postgres is running, so you get `Connection refused`. Use the service name (`db`, or the Kubernetes Service name). The reverse mistake: reaching a service running on your *host* from a container needs `host.docker.internal` (Docker Desktop), not `localhost`.

### compose `depends_on` does not wait for readiness

Plain `depends_on: [db]` only waits until the db container has *started*, not until Postgres accepts connections. Your app boots, fails with `Connection refused`, and exits. Use a `healthcheck` plus `condition: service_healthy` as shown, and give the app a restart policy or Hikari's `initialization-fail-timeout` if you want extra tolerance.

### Timezone, locale and encoding

Containers default to UTC and a minimal locale. Code that uses `LocalDateTime.now()` or `Locale.getDefault()` behaves differently than on your laptop. Store and compute in UTC, convert only at the edges, set `TZ` explicitly if you must, and set `-Dfile.encoding=UTF-8` (the default from JDK 18 on) when you read or write text.

### The filesystem is ephemeral

Files written inside a container vanish when it is replaced. Uploads, generated reports and H2 file databases are lost on every deploy and are not shared between replicas. Use object storage (S3), a database, or a mounted persistent volume.

### `latest` tags are not reproducible

`FROM eclipse-temurin:21-jre` today and in six months can be different images. `image: shop:latest` makes it impossible to know what is running or to roll back. Pin versions (`21.0.4_7-jre`), and for strictness a digest (`@sha256:...`). Tag your own images with the git SHA or semantic version.

### ARM vs x86

Building on an Apple Silicon Mac produces an `arm64` image by default. On an `amd64` server it dies with:

```text
exec /__cacert_entrypoint.sh: exec format error
```

Build for the target: `docker buildx build --platform linux/amd64 -t shop:1.0 .` (or multi-arch `linux/amd64,linux/arm64`). Better, build in CI on the target architecture.

### Port mapping confusion

`-p 8080:8080` is `host:container`. If the app listens on 8080 inside the container but you wrote `-p 8081:80`, you reach *nothing*. If the app binds to `127.0.0.1` inside the container (some configs do), the published port won't work either. Boot binds to all interfaces by default, so leave `server.address` unset.

### Behind a proxy: HTTP vs HTTPS and redirects

TLS usually ends at nginx or the load balancer, so Spring sees plain HTTP. Redirects to `/login` go to `http://`, cookies are not marked secure, and links are wrong. Set `server.forward-headers-strategy=framework` (or `native` for Tomcat's own handling) and make the proxy send `X-Forwarded-Proto` and `X-Forwarded-For`. Only trust forwarded headers from your own proxy, or clients can spoof their IP.

### Logging to files in containers

A log file inside the container fills the ephemeral disk and is invisible to `docker logs`/`kubectl logs`. Log to **stdout** (Boot's default console appender) and let the platform collect it. Consider JSON log format (`logging.structured.format.console=ecs` in Boot 3.4+) for aggregators. See the Logging topic.

### Actuator on a separate port

Exposing `/actuator/**` on the public port is risky. Serve it separately and keep it off the ingress:

```yaml
management:
  server:
    port: 8081
```

Then point K8s probes at 8081. Also avoid probes that run expensive checks (a full DB query every second from every pod); health-check frequency multiplied by pods adds real load.

### Slow first requests after deploy (warm-up)

A freshly started JVM has not JIT-compiled anything, and lazy beans and connection pools are cold, so the first requests are slow, and with a readiness probe that already says "ready" real users hit that. Mitigate by warming up (call key endpoints at startup), a readiness gate that waits for warm-up, gradual traffic ramp (`maxSurge`), or CDS/native image. See the Performance topic.

### Native image build failures at runtime

Native builds need several GB of RAM (CI runners can run out) and take minutes. Code that uses reflection, dynamic proxies or resource loading not known at build time compiles fine but fails at *runtime* with `ClassNotFoundException` or missing resources. Fix with runtime hints (`@RegisterReflectionForBinding`, `RuntimeHintsRegistrar`) and always run your tests against the native binary (`./mvnw -PnativeTest test`) before shipping.

### WAR plus embedded server conflicts

Deploying a WAR that still bundles the embedded Tomcat into an external Tomcat causes class-loading conflicts and errors like `ClassCastException` on servlet classes, or two servers starting. Mark `spring-boot-starter-tomcat` as `provided`, and ensure the external container supports `jakarta.servlet` (Tomcat 10+), not the old `javax.servlet`.

## Recap

- A fat jar (`BOOT-INF/classes` + `BOOT-INF/lib` + `JarLauncher`) runs with `java -jar`. A container image adds the JRE and OS around it so it runs identically everywhere.
- Use a multi-stage Dockerfile with a layered jar, a `.dockerignore`, a JRE base image and a non-root user; or let Buildpacks (`spring-boot:build-image`) do it.
- Configure through environment variables (`SPRING_DATASOURCE_URL`) and never bake secrets into images or commit them.
- Tune the JVM for containers (`MaxRAMPercentage`), keep heap well below the memory limit to avoid OOMKilled (137), and give the JVM at least 1-2 CPUs.
- In Kubernetes use startup, liveness and readiness probes for different purposes, plus `server.shutdown=graceful` and a `preStop` hook for zero-downtime rollouts.
- In compose use service names (not `localhost`) and `healthcheck` with `service_healthy`.
- Pin image versions, build for the right CPU architecture, log to stdout, and automate with a CI/CD pipeline.

## Check yourself

:::qa Your pod restarts every few minutes, and `kubectl describe` shows `OOMKilled` / exit code 137, yet the Java heap never threw `OutOfMemoryError`. Why?
The container exceeded its memory limit and the Linux kernel killed it. Total JVM memory is heap plus metaspace, thread stacks, direct buffers and code cache, so a heap sized close to the limit leaves no room. Lower `-XX:MaxRAMPercentage` (around 60-75%), raise the limit, or reduce non-heap use.
:::

:::qa The app works with `docker run` locally, but in docker-compose it fails with `Connection refused` to Postgres. Name two likely causes.
(1) The datasource URL uses `localhost`, which inside the app container is the container itself; it should use the compose service name like `db`. (2) `depends_on` without a healthcheck only waits for the db container to start, not for Postgres to accept connections; add a healthcheck and `condition: service_healthy`.
:::

:::qa What is the difference between liveness and readiness probes, and what goes wrong if liveness checks the database?
Liveness decides whether to restart a container; readiness decides whether to route traffic to it. If liveness depends on the database, a short DB outage makes Kubernetes restart every pod, which then all reconnect at once, turning a small problem into a bigger one. Keep external dependencies out of liveness.
:::

:::qa Why do you need both `server.shutdown=graceful` and a `preStop` sleep for zero-downtime rolling updates?
Graceful shutdown lets in-flight requests finish after SIGTERM. But Kubernetes removes the pod from the Service endpoints at about the same time it sends SIGTERM, so new requests can still arrive for a few seconds; the `preStop` delay keeps the pod serving until load balancers have updated. Also set `terminationGracePeriodSeconds` higher than both.
:::

:::qa You built an image on an Apple Silicon laptop and the Linux server says `exec format error`. What happened and how do you fix it?
The image was built for `arm64` and the server is `amd64`. Build for the target platform with `docker buildx build --platform linux/amd64 ...`, build a multi-arch image, or build in CI on the target architecture.
:::
