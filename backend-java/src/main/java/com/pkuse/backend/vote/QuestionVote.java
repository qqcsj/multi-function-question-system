package com.pkuse.backend.vote;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(
    name = "question_votes",
    uniqueConstraints =
        @UniqueConstraint(name = "uk_question_voter", columnNames = {"question_id", "voter_id"}))
public class QuestionVote {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "question_id", nullable = false)
  private Long questionId;

  @Column(name = "voter_id", nullable = false, length = 64)
  private String voterId;

  protected QuestionVote() {}

  public QuestionVote(Long questionId, String voterId) {
    this.questionId = questionId;
    this.voterId = voterId;
  }

  public Long getId() {
    return id;
  }

  public Long getQuestionId() {
    return questionId;
  }

  public String getVoterId() {
    return voterId;
  }
}
