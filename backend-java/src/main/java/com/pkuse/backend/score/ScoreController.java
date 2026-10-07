package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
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

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class ScoreController {
    private final ScoreService service;

    public ScoreController(ScoreService service) {
        this.service = service;
    }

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
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=course-" + courseId + "-scores.csv")
            .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body(service.exportCsv(courseId));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> duplicateAnswer() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .body(Map.of("error", "answer has already been scored"));
    }
}
