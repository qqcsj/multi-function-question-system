package com.pkuse.backend.room;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RoomRepository extends JpaRepository<Room, Long> {
  @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
  @org.springframework.data.jpa.repository.Query("select r from Room r where r.id = :id")
  Optional<Room> lockById(@org.springframework.data.repository.query.Param("id") Long id);

  java.util.List<Room> findByStateCodeNotAndEndAtLessThanEqual(
      int stateCode, java.time.Instant now);

  boolean existsByCode(String code);

  Optional<Room> findByCode(String code);
}
