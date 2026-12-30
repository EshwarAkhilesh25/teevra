package com.eshwarakhilesh.chowk.city;

import com.eshwarakhilesh.chowk.city.CityMap.District;
import com.eshwarakhilesh.chowk.city.CityMap.Park;
import com.eshwarakhilesh.chowk.city.CityMap.Place;
import com.eshwarakhilesh.chowk.city.CityMap.Street;
import com.eshwarakhilesh.chowk.city.CityMap.StreetKind;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.SplittableRandom;

/**
 * Draws a city that never existed: a grid of streets, bent and partly erased, with avenues, a
 * river, a few bridges and some parks. The same seed always gives the same city, so every server
 * can draw its own copy instead of loading one.
 */
public final class CityGenerator {
  private static final int COLUMNS = 55;
  private static final int ROWS = 42;
  private static final double SPACING = 150;
  private static final int BRIDGE_EVERY = 9;

  private static final List<District> DISTRICTS =
      List.of(
          new District("Fort Hill", 1100, 900),
          new District("Weavers' Row", 3000, 850),
          new District("University", 5100, 750),
          new District("Lake Gardens", 7100, 1000),
          new District("Old Gate", 4000, 2050),
          new District("Mill Quarter", 1000, 3700),
          new District("Lantern Market", 3500, 3650),
          new District("Station Side", 5500, 3500),
          new District("Riverside", 7200, 3400),
          new District("Potters' Town", 1900, 5300),
          new District("Marigold Colony", 4300, 5250),
          new District("Airfield", 6900, 5300));

  private static final Object[][] PLACES = {
    {"Hilltop Fort", "sight", 950, 700}, {"Stepwell Court", "sight", 1750, 1350},
    {"Weavers' Hall", "market", 3050, 700}, {"Peacock Theatre", "sight", 3650, 1300},
    {"University Library", "school", 5000, 650}, {"College Square", "school", 5650, 1250},
    {"Lake Pavilion", "sight", 7300, 850}, {"City Hospital", "hospital", 6350, 1500},
    {"Old Gate Chowk", "sight", 4050, 1950}, {"Mill Lofts", "work", 850, 3500},
    {"Print Works", "work", 1500, 4150}, {"Lantern Market", "market", 3450, 3700},
    {"Spice Arcade", "market", 2750, 3950}, {"Central Station", "station", 5450, 3550},
    {"Clock Tower", "sight", 4550, 3800}, {"Riverside Offices", "work", 7000, 3350},
    {"Boat House", "sight", 7650, 3900}, {"Potters' Yard", "market", 1900, 5400},
    {"Kiln Studios", "work", 1100, 5050}, {"Marigold School", "school", 4250, 5150},
    {"Cricket Ground", "sight", 3350, 5500}, {"Children's Clinic", "hospital", 5350, 5050},
    {"Airfield Terminal", "station", 7250, 5450}, {"Hangar Nine", "work", 6450, 5700}
  };

  private static final List<Park> PARKS =
      List.of(
          new Park(1150, 760, 430, 300),
          new Park(7250, 960, 480, 330),
          new Park(3300, 5450, 420, 280),
          new Park(6050, 4450, 330, 260));

  private CityGenerator() {}

  public static CityMap draw(long seed) {
    SplittableRandom random = new SplittableRandom(seed);
    int count = COLUMNS * ROWS;
    double[] x = new double[count];
    double[] y = new double[count];
    for (int i = 0; i < count; i++) {
      int column = i % COLUMNS;
      int row = i / COLUMNS;
      double gx = column * SPACING;
      double gy = row * SPACING;
      double jitter = isAvenue(column, row) ? 6 : 26;
      x[i] =
          gx + 70 * Math.sin(gy / 1050 + 0.8) + 24 * Math.sin(gx / 430) + spread(random, jitter);
      y[i] =
          gy + 80 * Math.sin(gx / 1250 + 0.3) + 24 * Math.sin(gy / 390) + spread(random, jitter);
    }

    List<int[]> links = new ArrayList<>();
    for (int i = 0; i < count; i++) {
      if (i % COLUMNS < COLUMNS - 1) {
        link(links, random, x, y, i, i + 1);
      }
      if (i / COLUMNS < ROWS - 1) {
        link(links, random, x, y, i, i + COLUMNS);
      }
    }
    return assemble(x, y, links, largestPart(count, links));
  }

  private static double spread(SplittableRandom random, double size) {
    return (random.nextDouble() - 0.5) * 2 * size;
  }

  private static boolean isAvenue(int column, int row) {
    return column % BRIDGE_EVERY == 4 || row % 8 == 4;
  }

  private static boolean inRiver(double x, double y) {
    return Math.abs(y - CityMap.riverY(x)) < CityMap.RIVER_HALF_WIDTH;
  }

  private static boolean inPark(double x, double y) {
    return PARKS.stream()
        .anyMatch(
            p -> Math.pow((x - p.x()) / p.radiusX(), 2) + Math.pow((y - p.y()) / p.radiusY(), 2) < 1);
  }

  private static void link(
      List<int[]> links, SplittableRandom random, double[] x, double[] y, int a, int b) {
    boolean northSouth = b - a > 1;
    int column = a % COLUMNS;
    int row = a / COLUMNS;
    boolean avenue = northSouth ? column % BRIDGE_EVERY == 4 : row % 8 == 4;
    double luck = random.nextDouble();
    boolean wet = false;
    for (int i = 0; i <= 8; i++) {
      double t = i / 8.0;
      wet |= inRiver(x[a] + (x[b] - x[a]) * t, y[a] + (y[b] - y[a]) * t);
    }
    if (wet) {
      if (avenue && northSouth) {
        links.add(new int[] {a, b, StreetKind.BRIDGE.ordinal()});
      }
      return;
    }
    double mx = (x[a] + x[b]) / 2;
    double my = (y[a] + y[b]) / 2;
    if (avenue) {
      links.add(new int[] {a, b, StreetKind.AVENUE.ordinal()});
    } else if (luck > 0.14 && !inPark(mx, my)) {
      links.add(new int[] {a, b, StreetKind.STREET.ordinal()});
    }
  }

  /** Drops whatever can't be reached, so that there is a way from everywhere to everywhere. */
  private static boolean[] largestPart(int count, List<int[]> links) {
    List<List<Integer>> neighbours = new ArrayList<>();
    for (int i = 0; i < count; i++) {
      neighbours.add(new ArrayList<>());
    }
    for (int[] link : links) {
      neighbours.get(link[0]).add(link[1]);
      neighbours.get(link[1]).add(link[0]);
    }
    boolean[] seen = new boolean[count];
    boolean[] largest = new boolean[count];
    int largestSize = 0;
    for (int start = 0; start < count; start++) {
      if (seen[start]) {
        continue;
      }
      boolean[] part = new boolean[count];
      int size = 0;
      ArrayDeque<Integer> open = new ArrayDeque<>(List.of(start));
      seen[start] = true;
      while (!open.isEmpty()) {
        int current = open.poll();
        part[current] = true;
        size++;
        for (int next : neighbours.get(current)) {
          if (!seen[next]) {
            seen[next] = true;
            open.add(next);
          }
        }
      }
      if (size > largestSize) {
        largest = part;
        largestSize = size;
      }
    }
    return largest;
  }

  private static CityMap assemble(double[] x, double[] y, List<int[]> links, boolean[] keep) {
    int[] number = new int[keep.length];
    Arrays.fill(number, -1);
    int size = 0;
    for (int i = 0; i < keep.length; i++) {
      if (keep[i]) {
        number[i] = size++;
      }
    }
    double[] keptX = new double[size];
    double[] keptY = new double[size];
    int[] column = new int[size];
    int[] row = new int[size];
    for (int i = 0; i < keep.length; i++) {
      if (keep[i]) {
        keptX[number[i]] = x[i];
        keptY[number[i]] = y[i];
        column[number[i]] = i % COLUMNS;
        row[number[i]] = i / COLUMNS;
      }
    }
    List<Street> streets = new ArrayList<>();
    for (int[] link : links) {
      if (keep[link[0]]) {
        int a = number[link[0]];
        int b = number[link[1]];
        double meters = Math.hypot(keptX[a] - keptX[b], keptY[a] - keptY[b]);
        streets.add(new Street(a, b, StreetKind.values()[link[2]], meters));
      }
    }
    CityMap unnamed =
        new CityMap(keptX, keptY, column, row, streets, DISTRICTS, List.of(), PARKS);
    List<Place> places = new ArrayList<>();
    for (Object[] place : PLACES) {
      int junction =
          unnamed.nearestJunction(((Number) place[2]).doubleValue(), ((Number) place[3]).doubleValue());
      places.add(new Place((String) place[0], (String) place[1], junction));
    }
    return new CityMap(keptX, keptY, column, row, streets, DISTRICTS, places, PARKS);
  }
}
