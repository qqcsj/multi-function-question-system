package com.pkuse.backend.auth;

import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {
  private final UserAccountRepository repository;
  private final PasswordEncoder passwordEncoder;
  private final JwtService jwtService;

  public AuthService(
      UserAccountRepository repository, PasswordEncoder passwordEncoder, JwtService jwtService) {
    this.repository = repository;
    this.passwordEncoder = passwordEncoder;
    this.jwtService = jwtService;
  }

  public LoginResult register(RegisterRequest request) {
    String username = validateUsername(request.username());
    String password = validatePassword(request.password());
    if (repository.existsByUsername(username)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "username is already taken");
    }
    UserAccount account =
        repository.saveAndFlush(new UserAccount(username, passwordEncoder.encode(password)));
    return new LoginResult(
        account.getUsername(),
        account.getRegisteredAt(),
        jwtService.issueToken(account.getUsername(), account.getRole()));
  }

  public LoginResult login(LoginRequest request) {
    String password = request.password() == null ? "" : request.password();
    UserAccount account =
        repository.findByUsername(request.username()).orElseThrow(() -> invalidCredentials());
    if (!passwordEncoder.matches(password, account.getPasswordHash())) {
      throw invalidCredentials();
    }
    String token = jwtService.issueToken(account.getUsername(), account.getRole());
    return new LoginResult(account.getUsername(), account.getRegisteredAt(), token);
  }

  private static ResponseStatusException invalidCredentials() {
    return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid username or password");
  }

  private static String validateUsername(String username) {
    if (username == null || !username.matches("[A-Za-z0-9_]{3,32}")) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "username must be 3-32 letters, digits or underscores");
    }
    return username;
  }

  private static String validatePassword(String password) {
    if (password == null || password.length() < 6 || password.length() > 64) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "password must be 6-64 characters");
    }
    return password;
  }

  public record RegisterRequest(String username, String password) {}

  public record LoginRequest(String username, String password) {}

  public record LoginResult(String username, Instant registeredAt, String token) {}
}
