package com.pkuse.backend.api.message;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice(assignableTypes = MessageController.class)
public class MessageExceptionHandler {

  @ExceptionHandler(ResponseStatusException.class)
  public ResponseEntity<Map<String, Object>> handle(ResponseStatusException ex) {
    HttpStatusCode code = ex.getStatusCode();
    HttpStatus status = HttpStatus.resolve(code.value());
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("status", code.value());
    body.put("error", status == null ? code.toString() : status.getReasonPhrase());
    body.put("reason", ex.getReason());
    return ResponseEntity.status(code).body(body);
  }
}
