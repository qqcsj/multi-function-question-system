package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
<<<<<<< HEAD
=======
<<<<<<< HEAD
import com.pkuse.backend.classroom.ClassroomService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

=======
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ScoreService {
<<<<<<< HEAD
=======
<<<<<<< HEAD
    private final ScoreRepository repository;
    private final ClassroomService classroom;

    public ScoreService(ScoreRepository repository, ClassroomService classroom) {
        this.repository = repository;
        this.classroom = classroom;
    }

    public ScoreRecord awardAnswer(String answerId, Integer points, String teacherId) {
        if (points == null || points < 1 || points > 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "points must be between 1 and 10");
        }
        ClassroomService.AnswerContext answer = classroom.answerContext(answerId, teacherId);
        if (repository.existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
                answer.courseId(), answer.roomId(), answer.questionId(), answer.answerId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "answer has already been scored");
        }
        return repository.saveAndFlush(new ScoreRecord(answer.courseId(), answer.roomId(),
            answer.questionId(), answer.answerId(), answer.studentId(), points, teacherId));
    }

    @Transactional
    public ScoreRecord setAnswerScore(String answerId, Integer points, String teacherId) {
        if (points == null || points < 1 || points > 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "points must be between 1 and 10");
        }
        // Serialize competing updates for one answer before checking its score row.
        ClassroomService.AnswerContext answer = classroom.answerContextForScoring(answerId, teacherId);
        ScoreRecord record = repository.findByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
                answer.courseId(), answer.roomId(), answer.questionId(), answer.answerId())
            .orElse(null);
        if (record == null) {
            return repository.saveAndFlush(new ScoreRecord(answer.courseId(), answer.roomId(),
                answer.questionId(), answer.answerId(), answer.studentId(), points, teacherId));
        }
        if (record.getPoints() != points) {
            record.replacePoints(points, teacherId);
        }
        return record;
    }

    public StudentScoreReport teacherStudentReport(String courseId, String studentId, String teacherId) {
        classroom.ownCourse(courseId, teacherId);
        if (!classroom.courseStudents(courseId, teacherId).contains(studentId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "student not in course");
        }
        return report(courseId, studentId);
    }

    public StudentScoreReport ownStudentReport(String courseId, String studentId) {
        classroom.requireCourseStudent(courseId, studentId);
        return report(courseId, studentId);
    }

    private StudentScoreReport report(String courseId, String studentId) {
        List<QuestionScore> details = records(courseId).stream()
            .filter(record -> record.getStudentId().equals(studentId))
            .map(record -> new QuestionScore(record.getRoomId(), record.getQuestionId(),
                classroom.questionContent(record.getQuestionId()), record.getAnswerId(),
                record.getPoints()))
            .toList();
        int totalPoints = details.stream().mapToInt(QuestionScore::points).sum();
        return new StudentScoreReport(studentId, totalPoints, details);
    }

    public List<ScoreRecord> courseRecords(String courseId, String teacherId) {
        classroom.ownCourse(courseId, teacherId);
        return records(courseId);
    }

    public List<StudentTotal> courseTotals(String courseId, String teacherId) {
        Map<String, Integer> totals = new TreeMap<>();
        classroom.courseStudents(courseId, teacherId).forEach(student -> totals.put(student, 0));
        for (ScoreRecord record : records(courseId)) {
            totals.merge(record.getStudentId(), record.getPoints(), Integer::sum);
        }
        List<StudentTotal> result = new ArrayList<>();
        totals.forEach((studentId, points) -> result.add(new StudentTotal(studentId, points)));
        return result;
    }

    public byte[] courseExportCsv(String courseId, String teacherId) {
        StringBuilder csv = new StringBuilder("\ufeffstudentId,studentName,totalPoints\r\n");
        for (StudentTotal total : courseTotals(courseId, teacherId)) {
            // The temporary login uses the username as display name. User A will supply profile names.
            csv.append(total.studentId()).append(',').append(total.studentId())
                .append(',').append(total.totalPoints()).append("\r\n");
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
=======
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
  private final ScoreRepository repository;

  public ScoreService(ScoreRepository repository) {
    this.repository = repository;
  }

  public ScoreRecord award(ScoreRequest request) {
    IdValidator.validId(request.courseId(), "courseId");
    IdValidator.validId(request.roomId(), "roomId");
    IdValidator.validId(request.questionId(), "questionId");
    IdValidator.validId(request.answerId(), "answerId");
    IdValidator.validId(request.studentId(), "studentId");
    if (request.points() == null || request.points() < 1 || request.points() > 10) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "points must be between 1 and 10");
<<<<<<< HEAD
=======
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
    }
    if (repository.existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
        request.courseId(), request.roomId(), request.questionId(), request.answerId())) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "answer has already been scored");
    }
    return repository.saveAndFlush(
        new ScoreRecord(
            request.courseId(),
            request.roomId(),
            request.questionId(),
            request.answerId(),
            request.studentId(),
            request.points()));
  }

  public List<ScoreRecord> records(String courseId) {
    IdValidator.validId(courseId, "courseId");
    return repository.findByCourseIdOrderByIdAsc(courseId);
  }

  public List<StudentTotal> totals(String courseId) {
    Map<String, Integer> totals = new TreeMap<>();
    for (ScoreRecord record : records(courseId)) {
      totals.merge(record.getStudentId(), record.getPoints(), Integer::sum);
    }
    List<StudentTotal> result = new ArrayList<>();
    totals.forEach((studentId, points) -> result.add(new StudentTotal(studentId, points)));
    return result;
  }

  public byte[] exportCsv(String courseId) {
    StringBuilder csv = new StringBuilder("\ufeffstudentId,totalPoints\r\n");
    for (StudentTotal total : totals(courseId)) {
      csv.append(total.studentId()).append(',').append(total.totalPoints()).append("\r\n");
    }
    return csv.toString().getBytes(StandardCharsets.UTF_8);
  }

  public record ScoreRequest(
      String courseId,
      String roomId,
      String questionId,
      String answerId,
      String studentId,
      Integer points) {}

<<<<<<< HEAD
    public record ScoreRequest(String courseId, String roomId, String questionId, String answerId,
                               String studentId, Integer points) {}

    public record StudentTotal(String studentId, int totalPoints) {}
    public record QuestionScore(String roomId, String questionId, String questionContent,
                                String answerId, int points) {}
    public record StudentScoreReport(String studentId, int totalPoints,
                                     List<QuestionScore> details) {}
=======
  public record StudentTotal(String studentId, int totalPoints) {}
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
}
