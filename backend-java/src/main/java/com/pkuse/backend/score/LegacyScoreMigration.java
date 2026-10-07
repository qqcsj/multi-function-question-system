package com.pkuse.backend.score;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class LegacyScoreMigration implements ApplicationRunner {
    public static final String LEGACY_COURSE_ID = "course-1";

    private final JdbcTemplate jdbc;

    public LegacyScoreMigration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        migrate();
    }

    public void migrate() {
        // Earlier demo scores had roomId but no courseId. Keep them under the demo course.
        jdbc.update("UPDATE score_records SET course_id = ? WHERE course_id IS NULL", LEGACY_COURSE_ID);
        // H2's earlier room-only uniqueness would reject reused room IDs in a new semester.
        jdbc.execute("ALTER TABLE score_records DROP CONSTRAINT IF EXISTS uk_score_answer");
    }
}
