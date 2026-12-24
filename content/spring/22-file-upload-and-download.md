---
title: File Upload & Download
summary: Accept multipart uploads and serve downloads safely - size limits, streaming, range requests and path traversal traps.
level: intermediate
---

## Why do we need this?

So far our APIs have swapped small JSON messages. But users also want to upload a profile photo or a CV, and download invoices, reports and exports.

Files break the comfortable assumptions of JSON. They are binary, so they cannot go into a JSON string without being bloated by Base64 (about 33% bigger). They can be huge, so "read it all into memory" can crash the server. And the file name and content come from a stranger:

```java
String name = file.getOriginalFilename();              // could be "../../etc/passwd"
Files.write(Path.of("/srv/uploads/" + name), file.getBytes());   // ❌ two bugs in one line
```

That line can overwrite any file your application is allowed to write, and loads the whole upload into the heap first.

Spring gives you `MultipartFile` for receiving files and `Resource` or `StreamingResponseBody` for sending them. The API is easy. The care goes into limits and safety.

:::why
File endpoints move large, untrusted data through your server: stream it, cap its size, and never trust anything the client says about it.
:::

## The idea in plain words

An HTTP upload uses the format `multipart/form-data`. Think of a **parcel with several envelopes inside**. Each envelope (a *part*) has its own label: the field name, maybe a file name, a content type, and then the contents.

```text
POST /files
Content-Type: multipart/form-data; boundary=XyZ

--XyZ
Content-Disposition: form-data; name="file"; filename="cat.png"
Content-Type: image/png

...raw bytes...
--XyZ--
```

The server unpacks the parcel. Small or large, Boot writes each part to a temporary file by default, and hands your controller a `MultipartFile` pointing at it. When the request ends, the temporary files are thrown away.

A download is the reverse: the server sends bytes, plus headers saying what they are and whether the browser should show them or save them.

## How it works

The behaviour described here was checked on Spring Boot 3.5 with the embedded Tomcat.

### Receiving a file

```java title="FileController.java"
@RestController
@RequestMapping("/files")
class FileController {

    private final StorageService storage;
    FileController(StorageService storage) { this.storage = storage; }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<Void> upload(@RequestParam MultipartFile file) throws IOException {
        String key = storage.store(file);
        return ResponseEntity.created(URI.create("/files/" + key)).build();
    }
}
```

```bash
curl -F "file=@cat.png" http://localhost:8080/files
```

The parameter name `file` must match the form field name. What you can ask a `MultipartFile`:

| Method | Gives you | Trust it? |
|---|---|---|
| `getName()` | Form field name (`file`) | Client-chosen |
| `getOriginalFilename()` | File name on the user's machine | No |
| `getContentType()` | Declared content type | No |
| `getSize()`, `isEmpty()` | Actual size in bytes | Yes |
| `getInputStream()` | The content, as a stream | Content is untrusted |
| `getBytes()` | Everything as a `byte[]` | Loads it all into memory |
| `transferTo(...)` | Saves it to disk | Use an absolute path |

For several files use `@RequestParam List<MultipartFile> files`. To send data **and** a file together, use `@RequestPart`, which converts a JSON part into an object:

```java
record DocumentMeta(@NotBlank String title) {}

@PostMapping(path = "/documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
void add(@Valid @RequestPart("meta") DocumentMeta meta,
         @RequestPart("file") MultipartFile file) { ... }
```

```bash
curl -F 'meta={"title":"Q3"};type=application/json' -F file=@q3.pdf \
     http://localhost:8080/documents
```

### Size limits

```properties title="application.properties"
# per file (default 1MB)
spring.servlet.multipart.max-file-size=10MB
# whole request, all parts together (default 10MB)
spring.servlet.multipart.max-request-size=25MB
# where temporary files go (default: Tomcat's work directory)
spring.servlet.multipart.location=/var/tmp/uploads
```

Going over a limit throws `MaxUploadSizeExceededException`, which Spring answers with **`413 Payload Too Large`** and, by default, an empty body. Give the client something useful:

```java
@RestControllerAdvice
class UploadAdvice {

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    ProblemDetail tooBig(MaxUploadSizeExceededException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.PAYLOAD_TOO_LARGE,
            "Files can be at most 10 MB");
    }
}
```

Set matching limits on your reverse proxy too (nginx's `client_max_body_size`), or the proxy rejects the upload before Spring sees it.

### Storing files safely

Do not use the user's file name as the file name on disk. Generate your own key and keep the original name in the database as plain text.

```java title="StorageService.java"
@Service
class StorageService {
    private static final Set<String> ALLOWED = Set.of("png", "jpg", "pdf");
    private final Path root;

    StorageService(@Value("${app.upload-dir:uploads}") String dir) throws IOException {
        this.root = Path.of(dir).toAbsolutePath().normalize();
        Files.createDirectories(root);
    }

    String store(MultipartFile file) throws IOException {
        String ext = StringUtils.getFilenameExtension(file.getOriginalFilename());
        ext = ext == null ? "" : ext.toLowerCase(Locale.ROOT);
        if (file.isEmpty() || !ALLOWED.contains(ext)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported file");
        }
        String key = UUID.randomUUID() + "." + ext;          // we choose the name
        try (InputStream in = file.getInputStream()) {       // streamed, not buffered
            Files.copy(in, root.resolve(key));
        }
        return key;
    }

    Resource load(String key) {
        Path path = root.resolve(key).normalize();
        if (!path.startsWith(root) || !Files.isRegularFile(path)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return new FileSystemResource(path);
    }
}
```

Keep the folder **outside** anything served as static content, so an uploaded file can never be executed or served behind your back.

### Where should files live?

| Option | Good | Bad |
|---|---|---|
| Local disk | Simple, fast | Lost with the container; not shared between instances |
| Database (`bytea`, BLOB) | Transactional, one backup | Bloats the database and its backups |
| Object storage (S3, GCS, Azure Blob) | Scales, durable, cheap | Extra service and SDK |

For real deployments, object storage is the usual answer, with the database holding the key and metadata. For big files you can hand the client a **pre-signed URL** so the bytes go straight to the storage and never pass through your application.

### Sending a file

Return a `Resource` with the right headers:

```java
@GetMapping("/{key}")
ResponseEntity<Resource> download(@PathVariable String key) {
    Resource resource = storage.load(key);
    ContentDisposition disposition = ContentDisposition.attachment()
        .filename("résumé 2026.pdf", StandardCharsets.UTF_8)   // normally from your DB
        .build();
    return ResponseEntity.ok()
        .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
        .contentType(MediaTypeFactory.getMediaType(resource)
            .orElse(MediaType.APPLICATION_OCTET_STREAM))
        .body(resource);
}
```

`attachment` means "save it"; `inline` means "show it in the browser". `ContentDisposition` handles the awkward encoding of non-English names for you. The header comes out as:

```http
Content-Disposition: attachment;
  filename="=?UTF-8?Q?r=C3=A9sum=C3=A9_2026.pdf?=";
  filename*=UTF-8''r%C3%A9sum%C3%A9%202026.pdf
```

(Shown wrapped; it is one line. Modern browsers use `filename*`.) Never build this header with string concatenation: quotes and non-ASCII characters break it.

### Range requests come free

For a file-backed `Resource`, Spring MVC understands the `Range` header, which video players and resumable downloads rely on:

```bash
curl -i -H "Range: bytes=0-4" http://localhost:8080/files/abc.txt
```

```http
HTTP/1.1 206
Accept-Ranges: bytes
Content-Range: bytes 0-4/20
Content-Length: 5
```

This does **not** happen for an `InputStreamResource`: a stream cannot be rewound, and the whole content is sent with `200`.

### Generating large downloads on the fly

For a CSV of a million rows, do not build a `String` first. Write as you go:

```java
@GetMapping("/export")
ResponseEntity<StreamingResponseBody> export() {
    StreamingResponseBody body = out -> {
        Writer writer = new OutputStreamWriter(out, StandardCharsets.UTF_8);
        writer.write("id,name\n");
        exporter.forEachCustomer(c -> writeRow(writer, c));   // page through the data
        writer.flush();
    };
    return ResponseEntity.ok()
        .contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
        .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"customers.csv\"")
        .body(body);
}
```

The lambda runs on a **different thread** after the controller method returns. So no request-bound state, and no lazy loading from an earlier transaction: open the transaction inside the code that reads the data.

## Edge cases & gotchas

### The default limit is only 1 MB

The first real photo a user uploads is usually bigger than 1 MB, and fails with `413`. Set both limits on purpose. Raising only `max-file-size` is not enough when `max-request-size` is still 10 MB.

With very large uploads, the client may see a **broken connection** instead of your tidy `413`: Tomcat only reads and discards a limited amount of a rejected body (`server.tomcat.max-swallow-size`, 2 MB by default) before giving up.

### A handler inside the controller is never called

```java
@RestController
class PhotoController {
    @PostMapping("/photos")
    void upload(@RequestParam MultipartFile file) { ... }

    @ExceptionHandler(MaxUploadSizeExceededException.class)   // ❌ not used
    String tooBig() { return "too big"; }
}
```

You still get the bare default `413`. The request is parsed **before** Spring picks a controller, so no controller-local handler can apply. Put it in a `@RestControllerAdvice`.

### Too many parts

Tomcat also limits the **number** of parts, and ordinary form fields count too. With Boot 3.5.16, 50 files were accepted and 51 returned `413`, although they were tiny. The setting is `server.tomcat.max-part-count` (older patch releases differ). It also arrives as `MaxUploadSizeExceededException`, so a handler message that only mentions file size can mislead.

### Path traversal, and a check that looks right but is not

```java
Path root = Path.of("/srv/uploads");
Path target = root.resolve("../../etc/passwd");
System.out.println(target);
System.out.println(target.startsWith(root));
System.out.println(target.normalize().startsWith(root));
```

```output
/srv/uploads/../../etc/passwd
true
false
```

`Path.startsWith` compares path elements as written; it does not resolve `..`. And `getOriginalFilename()` really does return `../../etc/passwd` if the client sends that. `StringUtils.cleanPath` is not a sanitiser either: it leaves leading `..` in place.

:::warn
Generate the stored name yourself. When you must turn client input into a path, `normalize()` **first**, then check `startsWith(root)`.
:::

### The content type and extension can lie

```bash
curl -F "file=@virus.exe;type=image/png;filename=cat.png" http://localhost:8080/files
```

Both the type and the name are just text the client typed. If it matters, look at the first bytes (the *magic number*):

```java
static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};

static boolean looksLikePng(MultipartFile file) throws IOException {
    try (InputStream in = file.getInputStream()) {
        return Arrays.equals(in.readNBytes(PNG.length), PNG);
    }
}
```

Even a real header does not make a file harmless. Serve user content with `attachment` and `X-Content-Type-Options: nosniff` (Spring Security adds the latter), be careful with HTML and SVG (they can run scripts), and virus-scan if others will download it.

### The temporary file disappears after the request

```java
@PostMapping("/import")
String start(@RequestParam MultipartFile file) {
    CompletableFuture.runAsync(() -> process(file));   // ❌ reads it later
    return "accepted";
}
```

```output
java.nio.file.NoSuchFileException: .../work/Tomcat/localhost/ROOT/upload_..._00000016.tmp
```

The response goes out, Spring cleans up the parts, and the background thread finds nothing. Save the file to your own location **during** the request and pass that path to the background job. The same applies to `@Async` methods.

### `transferTo(File)` moves the file

```java
file.transferTo(new File("/srv/uploads/one"));
byte[] again = file.getBytes();                  // NoSuchFileException
```

This overload hands the job to the servlet container, which may simply move the temporary file, so the `MultipartFile` has nothing left to read. The `transferTo(Path)` overload copies instead, and reading afterwards still works. Do not rely on the difference by accident.

### `transferTo(File)` with a relative path goes somewhere else

```java
file.transferTo(new File("report.bin"));             // no exception...
System.out.println(new File("report.bin").exists()); // false
```

With a `File`, a relative path is resolved against the **multipart temporary directory**, not your application's working directory. `transferTo(Path.of("report.bin"))` uses the working directory. Pass an absolute path and the question never comes up.

### Wrong content type gives a 500

Without `consumes`, a client that posts JSON to a `@RequestParam MultipartFile` endpoint triggers `MultipartException: Current request is not a multipart request`, reported as **500**. It looks like your bug when it is the client's. Declare `consumes = MediaType.MULTIPART_FORM_DATA_VALUE` and the answer becomes `415`.

### A JSON part without a content type gives 415

```bash
curl -F 'meta={"title":"Q3"}' -F file=@q3.pdf http://localhost:8080/documents
```

You get `415 Unsupported Media Type`, and the application log explains why:

```output
Content-Type 'application/octet-stream' is not supported
```

`@RequestPart` picks a converter from the **part's** content type. Add `;type=application/json`. In browsers, append a `Blob` with type `application/json` to the `FormData`.

### Empty files and missing files are different

A form field with an empty file arrives as a `MultipartFile` with `isEmpty() == true`, not as `null`. A missing field gives `400` (`Required part 'file' is not present`). Check `isEmpty()`. And check that a file to download exists: returning a `FileSystemResource` for a missing path produces a `500`, not a `404`.

### An error in the middle of a download cannot change the status

```java
StreamingResponseBody body = out -> {
    out.write("id,name\n1,Ann\n".getBytes(StandardCharsets.UTF_8));
    out.flush();
    throw new IllegalStateException("database went away");
};
```

The client has already received `200 OK`. Your exception handlers cannot turn it into a `500`; the connection is cut (`curl: (18) transfer closed with outstanding read data remaining`). Boot's JSON error body may even be appended to the partial file. A careless client saves that broken file and calls it success. Do anything that can fail (permissions, "does it exist") **before** returning the body, and for important exports generate a file first, then serve it with its length.

### Long downloads: timeouts and only a few threads

`StreamingResponseBody` is async processing, with two hidden limits:

- A **request timeout** (Tomcat's default is 30 seconds). When it expires the writing thread is interrupted and the download is cut off. Raise `spring.mvc.async.request-timeout` if needed.
- Boot's default task executor has **8 core threads** and an unbounded queue. With 10 slow downloads at once, 8 run and 2 wait until a thread is free.

Tune `spring.task.execution.pool.*`, or enable virtual threads, if you stream to many clients.

### `MockMvc` does not enforce the limits

```java
mockMvc.perform(multipart("/files")
        .file(new MockMultipartFile("file", "cat.png", "image/png", bytes)))
    .andExpect(status().isCreated());
```

This tests your controller, but no real multipart parsing happens, so size and part limits are never applied. Test those against a running server (`webEnvironment = RANDOM_PORT`).

## Recap

- `MultipartFile` receives uploads; `@RequestPart` mixes JSON and files.
- Defaults are 1 MB per file and 10 MB per request; exceeding them is a `413`, handled in a `@RestControllerAdvice`.
- Never use the client's file name, extension or content type as facts. Generate your own key.
- Temporary files vanish when the request ends; copy them before going async.
- Download with `Resource` plus `ContentDisposition`; file resources support `Range` requests.
- Use `StreamingResponseBody` for generated data, knowing errors after the first byte cannot change the status.
- In production prefer object storage over local disk.

## Check yourself

:::qa A user uploads a 3 MB photo to a new Boot application with no multipart configuration. What happens?
It fails with `413`, because `max-file-size` defaults to 1 MB. Set `spring.servlet.multipart.max-file-size` and check `max-request-size` too.
:::

:::qa Why is `root.resolve(userName).startsWith(root)` not a safe check?
`startsWith` compares path elements literally, and `root/../../etc/passwd` begins with the elements of `root`. Call `normalize()` before the check, or better, do not use the user's name at all.
:::

:::qa Your controller hands the `MultipartFile` to an `@Async` method. It works on your laptop now and then but usually fails. Why?
The temporary file is deleted when the request completes. The async method is racing against that cleanup. Persist the file during the request and pass the path.
:::

:::qa The database fails halfway through a streamed CSV export. What status does the client see?
`200`, already sent with the first bytes. The response is truncated and the connection aborted; no exception handler can change the status.
:::
