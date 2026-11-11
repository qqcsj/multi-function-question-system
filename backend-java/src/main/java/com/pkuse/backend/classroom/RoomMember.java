package com.pkuse.backend.classroom;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(uniqueConstraints = @UniqueConstraint(name = "uk_room_member",
    columnNames = {"room_id", "student_id"}))
public class RoomMember {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String roomId;
    private String courseId;
    private String studentId;

    protected RoomMember() {}

    RoomMember(String roomId, String courseId, String studentId) {
        this.roomId = roomId;
        this.courseId = courseId;
        this.studentId = studentId;
    }

    public String getStudentId() { return studentId; }
}
