package com.pkuse.backend.classroom;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class ClassroomService {
    private final CourseClassRepository courses;
    private final ClassroomRoomRepository rooms;
    private final ClassroomQuestionRepository questions;
    private final ClassroomAnswerRepository answers;
    private final RoomMemberRepository members;

    ClassroomService(CourseClassRepository courses, ClassroomRoomRepository rooms,
                     ClassroomQuestionRepository questions, ClassroomAnswerRepository answers,
                     RoomMemberRepository members) {
        this.courses = courses;
        this.rooms = rooms;
        this.questions = questions;
        this.answers = answers;
        this.members = members;
    }

    public CourseClass createCourse(String name, String term, String teacherId) {
        requireText(name, "name", 100);
        requireText(term, "term", 40);
        return courses.save(new CourseClass(id(), name.trim(), term.trim(), teacherId));
    }

    public List<CourseClass> teacherCourses(String teacherId) {
        return courses.findByTeacherIdOrderByTermDescNameAsc(teacherId);
    }

    public List<ClassroomRoom> courseRooms(String courseId, String teacherId) {
        ownCourse(courseId, teacherId);
        return rooms.findByCourseIdOrderByCodeAsc(courseId);
    }

    public ClassroomRoom createRoom(String courseId, String teacherId) {
        ownCourse(courseId, teacherId);
        for (int attempt = 0; attempt < 20; attempt++) {
            String code = String.format("%06d", ThreadLocalRandom.current().nextInt(1_000_000));
            if (!rooms.existsByCode(code)) {
                return rooms.saveAndFlush(new ClassroomRoom(id(), courseId, code));
            }
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "could not allocate room code");
    }

    @Transactional
    public ClassroomRoom joinRoom(String code, String studentId) {
        if (code == null || !code.matches("[0-9]{6}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "room code must have six digits");
        }
        ClassroomRoom room = rooms.findByCode(code)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
        if (!room.isOpen()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "room is closed");
        }
        if (!members.existsByRoomIdAndStudentId(room.getId(), studentId)) {
            members.saveAndFlush(new RoomMember(room.getId(), room.getCourseId(), studentId));
        }
        return room;
    }

    public ClassroomRoom room(String roomId, String actor, boolean teacher) {
        ClassroomRoom room = findRoom(roomId);
        requireRoomAccess(room, actor, teacher);
        return room;
    }

    @Transactional
    public ClassroomRoom closeRoom(String roomId, String teacherId) {
        ClassroomRoom room = ownedRoom(roomId, teacherId);
        room.close();
        questions.findFirstByRoomIdOrderByCreatedAtDesc(roomId)
            .filter(ClassroomQuestion::isOpen).ifPresent(ClassroomQuestion::close);
        return room;
    }

    public ClassroomQuestion createQuestion(String roomId, String teacherId, String content,
                                             boolean anonymous, boolean visible) {
        ClassroomRoom room = ownedRoom(roomId, teacherId);
        if (!room.isOpen()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "room is closed");
        }
        if (questions.existsByRoomIdAndOpenTrue(roomId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "current question is still open");
        }
        requireText(content, "content", 500);
        return questions.save(new ClassroomQuestion(id(), roomId, content.trim(), anonymous, visible));
    }

    public ClassroomQuestion currentQuestion(String roomId, String actor, boolean teacher) {
        room(roomId, actor, teacher);
        return questions.findFirstByRoomIdOrderByCreatedAtDesc(roomId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "no question in room"));
    }

    @Transactional
    public ClassroomQuestion closeQuestion(String questionId, String teacherId) {
        ClassroomQuestion question = findQuestion(questionId);
        ownedRoom(question.getRoomId(), teacherId);
        question.close();
        return question;
    }

    @Transactional
    public ClassroomQuestion setVisibility(String questionId, String teacherId, boolean visible) {
        ClassroomQuestion question = findQuestion(questionId);
        ownedRoom(question.getRoomId(), teacherId);
        question.setVisibleToStudents(visible);
        return question;
    }

    public ClassroomAnswer submitAnswer(String questionId, String studentId, String content) {
        ClassroomQuestion question = findQuestion(questionId);
        ClassroomRoom room = findRoom(question.getRoomId());
        requireRoomAccess(room, studentId, false);
        if (!room.isOpen() || !question.isOpen()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "answering is closed");
        }
        requireText(content, "content", 500);
        if (answers.existsByQuestionIdAndStudentId(questionId, studentId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "student already answered this question");
        }
        return answers.saveAndFlush(new ClassroomAnswer(id(), questionId, studentId, content.trim()));
    }

    public List<AnswerView> listAnswers(String questionId, String actor, boolean teacher) {
        ClassroomQuestion question = findQuestion(questionId);
        ClassroomRoom room = findRoom(question.getRoomId());
        requireRoomAccess(room, actor, teacher);
        List<ClassroomAnswer> all = answers.findByQuestionIdOrderByCreatedAtAsc(questionId);
        List<AnswerView> result = new ArrayList<>();
        for (int i = 0; i < all.size(); i++) {
            ClassroomAnswer answer = all.get(i);
            boolean own = answer.getStudentId().equals(actor);
            if (teacher || own || question.isVisibleToStudents()) {
                String name = teacher ? answer.getStudentId() : own ? "我"
                    : question.isAnonymousToStudents() ? String.format("匿名同学 %02d", i + 1)
                    : answer.getStudentId();
                result.add(new AnswerView(answer.getId(), answer.getContent(), name, own,
                    answer.getCreatedAt()));
            }
        }
        return result;
    }

    public AnswerContext answerContext(String answerId, String teacherId) {
        ClassroomAnswer answer = answers.findById(answerId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "answer not found"));
        return answerContext(answer, teacherId);
    }

    public AnswerContext answerContextForScoring(String answerId, String teacherId) {
        ClassroomAnswer answer = answers.findByIdForScoring(answerId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "answer not found"));
        return answerContext(answer, teacherId);
    }

    private AnswerContext answerContext(ClassroomAnswer answer, String teacherId) {
        ClassroomQuestion question = findQuestion(answer.getQuestionId());
        ClassroomRoom room = ownedRoom(question.getRoomId(), teacherId);
        return new AnswerContext(room.getCourseId(), room.getId(), question.getId(),
            answer.getId(), answer.getStudentId());
    }

    public CourseClass ownCourse(String courseId, String teacherId) {
        CourseClass course = courses.findById(courseId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "course not found"));
        if (!course.getTeacherId().equals(teacherId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not this course's teacher");
        }
        return course;
    }

    public Set<String> courseStudents(String courseId, String teacherId) {
        ownCourse(courseId, teacherId);
        Set<String> students = new LinkedHashSet<>();
        members.findByCourseId(courseId).forEach(member -> students.add(member.getStudentId()));
        return students;
    }

    public void requireCourseStudent(String courseId, String studentId) {
        if (!courses.existsById(courseId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "course not found");
        }
        if (!members.existsByCourseIdAndStudentId(courseId, studentId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not a course member");
        }
    }

    public String questionContent(String questionId) {
        return findQuestion(questionId).getContent();
    }

    private ClassroomRoom ownedRoom(String roomId, String teacherId) {
        ClassroomRoom room = findRoom(roomId);
        ownCourse(room.getCourseId(), teacherId);
        return room;
    }

    private void requireRoomAccess(ClassroomRoom room, String actor, boolean teacher) {
        if (teacher) {
            ownCourse(room.getCourseId(), actor);
        } else if (!members.existsByRoomIdAndStudentId(room.getId(), actor)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not a room member");
        }
    }

    private ClassroomRoom findRoom(String roomId) {
        return rooms.findById(roomId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    }

    private ClassroomQuestion findQuestion(String questionId) {
        return questions.findById(questionId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "question not found"));
    }

    private static void requireText(String text, String field, int maxLength) {
        if (text == null || text.isBlank() || text.trim().length() > maxLength) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                field + " must contain 1-" + maxLength + " characters");
        }
    }

    private static String id() { return UUID.randomUUID().toString(); }

    public record AnswerContext(String courseId, String roomId, String questionId,
                                String answerId, String studentId) {}
    public record AnswerView(String id, String content, String authorName, boolean own,
                             Instant createdAt) {}
}
