package com.pkuse.backend.auth;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserAccountRepository extends JpaRepository<UserAccount, Long> {
  @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
  @org.springframework.data.jpa.repository.Query(
      "select u from UserAccount u where u.username = :username")
  Optional<UserAccount> lockByUsername(
      @org.springframework.data.repository.query.Param("username") String username);

  java.util.List<UserAccount> findByUsernameIn(java.util.Collection<String> usernames);

  boolean existsByUsername(String username);

  Optional<UserAccount> findByUsername(String username);
}
