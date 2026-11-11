package com.pkuse.backend.auth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.Getter;

@Getter
@Entity
@Table(name = "user_accounts")
public class UserAccount {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, unique = true, length = 64)
  private String username;

  @Column(name = "display_name", nullable = false, length = 64)
  private String displayName;

  @Column(name = "student_id", length = 64)
  private String studentId;

  @Column(name = "password_hash", nullable = false, length = 100)
  private String passwordHash;

  @Column(name = "registered_at", nullable = false)
  private Instant registeredAt;

  @Column(name = "role_code", nullable = false)
  private int roleCode;

  protected UserAccount() {}

  public UserAccount(String username, String passwordHash, Roles role) {
    this.username = username;
    this.passwordHash = passwordHash;
    this.roleCode = role == null ? Roles.STUDENT.getCode() : role.getCode();
    this.displayName = username;
    this.registeredAt = Instant.now();
  }

  public Roles getRole() {
    return Roles.getRole(roleCode).orElse(Roles.STUDENT);
  }

  public void updateProfile(String displayName, String studentId) {
    this.displayName = displayName;
    this.studentId = studentId;
  }
}
