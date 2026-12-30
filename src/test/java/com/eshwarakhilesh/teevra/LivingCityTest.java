package com.eshwarakhilesh.teevra;

import static org.assertj.core.api.Assertions.assertThat;

import com.eshwarakhilesh.teevra.control.ControlService;
import com.eshwarakhilesh.teevra.dispatch.Leases;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.lab.Browser;
import com.eshwarakhilesh.teevra.lab.Cluster;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;

/** Three servers with the simulation running, forty times faster than real life. */
class LivingCityTest {
  private static Cluster cluster;
  private static JdbcClient jdbc;

  @BeforeAll
  static void start() throws Exception {
    cluster = new Cluster(3, 0, "--teevra.pace=120");
    jdbc = cluster.bean(JdbcClient.class);
    jdbc.sql("update settings set drivers = 350, demand = 10").update();
  }

  @AfterAll
  static void stop() throws Exception {
    cluster.close();
  }

  private static int completed() {
    return jdbc.sql("select count(*) from trips where status = 'COMPLETED'").query(Integer.class).single();
  }

  private static void order(Browser rider) {
    JsonNode quotes = rider.json("POST", "/api/quotes", Map.of("pickup", 1200, "dropoff", 300));
    rider.json("POST", "/api/trips", Map.of("quote", quotes.at("/choices/0/id").stringValue()));
  }

  @Test
  void aRideFromTheFirstClickToTheRating() {
    try (Browser meera = new Browser(cluster.url()).register("Meera", "RIDER").watch()) {
      meera.waitFor(() -> meera.cars > 300, 30, "the cars");
      order(meera);
      meera.waitFor(() -> meera.statuses.contains("COMPLETED"), 60, "the end of the ride");
      assertThat(meera.statuses).filteredOn(s -> !s.equals("OFFERED") && !s.equals("SEARCHING")).containsExactly("ASSIGNED", "ARRIVED", "RIDING", "COMPLETED");
      JsonNode trip = meera.latest.get("trip");
      assertThat(trip.at("/driver/plate").stringValue()).startsWith("TG ");
      String path = "/api/trips/" + trip.get("id").stringValue() + "/rating";
      meera.json("PUT", path, Map.of("stars", 5));
      assertThat(meera.call("PUT", path, Map.of("stars", 1)).statusCode()).isEqualTo(409);
      JsonNode receipt = meera.json("GET", "/api/trips", null).get(0);
      assertThat(receipt.get("stars").intValue()).isEqualTo(5);
      JsonNode fare = receipt.get("fare");
      int sum = fare.get("base").intValue() + fare.get("distance").intValue() + fare.get("time").intValue() + fare.get("surge").intValue();
      assertThat(sum).isEqualTo(receipt.get("farePaise").intValue());
      assertThat(meera.call("GET", "/api/driver/trips", null).statusCode()).isEqualTo(403);
    }
  }

  @Test
  void aRealDriverIsAskedAndDecides() {
    try (Browser ravi = new Browser(cluster.url()).register("Ravi", "DRIVER").watch()) {
      ravi.json("PUT", "/api/driver/presence", Map.of("online", true, "kind", "AUTO"));
      ravi.waitFor(() -> is(ravi, "FREE") || is(ravi, "OFFERED"), 3, "being online");
      ravi.waitFor(() -> offered(ravi), 40, "an offer");
      String first = ravi.latest.get("driver").at("/trip/id").stringValue();
      ravi.json("POST", "/api/driver/offers/" + first + "/answer", Map.of("accept", false));
      ravi.waitFor(() -> offered(ravi) && !ravi.latest.get("driver").at("/trip/id").stringValue().equals(first), 40, "another offer");
      String second = ravi.latest.get("driver").at("/trip/id").stringValue();
      ravi.json("POST", "/api/driver/offers/" + second + "/answer", Map.of("accept", true));
      ravi.waitFor(() -> ravi.latest.get("driver").get("todayTrips").intValue() == 1, 60, "the end of the ride");
      assertThat(ravi.latest.get("driver").get("todayPaise").intValue()).isPositive();
      JsonNode finished = ravi.json("GET", "/api/driver/trips", null);
      assertThat(finished).hasSize(1);
      assertThat(finished.get(0).get("id").stringValue()).isEqualTo(second);
      ravi.json("PUT", "/api/session", Map.of("name", "Ravi Kumar"));
      assertThat(ravi.json("GET", "/api/session", null).get("name").stringValue()).isEqualTo("Ravi Kumar");
      ravi.waitFor(() -> ravi.latest.get("driver").at("/driver/name").stringValue().equals("Ravi Kumar"), 5, "the new name");
      assertThat(ravi.call("PUT", "/api/session", Map.of("name", " ")).statusCode()).isEqualTo(422);
      // The ride may have ended at the edge of the city, where nobody asks. So he drives back.
      int middle = cluster.bean(CityMap.class).places().get(17).junction();
      ravi.call("PUT", "/api/driver/goal", Map.of("junction", middle));
      // Not answering at all means that the phone is away, so the driver goes offline.
      ravi.waitFor(() -> is(ravi, "OFFLINE"), 90, "going offline");
      ravi.json("PUT", "/api/driver/presence", Map.of("online", true, "kind", "CAB"));
      ravi.waitFor(() -> is(ravi, "FREE") || is(ravi, "OFFERED"), 3, "being online again");
    }
  }

  private static boolean is(Browser driver, String status) {
    JsonNode view = driver.latest.get("driver");
    return view != null && view.at("/driver/status").stringValue().equals(status);
  }

  private static boolean offered(Browser driver) {
    JsonNode view = driver.latest.get("driver");
    return view != null && view.at("/trip/status").asString("").equals("OFFERED");
  }

  /** The most important promise: rides go on, whichever server dies. */
  @Test
  void theCityGoesOnWhenTheServerThatRunsItCrashes() throws Exception {
    try (Browser kabir = new Browser(cluster.url()).register("Kabir", "RIDER").watch()) {
      kabir.waitFor(() -> kabir.cars > 300, 30, "the cars");
      order(kabir);
      kabir.waitFor(() -> kabir.statuses.contains("ASSIGNED"), 40, "a driver");
      String owner = jdbc.sql("select owner from zones where zone = :zone").param("zone", Leases.SIMULATION).query(String.class).single();
      int victim = cluster.indexOf(owner);
      assertThat(jdbc.sql("select count(distinct owner) from zones where zone < 12").query(Integer.class).single()).isEqualTo(3);
      cluster.crash(victim);
      JdbcClient left = cluster.bean(JdbcClient.class);
      jdbc = left;
      int before = completed();
      kabir.watch();
      kabir.waitFor(() -> kabir.latest.get("trip").path("status").asString("").equals("COMPLETED"), 60, "the end of the ride");
      kabir.waitFor(() -> completed() > before + 20, 40, "other rides");
      List<String> owners = left.sql("select distinct owner from zones where lease_until > now()").query(String.class).list();
      assertThat(owners).hasSize(2).doesNotContain(owner);
      assertThat(left.sql("select count(*) from zones where lease_until > now()").query(Integer.class).single()).isEqualTo(13);
      cluster.start(victim);
      kabir.waitFor(() -> left.sql("select count(distinct owner) from zones where zone < 12 and lease_until > now()").query(Integer.class).single() == 3, 20, "a fair share for the returning server");
    }
    ControlService control = cluster.bean(ControlService.class);
    control.check();
    assertThat(control.report().audit()).isEqualTo(new ControlService.Audit(0, 0, 0));
  }

  @Test
  void theControlRoomSeesTheWholeCity() {
    jdbc.sql("insert into accounts (email, name, password_hash, role) select 'boss@example.com', 'Boss', password_hash, 'CONTROLLER' from accounts limit 1").update();
    try (Browser boss = new Browser(cluster.url())) {
      if (jdbc.sql("select count(*) from accounts where email = 'boss@example.com'").query(Integer.class).single() == 0) {
        new Browser(cluster.url()).register("Someone", "RIDER").close();
        jdbc.sql("insert into accounts (email, name, password_hash, role) select 'boss@example.com', 'Boss', password_hash, 'CONTROLLER' from accounts limit 1").update();
      }
      boss.signIn("boss@example.com", "long-enough").watch();
      boss.waitFor(() -> boss.latest.containsKey("control") && boss.latest.get("control").at("/totals/completed").intValue() > 0, 40, "the numbers");
      JsonNode report = boss.latest.get("control");
      assertThat(report.at("/totals/online").intValue()).isGreaterThanOrEqualTo(300);
      assertThat(report.get("zones")).hasSize(12);
      assertThat(report.get("moments")).hasSize(30);
      assertThat(report.at("/matching/seconds").doubleValue()).isLessThanOrEqualTo(report.at("/matching/simpleSeconds").doubleValue());
      boss.json("PUT", "/api/control/streets/400", Map.of("closed", true));
      boss.waitFor(() -> boss.latest.get("conditions").get("closedStreets").toString().equals("[400]"), 10, "the closed street");
      boss.json("PUT", "/api/control/streets/400", Map.of("closed", false));
      assertThat(boss.call("PUT", "/api/control/settings", Map.of("drivers", 9000, "demand", 1, "rushHour", false, "rain", false)).statusCode()).isEqualTo(422);
    }
  }
}
