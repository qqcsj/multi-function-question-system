package com.pkuse.backend;

import com.pkuse.backend.score.ScoreRecord;
import com.pkuse.backend.score.ScoreService;
import com.pkuse.backend.vote.QuestionVote;
import com.pkuse.backend.vote.QuestionVoteRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@TestPropertySource(properties = "spring.datasource.url=jdbc:h2:mem:backend_b_test;DB_CLOSE_DELAY=-1")
@Transactional
class BackendBIntegrationTests {
    @Autowired private ScoreService scores;
    @Autowired private QuestionVoteRepository votes;

    @Test
    void scoringPersistsAndExportsTotals() {
        String course = "course-test-score";
        ScoreRecord first = scores.award(new ScoreService.ScoreRequest(
            course, "room-1", "q1", "answer-1", "student-1", 3));
        scores.award(new ScoreService.ScoreRequest(
            course, "room-2", "q2", "answer-2", "student-1", 2));
        scores.award(new ScoreService.ScoreRequest(
            course, "room-3", "q1", "answer-3", "student-2", 4));
        scores.award(new ScoreService.ScoreRequest(
            "other-course", "room-1", "q1", "answer-1", "student-1", 7));

        assertEquals("answer-1", first.getAnswerId());
        assertEquals(3, scores.records(course).size());
        assertEquals(5, scores.totals(course).get(0).totalPoints());
        assertEquals(4, scores.totals(course).get(1).totalPoints());
        String csv = new String(scores.exportCsv(course), StandardCharsets.UTF_8);
        assertTrue(csv.contains("student-1,5\r\n"));
    }

    @Test
    void repeatedAnswerCannotReceivePointsTwice() {
        String room = "room-test-duplicate";
        ScoreService.ScoreRequest request = new ScoreService.ScoreRequest(
            "course-duplicate", room, "q1", "answer-1", "student-1", 3);
        scores.award(request);
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
            () -> scores.award(request));
        assertEquals(409, error.getStatusCode().value());
    }

    @Test
    void oneVoterCountsOnlyOncePerQuestion() {
        String room = "room-test-vote";
        votes.saveAndFlush(new QuestionVote(room, "q1", "student-1"));
        votes.saveAndFlush(new QuestionVote(room, "q1", "student-2"));
        assertEquals(2, votes.countByRoomIdAndQuestionId(room, "q1"));
        assertEquals(1, votes.deleteByRoomIdAndQuestionIdAndVoterId(room, "q1", "student-1"));
        assertEquals(1, votes.countByRoomIdAndQuestionId(room, "q1"));
    }
}
