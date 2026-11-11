package com.pkuse.backend.message;

import org.springframework.data.jpa.repository.JpaRepository;

public interface MessageRepository extends JpaRepository<Message, Long> {
  boolean existsByUsernameAndTypeCodeAndReplyToId(String username, int typeCode, Long replyToId);
}
