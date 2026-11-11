package com.pkuse.backend.classroom;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Column;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

@Entity
@Table(uniqueConstraints = @UniqueConstraint(name = "uk_question_student_answer",
    columnNames = {"question_id", "student_id"}))
public class ClassroomAnswer {
    @Id
    private String id;
    private String questionId;
    private String studentId;
    @Column(length = 500, nullable = false)
    private String content;
    private Instant createdAt;

    protected ClassroomAnswer() {}

    ClassroomAnswer(String id, String questionId, String studentId, String content) {
        this.id = id;
        this.questionId = questionId;
        this.studentId = studentId;
        this.content = content;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getQuestionId() { return questionId; }
    public String getStudentId() { return studentId; }
    public String getContent() { return content; }
    public Instant getCreatedAt() { return createdAt; }
}
