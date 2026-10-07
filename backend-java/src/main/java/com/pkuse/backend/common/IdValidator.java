package com.pkuse.backend.common;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

public final class IdValidator {
    private IdValidator() {}

    public static void validId(String value, String field) {
        if (value == null || !value.matches("[A-Za-z0-9_-]{1,64}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                field + " must contain 1-64 letters, digits, underscores or hyphens");
        }
    }
}
