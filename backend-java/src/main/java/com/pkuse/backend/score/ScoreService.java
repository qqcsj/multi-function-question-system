package com.pkuse.backend.score;

import com.pkuse.backend.common.IdValidator;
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
