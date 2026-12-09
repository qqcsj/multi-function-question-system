package com.pkuse.backend.ai;

import java.util.*;
import org.springframework.data.jpa.repository.*;

public interface AiTaskRepository extends JpaRepository<AiTask, Long> {
  List<AiTask> findByStatusOrderByIdAsc(
      String status, org.springframework.data.domain.Pageable page);

  List<AiTask> findByUsernameAndRoomIdOrderByIdDesc(
      String username, Long roomId, org.springframework.data.domain.Pageable page);

  long countByUsernameAndStatusIn(String user, Collection<String> states);

  @Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
  @Query("select t from AiTask t where t.id=:id")
  Optional<AiTask> lockById(@org.springframework.data.repository.query.Param("id") Long id);
}
