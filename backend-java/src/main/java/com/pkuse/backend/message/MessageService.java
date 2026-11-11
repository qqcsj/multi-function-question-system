package com.pkuse.backend.message;

import com.pkuse.backend.auth.UserAccount;
import com.pkuse.backend.auth.UserAccountRepository;
import com.pkuse.backend.room.Room;
import com.pkuse.backend.room.RoomMemberRepository;
import com.pkuse.backend.room.RoomRepository;
import com.pkuse.backend.ws.RoomConnectionRegistry;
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

  public MessageService(
      MessageRepository messageRepository,
      RoomRepository roomRepository,
      RoomMemberRepository roomMemberRepository,
      UserAccountRepository userAccountRepository,
      RoomConnectionRegistry roomConnectionRegistry) {
    this.messageRepository = messageRepository;
    this.roomRepository = roomRepository;
    this.roomMemberRepository = roomMemberRepository;
    this.userAccountRepository = userAccountRepository;
    this.roomConnectionRegistry = roomConnectionRegistry;
  }

  public Message send(Long roomId, String username, MessageSendRequest request) {
    Room room =
        roomRepository
            .findById(roomId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "room not found"));
    if (!roomMemberRepository.existsByRoomIdAndUsername(roomId, username)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not a member of this room");
    }
    if (request.typeCode() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "type code is required");
    }
    MessageType type =
        MessageType.getByCode(request.typeCode())
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid type code"));
    if (type == MessageType.ANSWER
        && request.replyToId() != null
        && messageRepository.existsByUsernameAndTypeCodeAndReplyToId(
            username, type.getCode(), request.replyToId())) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "already answered this question");
    }
    Message message =
        messageRepository.save(
            new Message(
                roomId, username, type, validateContent(request.content()), request.replyToId()));
    broadcastMessage(room, message, username);
    return message;
  }

  private void broadcastMessage(Room room, Message message, String username) {
    String displayName = room.isAnonymous() ? "匿名" : resolveDisplayName(username);
    String replyToId =
        message.getReplyToId() == null ? "null" : String.valueOf(message.getReplyToId());
    String payload =
        "{\"type\":\"message\",\"data\":{"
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
            + "}}";
    roomConnectionRegistry.broadcast(room.getId(), payload);
  }

  private String resolveDisplayName(String username) {
    return userAccountRepository
        .findByUsername(username)
        .map(UserAccount::getDisplayName)
        .orElse(username);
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
}
