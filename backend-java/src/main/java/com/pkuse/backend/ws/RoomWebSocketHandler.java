package com.pkuse.backend.ws;

import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Component
public class RoomWebSocketHandler extends TextWebSocketHandler {
  private final RoomConnectionRegistry registry;

  public RoomWebSocketHandler(RoomConnectionRegistry registry) {
    this.registry = registry;
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) throws Exception {
    String username =
        (String) session.getAttributes().get(WsHandshakeInterceptor.USERNAME_ATTRIBUTE);
    if (username == null) {
      session.close(CloseStatus.POLICY_VIOLATION);
      return;
    }
    registry.register(username, session);
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    String username =
        (String) session.getAttributes().get(WsHandshakeInterceptor.USERNAME_ATTRIBUTE);
    if (username != null) {
      registry.unregister(username, session);
    }
    registry.unsubscribe(session);
  }
}
