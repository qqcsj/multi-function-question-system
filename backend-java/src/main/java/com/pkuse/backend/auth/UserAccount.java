package com.pkuse.backend.auth;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "user_accounts")
public class UserAccount {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, unique = true, length = 64)
  private String username;

  @Column(name = "password_hash", nullable = false, length = 100)
  private String passwordHash;

  @Column(name = "registered_at", nullable = false)
  private Instant registeredAt;

  @Column(name = "role", length = 16)
  private String role;

  protected UserAccount() {}

  public UserAccount(String username, String passwordHash) {
    this(username, passwordHash, "STUDENT");
  }

  public UserAccount(String username, String passwordHash, String role) {
    this.username = username;
    this.passwordHash = passwordHash;
    this.role = role == null || role.isBlank() ? "STUDENT" : role;
    this.registeredAt = Instant.now();
  }

  public Long getId() {
    return id;
  }

  public String getUsername() {
    return username;
  }

  public String getPasswordHash() {
    return passwordHash;
  }

  public Instant getRegisteredAt() {
    return registeredAt;
  }

  public String getRole() {
    return role == null || role.isBlank() ? "STUDENT" : role;
  }
}
