package com.pkuse.backend.room;

import java.io.Serializable;
import java.util.Objects;

public class RoomMemberId implements Serializable {
  private Long roomId;
  private String username;

  public RoomMemberId() {}

  public RoomMemberId(Long roomId, String username) {
    this.roomId = roomId;
    this.username = username;
  }

  @Override
  public boolean equals(Object o) {
    if (this == o) {
      return true;
    }
    if (!(o instanceof RoomMemberId other)) {
      return false;
    }
    return Objects.equals(roomId, other.roomId) && Objects.equals(username, other.username);
  }

  @Override
  public int hashCode() {
    return Objects.hash(roomId, username);
  }
}
