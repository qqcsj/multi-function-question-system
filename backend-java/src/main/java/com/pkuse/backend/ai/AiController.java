package com.pkuse.backend.ai;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/ai/v1")
public class AiController {
  private final AiServiceClient client;

  public AiController(AiServiceClient client) {
    this.client = client;
  }

  @GetMapping("/health")
  public ResponseEntity<String> health() {
    return client.get("api/v1/health");
  }

  @PostMapping("/sensitive/check")
  public ResponseEntity<String> checkSensitive(@RequestBody byte[] json, Authentication auth) {
    return client.post("api/v1/sensitive/check", json, "user:" + auth.getName());
  }

  @PostMapping("/viewpoints/summarize")
  public ResponseEntity<String> summarizeViewpoints(@RequestBody byte[] json, Authentication auth) {
    requireTeacher(auth);
    return client.post("api/v1/viewpoints/summarize", json, "user:" + auth.getName());
  }

  @PostMapping("/questions/merge")
  public ResponseEntity<String> mergeQuestions(@RequestBody byte[] json, Authentication auth) {
    requireTeacher(auth);
    return client.post("api/v1/questions/merge", json, "user:" + auth.getName());
  }

  @PostMapping("/wordcloud/extract")
  public ResponseEntity<String> extractWordcloud(@RequestBody byte[] json, Authentication auth) {
    return client.post("api/v1/wordcloud/extract", json, "user:" + auth.getName());
  }

  private static void requireTeacher(Authentication auth) {
    boolean teacher =
        auth != null
            && auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_TEACHER".equals(a.getAuthority()));
    if (!teacher) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "teacher required");
    }
  }
}
