package com.eshwarakhilesh.teevra.dispatch;

import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.live.Signal;
import com.eshwarakhilesh.teevra.trips.Conditions;
import com.eshwarakhilesh.teevra.trips.Kind;
import com.eshwarakhilesh.teevra.trips.TripService;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Brings passengers and drivers together. Once a second, each zone of this server collects
 * everybody who is waiting, measures how long the nearest drivers would need, and picks the
 * combination with the least waiting overall.
 */
@Component
class Dispatcher {
  private record Request(UUID id, int pickup, Kind kind, double waited, Integer[] refusedBy) {}

  private record Missed(UUID id, int driverId) {}

  private record Helper(int id, Kind kind) {}

  /** How one round went, for the control room. */
  record Round(
      int zone, int waiting, int matched, double seconds, double simpleSeconds, double millis) {}

  private static final Logger log = LoggerFactory.getLogger(Dispatcher.class);
  private static final int LARGEST_ROUND = 60;
  private static final int CANDIDATES = 8;

  /** Nobody is sent further than this, in seconds of the city. */
  private static final double FURTHEST = 2700;

  private static final int PATIENCE_SECONDS = 90;

  /** Real drivers are preferred, because waiting for a ride is no fun. */
  private static final double HEAD_START = 900;

  private final JdbcClient jdbc;
  private final Leases leases;
  private final Fleet fleet;
  private final CityMap city;
  private final Router router;
  private final Conditions conditions;
  private final TripService trips;
  private final Peers peers;
  private final Timer rounds;

  Dispatcher(
      JdbcClient jdbc,
      Leases leases,
      Fleet fleet,
      CityMap city,
      Router router,
      Conditions conditions,
      TripService trips,
      Peers peers,
      MeterRegistry metrics) {
    this.jdbc = jdbc;
    this.leases = leases;
    this.fleet = fleet;
    this.city = city;
    this.router = router;
    this.conditions = conditions;
    this.trips = trips;
    this.peers = peers;
    this.rounds = metrics.timer("teevra.matching");
  }

  @Scheduled(fixedDelay = 1000)
  void run() {
    leases
        .zones()
        .forEach(
            (zone, epoch) -> {
              try {
                rounds.record(() -> round(zone, epoch));
              } catch (RuntimeException e) {
                log.error("Matching in zone {} failed", zone, e);
              }
            });
  }

  private void round(int zone, long epoch) {
    takeBackMissedOffers(zone);
    List<Request> requests =
        jdbc.sql(
                """
                select id, pickup, kind, extract(epoch from now() - requested_at) waited,
                  array(select driver_id from refusals where trip_id = trips.id) refused_by
                from trips where zone = :zone and status = 'SEARCHING'
                order by requested_at limit :largest""")
            .param("zone", zone)
            .param("largest", LARGEST_ROUND)
            .query(
                (row, i) ->
                    new Request(
                        row.getObject("id", UUID.class),
                        row.getInt("pickup"),
                        Kind.valueOf(row.getString("kind")),
                        row.getDouble("waited"),
                        (Integer[]) row.getArray("refused_by").getArray()))
            .list();
    requests.stream()
        .filter(request -> request.waited() > PATIENCE_SECONDS)
        .forEach(request -> trips.giveUp(request.id()));
    if (requests.isEmpty() || !fleet.isFresh()) {
      return;
    }
    long start = System.nanoTime();
    List<Helper> helpers =
        jdbc.sql(
                "select id, kind from drivers where account_id is not null and status = 'FREE'")
            .query(Helper.class)
            .list();
    Map<Integer, Integer> columns = new LinkedHashMap<>();
    List<Map<Integer, Double>> options = new ArrayList<>();
    for (Request request : requests) {
      Map<Integer, Double> seconds = drivers(request, helpers);
      seconds.keySet().forEach(driver -> columns.putIfAbsent(driver, columns.size()));
      options.add(seconds);
    }
    double[][] seconds = matrix(options, columns, requests, helpers, false);
    int[] simple = Assignment.firstComeFirstServed(seconds);
    int[] best = Assignment.best(matrix(options, columns, requests, helpers, true));
    double millis = (System.nanoTime() - start) / 1e6;

    int[] drivers = columns.keySet().stream().mapToInt(Integer::intValue).toArray();
    int matched = 0;
    for (int i = 0; i < best.length; i++) {
      if (best[i] >= 0 && trips.offer(zone, epoch, requests.get(i).id(), drivers[best[i]])) {
        matched++;
      }
    }
    // Only rounds in which both ways help everybody can be compared.
    boolean comparable =
        helpers.isEmpty() && helped(simple) == requests.size() && helped(best) == requests.size();
    peers.publish(
        Signal.Type.MATCHING,
        new Round(
            zone,
            requests.size(),
            matched,
            comparable ? sum(seconds, best) : 0,
            comparable ? sum(seconds, simple) : 0,
            millis));
  }

  private void takeBackMissedOffers(int zone) {
    jdbc.sql(
            """
            select id, driver_id from trips
            where zone = :zone and status = 'OFFERED' and offer_until < now()""")
        .param("zone", zone)
        .query(Missed.class)
        .list()
        .forEach(missed -> trips.refuse(missed.id(), missed.driverId(), true));
  }

  /** The drivers who could come, with the time each of them needs. */
  private Map<Integer, Double> drivers(Request request, List<Helper> helpers) {
    Set<Integer> refused = Set.of(request.refusedBy());
    double x = city.x(request.pickup());
    double y = city.y(request.pickup());
    List<Fleet.Car> cars =
        new ArrayList<>(
            fleet.nearest(x, y, request.kind(), CANDIDATES, id -> !refused.contains(id)));
    Set<Integer> known = cars.stream().map(Fleet.Car::id).collect(Collectors.toSet());
    for (Helper helper : helpers) {
      Fleet.Car car = fleet.find(helper.id());
      if (car != null
          && helper.kind() == request.kind()
          && !refused.contains(helper.id())
          && known.add(helper.id())
          && Math.hypot(car.x() - x, car.y() - y) < 7500) {
        cars.add(car);
      }
    }
    double[] seconds =
        router.secondsTo(
            request.pickup(),
            cars.stream().mapToInt(Fleet.Car::junction).toArray(),
            FURTHEST,
            conditions.traffic());
    Map<Integer, Double> result = new HashMap<>();
    for (int i = 0; i < seconds.length; i++) {
      if (seconds[i] <= FURTHEST) {
        result.put(cars.get(i).id(), seconds[i]);
      }
    }
    return result;
  }

  private static double[][] matrix(
      List<Map<Integer, Double>> options,
      Map<Integer, Integer> columns,
      List<Request> requests,
      List<Helper> helpers,
      boolean fair) {
    Set<Integer> preferred = helpers.stream().map(Helper::id).collect(Collectors.toSet());
    double[][] matrix = new double[options.size()][columns.size()];
    for (int i = 0; i < matrix.length; i++) {
      Arrays.fill(matrix[i], Assignment.IMPOSSIBLE);
      // If there aren't enough drivers, those who have waited longest go first.
      double waited = fair ? requests.get(i).waited() * 30 : 0;
      for (Map.Entry<Integer, Double> option : options.get(i).entrySet()) {
        double headStart = fair && preferred.contains(option.getKey()) ? HEAD_START : 0;
        matrix[i][columns.get(option.getKey())] = option.getValue() - waited - headStart;
      }
    }
    return matrix;
  }

  private static long helped(int[] assignment) {
    return Arrays.stream(assignment).filter(driver -> driver >= 0).count();
  }

  private static double sum(double[][] seconds, int[] assignment) {
    double sum = 0;
    for (int i = 0; i < assignment.length; i++) {
      sum += assignment[i] < 0 ? 0 : seconds[i][assignment[i]];
    }
    return sum;
  }
}
