package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.pkuse.backend.auth.AuthService;
import com.pkuse.backend.auth.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest
@TestPropertySource(properties = "spring.datasource.url=jdbc:h2:mem:auth_test;DB_CLOSE_DELAY=-1")
@Transactional
class AuthIntegrationTests {
  @Autowired private AuthService auth;
  @Autowired private JwtService jwt;

  @Test
  void registerThenLoginSucceeds() {
    auth.register(new AuthService.AuthRequest("alice_01", "secret123", "STUDENT"));
    AuthService.AuthResult result =
        auth.login(new AuthService.AuthRequest("alice_01", "secret123", "STUDENT"));
    assertEquals("alice_01", result.username());
    assertEquals("alice_01", jwt.usernameFromToken(result.token()));
    assertEquals("STUDENT", jwt.roleFromToken(result.token()));
  }

  @Test
  void duplicateUsernameIsRejected() {
    AuthService.AuthRequest request = new AuthService.AuthRequest("bob_99", "secret123", "STUDENT");
    auth.register(request);
    ResponseStatusException error =
        assertThrows(ResponseStatusException.class, () -> auth.register(request));
    assertEquals(409, error.getStatusCode().value());
  }

  @Test
  void wrongPasswordIsRejected() {
    auth.register(new AuthService.AuthRequest("carol_1", "secret123", "STUDENT"));
    ResponseStatusException error =
        assertThrows(
            ResponseStatusException.class,
            () -> auth.login(new AuthService.AuthRequest("carol_1", "wrong-pass", "STUDENT")));
    assertEquals(401, error.getStatusCode().value());
  }

  @Test
  void unknownUsernameIsRejected() {
    ResponseStatusException error =
        assertThrows(
            ResponseStatusException.class,
            () -> auth.login(new AuthService.AuthRequest("ghost_0", "secret123", "STUDENT")));
    assertEquals(401, error.getStatusCode().value());
  }

  @Test
  void loginWithWrongRoleIsRejected() {
    auth.register(new AuthService.AuthRequest("dave_1", "secret123", "STUDENT"));
    ResponseStatusException error =
        assertThrows(
            ResponseStatusException.class,
            () -> auth.login(new AuthService.AuthRequest("dave_1", "secret123", "TEACHER")));
    assertEquals(401, error.getStatusCode().value());
  }
}
