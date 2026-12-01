package com.pkuse.backend.common;

import com.pkuse.backend.room.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RoomAccess {
  private final RoomRepository rooms;
  private final RoomMemberRepository members;

  public RoomAccess(RoomRepository rooms, RoomMemberRepository members) {
    this.rooms = rooms;
    this.members = members;
  }

  public Room member(Long id, String user) {
    Room room =
        rooms
            .findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    if (!room.getUsername().equals(user) && !members.existsByRoomIdAndUsername(id, user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "room membership required");
    return room;
  }

  public Room owner(Long id, String user) {
    Room room = member(id, user);
    if (!room.getUsername().equals(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "room owner required");
    return room;
  }

  public void active(Room room) {
    if (room.getStateCode() != 1
        || (room.getEndAt() != null && !room.getEndAt().isAfter(java.time.Instant.now())))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "room is not active");
  }
}
