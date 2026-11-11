package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
import java.nio.charset.StandardCharsets;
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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ScoreController {
  private final ScoreService service;

  public ScoreController(ScoreService service) {
    this.service = service;
  }

<<<<<<< HEAD
=======
<<<<<<< HEAD
    @PostMapping("/answers/{answerId}/score")
    public ResponseEntity<ScoreRecord> awardSavedAnswer(@PathVariable String answerId,
            @RequestBody AwardAnswer request, Principal principal) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(service.awardAnswer(answerId, request.points(), principal.getName()));
    }

    @PutMapping("/answers/{answerId}/score")
    public ScoreRecord setSavedAnswerScore(@PathVariable String answerId,
            @RequestBody AwardAnswer request, Principal principal) {
        return service.setAnswerScore(answerId, request.points(), principal.getName());
    }

    @GetMapping("/courses/{courseId}/scores/me")
    public ScoreService.StudentScoreReport myScore(@PathVariable String courseId,
                                                    Principal principal) {
        return service.ownStudentReport(courseId, principal.getName());
    }

    @GetMapping("/courses/{courseId}/scores/students/{studentId}")
    public ScoreService.StudentScoreReport studentScore(@PathVariable String courseId,
            @PathVariable String studentId, Principal principal) {
        return service.teacherStudentReport(courseId, studentId, principal.getName());
    }

    @PostMapping("/scores")
    public ResponseEntity<ScoreRecord> award(@RequestBody ScoreService.ScoreRequest request,
                                              Principal principal) {
        // Legacy manual-ID endpoint is kept only for the original local demo.
        if (!principal.getName().equals("admin") || !"course-1".equals(request.courseId())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(service.award(request));
    }

    @GetMapping("/courses/{courseId}/scores/records")
    public List<ScoreRecord> records(@PathVariable String courseId, Principal principal) {
        if (legacyDemo(courseId, principal)) return service.records(courseId);
        return service.courseRecords(courseId, principal.getName());
    }

    @GetMapping("/courses/{courseId}/scores")
    public List<ScoreService.StudentTotal> totals(@PathVariable String courseId, Principal principal) {
        if (legacyDemo(courseId, principal)) return service.totals(courseId);
        return service.courseTotals(courseId, principal.getName());
    }

    @GetMapping("/courses/{courseId}/scores/export")
    public ResponseEntity<byte[]> export(@PathVariable String courseId, Principal principal) {
        IdValidator.validId(courseId, "courseId");
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=course-" + courseId + "-scores.csv")
            .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body(legacyDemo(courseId, principal) ? service.exportCsv(courseId)
                : service.courseExportCsv(courseId, principal.getName()));
    }

    private boolean legacyDemo(String courseId, Principal principal) {
        return courseId.equals("course-1") && principal.getName().equals("admin");
    }

    public record AwardAnswer(Integer points) {}

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> duplicateAnswer() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .body(Map.of("error", "answer has already been scored"));
    }
=======
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
  @PostMapping("/scores")
  public ResponseEntity<ScoreRecord> award(@RequestBody ScoreService.ScoreRequest request) {
    return ResponseEntity.status(HttpStatus.CREATED).body(service.award(request));
  }

  @GetMapping("/courses/{courseId}/scores/records")
  public List<ScoreRecord> records(@PathVariable String courseId) {
    return service.records(courseId);
  }

  @GetMapping("/courses/{courseId}/scores")
  public List<ScoreService.StudentTotal> totals(@PathVariable String courseId) {
    return service.totals(courseId);
  }

  @GetMapping("/courses/{courseId}/scores/export")
  public ResponseEntity<byte[]> export(@PathVariable String courseId) {
    IdValidator.validId(courseId, "courseId");
    return ResponseEntity.ok()
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=course-" + courseId + "-scores.csv")
        .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
        .body(service.exportCsv(courseId));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  public ResponseEntity<Map<String, String>> duplicateAnswer() {
    return ResponseEntity.status(HttpStatus.CONFLICT)
        .body(Map.of("error", "answer has already been scored"));
  }
<<<<<<< HEAD
=======
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
}
