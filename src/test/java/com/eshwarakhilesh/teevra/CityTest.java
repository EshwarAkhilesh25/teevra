package com.eshwarakhilesh.teevra;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.eshwarakhilesh.teevra.city.CityGenerator;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.HexGrid;
import com.eshwarakhilesh.teevra.city.Router;
import com.eshwarakhilesh.teevra.city.Router.Route;
import com.eshwarakhilesh.teevra.city.Traffic;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

class CityTest {
  private static final CityMap CITY = CityGenerator.draw(7);
  private static final Router ROUTER = new Router(CITY);
  private static final Traffic FREE = new Traffic(CITY, false, false, List.of());

  @Test
  void theSameSeedDrawsTheSameCity() {
    CityMap again = CityGenerator.draw(7);
    assertThat(again.junctions()).isEqualTo(CITY.junctions()).isBetween(1900, 2310);
    assertThat(again.streets()).isEqualTo(CITY.streets());
    assertThat(again.places()).isEqualTo(CITY.places()).hasSize(32);
  }

  @Test
  void bridgesAreTheOnlyWayAcrossTheRiver() {
    long bridges = CITY.streets().stream().filter(s -> s.kind() == CityMap.StreetKind.BRIDGE).count();
    assertThat(bridges).isBetween(6L, 40L);
    for (CityMap.Street street : CITY.streets()) {
      boolean north = CITY.y(street.from()) < CityMap.riverY(CITY.x(street.from()));
      boolean stillNorth = CITY.y(street.to()) < CityMap.riverY(CITY.x(street.to()));
      if (north != stillNorth) {
        assertThat(street.kind()).isEqualTo(CityMap.StreetKind.BRIDGE);
      }
    }
  }

  @Test
  void landmarksAreWhereTheyAreInHyderabad() {
    // About 14 km from Charminar to Cyber Towers in a straight line, which is to the north-west.
    CityMap.Place charminar = CITY.places().get(0);
    CityMap.Place towers = CITY.places().get(2);
    assertThat(charminar.name() + towers.name()).isEqualTo("CharminarCyber Towers");
    assertThat(Math.hypot(charminar.x() - towers.x(), charminar.y() - towers.y())).isBetween(13_500.0, 14_500.0);
    assertThat(towers.x()).isLessThan(charminar.x());
    assertThat(towers.y()).isLessThan(charminar.y());
    for (CityMap.Place place : CITY.places()) {
      assertThat(Math.hypot(CITY.x(place.junction()) - place.x(), CITY.y(place.junction()) - place.y())).as(place.name()).isLessThan(1000);
    }
  }

  /** Compares A* with the simplest algorithm that is certainly right (Bellman and Ford). */
  @Test
  void routesAreTheFastest() {
    SplittableRandom random = new SplittableRandom(1);
    for (Traffic traffic : List.of(FREE, new Traffic(CITY, true, true, List.of(5, 80, 900, 1500)))) {
      for (int round = 0; round < 12; round++) {
        int from = random.nextInt(CITY.junctions());
        double[] truth = bellmanFord(from, traffic);
        for (int i = 0; i < 40; i++) {
          int to = random.nextInt(CITY.junctions());
          Route route = ROUTER.route(from, to, traffic).orElseThrow();
          assertThat(route.seconds()).isCloseTo(truth[to], within(1e-6));
          assertThat(route.junctions()[0]).isEqualTo(from);
          assertThat(route.junctions()[route.junctions().length - 1]).isEqualTo(to);
          double driven = 0;
          for (int j = 1; j < route.junctions().length; j++) {
            int street = CITY.streetBetween(route.junctions()[j - 1], route.junctions()[j]);
            assertThat(street).isNotNegative();
            driven += traffic.seconds(street);
          }
          assertThat(driven).isCloseTo(route.seconds(), within(1e-6));
        }
      }
    }
  }

  @Test
  void oneSearchTellsHowFarAwayManyDriversAre() {
    SplittableRandom random = new SplittableRandom(2);
    for (int round = 0; round < 20; round++) {
      int target = random.nextInt(CITY.junctions());
      int[] from = random.ints(25, 0, CITY.junctions()).toArray();
      double[] seconds = ROUTER.secondsTo(target, from, 1200, FREE);
      for (int i = 0; i < from.length; i++) {
        double alone = ROUTER.route(from[i], target, FREE).orElseThrow().seconds();
        if (alone <= 1200) {
          assertThat(seconds[i]).isCloseTo(alone, within(1e-6));
        } else {
          assertThat(seconds[i]).isInfinite();
        }
      }
    }
  }

  @Test
  void aClosedStreetIsAvoidedAndACutOffPlaceIsReported() {
    int from = CITY.places().get(0).junction();
    int to = CITY.places().get(23).junction();
    Route usual = ROUTER.route(from, to, FREE).orElseThrow();
    int street = CITY.streetBetween(usual.junctions()[3], usual.junctions()[4]);
    Route detour = ROUTER.route(from, to, new Traffic(CITY, false, false, List.of(street))).orElseThrow();
    assertThat(detour.seconds()).isGreaterThanOrEqualTo(usual.seconds());
    for (int i = 1; i < detour.junctions().length; i++) {
      assertThat(CITY.streetBetween(detour.junctions()[i - 1], detour.junctions()[i])).isNotEqualTo(street);
    }
    Set<Integer> around = new HashSet<>();
    for (int i = 0; i < CITY.streets().size(); i++) {
      if (CITY.streets().get(i).from() == to || CITY.streets().get(i).to() == to) {
        around.add(i);
      }
    }
    assertThat(ROUTER.route(from, to, new Traffic(CITY, false, false, around))).isEmpty();
  }

  @Test
  void rushHourAndRainSlowEverybodyDown() {
    int from = CITY.places().get(9).junction();
    int to = CITY.places().get(15).junction();
    double free = ROUTER.route(from, to, FREE).orElseThrow().seconds();
    double rush = ROUTER.route(from, to, new Traffic(CITY, true, false, List.of())).orElseThrow().seconds();
    double both = ROUTER.route(from, to, new Traffic(CITY, true, true, List.of())).orElseThrow().seconds();
    assertThat(free).isLessThan(rush);
    assertThat(rush).isLessThan(both);
  }

  @Test
  void hexagonsContainTheirPointsAndRingsAreComplete() {
    SplittableRandom random = new SplittableRandom(3);
    for (int i = 0; i < 5000; i++) {
      double x = random.nextDouble(CityMap.WIDTH);
      double y = random.nextDouble(CityMap.HEIGHT);
      int cell = HexGrid.cell(x, y);
      assertThat(cell).isBetween(0, HexGrid.CELLS - 1);
      double distance = Math.hypot(HexGrid.centerX(cell) - x, HexGrid.centerY(cell) - y);
      assertThat(distance).isLessThanOrEqualTo(HexGrid.RADIUS + 1e-6);
      for (int neighbour : HexGrid.ring(cell, 1)) {
        double other = Math.hypot(HexGrid.centerX(neighbour) - x, HexGrid.centerY(neighbour) - y);
        assertThat(other).isGreaterThanOrEqualTo(distance - 1e-6);
      }
    }
    int middle = HexGrid.cell(12000, 9000);
    Set<Integer> seen = new HashSet<>();
    for (int distance = 0; distance <= 5; distance++) {
      List<Integer> ring = HexGrid.ring(middle, distance);
      assertThat(ring).hasSize(distance == 0 ? 1 : 6 * distance);
      assertThat(seen.addAll(ring)).isTrue();
    }
    assertThat(seen).hasSize(1 + 6 * (1 + 2 + 3 + 4 + 5));
  }

  private static double[] bellmanFord(int from, Traffic traffic) {
    double[] cost = new double[CITY.junctions()];
    Arrays.fill(cost, Double.POSITIVE_INFINITY);
    cost[from] = 0;
    for (boolean changed = true; changed; ) {
      changed = false;
      for (int i = 0; i < CITY.streets().size(); i++) {
        CityMap.Street s = CITY.streets().get(i);
        double seconds = traffic.seconds(i);
        if (cost[s.from()] + seconds < cost[s.to()]) {
          cost[s.to()] = cost[s.from()] + seconds;
          changed = true;
        }
        if (cost[s.to()] + seconds < cost[s.from()]) {
          cost[s.from()] = cost[s.to()] + seconds;
          changed = true;
        }
      }
    }
    return cost;
  }
}
