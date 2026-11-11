package com.pkuse.backend.room;

import java.util.Optional;
import lombok.Getter;

public enum RoomState {
  NOT_STARTED(0),
  IN_PROGRESS(1),
  ENDED(2);

  @Getter private final int code;
  private static final RoomState[] states = values();

  RoomState(int code) {
    this.code = code;
  }

  public static Optional<RoomState> getByCode(int code) {
    for (var state : states) {
      if (state.code == code) return Optional.of(state);
    }
    return Optional.empty();
  }
}
