package com.pkuse.backend.auth;

import java.util.Objects;
import java.util.Optional;
import lombok.Getter;
import org.jspecify.annotations.NonNull;

public enum Roles {
  ADMIN("ADMIN", 0),
  TEACHER("TEACHER", 1),
  STUDENT("STUDENT", 2);
  @Getter private final String type;
  @Getter private final int code;
  private static final Roles[] roles = values();

  Roles(String type, int code) {
    this.type = type;
    this.code = code;
  }

  public static Optional<Roles> getRole(int code) {
    for (var role : roles) {
      if (role.code == code) return Optional.of(role);
    }
    return Optional.empty();
  }

  public static Optional<Roles> getRole(@NonNull String type) {
    Objects.requireNonNull(type);
    String typeUpper = type.toUpperCase();
    for (var role : roles) {
      if (typeUpper.equals(role.type)) return Optional.of(role);
    }
    return Optional.empty();
  }
}
