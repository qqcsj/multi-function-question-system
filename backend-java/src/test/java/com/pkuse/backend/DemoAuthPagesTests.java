package com.pkuse.backend;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(
    properties = "spring.datasource.url=jdbc:h2:mem:demo_pages_test;DB_CLOSE_DELAY=-1")
class DemoAuthPagesTests {
  @Autowired private MockMvc mvc;

  @Test
  void unauthenticatedRootRedirectsToLoginPage() throws Exception {
    mvc.perform(get("/"))
        .andExpect(status().is3xxRedirection())
        .andExpect(redirectedUrl("/demo/login.html"));
  }

  @Test
  void unauthenticatedProtectedPageRedirectsToLoginPage() throws Exception {
    mvc.perform(get("/some-protected-page"))
        .andExpect(status().is3xxRedirection())
        .andExpect(redirectedUrl("/demo/login.html"));
  }

  @Test
  void loginPageIsPublic() throws Exception {
    mvc.perform(get("/demo/login.html"))
        .andExpect(status().isOk())
        .andExpect(content().string(containsString("/demo/register.html")));
  }

  @Test
  void registerPageIsPublic() throws Exception {
    mvc.perform(get("/demo/register.html"))
        .andExpect(status().isOk())
        .andExpect(content().string(containsString("/demo/login.html")));
  }

  @Test
  void apiUnavailableWithoutTokenReturnsUnauthorized() throws Exception {
    mvc.perform(get("/api/courses/course-1/scores")).andExpect(status().isUnauthorized());
  }
}
