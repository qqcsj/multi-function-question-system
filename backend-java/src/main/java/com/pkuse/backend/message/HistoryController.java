package com.pkuse.backend.message;

import com.pkuse.backend.common.RoomAccess;
import com.pkuse.backend.room.RoomMaintenance;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/rooms/{roomId}")
public class HistoryController {
  private final RoomAccess access;
  private final MessageRepository messages;
  private final RoomMaintenance maintenance;

  public HistoryController(
      RoomAccess access, MessageRepository messages, RoomMaintenance maintenance) {
    this.access = access;
    this.messages = messages;
    this.maintenance = maintenance;
  }

  public record Deadline(Instant endAt) {}

  @PutMapping("/deadline")
  public Object deadline(
      @PathVariable Long roomId, @RequestBody Deadline request, Authentication auth) {
    return maintenance.deadline(roomId, auth.getName(), request.endAt());
  }

  @GetMapping("/history")
  public Page<Message> history(
      @PathVariable Long roomId,
      @RequestParam(required = false) Instant from,
      @RequestParam(required = false) Instant to,
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "50") int size,
      Authentication auth) {
    access.owner(roomId, auth.getName());
    range(from, to);
    if (page < 0 || size < 1 || size > 200) bad("page >= 0 and size 1-200 required");
    return messages.findByRoomIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByIdAsc(
        roomId, start(from), end(to), PageRequest.of(page, size));
  }

  @GetMapping("/history/export")
  public ResponseEntity<org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody>
      export(
          @PathVariable Long roomId,
          @RequestParam(required = false) Instant from,
          @RequestParam(required = false) Instant to,
          Authentication auth) {
    access.owner(roomId, auth.getName());
    range(from, to);
    Instant upper = end(to);
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=room-" + roomId + "-messages.csv")
        .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
        .body(
            output -> {
              output.write(
                  "\ufeffid,createdAt,username,typeCode,replyToId,content,archivedAt\r\n"
                      .getBytes(StandardCharsets.UTF_8));
              Page<Message> batch;
              int page = 0;
              do {
                batch =
                    messages
                        .findByRoomIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByIdAsc(
                            roomId, start(from), upper, PageRequest.of(page++, 200));
                for (Message m : batch) {
                  String row =
                      m.getId()
                          + ","
                          + m.getCreatedAt()
                          + ","
                          + cell(m.getUsername())
                          + ","
                          + m.getTypeCode()
                          + ","
                          + (m.getReplyToId() == null ? "" : m.getReplyToId())
                          + ","
                          + cell(m.getContent())
                          + ","
                          + (m.getArchivedAt() == null ? "" : m.getArchivedAt())
                          + "\r\n";
                  output.write(row.getBytes(StandardCharsets.UTF_8));
                }
              } while (batch.hasNext());
            });
  }

  // CSV quoting preserves Unicode, commas, quotes and line breaks. Prefix formula-like text.
  public static String cell(String text) {
    if (text == null) return "\"\"";
    String leading = text.stripLeading();
    if (leading.startsWith("=")
        || leading.startsWith("+")
        || leading.startsWith("-")
        || leading.startsWith("@")
        || text.startsWith("\t")
        || text.startsWith("\r")) text = "'" + text;
    return "\"" + text.replace("\"", "\"\"") + "\"";
  }

  private Instant start(Instant from) {
    return from == null ? Instant.EPOCH : from;
  }

  private Instant end(Instant to) {
    return to == null ? Instant.now() : to;
  }

  private void range(Instant from, Instant to) {
    if (from != null && to != null && !from.isBefore(to)) bad("from must precede to");
  }

  private static void bad(String text) {
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, text);
  }
}
