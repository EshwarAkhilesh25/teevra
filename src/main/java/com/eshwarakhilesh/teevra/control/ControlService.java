package com.eshwarakhilesh.teevra.control;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.live.Signal;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/** The numbers for the control room. */
@Service
public class ControlService {
  public record Totals(
      int online, int free, int waiting, int underway, long completed, long lost, long revenuePaise,
      double waitSeconds) {}

  public record Moment(int requested, int completed, double waitSeconds) {}

  public record Zone(int zone, String owner, long epoch, int waiting) {}

  /** What the clever way of matching saves, compared with taking the nearest driver in turn. */
  public record Matching(int rounds, double seconds, double simpleSeconds, double slowestMillis) {}

  /** Questions whose only right answer is zero. */
  public record Audit(long doubleBooked, long disagreeing, long outOfOrder) {}

  public record Report(
      Totals totals, List<Moment> moments, List<Zone> zones, List<String> servers,
      Matching matching, Audit audit) {}

  private record Seen(long at, double seconds, double simpleSeconds, double millis) {}

  private final JdbcClient jdbc;
  private final TeevraProperties settings;
  private final Deque<Seen> rounds = new ArrayDeque<>();
  private volatile Audit audit = new Audit(0, 0, 0);

  ControlService(JdbcClient jdbc, TeevraProperties settings, Peers peers) {
    this.jdbc = jdbc;
    this.settings = settings;
    peers.onSignal(
        signal -> {
          if (signal.type() == Signal.Type.MATCHING) {
            remember(signal.data());
          }
        });
  }

  private void remember(JsonNode round) {
    long now = System.nanoTime();
    synchronized (rounds) {
      rounds.add(
          new Seen(
              now,
              round.get("seconds").doubleValue(),
              round.get("simpleSeconds").doubleValue(),
              round.get("millis").doubleValue()));
      while (now - rounds.peek().at() > 300_000_000_000L) {
        rounds.poll();
      }
    }
  }

  public Report report() {
    Totals totals =
        jdbc.sql(
                """
                select (select count(*) from drivers where status <> 'OFFLINE') online,
                  (select count(*) from drivers where status = 'FREE') free,
                  (select count(*) from trips where status in ('SEARCHING', 'OFFERED')) waiting,
                  (select count(*) from trips
                    where status in ('ASSIGNED', 'ARRIVED', 'RIDING')) underway,
                  count(*) filter (where status = 'COMPLETED') completed,
                  count(*) filter (where status in ('UNSERVED', 'CANCELLED')) lost,
                  coalesce(sum(fare_paise) filter (where status = 'COMPLETED'), 0) revenue_paise,
                  coalesce(avg(extract(epoch from picked_up_at - requested_at))
                    filter (where picked_up_at > now() - interval '1 minute'), 0) * :pace
                    wait_seconds
                from trips where ended_at > now() - interval '1 hour'""")
            .param("pace", settings.pace())
            .query(Totals.class)
            .single();
    List<Moment> moments =
        jdbc.sql(
                """
                with slots as (select generate_series(0, 29) slot),
                recent as (
                  select floor(extract(epoch from now() - requested_at) / 10) asked,
                    floor(extract(epoch from now() - ended_at) / 10) ended,
                    floor(extract(epoch from now() - picked_up_at) / 10) picked,
                    status, extract(epoch from picked_up_at - requested_at) wait
                  from trips where requested_at > now() - interval '15 minutes')
                select
                  (select count(*) from recent where asked = slot) requested,
                  (select count(*) from recent where ended = slot and status = 'COMPLETED')
                    completed,
                  coalesce((select avg(wait) from recent where picked = slot), 0) * :pace
                    wait_seconds
                from slots order by slot desc""")
            .param("pace", settings.pace())
            .query(Moment.class)
            .list();
    List<Zone> zones =
        jdbc.sql(
                """
                select z.zone, case when z.lease_until > now() then z.owner end owner, z.epoch,
                  (select count(*) from trips t
                    where t.zone = z.zone and t.status in ('SEARCHING', 'OFFERED')) waiting
                from zones z where z.zone < :zones order by z.zone""")
            .param("zones", CityMap.ZONES)
            .query(Zone.class)
            .list();
    List<String> servers =
        jdbc.sql(
                "select name from servers where seen_at > now() - make_interval(secs => :time)"
                    + " order by name")
            .param("time", settings.leaseTime().toMillis() / 1000.0)
            .query(String.class)
            .list();
    return new Report(totals, moments, zones, servers, matching(), audit);
  }

  private Matching matching() {
    synchronized (rounds) {
      return new Matching(
          rounds.size(),
          rounds.stream().mapToDouble(Seen::seconds).sum(),
          rounds.stream().mapToDouble(Seen::simpleSeconds).sum(),
          rounds.stream().mapToDouble(Seen::millis).max().orElse(0));
    }
  }

  /** Looks for mistakes that must never happen, independently of the code that prevents them. */
  @Scheduled(fixedDelay = 10_000)
  public void check() {
    audit =
        jdbc.sql(
                """
                select
                  (select count(*) from (select driver_id from trips
                    where status in ('OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING')
                    group by driver_id having count(*) > 1) twice) double_booked,
                  (select count(*) from drivers d full join (select id, driver_id from trips
                      where status in ('OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING')) t
                      on t.driver_id = d.id
                    where d.trip_id is distinct from t.id) disagreeing,
                  (select count(*) from trips t where t.status = 'COMPLETED'
                    and t.ended_at > now() - interval '1 minute'
                    and (select string_agg(e.status, ' ' order by e.id) from trip_events e
                      where e.trip_id = t.id)
                      !~ '^SEARCHING (OFFERED SEARCHING )*OFFERED ASSIGNED ARRIVED RIDING COMPLETED$')
                    out_of_order""")
            .query(Audit.class)
            .single();
  }

  /** Trips of simulated passengers are only interesting for a while. */
  @Scheduled(fixedDelay = 600_000)
  void tidyUp() {
    jdbc.sql(
            "delete from trips where rider_id is null and ended_at < now() - interval '2 hours'")
        .update();
    jdbc.sql("delete from quotes where expires_at < now() - interval '1 day'").update();
  }
}
