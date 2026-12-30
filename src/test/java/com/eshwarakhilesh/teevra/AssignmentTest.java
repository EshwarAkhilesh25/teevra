package com.eshwarakhilesh.teevra;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.eshwarakhilesh.teevra.dispatch.Assignment;
import java.util.Arrays;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

class AssignmentTest {

  @Test
  void theNearestDriverIsNotAlwaysTheRightOne() {
    // Both passengers are closest to driver 0. If the first takes him, the second waits forever.
    double[][] cost = {{60, 70}, {65, 600}};
    assertThat(Assignment.firstComeFirstServed(cost)).containsExactly(0, 1);
    assertThat(Assignment.best(cost)).containsExactly(1, 0);
    assertThat(Assignment.total(cost, Assignment.best(cost))).isEqualTo(135);
  }

  /** Small cases can be checked by trying every combination. */
  @Test
  void findsTheBestCombination() {
    SplittableRandom random = new SplittableRandom(4);
    for (int round = 0; round < 3000; round++) {
      double[][] cost = new double[1 + random.nextInt(6)][1 + random.nextInt(6)];
      double[][] all = cost;
      for (double[] row : all) {
        for (int j = 0; j < row.length; j++) {
          row[j] = random.nextInt(5) == 0 ? Assignment.IMPOSSIBLE : random.nextInt(900);
        }
      }
      int[] result = Assignment.best(cost);
      int[] used = Arrays.stream(result).filter(j -> j >= 0).toArray();
      assertThat(Arrays.stream(used).distinct().count()).isEqualTo(used.length);
      assertThat(Assignment.total(cost, result)).isCloseTo(tryAll(cost, 0, new boolean[cost[0].length]), within(1e-6));
      assertThat(Assignment.total(cost, result)).isLessThanOrEqualTo(Assignment.total(cost, Assignment.firstComeFirstServed(cost)));
    }
  }

  @Test
  void aLargeRoundTakesMilliseconds() {
    SplittableRandom random = new SplittableRandom(5);
    double[][] cost = new double[80][500];
    for (double[] row : cost) {
      Arrays.setAll(row, j -> random.nextInt(900));
    }
    long start = System.nanoTime();
    for (int i = 0; i < 20; i++) {
      Assignment.best(cost);
    }
    assertThat((System.nanoTime() - start) / 20e6).isLessThan(100);
  }

  @Test
  void nobodyThere() {
    assertThat(Assignment.best(new double[0][])).isEmpty();
    assertThat(Assignment.best(new double[2][0])).containsExactly(-1, -1);
  }

  private static double tryAll(double[][] cost, int row, boolean[] taken) {
    if (row == cost.length) {
      return 0;
    }
    double best = Assignment.IMPOSSIBLE + tryAll(cost, row + 1, taken);
    for (int j = 0; j < taken.length; j++) {
      if (!taken[j] && cost[row][j] < Assignment.IMPOSSIBLE) {
        taken[j] = true;
        best = Math.min(best, cost[row][j] + tryAll(cost, row + 1, taken));
        taken[j] = false;
      }
    }
    return best;
  }
}
