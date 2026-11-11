package com.pkuse.backend.ai;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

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
    public ResponseEntity<String> checkSensitive(@RequestBody String json) {
        return client.post("api/v1/sensitive/check", json);
    }

    @PostMapping("/viewpoints/summarize")
    public ResponseEntity<String> summarizeViewpoints(@RequestBody String json) {
        return client.post("api/v1/viewpoints/summarize", json);
    }

    @PostMapping("/questions/merge")
    public ResponseEntity<String> mergeQuestions(@RequestBody String json) {
        return client.post("api/v1/questions/merge", json);
    }

    @PostMapping("/wordcloud/extract")
    public ResponseEntity<String> extractWordcloud(@RequestBody String json) {
        return client.post("api/v1/wordcloud/extract", json);
    }
}
