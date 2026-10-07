package com.pkuse.backend.vote;

import org.springframework.data.jpa.repository.JpaRepository;

public interface QuestionVoteRepository extends JpaRepository<QuestionVote, Long> {
    boolean existsByRoomIdAndQuestionIdAndVoterId(String roomId, String questionId, String voterId);
    long countByRoomIdAndQuestionId(String roomId, String questionId);
    long deleteByRoomIdAndQuestionIdAndVoterId(String roomId, String questionId, String voterId);
}
