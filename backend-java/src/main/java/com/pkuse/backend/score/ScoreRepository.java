package com.pkuse.backend.score;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

<<<<<<< HEAD
import java.util.List;
import java.util.Optional;

public interface ScoreRepository extends JpaRepository<ScoreRecord, Long> {
    boolean existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        String courseId, String roomId, String questionId, String answerId);
    List<ScoreRecord> findByCourseIdOrderByIdAsc(String courseId);
    Optional<ScoreRecord> findByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        String courseId, String roomId, String questionId, String answerId);
=======
public interface ScoreRepository extends JpaRepository<ScoreRecord, Long> {
  boolean existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
      String courseId, String roomId, String questionId, String answerId);

  List<ScoreRecord> findByCourseIdOrderByIdAsc(String courseId);
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
}
