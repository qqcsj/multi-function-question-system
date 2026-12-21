package com.pkuse.backend.message;

import com.pkuse.backend.ai.AnswerModerationService;
import com.pkuse.backend.auth.Roles;
import com.pkuse.backend.auth.UserAccount;
import com.pkuse.backend.auth.UserAccountRepository;
import com.pkuse.backend.room.Room;
import com.pkuse.backend.room.RoomMemberRepository;
import com.pkuse.backend.room.RoomMode;
import com.pkuse.backend.room.RoomRepository;
import com.pkuse.backend.room.RoomState;
import com.pkuse.backend.ws.RoomConnectionRegistry;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class MessageService {
  private final MessageRepository messageRepository;
  private final RoomRepository roomRepository;
  private final RoomMemberRepository roomMemberRepository;
  private final UserAccountRepository userAccountRepository;
  private final RoomConnectionRegistry roomConnectionRegistry;
  private final AnswerModerationService answerModerationService;

  public MessageService(
      MessageRepository messageRepository,
      RoomRepository roomRepository,
      RoomMemberRepository roomMemberRepository,
      UserAccountRepository userAccountRepository,
      RoomConnectionRegistry roomConnectionRegistry,
      AnswerModerationService answerModerationService) {
    this.messageRepository = messageRepository;
    this.roomRepository = roomRepository;
    this.roomMemberRepository = roomMemberRepository;
    this.userAccountRepository = userAccountRepository;
    this.roomConnectionRegistry = roomConnectionRegistry;
    this.answerModerationService = answerModerationService;
  }

  public Message send(Long roomId, String username, MessageSendRequest request) {
    Room room = requireMember(roomId, username);
    if (room.getStateCode() == 2
        || (room.getEndAt() != null && !room.getEndAt().isAfter(Instant.now()))) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "room ended");
    }
    MessageType type = resolveType(request.typeCode());
    authorize(room, type, username);
    String content = validateContent(request.content());
    content = checkModeration(content);
    if (type == MessageType.ANSWER && request.replyToId() != null) {
      ensureNotAlreadyAnswered(username, type.getCode(), request.replyToId());
    }
    Message message =
        messageRepository.save(new Message(roomId, username, type, content, request.replyToId()));
    broadcastMessage(room, message);
    return message;
  }

  private Room requireMember(Long roomId, String username) {
    Room room =
        roomRepository
            .findById(roomId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    if (!roomMemberRepository.existsByRoomIdAndUsername(roomId, username)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not a member of this room");
    }
    return room;
  }

  private static MessageType resolveType(Integer typeCode) {
    if (typeCode == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "type code is required");
    }
    return MessageType.getByCode(typeCode)
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid type code"));
  }

  private void authorize(Room room, MessageType type, String username) {
    if (type == MessageType.QUESTION
        && room.getMode() == RoomMode.CLASSROOM
        && !isPrivileged(username)) {
      throw new ResponseStatusException(
          HttpStatus.FORBIDDEN, "only teachers can post questions in a classroom");
    }
    if (type == MessageType.ANSWER && room.getState() != RoomState.IN_PROGRESS) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "answers are only allowed while the room is in progress");
    }
  }

  private String checkModeration(String content) {
    AnswerModerationService.CheckResult moderation = answerModerationService.check(content);
    if (moderation.blocked()) {
      throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "sensitive content");
    }
    return moderation.content();
  }

  private void ensureNotAlreadyAnswered(String username, int typeCode, Long replyToId) {
    if (messageRepository.existsByUsernameAndTypeCodeAndReplyToId(username, typeCode, replyToId)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "already answered this question");
    }
  }

  public List<MessageView> questions(Long roomId, String username) {
    return listByType(roomId, username, MessageType.QUESTION);
  }

  public List<MessageView> discussions(Long roomId, String username) {
    return listByType(roomId, username, MessageType.DISCUSSION);
  }

  public List<MessageView> answers(Long roomId, Long questionId, String username) {
    Room room = requireMember(roomId, username);
    messageRepository
        .findById(questionId)
        .filter(
            m -> m.getRoomId().equals(roomId) && m.getTypeCode() == MessageType.QUESTION.getCode())
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "question not found"));
    boolean privileged = isPrivileged(username);
    return messageRepository
        .findByRoomIdAndTypeCodeAndReplyToIdOrderByIdAsc(
            roomId, MessageType.ANSWER.getCode(), questionId)
        .stream()
        .map(m -> toView(room, m, username, privileged))
        .toList();
  }

  private List<MessageView> listByType(Long roomId, String username, MessageType type) {
    Room room = requireMember(roomId, username);
    boolean privileged = isPrivileged(username);
    return messageRepository.findByRoomIdAndTypeCodeOrderByIdAsc(roomId, type.getCode()).stream()
        .map(m -> toView(room, m, username, privileged))
        .toList();
  }

  private MessageView toView(Room room, Message message, String username, boolean privileged) {
    boolean reveal = privileged || room.getUsername().equals(username);
    String displayName;
    if (room.isAnonymous()) {
      displayName = reveal ? "匿名(" + resolveDisplayName(message.getUsername()) + ")" : "匿名";
    } else {
      displayName = resolveDisplayName(message.getUsername());
    }
    return new MessageView(
        message.getId(),
        message.getRoomId(),
        message.getTypeCode(),
        message.getContent(),
        message.getReplyToId(),
        message.getCreatedAt(),
        displayName,
        reveal ? message.getUsername() : null,
        message.getUsername().equals(username));
  }

  private void broadcastMessage(Room room, Message message) {
    roomConnectionRegistry.broadcastPerUser(
        room.getId(),
        recipient -> {
          boolean reveal = isPrivileged(recipient) || room.getUsername().equals(recipient);
          String displayName =
              room.isAnonymous()
                  ? (reveal ? "匿名(" + resolveDisplayName(message.getUsername()) + ")" : "匿名")
                  : resolveDisplayName(message.getUsername());
          String replyToId =
              message.getReplyToId() == null ? "null" : String.valueOf(message.getReplyToId());
          return "{\"type\":\"message\",\"data\":{"
              + "\"id\":"
              + message.getId()
              + ",\"typeCode\":"
              + message.getTypeCode()
              + ",\"content\":"
              + json(message.getContent())
              + ",\"replyToId\":"
              + replyToId
              + ",\"displayName\":"
              + json(displayName)
              + ",\"isMine\":"
              + message.getUsername().equals(recipient)
              + (reveal && message.getTypeCode() == MessageType.ANSWER.getCode()
                  ? ",\"username\":" + json(message.getUsername())
                  : "")
              + "}}";
        });
  }

  private String resolveDisplayName(String username) {
    return userAccountRepository
        .findByUsername(username)
        .map(UserAccount::getDisplayName)
        .orElse(username);
  }

  private boolean isPrivileged(String username) {
    if (username == null) {
      return false;
    }
    return userAccountRepository
        .findByUsername(username)
        .map(UserAccount::getRole)
        .map(role -> role == Roles.TEACHER || role == Roles.ADMIN)
        .orElse(false);
  }

  private static String validateContent(String content) {
    if (content == null || content.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "content must not be blank");
    }
    if (content.length() > 500) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "content must be at most 500 characters");
    }
    return content;
  }

  private static String json(String value) {
    if (value == null) {
      return "null";
    }
    return "\""
        + value
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r")
        + "\"";
  }

  public record MessageSendRequest(Integer typeCode, String content, Long replyToId) {}

  public record MessageView(
      Long id,
      Long roomId,
      int typeCode,
      String content,
      Long replyToId,
      Instant createdAt,
      String displayName,
      String username,
      boolean isMine) {}
}
