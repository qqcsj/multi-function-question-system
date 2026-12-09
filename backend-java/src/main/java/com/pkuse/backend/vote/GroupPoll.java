package com.pkuse.backend.vote;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import lombok.Getter;

@Getter
@Entity
@Table(name = "group_polls")
public class GroupPoll {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false)
  private Long roomId;

  @Column(nullable = false, length = 500)
  private String question;

  @ElementCollection(fetch = FetchType.EAGER)
  @OrderColumn(name = "option_position")
  @CollectionTable(name = "group_poll_options", joinColumns = @JoinColumn(name = "poll_id"))
  @Column(name = "option_text", length = 200)
  private List<String> options = new ArrayList<>();

  private int maxChoices;
  private Instant closesAt;
  private boolean closed;

  protected GroupPoll() {}

  public GroupPoll(
      Long roomId, String question, List<String> options, int maxChoices, Instant closesAt) {
    this.roomId = roomId;
    this.question = question;
    this.options = new ArrayList<>(options);
    this.maxChoices = maxChoices;
    this.closesAt = closesAt;
  }

  public void close() {
    closed = true;
  }

  public void configure(String question, List<String> options, int maxChoices, Instant closesAt) {
    this.question = question;
    this.options = new ArrayList<>(options);
    this.maxChoices = maxChoices;
    this.closesAt = closesAt;
  }
}
