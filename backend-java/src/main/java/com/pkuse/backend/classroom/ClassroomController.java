package com.pkuse.backend.classroom;

import com.pkuse.backend.ai.AnswerModerationService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class ClassroomController {
    private final ClassroomService service;
    private final AnswerModerationService moderation;

    ClassroomController(ClassroomService service, AnswerModerationService moderation) {
        this.service = service;
        this.moderation = moderation;
    }

    @GetMapping("/me")
    public Me me(Authentication auth) {
        return new Me(auth.getName(), isTeacher(auth) ? "TEACHER" : isStudent(auth) ? "STUDENT" : "OTHER");
    }

    @PostMapping("/courses")
    public ResponseEntity<CourseClass> createCourse(@RequestBody CreateCourse request,
                                                     Authentication auth) {
        requireTeacher(auth);
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(service.createCourse(request.name(), request.term(), auth.getName()));
    }

    @GetMapping("/courses")
    public List<CourseClass> courses(Authentication auth) {
        requireTeacher(auth);
        return service.teacherCourses(auth.getName());
    }

    @GetMapping("/courses/{courseId}/rooms")
    public List<ClassroomRoom> rooms(@PathVariable String courseId, Authentication auth) {
        requireTeacher(auth);
        return service.courseRooms(courseId, auth.getName());
    }

    @PostMapping("/courses/{courseId}/rooms")
    public ResponseEntity<ClassroomRoom> createRoom(@PathVariable String courseId,
                                                    @RequestBody(required = false) CreateRoom request,
                                                    Authentication auth) {
        requireTeacher(auth);
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(service.createRoom(courseId, auth.getName(),
                request == null || request.mode() == null ? "ANSWER" : request.mode()));
    }

    @PostMapping("/rooms/join")
    public ClassroomRoom join(@RequestBody JoinRoom request, Authentication auth) {
        requireStudent(auth);
        return service.joinRoom(request.code(), auth.getName());
    }

    @GetMapping("/rooms/{roomId}")
    public ClassroomRoom room(@PathVariable String roomId, Authentication auth) {
        return service.room(roomId, auth.getName(), isTeacher(auth));
    }

    @PostMapping("/rooms/{roomId}/audience-questions")
    public ResponseEntity<?> submitAudienceQuestion(@PathVariable String roomId,
            @RequestBody SubmitAnswer request, Authentication auth) {
        requireStudent(auth);
        service.validateAudienceQuestion(roomId, auth.getName(), request.content());
        var result = moderation.check(request.content().trim());
        if (result.blocked()) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                .body(Map.of("error", "sensitive_content", "matched", result.matched()));
        }
        return ResponseEntity.status(HttpStatus.CREATED)
            .header("X-AI-Moderation", result.unavailable() ? "unavailable" : "checked")
            .body(service.submitAudienceQuestion(roomId, auth.getName(), request.content()));
    }

    @GetMapping("/rooms/{roomId}/audience-questions")
    public List<ClassroomService.AudienceQuestionView> audienceQuestions(@PathVariable String roomId,
                                                                           Authentication auth) {
        return service.listAudienceQuestions(roomId, auth.getName(), isTeacher(auth));
    }

    @PatchMapping("/rooms/{roomId}/close")
    public ClassroomRoom closeRoom(@PathVariable String roomId, Authentication auth) {
        requireTeacher(auth);
        return service.closeRoom(roomId, auth.getName());
    }

    @PostMapping("/rooms/{roomId}/questions")
    public ResponseEntity<ClassroomQuestion> createQuestion(@PathVariable String roomId,
            @RequestBody CreateQuestion request, Authentication auth) {
        requireTeacher(auth);
        return ResponseEntity.status(HttpStatus.CREATED).body(service.createQuestion(roomId,
            auth.getName(), request.content(), request.anonymousToStudents(),
            request.visibleToStudents()));
    }

    @GetMapping("/rooms/{roomId}/questions/current")
    public ClassroomQuestion currentQuestion(@PathVariable String roomId, Authentication auth) {
        return service.currentQuestion(roomId, auth.getName(), isTeacher(auth));
    }

    @PatchMapping("/questions/{questionId}/answering")
    public ClassroomQuestion closeQuestion(@PathVariable String questionId,
            @RequestBody Answering request, Authentication auth) {
        requireTeacher(auth);
        if (request.open()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "reopening is not supported yet");
        }
        return service.closeQuestion(questionId, auth.getName());
    }

    @PatchMapping("/questions/{questionId}/visibility")
    public ClassroomQuestion visibility(@PathVariable String questionId,
            @RequestBody Visibility request, Authentication auth) {
        requireTeacher(auth);
        return service.setVisibility(questionId, auth.getName(), request.visibleToStudents());
    }

    @PostMapping("/questions/{questionId}/answers")
    public ResponseEntity<?> submitAnswer(@PathVariable String questionId,
            @RequestBody SubmitAnswer request, Authentication auth) {
        requireStudent(auth);
        service.validateAnswerSubmission(questionId, auth.getName(), request.content());
        var result = moderation.check(request.content().trim());
        if (result.blocked()) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                .body(Map.of("error", "sensitive_content", "matched", result.matched()));
        }
        return ResponseEntity.status(HttpStatus.CREATED)
            .header("X-AI-Moderation", result.unavailable() ? "unavailable" : "checked")
            .body(service.submitAnswer(questionId, auth.getName(), request.content()));
    }

    @GetMapping("/questions/{questionId}/answers")
    public List<ClassroomService.AnswerView> answers(@PathVariable String questionId,
                                                      Authentication auth) {
        return service.listAnswers(questionId, auth.getName(), isTeacher(auth));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<String> concurrentDuplicate() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body("duplicate room member or answer");
    }

    private static boolean isTeacher(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_TEACHER"));
    }

    private static boolean isStudent(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_STUDENT"));
    }

    private static void requireTeacher(Authentication auth) {
        if (!isTeacher(auth)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "teacher required");
    }

    private static void requireStudent(Authentication auth) {
        if (!isStudent(auth)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "student required");
    }

    public record Me(String userId, String role) {}
    public record CreateCourse(String name, String term) {}
    public record CreateRoom(String mode) {}
    public record JoinRoom(String code) {}
    public record CreateQuestion(String content, boolean anonymousToStudents,
                                 boolean visibleToStudents) {}
    public record Answering(boolean open) {}
    public record Visibility(boolean visibleToStudents) {}
    public record SubmitAnswer(String content) {}
}
