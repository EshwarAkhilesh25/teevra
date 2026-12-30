package com.eshwarakhilesh.teevra.simulation;

import com.eshwarakhilesh.teevra.city.CityMap;
import java.util.Set;
import java.util.concurrent.ThreadLocalRandom;

/** Knows where people like to go. */
class Crowd {
  record Wish(int from, int to) {}

  private static final Set<String> BUSY = Set.of("station", "work", "school");

  private final CityMap city;

  Crowd(CityMap city) {
    this.city = city;
  }

  /** Any junction. The middle of the city is more likely than its edges. */
  int somewhere() {
    ThreadLocalRandom random = ThreadLocalRandom.current();
    double x = (random.nextDouble() + random.nextDouble()) / 2;
    double y = (random.nextDouble() + random.nextDouble()) / 2;
    return city.nearestJunction(x * CityMap.WIDTH, y * CityMap.HEIGHT);
  }

  private int nearPlace(boolean busyOnly) {
    ThreadLocalRandom random = ThreadLocalRandom.current();
    CityMap.Place place;
    do {
      place = city.places().get(random.nextInt(city.places().size()));
    } while (busyOnly && !BUSY.contains(place.sort()));
    double x = city.x(place.junction()) + random.nextGaussian() * 500;
    double y = city.y(place.junction()) + random.nextGaussian() * 500;
    return city.nearestJunction(x, y);
  }

  Wish wish(boolean rushHour) {
    double luck = ThreadLocalRandom.current().nextDouble();
    int from = luck < 0.5 ? nearPlace(rushHour) : somewhere();
    int to = from;
    while (Math.hypot(city.x(from) - city.x(to), city.y(from) - city.y(to)) < 1500) {
      to = ThreadLocalRandom.current().nextDouble() < 0.5 ? nearPlace(false) : somewhere();
    }
    return new Wish(from, to);
  }

  /** Where a free driver goes next: to a busy place if one is close, else around the corner. */
  int near(int junction) {
    int place = nearPlace(false);
    if (distance(junction, place) < 6600) {
      return place;
    }
    ThreadLocalRandom random = ThreadLocalRandom.current();
    return city.nearestJunction(
        city.x(junction) + random.nextGaussian() * 2100,
        city.y(junction) + random.nextGaussian() * 2100);
  }

  private double distance(int a, int b) {
    return Math.hypot(city.x(a) - city.x(b), city.y(a) - city.y(b));
  }

  /** How many independent things happen if {@code expected} happen on average (Knuth's way). */
  int poisson(double expected) {
    double limit = Math.exp(-expected);
    double product = ThreadLocalRandom.current().nextDouble();
    int count = 0;
    while (product > limit) {
      product *= ThreadLocalRandom.current().nextDouble();
      count++;
    }
    return count;
  }
}
