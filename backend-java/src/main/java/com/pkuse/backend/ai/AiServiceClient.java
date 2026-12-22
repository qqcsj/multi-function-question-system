package com.pkuse.backend.ai;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;

@Service
public class AiServiceClient {
  private final Duration requestTimeout;
  private static final String UNAVAILABLE = "{\"error\":\"ai_service_unavailable\"}";
  private static final String TIMEOUT = "{\"error\":\"ai_service_timeout\"}";
  private static final String UPSTREAM_ERROR = "{\"error\":\"ai_service_error\"}";

  private final HttpClient httpClient;
  private final URI baseUri;
  private final String serviceKey;

  public AiServiceClient(String baseUrl) {
    this(baseUrl, 45000, "");
  }

  public AiServiceClient(String baseUrl, long timeoutMs) {
    this(baseUrl, timeoutMs, "");
  }

  @org.springframework.beans.factory.annotation.Autowired
  public AiServiceClient(
      @Value("${ai.service.base-url:http://localhost:8000}") String baseUrl,
      @Value("${ai.service.timeout-ms:45000}") long timeoutMs,
      @Value("${ai.service.api-key:}") String serviceKey) {
    this.serviceKey = serviceKey;
    this.requestTimeout = Duration.ofMillis(Math.max(1, timeoutMs));
    String normalized = baseUrl.replaceAll("/+$", "");
    this.baseUri = URI.create(normalized + "/");
    this.httpClient =
        HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(3))
            .build();
  }

  private HttpRequest.Builder request(String path, String scope) {
    var builder = HttpRequest.newBuilder(baseUri.resolve(path)).timeout(requestTimeout);
    if (!serviceKey.isBlank()) builder.header("X-Service-Key", serviceKey);
    if (scope != null) builder.header("X-Scope-ID", scope);
    return builder;
  }

  public ResponseEntity<String> get(String path) {
    return get(path, null);
  }

  public ResponseEntity<String> get(String path, String scope) {
    return exchange(request(path, scope).GET().build());
  }

  public ResponseEntity<String> post(String path, byte[] json) {
    return post(path, json, null);
  }

  public ResponseEntity<String> post(String path, byte[] json, String scope) {
    return send(path, "POST", json, scope, "application/json");
  }

  public ResponseEntity<String> send(
      String path, String method, byte[] body, String scope, String type) {
    return exchange(
        request(path, scope)
            .header("Content-Type", type)
            .method(
                method,
                body == null
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofByteArray(body))
            .build());
  }

  public ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody>
      stream(String path, byte[] json, String scope, java.io.Flushable responseFlush) {
    try {
      var response =
          httpClient.send(
              request(path, scope)
                  .header("Content-Type", "application/json")
                  .POST(HttpRequest.BodyPublishers.ofByteArray(json))
                  .build(),
              HttpResponse.BodyHandlers.ofInputStream());
      var input = response.body();
      if (response.statusCode() >= 400) {
        String body;
        try (input) {
          body = new String(input.readNBytes(65536), java.nio.charset.StandardCharsets.UTF_8);
        }
        var error = normalize(response.statusCode(), body);
        return ResponseEntity.status(error.getStatusCode())
            .contentType(MediaType.APPLICATION_JSON)
            .body(
                out ->
                    out.write(error.getBody().getBytes(java.nio.charset.StandardCharsets.UTF_8)));
      }
      if (!response.headers().firstValue("Content-Type").orElse("").contains("text/event-stream")) {
        input.close();
        return streamError(HttpStatus.BAD_GATEWAY, UPSTREAM_ERROR);
      }
      return ResponseEntity.ok()
          .contentType(MediaType.TEXT_EVENT_STREAM)
          .header("Cache-Control", "no-cache")
          .header("X-Accel-Buffering", "no")
          .body(
              output -> {
                var stop = new java.util.concurrent.atomic.AtomicBoolean(false);
                java.util.concurrent.CompletableFuture.delayedExecutor(
                        requestTimeout.toMillis(), java.util.concurrent.TimeUnit.MILLISECONDS)
                    .execute(
                        () -> {
                          if (stop.compareAndSet(false, true))
                            try {
                              input.close();
                            } catch (IOException ignored) {
                            }
                        });
                try (input) {
                  byte[] buffer = new byte[4096];
                  int count, total = 0;
                  while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (stop.get() || total > 2 * 1024 * 1024)
                      throw new IOException("stream limit");
                    output.write(buffer, 0, count);
                    // Spring can wrap output in a NonFlushingOutputStream. Flush the Servlet
                    // response.
                    responseFlush.flush();
                  }
                } catch (IOException ex) {
                  output.write(
                      "event: error\ndata: {\"code\":\"ai_stream_interrupted\",\"discard_partial\":true}\n\n"
                          .getBytes(java.nio.charset.StandardCharsets.UTF_8));
                  responseFlush.flush();
                } finally {
                  stop.set(true);
                }
              });
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
      return streamError(HttpStatus.SERVICE_UNAVAILABLE, UNAVAILABLE);
    } catch (IOException ex) {
      return streamError(HttpStatus.SERVICE_UNAVAILABLE, UNAVAILABLE);
    }
  }

  private ResponseEntity<
          org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody>
      streamError(HttpStatus status, String body) {
    return ResponseEntity.status(status)
        .contentType(MediaType.APPLICATION_JSON)
        .body(out -> out.write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
  }

  private ResponseEntity<String> normalize(int status, String body) {
    if (status == 401 || status == 403)
      return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
          .contentType(MediaType.APPLICATION_JSON)
          .body("{\"error\":\"ai_service_auth_failed\"}");
    if (status >= 500)
      return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
          .contentType(MediaType.APPLICATION_JSON)
          .body(UPSTREAM_ERROR);
    return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
  }

  private ResponseEntity<String> exchange(HttpRequest request) {
    try {
      HttpResponse<String> response =
          httpClient.send(request, HttpResponse.BodyHandlers.ofString());
      return normalize(response.statusCode(), response.body());
    } catch (java.net.http.HttpTimeoutException exception) {
      return ResponseEntity.status(HttpStatus.GATEWAY_TIMEOUT)
          .contentType(MediaType.APPLICATION_JSON)
          .body(TIMEOUT);
    } catch (IOException exception) {
      return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
          .contentType(MediaType.APPLICATION_JSON)
          .body(UNAVAILABLE);
    } catch (InterruptedException exception) {
      Thread.currentThread().interrupt();
      return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
          .contentType(MediaType.APPLICATION_JSON)
          .body(UNAVAILABLE);
    }
  }
}
