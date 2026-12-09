package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ScoreController {
  private final ScoreOperations service;

  public ScoreController(ScoreOperations service) {
    this.service = service;
  }

  @PostMapping("/scores")
  public ResponseEntity<ScoreRecord> award(
      @RequestBody ScoreService.ScoreRequest request,
      org.springframework.security.core.Authentication auth) {
    return ResponseEntity.status(HttpStatus.CREATED).body(service.award(request, auth.getName()));
  }

  @GetMapping("/courses/{courseId}/scores/records")
  public List<ScoreRecord> records(
      @PathVariable String courseId, org.springframework.security.core.Authentication auth) {
    return service.records(courseId, auth.getName());
  }

  @GetMapping("/courses/{courseId}/scores")
  public List<ScoreService.StudentTotal> totals(
      @PathVariable String courseId, org.springframework.security.core.Authentication auth) {
    return service.totals(courseId, auth.getName());
  }

  @GetMapping("/courses/{courseId}/scores/export")
  public ResponseEntity<byte[]> export(
      @PathVariable String courseId, org.springframework.security.core.Authentication auth) {
    IdValidator.validId(courseId, "courseId");
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=course-" + courseId + "-scores.csv")
        .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
        .body(service.csv(courseId, auth.getName()));
  }

  @PostMapping("/scores/batch")
  public List<ScoreOperations.Item> batch(
      @RequestBody ScoreOperations.Batch request,
      org.springframework.security.core.Authentication auth) {
    return service.batch(request, auth.getName());
  }

  @org.springframework.web.bind.annotation.PutMapping("/answers/{id}/score")
  public ScoreRecord set(
      @PathVariable Long id,
      @RequestBody SetScore request,
      org.springframework.security.core.Authentication auth) {
    if (request.points() == null)
      throw new org.springframework.web.server.ResponseStatusException(
          HttpStatus.BAD_REQUEST, "points required");
    return service.set(id, request.courseId(), request.points(), auth.getName());
  }

  public record SetScore(String courseId, Integer points) {}

  @org.springframework.web.bind.annotation.DeleteMapping("/scores/{id}")
  public ResponseEntity<Void> delete(
      @PathVariable Long id, org.springframework.security.core.Authentication auth) {
    service.delete(id, auth.getName());
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/courses/{courseId}/scores/export.xlsx")
  public ResponseEntity<byte[]> excel(
      @PathVariable String courseId, org.springframework.security.core.Authentication auth) {
    IdValidator.validId(courseId, "courseId");
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=course-" + courseId + "-scores.xlsx")
        .contentType(
            MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
        .body(service.excel(courseId, auth.getName()));
  }

  @GetMapping("/courses/{courseId}/scores/rooms/{roomId}/export.xlsx")
  public ResponseEntity<byte[]> lessonExcel(
      @PathVariable String courseId,
      @PathVariable Long roomId,
      org.springframework.security.core.Authentication auth) {
    IdValidator.validId(courseId, "courseId");
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=course-" + courseId + "-room-" + roomId + "-scores.xlsx")
        .contentType(
            MediaType.parseMediaType(
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
        .body(service.lessonExcel(courseId, roomId, auth.getName()));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  public ResponseEntity<Map<String, String>> duplicateAnswer() {
    return ResponseEntity.status(HttpStatus.CONFLICT)
        .body(Map.of("error", "answer has already been scored"));
  }
}
