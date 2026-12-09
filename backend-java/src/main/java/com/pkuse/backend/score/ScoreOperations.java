package com.pkuse.backend.score;

import com.pkuse.backend.auth.*;
import com.pkuse.backend.common.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ScoreOperations {
  private final ScoreService scores;
  private final ScoreRepository records;
  private final RoomRepository rooms;
  private final MessageRepository messages;
  private final UserAccountRepository users;
  private final RoomAccess access;
  private final ScoreExcelExporter exporter;

  public ScoreOperations(
      ScoreService scores,
      ScoreRepository records,
      RoomRepository rooms,
      MessageRepository messages,
      UserAccountRepository users,
      RoomAccess access,
      ScoreExcelExporter exporter) {
    this.scores = scores;
    this.records = records;
    this.rooms = rooms;
    this.messages = messages;
    this.users = users;
    this.access = access;
    this.exporter = exporter;
  }

  public Room course(String courseId, String user) {
    IdValidator.validId(courseId, "courseId");
    List<Room> matching =
        rooms.findAll().stream()
            .filter(
                r ->
                    courseId.equals(r.getCourseId())
                        || (r.getCourseId() == null && courseId.equals(String.valueOf(r.getId()))))
            .toList();
    if (matching.isEmpty())
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "course not found");
    if (matching.stream().anyMatch(r -> !r.getUsername().equals(user)))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "course owner required");
    return matching.getFirst();
  }

  private Message answer(Long id, String courseId, String user) {
    Message answer =
        messages
            .findById(id)
            .filter(m -> m.getTypeCode() == 1)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "answer not found"));
    rooms.lockById(answer.getRoomId()).orElseThrow();
    Room room = access.owner(answer.getRoomId(), user);
    if (room.getModeCode() != 0)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "classroom required");
    course(courseId, user);
    String actual = room.getCourseId() == null ? String.valueOf(room.getId()) : room.getCourseId();
    if (!actual.equals(courseId))
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "course does not match answer room");
    if (answer.getReplyToId() == null)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "answer has no question");
    Message question =
        messages
            .findById(answer.getReplyToId())
            .orElseThrow(
                () ->
                    new ResponseStatusException(HttpStatus.BAD_REQUEST, "answer has no question"));
    if (question.getTypeCode() != 2 || !question.getRoomId().equals(room.getId()))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "question room mismatch");
    return answer;
  }

  @Transactional
  public ScoreRecord award(ScoreService.ScoreRequest request, String user) {
    Message answer = answer(parse(request.answerId()), request.courseId(), user);
    if (!String.valueOf(answer.getRoomId()).equals(request.roomId())
        || !String.valueOf(answer.getReplyToId()).equals(request.questionId())
        || !answer.getUsername().equals(request.studentId()))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "answer identity mismatch");
    return scores.award(request);
  }

  @Transactional
  public ScoreRecord set(Long id, String courseId, int points, String user) {
    if (points < 1 || points > 10)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "points must be 1-10");
    Message answer = answer(id, courseId, user);
    Optional<ScoreRecord> existing =
        records.findByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
            courseId,
            String.valueOf(answer.getRoomId()),
            String.valueOf(answer.getReplyToId()),
            String.valueOf(id));
    if (existing.isPresent()) {
      existing.get().setPoints(points);
      return records.save(existing.get());
    }
    return scores.award(request(answer, courseId, points));
  }

  public record Batch(String courseId, List<Long> answerIds, Integer points) {}

  public record Item(Long answerId, String status, String message) {}

  @Transactional
  public List<Item> batch(Batch batch, String user) {
    course(batch.courseId(), user);
    if (batch.points() == null
        || batch.points() < 1
        || batch.points() > 10
        || batch.answerIds() == null
        || batch.answerIds().isEmpty()
        || batch.answerIds().size() > 200)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "provide 1-200 answers and points 1-10");
    // Lock all referenced rooms in stable order, including duplicate-answer retries.
    batch.answerIds().stream()
        .filter(Objects::nonNull)
        .map(messages::findById)
        .flatMap(Optional::stream)
        .map(Message::getRoomId)
        .distinct()
        .sorted()
        .forEach(id -> rooms.lockById(id));
    List<Item> result = new ArrayList<>();
    Set<Long> seen = new HashSet<>();
    for (Long id : batch.answerIds()) {
      if (id == null) {
        result.add(new Item(null, "FAILED", "answerId required"));
        continue;
      }
      if (!seen.add(id)) {
        result.add(new Item(id, "SKIPPED", "duplicate selection"));
        continue;
      }
      try {
        Message answer = answer(id, batch.courseId(), user);
        if (records.existsByCourseIdAndRoomIdAndQuestionIdAndAnswerId(
            batch.courseId(),
            String.valueOf(answer.getRoomId()),
            String.valueOf(answer.getReplyToId()),
            String.valueOf(id))) {
          result.add(new Item(id, "SKIPPED", "already scored"));
          continue;
        }
        scores.award(request(answer, batch.courseId(), batch.points()));
        result.add(new Item(id, "SUCCESS", "scored"));
      } catch (ResponseStatusException ex) {
        result.add(new Item(id, "FAILED", ex.getReason()));
      }
    }
    return result;
  }

  @Transactional
  public void delete(Long id, String user) {
    ScoreRecord record =
        records
            .findById(id)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "score not found"));
    course(record.getCourseId(), user);
    rooms.lockById(parse(record.getRoomId())).orElseThrow();
    access.owner(parse(record.getRoomId()), user);
    records.delete(record);
  }

  public List<ScoreRecord> records(String courseId, String user) {
    course(courseId, user);
    return scores.records(courseId);
  }

  public List<ScoreService.StudentTotal> totals(String courseId, String user) {
    course(courseId, user);
    return scores.totals(courseId);
  }

  public byte[] csv(String courseId, String user) {
    course(courseId, user);
    return scores.exportCsv(courseId);
  }

  @Transactional(readOnly = true)
  public byte[] excel(String courseId, String user) {
    course(courseId, user);
    List<Room> classes =
        rooms.findAll().stream()
            .filter(r -> r.getModeCode() == 0)
            .filter(
                r ->
                    courseId.equals(r.getCourseId())
                        || (r.getCourseId() == null && courseId.equals(String.valueOf(r.getId()))))
            .sorted(Comparator.comparing(Room::getCreatedAt).thenComparing(Room::getId))
            .toList();
    return exporter.export(courseId, classes, scores.records(courseId), false);
  }

  @Transactional(readOnly = true)
  public byte[] lessonExcel(String courseId, Long roomId, String user) {
    course(courseId, user);
    Room room = access.owner(roomId, user);
    String actual = room.getCourseId() == null ? String.valueOf(roomId) : room.getCourseId();
    if (room.getModeCode() != 0 || !actual.equals(courseId))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "classroom course mismatch");
    return exporter.export(
        courseId,
        List.of(room),
        scores.records(courseId).stream()
            .filter(r -> String.valueOf(roomId).equals(r.getRoomId()))
            .toList(),
        true);
  }

  private ScoreService.ScoreRequest request(Message answer, String courseId, int points) {
    return new ScoreService.ScoreRequest(
        courseId,
        String.valueOf(answer.getRoomId()),
        String.valueOf(answer.getReplyToId()),
        String.valueOf(answer.getId()),
        answer.getUsername(),
        points);
  }

  private Long parse(String id) {
    try {
      return Long.valueOf(id);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "numeric answer/room id required");
    }
  }
}
