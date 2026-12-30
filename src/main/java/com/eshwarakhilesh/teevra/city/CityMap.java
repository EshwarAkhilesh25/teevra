package com.eshwarakhilesh.teevra.city;

import java.util.List;

/**
 * The road network. Junctions are numbered, and the roads leaving junction {@code n} are {@code
 * firstRoad[n]} up to (not including) {@code firstRoad[n + 1]}. Every street can be used in both
 * directions, which is one road each way with the same {@code street} number.
 */
public final class CityMap {
  public static final int WIDTH = 24_300;
  public static final int HEIGHT = 18_450;
  public static final int ZONE_COLUMNS = 4;
  public static final int ZONE_ROWS = 3;
  public static final int ZONES = ZONE_COLUMNS * ZONE_ROWS;

  public enum StreetKind {
    STREET(28),
    AVENUE(48),
    BRIDGE(42);

    final double metersPerSecond;

    StreetKind(double kilometersPerHour) {
      metersPerSecond = kilometersPerHour / 3.6;
    }
  }

  public record Street(int from, int to, StreetKind kind, double meters) {}

  /** A landmark, and the junction where cars stop for it. */
  public record Place(String name, String sort, int junction, int x, int y) {}

  public record District(String name, double x, double y) {}

  public record Park(double x, double y, double radiusX, double radiusY) {}

  final double[] x;
  final double[] y;
  final int[] firstRoad;
  final int[] target;
  final int[] street;

  /** 1 in the middle of the city, 0 at its edge. Traffic jams start in the middle. */
  final double[] centrality;

  final int[] column;
  final int[] row;
  final List<Street> streets;
  final List<District> districts;
  final List<Place> places;
  final List<Park> parks;

  CityMap(
      double[] x,
      double[] y,
      int[] column,
      int[] row,
      List<Street> streets,
      List<District> districts,
      List<Place> places,
      List<Park> parks) {
    this.x = x;
    this.y = y;
    this.column = column;
    this.row = row;
    this.streets = List.copyOf(streets);
    this.districts = List.copyOf(districts);
    this.places = List.copyOf(places);
    this.parks = List.copyOf(parks);
    firstRoad = new int[x.length + 1];
    for (Street s : streets) {
      firstRoad[s.from() + 1]++;
      firstRoad[s.to() + 1]++;
    }
    for (int i = 1; i < firstRoad.length; i++) {
      firstRoad[i] += firstRoad[i - 1];
    }
    target = new int[streets.size() * 2];
    street = new int[streets.size() * 2];
    int[] next = firstRoad.clone();
    for (int i = 0; i < streets.size(); i++) {
      Street s = streets.get(i);
      target[next[s.from()]] = s.to();
      street[next[s.from()]++] = i;
      target[next[s.to()]] = s.from();
      street[next[s.to()]++] = i;
    }
    centrality = new double[x.length];
    for (int i = 0; i < x.length; i++) {
      double fromMiddle = Math.hypot((x[i] - WIDTH / 2.0) / WIDTH, (y[i] - HEIGHT / 2.0) / HEIGHT);
      centrality[i] = Math.max(0, 1 - fromMiddle / 0.55);
    }
  }

  public int junctions() {
    return x.length;
  }

  public double x(int junction) {
    return x[junction];
  }

  public double y(int junction) {
    return y[junction];
  }

  public List<Street> streets() {
    return streets;
  }

  public List<District> districts() {
    return districts;
  }

  public List<Place> places() {
    return places;
  }

  public List<Park> parks() {
    return parks;
  }

  public int column(int junction) {
    return column[junction];
  }

  public int row(int junction) {
    return row[junction];
  }

  /** The street between two neighbouring junctions, or -1. */
  public int streetBetween(int from, int to) {
    for (int road = firstRoad[from]; road < firstRoad[from + 1]; road++) {
      if (target[road] == to) {
        return street[road];
      }
    }
    return -1;
  }

  public int nearestJunction(double px, double py) {
    int best = 0;
    double bestDistance = Double.MAX_VALUE;
    for (int i = 0; i < x.length; i++) {
      double distance = (x[i] - px) * (x[i] - px) + (y[i] - py) * (y[i] - py);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** The city is divided into zones, and each zone is looked after by one server. */
  public int zone(int junction) {
    return zoneAt(x[junction], y[junction]);
  }

  public static int zoneAt(double x, double y) {
    int zoneColumn = Math.clamp((int) (x * ZONE_COLUMNS / WIDTH), 0, ZONE_COLUMNS - 1);
    int zoneRow = Math.clamp((int) (y * ZONE_ROWS / HEIGHT), 0, ZONE_ROWS - 1);
    return zoneRow * ZONE_COLUMNS + zoneColumn;
  }

  /** A description people understand: the nearest known place and the district. */
  public String describe(int junction) {
    Place nearest = null;
    double bestDistance = Double.MAX_VALUE;
    for (Place place : places) {
      double distance =
          Math.hypot(x[place.junction()] - x[junction], y[place.junction()] - y[junction]);
      if (distance < bestDistance) {
        nearest = place;
        bestDistance = distance;
      }
    }
    if (bestDistance < 1) {
      return nearest.name();
    }
    return bestDistance < 900 ? "Near " + nearest.name() : district(junction);
  }

  public String district(int junction) {
    return districts.stream()
        .min(
            java.util.Comparator.comparingDouble(
                d -> Math.hypot(d.x() - x[junction], d.y() - y[junction])))
        .orElseThrow()
        .name();
  }

  /** The middle of the river at a given x. */
  public static double riverY(double x) {
    Hyderabad.Line river = Hyderabad.RIVER;
    int i = 0;
    while (i < river.x().length - 2 && river.x()[i + 1] < x) {
      i++;
    }
    double t = (x - river.x()[i]) / (river.x()[i + 1] - river.x()[i]);
    // Slows down at each known point, which rounds the corners.
    double smooth = Math.clamp(t, 0, 1);
    smooth = smooth * smooth * (3 - 2 * smooth);
    return river.y()[i] + (river.y()[i + 1] - river.y()[i]) * smooth;
  }

  public static final double RIVER_HALF_WIDTH = 150;
}
