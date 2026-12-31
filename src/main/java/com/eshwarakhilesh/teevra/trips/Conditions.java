package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Traffic;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.live.Signal;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** What the control room has decided: weather, traffic, closed streets, how busy the city is. */
@Component
@EnableScheduling
public class Conditions {
  public record Settings(int drivers, BigDecimal demand, boolean rushHour, boolean rain) {}

  public record State(Settings settings, List<Integer> closedStreets) {}

  private final CityMap city;
  private final JdbcClient jdbc;
  private final Peers peers;
  private final ReentrantLock refreshing = new ReentrantLock();
  private volatile State state;
  private volatile Traffic traffic;

  Conditions(CityMap city, JdbcClient jdbc, Peers peers) {
    this.city = city;
    this.jdbc = jdbc;
    this.peers = peers;
    refresh();
    peers.onSignal(
        signal -> {
          if (signal.type() == Signal.Type.SETTINGS) {
            refresh();
          }
        });
  }

  public State state() {
    return state;
  }

  public Traffic traffic() {
    return traffic;
  }

  @Scheduled(fixedDelay = 2000)
  void refresh() {
    // Not synchronized: on Java 21, a virtual thread that waits for the database in a synchronized
    // block keeps its processor. With a single one, nobody else could give their connection back.
    refreshing.lock();
    try {
      Settings settings =
          jdbc.sql("select drivers, demand, rush_hour, rain from settings")
              .query(Settings.class)
              .single();
      List<Integer> closed =
          jdbc.sql("select street from closed_streets order by street").query(Integer.class).list();
      State fresh = new State(settings, closed);
      if (!fresh.equals(state)) {
        traffic = new Traffic(city, settings.rushHour(), settings.rain(), closed);
        state = fresh;
      }
    } finally {
      refreshing.unlock();
    }
  }

  public void change(Settings settings) {
    jdbc.sql(
            """
            update settings set drivers = :drivers, demand = :demand, rush_hour = :rush,
              rain = :rain""")
        .param("drivers", settings.drivers())
        .param("demand", settings.demand())
        .param("rush", settings.rushHour())
        .param("rain", settings.rain())
        .update();
    peers.publish(Signal.Type.SETTINGS, Map.of());
  }

  /** Back to an ordinary day, with as many passengers as the drivers can serve. */
  public void reset(int maxDrivers) {
    int drivers = Math.min(1200, maxDrivers);
    jdbc.sql("delete from closed_streets").update();
    change(new Settings(drivers, BigDecimal.valueOf(Math.max(1, drivers / 150)), false, false));
  }

  public void close(int street, boolean closed) {
    jdbc.sql(
            closed
                ? "insert into closed_streets (street) values (:street) on conflict do nothing"
                : "delete from closed_streets where street = :street")
        .param("street", street)
        .update();
    peers.publish(Signal.Type.SETTINGS, Map.of());
  }
}
