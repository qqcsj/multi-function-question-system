package com.pkuse.backend.classroom;

import org.springframework.data.jpa.repository.JpaRepository;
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
    boolean existsByRoomIdAndOpenTrue(String roomId);
}

interface ClassroomAnswerRepository extends JpaRepository<ClassroomAnswer, String> {
    boolean existsByQuestionIdAndStudentId(String questionId, String studentId);
    List<ClassroomAnswer> findByQuestionIdOrderByCreatedAtAsc(String questionId);
}

interface RoomMemberRepository extends JpaRepository<RoomMember, Long> {
    boolean existsByRoomIdAndStudentId(String roomId, String studentId);
    List<RoomMember> findByCourseId(String courseId);
}
