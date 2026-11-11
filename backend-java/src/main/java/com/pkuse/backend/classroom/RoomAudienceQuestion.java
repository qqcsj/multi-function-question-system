package com.pkuse.backend.classroom;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.time.Instant;

@Entity
public class RoomAudienceQuestion {
    @Id
    private String id;
    private String roomId;
    private String studentId;
    @Column(length = 500, nullable = false)
    private String content;
    private Instant createdAt;

    protected RoomAudienceQuestion() {}

    RoomAudienceQuestion(String id, String roomId, String studentId, String content) {
        this.id = id;
        this.roomId = roomId;
        this.studentId = studentId;
        this.content = content;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getRoomId() { return roomId; }
    public String getStudentId() { return studentId; }
    public String getContent() { return content; }
    public Instant getCreatedAt() { return createdAt; }
}
