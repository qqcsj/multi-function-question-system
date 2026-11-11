package com.pkuse.backend.room;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.Getter;

@Getter
@Entity
@Table(name = "rooms")
public class Room {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(unique = true, length = 6)
  private String code;

  @Column(name = "mode_code", nullable = false)
  private int modeCode;

  @Column(name = "state_code", nullable = false)
  private int stateCode;

  @Column(nullable = false, length = 64)
  private String username;

  @Column(nullable = false, length = 64)
  private String name;

  @Column(name = "course_id", length = 64)
  private String courseId;

  @Column(nullable = false)
  private boolean anonymous;

  @Column(nullable = false)
  private boolean discussion;

  @Column(nullable = false)
  private boolean visible;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  @Column(name = "end_at")
  private Instant endAt;

  protected Room() {}

  public Room(
      String name,
      String code,
      RoomMode mode,
      RoomState state,
      String username,
      boolean anonymous,
      boolean discussion,
      boolean visible,
      String courseId) {
    this.name = name;
    this.code = code;
    this.modeCode = mode.getCode();
    this.stateCode = state.getCode();
    this.username = username;
    this.anonymous = anonymous;
    this.discussion = discussion;
    this.visible = visible;
    this.courseId = courseId;
    this.createdAt = Instant.now();
  }

  @JsonIgnore
  public RoomMode getMode() {
    return RoomMode.getByCode(modeCode)
        .orElseThrow(() -> new IllegalStateException("unknown room mode code: " + modeCode));
  }

  @JsonIgnore
  public RoomState getState() {
    return RoomState.getByCode(stateCode).orElse(RoomState.ENDED);
  }

  public void setEndAt(Instant endAt) {
    this.endAt = endAt;
  }

  public void updateSettings(boolean anonymous, boolean discussion, boolean visible) {
    this.anonymous = anonymous;
    this.discussion = discussion;
    this.visible = visible;
  }

  public void changeState(RoomState state) {
    this.stateCode = state.getCode();
    if (state == RoomState.ENDED) {
      this.code = null;
    }
  }

  public void reopen(String newCode) {
    this.stateCode = RoomState.NOT_STARTED.getCode();
    this.code = newCode;
  }
}
