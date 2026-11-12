package com.pkuse.backend.vote;

import org.springframework.data.jpa.repository.JpaRepository;

public interface QuestionVoteRepository extends JpaRepository<QuestionVote, Long> {
  boolean existsByQuestionIdAndVoterId(Long questionId, String voterId);

  long countByQuestionId(Long questionId);

  long deleteByQuestionIdAndVoterId(Long questionId, String voterId);
}
