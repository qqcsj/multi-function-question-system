package com.pkuse.backend.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import lombok.Getter;

@Getter
@Entity
@Table(name = "room_members")
@IdClass(RoomMemberId.class)
public class RoomMember {
  @Id
  @Column(name = "room_id", nullable = false)
  private Long roomId;

  @Id
  @Column(nullable = false, length = 64)
  private String username;

  protected RoomMember() {}

  public RoomMember(Long roomId, String username) {
    this.roomId = roomId;
    this.username = username;
  }
}
