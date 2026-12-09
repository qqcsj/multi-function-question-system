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

  public AiServiceClient(String baseUrl) {
    this(baseUrl, 35000);
  }

  @org.springframework.beans.factory.annotation.Autowired
  public AiServiceClient(
      @Value("${ai.service.base-url:http://localhost:8000}") String baseUrl,
      @Value("${ai.service.timeout-ms:35000}") long timeoutMs) {
    this.requestTimeout = Duration.ofMillis(Math.max(1, timeoutMs));
    String normalized = baseUrl.replaceAll("/+$", "");
    this.baseUri = URI.create(normalized + "/");
    this.httpClient =
        HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(3))
            .build();
  }

  public ResponseEntity<String> get(String path) {
    return exchange(
        HttpRequest.newBuilder(baseUri.resolve(path)).timeout(requestTimeout).GET().build());
  }

  public ResponseEntity<String> post(String path, byte[] json) {
    return exchange(
        HttpRequest.newBuilder(baseUri.resolve(path))
            .timeout(requestTimeout)
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofByteArray(json))
            .build());
  }

  private ResponseEntity<String> exchange(HttpRequest request) {
    try {
      HttpResponse<String> response =
          httpClient.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() >= 500) {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
            .contentType(MediaType.APPLICATION_JSON)
            .body(UPSTREAM_ERROR);
      }
      return ResponseEntity.status(response.statusCode())
          .contentType(MediaType.APPLICATION_JSON)
          .body(response.body());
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
