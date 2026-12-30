package com.eshwarakhilesh.teevra.city;

import java.util.BitSet;
import java.util.Collection;

/** How fast the city moves right now. Never changes; a new situation is a new object. */
public final class Traffic {
  private static final double FASTEST = 48 / 3.6;

  private final CityMap city;
  private final double[] seconds;
  private final BitSet closed = new BitSet();

  public Traffic(CityMap city, boolean rushHour, boolean rain, Collection<Integer> closedStreets) {
    this.city = city;
    closedStreets.forEach(closed::set);
    seconds = new double[city.streets.size()];
    for (int i = 0; i < seconds.length; i++) {
      CityMap.Street street = city.streets.get(i);
      double middle = (city.centrality[street.from()] + city.centrality[street.to()]) / 2;
      double speed = street.kind().metersPerSecond * (1 - 0.25 * middle);
      if (rushHour) {
        speed *= 1 - 0.5 * middle;
      }
      if (rain) {
        speed *= 0.75;
      }
      seconds[i] = street.meters() / speed;
    }
  }

  public boolean isClosed(int street) {
    return closed.get(street);
  }

  /** Seconds to drive along a street. A closed one takes forever. */
  public double seconds(int street) {
    return closed.get(street) ? Double.POSITIVE_INFINITY : seconds[street];
  }

  /** Never more than the real time, which is what route finding relies on. */
  double atLeast(int from, int to) {
    return Math.hypot(city.x[from] - city.x[to], city.y[from] - city.y[to]) / FASTEST;
  }
}
