package com.pkuse.backend.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class DemoTeacherSeeder implements ApplicationRunner {
  private final UserAccountRepository repository;
  private final PasswordEncoder passwordEncoder;
  private final String username;
  private final String password;

  public DemoTeacherSeeder(
      UserAccountRepository repository,
      PasswordEncoder passwordEncoder,
      @Value("${spring.security.user.name:admin}") String username,
      @Value("${spring.security.user.password:test123}") String password) {
    this.repository = repository;
    this.passwordEncoder = passwordEncoder;
    this.username = username;
    this.password = password;
  }

  @Override
  public void run(ApplicationArguments args) {
    if (!repository.existsByUsername(username)) {
      repository.saveAndFlush(
          new UserAccount(username, passwordEncoder.encode(password), "TEACHER"));
    }
  }
}
