package com.pkuse.backend.ai;

import com.pkuse.backend.classroom.ClassroomService;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/ai/v1")
public class AiController {
    private final AiServiceClient client;
    private final ClassroomService classroom;
    private final ObjectMapper mapper = new ObjectMapper();

    public AiController(AiServiceClient client, ClassroomService classroom) {
        this.client = client;
        this.classroom = classroom;
    }

    @GetMapping("/health")
    public ResponseEntity<String> health() {
        return client.get("api/v1/health");
    }

    @PostMapping("/sensitive/check")
    public ResponseEntity<String> checkSensitive(@RequestBody byte[] json) {
        return client.post("api/v1/sensitive/check", json);
    }

    @PostMapping("/viewpoints/summarize")
    public ResponseEntity<String> summarizeViewpoints(@RequestBody byte[] json) {
        return client.post("api/v1/viewpoints/summarize", json);
    }

    @PostMapping("/questions/merge")
    public ResponseEntity<String> mergeQuestions(@RequestBody byte[] json) {
        return client.post("api/v1/questions/merge", json);
    }

    @PostMapping("/wordcloud/extract")
    public ResponseEntity<String> extractWordcloud(@RequestBody byte[] json) {
        return client.post("api/v1/wordcloud/extract", json);
    }

    @PostMapping("/questions/{questionId}/keywords")
    public ResponseEntity<String> questionKeywords(@PathVariable String questionId,
                                                    Authentication auth) {
        var data = classroom.questionAiData(questionId, auth.getName(), isTeacher(auth));
        requireSize(data.answers(), 1, 500, "no answers for this question");
        return client.post("api/v1/wordcloud/extract",
            mapper.writeValueAsBytes(Map.of("texts", data.answers(), "top_n", 24)));
    }

    @PostMapping("/questions/{questionId}/viewpoints")
    public ResponseEntity<String> questionViewpoints(@PathVariable String questionId,
                                                      Authentication auth) {
        requireTeacher(auth);
        var data = classroom.questionAiData(questionId, auth.getName(), true);
        requireSize(data.answers(), 1, 100, "no answers for this question");
        return client.post("api/v1/viewpoints/summarize",
            mapper.writeValueAsBytes(Map.of("question", data.question(), "answers", data.answers())));
    }

    @PostMapping("/rooms/{roomId}/questions/merge")
    public ResponseEntity<String> roomQuestions(@PathVariable String roomId, Authentication auth) {
        requireTeacher(auth);
        var questions = classroom.roomQuestionTexts(roomId, auth.getName());
        requireSize(questions, 2, 100, "at least two questions required");
        return client.post("api/v1/questions/merge",
            mapper.writeValueAsBytes(Map.of("questions", questions)));
    }

    private static void requireSize(List<String> items, int min, int max, String message) {
        if (items.size() < min) throw new ResponseStatusException(HttpStatus.CONFLICT, message);
        if (items.size() > max) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
            "too many items for AI service");
    }

    private static boolean isTeacher(Authentication auth) {
        return auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_TEACHER"));
    }

    private static void requireTeacher(Authentication auth) {
        if (!isTeacher(auth)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "teacher required");
    }
}
