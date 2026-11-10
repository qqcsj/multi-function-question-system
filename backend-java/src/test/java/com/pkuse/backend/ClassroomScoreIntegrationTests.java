package com.pkuse.backend;

import com.pkuse.backend.classroom.ClassroomAnswer;
import com.pkuse.backend.classroom.ClassroomRoom;
import com.pkuse.backend.classroom.ClassroomQuestion;
import com.pkuse.backend.classroom.ClassroomService;
import com.pkuse.backend.classroom.CourseClass;
import com.pkuse.backend.score.ScoreService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@Transactional
class ClassroomScoreIntegrationTests {
    @Autowired private ClassroomService classroom;
    @Autowired private ScoreService scores;

    @Test
    void savedAnswersEarnSemesterPointsAcrossRoomsAndIncludeZeroPointStudents() {
        CourseClass course = classroom.createCourse("软件工程", "2026-fall", "admin");
        ClassroomRoom firstRoom = classroom.createRoom(course.getId(), "admin");
        assertTrue(classroom.teacherCourses("admin").stream().anyMatch(c -> c.getId().equals(course.getId())));
        assertEquals(1, classroom.courseRooms(course.getId(), "admin").size());
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> classroom.courseRooms(course.getId(), "other-teacher"))
            .getStatusCode().value());
        classroom.joinRoom(firstRoom.getCode(), "student1");
        classroom.joinRoom(firstRoom.getCode(), "student2");
        ClassroomQuestion firstQuestion = classroom.createQuestion(firstRoom.getId(), "admin",
            "什么是可验证需求？", true, false);
        ClassroomAnswer firstAnswer = classroom.submitAnswer(firstQuestion.getId(), "student1",
            "需求必须有明确的验收条件");

        assertEquals(1, classroom.listAnswers(firstQuestion.getId(), "student1", false).size());
        assertEquals(0, classroom.listAnswers(firstQuestion.getId(), "student2", false).size());
        assertEquals("student1", classroom.listAnswers(firstQuestion.getId(), "admin", true)
            .getFirst().authorName());
        classroom.setVisibility(firstQuestion.getId(), "admin", true);
        assertTrue(classroom.listAnswers(firstQuestion.getId(), "student2", false)
            .getFirst().authorName().startsWith("匿名同学"));

        scores.awardAnswer(firstAnswer.getId(), 2, "admin");
        ClassroomRoom secondRoom = classroom.createRoom(course.getId(), "admin");
        classroom.joinRoom(secondRoom.getCode(), "student1");
        ClassroomQuestion secondQuestion = classroom.createQuestion(secondRoom.getId(), "admin",
            "给一个例子", false, false);
        ClassroomAnswer secondAnswer = classroom.submitAnswer(secondQuestion.getId(), "student1",
            "响应时间小于两秒");
        scores.awardAnswer(secondAnswer.getId(), 3, "admin");

        assertEquals(5, scores.courseTotals(course.getId(), "admin").get(0).totalPoints());
        assertEquals(0, scores.courseTotals(course.getId(), "admin").get(1).totalPoints());
        String csv = new String(scores.courseExportCsv(course.getId(), "admin"), StandardCharsets.UTF_8);
        assertTrue(csv.contains("student1,student1,5\r\n"));
        assertTrue(csv.contains("student2,student2,0\r\n"));
        assertEquals(2, scores.courseRecords(course.getId(), "admin").size());
    }

    @Test
    void duplicateAnswerAndUnauthorizedTeacherCannotChangeScore() {
        CourseClass course = classroom.createCourse("软件工程", "2026-fall", "admin");
        ClassroomRoom room = classroom.createRoom(course.getId(), "admin");
        classroom.joinRoom(room.getCode(), "student1");
        ClassroomQuestion question = classroom.createQuestion(room.getId(), "admin", "题目", true, false);
        ClassroomAnswer answer = classroom.submitAnswer(question.getId(), "student1", "回答");
        assertEquals(409, assertThrows(ResponseStatusException.class,
            () -> classroom.submitAnswer(question.getId(), "student1", "另一条回答"))
            .getStatusCode().value());
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> scores.awardAnswer(answer.getId(), 2, "other-teacher"))
            .getStatusCode().value());
        scores.awardAnswer(answer.getId(), 2, "admin");
        assertEquals(409, assertThrows(ResponseStatusException.class,
            () -> scores.awardAnswer(answer.getId(), 2, "admin"))
            .getStatusCode().value());
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> scores.courseTotals(course.getId(), "other-teacher"))
            .getStatusCode().value());
    }

    @Test
    void scoreReplacementIsAbsoluteAndStudentReportMatchesSemesterTotal() {
        CourseClass course = classroom.createCourse("软件工程", "2026-fall", "admin");
        ClassroomRoom room = classroom.createRoom(course.getId(), "admin");
        classroom.joinRoom(room.getCode(), "student1");
        ClassroomQuestion question = classroom.createQuestion(room.getId(), "admin", "第一题", false, true);
        ClassroomAnswer answer = classroom.submitAnswer(question.getId(), "student1", "答案");

        scores.setAnswerScore(answer.getId(), 3, "admin");
        scores.setAnswerScore(answer.getId(), 5, "admin");
        scores.setAnswerScore(answer.getId(), 5, "admin");

        ScoreService.StudentScoreReport own = scores.ownStudentReport(course.getId(), "student1");
        assertEquals(5, own.totalPoints());
        assertEquals(1, own.details().size());
        assertEquals(5, own.details().getFirst().points());
        assertEquals("第一题", own.details().getFirst().questionContent());
        assertEquals(own, scores.teacherStudentReport(course.getId(), "student1", "admin"));
        assertEquals(5, scores.courseTotals(course.getId(), "admin").getFirst().totalPoints());
        assertEquals(1, scores.courseRecords(course.getId(), "admin").size());
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> scores.ownStudentReport(course.getId(), "student2")).getStatusCode().value());
        assertEquals(403, assertThrows(ResponseStatusException.class,
            () -> scores.teacherStudentReport(course.getId(), "student1", "other-teacher"))
            .getStatusCode().value());
        assertEquals(400, assertThrows(ResponseStatusException.class,
            () -> scores.setAnswerScore(answer.getId(), 11, "admin")).getStatusCode().value());
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void concurrentScoreReplacementKeepsExactlyOneCurrentRecord() throws Exception {
        CourseClass course = classroom.createCourse("并发测试", "2026-fall", "admin");
        ClassroomRoom room = classroom.createRoom(course.getId(), "admin");
        classroom.joinRoom(room.getCode(), "student1");
        ClassroomQuestion question = classroom.createQuestion(room.getId(), "admin", "并发问题", false, true);
        ClassroomAnswer answer = classroom.submitAnswer(question.getId(), "student1", "回答");
        CountDownLatch start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> first = pool.submit(() -> {
                try { start.await(); } catch (InterruptedException error) { throw new RuntimeException(error); }
                scores.setAnswerScore(answer.getId(), 4, "admin");
            });
            Future<?> second = pool.submit(() -> {
                try { start.await(); } catch (InterruptedException error) { throw new RuntimeException(error); }
                scores.setAnswerScore(answer.getId(), 6, "admin");
            });
            start.countDown();
            first.get();
            second.get();
        }
        assertEquals(1, scores.courseRecords(course.getId(), "admin").size());
        int currentPoints = scores.courseRecords(course.getId(), "admin").getFirst().getPoints();
        assertTrue(currentPoints == 4 || currentPoints == 6);
        assertEquals(currentPoints, scores.courseTotals(course.getId(), "admin").getFirst().totalPoints());
    }
}
