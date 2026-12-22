package com.pkuse.backend.ai;

import com.pkuse.backend.common.RoomAccess;
import com.pkuse.backend.room.Room;
import org.springframework.stereotype.Service;

@Service
public class AiRoomScope {
  private final RoomAccess access;

  public AiRoomScope(RoomAccess access) {
    this.access = access;
  }

  public Room member(Long id, String username) {
    return access.member(id, username);
  }

  public Room owner(Long id, String username) {
    return access.owner(id, username);
  }

  // Room IDs are database identities, never scope strings supplied by the browser.
  public static String id(Room room) {
    return "room:" + room.getId();
  }

  public static String mode(Room room) {
    return switch (room.getModeCode()) {
      case 0 -> "classroom";
      case 1 -> "lecture";
      default -> "discussion";
    };
  }
}
