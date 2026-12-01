package com.pkuse.backend.room;

import com.pkuse.backend.common.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.score.*;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RoomMaintenance {
  private final RoomRepository rooms;
  private final RoomAccess access;
  private final MessageRepository messages;
  private final ScoreRepository scores;
  private final RoomConnectionRegistry sockets;
  private final long retentionDays;

  public RoomMaintenance(
      RoomRepository rooms,
      RoomAccess access,
      MessageRepository messages,
      ScoreRepository scores,
      RoomConnectionRegistry sockets,
      @Value("${app.archive.retention-days:180}") long retentionDays) {
    this.rooms = rooms;
    this.access = access;
    this.messages = messages;
    this.scores = scores;
    this.sockets = sockets;
    this.retentionDays = retentionDays;
  }

  @Transactional
  public Room deadline(Long roomId, String user, Instant at) {
    rooms
        .lockById(roomId)
        .orElseThrow(
            () ->
                new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.NOT_FOUND, "room not found"));
    Room room = access.owner(roomId, user);
    if (room.getStateCode() == 2)
      throw new org.springframework.web.server.ResponseStatusException(
          org.springframework.http.HttpStatus.CONFLICT, "room ended");
    if (at != null && !at.isAfter(Instant.now()))
      throw new org.springframework.web.server.ResponseStatusException(
          org.springframework.http.HttpStatus.BAD_REQUEST, "deadline must be future");
    room.setEndAt(at);
    return rooms.save(room);
  }

  @Transactional
  public void closeExpired() {
    for (Room candidate : rooms.findByStateCodeNotAndEndAtLessThanEqual(2, Instant.now())) {
      Room room = rooms.lockById(candidate.getId()).orElseThrow();
      if (room.getStateCode() == 2
          || room.getEndAt() == null
          || room.getEndAt().isAfter(Instant.now())) continue;
      room.changeState(RoomState.ENDED);
      rooms.save(room);
      RoomEvents.afterCommit(
          () ->
              sockets.broadcast(
                  room.getId(),
                  "{\"type\":\"room_state\",\"data\":{\"stateCode\":2,\"code\":null}}"));
    }
  }

  @Transactional
  public Map<String, Integer> archive() {
    if (retentionDays < 1) return Map.of("messages", 0, "scores", 0);
    Instant before = Instant.now().minus(Duration.ofDays(retentionDays)), now = Instant.now();
    var oldMessages = messages.findByArchivedAtIsNullAndCreatedAtBefore(before);
    oldMessages.removeIf(
        m -> rooms.findById(m.getRoomId()).map(r -> r.getStateCode() != 2).orElse(true));
    oldMessages.forEach(m -> m.archive(now));
    messages.saveAll(oldMessages);
    var oldScores = scores.findByArchivedAtIsNullAndAwardedAtBefore(before);
    oldScores.removeIf(
        s -> {
          try {
            return rooms
                .findById(Long.valueOf(s.getRoomId()))
                .map(r -> r.getStateCode() != 2)
                .orElse(true);
          } catch (NumberFormatException ex) {
            return false;
          }
        });
    oldScores.forEach(s -> s.archive(now));
    scores.saveAll(oldScores);
    return Map.of("messages", oldMessages.size(), "scores", oldScores.size());
  }
}
