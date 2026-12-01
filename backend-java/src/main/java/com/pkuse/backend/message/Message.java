package com.pkuse.backend.message;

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
@Table(name = "messages")
public class Message {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(name = "room_id", nullable = false)
  private Long roomId;

  @Column(nullable = false, length = 64)
  private String username;

  @Column(name = "type_code", nullable = false)
  private int typeCode;

  @Column(nullable = false, length = 500)
  private String content;

  @Column(name = "reply_to_id")
  private Long replyToId;

  @Column(name = "created_at", nullable = false)
  private Instant createdAt;

  private Instant archivedAt;

  public void archive(Instant at) {
    this.archivedAt = at;
  }

  protected Message() {}

  public Message(Long roomId, String username, MessageType type, String content, Long replyToId) {
    this.roomId = roomId;
    this.username = username;
    this.typeCode = type.getCode();
    this.content = content;
    this.replyToId = replyToId;
    this.createdAt = Instant.now();
  }
}
