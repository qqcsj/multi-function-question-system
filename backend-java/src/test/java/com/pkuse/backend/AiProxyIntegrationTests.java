package com.pkuse.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.pkuse.backend.ai.AiServiceClient;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class AiProxyIntegrationTests {
    private static final AtomicReference<String> lastBody = new AtomicReference<>();
    private static final HttpServer aiServer = startAiServer();

    @Autowired private MockMvc mvc;

    @DynamicPropertySource
    static void aiServiceAddress(DynamicPropertyRegistry registry) {
        registry.add("ai.service.base-url",
            () -> "http://127.0.0.1:" + aiServer.getAddress().getPort());
        registry.add("spring.datasource.url",
            () -> "jdbc:h2:mem:ai_proxy_test;DB_CLOSE_DELAY=-1");
    }

    @AfterAll
    static void stopAiServer() {
        aiServer.stop(0);
    }

    @Test
    void teacherRequestAndDegradedResponseArePassedThrough() throws Exception {
        String body = "{\"question\":\"测试问题\",\"answers\":[\"回答一\"]}";
        mvc.perform(post("/api/ai/v1/viewpoints/summarize")
                .with(user("admin").roles("TEACHER"))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.degraded").value(true))
            .andExpect(jsonPath("$.viewpoints[0].content").value("回答一"));
        assertEquals(body, lastBody.get());
    }

    @Test
    void studentCannotTriggerLlmButCanCheckSensitiveText() throws Exception {
        mvc.perform(post("/api/ai/v1/questions/merge")
                .with(user("student1").roles("STUDENT"))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"questions\":[\"问题一\",\"问题二\"]}"))
            .andExpect(status().isForbidden());
        mvc.perform(post("/api/ai/v1/sensitive/check")
                .with(user("student1").roles("STUDENT"))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"text\":\"正常文本\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.is_sensitive").value(false));
    }

    @Test
    void healthAndValidationErrorKeepAiStatus() throws Exception {
        mvc.perform(get("/api/ai/v1/health")
                .with(user("admin").roles("TEACHER")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("ok"));
        mvc.perform(post("/api/ai/v1/questions/merge")
                .with(user("admin").roles("TEACHER"))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"questions\":[]}"))
            .andExpect(status().isUnprocessableEntity())
            .andExpect(jsonPath("$.detail").value("invalid questions"));
        mvc.perform(post("/api/ai/v1/wordcloud/extract")
                .with(user("student1").roles("STUDENT"))
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"texts\":[\"课堂互动\"],\"top_n\":5}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.words[0].word").value("课堂"));
    }

    @Test
    void unavailableAiServiceIsReportedWithoutLeakingAddress() {
        var response = new AiServiceClient("http://127.0.0.1:1").get("api/v1/health");
        assertEquals(503, response.getStatusCode().value());
        assertTrue(response.getBody().contains("ai_service_unavailable"));
    }

    @Test
    void upstreamServerErrorDoesNotExposeInternalBody() {
        var client = new AiServiceClient("http://127.0.0.1:" + aiServer.getAddress().getPort());
        var response = client.get("api/v1/internal-error");
        assertEquals(502, response.getStatusCode().value());
        assertEquals("{\"error\":\"ai_service_error\"}", response.getBody());
    }

    private static HttpServer startAiServer() {
        try {
            HttpServer server = HttpServer.create(
                new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.createContext("/api/v1/", AiProxyIntegrationTests::respond);
            server.start();
            return server;
        } catch (IOException exception) {
            throw new ExceptionInInitializerError(exception);
        }
    }

    private static void respond(HttpExchange exchange) throws IOException {
        lastBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        String path = exchange.getRequestURI().getPath();
        int status = 200;
        String body;
        if (path.endsWith("/health")) {
            body = "{\"status\":\"ok\"}";
        } else if (path.endsWith("/sensitive/check")) {
            body = "{\"is_sensitive\":false,\"matched\":[],\"replaced\":\"正常文本\"}";
        } else if (path.endsWith("/viewpoints/summarize")) {
            body = "{\"viewpoints\":[{\"content\":\"回答一\",\"count\":1}],\"degraded\":true,\"degraded_reason\":\"llm_unavailable_or_invalid_response\"}";
        } else if (path.endsWith("/questions/merge")) {
            status = 422;
            body = "{\"detail\":\"invalid questions\"}";
        } else if (path.endsWith("/wordcloud/extract")) {
            body = "{\"words\":[{\"word\":\"课堂\",\"weight\":1.0,\"count\":1}]}";
        } else if (path.endsWith("/internal-error")) {
            status = 500;
            body = "private traceback";
        } else {
            status = 404;
            body = "{\"detail\":\"not found\"}";
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (var output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }
}
