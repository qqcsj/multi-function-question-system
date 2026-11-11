package com.pkuse.backend.user;

import com.pkuse.backend.auth.UserAccount;
import com.pkuse.backend.auth.UserAccountRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class UserService {
  private final UserAccountRepository repository;

  public UserService(UserAccountRepository repository) {
    this.repository = repository;
  }

  public UserProfile getProfile(String username) {
    return toProfile(getAccount(username));
  }

  public UserProfile updateProfile(String username, UserProfileRequest request) {
    UserAccount account = getAccount(username);
    String displayName =
        request.displayName() == null
            ? account.getDisplayName()
            : validateDisplayName(request.displayName());
    String studentId =
        request.studentId() == null
            ? account.getStudentId()
            : request.studentId().isBlank() ? null : validateStudentId(request.studentId());
    account.updateProfile(displayName, studentId);
    repository.save(account);
    return toProfile(account);
  }

  private UserAccount getAccount(String username) {
    return repository
        .findByUsername(username)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "user not found"));
  }

  private static UserProfile toProfile(UserAccount account) {
    return new UserProfile(account.getUsername(), account.getDisplayName(), account.getStudentId());
  }

  private static String validateDisplayName(String displayName) {
    if (displayName.isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "displayName must not be blank");
    }
    if (displayName.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "displayName must be at most 64 characters");
    }
    return displayName;
  }

  private static String validateStudentId(String studentId) {
    if (studentId != null && studentId.length() > 64) {
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "studentId must be at most 64 characters");
    }
    return studentId;
  }

  public record UserProfile(String username, String displayName, String studentId) {}

  public record UserProfileRequest(String displayName, String studentId) {}
}
