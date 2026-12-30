package com.eshwarakhilesh.teevra.city;

import com.eshwarakhilesh.teevra.city.CityMap.Place;
import com.eshwarakhilesh.teevra.city.CityMap.Street;
import com.eshwarakhilesh.teevra.city.CityMap.StreetKind;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.SplittableRandom;

/**
 * Draws a street map around the main roads, lakes and river of {@link Hyderabad}. It starts with a
 * regular grid, bends it until the main roads lie on it, and then erases some of the small streets.
 * The same seed always gives the same map, so every server can draw its own copy.
 */
public final class CityGenerator {
  private static final int COLUMNS = 55;
  private static final int ROWS = 42;
  private static final double SPACING = 450;

  private CityGenerator() {}

  public static CityMap draw(long seed) {
    SplittableRandom random = new SplittableRandom(seed);
    int count = COLUMNS * ROWS;
    double[] x = new double[count];
    double[] y = new double[count];
    for (int i = 0; i < count; i++) {
      x[i] = i % COLUMNS * SPACING;
      y[i] = i / COLUMNS * SPACING;
    }
    boolean[] fixed = new boolean[count];
    Set<Integer> mainLinks = new HashSet<>();
    for (Hyderabad.Line road : Hyderabad.ROADS) {
      bendTowards(road, x, y, fixed, mainLinks);
    }
    relax(x, y, fixed);
    for (int i = 0; i < count; i++) {
      if (!fixed[i]) {
        x[i] += (random.nextDouble() - 0.5) * 110;
        y[i] += (random.nextDouble() - 0.5) * 110;
      }
    }

    List<int[]> links = new ArrayList<>();
    for (int i = 0; i < count; i++) {
      if (i % COLUMNS < COLUMNS - 1) {
        link(links, random, x, y, i, i + 1, mainLinks);
      }
      if (i / COLUMNS < ROWS - 1) {
        link(links, random, x, y, i, i + COLUMNS, mainLinks);
      }
    }
    return assemble(x, y, links, largestPart(count, links));
  }

  /** Walks along the road from one crossing of the grid to the next and pulls each one onto it. */
  private static void bendTowards(
      Hyderabad.Line road, double[] x, double[] y, boolean[] fixed, Set<Integer> mainLinks) {
    int current = -1;
    List<Integer> passed = new ArrayList<>();
    for (int part = 0; part < road.x().length - 1; part++) {
      for (int step = 0; step <= 40; step++) {
        double px = road.x()[part] + (road.x()[part + 1] - road.x()[part]) * step / 40;
        double py = road.y()[part] + (road.y()[part + 1] - road.y()[part]) * step / 40;
        int column = Math.clamp(Math.round(px / SPACING), 0, COLUMNS - 1);
        int row = Math.clamp(Math.round(py / SPACING), 0, ROWS - 1);
        int next = row * COLUMNS + column;
        if (current < 0) {
          passed.add(next);
        }
        while (current >= 0 && current != next) {
          int sideways = column - current % COLUMNS;
          int down = row - current / COLUMNS;
          int first = current + Integer.signum(sideways);
          int second = current + Integer.signum(down) * COLUMNS;
          // Diagonal roads become stairs. The step closer to the road comes first.
          boolean goSideways =
              down == 0
                  || sideways != 0
                      && distance(road, first % COLUMNS * SPACING, first / COLUMNS * SPACING)[0]
                          <= distance(road, second % COLUMNS * SPACING, second / COLUMNS * SPACING)[
                              0];
          int step2 = goSideways ? first : second;
          mainLinks.add(linkNumber(current, step2));
          passed.add(step2);
          current = step2;
        }
        current = next;
      }
    }
    for (int junction : passed) {
      if (!fixed[junction]) {
        double[] closest = distance(road, x[junction], y[junction]);
        x[junction] = closest[1];
        y[junction] = closest[2];
        fixed[junction] = true;
      }
    }
  }

  private static int linkNumber(int a, int b) {
    return Math.min(a, b) * 2 + (Math.abs(a - b) == 1 ? 0 : 1);
  }

  /** The distance to a line, and the closest point on it. */
  private static double[] distance(Hyderabad.Line line, double px, double py) {
    double[] best = {Double.MAX_VALUE, 0, 0};
    for (int i = 0; i < line.x().length - 1; i++) {
      double dx = line.x()[i + 1] - line.x()[i];
      double dy = line.y()[i + 1] - line.y()[i];
      double t = ((px - line.x()[i]) * dx + (py - line.y()[i]) * dy) / (dx * dx + dy * dy);
      double cx = line.x()[i] + Math.clamp(t, 0, 1) * dx;
      double cy = line.y()[i] + Math.clamp(t, 0, 1) * dy;
      double distance = Math.hypot(cx - px, cy - py);
      if (distance < best[0]) {
        best = new double[] {distance, cx, cy};
      }
    }
    return best;
  }

  /** Lets the small streets follow the bends of the main roads. */
  private static void relax(double[] x, double[] y, boolean[] fixed) {
    for (int round = 0; round < 12; round++) {
      for (int i = 0; i < x.length; i++) {
        int column = i % COLUMNS;
        int row = i / COLUMNS;
        if (fixed[i] || column == 0 || row == 0 || column == COLUMNS - 1 || row == ROWS - 1) {
          continue;
        }
        x[i] = x[i] * 0.4 + (x[i - 1] + x[i + 1] + x[i - COLUMNS] + x[i + COLUMNS]) * 0.15;
        y[i] = y[i] * 0.4 + (y[i - 1] + y[i + 1] + y[i - COLUMNS] + y[i + COLUMNS]) * 0.15;
      }
    }
  }

  private static boolean isWet(double x, double y) {
    return Math.abs(y - CityMap.riverY(x)) < CityMap.RIVER_HALF_WIDTH
        || Hyderabad.LAKES.stream().anyMatch(lake -> contains(lake, x, y));
  }

  /** Counts how often a line to the right crosses the shore: an odd number means inside. */
  private static boolean contains(Hyderabad.Line shore, double px, double py) {
    boolean inside = false;
    for (int i = 0, j = shore.x().length - 1; i < shore.x().length; j = i++) {
      if (shore.y()[i] > py != shore.y()[j] > py
          && px
              < shore.x()[i]
                  + (shore.x()[j] - shore.x()[i])
                      * (py - shore.y()[i])
                      / (shore.y()[j] - shore.y()[i])) {
        inside = !inside;
      }
    }
    return inside;
  }

  private static boolean inPark(double x, double y) {
    return Hyderabad.PARKS.stream()
        .anyMatch(
            p -> Math.pow((x - p.x()) / p.radiusX(), 2) + Math.pow((y - p.y()) / p.radiusY(), 2) < 1);
  }

  private static void link(
      List<int[]> links,
      SplittableRandom random,
      double[] x,
      double[] y,
      int a,
      int b,
      Set<Integer> mainLinks) {
    boolean main = mainLinks.contains(linkNumber(a, b));
    double luck = random.nextDouble();
    boolean wet = false;
    for (int i = 0; i <= 12; i++) {
      double t = i / 12.0;
      wet |= isWet(x[a] + (x[b] - x[a]) * t, y[a] + (y[b] - y[a]) * t);
    }
    if (main) {
      links.add(new int[] {a, b, (wet ? StreetKind.BRIDGE : StreetKind.AVENUE).ordinal()});
    } else if (!wet && luck > 0.12 && !inPark((x[a] + x[b]) / 2, (y[a] + y[b]) / 2)) {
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
    CityMap unnamed = new CityMap(keptX, keptY, column, row, streets, Hyderabad.DISTRICTS, List.of(), Hyderabad.PARKS);
    List<Place> places =
        Hyderabad.LANDMARKS.stream()
            .map(
                l ->
                    new Place(
                        l.name(), l.sort(), unnamed.nearestJunction(l.x(), l.y()), (int) l.x(),
                        (int) l.y()))
            .toList();
    return new CityMap(
        keptX, keptY, column, row, streets, Hyderabad.DISTRICTS, places, Hyderabad.PARKS);
  }
}
