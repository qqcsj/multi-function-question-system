package com.pkuse.backend.message;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MessageRepository extends JpaRepository<Message, Long> {
  boolean existsByUsernameAndTypeCodeAndReplyToId(String username, int typeCode, Long replyToId);

  List<Message> findByRoomIdAndTypeCodeOrderByIdAsc(Long roomId, int typeCode);

  List<Message> findByRoomIdAndTypeCodeAndReplyToIdOrderByIdAsc(
      Long roomId, int typeCode, Long replyToId);
}
