package com.pkuse.backend.classroom;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(uniqueConstraints = @UniqueConstraint(name = "uk_room_code", columnNames = "code"))
public class ClassroomRoom {
    @Id
    private String id;
    private String courseId;
    @Column(nullable = false, length = 6)
    private String code;
    @Column(length = 16)
    private String mode;
    private boolean open;

    protected ClassroomRoom() {}

    ClassroomRoom(String id, String courseId, String code) {
        this(id, courseId, code, "ANSWER");
    }

    ClassroomRoom(String id, String courseId, String code, String mode) {
        this.id = id;
        this.courseId = courseId;
        this.code = code;
        this.mode = mode;
        this.open = true;
    }

    public String getId() { return id; }
    public String getCourseId() { return courseId; }
    public String getCode() { return code; }
    public String getMode() { return mode == null ? "ANSWER" : mode; }
    public boolean isOpen() { return open; }
    void close() { open = false; }
}
