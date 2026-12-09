package com.pkuse.backend.ai;

import java.util.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class AiTaskController {
  private final AiTaskService service;

  public AiTaskController(AiTaskService service) {
    this.service = service;
  }

  @PostMapping("/rooms/{roomId}/ai-tasks")
  @ResponseStatus(org.springframework.http.HttpStatus.ACCEPTED)
  public AiTaskService.View submit(
      @PathVariable Long roomId, @RequestBody AiTaskService.Request request, Authentication auth) {
    return service.submit(roomId, auth.getName(), request);
  }

  @GetMapping("/rooms/{roomId}/ai-tasks")
  public List<AiTaskService.View> list(@PathVariable Long roomId, Authentication auth) {
    return service.list(roomId, auth.getName());
  }

  @GetMapping("/ai-tasks/{id}")
  public AiTaskService.View get(@PathVariable Long id, Authentication auth) {
    return service.get(id, auth.getName());
  }

  @PostMapping("/ai-tasks/{id}/retry")
  public AiTaskService.View retry(@PathVariable Long id, Authentication auth) {
    return service.retry(id, auth.getName());
  }
}
