package com.eshwarakhilesh.teevra.simulation;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import com.eshwarakhilesh.teevra.city.Traffic;
import com.eshwarakhilesh.teevra.dispatch.Fleet;
import com.eshwarakhilesh.teevra.dispatch.Leases;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.trips.Conditions;
import com.eshwarakhilesh.teevra.trips.DriverService;
import com.eshwarakhilesh.teevra.trips.Kind;
import com.eshwarakhilesh.teevra.trips.Trip.Status;
import com.eshwarakhilesh.teevra.trips.TripService;
import jakarta.annotation.PreDestroy;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Brings the city to life. It drives every car along real routes and lets passengers appear.
 *
 * <p>It uses the same {@link TripService} as everybody else and has no shortcuts. It also keeps
 * nothing important to itself: twice a second it reads from the database what each driver should be
 * doing. If the server running it dies, another one reads the same and simply continues.
 */
@Component
@ConditionalOnProperty("teevra.simulation")
class Simulation {
  private record Task(UUID id, Status status, int driverId, int pickup, int dropoff) {}

  private record Row(
      int id, boolean real, Kind kind, double x, double y, int junction, Integer goal) {}

  /** A car on its way along {@code route}, somewhere between two junctions. */
  private static final class Car {
    final int id;
    Kind kind;
    boolean real;
    double x;
    double y;
    double heading;
    int junction;
    int[] route = {};
    int leg;
    double secondsIntoLeg;
    double rest;
    Task task;
    Integer goal;

    /** When a decision or boarding is finished, in seconds of this simulation. */
    double readyAt;

    /** The step that is being written to the database right now. */
    volatile String busyWith;

    Car(int id) {
      this.id = id;
    }

    boolean isDriving() {
      return leg < route.length - 1;
    }

    int state() {
      return task == null || task.status() == Status.OFFERED
          ? Fleet.FREE
          : task.status() == Status.RIDING ? Fleet.RIDING : Fleet.TO_PICKUP;
    }
  }

  private static final Logger log = LoggerFactory.getLogger(Simulation.class);
  private static final long STEP_MILLIS = 500;
  private static final String[] NAMES =
      ("Aarav Aditi Ananya Anjali Arjun Ayesha Bhavna Chetan Deepa Dev Esha Farhan Gauri Harish Imran Isha Jaya"
              + " Kabir Karan Kavya Lakshmi Leela Manish Meera Mohan Nadia Naveen Nisha Omar Pooja"
              + " Pranav Priya Rahul Rekha Rohan Sana Sanjay Shreya Suresh Tara Swathi Uma Varun Venkat Vikram"
              + " Yash Zara")
          .split(" ");

  private final TeevraProperties settings;
  private final CityMap city;
  private final Router router;
  private final Conditions conditions;
  private final Leases leases;
  private final TripService trips;
  private final Peers peers;
  private final JdbcClient jdbc;
  private final Traffic open;
  private final Crowd crowd;
  private final Map<Integer, Car> cars = new HashMap<>();
  private final ExecutorService workers = Executors.newVirtualThreadPerTaskExecutor();

  /** Keeps the simulation from taking all database connections. */
  private final Semaphore turns = new Semaphore(8);

  private final Thread thread;
  private volatile boolean running = true;
  private double clock;
  private Traffic lastTraffic;

  Simulation(
      TeevraProperties settings,
      CityMap city,
      Router router,
      Conditions conditions,
      Leases leases,
      TripService trips,
      Peers peers,
      JdbcClient jdbc) {
    this.settings = settings;
    this.city = city;
    this.router = router;
    this.conditions = conditions;
    this.leases = leases;
    this.trips = trips;
    this.peers = peers;
    this.jdbc = jdbc;
    this.open = new Traffic(city, false, false, List.of());
    this.crowd = new Crowd(city);
    this.thread = Thread.ofPlatform().name("simulation").daemon().start(this::run);
  }

  private void run() {
    long next = System.nanoTime();
    for (int step = 0; running; step++) {
      try {
        if (leases.epoch(Leases.SIMULATION) == null) {
          cars.clear();
          step = -1;
        } else {
          if (step % 4 == 0) {
            meetDrivers();
          }
          readTasks();
          move(STEP_MILLIS / 1000.0 * settings.pace());
          peers.publishPositions(Fleet.write(positions()));
          if (step % 6 == 5) {
            savePositions();
          }
          callCars(STEP_MILLIS / 1000.0);
        }
        next = Math.max(next + STEP_MILLIS * 1_000_000, System.nanoTime() - 100_000_000);
        Thread.sleep(Math.max(1, (next - System.nanoTime()) / 1_000_000));
      } catch (InterruptedException e) {
        return;
      } catch (RuntimeException e) {
        if (running) {
          log.warn("The simulation stumbled and goes on: {}", e.toString());
        }
      }
    }
  }

  // ---------- drivers ----------

  /** Brings as many drivers online as the control room wants, and learns about real ones. */
  private void meetDrivers() {
    int wanted = conditions.state().settings().drivers();
    int existing =
        jdbc.sql("select count(*) from drivers where account_id is null")
            .query(Integer.class)
            .single();
    if (existing < wanted) {
      hire(wanted - existing);
    }
    int online =
        jdbc.sql(
                "select count(*) from drivers where account_id is null and status <> 'OFFLINE'")
            .query(Integer.class)
            .single();
    if (online != wanted) {
      jdbc.sql(
              """
              update drivers set status = :to where id in (select id from drivers
                where account_id is null and status = :from order by id limit :count)""")
          .param("from", online < wanted ? "OFFLINE" : "FREE")
          .param("to", online < wanted ? "FREE" : "OFFLINE")
          .param("count", Math.abs(wanted - online))
          .update();
    }
    Set<Integer> present = new HashSet<>();
    for (Row row :
        jdbc.sql(
                """
                select id, account_id is not null as "real", kind, x, y, junction, goal
                from drivers where status <> 'OFFLINE'""")
            .query(Row.class)
            .list()) {
      present.add(row.id());
      Car car = cars.get(row.id());
      if (car == null) {
        car = new Car(row.id());
        car.x = row.x();
        car.y = row.y();
        car.junction = row.junction();
        car.rest = random(120);
        cars.put(row.id(), car);
      }
      car.kind = row.kind();
      car.real = row.real();
      car.goal = row.goal();
    }
    cars.keySet().retainAll(present);
  }

  private void hire(int count) {
    Integer[] junctions = new Integer[count];
    String[] names = new String[count];
    String[] kinds = new String[count];
    String[] plates = new String[count];
    Double[] ratings = new Double[count];
    Double[] xs = new Double[count];
    Double[] ys = new Double[count];
    for (int i = 0; i < count; i++) {
      junctions[i] = crowd.somewhere();
      names[i] = name();
      kinds[i] = (random(10) < 6 ? Kind.AUTO : Kind.CAB).name();
      plates[i] = DriverService.plate();
      ratings[i] = Math.round((4.2 + random(0.8)) * 10) / 10.0;
      xs[i] = city.x(junctions[i]);
      ys[i] = city.y(junctions[i]);
    }
    jdbc.sql(
            """
            insert into drivers (name, kind, plate, rating, x, y, junction)
            select * from unnest(:names::text[], :kinds::text[], :plates::text[],
              :ratings::float8[], :xs::float8[], :ys::float8[], :junctions::int[])""")
        .param("names", names)
        .param("kinds", kinds)
        .param("plates", plates)
        .param("ratings", ratings)
        .param("xs", xs)
        .param("ys", ys)
        .param("junctions", junctions)
        .update();
  }

  private void savePositions() {
    List<Car> all = List.copyOf(cars.values());
    jdbc.sql(
            """
            update drivers d set x = c.x, y = c.y, junction = c.junction
            from unnest(:ids::int[], :xs::float8[], :ys::float8[], :junctions::int[])
              as c(id, x, y, junction)
            where d.id = c.id""")
        .param("ids", all.stream().map(car -> car.id).toArray(Integer[]::new))
        .param("xs", all.stream().map(car -> car.x).toArray(Double[]::new))
        .param("ys", all.stream().map(car -> car.y).toArray(Double[]::new))
        .param("junctions", all.stream().map(car -> car.junction).toArray(Integer[]::new))
        .update();
  }

  // ---------- trips ----------

  private void readTasks() {
    Map<Integer, Task> tasks = new HashMap<>();
    jdbc.sql(
            """
            select id, status, driver_id, pickup, dropoff from trips
            where status in ('OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING')""")
        .query(Task.class)
        .list()
        .forEach(task -> tasks.put(task.driverId(), task));
    for (Car car : cars.values()) {
      Task task = tasks.get(car.id);
      if (java.util.Objects.equals(task, car.task)) {
        continue;
      }
      boolean wasWorking = car.task != null && car.task.status() != Status.OFFERED;
      car.task = task;
      if (task == null) {
        if (wasWorking) {
          stop(car);
          car.rest = random(60);
        }
        continue;
      }
      switch (task.status()) {
        case OFFERED -> car.readyAt = clock + 10 + random(20);
        case ASSIGNED -> driveTo(car, task.pickup());
        case ARRIVED -> {
          stop(car);
          car.readyAt = clock + 20 + random(40);
        }
        case RIDING -> driveTo(car, task.dropoff());
        default -> {}
      }
    }
  }

  /** What a car has to do once it has arrived somewhere or a pause is over. */
  private void act(Car car) {
    Task task = car.task;
    if (task == null) {
      wander(car);
      return;
    }
    switch (task.status()) {
      case OFFERED -> {
        // Real drivers decide for themselves.
        if (!car.real && clock >= car.readyAt) {
          boolean accepts = random(100) >= 5;
          write(
              car,
              () -> {
                if (accepts) {
                  trips.accept(task.id(), car.id);
                } else {
                  trips.refuse(task.id(), car.id, false);
                }
              });
        }
      }
      case ASSIGNED -> {
        if (!car.isDriving()) {
          write(car, () -> trips.arrive(task.id(), car.id));
        }
      }
      case ARRIVED -> {
        if (clock >= car.readyAt) {
          write(car, () -> trips.start(task.id(), car.id));
        }
      }
      case RIDING -> {
        if (!car.isDriving()) {
          write(car, () -> trips.complete(task.id(), car.id));
        }
      }
      default -> {}
    }
  }

  /** Each step is written once. The result arrives with the next reading of the tasks. */
  private void write(Car car, Runnable step) {
    String name = car.task.id() + " " + car.task.status();
    if (name.equals(car.busyWith)) {
      return;
    }
    car.busyWith = name;
    workers.submit(
        () -> {
          try {
            turns.acquire();
            try {
              step.run();
            } finally {
              turns.release();
            }
          } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
          } catch (RuntimeException e) {
            // Not done, so it has to be tried again.
            car.busyWith = null;
          }
        });
  }

  // ---------- driving ----------

  private void move(double seconds) {
    clock += seconds;
    Traffic traffic = conditions.traffic();
    if (traffic != lastTraffic) {
      lastTraffic = traffic;
      cars.values().forEach(car -> avoidClosedStreets(car, traffic));
    }
    for (Car car : cars.values()) {
      double left = seconds;
      while (car.isDriving() && left > 0) {
        int from = car.route[car.leg];
        int to = car.route[car.leg + 1];
        int street = city.streetBetween(from, to);
        double needed = traffic.seconds(street);
        if (Double.isInfinite(needed)) {
          // Closed while we were in it: drive out slowly.
          needed = open.seconds(street) * 2;
        }
        double rest = needed - car.secondsIntoLeg;
        if (left >= rest) {
          left -= rest;
          car.leg++;
          car.secondsIntoLeg = 0;
        } else {
          car.secondsIntoLeg += left;
          left = 0;
        }
        double share = car.secondsIntoLeg / needed;
        int a = car.isDriving() ? car.route[car.leg] : to;
        int b = car.isDriving() ? car.route[car.leg + 1] : to;
        car.x = city.x(a) + (city.x(b) - city.x(a)) * share;
        car.y = city.y(a) + (city.y(b) - city.y(a)) * share;
        car.heading = Math.atan2(city.y(to) - city.y(from), city.x(to) - city.x(from));
        car.junction = b;
      }
      car.rest -= seconds;
      act(car);
    }
  }

  private void driveTo(Car car, int target) {
    int start = car.isDriving() ? car.route[car.leg + 1] : car.junction;
    Router.Route route =
        router
            .route(start, target, conditions.traffic())
            // Cut off by closed streets. Somebody lets us through in the end.
            .or(() -> router.route(start, target, open))
            .orElseThrow();
    if (car.isDriving()) {
      // Finish the current street first, there is no turning in the middle.
      int[] whole = new int[route.junctions().length + 1];
      whole[0] = car.route[car.leg];
      System.arraycopy(route.junctions(), 0, whole, 1, route.junctions().length);
      car.route = whole;
    } else {
      car.route = route.junctions();
      car.secondsIntoLeg = 0;
    }
    car.leg = 0;
  }

  private static void stop(Car car) {
    car.route = new int[0];
    car.leg = 0;
    car.secondsIntoLeg = 0;
  }

  private void avoidClosedStreets(Car car, Traffic traffic) {
    for (int i = car.leg + 1; i < car.route.length - 1; i++) {
      if (traffic.isClosed(city.streetBetween(car.route[i], car.route[i + 1]))) {
        driveTo(car, car.route[car.route.length - 1]);
        return;
      }
    }
  }

  /** Free drivers cruise towards busy places, or stand still for a while. */
  private void wander(Car car) {
    if (car.real) {
      if (car.goal != null
          && car.goal != (car.route.length == 0 ? -1 : car.route[car.route.length - 1])) {
        driveTo(car, car.goal);
      }
      return;
    }
    if (car.isDriving() || car.rest > 0) {
      return;
    }
    int target = crowd.near(car.junction);
    if (target != car.junction) {
      driveTo(car, target);
    }
    car.rest = 90 + random(450);
  }

  private List<Fleet.Car> positions() {
    return cars.values().stream()
        .map(
            car ->
                new Fleet.Car(
                    car.id, car.kind, car.state(), car.x, car.y, car.heading, car.junction))
        .toList();
  }

  // ---------- passengers ----------

  private void callCars(double seconds) {
    Conditions.Settings now = conditions.state().settings();
    double expected =
        now.demand().doubleValue()
            * (now.rushHour() ? 1.6 : 1)
            * (now.rain() ? 1.25 : 1)
            * seconds;
    for (int i = crowd.poisson(expected); i > 0; i--) {
      Crowd.Wish wish = crowd.wish(now.rushHour());
      Kind kind = random(10) < 6 ? Kind.AUTO : Kind.CAB;
      double patience = 0.3 + random(1.4);
      workers.submit(
          () -> {
            try {
              turns.acquire();
              try {
                trips.requestSimulated(name(), kind, wish.from(), wish.to(), patience);
              } finally {
                turns.release();
              }
            } catch (InterruptedException e) {
              Thread.currentThread().interrupt();
            } catch (RuntimeException e) {
              log.debug("A passenger changed their mind: {}", e.toString());
            }
          });
    }
  }

  private static String name() {
    return NAMES[ThreadLocalRandom.current().nextInt(NAMES.length)];
  }

  private static double random(double below) {
    return ThreadLocalRandom.current().nextDouble(below);
  }

  @PreDestroy
  void stop() throws InterruptedException {
    running = false;
    thread.interrupt();
    thread.join(1000);
    workers.shutdown();
  }
}
