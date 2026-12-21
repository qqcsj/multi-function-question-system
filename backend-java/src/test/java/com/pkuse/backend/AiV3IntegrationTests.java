package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.pkuse.backend.ai.*;
import com.pkuse.backend.auth.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "app.jobs.enabled=false",
      "ai.service.api-key=v3-integration-service-key",
      "spring.datasource.url=jdbc:h2:mem:ai_v3_integration;DB_CLOSE_DELAY=-1"
    })
@AutoConfigureMockMvc
class AiV3IntegrationTests {
  private static final AtomicReference<String> scope = new AtomicReference<>();
  private static final AtomicReference<String> key = new AtomicReference<>();
  private static final AtomicReference<byte[]> body = new AtomicReference<>();
  private static final AtomicReference<String> query = new AtomicReference<>();
  private static final AtomicInteger status = new AtomicInteger(200), hits = new AtomicInteger();
  private static final AtomicReference<CountDownLatch> gate = new AtomicReference<>();
  private static final HttpServer server = server();

  static HttpServer server() {
    try {
      var server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
      server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
      server.createContext(
          "/",
          exchange -> {
            hits.incrementAndGet();
            scope.set(exchange.getRequestHeaders().getFirst("X-Scope-ID"));
            key.set(exchange.getRequestHeaders().getFirst("X-Service-Key"));
            body.set(exchange.getRequestBody().readAllBytes());
            query.set(exchange.getRequestURI().getRawQuery());
            String path = exchange.getRequestURI().getPath();
            if (path.endsWith("/qa/stream") && status.get() == 200) {
              exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
              exchange.sendResponseHeaders(200, 0);
              try (var output = exchange.getResponseBody()) {
                output.write(
                    "event: meta\ndata: {\"provisional\":true}\n\n"
                        .getBytes(StandardCharsets.UTF_8));
                output.flush();
                CountDownLatch latch = gate.get();
                if (latch != null)
                  try {
                    latch.await(5, TimeUnit.SECONDS);
                  } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                  }
                output.write(
                    "event: delta\ndata: {\"text\":\"临时回答\"}\n\nevent: done\ndata: {\"answer\":\"最终回答\",\"sources\":[],\"grounded\":false,\"refused\":false}\n\n"
                        .getBytes(StandardCharsets.UTF_8));
                output.flush();
              }
              return;
            }
            String result =
                status.get() == 200
                    ? "{\"documents\":[],\"id\":\"job-1\",\"status\":\"pending\"}"
                    : "{\"private\":\"upstream-secret-diagnostic\"}";
            byte[] bytes = result.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status.get(), bytes.length);
            try (var output = exchange.getResponseBody()) {
              output.write(bytes);
            }
          });
      server.start();
      return server;
    } catch (IOException ex) {
      throw new ExceptionInInitializerError(ex);
    }
  }

  @DynamicPropertySource
  static void address(DynamicPropertyRegistry registry) {
    registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + server.getAddress().getPort());
  }

  @AfterAll
  static void stop() {
    server.stop(0);
  }

  @LocalServerPort int port;
  @Autowired MockMvc mvc;
  @Autowired RoomRepository rooms;
  @Autowired RoomMemberRepository members;
  @Autowired UserAccountRepository users;
  @Autowired MessageRepository messages;
  @Autowired JwtService jwt;
  @Autowired AiTaskService tasks;
  @Autowired AiTaskRepository taskRecords;
  @Autowired ObjectMapper json;
  Room room, otherRoom;
  String teacher, student, other;
  String base;

  @BeforeEach
  void setup() {
    status.set(200);
    hits.set(0);
    gate.set(null);
    taskRecords.deleteAll();
    String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
    teacher = "t" + suffix;
    student = "s" + suffix;
    other = "o" + suffix;
    users.save(new UserAccount(teacher, "unused", Roles.TEACHER));
    users.save(new UserAccount(student, "unused", Roles.STUDENT));
    users.save(new UserAccount(other, "unused", Roles.TEACHER));
    room =
        rooms.saveAndFlush(
            new Room(
                "当前课堂",
                null,
                RoomMode.CLASSROOM,
                RoomState.IN_PROGRESS,
                teacher,
                false,
                true,
                true,
                null));
    otherRoom =
        rooms.saveAndFlush(
            new Room(
                "其他课堂",
                null,
                RoomMode.LECTURE,
                RoomState.IN_PROGRESS,
                other,
                false,
                true,
                true,
                null));
    members.saveAndFlush(new RoomMember(room.getId(), teacher));
    members.saveAndFlush(new RoomMember(room.getId(), student));
    members.saveAndFlush(new RoomMember(otherRoom.getId(), other));
    base = "/api/rooms/" + room.getId() + "/ai/v3";
  }

  @Test
  void derivedRoomScopeAndServiceCredentialCannotBeSpoofedByBrowser() throws Exception {
    mvc.perform(
            get(base + "/knowledge/documents")
                .with(user(student).roles("STUDENT"))
                .header("X-Scope-ID", "room:" + otherRoom.getId())
                .header("X-Service-Key", "attacker"))
        .andExpect(status().isOk());
    assertEquals("room:" + room.getId(), scope.get());
    assertEquals("v3-integration-service-key", key.get());
    mvc.perform(
            get("/api/rooms/" + otherRoom.getId() + "/ai/v3/knowledge/documents")
                .with(user(student).roles("STUDENT")))
        .andExpect(status().isForbidden());
    assertEquals(1, hits.get());
  }

  @Test
  void onlyOwnerCanManageDocumentsImportFilesOrAnalyzeActivities() throws Exception {
    mvc.perform(
            post(base + "/knowledge/documents")
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"资料\",\"text\":\"内容\"}"))
        .andExpect(status().isForbidden());
    mvc.perform(delete(base + "/knowledge/documents/doc-1").with(user(student).roles("STUDENT")))
        .andExpect(status().isForbidden());
    mvc.perform(
            post(base + "/activities/jobs")
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isForbidden());
    mvc.perform(get(base + "/jobs/job-1").with(user(student).roles("STUDENT")))
        .andExpect(status().isForbidden());
    assertEquals(0, hits.get());
    mvc.perform(
            post(base + "/knowledge/documents")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"资料\",\"text\":\"内容\"}"))
        .andExpect(status().isOk());
  }

  @Test
  void visualUploadForwardsModeAndBinaryButRejectsUnsupportedModes() throws Exception {
    byte[] image = new byte[] {(byte) 137, 80, 78, 71, 0, 1};
    mvc.perform(
            post(base + "/knowledge/files")
                .param("filename", "流程 & 图.PNG")
                .param("recognition_mode", "vision")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(image))
        .andExpect(status().isOk());
    assertArrayEquals(image, body.get());
    assertTrue(query.get().contains("recognition_mode=vision"));
    assertTrue(query.get().contains("%26"));
    assertEquals("room:" + room.getId(), scope.get());
    for (String mode : List.of("wrong", "text_only")) {
      mvc.perform(
              post(base + "/knowledge/files")
                  .param("filename", "chart.png")
                  .param("recognition_mode", mode)
                  .with(user(teacher).roles("TEACHER"))
                  .contentType(MediaType.APPLICATION_OCTET_STREAM)
                  .content(image))
          .andExpect(status().isBadRequest());
    }
    mvc.perform(
            post(base + "/knowledge/files")
                .param("filename", "notes.txt")
                .param("recognition_mode", "vision")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(image))
        .andExpect(status().isBadRequest());
    mvc.perform(
            post(base + "/knowledge/files")
                .param("filename", "chart.png")
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(image))
        .andExpect(status().isForbidden());
    assertEquals(1, hits.get());
  }

  @Test
  void visualResultsUseMembershipAndTrustedRoomScope() throws Exception {
    mvc.perform(
            get(base + "/knowledge/documents/doc-1/visual-elements")
                .with(user(student).roles("STUDENT"))
                .header("X-Scope-ID", "room:forged"))
        .andExpect(status().isOk());
    assertEquals("room:" + room.getId(), scope.get());
    mvc.perform(
            get("/api/rooms/"
                    + otherRoom.getId()
                    + "/ai/v3/knowledge/documents/doc-1/visual-elements")
                .with(user(student).roles("STUDENT")))
        .andExpect(status().isForbidden());
    assertEquals(1, hits.get());
  }

  @Test
  void fileUploadPreservesBinaryAndEncodesFilename() throws Exception {
    byte[] text = "资料,换行\n与中文".getBytes(StandardCharsets.UTF_8);
    mvc.perform(
            post(base + "/knowledge/files")
                .param("filename", "课件 & 范围.txt")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(text))
        .andExpect(status().isOk());
    assertArrayEquals(text, body.get());
    assertTrue(query.get().contains("%26"));
    assertEquals("room:" + room.getId(), scope.get());
    mvc.perform(
            post(base + "/knowledge/files")
                .param("filename", "program.exe")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content(text))
        .andExpect(status().isBadRequest());
    assertEquals(1, hits.get());
  }

  @Test
  void questionsUseServerModeAndNeverForwardArbitraryReferencesOrScope() throws Exception {
    mvc.perform(
            post(base + "/qa/answer")
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"question\":\"什么是分支？\",\"mode\":\"lecture\",\"scope_id\":\"foreign\",\"references\":[{\"text\":\"fake\"}]}"))
        .andExpect(status().isOk());
    var sent = json.readTree(body.get());
    assertEquals("classroom", sent.get("mode").asString());
    assertTrue(sent.get("require_sources").asBoolean());
    assertNull(sent.get("references"));
    assertNull(sent.get("scope_id"));
    assertEquals(room.getName(), sent.get("topic").asString());
  }

  @Test
  void activityDataComesFromAuthorizedDatabaseRecordsAndHashesIdentities() throws Exception {
    Message question =
        messages.saveAndFlush(
            new Message(room.getId(), teacher, MessageType.QUESTION, "课程问题", null));
    messages.saveAndFlush(
        new Message(room.getId(), student, MessageType.ANSWER, "课程回答", question.getId()));
    messages.saveAndFlush(
        new Message(otherRoom.getId(), other, MessageType.DISCUSSION, "不应被读取的内容", null));
    mvc.perform(
            post(base + "/activities/jobs")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"interactions\":[{\"text\":\"fake\"}]}"))
        .andExpect(status().isOk());
    var sent = json.readTree(body.get());
    assertEquals(2, sent.get("interactions").size());
    assertFalse(new String(body.get(), StandardCharsets.UTF_8).contains("不应被读取"));
    assertFalse(new String(body.get(), StandardCharsets.UTF_8).contains(student));
    assertEquals(64, sent.get("interactions").get(0).get("participant_id").asString().length());
  }

  @Test
  void oversizedActivitiesRequireNarrowerRangeBeforeCallingPython() throws Exception {
    List<Message> items = new ArrayList<>();
    for (int i = 0; i < 301; i++)
      items.add(new Message(room.getId(), student, MessageType.DISCUSSION, "消息 " + i, null));
    messages.saveAllAndFlush(items);
    mvc.perform(
            post(base + "/activities/jobs")
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isBadRequest());
    assertEquals(0, hits.get());
  }

  @Test
  void v3BatchLimitsAreCheckedBeforePersistingAiTask() {
    Message q =
        messages.saveAndFlush(new Message(room.getId(), teacher, MessageType.QUESTION, "问题", null));
    List<Message> answers = new ArrayList<>();
    for (int i = 0; i < 101; i++)
      answers.add(new Message(room.getId(), "a" + i, MessageType.ANSWER, "回答", q.getId()));
    messages.saveAllAndFlush(answers);
    assertThrows(
        ResponseStatusException.class,
        () ->
            tasks.submit(
                room.getId(), teacher, new AiTaskService.Request("viewpoints", q.getId())));
    var task =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    assertEquals("PENDING", task.status());
    assertEquals(1, taskRecords.count());
  }

  @Test
  void upstreamServiceAuthorizationErrorDoesNotInvalidateUserSessionOrLeakBody() throws Exception {
    status.set(401);
    mvc.perform(get(base + "/knowledge/documents").with(user(teacher).roles("TEACHER")))
        .andExpect(status().isBadGateway())
        .andExpect(jsonPath("$.error").value("ai_service_auth_failed"));
    status.set(200);
    mvc.perform(get(base + "/knowledge/documents").with(user(teacher).roles("TEACHER")))
        .andExpect(status().isOk());
  }

  @Test
  void actualHttpSseFlushesEarlyAndRetainsAuthenticationThroughAsyncDispatch() throws Exception {
    CountDownLatch release = new CountDownLatch(1);
    gate.set(release);
    try (var client = HttpClient.newHttpClient()) {
      var request =
          HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + base + "/qa/stream"))
              .timeout(Duration.ofSeconds(8))
              .header("Authorization", "Bearer " + jwt.issueToken(student, "STUDENT"))
              .header("Content-Type", "application/json")
              .POST(
                  HttpRequest.BodyPublishers.ofString(
                      "{\"question\":\"请解释\",\"require_sources\":false}"))
              .build();
      long started = System.nanoTime();
      var response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
      assertEquals(200, response.statusCode());
      try (var reader =
          new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
        assertEquals("event: meta", reader.readLine());
        assertTrue(
            Duration.ofNanos(System.nanoTime() - started).toMillis() < 2000,
            "SSE first event must not wait for the full response");
        assertEquals(1, release.getCount(), "first event must arrive before upstream completes");
        release.countDown();
        String rest = reader.lines().reduce("", (a, b) -> a + "\n" + b);
        assertTrue(rest.contains("event: done"));
        assertTrue(rest.contains("最终回答"));
      }
    } finally {
      release.countDown();
    }
  }
}
