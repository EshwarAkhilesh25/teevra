package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.HexGrid;
import com.eshwarakhilesh.teevra.dispatch.Fleet;
import com.eshwarakhilesh.teevra.dispatch.Leases;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.live.Signal;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Prices rise where many people want a car and few are free. That brings drivers there and lets
 * those who can wait do so. Each hexagon has its own factor between 1 and 2.5, and the server that
 * looks after a zone works out the factors for it.
 */
@Component
public class Surge {
  private static final double HIGHEST = 2.5;

  private record Wanted(int pickup, double weight) {}

  private final CityMap city;
  private final Fleet fleet;
  private final Leases leases;
  private final Peers peers;
  private final JdbcClient jdbc;
  private final Map<Integer, Double> factors = new ConcurrentHashMap<>();

  Surge(CityMap city, Fleet fleet, Leases leases, Peers peers, JdbcClient jdbc) {
    this.city = city;
    this.fleet = fleet;
    this.leases = leases;
    this.peers = peers;
    this.jdbc = jdbc;
    peers.onSignal(
        signal -> {
          if (signal.type() == Signal.Type.SURGE) {
            signal
                .data()
                .properties()
                .forEach(
                    entry -> {
                      int cell = Integer.parseInt(entry.getKey());
                      double factor = entry.getValue().doubleValue();
                      if (factor < 1.02) {
                        factors.remove(cell);
                      } else {
                        factors.put(cell, factor);
                      }
                    });
          }
        });
  }

  /** The factor that applies at a junction, in steps of a tenth. */
  public double at(int junction) {
    int cell = HexGrid.cell(city.x(junction), city.y(junction));
    return Math.round(factors.getOrDefault(cell, 1.0) * 10) / 10.0;
  }

  public Map<Integer, Double> factors() {
    return Map.copyOf(factors);
  }

  /** How much more is wanted than offered, turned into a price factor. */
  static double target(double wanted, double free) {
    double pressure = wanted / (free + 1);
    return Math.clamp(1 + (pressure - 0.7) * 0.6, 1, HIGHEST);
  }

  @Scheduled(fixedDelay = 3000)
  void update() {
    Set<Integer> zones = leases.zones().keySet();
    if (zones.isEmpty() || !fleet.isFresh()) {
      return;
    }
    // Whoever is still waiting counts more than somebody who has just been helped.
    double[] wanted = new double[HexGrid.CELLS];
    for (Wanted request :
        jdbc.sql(
                """
                select pickup, sum(case when status in ('SEARCHING', 'UNSERVED') then 2 else 0.6
                  end) weight
                from trips where requested_at > now() - interval '20 seconds' group by pickup""")
            .query(Wanted.class)
            .list()) {
      int cell = HexGrid.cell(city.x(request.pickup()), city.y(request.pickup()));
      // Neighbours feel it a little, so there are no cliffs between hexagons.
      wanted[cell] += request.weight() * 0.6;
      HexGrid.ring(cell, 1, next -> wanted[next] += request.weight() * 0.07);
    }
    Map<Integer, Double> changed = new HashMap<>();
    for (int cell = 0; cell < HexGrid.CELLS; cell++) {
      double x = HexGrid.centerX(cell);
      double y = HexGrid.centerY(cell);
      if (x < -HexGrid.RADIUS
          || y < -HexGrid.RADIUS
          || x > CityMap.WIDTH + HexGrid.RADIUS
          || y > CityMap.HEIGHT + HexGrid.RADIUS
          || !zones.contains(CityMap.zoneAt(x, y))) {
        continue;
      }
      double old = factors.getOrDefault(cell, 1.0);
      if (wanted[cell] == 0 && old == 1) {
        continue;
      }
      double free = fleet.freeIn(cell);
      for (int next : HexGrid.ring(cell, 1)) {
        free += fleet.freeIn(next) / 6.0;
      }
      // Moves only part of the way each time, so that prices glide instead of jumping.
      double factor = old + (target(wanted[cell], free) - old) * 0.35;
      changed.put(cell, factor < 1.02 ? 1.0 : Math.round(factor * 100) / 100.0);
    }
    if (!changed.isEmpty()) {
      peers.publish(Signal.Type.SURGE, changed);
    }
  }
}
