package com.pkuse.backend.vote;

import com.pkuse.backend.common.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class QuestionVoteController {
  private final QuestionVoteRepository votes;
  private final MessageRepository messages;
  private final RoomRepository rooms;
  private final RoomAccess access;
  private final RoomConnectionRegistry sockets;

  public QuestionVoteController(
      QuestionVoteRepository votes,
      MessageRepository messages,
      RoomRepository rooms,
      RoomAccess access,
      RoomConnectionRegistry sockets) {
    this.votes = votes;
    this.messages = messages;
    this.rooms = rooms;
    this.access = access;
    this.sockets = sockets;
  }

  private Message question(Long id, String user, boolean write) {
    Message message =
        messages
            .findById(id)
            .filter(m -> m.getTypeCode() == 2)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "question not found"));
    if (write) rooms.lockById(message.getRoomId()).orElseThrow();
    Room room = access.member(message.getRoomId(), user);
    if (write) {
      access.active(room);
      if (room.getModeCode() != 1)
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "lecture required");
      if (message.getUsername().equals(user))
        throw new ResponseStatusException(HttpStatus.CONFLICT, "cannot vote for your own question");
    }
    return message;
  }

  @PutMapping("/questions/{questionId}/votes")
  @Transactional
  public VoteCount vote(@PathVariable Long questionId, Authentication auth) {
    Message q = question(questionId, auth.getName(), true);
    if (!votes.existsByQuestionIdAndVoterId(questionId, auth.getName()))
      votes.saveAndFlush(new QuestionVote(questionId, auth.getName()));
    changed(q);
    return countValue(questionId);
  }

  @DeleteMapping("/questions/{questionId}/votes")
  @Transactional
  public VoteCount unvote(@PathVariable Long questionId, Authentication auth) {
    Message q = question(questionId, auth.getName(), true);
    votes.deleteByQuestionIdAndVoterId(questionId, auth.getName());
    changed(q);
    return countValue(questionId);
  }

  @GetMapping("/questions/{questionId}/votes/count")
  public VoteCount count(@PathVariable Long questionId, Authentication auth) {
    question(questionId, auth.getName(), false);
    return countValue(questionId);
  }

  @GetMapping("/rooms/{roomId}/questions/ranking")
  public List<VoteCount> ranking(@PathVariable Long roomId, Authentication auth) {
    access.member(roomId, auth.getName());
    return messages.findByRoomIdAndTypeCodeOrderByIdAsc(roomId, 2).stream()
        .map(q -> countValue(q.getId()))
        .sorted(
            Comparator.comparingLong(VoteCount::count)
                .reversed()
                .thenComparing(VoteCount::questionId))
        .toList();
  }

  private VoteCount countValue(Long id) {
    return new VoteCount(id, votes.countByQuestionId(id));
  }

  private void changed(Message q) {
    VoteCount count = countValue(q.getId());
    RoomEvents.afterCommit(
        () ->
            sockets.broadcast(
                q.getRoomId(),
                "{\"type\":\"question_votes\",\"data\":{\"roomId\":"
                    + q.getRoomId()
                    + ",\"questionId\":"
                    + q.getId()
                    + ",\"count\":"
                    + count.count()
                    + "}}"));
  }

  public record VoteCount(Long questionId, long count) {}
}
