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
}
