package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import com.eshwarakhilesh.teevra.city.Router.Route;
import com.eshwarakhilesh.teevra.dispatch.Fleet;
import com.eshwarakhilesh.teevra.trips.Trip.Status;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Prepares trips for the screen: with names, the car, the way ahead and the time it takes. */
@Component
public class TripViews {
  public record PlaceView(int junction, String name) {}

  public record DriverCard(int id, String name, Kind kind, String plate, BigDecimal rating) {}

  public record TripView(
      UUID id,
      Status status,
      Kind kind,
      String rider,
      PlaceView pickup,
      PlaceView dropoff,
      int farePaise,
      Kind.Parts fare,
      BigDecimal surge,
      int meters,
      int seconds,
      DriverCard driver,
      int[] route,
      Integer etaSeconds,
      OffsetDateTime offerUntil,
      OffsetDateTime requestedAt,
      OffsetDateTime endedAt,
      Integer stars) {}

  private final CityMap city;
  private final Router router;
  private final Conditions conditions;
  private final Fleet fleet;
  private final JdbcClient jdbc;

  TripViews(
      CityMap city, Router router, Conditions conditions, Fleet fleet, JdbcClient jdbc) {
    this.city = city;
    this.router = router;
    this.conditions = conditions;
    this.fleet = fleet;
    this.jdbc = jdbc;
  }

  public TripView view(Trip trip) {
    boolean over = trip.status().isOver();
    // Who has been asked is nobody's business until they say yes.
    boolean known = trip.driverId() != null && trip.status() != Status.OFFERED;
    Fleet.Car car = over || trip.driverId() == null ? null : fleet.find(trip.driverId());
    Route route = null;
    if (car != null) {
      int target = trip.status() == Status.RIDING ? trip.dropoff() : trip.pickup();
      route = router.route(car.junction(), target, conditions.traffic()).orElse(null);
    }
    return new TripView(
        trip.id(),
        trip.status(),
        trip.kind(),
        trip.riderName(),
        place(trip.pickup()),
        place(trip.dropoff()),
        trip.farePaise(),
        trip.kind().parts(trip.farePaise(), trip.meters(), trip.seconds()),
        trip.surge(),
        trip.meters(),
        trip.seconds(),
        known ? card(trip.driverId()) : null,
        route == null ? null : route.junctions(),
        route == null ? null : (int) route.seconds(),
        trip.offerUntil(),
        trip.requestedAt(),
        trip.endedAt(),
        trip.stars());
  }

  private PlaceView place(int junction) {
    return new PlaceView(junction, city.describe(junction));
  }

  private DriverCard card(int driver) {
    return jdbc.sql("select id, name, kind, plate, rating from drivers where id = :id")
        .param("id", driver)
        .query(DriverCard.class)
        .single();
  }
}
