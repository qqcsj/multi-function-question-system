package com.pkuse.backend.vote;

import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/questions/{questionId}/votes")
public class QuestionVoteController {
  private final QuestionVoteRepository repository;

  public QuestionVoteController(QuestionVoteRepository repository) {
    this.repository = repository;
  }

  @PutMapping
  public VoteCount vote(@PathVariable Long questionId, Authentication auth) {
    String voterId = auth.getName();
    if (!repository.existsByQuestionIdAndVoterId(questionId, voterId)) {
      repository.saveAndFlush(new QuestionVote(questionId, voterId));
    }
    return count(questionId);
  }

  @DeleteMapping
  @Transactional
  public VoteCount unvote(@PathVariable Long questionId, Authentication auth) {
    repository.deleteByQuestionIdAndVoterId(questionId, auth.getName());
    return count(questionId);
  }

  @GetMapping("/count")
  public VoteCount count(@PathVariable Long questionId) {
    return new VoteCount(questionId, repository.countByQuestionId(questionId));
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  public ResponseEntity<Map<String, String>> concurrentDuplicateVote() {
    return ResponseEntity.status(HttpStatus.CONFLICT)
        .body(Map.of("error", "vote was submitted concurrently"));
  }

  public record VoteCount(Long questionId, long count) {}
}
