package com.eshwarakhilesh.teevra.dispatch;

import java.util.Arrays;

/**
 * Decides who picks up whom, so that everybody together waits as little as possible.
 *
 * <p>Giving each passenger the nearest free driver, one after the other, is simple but wasteful:
 * the first passenger may take the only driver who is close to the second. This is the Hungarian
 * algorithm in its shortest-path form (Jonker and Volgenant), which finds the best combination in
 * {@code rows² · columns} steps without trying them all.
 */
public final class Assignment {
  /** Marks a pair that is not possible. */
  public static final double IMPOSSIBLE = 1e7;

  private Assignment() {}

  /**
   * @param cost seconds for each passenger (row) and driver (column)
   * @return the driver for each passenger, or -1
   */
  public static int[] best(double[][] cost) {
    int rows = cost.length;
    if (rows == 0) {
      return new int[0];
    }
    int columns = cost[0].length;
    if (columns < rows) {
      // Extra columns that are impossible for everybody stand for "nobody comes".
      double[][] wider = new double[rows][];
      for (int i = 0; i < rows; i++) {
        wider[i] = Arrays.copyOf(cost[i], rows);
        Arrays.fill(wider[i], columns, rows, IMPOSSIBLE);
      }
      int[] result = best(wider);
      return Arrays.stream(result).map(column -> column < columns ? column : -1).toArray();
    }

    double[] rowPrice = new double[rows + 1];
    double[] columnPrice = new double[columns + 1];
    int[] rowOf = new int[columns + 1];
    int[] previous = new int[columns + 1];
    for (int row = 1; row <= rows; row++) {
      rowOf[0] = row;
      int column = 0;
      double[] slack = new double[columns + 1];
      Arrays.fill(slack, Double.MAX_VALUE);
      boolean[] used = new boolean[columns + 1];
      do {
        used[column] = true;
        int current = rowOf[column];
        int next = 0;
        double step = Double.MAX_VALUE;
        for (int j = 1; j <= columns; j++) {
          if (used[j]) {
            continue;
          }
          double reduced = cost[current - 1][j - 1] - rowPrice[current] - columnPrice[j];
          if (reduced < slack[j]) {
            slack[j] = reduced;
            previous[j] = column;
          }
          if (slack[j] < step) {
            step = slack[j];
            next = j;
          }
        }
        for (int j = 0; j <= columns; j++) {
          if (used[j]) {
            rowPrice[rowOf[j]] += step;
            columnPrice[j] -= step;
          } else {
            slack[j] -= step;
          }
        }
        column = next;
      } while (rowOf[column] != 0);
      while (column != 0) {
        rowOf[column] = rowOf[previous[column]];
        column = previous[column];
      }
    }

    int[] result = new int[rows];
    Arrays.fill(result, -1);
    for (int j = 1; j <= columns; j++) {
      if (rowOf[j] > 0 && cost[rowOf[j] - 1][j - 1] < IMPOSSIBLE) {
        result[rowOf[j] - 1] = j - 1;
      }
    }
    return result;
  }

  /** The simple way, for comparison: each passenger in turn takes the closest driver left. */
  public static int[] firstComeFirstServed(double[][] cost) {
    int[] result = new int[cost.length];
    boolean[] taken = new boolean[cost.length == 0 ? 0 : cost[0].length];
    for (int i = 0; i < cost.length; i++) {
      int closest = -1;
      for (int j = 0; j < taken.length; j++) {
        if (!taken[j] && cost[i][j] < IMPOSSIBLE && (closest < 0 || cost[i][j] < cost[i][closest])) {
          closest = j;
        }
      }
      result[i] = closest;
      if (closest >= 0) {
        taken[closest] = true;
      }
    }
    return result;
  }

  /** Total seconds. Somebody who gets nobody counts as impossible. */
  public static double total(double[][] cost, int[] assignment) {
    double total = 0;
    for (int i = 0; i < assignment.length; i++) {
      total += assignment[i] < 0 ? IMPOSSIBLE : cost[i][assignment[i]];
    }
    return total;
  }
}
