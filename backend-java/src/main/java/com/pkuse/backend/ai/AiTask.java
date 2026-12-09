package com.pkuse.backend.ai;

import jakarta.persistence.*;
import java.time.Instant;
import lombok.Getter;

@Getter
@Entity
@Table(name = "ai_tasks")
public class AiTask {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false)
  private Long roomId;

  @Column(nullable = false)
  private String username;

  @Column(nullable = false)
  private String action;

  @Lob
  @Column(nullable = false)
  private String requestBody;

  @Column(nullable = false)
  private String status = "PENDING";

  private int attempts;
  @Lob private String result;
  private String error;

  @ElementCollection(fetch = FetchType.EAGER)
  @CollectionTable(name = "ai_task_failures", joinColumns = @JoinColumn(name = "task_id"))
  @OrderColumn(name = "failure_index")
  @Column(name = "failure", length = 300)
  private java.util.List<String> failures = new java.util.ArrayList<>();

  private Instant createdAt = Instant.now();
  private Instant updatedAt = Instant.now();

  protected AiTask() {}

  public AiTask(Long roomId, String username, String action, String body) {
    this.roomId = roomId;
    this.username = username;
    this.action = action;
    this.requestBody = body;
  }

  public void start() {
    status = "RUNNING";
    attempts++;
    updatedAt = Instant.now();
  }

  public void finish(String result, String error) {
    this.result = result;
    this.error = error;
    if (error != null) failures.add(Instant.now() + " " + error);
    status = error == null ? "SUCCEEDED" : "FAILED";
    updatedAt = Instant.now();
  }

  public void retry() {
    status = "PENDING";
    result = null;
    error = null;
    updatedAt = Instant.now();
  }
}
