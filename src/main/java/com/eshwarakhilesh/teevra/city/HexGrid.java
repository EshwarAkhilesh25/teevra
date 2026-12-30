package com.eshwarakhilesh.teevra.city;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntConsumer;

/**
 * Covers the city with hexagons. Unlike squares, all six neighbours of a hexagon are equally far
 * away, so rings around a place are nearly circles. That makes them good for "who is nearby?" and
 * for prices that shouldn't jump at a corner.
 */
public final class HexGrid {
  /** From the middle of a hexagon to its corners, in metres. */
  public static final double RADIUS = 780;

  private static final double SQRT_3 = Math.sqrt(3);
  private static final int[][] DIRECTIONS = {{1, 0}, {1, -1}, {0, -1}, {-1, 0}, {-1, 1}, {0, 1}};
  private static final int OFFSET = 20;
  private static final int COLUMNS = 64;

  /** One more than the largest cell number. */
  public static final int CELLS = COLUMNS * 64;

  private HexGrid() {}

  public static int cell(double x, double y) {
    double q = (SQRT_3 / 3 * x - y / 3) / RADIUS;
    double r = 2.0 / 3 * y / RADIUS;
    // Rounding each coordinate alone can end up next door. The one that was rounded most is
    // recomputed from the other two.
    double s = -q - r;
    long rq = Math.round(q);
    long rr = Math.round(r);
    long rs = Math.round(s);
    double dq = Math.abs(rq - q);
    double dr = Math.abs(rr - r);
    double ds = Math.abs(rs - s);
    if (dq > dr && dq > ds) {
      rq = -rr - rs;
    } else if (dr > ds) {
      rr = -rq - rs;
    }
    return number((int) rq, (int) rr);
  }

  private static int number(int q, int r) {
    int column = q + OFFSET;
    int row = r + OFFSET / 4;
    return column < 0 || column >= COLUMNS || row < 0 || row >= CELLS / COLUMNS
        ? -1
        : row * COLUMNS + column;
  }

  private static int q(int cell) {
    return cell % COLUMNS - OFFSET;
  }

  private static int r(int cell) {
    return cell / COLUMNS - OFFSET / 4;
  }

  public static double centerX(int cell) {
    return RADIUS * SQRT_3 * (q(cell) + r(cell) / 2.0);
  }

  public static double centerY(int cell) {
    return RADIUS * 1.5 * r(cell);
  }

  /** Visits the cells that are exactly {@code distance} steps away. */
  public static void ring(int cell, int distance, IntConsumer visitor) {
    if (distance == 0) {
      visitor.accept(cell);
      return;
    }
    int q = q(cell) + DIRECTIONS[4][0] * distance;
    int r = r(cell) + DIRECTIONS[4][1] * distance;
    for (int[] direction : DIRECTIONS) {
      for (int step = 0; step < distance; step++) {
        int number = number(q, r);
        if (number >= 0) {
          visitor.accept(number);
        }
        q += direction[0];
        r += direction[1];
      }
    }
  }

  public static List<Integer> ring(int cell, int distance) {
    List<Integer> cells = new ArrayList<>();
    ring(cell, distance, (IntConsumer) cells::add);
    return cells;
  }

  /**
   * Nothing in a ring is closer to a point in the middle cell than this. The centres are at least
   * one and a half radii per step apart, and both points can be a whole radius off their centre.
   */
  public static double nearest(int distance) {
    return Math.max(0, (distance * 1.5 - 2) * RADIUS);
  }
}
