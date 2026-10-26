package com.pkuse.backend.classroom;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;

@Entity
public class CourseClass {
    @Id
    private String id;
    private String name;
    private String term;
    private String teacherId;

    protected CourseClass() {}

    CourseClass(String id, String name, String term, String teacherId) {
        this.id = id;
        this.name = name;
        this.term = term;
        this.teacherId = teacherId;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getTerm() { return term; }
    public String getTeacherId() { return teacherId; }
}
