package com.pkuse.backend.vote;

import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface GroupPollRepository extends JpaRepository<GroupPoll, Long> {
  List<GroupPoll> findByRoomIdOrderByIdDesc(Long roomId);

  @Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
  @Query("select p from GroupPoll p where p.id=:id")
  Optional<GroupPoll> lockById(@org.springframework.data.repository.query.Param("id") Long id);
}
