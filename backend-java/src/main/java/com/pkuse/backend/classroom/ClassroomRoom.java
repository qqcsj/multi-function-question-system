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
    private boolean open;

    protected ClassroomRoom() {}

    ClassroomRoom(String id, String courseId, String code) {
        this.id = id;
        this.courseId = courseId;
        this.code = code;
        this.open = true;
    }

    public String getId() { return id; }
    public String getCourseId() { return courseId; }
    public String getCode() { return code; }
    public boolean isOpen() { return open; }
    void close() { open = false; }
}
