package com.pkuse.backend.message;

import java.util.Optional;
import lombok.Getter;

public enum MessageType {
  DISCUSSION(0),
  ANSWER(1),
  QUESTION(2);

  @Getter private final int code;
  private static final MessageType[] types = values();

  MessageType(int code) {
    this.code = code;
  }

  public static Optional<MessageType> getByCode(int code) {
    for (var type : types) {
      if (type.code == code) return Optional.of(type);
    }
    return Optional.empty();
  }
}
