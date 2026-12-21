package com.pkuse.backend.vote;

import com.pkuse.backend.common.RoomAccess;
import com.pkuse.backend.room.*;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class GroupPollService {
  private final GroupPollRepository polls;
  private final PollBallotRepository ballots;
  private final RoomAccess access;
  private final RoomRepository rooms;
  private final RoomConnectionRegistry sockets;

  public GroupPollService(
      GroupPollRepository polls,
      PollBallotRepository ballots,
      RoomAccess access,
      RoomRepository rooms,
      RoomConnectionRegistry sockets) {
    this.polls = polls;
    this.ballots = ballots;
    this.access = access;
    this.rooms = rooms;
    this.sockets = sockets;
  }

  public record PollRequest(
      String question, List<String> options, Integer maxChoices, Instant closesAt) {}

  public record Selection(Set<Integer> choices) {}

  public record OptionResult(int index, String text, long votes) {}

  public record PollView(
      Long id,
      String question,
      int maxChoices,
      Instant closesAt,
      boolean closed,
      List<OptionResult> options,
      List<OptionResult> ranking,
      Set<Integer> selected) {}

  private void validate(PollRequest request) {
    if (request.question() == null
        || request.question().isBlank()
        || request.question().length() > 500) bad("question must be 1-500 characters");
    if (request.options() == null
        || request.options().size() < 2
        || request.options().size() > 20
        || request.options().stream().anyMatch(x -> x == null || x.isBlank() || x.length() > 200))
      bad("provide 2-20 non-empty options, each at most 200 characters");
    if (new HashSet<>(request.options().stream().map(String::trim).toList()).size()
        != request.options().size()) bad("duplicate options");
    if (request.maxChoices() == null
        || request.maxChoices() < 1
        || request.maxChoices() > request.options().size()) bad("invalid maxChoices");
    if (request.closesAt() != null && !request.closesAt().isAfter(Instant.now()))
      bad("deadline must be in the future");
  }

  @Transactional
  public PollView create(Long roomId, String user, PollRequest request) {
    Room room = editableRoom(roomId, user);
    if (room.getModeCode() != 2) bad("group room required");
    if (room.getStateCode() == 2) bad("room ended");
    validate(request);
    GroupPoll poll =
        polls.saveAndFlush(
            new GroupPoll(
                roomId,
                request.question().trim(),
                request.options().stream().map(String::trim).toList(),
                request.maxChoices(),
                request.closesAt()));
    changed(roomId);
    return view(poll, user, false);
  }

  @Transactional
  public PollView update(Long roomId, Long id, String user, PollRequest request) {
    editableRoom(roomId, user);
    GroupPoll poll = locked(roomId, id);
    access.owner(roomId, user);
    validate(request);
    if (ballots.existsByPollId(id)
        || closed(poll)
        || access.owner(roomId, user).getStateCode() == 2)
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "options cannot change after voting or closing");
    poll.configure(
        request.question().trim(),
        request.options().stream().map(String::trim).toList(),
        request.maxChoices(),
        request.closesAt());
    changed(roomId);
    return view(poll, user, false);
  }

  private Room editableRoom(Long roomId, String user) {
    rooms
        .lockById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    Room room = access.owner(roomId, user);
    if (endedOrExpired(room))
      throw new ResponseStatusException(HttpStatus.CONFLICT, "room ended or expired");
    return room;
  }

  @Transactional(readOnly = true)
  public List<PollView> list(Long roomId, String user) {
    boolean roomClosed = endedOrExpired(access.member(roomId, user));
    return polls.findByRoomIdOrderByIdDesc(roomId).stream()
        .map(poll -> view(poll, user, roomClosed))
        .toList();
  }

  @Transactional
  public PollView select(Long roomId, Long id, String user, Selection selection) {
    rooms
        .lockById(roomId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    Room room = access.member(roomId, user);
    access.active(room);
    GroupPoll poll = locked(roomId, id);
    if (closed(poll)) throw new ResponseStatusException(HttpStatus.CONFLICT, "poll closed");
    Set<Integer> choices = selection.choices();
    if (choices == null
        || choices.size() > poll.getMaxChoices()
        || choices.stream().anyMatch(i -> i == null || i < 0 || i >= poll.getOptions().size()))
      bad("selection exceeds limit or contains unknown option");
    PollBallot ballot =
        ballots.findByPollIdAndUsername(id, user).orElseGet(() -> new PollBallot(id, user));
    ballot.select(choices);
    ballots.saveAndFlush(ballot);
    changed(roomId);
    return view(poll, user, false);
  }

  @Transactional
  public PollView close(Long roomId, Long id, String user) {
    GroupPoll poll = locked(roomId, id);
    access.owner(roomId, user);
    poll.close();
    changed(roomId);
    return view(poll, user, false);
  }

  private GroupPoll locked(Long roomId, Long id) {
    return polls
        .lockById(id)
        .filter(p -> p.getRoomId().equals(roomId))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "poll not found"));
  }

  private static boolean endedOrExpired(Room room) {
    return room.getStateCode() == 2
        || (room.getEndAt() != null && !room.getEndAt().isAfter(Instant.now()));
  }

  private boolean closed(GroupPoll p) {
    return p.isClosed() || (p.getClosesAt() != null && !p.getClosesAt().isAfter(Instant.now()));
  }

  private PollView view(GroupPoll p, String user, boolean roomClosed) {
    long[] counts = new long[p.getOptions().size()];
    Set<Integer> selected = Set.of();
    for (PollBallot ballot : ballots.findByPollId(p.getId())) {
      for (int i : ballot.getChoices()) counts[i]++;
      if (ballot.getUsername().equals(user)) selected = Set.copyOf(ballot.getChoices());
    }
    List<OptionResult> options = new ArrayList<>();
    for (int i = 0; i < counts.length; i++)
      options.add(new OptionResult(i, p.getOptions().get(i), counts[i]));
    List<OptionResult> ranking =
        options.stream()
            .sorted(
                Comparator.comparingLong(OptionResult::votes)
                    .reversed()
                    .thenComparingInt(OptionResult::index))
            .toList();
    return new PollView(
        p.getId(),
        p.getQuestion(),
        p.getMaxChoices(),
        p.getClosesAt(),
        roomClosed || closed(p),
        options,
        ranking,
        selected);
  }

  private void changed(Long id) {
    com.pkuse.backend.common.RoomEvents.afterCommit(
        () ->
            sockets.broadcast(id, "{\"type\":\"poll_changed\",\"data\":{\"roomId\":" + id + "}}"));
  }

  private static void bad(String message) {
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }
}
