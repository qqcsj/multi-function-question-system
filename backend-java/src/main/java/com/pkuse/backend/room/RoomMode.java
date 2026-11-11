package com.pkuse.backend.room;

import com.pkuse.backend.auth.Roles;
import java.util.Optional;
import lombok.Getter;

public enum RoomMode {
  CLASSROOM(0),
  LECTURE(1),
  GROUP(2);

  @Getter private final int code;
  private static final RoomMode[] modes = values();

  RoomMode(int code) {
    this.code = code;
  }

  public static Optional<RoomMode> getByCode(int code) {
    for (var mode : modes) {
      if (mode.code == code) return Optional.of(mode);
    }
    return Optional.empty();
  }

  public boolean canCreateBy(Roles role) {
    return switch (this) {
      case CLASSROOM -> role == Roles.TEACHER;
      case LECTURE, GROUP -> true;
    };
  }
}
