package com.pkuse.backend.classroom;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Column;
import java.time.Instant;

@Entity
public class ClassroomQuestion {
    @Id
    private String id;
    private String roomId;
    @Column(length = 500, nullable = false)
    private String content;
    private boolean anonymousToStudents;
    private boolean visibleToStudents;
    private boolean open;
    private Instant createdAt;

    protected ClassroomQuestion() {}

    ClassroomQuestion(String id, String roomId, String content, boolean anonymousToStudents,
                      boolean visibleToStudents) {
        this.id = id;
        this.roomId = roomId;
        this.content = content;
        this.anonymousToStudents = anonymousToStudents;
        this.visibleToStudents = visibleToStudents;
        this.open = true;
        this.createdAt = Instant.now();
    }

    public String getId() { return id; }
    public String getRoomId() { return roomId; }
    public String getContent() { return content; }
    public boolean isAnonymousToStudents() { return anonymousToStudents; }
    public boolean isVisibleToStudents() { return visibleToStudents; }
    public boolean isOpen() { return open; }
    public Instant getCreatedAt() { return createdAt; }
    void close() { open = false; }
    void setVisibleToStudents(boolean visible) { visibleToStudents = visible; }
}
