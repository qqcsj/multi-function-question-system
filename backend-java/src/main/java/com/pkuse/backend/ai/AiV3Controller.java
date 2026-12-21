package com.pkuse.backend.ai;

import com.pkuse.backend.message.*;
import com.pkuse.backend.room.Room;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/rooms/{roomId}/ai/v3")
public class AiV3Controller {
  private final AiRoomScope scopes;
  private final AiServiceClient client;
  private final MessageRepository messages;
  private final ObjectMapper json;

  public AiV3Controller(
      AiRoomScope scopes, AiServiceClient client, MessageRepository messages, ObjectMapper json) {
    this.scopes = scopes;
    this.client = client;
    this.messages = messages;
    this.json = json;
  }

  public record Document(String title, String text) {}

  public record Search(String query, Integer top_k) {}

  public record Question(
      String question, String style, Boolean require_sources, List<String> document_ids) {}

  public record Activity(Instant from, Instant to) {}

  @GetMapping("/health")
  public ResponseEntity<String> health(@PathVariable Long roomId, Authentication auth) {
    scopes.member(roomId, auth.getName());
    return client.get("api/v1/health");
  }

  @GetMapping("/knowledge/documents")
  public ResponseEntity<String> documents(@PathVariable Long roomId, Authentication auth) {
    Room room = scopes.member(roomId, auth.getName());
    return client.get("api/v1/knowledge/documents", AiRoomScope.id(room));
  }

  @GetMapping("/knowledge/documents/{id}")
  public ResponseEntity<String> document(
      @PathVariable Long roomId, @PathVariable String id, Authentication auth) {
    Room room = scopes.member(roomId, auth.getName());
    return client.get("api/v1/knowledge/documents/" + id(id), AiRoomScope.id(room));
  }

  @PostMapping("/knowledge/documents")
  public ResponseEntity<String> add(
      @PathVariable Long roomId, @RequestBody Document document, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.post("api/v1/knowledge/documents", document(document), AiRoomScope.id(room));
  }

  @GetMapping("/knowledge/documents/{id}/visual-elements")
  public ResponseEntity<String> visualElements(
      @PathVariable Long roomId, @PathVariable String id, Authentication auth) {
    Room room = scopes.member(roomId, auth.getName());
    return client.get(
        "api/v1/knowledge/documents/" + id(id) + "/visual-elements", AiRoomScope.id(room));
  }

  @PutMapping("/knowledge/documents/{id}")
  public ResponseEntity<String> update(
      @PathVariable Long roomId,
      @PathVariable String id,
      @RequestBody Document document,
      Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.send(
        "api/v1/knowledge/documents/" + id(id),
        "PUT",
        document(document),
        AiRoomScope.id(room),
        "application/json");
  }

  @DeleteMapping("/knowledge/documents/{id}")
  public ResponseEntity<String> delete(
      @PathVariable Long roomId, @PathVariable String id, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.send(
        "api/v1/knowledge/documents/" + id(id),
        "DELETE",
        null,
        AiRoomScope.id(room),
        "application/json");
  }

  @PostMapping(value = "/knowledge/files", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
  public ResponseEntity<String> upload(
      @PathVariable Long roomId,
      @RequestParam String filename,
      @RequestParam(required = false) String title,
      @RequestParam(required = false) String documentId,
      @RequestParam(name = "recognition_mode", defaultValue = "auto") String recognitionMode,
      @RequestBody byte[] bytes,
      Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    text(filename, 200, "filename");
    String suffix = filename.toLowerCase(Locale.ROOT);
    boolean image = List.of(".png", ".jpg", ".jpeg", ".webp").stream().anyMatch(suffix::endsWith);
    if (!image && !suffix.endsWith(".txt") && !suffix.endsWith(".pdf") && !suffix.endsWith(".pptx"))
      bad("only TXT, PDF, PPTX, PNG, JPEG and WebP are supported");
    if (!Set.of("auto", "text_only", "vision").contains(recognitionMode))
      bad("invalid recognition_mode");
    if ((image && recognitionMode.equals("text_only"))
        || (suffix.endsWith(".txt") && recognitionMode.equals("vision")))
      bad("recognition mode does not support this file type");
    if (bytes.length == 0) bad("file is empty");
    if (bytes.length > 8 * 1024 * 1024)
      throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "file exceeds 8 MiB");
    String query = "?filename=" + encode(filename) + "&recognition_mode=" + encode(recognitionMode);
    if (title != null) {
      text(title, 200, "title");
      query += "&title=" + encode(title);
    }
    if (documentId != null) query += "&document_id=" + id(documentId);
    return client.send(
        "api/v1/knowledge/files" + query,
        "POST",
        bytes,
        AiRoomScope.id(room),
        "application/octet-stream");
  }

  @PostMapping("/knowledge/search")
  public ResponseEntity<String> search(
      @PathVariable Long roomId, @RequestBody Search search, Authentication auth) {
    Room room = scopes.member(roomId, auth.getName());
    text(search.query(), 2000, "query");
    int count = search.top_k() == null ? 5 : search.top_k();
    if (count < 1 || count > 8) bad("top_k must be 1-8");
    return client.post(
        "api/v1/knowledge/search",
        json.writeValueAsBytes(Map.of("query", search.query(), "top_k", count)),
        AiRoomScope.id(room));
  }

  @GetMapping("/knowledge/audit")
  public ResponseEntity<String> audit(@PathVariable Long roomId, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.get("api/v1/knowledge/audit", AiRoomScope.id(room));
  }

  @PostMapping("/qa/answer")
  public ResponseEntity<String> answer(
      @PathVariable Long roomId, @RequestBody Question question, Authentication auth) {
    Room room = scopes.member(roomId, auth.getName());
    return client.post("api/v1/qa/answer", question(room, question), AiRoomScope.id(room));
  }

  @PostMapping("/qa/stream")
  public ResponseEntity<StreamingResponseBody> stream(
      @PathVariable Long roomId,
      @RequestBody Question question,
      Authentication auth,
      jakarta.servlet.http.HttpServletResponse response) {
    Room room = scopes.member(roomId, auth.getName());
    return client.stream(
        "api/v1/qa/stream", question(room, question), AiRoomScope.id(room), response::flushBuffer);
  }

  @PostMapping("/activities/analyze")
  public ResponseEntity<String> analyze(
      @PathVariable Long roomId, @RequestBody Activity range, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.post("api/v1/activities/analyze", activity(room, range), AiRoomScope.id(room));
  }

  @PostMapping("/activities/jobs")
  public ResponseEntity<String> analyzeLater(
      @PathVariable Long roomId, @RequestBody Activity range, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.post("api/v1/activities/jobs", activity(room, range), AiRoomScope.id(room));
  }

  @GetMapping("/jobs/{id}")
  public ResponseEntity<String> job(
      @PathVariable Long roomId, @PathVariable String id, Authentication auth) {
    Room room = scopes.owner(roomId, auth.getName());
    return client.get("api/v1/jobs/" + id(id), AiRoomScope.id(room));
  }

  private byte[] document(Document document) {
    text(document.title(), 200, "title");
    text(document.text(), 200000, "text");
    return json.writeValueAsBytes(document);
  }

  private byte[] question(Room room, Question question) {
    text(question.question(), 2000, "question");
    String style = question.style() == null ? "explain" : question.style();
    if (!List.of("concise", "explain", "guide").contains(style)) bad("invalid answer style");
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("question", question.question());
    body.put("mode", AiRoomScope.mode(room));
    body.put("topic", room.getName());
    body.put("style", style);
    body.put("use_knowledge", true);
    body.put("require_sources", !Boolean.FALSE.equals(question.require_sources()));
    if (question.document_ids() != null) {
      if (question.document_ids().size() > 20) bad("at most 20 document IDs");
      body.put("document_ids", question.document_ids().stream().map(this::id).toList());
    }
    return json.writeValueAsBytes(body);
  }

  private byte[] activity(Room room, Activity range) {
    Instant from = range.from() == null ? Instant.EPOCH : range.from();
    Instant to = range.to() == null ? Instant.now() : range.to();
    if (!from.isBefore(to)) bad("from must precede to");
    var page =
        messages.findByRoomIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByIdAsc(
            room.getId(), from, to, PageRequest.of(0, 301));
    if (page.isEmpty()) bad("no interactions in this time range");
    if (page.getTotalElements() > 300) bad("more than 300 interactions; narrow the time range");
    if (page.getContent().stream().mapToInt(m -> m.getContent().length()).sum() > 40000)
      bad("more than 40000 characters; narrow the time range");
    List<Map<String, String>> items =
        page.getContent().stream()
            .map(
                m ->
                    Map.of(
                        "id",
                        String.valueOf(m.getId()),
                        "text",
                        m.getContent(),
                        "kind",
                        m.getTypeCode() == 2
                            ? "question"
                            : m.getTypeCode() == 1 ? "answer" : "comment",
                        "participant_id",
                        participant(room, m.getUsername()),
                        "phase",
                        "整体"))
            .toList();
    return json.writeValueAsBytes(
        Map.of(
            "title",
            room.getName(),
            "topic",
            room.getName(),
            "mode",
            AiRoomScope.mode(room),
            "interactions",
            items));
  }

  private String participant(Room room, String name) {
    try {
      byte[] bytes =
          java.security.MessageDigest.getInstance("SHA-256")
              .digest((room.getId() + ":" + name).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(bytes);
    } catch (java.security.NoSuchAlgorithmException ex) {
      throw new IllegalStateException(ex);
    }
  }

  private String id(String value) {
    if (value == null || !value.matches("[A-Za-z0-9_-]{1,100}")) bad("invalid document/job ID");
    return value;
  }

  private static String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }

  private static void text(String value, int max, String field) {
    if (value == null || value.isBlank() || value.length() > max)
      bad(field + " is empty or too long");
  }

  private static void bad(String text) {
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
  }
}
