package com.eshwarakhilesh.teevra;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.eshwarakhilesh.teevra.lab.Browser;
import com.eshwarakhilesh.teevra.lab.Cluster;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

/** The way it runs on the internet: one small server, public accounts, and the page somewhere else. */
class HostedTest {
  private static final String PAGE = "https://teevra.example";
  private static Cluster cluster;

  @BeforeAll
  static void start() throws Exception {
    cluster = new Cluster(1, 0, "--teevra.demo-accounts=true", "--teevra.max-drivers=300", "--teevra.web-urls=" + PAGE + ",https://other.example");
  }

  @AfterAll
  static void stop() throws Exception {
    cluster.close();
  }

  private static Browser guest(String email) {
    return new Browser(cluster.url()).signIn(email, "demo-password");
  }

  @Test
  void aTicketOpensTheLiveConnectionFromThePage() {
    try (Browser driver = guest("akhilesh@example.com")) {
      String ticket = driver.json("GET", "/api/session/ticket", null).get("ticket").stringValue();
      try (Browser elsewhere = new Browser(cluster.url()).watch(PAGE, "?ticket=" + ticket)) {
        elsewhere.waitFor(() -> elsewhere.latest.containsKey("driver"), 10, "his own data");
        assertThat(elsewhere.latest.get("driver").at("/driver/name").stringValue()).isEqualTo("Akhilesh");
        elsewhere.waitFor(() -> elsewhere.cars > 0, 30, "the cars");
      }
      // Changed by a single letter, it is worth nothing. The public city is still there.
      String forged = (ticket.charAt(0) == 'a' ? 'b' : 'a') + ticket.substring(1);
      try (Browser stranger = new Browser(cluster.url()).watch(PAGE, "?ticket=" + forged)) {
        stranger.waitFor(() -> stranger.latest.containsKey("conditions") && stranger.frames > 2, 10, "the city");
        assertThat(stranger.latest).doesNotContainKeys("driver", "trip");
      }
    }
  }

  @Test
  void onlyOurOwnPagesMayConnect() {
    try (Browser visitor = new Browser(cluster.url())) {
      assertThatThrownBy(() -> visitor.watch("https://evil.example", "")).hasStackTraceContaining("403");
      assertThat(visitor.call("GET", "/api/session/ticket", null).statusCode()).isEqualTo(401);
    }
  }

  @Test
  void guestsCannotSpoilItForOthers() {
    try (Browser controller = guest("chowdary@example.com")) {
      var invitation = controller.json("GET", "/api/lab", null);
      assertThat(invitation.get("accounts").size()).isEqualTo(3);
      assertThat(invitation.get("maxDrivers").intValue()).isEqualTo(300);
      assertThat(cluster.bean(JdbcClient.class).sql("select drivers from settings").query(Integer.class).single()).isEqualTo(300);
      assertThat(controller.call("PUT", "/api/control/settings", Map.of("drivers", 301, "demand", 2, "rushHour", false, "rain", false)).statusCode()).isEqualTo(409);
      assertThat(controller.call("PUT", "/api/control/settings", Map.of("drivers", 300, "demand", 2, "rushHour", false, "rain", false)).statusCode()).isEqualTo(204);
      assertThat(controller.call("PUT", "/api/session", Map.of("name", "Something rude")).statusCode()).isEqualTo(403);
    }
  }

  @Test
  void theAddressOfTheDatabaseIsTakenApart() {
    try {
      TeevraApplication.useDatabaseUrl("postgresql://me:p%40ss+w@db-pooler.example/teevra?sslmode=require");
      assertThat(System.getProperty("spring.datasource.url")).isEqualTo("jdbc:postgresql://db.example/teevra?sslmode=require");
      assertThat(System.getProperty("spring.datasource.username")).isEqualTo("me");
      assertThat(System.getProperty("spring.datasource.password")).isEqualTo("p@ss+w");
    } finally {
      for (String part : new String[] {"url", "username", "password"}) {
        System.clearProperty("spring.datasource." + part);
      }
    }
  }
}
