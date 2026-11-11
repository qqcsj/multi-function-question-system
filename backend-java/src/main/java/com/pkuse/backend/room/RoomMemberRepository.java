package com.pkuse.backend.room;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RoomMemberRepository extends JpaRepository<RoomMember, RoomMemberId> {
  boolean existsByRoomIdAndUsername(Long roomId, String username);
}
