package com.pkuse.backend.score;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScoreRepository extends JpaRepository<ScoreRecord, Long> {
  boolean existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
      String courseId, String roomId, String questionId, String answerId);

  List<ScoreRecord> findByCourseIdOrderByIdAsc(String courseId);
}
