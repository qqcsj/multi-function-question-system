package com.pkuse.backend.room;

import com.pkuse.backend.ai.AiTaskService;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.*;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.*;

@Configuration
@EnableScheduling
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(
    name = "app.jobs.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class BackgroundTasks {
  private final RoomMaintenance maintenance;
  private final AiTaskService ai;

  public BackgroundTasks(RoomMaintenance maintenance, AiTaskService ai) {
    this.maintenance = maintenance;
    this.ai = ai;
  }

  @EventListener(ApplicationReadyEvent.class)
  public void recover() {
    ai.recoverInterrupted();
  }

  @Bean
  public org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler taskScheduler() {
    var scheduler = new org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler();
    scheduler.setPoolSize(3);
    scheduler.setThreadNamePrefix("room-jobs-");
    return scheduler;
  }

  @Scheduled(fixedDelayString = "${app.ai.poll-ms:1000}", initialDelay = 5000)
  public void ai() {
    ai.processOne();
  }

  @Scheduled(fixedDelayString = "${app.rooms.expiry-check-ms:10000}", initialDelay = 5000)
  public void expire() {
    maintenance.closeExpired();
  }

  @Scheduled(fixedDelayString = "${app.archive.check-ms:3600000}", initialDelay = 30000)
  public void archive() {
    maintenance.archive();
  }
}
