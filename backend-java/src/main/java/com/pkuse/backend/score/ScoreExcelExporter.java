package com.pkuse.backend.score;

import com.pkuse.backend.auth.*;
import com.pkuse.backend.message.*;
import com.pkuse.backend.room.*;
import java.io.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ScoreExcelExporter {
  private static final DateTimeFormatter TIME =
      DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.of("Asia/Shanghai"));
  private final MessageRepository messages;
  private final RoomMemberRepository members;
  private final UserAccountRepository users;

  public ScoreExcelExporter(
      MessageRepository messages, RoomMemberRepository members, UserAccountRepository users) {
    this.messages = messages;
    this.members = members;
    this.users = users;
  }

  public byte[] export(String course, List<Room> rooms, List<ScoreRecord> records, boolean lesson) {
    Map<Long, Message> questions = new LinkedHashMap<>();
    Map<Long, Message> answers = new LinkedHashMap<>();
    for (Room room : rooms) {
      messages
          .findByRoomIdAndTypeCodeOrderByIdAsc(room.getId(), 2)
          .forEach(q -> questions.put(q.getId(), q));
      messages
          .findByRoomIdAndTypeCodeOrderByIdAsc(room.getId(), 1)
          .forEach(a -> answers.put(a.getId(), a));
    }
    Set<String> names = new HashSet<>();
    answers.values().forEach(a -> names.add(a.getUsername()));
    records.forEach(r -> names.add(r.getStudentId()));
    Set<String> joined =
        members.findByRoomIdIn(rooms.stream().map(Room::getId).toList()).stream()
            .map(RoomMember::getUsername)
            .collect(Collectors.toSet());
    Set<String> allNames = new HashSet<>(joined);
    allNames.addAll(names);
    Map<String, UserAccount> profiles =
        users.findByUsernameIn(allNames).stream()
            .collect(Collectors.toMap(UserAccount::getUsername, u -> u));
    joined.stream()
        .filter(n -> profiles.containsKey(n) && profiles.get(n).getRole() == Roles.STUDENT)
        .forEach(names::add);
    List<String> roster =
        names.stream()
            .sorted(
                Comparator.comparing((String n) -> studentId(profiles.get(n)))
                    .thenComparing(n -> n))
            .toList();
    Map<String, Room> roomMap =
        rooms.stream().collect(Collectors.toMap(r -> r.getId().toString(), r -> r));
    // Keep scores whose old question/answer text is unavailable in the totals and detail sheet.
    List<String> units =
        lesson
            ? new ArrayList<>(questions.keySet().stream().map(Object::toString).toList())
            : new ArrayList<>(rooms.stream().map(r -> r.getId().toString()).toList());
    records.forEach(
        r -> {
          String key = lesson ? r.getQuestionId() : r.getRoomId();
          if (!units.contains(key)) units.add(key);
        });
    if (units.size() > 16380 || roster.size() > 1048570)
      throw new ResponseStatusException(
          HttpStatus.BAD_REQUEST, "export exceeds Excel sheet limits");
    try (var book = new XSSFWorkbook();
        var out = new ByteArrayOutputStream()) {
      String title = lesson ? "本节课成绩 · " + rooms.getFirst().getName() : "学期成绩 · " + course;
      List<String> headers = new ArrayList<>(List.of("学号", "姓名", "账号"));
      for (int i = 0; i < units.size(); i++) {
        String key = units.get(i);
        Room room = roomMap.get(key);
        headers.add(
            lesson
                ? "第" + (i + 1) + "题得分"
                : "第"
                    + (i + 1)
                    + "次课\n"
                    + (room == null
                        ? "历史课堂 " + key
                        : room.getName() + "\n" + TIME.format(room.getCreatedAt())));
      }
      headers.add(lesson ? "本节课合计" : "学期累计");
      Sheet summary =
          sheet(
              book,
              lesson ? "本节课成绩" : "学期成绩",
              title,
              "课程班 ID：" + course + "　导出时间：" + TIME.format(Instant.now()) + "（北京时间）",
              lesson
                  ? "未评分与未作答不计入合计；本表为当前已记录加分，不代表百分制成绩。"
                  : "同一课程班 ID 代表一个学期；每个课堂房间计为一次课，按创建时间排序。累计仅含已记录加分。",
              headers);
      int row = 5;
      for (String name : roster) {
        Row line = summary.createRow(row++);
        identity(line, name, profiles.get(name));
        int total = 0;
        for (int i = 0; i < units.size(); i++) {
          String unit = units.get(i);
          List<ScoreRecord> matching =
              records.stream()
                  .filter(
                      r ->
                          r.getStudentId().equals(name)
                              && unit.equals(lesson ? r.getQuestionId() : r.getRoomId()))
                  .toList();
          int points = matching.stream().mapToInt(ScoreRecord::getPoints).sum();
          total += points;
          Cell cell = line.createCell(3 + i);
          if (!matching.isEmpty()) cell.setCellValue(points);
          else {
            boolean submitted =
                answers.values().stream()
                    .anyMatch(
                        a ->
                            a.getUsername().equals(name)
                                && unit.equals(
                                    lesson
                                        ? String.valueOf(a.getReplyToId())
                                        : a.getRoomId().toString()));
            cell.setCellValue(submitted ? "未评分" : "未作答");
          }
        }
        line.createCell(headers.size() - 1).setCellValue(total);
      }
      finish(summary, headers.size(), row);
      List<String> detailHeaders =
          List.of("学号", "姓名", "账号", "课堂", "课堂创建时间", "题号", "题目", "回答", "得分", "评分时间");
      Sheet detail =
          sheet(
              book,
              "评分明细",
              "评分明细",
              "课程班 ID：" + course,
              "时间为北京时间；未评分表示已有回答但未记录加分；删除的评分不计入成绩。",
              detailHeaders);
      Map<String, ScoreRecord> byAnswer =
          records.stream().collect(Collectors.toMap(ScoreRecord::getAnswerId, r -> r, (a, b) -> a));
      Set<String> exported = new HashSet<>();
      row = 5;
      for (Message answer : answers.values()) {
        String id = answer.getId().toString();
        ScoreRecord score = byAnswer.get(id);
        detailRow(
            detail.createRow(row++),
            answer.getUsername(),
            profiles,
            roomMap.get(answer.getRoomId().toString()),
            answer.getReplyToId(),
            questions,
            answer.getContent(),
            score);
        exported.add(id);
      }
      for (ScoreRecord score : records) {
        if (exported.contains(score.getAnswerId())) continue;
        detailRow(
            detail.createRow(row++),
            score.getStudentId(),
            profiles,
            roomMap.get(score.getRoomId()),
            Long.valueOf(score.getQuestionId()),
            questions,
            "原回答不可用",
            score);
      }
      detail.setColumnWidth(6, 48 * 256);
      detail.setColumnWidth(7, 64 * 256);
      finish(detail, detailHeaders.size(), row);
      book.write(out);
      return out.toByteArray();
    } catch (IOException ex) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "excel export failed");
    }
  }

  private void detailRow(
      Row row,
      String name,
      Map<String, UserAccount> profiles,
      Room room,
      Long questionId,
      Map<Long, Message> questions,
      String answer,
      ScoreRecord score) {
    identity(row, name, profiles.get(name));
    text(row, 3, room == null ? "历史课堂" : room.getName() + "（ID " + room.getId() + "）");
    text(row, 4, room == null ? "" : TIME.format(room.getCreatedAt()));
    List<Long> roomQuestions =
        questions.values().stream()
            .filter(q -> room != null && q.getRoomId().equals(room.getId()))
            .map(Message::getId)
            .toList();
    int index = roomQuestions.indexOf(questionId);
    text(row, 5, index < 0 ? "历史题目 " + questionId : "第" + (index + 1) + "题");
    text(
        row,
        6,
        questions.containsKey(questionId) ? questions.get(questionId).getContent() : "原题目不可用");
    text(row, 7, answer);
    if (score == null) text(row, 8, "未评分");
    else row.createCell(8).setCellValue(score.getPoints());
    text(row, 9, score == null ? "" : TIME.format(score.getAwardedAt()));
  }

  private static String studentId(UserAccount profile) {
    return profile == null || profile.getStudentId() == null ? "" : profile.getStudentId();
  }

  private static void identity(Row row, String name, UserAccount profile) {
    text(row, 0, studentId(profile));
    text(row, 1, profile == null ? name : profile.getDisplayName());
    text(row, 2, name);
  }

  private static void text(Row row, int column, String value) {
    // Explicit string cells preserve leading-zero IDs and never execute submitted text as formulas.
    row.createCell(column).setCellValue(value == null ? "" : value);
  }

  private Sheet sheet(
      XSSFWorkbook book,
      String name,
      String title,
      String meta,
      String note,
      List<String> headers) {
    Sheet sheet = book.createSheet(name);
    sheet.setDisplayGridlines(false);
    text(sheet.createRow(0), 0, title);
    var titleStyle = book.createCellStyle();
    var titleFont = book.createFont();
    titleFont.setFontHeightInPoints((short) 16);
    titleFont.setBold(true);
    titleStyle.setFont(titleFont);
    sheet.getRow(0).getCell(0).setCellStyle(titleStyle);
    sheet.getRow(0).setHeightInPoints(28);
    text(sheet.createRow(1), 0, meta);
    text(sheet.createRow(2), 0, note);
    sheet.addMergedRegion(new CellRangeAddress(0, 0, 0, headers.size() - 1));
    sheet.addMergedRegion(new CellRangeAddress(1, 1, 0, headers.size() - 1));
    sheet.addMergedRegion(new CellRangeAddress(2, 2, 0, headers.size() - 1));
    Row header = sheet.createRow(4);
    header.setHeightInPoints(56);
    var style = book.createCellStyle();
    style.setFillForegroundColor(IndexedColors.LIGHT_TURQUOISE.getIndex());
    style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
    style.setWrapText(true);
    style.setVerticalAlignment(VerticalAlignment.CENTER);
    var font = book.createFont();
    font.setBold(true);
    style.setFont(font);
    for (int i = 0; i < headers.size(); i++) {
      text(header, i, headers.get(i));
      header.getCell(i).setCellStyle(style);
      sheet.setColumnWidth(i, (i < 3 ? 20 : 26) * 256);
    }
    return sheet;
  }

  private void finish(Sheet sheet, int columns, int rows) {
    var body = sheet.getWorkbook().createCellStyle();
    body.setWrapText(true);
    body.setVerticalAlignment(VerticalAlignment.TOP);
    for (int i = 5; i < rows; i++) {
      Row row = sheet.getRow(i);
      int lines = 1;
      for (Cell cell : row) {
        cell.setCellStyle(body);
        if (cell.getCellType() == CellType.STRING) {
          int capacity = Math.max(1, sheet.getColumnWidth(cell.getColumnIndex()) / 256);
          int cellLines = 0;
          for (String part : cell.getStringCellValue().split("\n", -1)) {
            int width = part.codePoints().map(c -> c > 255 ? 2 : 1).sum();
            cellLines += Math.max(1, (width + capacity - 1) / capacity);
          }
          lines = Math.max(lines, cellLines);
        }
      }
      row.setHeightInPoints(Math.min(409, Math.max(30, lines * 16 + 8)));
    }
    sheet.createFreezePane(3, 5);
    sheet.setAutoFilter(new CellRangeAddress(4, Math.max(4, rows - 1), 0, columns - 1));
    sheet.getPrintSetup().setLandscape(true);
    sheet.setFitToPage(true);
    sheet.getPrintSetup().setFitWidth((short) 1);
    sheet.getPrintSetup().setFitHeight((short) 0);
    sheet.setRepeatingRows(new CellRangeAddress(0, 4, -1, -1));
  }
}
