package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.*;

import com.pkuse.backend.auth.JwtService;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "app.jobs.enabled=false",
      "spring.datasource.url=jdbc:h2:mem:history_http;DB_CLOSE_DELAY=-1"
    })
class HistoryHttpExportTests {
  @LocalServerPort int port;
  @Autowired JwtService jwt;
  @Autowired RoomRepository rooms;
  @Autowired RoomMemberRepository members;
  @Autowired MessageRepository messages;

  @Test
  void authenticatedCsvStreamCompletesAcrossDatabasePagesAndRejectsOtherMembers() throws Exception {
    String owner = "owner" + UUID.randomUUID().toString().substring(0, 8);
    Room room =
        rooms.saveAndFlush(
            new Room(
                "历史下载",
                null,
                RoomMode.CLASSROOM,
                RoomState.IN_PROGRESS,
                owner,
                false,
                true,
                true,
                null));
    members.saveAndFlush(new RoomMember(room.getId(), owner));
    List<Message> rows = new ArrayList<>();
    for (int i = 0; i < 201; i++)
      rows.add(new Message(room.getId(), owner, MessageType.DISCUSSION, "消息 " + i, null));
    messages.saveAllAndFlush(rows);
    URI uri =
        URI.create("http://127.0.0.1:" + port + "/api/rooms/" + room.getId() + "/history/export");
    try (var client = HttpClient.newHttpClient()) {
      var response =
          client.send(
              HttpRequest.newBuilder(uri)
                  .timeout(Duration.ofSeconds(8))
                  .header("Authorization", "Bearer " + jwt.issueToken(owner, "TEACHER"))
                  .GET()
                  .build(),
              HttpResponse.BodyHandlers.ofString(java.nio.charset.StandardCharsets.UTF_8));
      assertEquals(200, response.statusCode());
      assertTrue(response.body().startsWith("\ufeff"));
      assertTrue(response.body().contains("\"消息 200\""));
      assertEquals(202, response.body().lines().count());
      members.saveAndFlush(new RoomMember(room.getId(), "anotherMember"));
      var denied =
          client.send(
              HttpRequest.newBuilder(uri)
                  .timeout(Duration.ofSeconds(8))
                  .header("Authorization", "Bearer " + jwt.issueToken("anotherMember", "STUDENT"))
                  .GET()
                  .build(),
              HttpResponse.BodyHandlers.ofString());
      assertEquals(403, denied.statusCode());
      var anonymous =
          client.send(
              HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8)).GET().build(),
              HttpResponse.BodyHandlers.ofString());
      assertEquals(401, anonymous.statusCode());
    }
  }
}
