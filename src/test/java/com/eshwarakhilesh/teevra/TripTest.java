package com.eshwarakhilesh.teevra;

import static org.assertj.core.api.Assertions.assertThat;

import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.control.ControlService;
import com.eshwarakhilesh.teevra.dispatch.Fleet;
import com.eshwarakhilesh.teevra.dispatch.Leases;
import com.eshwarakhilesh.teevra.lab.Browser;
import com.eshwarakhilesh.teevra.lab.Cluster;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.trips.Kind;
import com.eshwarakhilesh.teevra.trips.TripService;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;

/** Two real servers with a real database, but without the simulation, so nothing moves by itself. */
class TripTest {
  private static Cluster cluster;
  private static JdbcClient jdbc;
  private static CityMap city;
  private static Browser asha;

  @BeforeAll
  static void start() throws Exception {
    cluster = new Cluster(2, 0, "--teevra.simulation=false");
    jdbc = cluster.bean(JdbcClient.class);
    city = cluster.bean(CityMap.class);
    asha = new Browser(cluster.url()).register("Asha", "RIDER");
  }

  @AfterAll
  static void stop() throws Exception {
    cluster.close();
  }

  @BeforeEach
  void clean() {
    jdbc.sql("update drivers set status = 'OFFLINE', trip_id = null").update();
    jdbc.sql("truncate trips cascade").update();
    jdbc.sql("truncate closed_streets").update();
  }

  private static int driver() {
    return jdbc.sql("insert into drivers (name, kind, plate, status, x, y, junction) values ('D', 'CAB', 'CH 01 A 1', 'FREE', 0, 0, 0) returning id").query(Integer.class).single();
  }

  private static UUID waiting(int zone) {
    return jdbc.sql("insert into trips (rider_name, kind, zone, pickup, dropoff, surge, fare_paise, meters, seconds) values ('R', 'CAB', :zone, 1, 2, 1, 100, 1, 1) returning id").param("zone", zone).query(UUID.class).single();
  }

  private static String status(UUID trip) {
    return jdbc.sql("select status from trips where id = :id").param("id", trip).query(String.class).single();
  }

  /** Lets everybody start in the same moment. */
  private static <T> List<T> together(List<Callable<T>> actions) throws Exception {
    CountDownLatch start = new CountDownLatch(1);
    try (ExecutorService people = Executors.newVirtualThreadPerTaskExecutor()) {
      List<Future<T>> results = new ArrayList<>();
      for (Callable<T> action : actions) {
        results.add(people.submit(() -> {
          start.await();
          return action.call();
        }));
      }
      start.countDown();
      List<T> values = new ArrayList<>();
      for (Future<T> result : results) {
        values.add(result.get());
      }
      return values;
    }
  }

  private record Holder(int server, int zone, long epoch) {}

  private static Holder holder(int server) {
    for (int i = 0; i < 100; i++) {
      Map<Integer, Long> zones = cluster.bean(server, Leases.class).zones();
      if (!zones.isEmpty()) {
        int zone = zones.keySet().iterator().next();
        return new Holder(server, zone, zones.get(zone));
      }
      try {
        Thread.sleep(50);
      } catch (InterruptedException e) {
        throw new IllegalStateException(e);
      }
    }
    throw new AssertionError("No zones");
  }

  @Test
  void twoServersNeverPromiseTheSameDriverTwice() throws Exception {
    Holder first = holder(0), second = holder(1);
    for (int round = 0; round < 15; round++) {
      int driver = driver();
      List<Callable<Boolean>> offers = new ArrayList<>();
      List<UUID> trips = new ArrayList<>();
      for (int i = 0; i < 20; i++) {
        Holder holder = i % 2 == 0 ? first : second;
        UUID trip = waiting(holder.zone());
        trips.add(trip);
        offers.add(() -> cluster.bean(holder.server(), TripService.class).offer(holder.zone(), holder.epoch(), trip, driver));
      }
      assertThat(together(offers)).filteredOn(done -> done).hasSize(1);
      assertThat(trips.stream().map(TripTest::status).filter("OFFERED"::equals)).hasSize(1);
    }
    assertThat(audit()).isEqualTo(new ControlService.Audit(0, 0, 0));
  }

  @Test
  void onlyTheServerThatHoldsTheZoneMayDecide() {
    Holder holder = holder(0);
    UUID trip = waiting(holder.zone());
    int driver = driver();
    TripService right = cluster.bean(0, TripService.class), wrong = cluster.bean(1, TripService.class);
    assertThat(right.offer(holder.zone(), holder.epoch() - 1, trip, driver)).isFalse();
    assertThat(wrong.offer(holder.zone(), holder.epoch(), trip, driver)).isFalse();
    assertThat(status(trip)).isEqualTo("SEARCHING");
    assertThat(right.offer(holder.zone(), holder.epoch(), trip, driver)).isTrue();
  }

  /** The passenger cancels in the moment the driver accepts, arrives and starts. */
  @Test
  void whateverHappensAtTheSameTimeTheOutcomeMakesSense() throws Exception {
    Holder holder = holder(0);
    UUID rider = UUID.fromString(asha.json("GET", "/api/session", null).get("id").stringValue());
    for (int round = 0; round < 40; round++) {
      int driver = driver();
      UUID trip = waiting(holder.zone());
      jdbc.sql("update trips set rider_id = :rider where id = :id").param("rider", rider).param("id", trip).update();
      TripService trips = cluster.bean(0, TripService.class), others = cluster.bean(1, TripService.class);
      assertThat(trips.offer(holder.zone(), holder.epoch(), trip, driver)).isTrue();
      List<Object> results = together(List.of(
          () -> trips.accept(trip, driver) && others.arrive(trip, driver) && trips.start(trip, driver),
          () -> others.refuse(trip, driver, false),
          () -> asha.call("POST", "/api/trips/" + trip + "/cancellation", null).statusCode()));
      String status = status(trip);
      assertThat(status).as("%s", results).isIn("RIDING", "CANCELLED");
      assertThat(status.equals("CANCELLED")).isEqualTo(results.get(2).equals(204));
      String driverStatus = jdbc.sql("select status from drivers where id = :id").param("id", driver).query(String.class).single();
      assertThat(driverStatus).isEqualTo(status.equals("RIDING") ? "BUSY" : "FREE");
      if (status.equals("RIDING")) {
        assertThat(trips.complete(trip, driver)).isTrue();
        assertThat(others.complete(trip, driver)).isFalse();
      }
    }
    assertThat(audit().doubleBooked() + audit().disagreeing()).isZero();
  }

  @Test
  void pressingTheButtonTwiceOrdersOneRide() throws Exception {
    JsonNode quotes = asha.json("POST", "/api/quotes", Map.of("pickup", 100, "dropoff", 900));
    assertThat(quotes.get("choices")).hasSize(2);
    assertThat(quotes.at("/choices/0/farePaise").intValue() % 100).isZero();
    String quote = quotes.at("/choices/0/id").stringValue();
    List<Callable<String>> presses = new ArrayList<>();
    for (int i = 0; i < 12; i++) {
      presses.add(() -> asha.json("POST", "/api/trips", Map.of("quote", quote)).get("id").stringValue());
    }
    assertThat(together(presses)).containsOnly(presses.getFirst().call());
    assertThat(jdbc.sql("select count(*) from trips").query(Integer.class).single()).isEqualTo(1);
    String another = asha.json("POST", "/api/quotes", Map.of("pickup", 5, "dropoff", 700)).at("/choices/1/id").stringValue();
    assertThat(asha.call("POST", "/api/trips", Map.of("quote", another)).statusCode()).isEqualTo(409);
  }

  @Test
  void aPriceStaysFixedAndExpires() {
    String quote = asha.json("POST", "/api/quotes", Map.of("pickup", 100, "dropoff", 900)).at("/choices/1/id").stringValue();
    int fare = jdbc.sql("select fare_paise from quotes where id = :id::uuid").param("id", quote).query(Integer.class).single();
    String trip = asha.json("POST", "/api/trips", Map.of("quote", quote)).get("id").stringValue();
    assertThat(jdbc.sql("select fare_paise from trips where id = :id::uuid").param("id", trip).query(Integer.class).single()).isEqualTo(fare);
    asha.json("POST", "/api/trips/" + trip + "/cancellation", null);
    String old = asha.json("POST", "/api/quotes", Map.of("pickup", 100, "dropoff", 900)).at("/choices/1/id").stringValue();
    jdbc.sql("update quotes set expires_at = now() - interval '1 second' where id = :id::uuid").param("id", old).update();
    assertThat(asha.call("POST", "/api/trips", Map.of("quote", old)).statusCode()).isEqualTo(409);
  }

  @Test
  void ridesOfOthersLookLikeTheyDontExist() {
    String quote = asha.json("POST", "/api/quotes", Map.of("pickup", 100, "dropoff", 900)).at("/choices/0/id").stringValue();
    String trip = asha.json("POST", "/api/trips", Map.of("quote", quote)).get("id").stringValue();
    try (Browser other = new Browser(cluster.url()).register("Kavya", "RIDER")) {
      assertThat(other.call("POST", "/api/trips/" + trip + "/cancellation", null).statusCode()).isEqualTo(404);
      assertThat(other.call("PUT", "/api/trips/" + trip + "/rating", Map.of("stars", 1)).statusCode()).isEqualTo(404);
      assertThat(other.call("POST", "/api/trips", Map.of("quote", quote)).statusCode()).isEqualTo(404);
      assertThat(other.json("GET", "/api/trips", null)).isEmpty();
    }
  }

  @Test
  void everybodyStaysInTheirOwnRole() throws Exception {
    try (Browser visitor = new Browser(cluster.url()); Browser driver = new Browser(cluster.url()).register("Dev", "DRIVER")) {
      assertThat(visitor.call("GET", "/api/city", null).statusCode()).isEqualTo(200);
      assertThat(visitor.call("GET", "/api/trips", null).statusCode()).isEqualTo(401);
      assertThat(asha.call("GET", "/api/control", null).statusCode()).isEqualTo(403);
      assertThat(asha.call("PUT", "/api/driver/presence", Map.of("online", true, "kind", "CAB")).statusCode()).isEqualTo(403);
      assertThat(driver.call("GET", "/api/trips", null).statusCode()).isEqualTo(403);
      assertThat(driver.call("PUT", "/api/control/streets/1", Map.of("closed", true)).statusCode()).isEqualTo(403);
      assertThat(visitor.call("POST", "/api/accounts", Map.of("email", "x@example.com", "name", "X", "password", "long-enough", "role", "CONTROLLER")).statusCode()).isEqualTo(422);
      // Nobody but a server may report positions.
      assertThat(visitor.call("POST", "/internal/signals", List.of()).statusCode()).isEqualTo(404);
    }
  }

  @Test
  void theNearestCarsAreReallyTheNearest() {
    SplittableRandom random = new SplittableRandom(6);
    List<Fleet.Car> cars = new ArrayList<>();
    for (int id = 1; id <= 800; id++) {
      cars.add(new Fleet.Car(id, Kind.values()[random.nextInt(2)], random.nextInt(3), random.nextInt(CityMap.WIDTH * 2) / 2.0, random.nextInt(CityMap.HEIGHT * 2) / 2.0, 0, random.nextInt(city.junctions())));
    }
    cluster.bean(0, Peers.class).publishPositions(Fleet.write(cars));
    Fleet fleet = cluster.bean(0, Fleet.class);
    assertThat(fleet.count()).isEqualTo(800);
    for (int i = 0; i < 500; i++) {
      double x = random.nextDouble(CityMap.WIDTH), y = random.nextDouble(CityMap.HEIGHT);
      List<Integer> expected = cars.stream()
          .filter(car -> car.state() == Fleet.FREE && car.kind() == Kind.CAB && car.id() % 7 != 0)
          .sorted(Comparator.comparingDouble(car -> Math.hypot(car.x() - x, car.y() - y)))
          .limit(8).map(Fleet.Car::id).toList();
      assertThat(fleet.nearest(x, y, Kind.CAB, 8, id -> id % 7 != 0)).extracting(Fleet.Car::id).containsExactlyElementsOf(expected);
    }
  }

  @Test
  void aSharedPositionReachesTheOtherServer() throws Exception {
    Fleet other = cluster.bean(1, Fleet.class);
    cluster.bean(0, Peers.class).publishPositions(Fleet.write(List.of(new Fleet.Car(9077, Kind.AUTO, Fleet.RIDING, 1234.5, 987.25, 1, 42))));
    for (int i = 0; i < 100 && other.find(9077) == null; i++) {
      Thread.sleep(20);
    }
    assertThat(other.find(9077)).satisfies(car -> {
      assertThat(car.x()).isEqualTo(1234.5);
      assertThat(car.junction()).isEqualTo(42);
      assertThat(car.state()).isEqualTo(Fleet.RIDING);
      assertThat(car.kind()).isEqualTo(Kind.AUTO);
    });
  }

  private static ControlService.Audit audit() {
    ControlService control = cluster.bean(ControlService.class);
    control.check();
    return control.report().audit();
  }
}
