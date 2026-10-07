package com.pkuse.backend.vote;

import com.pkuse.backend.common.IdValidator;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/rooms/{roomId}/questions/{questionId}/votes")
public class QuestionVoteController {
    private final QuestionVoteRepository repository;

    public QuestionVoteController(QuestionVoteRepository repository) {
        this.repository = repository;
    }

    @PutMapping("/{voterId}")
    public VoteCount vote(@PathVariable String roomId, @PathVariable String questionId,
                          @PathVariable String voterId) {
        validate(roomId, questionId);
        IdValidator.validId(voterId, "voterId");
        if (!repository.existsByRoomIdAndQuestionIdAndVoterId(roomId, questionId, voterId)) {
            repository.saveAndFlush(new QuestionVote(roomId, questionId, voterId));
        }
        return count(roomId, questionId);
    }

    @DeleteMapping("/{voterId}")
    @Transactional
    public VoteCount unvote(@PathVariable String roomId, @PathVariable String questionId,
                            @PathVariable String voterId) {
        validate(roomId, questionId);
        IdValidator.validId(voterId, "voterId");
        repository.deleteByRoomIdAndQuestionIdAndVoterId(roomId, questionId, voterId);
        return count(roomId, questionId);
    }

    @GetMapping("/count")
    public VoteCount count(@PathVariable String roomId, @PathVariable String questionId) {
        validate(roomId, questionId);
        return new VoteCount(roomId, questionId, repository.countByRoomIdAndQuestionId(roomId, questionId));
    }

    private static void validate(String roomId, String questionId) {
        IdValidator.validId(roomId, "roomId");
        IdValidator.validId(questionId, "questionId");
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> concurrentDuplicateVote() {
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .body(Map.of("error", "vote was submitted concurrently"));
    }

    public record VoteCount(String roomId, String questionId, long count) {}
}
