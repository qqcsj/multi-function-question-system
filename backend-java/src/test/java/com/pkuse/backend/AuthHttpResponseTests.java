package com.pkuse.backend;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(
    properties = "spring.datasource.url=jdbc:h2:mem:auth_http_test;DB_CLOSE_DELAY=-1")
class AuthHttpResponseTests {
  @Autowired private MockMvc mvc;

  @Test
  void registerErrorIncludesReasonInBody() throws Exception {
    mvc.perform(
            post("/api/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"x\",\"password\":\"secret123\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(
            jsonPath("$.reason").value("username must be 3-32 letters, digits or underscores"));
  }

  @Test
  void loginErrorIncludesReasonInBody() throws Exception {
    mvc.perform(
            post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"ghost_0\",\"password\":\"secret123\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.reason").value("invalid username or password"));
  }

  @Test
  void registerReturnsCreatedAuthResult() throws Exception {
    mvc.perform(
            post("/api/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"username\":\"new_user_01\",\"password\":\"secret123\",\"role\":\"student\"}"))
        .andExpect(status().isCreated())
        .andExpect(jsonPath("$.username").value("new_user_01"))
        .andExpect(jsonPath("$.registeredAt").exists())
        .andExpect(jsonPath("$.token").isString());
  }

  @Test
  void loginReturnsOkAuthResultIgnoringRoleCase() throws Exception {
    mvc.perform(
        post("/api/auth/register")
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"username\":\"new_user_02\",\"password\":\"secret123\",\"role\":\"TEACHER\"}"));

    mvc.perform(
            post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"username\":\"new_user_02\",\"password\":\"secret123\",\"role\":\"teacher\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.username").value("new_user_02"))
        .andExpect(jsonPath("$.registeredAt").exists())
        .andExpect(jsonPath("$.token").isString());
  }

  @Test
  void loginWithMismatchedRoleIsUnauthorized() throws Exception {
    mvc.perform(
        post("/api/auth/register")
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"username\":\"new_user_03\",\"password\":\"secret123\",\"role\":\"student\"}"));

    mvc.perform(
            post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"username\":\"new_user_03\",\"password\":\"secret123\",\"role\":\"teacher\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.reason").value("invalid username or password"));
  }

  @Test
  void registerWithInvalidRoleIsRejected() throws Exception {
    mvc.perform(
            post("/api/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"username\":\"new_user_04\",\"password\":\"secret123\",\"role\":\"root\"}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.reason").value("invalid role"));
  }

  @Test
  void loginWithInvalidRoleIsRejected() throws Exception {
    mvc.perform(
        post("/api/auth/register")
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"username\":\"new_user_05\",\"password\":\"secret123\",\"role\":\"student\"}"));

    mvc.perform(
            post("/api/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"username\":\"new_user_05\",\"password\":\"secret123\",\"role\":\"root\"}"))
        .andExpect(status().isUnauthorized())
        .andExpect(jsonPath("$.reason").value("invalid username or password"));
  }
}
