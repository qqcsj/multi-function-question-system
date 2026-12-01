package com.pkuse.backend.vote;

import jakarta.persistence.*;
import java.util.*;
import lombok.Getter;

@Getter
@Entity
@Table(
    name = "poll_ballots",
    uniqueConstraints = @UniqueConstraint(columnNames = {"poll_id", "username"}))
public class PollBallot {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "poll_id", nullable = false)
  private Long pollId;

  @Column(nullable = false)
  private String username;

  @ElementCollection(fetch = FetchType.EAGER)
  @CollectionTable(name = "poll_ballot_choices", joinColumns = @JoinColumn(name = "ballot_id"))
  @Column(name = "option_index")
  private Set<Integer> choices = new HashSet<>();

  protected PollBallot() {}

  public PollBallot(Long pollId, String username) {
    this.pollId = pollId;
    this.username = username;
  }

  public void select(Set<Integer> choices) {
    this.choices = new HashSet<>(choices);
  }
}
