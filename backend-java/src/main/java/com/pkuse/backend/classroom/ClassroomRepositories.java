package com.pkuse.backend.classroom;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;

interface CourseClassRepository extends JpaRepository<CourseClass, String> {
    List<CourseClass> findByTeacherIdOrderByTermDescNameAsc(String teacherId);
}

interface ClassroomRoomRepository extends JpaRepository<ClassroomRoom, String> {
    Optional<ClassroomRoom> findByCode(String code);
    boolean existsByCode(String code);
    List<ClassroomRoom> findByCourseIdOrderByCodeAsc(String courseId);
}

interface ClassroomQuestionRepository extends JpaRepository<ClassroomQuestion, String> {
    Optional<ClassroomQuestion> findFirstByRoomIdOrderByCreatedAtDesc(String roomId);
    List<ClassroomQuestion> findByRoomIdOrderByCreatedAtAsc(String roomId);
    boolean existsByRoomIdAndOpenTrue(String roomId);
}

interface ClassroomAnswerRepository extends JpaRepository<ClassroomAnswer, String> {
    boolean existsByQuestionIdAndStudentId(String questionId, String studentId);
    List<ClassroomAnswer> findByQuestionIdOrderByCreatedAtAsc(String questionId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from ClassroomAnswer a where a.id = :id")
    Optional<ClassroomAnswer> findByIdForScoring(@Param("id") String id);
}

interface RoomAudienceQuestionRepository extends JpaRepository<RoomAudienceQuestion, String> {
    List<RoomAudienceQuestion> findByRoomIdOrderByCreatedAtAsc(String roomId);
}

interface RoomMemberRepository extends JpaRepository<RoomMember, Long> {
    boolean existsByRoomIdAndStudentId(String roomId, String studentId);
    boolean existsByCourseIdAndStudentId(String courseId, String studentId);
    List<RoomMember> findByCourseId(String courseId);
}
