package com.pkuse.backend.api.room;

import com.pkuse.backend.auth.Roles;
import com.pkuse.backend.room.Room;
import com.pkuse.backend.room.RoomService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rooms")
public class RoomController {
  private final RoomService service;

  public RoomController(RoomService service) {
    this.service = service;
  }

  @PostMapping("/create")
  public ResponseEntity<Room> create(
      @RequestBody RoomService.RoomCreationRequest request, Authentication auth) {
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(service.create(request, auth.getName(), roleOf(auth)));
  }

  @PostMapping("/join")
  public ResponseEntity<Room> join(
      @RequestBody RoomService.RoomJoinRequest request, Authentication auth) {
    return ResponseEntity.ok(service.join(request, auth.getName()));
  }

  @PostMapping("/leave")
  public ResponseEntity<RoomService.LeaveResult> leave(Authentication auth) {
    return ResponseEntity.ok(service.leave(auth.getName()));
  }

  @GetMapping("/{roomId}/settings")
  public RoomService.RoomSettings settings(@PathVariable Long roomId, Authentication auth) {
    return service.getSettings(roomId, auth.getName());
  }

  @GetMapping("/{roomId}/code")
  public RoomService.RoomCode code(@PathVariable Long roomId, Authentication auth) {
    return service.getCode(roomId, auth.getName());
  }

  @PutMapping("/{roomId}/settings")
  public RoomService.UpdateResult updateSettings(
      @PathVariable Long roomId,
      @RequestBody RoomService.RoomSettingsRequest request,
      Authentication auth) {
    return service.updateSettings(roomId, auth.getName(), request);
  }

  @PutMapping("/{roomId}/state")
  public RoomService.UpdateResult changeState(
      @PathVariable Long roomId,
      @RequestBody RoomService.StateUpdateRequest request,
      Authentication auth) {
    return service.changeState(roomId, auth.getName(), request);
  }

  @PostMapping("/{roomId}/reopen")
  public RoomService.RoomCode reopen(@PathVariable Long roomId, Authentication auth) {
    return service.reopen(roomId, auth.getName());
  }

  private static Roles roleOf(Authentication auth) {
    if (auth == null) {
      return null;
    }
    for (var authority : auth.getAuthorities()) {
      String value = authority.getAuthority();
      if (value != null && value.startsWith("ROLE_")) {
        var role = Roles.getRole(value.substring("ROLE_".length()));
        if (role.isPresent()) {
          return role.get();
        }
      }
    }
    return null;
  }
}
