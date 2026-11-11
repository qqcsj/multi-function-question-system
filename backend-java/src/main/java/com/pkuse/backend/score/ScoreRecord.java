package com.pkuse.backend.score;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.Instant;

@Entity
@Table(
    name = "score_records",
    uniqueConstraints =
        @UniqueConstraint(
            name = "uk_course_score_answer",
            columnNames = {"course_id", "room_id", "question_id", "answer_id"}))
public class ScoreRecord {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  // One courseId identifies one course offering in one semester.
  @Column(name = "course_id", length = 64)
  private String courseId;

  @Column(name = "room_id", nullable = false, length = 64)
  private String roomId;

  @Column(name = "question_id", nullable = false, length = 64)
  private String questionId;

  @Column(name = "answer_id", nullable = false, length = 64)
  private String answerId;

  @Column(name = "student_id", nullable = false, length = 64)
  private String studentId;

  @Column(nullable = false)
  private int points;

  @Column(name = "awarded_at", nullable = false)
  private Instant awardedAt;

<<<<<<< HEAD
  @Column(name = "awarded_by", length = 64)
  private String awardedBy;

=======
<<<<<<< HEAD
    @Column(name = "awarded_by", length = 64)
    private String awardedBy;

    protected ScoreRecord() {}

    public ScoreRecord(String courseId, String roomId, String questionId, String answerId,
                       String studentId, int points) {
        this(courseId, roomId, questionId, answerId, studentId, points, null);
    }

    public ScoreRecord(String courseId, String roomId, String questionId, String answerId,
                       String studentId, int points, String awardedBy) {
        this.courseId = courseId;
        this.roomId = roomId;
        this.questionId = questionId;
        this.answerId = answerId;
        this.studentId = studentId;
        this.points = points;
        this.awardedAt = Instant.now();
        this.awardedBy = awardedBy;
    }

    public Long getId() { return id; }
    public String getCourseId() { return courseId; }
    public String getRoomId() { return roomId; }
    public String getQuestionId() { return questionId; }
    public String getAnswerId() { return answerId; }
    public String getStudentId() { return studentId; }
    public int getPoints() { return points; }
    public Instant getAwardedAt() { return awardedAt; }
    public String getAwardedBy() { return awardedBy; }

    public void replacePoints(int points, String teacherId) {
        this.points = points;
        this.awardedBy = teacherId;
        this.awardedAt = Instant.now();
    }
=======
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
  protected ScoreRecord() {}

  public ScoreRecord(
      String courseId,
      String roomId,
      String questionId,
      String answerId,
      String studentId,
      int points) {
    this(courseId, roomId, questionId, answerId, studentId, points, null);
  }

  public ScoreRecord(
      String courseId,
      String roomId,
      String questionId,
      String answerId,
      String studentId,
      int points,
      String awardedBy) {
    this.courseId = courseId;
    this.roomId = roomId;
    this.questionId = questionId;
    this.answerId = answerId;
    this.studentId = studentId;
    this.points = points;
    this.awardedAt = Instant.now();
    this.awardedBy = awardedBy;
  }

  public Long getId() {
    return id;
  }

  public String getCourseId() {
    return courseId;
  }

  public String getRoomId() {
    return roomId;
  }

  public String getQuestionId() {
    return questionId;
  }

  public String getAnswerId() {
    return answerId;
  }

  public String getStudentId() {
    return studentId;
  }

  public int getPoints() {
    return points;
  }

  public Instant getAwardedAt() {
    return awardedAt;
  }
<<<<<<< HEAD

  public String getAwardedBy() {
    return awardedBy;
  }
=======
>>>>>>> 088ce796a0298016b164c76b97093d70685b2e77
>>>>>>> 6bc054558c0823c5aa7e5094b9053560b09b8b1f
}
