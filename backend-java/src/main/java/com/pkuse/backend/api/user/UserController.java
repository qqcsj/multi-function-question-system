package com.pkuse.backend.api.user;

import com.pkuse.backend.user.UserService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {
  private final UserService userService;

  public UserController(UserService userService) {
    this.userService = userService;
  }

  @GetMapping("/me")
  public UserService.UserProfile me(Authentication auth) {
    return userService.getProfile(auth.getName());
  }

  @PutMapping("/me")
  public UserService.UserProfile updateMe(
      @RequestBody UserService.UserProfileRequest request, Authentication auth) {
    return userService.updateProfile(auth.getName(), request);
  }
}
