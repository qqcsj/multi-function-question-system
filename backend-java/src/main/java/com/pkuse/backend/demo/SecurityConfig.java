package com.pkuse.backend.demo;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;

@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/login", "/css/**", "/js/**").permitAll()
                .requestMatchers("/api/ai/v1/viewpoints/summarize", "/api/ai/v1/questions/merge")
                .hasRole("TEACHER")
                .requestMatchers("/api/ai/v1/questions/*/viewpoints", "/api/ai/v1/rooms/*/questions/merge")
                .hasRole("TEACHER")
                .requestMatchers("/api/courses/*/scores/me").hasRole("STUDENT")
                .requestMatchers("/api/scores", "/api/answers/*/score", "/api/courses/*/scores",
                    "/api/courses/*/scores/**", "/api/courses", "/api/courses/*/rooms")
                .hasRole("TEACHER")
                .anyRequest().authenticated()
            )
            .formLogin(form -> form
                .defaultSuccessUrl("/backend-b-demo.html", false)
                .permitAll()
            )
            .logout(logout -> logout
                .logoutSuccessUrl("/login")
                .permitAll()
            );
        return http.build();
    }

    @Bean
    public UserDetailsService demoUsers() {
        // These accounts are temporary until backend A supplies persisted users and roles.
        return new InMemoryUserDetailsManager(
            User.withUsername("admin").password("{noop}test123").roles("TEACHER").build(),
            User.withUsername("student1").password("{noop}test123").roles("STUDENT").build(),
            User.withUsername("student2").password("{noop}test123").roles("STUDENT").build());
    }
}
