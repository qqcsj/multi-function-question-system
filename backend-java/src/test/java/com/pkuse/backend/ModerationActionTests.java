package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.*;

import com.pkuse.backend.ai.AiServiceClient;
import com.pkuse.backend.ai.AnswerModerationService;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

class ModerationActionTests {
  private AnswerModerationService.CheckResult check(String response) {
    var client =
        new AiServiceClient("http://127.0.0.1:1") {
          @Override
          public ResponseEntity<String> post(String path, byte[] body) {
            return ResponseEntity.ok(response);
          }
        };
    return new AnswerModerationService(client).check("原始内容");
  }

  @Test
  void maskPublishesReplacementRatherThanRawContent() {
    var result =
        check(
            "{\"is_sensitive\":true,\"matched\":[\"原始\"],\"action\":\"mask\",\"replaced\":\"**内容\"}");
    assertFalse(result.blocked());
    assertEquals("**内容", result.content());
  }

  @Test
  void blockWinsEvenWhenLegacyFlagIsFalse() {
    assertTrue(check("{\"is_sensitive\":false,\"matched\":[],\"action\":\"block\"}").blocked());
  }

  @Test
  void explicitAllowPreservesContent() {
    var result = check("{\"is_sensitive\":false,\"matched\":[],\"action\":\"allow\"}");
    assertFalse(result.blocked());
    assertEquals("原始内容", result.content());
  }

  @Test
  void unusableMaskCannotLeakOriginalContent() {
    for (String replacement : new String[] {"null", "\"\"", "\"原始内容\""}) {
      assertTrue(
          check(
                  "{\"is_sensitive\":true,\"matched\":[],\"action\":\"mask\",\"replaced\":"
                      + replacement
                      + "}")
              .blocked());
    }
  }

  @Test
  void legacyResponseStillBlocksAndUnknownActionIsRejected() {
    assertTrue(check("{\"is_sensitive\":true,\"matched\":[]}").blocked());
    assertTrue(check("{\"is_sensitive\":false,\"matched\":[],\"action\":\"invalid\"}").blocked());
  }
}
