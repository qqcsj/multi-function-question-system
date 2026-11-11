package com.pkuse.backend.api.message;

import com.pkuse.backend.message.Message;
import com.pkuse.backend.message.MessageService;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rooms/{roomId}")
public class MessageController {
  private final MessageService service;

  public MessageController(MessageService service) {
    this.service = service;
  }

  @PostMapping("/messages")
  public ResponseEntity<Message> send(
      @PathVariable Long roomId,
      @RequestBody MessageService.MessageSendRequest request,
      Authentication auth) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(service.send(roomId, auth.getName(), request));
  }

  @GetMapping("/questions")
  public List<MessageService.MessageView> questions(
      @PathVariable Long roomId, Authentication auth) {
    return service.questions(roomId, auth.getName());
  }

  @GetMapping("/discussions")
  public List<MessageService.MessageView> discussions(
      @PathVariable Long roomId, Authentication auth) {
    return service.discussions(roomId, auth.getName());
  }

  @GetMapping("/questions/{questionId}/answers")
  public List<MessageService.MessageView> answers(
      @PathVariable Long roomId, @PathVariable Long questionId, Authentication auth) {
    return service.answers(roomId, questionId, auth.getName());
  }
}
