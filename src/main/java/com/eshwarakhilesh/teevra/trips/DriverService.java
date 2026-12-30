package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.shared.Problem;
import com.eshwarakhilesh.teevra.trips.TripViews.TripView;
import java.math.BigDecimal;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
public class DriverService {
  public record Driver(
      int id, String name, Kind kind, String plate, BigDecimal rating, String status, int junction,
      Integer goal) {}

  public record DriverView(Driver driver, TripView trip, int todayPaise, int todayTrips) {}

  private record Today(int paise, int trips) {}

  private final JdbcClient jdbc;
  private final CityMap city;
  private final TripService trips;
  private final TripViews views;

  DriverService(JdbcClient jdbc, CityMap city, TripService trips, TripViews views) {
    this.jdbc = jdbc;
    this.city = city;
    this.trips = trips;
    this.views = views;
  }

  public void create(SignedIn user) {
    int start = city.places().get(18).junction();
    jdbc.sql(
            """
            insert into drivers (account_id, name, kind, plate, x, y, junction)
            values (:account, :name, 'AUTO', :plate, :x, :y, :junction)""")
        .param("account", user.id())
        .param("name", user.name())
        .param("plate", plate())
        .param("x", city.x(start))
        .param("y", city.y(start))
        .param("junction", start)
        .update();
  }

  public static String plate() {
    ThreadLocalRandom random = ThreadLocalRandom.current();
    return "TG %02d %c%c %04d"
        .formatted(
            random.nextInt(1, 13), 'A' + random.nextInt(26), 'A' + random.nextInt(26),
            random.nextInt(1, 10_000));
  }

  public Driver find(UUID account) {
    return jdbc.sql(
            """
            select id, name, kind, plate, rating, status, junction, goal from drivers
            where account_id = :account""")
        .param("account", account)
        .query(Driver.class)
        .single();
  }

  public void rename(UUID account, String name) {
    jdbc.sql("update drivers set name = :name where account_id = :account")
        .param("name", name)
        .param("account", account)
        .update();
  }

  public DriverView view(UUID account) {
    Driver driver = find(account);
    Today today =
        jdbc.sql(
                """
                select coalesce(sum(fare_paise), 0) paise, count(*) trips from trips
                where driver_id = :id and status = 'COMPLETED'
                  and ended_at > now() - interval '12 hours'""")
            .param("id", driver.id())
            .query(Today.class)
            .single();
    return new DriverView(
        driver,
        trips.ofDriver(driver.id()).map(views::view).orElse(null),
        today.paise(),
        today.trips());
  }

  public void goOnline(UUID account, Kind kind) {
    jdbc.sql(
            """
            update drivers set status = 'FREE', kind = :kind, goal = null
            where account_id = :account and status = 'OFFLINE'""")
        .param("kind", kind.name())
        .param("account", account)
        .update();
  }

  public void goOffline(UUID account) {
    int changed =
        jdbc.sql(
                """
                update drivers set status = 'OFFLINE', goal = null
                where account_id = :account and status in ('FREE', 'OFFLINE')""")
            .param("account", account)
            .update();
    if (changed == 0) {
      throw Problem.conflict("Finish your ride first");
    }
  }

  public void driveTo(UUID account, int junction) {
    int changed =
        jdbc.sql(
                """
                update drivers set goal = :goal
                where account_id = :account and status = 'FREE'""")
            .param("goal", junction)
            .param("account", account)
            .update();
    if (changed == 0) {
      throw Problem.conflict("You can only choose where to go while you are online and free");
    }
  }
}
