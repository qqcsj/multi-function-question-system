package com.pkuse.backend.score;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ScoreRepository extends JpaRepository<ScoreRecord, Long> {
    boolean existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        String courseId, String roomId, String questionId, String answerId);
    List<ScoreRecord> findByCourseIdOrderByIdAsc(String courseId);
    Optional<ScoreRecord> findByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        String courseId, String roomId, String questionId, String answerId);
}
