package com.pkuse.backend.vote;

import java.util.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/rooms/{roomId}/polls")
public class GroupPollController {
  private final GroupPollService service;

  public GroupPollController(GroupPollService service) {
    this.service = service;
  }

  @GetMapping
  public List<GroupPollService.PollView> list(@PathVariable Long roomId, Authentication auth) {
    return service.list(roomId, auth.getName());
  }

  @PostMapping
  public GroupPollService.PollView create(
      @PathVariable Long roomId,
      @RequestBody GroupPollService.PollRequest request,
      Authentication auth) {
    return service.create(roomId, auth.getName(), request);
  }

  @PutMapping("/{id}")
  public GroupPollService.PollView update(
      @PathVariable Long roomId,
      @PathVariable Long id,
      @RequestBody GroupPollService.PollRequest request,
      Authentication auth) {
    return service.update(roomId, id, auth.getName(), request);
  }

  @PutMapping("/{id}/ballot")
  public GroupPollService.PollView vote(
      @PathVariable Long roomId,
      @PathVariable Long id,
      @RequestBody GroupPollService.Selection request,
      Authentication auth) {
    return service.select(roomId, id, auth.getName(), request);
  }

  @DeleteMapping("/{id}/ballot")
  public GroupPollService.PollView cancel(
      @PathVariable Long roomId, @PathVariable Long id, Authentication auth) {
    return service.select(roomId, id, auth.getName(), new GroupPollService.Selection(Set.of()));
  }

  @PostMapping("/{id}/close")
  public GroupPollService.PollView close(
      @PathVariable Long roomId, @PathVariable Long id, Authentication auth) {
    return service.close(roomId, id, auth.getName());
  }
}
