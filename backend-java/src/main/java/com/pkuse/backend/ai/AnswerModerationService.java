package com.pkuse.backend.ai;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class AnswerModerationService {
    private final AiServiceClient client;
    private final ObjectMapper mapper = new ObjectMapper();

    public AnswerModerationService(AiServiceClient client) {
        this.client = client;
    }

    public CheckResult check(String text) {
        try {
            byte[] body = mapper.writeValueAsBytes(Map.of("text", text));
            var response = client.post("api/v1/sensitive/check", body);
            if (!response.getStatusCode().is2xxSuccessful() || response.getBody() == null) {
                return new CheckResult(false, true, List.of());
            }
            JsonNode json = mapper.readTree(response.getBody().getBytes(StandardCharsets.UTF_8));
            JsonNode isSensitive = json.get("is_sensitive");
            JsonNode matched = json.get("matched");
            if (isSensitive == null || !isSensitive.isBoolean() || matched == null || !matched.isArray()) {
                return new CheckResult(false, true, List.of());
            }
            List<String> words = new ArrayList<>();
            matched.forEach(item -> words.add(item.asText()));
            return new CheckResult(isSensitive.asBoolean(), false, words);
        } catch (RuntimeException exception) {
            return new CheckResult(false, true, List.of());
        }
    }

    public record CheckResult(boolean blocked, boolean unavailable, List<String> matched) {}
}
