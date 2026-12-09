package com.pkuse.backend.room;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RoomMemberRepository extends JpaRepository<RoomMember, RoomMemberId> {
  java.util.List<RoomMember> findByRoomIdIn(java.util.Collection<Long> roomIds);

  boolean existsByRoomIdAndUsername(Long roomId, String username);
}
