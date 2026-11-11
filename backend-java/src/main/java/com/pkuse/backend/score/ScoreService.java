package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
import com.pkuse.backend.classroom.ClassroomService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

@Service
public class ScoreService {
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
    }

    public ScoreRecord award(ScoreRequest request) {
        IdValidator.validId(request.courseId(), "courseId");
        IdValidator.validId(request.roomId(), "roomId");
        IdValidator.validId(request.questionId(), "questionId");
        IdValidator.validId(request.answerId(), "answerId");
        IdValidator.validId(request.studentId(), "studentId");
        if (request.points() == null || request.points() < 1 || request.points() > 10) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "points must be between 1 and 10");
        }
        if (repository.existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
                request.courseId(), request.roomId(), request.questionId(), request.answerId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "answer has already been scored");
        }
        return repository.saveAndFlush(new ScoreRecord(
            request.courseId(), request.roomId(), request.questionId(), request.answerId(),
            request.studentId(), request.points()));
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

    public record ScoreRequest(String courseId, String roomId, String questionId, String answerId,
                               String studentId, Integer points) {}

    public record StudentTotal(String studentId, int totalPoints) {}
}
