package com.pkuse.backend.ws;

import java.io.IOException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;

@Component
public class RoomConnectionRegistry {
  private final ConcurrentHashMap<String, WebSocketSession> userSessions =
      new ConcurrentHashMap<>();
  private final ConcurrentHashMap<Long, Set<WebSocketSession>> roomSessions =
      new ConcurrentHashMap<>();
  private final ConcurrentHashMap<WebSocketSession, Long> sessionRooms = new ConcurrentHashMap<>();

  public void register(String username, WebSocketSession session) {
    WebSocketSession previous = userSessions.put(username, session);
    if (previous != null && previous != session) {
      unsubscribe(previous);
      closeQuietly(previous);
    }
  }

  public void unregister(String username, WebSocketSession session) {
    userSessions.remove(username, session);
  }

  public void subscribe(String username, Long roomId) {
    WebSocketSession session = userSessions.get(username);
    if (session == null) {
      return;
    }
    Long previousRoom = sessionRooms.get(session);
    if (previousRoom != null && !previousRoom.equals(roomId)) {
      removeFromRoom(previousRoom, session);
    }
    roomSessions.computeIfAbsent(roomId, ignored -> ConcurrentHashMap.newKeySet()).add(session);
    sessionRooms.put(session, roomId);
  }

  public void unsubscribe(WebSocketSession session) {
    Long roomId = sessionRooms.remove(session);
    if (roomId != null) {
      removeFromRoom(roomId, session);
    }
  }

  public boolean leave(String username) {
    WebSocketSession session = userSessions.get(username);
    if (session == null) {
      return false;
    }
    if (!sessionRooms.containsKey(session)) {
      return false;
    }
    unsubscribe(session);
    return true;
  }

  public void sendToUser(String user, String payload) {
    WebSocketSession session = userSessions.get(user);
    if (session == null) return;
    synchronized (session) {
      try {
        if (session.isOpen()) session.sendMessage(new TextMessage(payload));
      } catch (IOException | IllegalStateException ex) {
        closeQuietly(session);
      }
    }
  }

  public void broadcast(Long roomId, String payload) {
    Set<WebSocketSession> sessions = roomSessions.get(roomId);
    if (sessions == null || sessions.isEmpty()) {
      return;
    }
    TextMessage message = new TextMessage(payload);
    for (WebSocketSession session : sessions) {
      send(sessions, session, message);
    }
  }

  public void broadcastPerUser(Long roomId, Function<String, String> payloadFor) {
    Set<WebSocketSession> sessions = roomSessions.get(roomId);
    if (sessions == null || sessions.isEmpty()) {
      return;
    }
    for (WebSocketSession session : sessions) {
      String username =
          (String) session.getAttributes().get(WsHandshakeInterceptor.USERNAME_ATTRIBUTE);
      String payload = payloadFor.apply(username);
      if (payload == null) {
        continue;
      }
      send(sessions, session, new TextMessage(payload));
    }
  }

  private void send(Set<WebSocketSession> sessions, WebSocketSession session, TextMessage message) {
    try {
      synchronized (session) {
        if (session.isOpen()) session.sendMessage(message);
      }
    } catch (IOException | IllegalStateException ex) {
      sessions.remove(session);
      sessionRooms.remove(session);
      closeQuietly(session);
    }
  }

  private void removeFromRoom(Long roomId, WebSocketSession session) {
    Set<WebSocketSession> sessions = roomSessions.get(roomId);
    if (sessions != null) {
      sessions.remove(session);
      if (sessions.isEmpty()) {
        roomSessions.remove(roomId);
      }
    }
  }

  private static void closeQuietly(WebSocketSession session) {
    try {
      if (session.isOpen()) {
        session.close();
      }
    } catch (IOException ignored) {
      // ignore close failures
    }
  }
}
