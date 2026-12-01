package com.pkuse.backend.room;

import com.pkuse.backend.auth.Roles;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class RoomService {
  private final RoomRepository repository;
  private final long lifetimeHours;
  private final RoomMemberRepository roomMemberRepository;
  private final RoomConnectionRegistry roomConnectionRegistry;

  public RoomService(
      RoomRepository repository,
      RoomMemberRepository roomMemberRepository,
      RoomConnectionRegistry roomConnectionRegistry,
      @org.springframework.beans.factory.annotation.Value("${app.rooms.lifetime-hours:24}")
          long lifetimeHours) {
    this.lifetimeHours = lifetimeHours;
    this.repository = repository;
    this.roomMemberRepository = roomMemberRepository;
    this.roomConnectionRegistry = roomConnectionRegistry;
  }

  @org.springframework.transaction.annotation.Transactional
  public Room create(RoomCreationRequest request, String username, Roles role) {
    String name = validateName(request.name());
    if (request.modeCode() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "mode code is required");
    }
    RoomMode mode =
        RoomMode.getByCode(request.modeCode())
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid mode code"));
    if (!mode.canCreateBy(role)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "not allowed to create this room mode");
    }
    boolean anonymous = request.anonymous() != null && request.anonymous();
    boolean discussion = request.discussion() == null || request.discussion();
    boolean visible = request.visible() == null || request.visible();
    Room room =
        repository.save(
            new Room(
                name,
                generateRoomCode(),
                mode,
                RoomState.NOT_STARTED,
                username,
                anonymous,
                discussion,
                visible,
                validateCourseId(request.courseId())));
    if (lifetimeHours > 0) {
      room.setEndAt(java.time.Instant.now().plus(java.time.Duration.ofHours(lifetimeHours)));
      repository.save(room);
    }
    addMember(room, username);
    return room;
  }

  @org.springframework.transaction.annotation.Transactional
  public Room join(RoomJoinRequest request, String username) {
    if (request.code() == null || request.code().isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "code is required");
    }
    Room room =
        repository
            .findByCode(request.code())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    if (room.getState() == RoomState.ENDED
        || (room.getEndAt() != null && !room.getEndAt().isAfter(java.time.Instant.now()))) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found");
    }
    addMember(room, username);
    return room;
  }

  public LeaveResult leave(String username) {
    if (!roomConnectionRegistry.leave(username)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "not in room");
    }
    return new LeaveResult("left room");
  }

  public RoomSettings getSettings(Long roomId, String username) {
    Room room = getRoom(roomId);
    requireMember(room, username);
    return toSettings(room);
  }

  public RoomCode getCode(Long roomId, String username) {
    Room room = getRoom(roomId);
    requireMember(room, username);
    return new RoomCode(room.getCode());
  }

  @org.springframework.transaction.annotation.Transactional
  public UpdateResult updateSettings(Long roomId, String username, RoomSettingsRequest request) {
    repository
        .lockById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    Room room = getRoom(roomId);
    if (!room.getUsername().equals(username)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "only the room creator can change settings");
    }
    room.updateSettings(
        request.anonymous() != null ? request.anonymous() : room.isAnonymous(),
        request.discussion() != null ? request.discussion() : room.isDiscussion(),
        request.visible() != null ? request.visible() : room.isVisible());
    repository.save(room);
    broadcastSettings(roomId, toSettings(room));
    return new UpdateResult("settings updated");
  }

  private void broadcastSettings(Long roomId, RoomSettings settings) {
    String payload =
        "{\"type\":\"room_settings\",\"data\":{\"anonymous\":"
            + settings.anonymous()
            + ",\"discussion\":"
            + settings.discussion()
            + ",\"visible\":"
            + settings.visible()
            + "}}";
    com.pkuse.backend.common.RoomEvents.afterCommit(
        () -> roomConnectionRegistry.broadcast(roomId, payload));
  }

  @org.springframework.transaction.annotation.Transactional
  public UpdateResult changeState(Long roomId, String username, StateUpdateRequest request) {
    repository
        .lockById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    Room room = getRoom(roomId);
    if (!room.getUsername().equals(username)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "only the room creator can change state");
    }
    if (request.stateCode() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "state code is required");
    }
    RoomState state =
        RoomState.getByCode(request.stateCode())
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid state code"));
    if (state.getCode() <= room.getStateCode()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "state can only move forward");
    }
    room.changeState(state);
    repository.save(room);
    broadcastState(roomId, room);
    return new UpdateResult("state updated");
  }

  @org.springframework.transaction.annotation.Transactional
  public RoomCode reopen(Long roomId, String username) {
    repository
        .lockById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    Room room = getRoom(roomId);
    if (!room.getUsername().equals(username)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "only the room creator can reopen the room");
    }
    if (room.getState() != RoomState.ENDED) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "room is not ended");
    }
    String newCode = generateRoomCode();
    room.reopen(newCode);
    if (lifetimeHours > 0)
      room.setEndAt(java.time.Instant.now().plus(java.time.Duration.ofHours(lifetimeHours)));
    repository.save(room);
    broadcastState(roomId, room);
    return new RoomCode(newCode);
  }

  private void broadcastState(Long roomId, Room room) {
    String code = room.getCode() == null ? "null" : "\"" + room.getCode() + "\"";
    String payload =
        "{\"type\":\"room_state\",\"data\":{\"stateCode\":"
            + room.getStateCode()
            + ",\"code\":"
            + code
            + "}}";
    com.pkuse.backend.common.RoomEvents.afterCommit(
        () -> roomConnectionRegistry.broadcast(roomId, payload));
  }

  private void requireMember(Room room, String username) {
    if (!roomMemberRepository.existsByRoomIdAndUsername(room.getId(), username)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not a member of this room");
    }
  }

  private Room getRoom(Long roomId) {
    return repository
        .findById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
  }

  private static RoomSettings toSettings(Room room) {
    return new RoomSettings(room.isAnonymous(), room.isDiscussion(), room.isVisible());
  }

  private void addMember(Room room, String username) {
    if (!roomMemberRepository.existsByRoomIdAndUsername(room.getId(), username)) {
      roomMemberRepository.save(new RoomMember(room.getId(), username));
    }
    roomConnectionRegistry.subscribe(username, room.getId());
  }

  private String generateRoomCode() {
    for (int i = 0; i < 100; i++) {
      String code = String.valueOf(ThreadLocalRandom.current().nextInt(100000, 1000000));
      if (!repository.existsByCode(code)) {
        return code;
      }
    }
    throw new ResponseStatusException(
        HttpStatus.INTERNAL_SERVER_ERROR, "could not generate a unique room code");
  }

  private static String validateName(String name) {
    if (name == null || name.isBlank() || name.length() > 64) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "name must be 1-64 characters");
    }
    return name;
  }

  private static String validateCourseId(String courseId) {
    if (courseId == null || courseId.isBlank()) {
      return null;
    }
    if (courseId.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "courseId must be at most 64 characters");
    }
    return courseId;
  }

  public record RoomCreationRequest(
      String name,
      Integer modeCode,
      Boolean anonymous,
      Boolean discussion,
      Boolean visible,
      String courseId) {}

  public record RoomJoinRequest(String code) {}

  public record LeaveResult(String message) {}

  public record RoomSettings(boolean anonymous, boolean discussion, boolean visible) {}

  public record RoomSettingsRequest(Boolean anonymous, Boolean discussion, Boolean visible) {}

  public record UpdateResult(String message) {}

  public record StateUpdateRequest(Integer stateCode) {}

  public record RoomCode(String code) {}
}
