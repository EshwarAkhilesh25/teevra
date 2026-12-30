package com.eshwarakhilesh.teevra.trips;

import static com.eshwarakhilesh.teevra.trips.Trip.Status.ARRIVED;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.ASSIGNED;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.CANCELLED;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.COMPLETED;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.OFFERED;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.RIDING;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.SEARCHING;
import static com.eshwarakhilesh.teevra.trips.Trip.Status.UNSERVED;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import com.eshwarakhilesh.teevra.city.Router.Route;
import com.eshwarakhilesh.teevra.dispatch.Fleet;
import com.eshwarakhilesh.teevra.dispatch.Leases;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.live.Signal;
import com.eshwarakhilesh.teevra.shared.Problem;
import com.eshwarakhilesh.teevra.trips.Trip.Status;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Everything that can happen to a trip.
 *
 * <p>Each step only works from the right previous state, checked by the database in the same
 * statement that makes the change. Two people who act at the same moment therefore can't both
 * succeed, whichever servers they are connected to.
 */
@Service
public class TripService {
  public record Quote(
      UUID id,
      Kind kind,
      BigDecimal surge,
      int farePaise,
      int meters,
      int seconds,
      Integer pickupSeconds) {}

  /** {@code route} is the way to the target, for drawing it on the map. */
  public record Quotes(List<Quote> choices, int[] route) {}

  private static final String COLUMNS =
      """
      id, rider_id, rider_name, kind, zone, pickup, dropoff, surge, fare_paise, meters, seconds,
      status, driver_id, offer_until, requested_at, picked_up_at, ended_at, stars
      """;

  private static final Set<Status> BEFORE_THE_RIDE = Set.of(SEARCHING, OFFERED, ASSIGNED, ARRIVED);

  private final JdbcClient jdbc;
  private final TransactionTemplate transaction;
  private final CityMap city;
  private final Router router;
  private final Conditions conditions;
  private final Surge surge;
  private final Fleet fleet;
  private final Leases leases;
  private final Peers peers;
  private final TeevraProperties settings;

  TripService(
      JdbcClient jdbc,
      TransactionTemplate transaction,
      CityMap city,
      Router router,
      Conditions conditions,
      Surge surge,
      Fleet fleet,
      Leases leases,
      Peers peers,
      TeevraProperties settings) {
    this.jdbc = jdbc;
    this.transaction = transaction;
    this.city = city;
    this.router = router;
    this.conditions = conditions;
    this.surge = surge;
    this.fleet = fleet;
    this.leases = leases;
    this.peers = peers;
    this.settings = settings;
  }

  // ---------- asking for a ride ----------

  /** The price is fixed for two minutes, whatever happens to demand meanwhile. */
  public Quotes quote(SignedIn rider, int pickup, int dropoff) {
    if (pickup == dropoff) {
      throw Problem.conflict("Choose two different places");
    }
    Route route = routeOrProblem(pickup, dropoff);
    double factor = surge.at(pickup);
    List<Quote> choices = new ArrayList<>();
    for (Kind kind : Kind.values()) {
      int fare = kind.fare(route.meters(), route.seconds(), factor);
      UUID id =
          jdbc.sql(
                  """
                  insert into quotes (account_id, kind, pickup, dropoff, surge, fare_paise, meters,
                    seconds, expires_at)
                  values (:account, :kind, :pickup, :dropoff, :surge, :fare, :meters, :seconds,
                    now() + interval '2 minutes') returning id""")
              .param("account", rider.id())
              .param("kind", kind.name())
              .param("pickup", pickup)
              .param("dropoff", dropoff)
              .param("surge", factor)
              .param("fare", fare)
              .param("meters", (int) route.meters())
              .param("seconds", (int) route.seconds())
              .query(UUID.class)
              .single();
      choices.add(
          new Quote(
              id,
              kind,
              BigDecimal.valueOf(factor),
              fare,
              (int) route.meters(),
              (int) route.seconds(),
              pickupSeconds(pickup, kind)));
    }
    return new Quotes(choices, route.junctions());
  }

  private Route routeOrProblem(int from, int to) {
    return router
        .route(from, to, conditions.traffic())
        .orElseThrow(() -> Problem.conflict("Closed streets cut this place off at the moment"));
  }

  private Integer pickupSeconds(int pickup, Kind kind) {
    int[] nearest =
        fleet.nearest(city.x(pickup), city.y(pickup), kind, 4, id -> true).stream()
            .mapToInt(Fleet.Car::junction)
            .toArray();
    double seconds = Double.POSITIVE_INFINITY;
    for (double each : router.secondsTo(pickup, nearest, 3600, conditions.traffic())) {
      seconds = Math.min(seconds, each);
    }
    return Double.isInfinite(seconds) ? null : (int) seconds;
  }

  /** Sending the same quote twice, for example after a lost answer, gives the same trip. */
  public UUID request(SignedIn rider, UUID quote) {
    record Accepted(Kind kind, int pickup, int dropoff, BigDecimal surge, int farePaise, int meters,
        int seconds, boolean expired) {}
    Accepted accepted =
        jdbc.sql(
                """
                select kind, pickup, dropoff, surge, fare_paise, meters, seconds,
                  expires_at < now() expired
                from quotes where id = :id and account_id = :account""")
            .param("id", quote)
            .param("account", rider.id())
            .query(Accepted.class)
            .optional()
            .orElseThrow(() -> Problem.notFound("This price doesn't exist"));
    Optional<UUID> repeated =
        jdbc.sql("select id from trips where quote_id = :quote")
            .param("quote", quote)
            .query(UUID.class)
            .optional();
    if (repeated.isPresent()) {
      return repeated.get();
    }
    if (accepted.expired()) {
      throw Problem.conflict("This price has expired. Here is a new one.");
    }
    try {
      return insert(
          rider.id(), rider.name(), quote, accepted.kind(), accepted.pickup(), accepted.dropoff(),
          accepted.surge().doubleValue(), accepted.farePaise(), accepted.meters(),
          accepted.seconds());
    } catch (DuplicateKeyException e) {
      return jdbc.sql("select id from trips where quote_id = :quote")
          .param("quote", quote)
          .query(UUID.class)
          .optional()
          .orElseThrow(() -> Problem.conflict("You already have a ride"));
    }
  }

  /** A passenger of the simulation. They get no quote and think about the price themselves. */
  public void requestSimulated(String name, Kind kind, int pickup, int dropoff, double patience) {
    Optional<Route> route = router.route(pickup, dropoff, conditions.traffic());
    double factor = surge.at(pickup);
    if (route.isEmpty() || factor - 1 > patience) {
      return;
    }
    double meters = route.get().meters();
    double seconds = route.get().seconds();
    insert(
        null, name, null, kind, pickup, dropoff, factor, kind.fare(meters, seconds, factor),
        (int) meters, (int) seconds);
  }

  private UUID insert(
      UUID rider, String name, UUID quote, Kind kind, int pickup, int dropoff, double factor,
      int fare, int meters, int seconds) {
    UUID id =
        jdbc.sql(
                """
                with trip as (
                  insert into trips (rider_id, rider_name, quote_id, kind, zone, pickup, dropoff,
                    surge, fare_paise, meters, seconds)
                  values (:rider, :name, :quote, :kind, :zone, :pickup, :dropoff, :surge, :fare,
                    :meters, :seconds) returning id, status),
                event as (insert into trip_events (trip_id, status) select id, status from trip)
                select id from trip""")
            .param("rider", rider, java.sql.Types.OTHER)
            .param("name", name)
            .param("quote", quote, java.sql.Types.OTHER)
            .param("kind", kind.name())
            .param("zone", city.zone(pickup))
            .param("pickup", pickup)
            .param("dropoff", dropoff)
            .param("surge", factor)
            .param("fare", fare)
            .param("meters", meters)
            .param("seconds", seconds)
            .query(UUID.class)
            .single();
    show("request", pickup);
    if (rider != null) {
      tell(id, rider, null);
    }
    return id;
  }

  // ---------- finding a driver ----------

  /**
   * Reserves a driver and asks them. It works only if the driver is still free, the passenger is
   * still waiting, and this server still looks after the zone.
   */
  public boolean offer(int zone, long epoch, UUID trip, int driver) {
    Boolean done =
        transaction.execute(
            status -> {
              int reserved =
                  jdbc.sql(
                          """
                          update drivers set status = 'OFFERED', trip_id = :trip, goal = null
                          where id = :driver and status = 'FREE' and """
                              + " " + Leases.HOLDS)
                      .param("trip", trip)
                      .param("driver", driver)
                      .param("zone", zone)
                      .param("owner", leases.server())
                      .param("epoch", epoch)
                      .update();
              boolean offered =
                  reserved == 1
                      && move(trip, driver, Set.of(SEARCHING), OFFERED,
                              "driver_id = :driver, offer_until = now() + make_interval(secs => "
                                  + settings.offerTime().toMillis() / 1000.0 + ")")
                          .isPresent();
              if (!offered) {
                status.setRollbackOnly();
              }
              return offered;
            });
    if (Boolean.TRUE.equals(done)) {
      tell(trip, null, driver);
    }
    return Boolean.TRUE.equals(done);
  }

  public boolean accept(UUID trip, int driver) {
    return step(trip, driver, Set.of(OFFERED), ASSIGNED, null, "BUSY", null);
  }

  /** The driver says no, or nothing at all. The passenger goes back into the next round. */
  public boolean refuse(UUID trip, int driver, boolean missed) {
    Boolean done =
        transaction.execute(
            status -> {
              Optional<Trip> moved =
                  move(trip, driver, Set.of(OFFERED), SEARCHING,
                      "driver_id = null, offer_until = null");
              if (moved.isEmpty()) {
                return false;
              }
              jdbc.sql(
                      """
                      insert into refusals (trip_id, driver_id) values (:trip, :driver)
                      on conflict do nothing""")
                  .param("trip", trip)
                  .param("driver", driver)
                  .update();
              // A real driver who doesn't answer has probably put the phone away.
              jdbc.sql(
                      """
                      update drivers set trip_id = null, status =
                        case when :missed and account_id is not null then 'OFFLINE' else 'FREE' end
                      where id = :driver and trip_id = :trip""")
                  .param("missed", missed)
                  .param("driver", driver)
                  .param("trip", trip)
                  .update();
              return true;
            });
    if (Boolean.TRUE.equals(done)) {
      tell(trip, null, driver);
    }
    return Boolean.TRUE.equals(done);
  }

  public void giveUp(UUID trip) {
    step(trip, null, Set.of(SEARCHING), UNSERVED, "ended_at = now()", null, "lost");
  }

  // ---------- the ride ----------

  public boolean arrive(UUID trip, int driver) {
    return step(trip, driver, Set.of(ASSIGNED), ARRIVED, null, null, null);
  }

  public boolean start(UUID trip, int driver) {
    return step(trip, driver, Set.of(ARRIVED), RIDING, "picked_up_at = now()", null, "pickup");
  }

  public boolean complete(UUID trip, int driver) {
    return step(trip, driver, Set.of(RIDING), COMPLETED, "ended_at = now()", "FREE", "dropoff");
  }

  /** Passengers can change their mind until they sit in the car. */
  public void cancel(SignedIn rider, UUID trip) {
    find(trip, rider);
    if (!step(trip, null, BEFORE_THE_RIDE, CANCELLED, "ended_at = now()", "FREE", "lost")) {
      throw Problem.conflict("It is too late to cancel this ride");
    }
  }

  public void rate(SignedIn rider, UUID trip, int stars) {
    find(trip, rider);
    int rated =
        jdbc.sql(
                """
                update trips set stars = :stars
                where id = :trip and status = 'COMPLETED' and stars is null""")
            .param("stars", stars)
            .param("trip", trip)
            .update();
    if (rated == 0) {
      throw Problem.conflict("Only a finished ride can be rated, and only once");
    }
    jdbc.sql(
            """
            update drivers set rating = (select round(avg(stars), 1) from (
              select stars from trips where driver_id = drivers.id and stars is not null
              order by ended_at desc limit 50) recent)
            where id = (select driver_id from trips where id = :trip)""")
        .param("trip", trip)
        .update();
    tell(trip, rider.id(), null);
  }

  private boolean step(
      UUID trip, Integer driver, Set<Status> from, Status to, String more, String driverStatus,
      String event) {
    Trip moved =
        transaction.execute(
            status -> {
              Trip result = move(trip, driver, from, to, more).orElse(null);
              if (result != null && result.driverId() != null && driverStatus != null) {
                jdbc.sql(
                        """
                        update drivers set status = :status,
                          trip_id = case when :status = 'FREE' then null else trip_id end
                        where id = :driver and trip_id = :trip""")
                    .param("status", driverStatus)
                    .param("driver", result.driverId())
                    .param("trip", trip)
                    .update();
              }
              return result;
            });
    if (moved == null) {
      return false;
    }
    if (event != null) {
      show(event, to == COMPLETED ? moved.dropoff() : moved.pickup());
    }
    tell(trip, moved.riderId(), moved.driverId());
    return true;
  }

  /** The one place where a trip changes its status, together with a line in its history. */
  private Optional<Trip> move(
      UUID trip, Integer driver, Set<Status> from, Status to, String more) {
    boolean chosen = to == OFFERED;
    return jdbc.sql(
            """
            with moved as (
              update trips set status = :to %s where id = :trip and status in (:from) %s
              returning %s),
            event as (
              insert into trip_events (trip_id, status, driver_id)
              select id, status, driver_id from moved)
            select * from moved"""
                .formatted(
                    more == null ? "" : ", " + more,
                    driver == null || chosen ? "" : "and driver_id = :driver",
                    COLUMNS))
        .param("trip", trip)
        .param("driver", driver)
        .param("from", from.stream().map(Enum::name).collect(Collectors.toSet()))
        .param("to", to.name())
        .query(Trip.class)
        .optional();
  }

  // ---------- telling people ----------

  private void show(String event, int junction) {
    peers.publish(
        Signal.Type.EVENT,
        Map.of("kind", event, "x", (int) city.x(junction), "y", (int) city.y(junction)));
  }

  void tell(UUID trip, UUID rider, Integer driver) {
    Map<String, Object> data = new java.util.HashMap<>();
    data.put("trip", trip);
    data.put("rider", rider);
    data.put("driver", driver);
    peers.publish(Signal.Type.TRIP, data);
  }

  // ---------- looking things up ----------

  /** Other people's trips look exactly like trips that don't exist. */
  public Trip find(UUID trip, SignedIn rider) {
    return jdbc.sql(
            "select " + COLUMNS + " from trips where id = :trip and rider_id = :rider")
        .param("trip", trip)
        .param("rider", rider.id())
        .query(Trip.class)
        .optional()
        .orElseThrow(() -> Problem.notFound("This ride doesn't exist"));
  }

  public Optional<Trip> ofDriver(int driver) {
    return jdbc.sql(
            "select " + COLUMNS + """
             from trips where driver_id = :driver
              and status in ('OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING')""")
        .param("driver", driver)
        .query(Trip.class)
        .optional();
  }

  /** The current ride, or the last one for as long as it can still be rated. */
  public Optional<Trip> ofRider(UUID rider) {
    return jdbc.sql(
            "select " + COLUMNS + """
             from trips where rider_id = :rider
              and (ended_at is null or ended_at > now() - interval '10 minutes')
            order by requested_at desc limit 1""")
        .param("rider", rider)
        .query(Trip.class)
        .optional();
  }

  /** The latest rides that a driver has finished. */
  public List<Trip> finishedBy(int driver) {
    return jdbc.sql(
            "select " + COLUMNS + """
             from trips where driver_id = :driver and status = 'COMPLETED'
            order by ended_at desc limit 50""")
        .param("driver", driver)
        .query(Trip.class)
        .list();
  }

  public List<Trip> history(SignedIn rider) {
    return jdbc.sql(
            "select " + COLUMNS + """
             from trips where rider_id = :rider and ended_at is not null
            order by requested_at desc limit 50""")
        .param("rider", rider.id())
        .query(Trip.class)
        .list();
  }
}
