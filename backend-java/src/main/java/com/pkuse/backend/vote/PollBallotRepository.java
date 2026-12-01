package com.pkuse.backend.vote;

import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PollBallotRepository extends JpaRepository<PollBallot, Long> {
  Optional<PollBallot> findByPollIdAndUsername(Long pollId, String username);

  List<PollBallot> findByPollId(Long pollId);

  boolean existsByPollId(Long pollId);
}
