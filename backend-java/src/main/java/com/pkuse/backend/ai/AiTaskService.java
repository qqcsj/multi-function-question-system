package com.pkuse.backend.ai;

import com.pkuse.backend.common.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
public class AiTaskService {
  private final AiTaskRepository tasks;
  private final RoomAccess access;
  private final RoomRepository rooms;
  private final MessageRepository messages;
  private final AiServiceClient client;
  private final RoomConnectionRegistry sockets;
  private final ObjectMapper json;
  private final TransactionTemplate tx;
  private final com.pkuse.backend.auth.UserAccountRepository users;

  public AiTaskService(
      AiTaskRepository tasks,
      RoomAccess access,
      RoomRepository rooms,
      MessageRepository messages,
      AiServiceClient client,
      RoomConnectionRegistry sockets,
      ObjectMapper json,
      PlatformTransactionManager manager,
      com.pkuse.backend.auth.UserAccountRepository users) {
    this.tasks = tasks;
    this.access = access;
    this.rooms = rooms;
    this.messages = messages;
    this.client = client;
    this.sockets = sockets;
    this.json = json;
    this.tx = new TransactionTemplate(manager);
    this.users = users;
  }

  public record Request(String action, Long questionId) {}

  public record View(
      Long id,
      Long roomId,
      String action,
      String status,
      int attempts,
      Object result,
      String error,
      java.util.List<String> failures,
      java.time.Instant updatedAt) {}

  public View submit(Long roomId, String user, Request request) {
    return tx.execute(
        status -> {
          lockUser(user);
          rooms
              .lockById(roomId)
              .orElseThrow(
                  () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
          var room = access.owner(roomId, user);
          checkCapacity(user);
          String action = request.action();
          if (action == null || !List.of("keywords", "viewpoints", "merge").contains(action))
            bad("unknown AI action");
          List<String> texts;
          Map<String, Object> body;
          if ("merge".equals(action)
              || ("keywords".equals(action) && request.questionId() == null)) {
            texts =
                messages.findByRoomIdAndTypeCodeOrderByIdAsc(roomId, 2).stream()
                    .map(Message::getContent)
                    .toList();
            body = Map.of("questions", texts, "mode", AiRoomScope.mode(room));
          } else {
            Message q =
                messages
                    .findById(request.questionId() == null ? -1L : request.questionId())
                    .filter(m -> m.getRoomId().equals(roomId) && m.getTypeCode() == 2)
                    .orElseThrow(
                        () ->
                            new ResponseStatusException(
                                HttpStatus.BAD_REQUEST, "question required"));
            texts =
                messages
                    .findByRoomIdAndTypeCodeAndReplyToIdOrderByIdAsc(roomId, 1, q.getId())
                    .stream()
                    .map(Message::getContent)
                    .toList();
            body =
                Map.of(
                    "question", q.getContent(), "answers", texts, "mode", AiRoomScope.mode(room));
          }
          if (texts.isEmpty() || ("merge".equals(action) && texts.size() < 2))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "not enough input");
          int limit = "keywords".equals(action) ? 500 : 100;
          if (texts.size() > limit)
            bad("AI input exceeds " + limit + " messages; narrow the question scope");
          if (texts.stream().mapToInt(String::length).sum() > 40000)
            bad("AI input exceeds 40000 characters; narrow the question scope");
          if ("keywords".equals(action))
            body =
                Map.of(
                    "texts", texts, "top_n", 30, "mode", AiRoomScope.mode(room), "interpret", true);
          AiTask task =
              tasks.saveAndFlush(new AiTask(roomId, user, action, json.writeValueAsString(body)));
          return view(task);
        });
  }

  public View get(Long id, String user) {
    AiTask task =
        tasks
            .findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found"));
    requireOwner(task, user);
    return view(task);
  }

  public List<View> list(Long roomId, String user) {
    access.owner(roomId, user);
    return tasks
        .findByUsernameAndRoomIdOrderByIdDesc(
            user, roomId, org.springframework.data.domain.PageRequest.of(0, 30))
        .stream()
        .map(this::view)
        .toList();
  }

  public View retry(Long id, String user) {
    return tx.execute(
        status -> {
          lockUser(user);
          AiTask task =
              tasks
                  .lockById(id)
                  .orElseThrow(
                      () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found"));
          requireOwner(task, user);
          if (!"FAILED".equals(task.getStatus()) || task.getAttempts() >= 3)
            throw new ResponseStatusException(
                HttpStatus.CONFLICT, "only failed tasks with fewer than 3 attempts can retry");
          checkCapacity(user);
          task.retry();
          return view(tasks.save(task));
        });
  }

  private void lockUser(String user) {
    users
        .lockByUsername(user)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "account required"));
  }

  private void checkCapacity(String user) {
    if (tasks.countByUsernameAndStatusIn(user, List.of("PENDING", "RUNNING")) >= 3)
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "at most 3 pending tasks");
  }

  private void requireOwner(AiTask task, String user) {
    if (!task.getUsername().equals(user))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "task owner required");
    access.owner(task.getRoomId(), user);
  }

  public void processOne() {
    List<AiTask> pending =
        tasks.findByStatusOrderByIdAsc(
            "PENDING", org.springframework.data.domain.PageRequest.of(0, 1));
    if (pending.isEmpty()) return;
    AiTask task =
        tx.execute(
            status -> {
              AiTask t = tasks.lockById(pending.getFirst().getId()).orElseThrow();
              if (!"PENDING".equals(t.getStatus())) return null;
              t.start();
              return tasks.save(t);
            });
    if (task == null) return;
    notifyUser(task);
    String result = null, error = null;
    try {
      String path =
          switch (task.getAction()) {
            case "keywords" -> "wordcloud/extract";
            case "viewpoints" -> "viewpoints/summarize";
            default -> "questions/merge";
          };
      var response =
          client.post(
              "api/v1/" + path,
              task.getRequestBody().getBytes(StandardCharsets.UTF_8),
              "room:" + task.getRoomId());
      if (response.getStatusCode().is2xxSuccessful()) {
        if (response.getBody() == null) throw new IllegalStateException("empty AI result");
        if (!json.readTree(response.getBody()).isObject())
          throw new IllegalStateException("invalid AI result");
        result = response.getBody();
      } else error = "AI_HTTP_" + response.getStatusCode().value();
    } catch (Exception exception) {
      error = "AI_INVALID_RESULT";
    }
    String body = result, failure = error;
    AiTask completed =
        tx.execute(
            status -> {
              AiTask t = tasks.lockById(task.getId()).orElseThrow();
              t.finish(body, failure);
              return tasks.save(t);
            });
    notifyUser(completed);
  }

  public void recoverInterrupted() {
    tx.executeWithoutResult(
        status -> {
          for (AiTask task :
              tasks.findByStatusOrderByIdAsc(
                  "RUNNING", org.springframework.data.domain.Pageable.unpaged())) {
            task.finish(null, "SERVER_RESTARTED");
            tasks.save(task);
          }
        });
  }

  private View view(AiTask t) {
    Object result = t.getResult() == null ? null : json.readTree(t.getResult());
    return new View(
        t.getId(),
        t.getRoomId(),
        t.getAction(),
        t.getStatus(),
        t.getAttempts(),
        result,
        t.getError(),
        java.util.List.copyOf(t.getFailures()),
        t.getUpdatedAt());
  }

  private void notifyUser(AiTask t) {
    sockets.sendToUser(
        t.getUsername(), json.writeValueAsString(Map.of("type", "ai_task", "data", view(t))));
  }

  private static void bad(String message) {
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }
}
