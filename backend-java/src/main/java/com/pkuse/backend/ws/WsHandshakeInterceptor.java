package com.pkuse.backend.ws;

import com.pkuse.backend.auth.JwtService;
import java.util.Map;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Component
public class WsHandshakeInterceptor implements HandshakeInterceptor {
  public static final String USERNAME_ATTRIBUTE = "username";

  private final JwtService jwtService;

  public WsHandshakeInterceptor(JwtService jwtService) {
    this.jwtService = jwtService;
  }

  @Override
  public boolean beforeHandshake(
      @NonNull ServerHttpRequest request,
      @NonNull ServerHttpResponse response,
      @NonNull WebSocketHandler wsHandler,
      @NonNull Map<String, Object> attributes) {
    String token = queryParam(request, "token");
    if (token == null || token.isBlank()) {
      return false;
    }
    try {
      attributes.put(USERNAME_ATTRIBUTE, jwtService.usernameFromToken(token));
      return true;
    } catch (RuntimeException ex) {
      return false;
    }
  }

  @Override
  public void afterHandshake(
      @NonNull ServerHttpRequest request,
      @NonNull ServerHttpResponse response,
      @NonNull WebSocketHandler wsHandler,
      @Nullable Exception exception) {}

  private static String queryParam(ServerHttpRequest request, String name) {
    String query = request.getURI().getQuery();
    if (query == null) {
      return null;
    }
    for (String pair : query.split("&")) {
      int idx = pair.indexOf('=');
      if (idx > 0 && name.equals(pair.substring(0, idx))) {
        return pair.substring(idx + 1);
      }
    }
    return null;
  }
}
