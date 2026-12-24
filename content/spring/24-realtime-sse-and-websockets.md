---
title: Real-time - SSE & WebSockets
summary: Push updates to the browser with Server-Sent Events, WebSockets and STOMP, and avoid the traps of long-lived connections.
level: intermediate
---

## Why do we need this?

HTTP is a question-and-answer protocol: the client asks, the server replies, done. So how does the server say "your order has shipped" or "Ann just sent you a message" when nobody asked?

The naive answer is **polling**:

```js
setInterval(() => fetch("/orders/42/status").then(show), 2000);   // anything new?
```

With 10,000 open tabs that is 5,000 requests per second, nearly all answered with "no change", and updates still arrive up to two seconds late. Poll less often and it gets staler; poll more and it gets more expensive.

The better idea is to **keep the connection open** and let the server push when something happens. Spring supports two main ways: **Server-Sent Events (SSE)**, a one-way stream from server to client, and **WebSocket**, a two-way channel. On top of WebSocket, Spring offers **STOMP**, which adds topics and subscriptions.

:::why
Long-lived connections let the server speak first, so clients get updates immediately without asking over and over.
:::

## The idea in plain words

- **Polling** is phoning the post office every few minutes to ask if a parcel came.
- **SSE** is a radio broadcast: you tune in and listen. To say something back, you use an ordinary phone call (a normal HTTP request).
- **WebSocket** is an open phone line: both sides can talk at any time.
- **STOMP** is a mail room on that phone line: messages have addresses such as `/topic/room.java`, and everyone subscribed to the address gets a copy.

```text
 SSE         browser ──GET──────────────► server
             browser ◄── event, event, event ...

 WebSocket   browser ──"Upgrade?"───────► server
             browser ◄══ messages both ways ══► server
```

An open connection is a promise you have to keep managing: someone has to notice when the other side has silently gone away.

## How it works

The outputs below come from Spring Boot 3.5 with the embedded Tomcat.

### Choosing

| | Polling | SSE | WebSocket |
|---|---|---|---|
| Direction | client asks | server to client | both |
| Protocol | plain HTTP | plain HTTP | upgraded connection |
| Data | anything | UTF-8 text | text or binary |
| Auto-reconnect | n/a | built into the browser | you write it |
| Good for | rare updates | feeds, progress, notifications | chat, games, collaboration |

If only the server needs to push, start with SSE. It is simpler.

### SSE with `SseEmitter`

Return an `SseEmitter` and keep it. The request stays open after your method returns, and you send events whenever you like.

```java title="PriceStream.java"
@Component
class PriceStream {
    private final Set<SseEmitter> clients = ConcurrentHashMap.newKeySet();

    SseEmitter subscribe() {
        SseEmitter emitter = new SseEmitter(Duration.ofMinutes(30).toMillis());
        emitter.onCompletion(() -> clients.remove(emitter));
        emitter.onTimeout(() -> clients.remove(emitter));
        emitter.onError(e -> clients.remove(emitter));
        clients.add(emitter);
        return emitter;
    }

    @EventListener
    void onPriceChanged(PriceChanged event) {
        send(SseEmitter.event().name("price").id(event.id()).data(event.price()));
    }

    @Scheduled(fixedRate = 15_000)            // needs @EnableScheduling
    void heartbeat() {
        send(SseEmitter.event().comment("ping"));
    }

    private void send(SseEmitter.SseEventBuilder event) {
        for (SseEmitter emitter : clients) {
            try {
                emitter.send(event);
            } catch (IOException | IllegalStateException e) {
                clients.remove(emitter);      // gone or already finished
            }
        }
    }
}
```

```java
@GetMapping("/prices")
SseEmitter prices() { return priceStream.subscribe(); }
```

The wire format is plain text. Each line is `field:value`, and a blank line ends an event:

```output
id:1
event:price
retry:3000
data:{"symbol":"ABC","value":10.5}

:keep-alive

data:line one
data:line two

```

`data` is the payload, `event` the type, `id` a bookmark, `retry` how long to wait before reconnecting. A line starting with `:` is a comment, ignored by the client but useful to keep the connection alive. A newline inside your text becomes a second `data:` line, and the browser joins them again.

On the browser side:

```js
const source = new EventSource("/prices");
source.addEventListener("price", e => render(JSON.parse(e.data)));
source.onerror = () => console.log("lost connection, browser will retry");
```

Named events need `addEventListener`; `onmessage` only receives events without a name.

When the browser reconnects, it sends the last `id` it saw in a `Last-Event-ID` header. Spring does **not** replay anything for you:

```java
@GetMapping("/prices")
SseEmitter prices(@RequestHeader(value = "Last-Event-ID", required = false) String lastId) {
    return priceStream.subscribe(lastId);   // new overload: resend what was missed
}
```

### SSE with `Flux`

If your source is reactive (WebFlux, or MVC with Reactor on the classpath), return a `Flux`:

```java
@GetMapping("/ticks")
Flux<ServerSentEvent<Price>> ticks() {
    return priceService.stream()
        .map(p -> ServerSentEvent.builder(p).id(p.id()).event("price").build());
}
```

### Raw WebSocket

Add `spring-boot-starter-websocket`. A WebSocket starts as an HTTP request asking to upgrade; after that, both sides exchange messages.

```java title="SocketConfig.java"
@Configuration
@EnableWebSocket
class SocketConfig implements WebSocketConfigurer {
    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(new ChatHandler(), "/ws/chat")
                .setAllowedOrigins("https://app.example.com");
    }
}
```

```java title="ChatHandler.java"
class ChatHandler extends TextWebSocketHandler {
    private final Map<String, WebSocketSession> sessions = new ConcurrentHashMap<>();

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        sessions.put(session.getId(),
            new ConcurrentWebSocketSessionDecorator(session, 10_000, 512 * 1024));
    }

    @Override
    protected void handleTextMessage(WebSocketSession from, TextMessage message)
            throws Exception {
        for (WebSocketSession s : sessions.values()) {
            s.sendMessage(message);                    // broadcast
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        sessions.remove(session.getId());
    }
}
```

The decorator makes sending safe from several threads and limits a slow client: if more messages arrive while one send has been stuck for over 10 seconds, or more than 512 KB piles up, you get `SessionLimitExceededException`. In real code wrap each send in `try/catch`, then close and remove the failing session, so one bad client does not stop the broadcast.

You now have a pipe, and nothing else: you design the message format and routing yourself.

### STOMP: topics and subscriptions

STOMP is a small text protocol over WebSocket with `SUBSCRIBE` and `SEND` commands.

```java title="StompConfig.java"
@Configuration
@EnableWebSocketMessageBroker
class StompConfig implements WebSocketMessageBrokerConfigurer {
    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws");
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic", "/queue");      // in-memory broker
        registry.setApplicationDestinationPrefixes("/app");   // goes to your methods
        registry.setUserDestinationPrefix("/user");
    }
}
```

```java title="ChatController.java"
@Controller
class ChatController {

    @MessageMapping("/chat/{room}")          // client sends to /app/chat/java
    @SendTo("/topic/room.{room}")            // subscribers of /topic/room.java receive
    ChatOut chat(@DestinationVariable String room, ChatIn in, Principal user) {
        return new ChatOut(user.getName(), in.text());
    }

    @MessageExceptionHandler
    @SendToUser("/queue/errors")
    String onError(IllegalArgumentException e) { return e.getMessage(); }
}
```

To push from anywhere in your application (a service, a scheduled job, a Kafka listener), inject `SimpMessagingTemplate`:

```java
messaging.convertAndSend("/topic/room.java", new ChatOut("server", "hello all"));
messaging.convertAndSendToUser("ann", "/queue/alerts", "only for Ann");
```

Ann subscribes to `/user/queue/alerts`. Spring routes it to her sessions only, using the `Principal` name of the connection.

| Prefix | Who handles a message sent there |
|---|---|
| `/app/...` | your `@MessageMapping` methods |
| `/topic/...`, `/queue/...` | the broker, straight to subscribers |
| `/user/...` | translated into one user's private queue |

`/topic` for one-to-many and `/queue` for one-to-one is a convention, not something the simple broker enforces.

## Edge cases & gotchas

### A client can publish straight to `/topic`

With the configuration above, any connected client can skip your controller entirely:

```js
client.publish({ destination: "/topic/room.java", body: '{"from":"admin","text":"..."}' });
```

The broker delivers it to every subscriber. Your validation, your authorisation and your "from" field never ran. Block client `SEND`s outside `/app`:

```java
@Override
public void configureClientInboundChannel(ChannelRegistration registration) {
    registration.interceptors(new ChannelInterceptor() {
        @Override
        public Message<?> preSend(Message<?> message, MessageChannel channel) {
            StompHeaderAccessor headers = StompHeaderAccessor.wrap(message);
            String dest = headers.getDestination();
            if (StompCommand.SEND.equals(headers.getCommand())
                    && (dest == null || !dest.startsWith("/app/"))) {
                throw new IllegalArgumentException("Send to /app/** only");
            }
            return message;
        }
    });
}
```

The offending client receives an `ERROR` frame and is disconnected. Spring Security's message authorisation can express the same rule, and should also decide who may **subscribe** to what.

:::warn
Never trust a topic as private because its name is hard to guess. Check authorisation on `SUBSCRIBE` and `SEND`.
:::

### Forgetting the `/app` prefix is silent

```js
client.publish({ destination: "/chat/java", body: '{"text":"hi"}' });   // no /app
```

No method runs and no error comes back. The same silence follows a subscription to a misspelled topic. Log with `logging.level.org.springframework.web.socket=DEBUG` and `...messaging=DEBUG` when a message seems to vanish.

### The `Principal` is `null`

```java
ChatOut chat(ChatIn in, Principal user) {
    return new ChatOut(user.getName(), in.text());      // NullPointerException
}
```

The user is whatever was authenticated on the **HTTP handshake**. Without Spring Security (or your own handshake handler) it is `null`, and `convertAndSendToUser` has nobody to deliver to. Note that browser `WebSocket` and `EventSource` cannot set an `Authorization` header. Use a session cookie, a short-lived one-time ticket, or for STOMP a token in the `CONNECT` frame checked by an interceptor. Avoid long-lived tokens in URLs, which end up in logs.

### Sending from two threads at once

A plain `WebSocketSession` is not safe for concurrent sends. With 8 threads pushing 400 messages of 20,000 characters into one session:

```output
java.lang.IllegalStateException: The remote endpoint was in state [TEXT_PARTIAL_WRITING]
which is an invalid state for called method
```

390 sends failed and the client received 10. Wrapped in `ConcurrentWebSocketSessionDecorator` with a large enough buffer, all 400 arrived. With too small a buffer you get `SessionLimitExceededException` instead, which is the protection working. `SimpMessagingTemplate` handles this for you; raw handlers do not.

### Messages over 8 KB close the connection

With a raw handler and Tomcat's default buffers, an 8,000-character message passed and a 9,000-character one did not:

```output
CloseStatus[code=1009, reason=The decoded text message was too big for the output buffer
and the endpoint does not support partial messages]
```

Raise it with a `ServletServerContainerFactoryBean` (`setMaxTextMessageBufferSize`) for raw sockets, or `configureWebSocketTransport` (`setMessageSizeLimit`) for STOMP, which has its own limit of 64 KB. Better: send large files over ordinary HTTP and only an id over the socket.

### An exception in a raw handler kills the connection

If `handleTextMessage` throws, Spring closes the session with code `1011`. One malformed message disconnects the user. Catch inside the handler and reply with an error message. In STOMP, use `@MessageExceptionHandler`.

### `403` on the handshake

By default only **same-origin** pages may connect. A frontend on `localhost:3000` talking to `localhost:8080` gets `403`. List the origins with `setAllowedOrigins`, or `setAllowedOriginPatterns` for wildcards. Do not "fix" it with `"*"`: browsers send cookies on WebSocket handshakes and CORS rules do not apply, so any website could open a socket as your logged-in user. Your global CORS configuration does not cover this either.

### A silent SSE timeout becomes a `503`, and the browser gives up

Every async request has a time limit (Tomcat's default is 30 seconds if you write `new SseEmitter()`). If it expires **before anything was sent**, the response is:

```output
HTTP/1.1 503
```

with `AsyncRequestTimeoutException` in the log. `EventSource` retries after a dropped stream, but by the HTML standard a non-200 response makes it stop for good. Set a generous timeout and send a first event or comment right away.

### You only notice a dead client when you write to it

A user closes the laptop; no callback fires. The next send fails:

```output
AsyncRequestNotUsableException: ServletOutputStream failed to flush:
java.io.IOException: Broken pipe
```

and the first send or two after a disconnect may even appear to succeed. Without **heartbeats**, dead emitters pile up in your set for as long as nothing happens. STOMP has built-in heartbeats; on the simple broker enable them with `setHeartbeatValue` and `setTaskScheduler`. Make cleanup code safe to run twice: more than one callback can fire for the same emitter.

### Sending after completion

```java
emitter.complete();
emitter.send("one more");
```

```output
java.lang.IllegalStateException: ResponseBodyEmitter has already completed
```

It is not an `IOException`, so catch both, as the `PriceStream` example does.

### One slow client delays everyone

`send` is a blocking write. In a simple `for` loop over clients, one with a full network buffer stalls the rest, and if this runs in an `@EventListener` it stalls the publisher too. For many clients, give each its own bounded queue or send from a separate executor, and drop clients that fall behind.

### Works locally, silent in production

Proxies cause most of this:

- They **buffer** responses, so SSE events arrive in one lump. For nginx, set `proxy_buffering off` or send the header `X-Accel-Buffering: no`.
- They **cut idle connections** (nginx after 60 seconds by default). Heartbeat more often than that.
- WebSockets need the `Upgrade` and `Connection` headers forwarded.

With SSE over HTTP/1.1, browsers also allow only about six connections per host, shared by all tabs. HTTP/2 lifts that.

### More than one instance

The set of emitters, the socket sessions and the simple broker all live in **one JVM**. If Ann is connected to instance 1 and the event happens on instance 2, she gets nothing. Fan events out to every instance (Redis pub/sub, Kafka with a consumer group per instance), or for STOMP use `enableStompBrokerRelay` with a broker such as RabbitMQ. With a relay, also set `setUserDestinationBroadcast` and `setUserRegistryBroadcast`, or `convertAndSendToUser` cannot reach a user connected to another instance. A restart drops every connection, so clients must reconnect and catch up.

### Holding resources for the life of the stream

A connection may live for hours. Do not tie a database transaction or connection to it. With JPA, set `spring.jpa.open-in-view=false`, or a query made while setting up the stream can keep its connection checked out. Load what you need in a short transaction and then return the emitter.

## Recap

- SSE is one-way over plain HTTP with automatic browser reconnection; WebSocket is two-way; STOMP adds topics on top.
- Keep track of connections, remove them on completion, timeout and error, and send heartbeats.
- Sessions are not thread-safe: use `ConcurrentWebSocketSessionDecorator`.
- With STOMP, block client sends to broker destinations and authorise subscriptions.
- Set allowed origins deliberately; authenticate at the handshake.
- Watch timeouts, message size limits and proxy buffering.
- In-memory registries and brokers do not span multiple instances.

## Check yourself

:::qa You need to show the progress of a server-side report job. SSE or WebSocket?
SSE. The data flows only from server to client, it is ordinary HTTP, and the browser reconnects by itself. A WebSocket would add work for no gain.
:::

:::qa With `enableSimpleBroker("/topic")`, what happens if a client sends a message directly to `/topic/news`?
The broker forwards it to all subscribers without calling any of your code, unless an inbound interceptor or Spring Security rejects it.
:::

:::qa Why send a heartbeat comment on an idle SSE stream?
It stops proxies from closing the idle connection, and the failed write is how the server discovers that a client has gone.
:::

:::qa Your chat works with one instance but, after scaling to two, users only see some messages. Why?
Each instance has its own in-memory broker and sessions. A message handled by one instance reaches only the users connected to it. Use an external broker relay or publish events to all instances.
:::
