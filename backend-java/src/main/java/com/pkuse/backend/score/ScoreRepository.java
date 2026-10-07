package com.pkuse.backend.score;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ScoreRepository extends JpaRepository<ScoreRecord, Long> {
    boolean existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        String courseId, String roomId, String questionId, String answerId);
    List<ScoreRecord> findByCourseIdOrderByIdAsc(String courseId);
}
