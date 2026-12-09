package com.pkuse.backend.message;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MessageRepository extends JpaRepository<Message, Long> {
  List<Message> findByRoomIdOrderByIdAsc(Long roomId);

  org.springframework.data.domain.Page<Message>
      findByRoomIdAndCreatedAtGreaterThanEqualAndCreatedAtLessThanOrderByIdAsc(
          Long roomId,
          java.time.Instant from,
          java.time.Instant to,
          org.springframework.data.domain.Pageable page);

  java.util.List<Message> findByArchivedAtIsNullAndCreatedAtBefore(java.time.Instant before);

  boolean existsByUsernameAndTypeCodeAndReplyToId(String username, int typeCode, Long replyToId);

  List<Message> findByRoomIdAndTypeCodeOrderByIdAsc(Long roomId, int typeCode);

  List<Message> findByRoomIdAndTypeCodeAndReplyToIdOrderByIdAsc(
      Long roomId, int typeCode, Long replyToId);
}
