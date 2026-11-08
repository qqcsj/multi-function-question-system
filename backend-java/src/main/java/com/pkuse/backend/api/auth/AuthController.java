package com.pkuse.backend.api.auth;

import com.pkuse.backend.auth.AuthService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
  private final AuthService service;

  public AuthController(AuthService service) {
    this.service = service;
  }

  @PostMapping("/register")
  public ResponseEntity<AuthService.LoginResult> register(
      @RequestBody AuthService.RegisterRequest request) {
    AuthService.LoginResult result = service.register(request);
    return ResponseEntity.status(HttpStatus.CREATED)
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + result.token())
        .body(result);
  }

  @PostMapping("/login")
  public ResponseEntity<AuthService.LoginResult> login(
      @RequestBody AuthService.LoginRequest request) {
    AuthService.LoginResult result = service.login(request);
    return ResponseEntity.ok()
        .header(HttpHeaders.AUTHORIZATION, "Bearer " + result.token())
        .body(result);
  }
}
