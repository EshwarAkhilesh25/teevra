package com.eshwarakhilesh.teevra.dispatch;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.live.Peers;
import jakarta.annotation.PreDestroy;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Divides the zones among the servers that are alive.
 *
 * <p>A zone is only borrowed: its owner must confirm it every second. If a server dies, its zones
 * become free after the lease time, and the others take them. If a server is merely slow, it might
 * still believe it owns a zone. That's why each new owner gets a higher epoch, and every decision
 * is checked against it in the same transaction ({@link #HOLDS}).
 */
@Component
public class Leases {
  /** The simulation is handed out in the same way as a zone. */
  public static final int SIMULATION = CityMap.ZONES;

  /** Add this to a statement so that it does nothing if the zone has a new owner. */
  public static final String HOLDS =
      """
      exists (select 1 from zones where zone = :zone and owner = :owner and epoch = :epoch
        for share)""";

  private record Row(int zone, long epoch) {}

  private static final Logger log = LoggerFactory.getLogger(Leases.class);

  private final JdbcClient jdbc;
  private final Peers peers;
  private final TeevraProperties settings;
  private final Map<Integer, Long> held = new ConcurrentHashMap<>();
  private volatile long validUntil = System.nanoTime();
  private volatile boolean running = true;
  private final Thread thread;

  Leases(JdbcClient jdbc, Peers peers, TeevraProperties settings) {
    this.jdbc = jdbc;
    this.peers = peers;
    this.settings = settings;
    this.thread = Thread.ofVirtual().name("leases").start(this::keep);
  }

  public String server() {
    return settings.serverName();
  }

  /** The epoch under which this server holds a zone, or null. */
  public Long epoch(int zone) {
    return System.nanoTime() < validUntil ? held.get(zone) : null;
  }

  public Map<Integer, Long> zones() {
    if (System.nanoTime() >= validUntil) {
      return Map.of();
    }
    Map<Integer, Long> zones = new java.util.TreeMap<>(held);
    zones.remove(SIMULATION);
    return zones;
  }

  private void keep() {
    while (running) {
      try {
        renew();
        Thread.sleep(settings.leaseTime().toMillis() / 3);
      } catch (InterruptedException e) {
        return;
      } catch (RuntimeException e) {
        if (running) {
          log.warn("Could not confirm the zones: {}", e.getMessage());
          pause();
        }
      }
    }
  }

  private static void pause() {
    try {
      Thread.sleep(300);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  private void renew() {
    // Counted from before the request, so we always stop a little before the database lets go.
    long start = System.nanoTime();
    double time = settings.leaseTime().toMillis() / 1000.0;
    int servers = peers.meet();
    List<Row> confirmed =
        jdbc.sql(
                """
                update zones set lease_until = now() + make_interval(secs => :time)
                where owner = :me and lease_until > now() returning zone, epoch""")
            .param("time", time)
            .param("me", server())
            .query(Row.class)
            .list();
    int mine = (int) confirmed.stream().filter(row -> row.zone() != SIMULATION).count();
    int share = (int) Math.ceil((double) CityMap.ZONES / servers);
    if (mine > share) {
      jdbc.sql(
              """
              update zones set owner = null, lease_until = '-infinity' where zone in (
                select zone from zones where owner = :me and zone < :zones
                order by zone desc limit :surplus)""")
          .param("me", server())
          .param("zones", CityMap.ZONES)
          .param("surplus", mine - share)
          .update();
    }
    int wanted = Math.max(0, share - mine);
    jdbc.sql(
            """
            update zones set owner = :me, epoch = epoch + 1,
              lease_until = now() + make_interval(secs => :time)
            where zone in (
                select zone from zones where lease_until <= now() and zone < :zones
                order by zone limit :wanted for update skip locked)
              or zone in (
                select zone from zones where lease_until <= now() and zone = :zones
                for update skip locked)""")
        .param("me", server())
        .param("time", time)
        .param("zones", CityMap.ZONES)
        .param("wanted", wanted)
        .update();
    List<Row> now =
        jdbc.sql("select zone, epoch from zones where owner = :me and lease_until > now()")
            .param("me", server())
            .query(Row.class)
            .list();
    Map<Integer, Long> current = new java.util.HashMap<>();
    now.forEach(row -> current.put(row.zone(), row.epoch()));
    if (!current.keySet().equals(held.keySet())) {
      log.info("{} now looks after zones {}", server(), current.keySet());
    }
    held.keySet().retainAll(current.keySet());
    held.putAll(current);
    validUntil = start + settings.leaseTime().toNanos() - 200_000_000L;
  }

  /** Gives everything back at once instead of letting the others wait. */
  @PreDestroy
  void stop() throws InterruptedException {
    running = false;
    thread.interrupt();
    thread.join(1000);
    held.clear();
    jdbc.sql("update zones set owner = null, lease_until = '-infinity' where owner = :me")
        .param("me", server())
        .update();
    jdbc.sql("delete from servers where name = :me").param("me", server()).update();
  }
}
