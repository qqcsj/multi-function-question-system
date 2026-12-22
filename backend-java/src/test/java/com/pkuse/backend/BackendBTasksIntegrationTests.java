package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.pkuse.backend.ai.*;
import com.pkuse.backend.auth.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import com.pkuse.backend.score.*;
import com.pkuse.backend.vote.*;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest(
    properties = {
      "app.jobs.enabled=false",
      "app.archive.retention-days=1",
      "ai.service.timeout-ms=300"
    })
@AutoConfigureMockMvc
class BackendBTasksIntegrationTests {
  private static final AtomicInteger upstreamDelay = new AtomicInteger();
  private static final AtomicInteger upstreamStatus = new AtomicInteger(200);
  private static final HttpServer server = server();

  static HttpServer server() {
    try {
      var s = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
      s.createContext(
          "/",
          e -> {
            try {
              Thread.sleep(upstreamDelay.get());
            } catch (InterruptedException ex) {
              Thread.currentThread().interrupt();
            }

            byte[] body =
                "{\"words\":[{\"word\":\"协作\",\"weight\":1}],\"degraded\":true}"
                    .getBytes(StandardCharsets.UTF_8);
            e.sendResponseHeaders(upstreamStatus.get(), body.length);
            e.getResponseBody().write(body);
            e.close();
          });
      s.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
      s.start();
      return s;
    } catch (Exception e) {
      throw new RuntimeException(e);
    }
  }

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", () -> "jdbc:h2:mem:backend_b_tasks;DB_CLOSE_DELAY=-1");
    registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + server.getAddress().getPort());
  }

  @AfterAll
  static void stop() {
    server.stop(0);
  }

  @Autowired RoomRepository rooms;
  @Autowired RoomMemberRepository members;
  @Autowired MessageRepository messages;
  @Autowired UserAccountRepository users;
  @Autowired GroupPollService polls;
  @Autowired ScoreOperations scores;
  @Autowired AiTaskService tasks;
  @Autowired AiTaskRepository taskRepository;
  @Autowired com.pkuse.backend.ws.RoomConnectionRegistry sockets;
  @Autowired RoomMaintenance maintenance;
  @Autowired ScoreRepository scoreRecords;
  @Autowired JdbcTemplate jdbc;
  @Autowired MockMvc mvc;
  String teacher, student, other, course;

  @BeforeEach
  void setup() {
    taskRepository.deleteAll();
    String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    teacher = "t" + suffix;
    student = "s" + suffix;
    other = "o" + suffix;
    course = "c" + suffix;
    users.save(new UserAccount(teacher, "unused", Roles.TEACHER));
    var account = new UserAccount(student, "unused", Roles.STUDENT);
    account.updateProfile("张同学", "00123");
    users.save(account);
    users.save(new UserAccount(other, "unused", Roles.TEACHER));
    upstreamStatus.set(200);
    upstreamDelay.set(0);
  }

  Room room(RoomMode mode) {
    Room room =
        rooms.saveAndFlush(
            new Room(
                "测试房间", null, mode, RoomState.IN_PROGRESS, teacher, false, true, true, course));
    members.save(new RoomMember(room.getId(), teacher));
    members.save(new RoomMember(room.getId(), student));
    return room;
  }

  Message question(Room room) {
    return messages.saveAndFlush(
        new Message(room.getId(), teacher, MessageType.QUESTION, "版本控制？", null));
  }

  Message answer(Room room, Message question) {
    return messages.saveAndFlush(
        new Message(
            room.getId(), student, MessageType.ANSWER, "协作,交流\n换行与\"引号\"", question.getId()));
  }

  GroupPollService.PollRequest pollRequest() {
    return new GroupPollService.PollRequest(
        "方案选择", List.of("甲", "乙", "丙"), 2, Instant.now().plusSeconds(600));
  }

  @Test
  void multiSelectionIsAtomicIdempotentAndRanked() {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    var result =
        polls.select(
            room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0, 2)));
    assertEquals(1, result.options().get(0).votes());
    assertEquals(2, result.ranking().get(1).index());
    polls.select(room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0, 2)));
    assertEquals(1, polls.list(room.getId(), student).getFirst().options().get(0).votes());
    assertThrows(
        ResponseStatusException.class,
        () ->
            polls.select(
                room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0, 1, 2))));
    assertThrows(
        ResponseStatusException.class,
        () -> polls.update(room.getId(), poll.id(), teacher, pollRequest()));
    assertThrows(ResponseStatusException.class, () -> polls.list(room.getId(), other));
    polls.select(room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of()));
    assertEquals(0, polls.list(room.getId(), student).getFirst().options().get(0).votes());
    polls.close(room.getId(), poll.id(), teacher);
    assertThrows(
        ResponseStatusException.class,
        () ->
            polls.select(
                room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(1))));
  }

  @Test
  void pollOptionsCanChangeBeforeVotingAndDeadlineIsEnforced() {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    polls.update(
        room.getId(),
        poll.id(),
        teacher,
        new GroupPollService.PollRequest(
            "调整", List.of("A", "B"), 1, Instant.now().plusSeconds(20)));
    jdbc.update(
        "update group_polls set closes_at=? where id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(1)),
        poll.id());
    assertTrue(polls.list(room.getId(), student).getFirst().closed());
    assertThrows(
        ResponseStatusException.class,
        () ->
            polls.select(
                room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0))));
  }

  @Test
  void pollListReportsExpiredRoomClosedBeforeMaintenance() {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    jdbc.update(
        "update rooms set end_at=? where id=?",
        java.sql.Timestamp.from(Instant.now().minusSeconds(1)),
        room.getId());
    assertTrue(polls.list(room.getId(), student).getFirst().closed());
    assertThrows(
        ResponseStatusException.class,
        () ->
            polls.select(
                room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0))));
  }

  @Test
  void concurrentDuplicateBallotsCountOnce() throws Exception {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    try (var pool = Executors.newFixedThreadPool(2)) {
      var first =
          pool.submit(
              () ->
                  polls.select(
                      room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0))));
      var second =
          pool.submit(
              () ->
                  polls.select(
                      room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0))));
      first.get(10, TimeUnit.SECONDS);
      second.get(10, TimeUnit.SECONDS);
    }
    assertEquals(1, polls.list(room.getId(), teacher).getFirst().options().get(0).votes());
  }

  @Test
  void scoringBatchDeduplicatesChecksOwnershipAndExportsRealExcel() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room), a = answer(room, q);
    var batch =
        scores.batch(
            new ScoreOperations.Batch(course, List.of(a.getId(), a.getId(), 999999L), 3), teacher);
    assertEquals(
        List.of("SUCCESS", "SKIPPED", "FAILED"),
        batch.stream().map(ScoreOperations.Item::status).toList());
    assertEquals(
        "SKIPPED",
        scores
            .batch(new ScoreOperations.Batch(course, List.of(a.getId()), 3), teacher)
            .getFirst()
            .status());
    assertThrows(ResponseStatusException.class, () -> scores.totals(course, other));
    scores.set(a.getId(), course, 5, teacher);
    assertEquals(5, scores.totals(course, teacher).getFirst().totalPoints());
    try (var book = new XSSFWorkbook(new ByteArrayInputStream(scores.excel(course, teacher)))) {
      var row = book.getSheetAt(0).getRow(5);
      assertEquals("张同学", row.getCell(1).getStringCellValue());
      assertEquals("00123", row.getCell(0).getStringCellValue());
      assertEquals(5, row.getCell(4).getNumericCellValue());
    }
    var record = scores.records(course, teacher).getFirst();
    scores.delete(record.getId(), teacher);
    assertTrue(scores.totals(course, teacher).isEmpty());
  }

  @Test
  void lessonAndSemesterExportsSplitScoresAndRetainUnscoredStudents() throws Exception {
    Room first = room(RoomMode.CLASSROOM), second = room(RoomMode.CLASSROOM);
    Message q1 = question(first), q2 = question(first), unanswered = question(first);
    Message q3 = question(second);
    Message a1 = answer(first, q1), a2 = answer(first, q2), a3 = answer(second, q3);
    Message unscored = question(first);
    messages.saveAndFlush(
        new Message(
            first.getId(),
            student,
            MessageType.ANSWER,
            "=HYPERLINK(\"https://example.com\")",
            unscored.getId()));
    String quiet = "quiet" + UUID.randomUUID().toString().substring(0, 8);
    users.save(new UserAccount(quiet, "unused", Roles.STUDENT));
    members.save(new RoomMember(first.getId(), quiet));
    scores.set(a1.getId(), course, 3, teacher);
    scores.set(a2.getId(), course, 5, teacher);
    scores.set(a3.getId(), course, 2, teacher);
    // Archived scores remain in both exports.
    ScoreRecord archived = scores.records(course, teacher).getFirst();
    archived.archive(Instant.now());
    scoreRecords.saveAndFlush(archived);
    try (var book =
        new XSSFWorkbook(
            new ByteArrayInputStream(scores.lessonExcel(course, first.getId(), teacher)))) {
      var sheet = book.getSheet("本节课成绩");
      var row = sheet.getRow(6); // blank student ID sorts before 00123
      assertEquals("00123", row.getCell(0).getStringCellValue());
      assertEquals(3, row.getCell(3).getNumericCellValue());
      assertEquals(5, row.getCell(4).getNumericCellValue());
      assertEquals("未作答", row.getCell(5).getStringCellValue());
      assertEquals("未评分", row.getCell(6).getStringCellValue());
      assertEquals(8, row.getCell(7).getNumericCellValue());
      assertEquals(0, sheet.getRow(5).getCell(7).getNumericCellValue());
      var detail = book.getSheet("评分明细");
      assertEquals(7, detail.getLastRowNum());
      assertEquals("第1题", detail.getRow(5).getCell(5).getStringCellValue());
      assertEquals(q1.getContent(), detail.getRow(5).getCell(6).getStringCellValue());
      assertEquals(
          org.apache.poi.ss.usermodel.CellType.STRING, detail.getRow(7).getCell(7).getCellType());
      assertTrue(detail.getRow(7).getCell(7).getStringCellValue().startsWith("=HYPERLINK"));
      assertEquals("未评分", detail.getRow(7).getCell(8).getStringCellValue());
    }
    try (var book = new XSSFWorkbook(new ByteArrayInputStream(scores.excel(course, teacher)))) {
      var sheet = book.getSheet("学期成绩");
      var row = sheet.getRow(6);
      assertEquals(8, row.getCell(3).getNumericCellValue());
      assertEquals(2, row.getCell(4).getNumericCellValue());
      assertEquals(10, row.getCell(5).getNumericCellValue());
      assertTrue(sheet.getRow(4).getCell(3).getStringCellValue().startsWith("第1次课"));
      assertEquals(8, book.getSheet("评分明细").getLastRowNum());
    }
  }

  @Test
  void scopedExcelRejectsWrongCourseAndUnauthorizedUsersAndSupportsEmptyRoom() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    String path = "/api/courses/" + course + "/scores/rooms/" + room.getId() + "/export.xlsx";
    mvc.perform(get(path).with(user(student).roles("STUDENT"))).andExpect(status().isForbidden());
    mvc.perform(get(path).with(user(other).roles("TEACHER"))).andExpect(status().isForbidden());
    Room foreign =
        rooms.saveAndFlush(
            new Room(
                "其他课",
                null,
                RoomMode.CLASSROOM,
                RoomState.IN_PROGRESS,
                teacher,
                false,
                true,
                true,
                "different" + course));
    mvc.perform(
            get("/api/courses/" + course + "/scores/rooms/" + foreign.getId() + "/export.xlsx")
                .with(user(teacher).roles("TEACHER")))
        .andExpect(status().isBadRequest());
    var result =
        mvc.perform(get(path).with(user(teacher).roles("TEACHER")))
            .andExpect(status().isOk())
            .andReturn();
    try (var book =
        new XSSFWorkbook(new ByteArrayInputStream(result.getResponse().getContentAsByteArray()))) {
      assertEquals(2, book.getNumberOfSheets());
      assertEquals(0, book.getSheetAt(0).getRow(5).getCell(3).getNumericCellValue());
      assertEquals(4, book.getSheet("评分明细").getLastRowNum());
    }
  }

  @Test
  void forgedScoringAndStudentHttpAccessAreRejected() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room), a = answer(room, q);
    assertThrows(
        ResponseStatusException.class,
        () ->
            scores.award(
                new ScoreService.ScoreRequest(
                    course, "999", q.getId().toString(), a.getId().toString(), student, 3),
                teacher));
    mvc.perform(
            post("/api/scores/batch")
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{}"))
        .andExpect(status().isForbidden());
    mvc.perform(get("/api/courses/" + course + "/scores").with(user(other).roles("TEACHER")))
        .andExpect(status().isForbidden());
  }

  @Test
  void historyExportPreservesCsvAndTimeWindowAfterArchival() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room), a = answer(room, q);
    String url = "/api/rooms/" + room.getId() + "/history/export";
    var result =
        mvc.perform(get(url).with(user(teacher).roles("TEACHER")))
            .andExpect(request().asyncStarted())
            .andReturn();
    String csv =
        mvc.perform(asyncDispatch(result))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString(StandardCharsets.UTF_8);
    assertTrue(csv.contains("\"协作,交流\n换行与\"\"引号\"\"\""));
    assertTrue(HistoryController.cell("=1+1").contains("'=1+1"));
    mvc.perform(get(url).with(user(student).roles("STUDENT"))).andExpect(status().isForbidden());
    scores.batch(new ScoreOperations.Batch(course, List.of(a.getId()), 2), teacher);
    room.changeState(RoomState.ENDED);
    rooms.save(room);
    var past = java.sql.Timestamp.from(Instant.now().minus(Duration.ofDays(3)));
    jdbc.update("update messages set created_at=? where room_id=?", past, room.getId());
    jdbc.update("update score_records set awarded_at=? where course_id=?", past, course);
    maintenance.archive();
    assertNotNull(messages.findById(a.getId()).orElseThrow().getArchivedAt());
    assertNotNull(scores.records(course, teacher).getFirst().getArchivedAt());
    assertEquals(2, scores.totals(course, teacher).getFirst().totalPoints());
    mvc.perform(get("/api/rooms/" + room.getId() + "/history").with(user(teacher).roles("TEACHER")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.totalElements").value(2));
  }

  @Test
  void expiryClosesRoomInvalidatesCodeAndBlocksSubmissions() {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    room.setEndAt(Instant.now().minusSeconds(1));
    rooms.save(room);
    maintenance.closeExpired();
    Room ended = rooms.findById(room.getId()).orElseThrow();
    assertEquals(2, ended.getStateCode());
    assertNull(ended.getCode());
    assertThrows(
        ResponseStatusException.class,
        () ->
            polls.select(
                room.getId(), poll.id(), student, new GroupPollService.Selection(Set.of(0))));
  }

  @Test
  void pollEditsPersistQuestionAndRejectExpiredRoomBeforeSchedulerRuns() {
    Room room = room(RoomMode.GROUP);
    var poll = polls.create(room.getId(), teacher, pollRequest());
    polls.update(
        room.getId(),
        poll.id(),
        teacher,
        new GroupPollService.PollRequest("修改后的问题", List.of("一", "二"), 1, null));
    assertEquals("修改后的问题", polls.list(room.getId(), teacher).getFirst().question());
    room.setEndAt(Instant.now().minusSeconds(1));
    rooms.saveAndFlush(room);
    assertThrows(
        ResponseStatusException.class, () -> polls.create(room.getId(), teacher, pollRequest()));
    assertThrows(
        ResponseStatusException.class,
        () -> polls.update(room.getId(), poll.id(), teacher, pollRequest()));
  }

  @Test
  void aiRetriesRespectTheSamePendingLimitAsNewTasks() {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room);
    answer(room, q);
    var failed =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    upstreamStatus.set(503);
    tasks.processOne();
    for (int i = 0; i < 3; i++)
      tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    var error =
        assertThrows(ResponseStatusException.class, () -> tasks.retry(failed.id(), teacher));
    assertEquals(429, error.getStatusCode().value());
    assertEquals("FAILED", tasks.get(failed.id(), teacher).status());
  }

  @Test
  void concurrentAiSubmissionsAcrossRoomsCannotExceedUserLimit() throws Exception {
    List<Room> classes = new ArrayList<>();
    List<Message> questions = new ArrayList<>();
    for (int i = 0; i < 4; i++) {
      Room room = room(RoomMode.CLASSROOM);
      classes.add(room);
      Message q = question(room);
      questions.add(q);
      answer(room, q);
    }
    CountDownLatch start = new CountDownLatch(1);
    List<Future<Boolean>> results = new ArrayList<>();
    try (var pool = Executors.newFixedThreadPool(4)) {
      for (int i = 0; i < 4; i++) {
        final int index = i;
        results.add(
            pool.submit(
                () -> {
                  start.await();
                  try {
                    tasks.submit(
                        classes.get(index).getId(),
                        teacher,
                        new AiTaskService.Request("keywords", questions.get(index).getId()));
                    return true;
                  } catch (ResponseStatusException e) {
                    assertEquals(429, e.getStatusCode().value());
                    return false;
                  }
                }));
      }
      start.countDown();
      int accepted = 0;
      for (var result : results) if (result.get(10, TimeUnit.SECONDS)) accepted++;
      assertEquals(3, accepted);
    }
  }

  @Test
  void aiTasksPersistResultsAndEnforceRetryLimit() {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room);
    answer(room, q);
    var task =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    assertEquals("PENDING", task.status());
    tasks.processOne();
    assertEquals("SUCCEEDED", tasks.get(task.id(), teacher).status());
    assertNotNull(tasks.get(task.id(), teacher).result());
    assertThrows(ResponseStatusException.class, () -> tasks.get(task.id(), student));
    upstreamStatus.set(503);
    var failed =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("viewpoints", q.getId()));
    tasks.processOne();
    assertEquals("FAILED", tasks.get(failed.id(), teacher).status());
    assertEquals("PENDING", tasks.retry(failed.id(), teacher).status());
    tasks.processOne();
    tasks.retry(failed.id(), teacher);
    tasks.processOne();
    assertThrows(ResponseStatusException.class, () -> tasks.retry(failed.id(), teacher));
  }

  @Test
  void lectureRankAndVotesRequireMembership() throws Exception {
    Room room = room(RoomMode.LECTURE);
    Message q = question(room);
    mvc.perform(put("/api/questions/" + q.getId() + "/votes").with(user(student).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.count").value(1));
    mvc.perform(put("/api/questions/" + q.getId() + "/votes").with(user(student).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.count").value(1));
    mvc.perform(
            get("/api/rooms/" + room.getId() + "/questions/ranking")
                .with(user(student).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].questionId").value(q.getId()));
    mvc.perform(
            get("/api/questions/" + q.getId() + "/votes/count").with(user(other).roles("TEACHER")))
        .andExpect(status().isForbidden());
    mvc.perform(
            delete("/api/questions/" + q.getId() + "/votes").with(user(student).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.count").value(0));
  }

  @Test
  void aiTimeoutFailureHistoryAndRestartRecovery() {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room);
    answer(room, q);
    upstreamDelay.set(600);
    var task =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    tasks.processOne();
    assertEquals("AI_HTTP_504", tasks.get(task.id(), teacher).error());
    assertEquals(1, tasks.get(task.id(), teacher).failures().size());
    upstreamDelay.set(0);
    // Simulate a persisted RUNNING task left by a stopped process.
    var interrupted =
        taskRepository.saveAndFlush(
            new AiTask(room.getId(), teacher, "keywords", "{\"texts\":[\"协作\"]}"));
    interrupted.start();
    taskRepository.saveAndFlush(interrupted);
    tasks.recoverInterrupted();
    assertEquals("SERVER_RESTARTED", tasks.get(interrupted.getId(), teacher).error());
    tasks.retry(interrupted.getId(), teacher);
    assertEquals(1, tasks.get(interrupted.getId(), teacher).failures().size());
  }

  @Test
  void taskResultsArePushedOnlyToTheRequestingUser() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room);
    answer(room, q);
    var session = org.mockito.Mockito.mock(org.springframework.web.socket.WebSocketSession.class);
    org.mockito.Mockito.when(session.isOpen()).thenReturn(true);
    sockets.register(teacher, session);
    var task =
        tasks.submit(room.getId(), teacher, new AiTaskService.Request("keywords", q.getId()));
    tasks.processOne();
    var events =
        org.mockito.ArgumentCaptor.forClass(org.springframework.web.socket.WebSocketMessage.class);
    org.mockito.Mockito.verify(session, org.mockito.Mockito.times(2)).sendMessage(events.capture());
    assertTrue(events.getAllValues().getLast().getPayload().toString().contains("SUCCEEDED"));
    assertTrue(events.getAllValues().getLast().getPayload().toString().contains("ai_task"));
    sockets.unregister(teacher, session);
  }

  @Test
  void mergedMessageRulesKeepTeacherAuthorizationActiveAnswersAndExpiry() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    Message q = question(room);
    String url = "/api/rooms/" + room.getId() + "/messages";
    mvc.perform(
            post(url)
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"typeCode\":2,\"content\":\"学生不能冒充教师发题\"}"))
        .andExpect(status().isForbidden());
    room.changeState(RoomState.NOT_STARTED);
    rooms.saveAndFlush(room);
    String answer = "{\"typeCode\":1,\"content\":\"我的回答\",\"replyToId\":" + q.getId() + "}";
    mvc.perform(
            post(url)
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(answer))
        .andExpect(status().isConflict());
    room.changeState(RoomState.IN_PROGRESS);
    rooms.saveAndFlush(room);
    mvc.perform(
            post(url)
                .with(user(student).roles("STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(answer))
        .andExpect(status().isCreated());
    room.setEndAt(Instant.now().minusSeconds(1));
    rooms.saveAndFlush(room);
    mvc.perform(
            post(url)
                .with(user(teacher).roles("TEACHER"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"typeCode\":0,\"content\":\"过期后不再发布\"}"))
        .andExpect(status().isConflict());
  }

  @Test
  void studentCanRecoverOwnAnswerWithoutExposingAnonymousIdentity() throws Exception {
    Room room = room(RoomMode.CLASSROOM);
    room.updateSettings(true, true, true);
    rooms.saveAndFlush(room);
    Message q = question(room);
    answer(room, q);
    String url = "/api/rooms/" + room.getId() + "/questions/" + q.getId() + "/answers";
    mvc.perform(get(url).with(user(student).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].isMine").value(true))
        .andExpect(jsonPath("$[0].username").doesNotExist())
        .andExpect(jsonPath("$[0].displayName").value("匿名"));
    members.save(new RoomMember(room.getId(), other));
    mvc.perform(get(url).with(user(other).roles("STUDENT")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$[0].isMine").value(false));
  }
}
