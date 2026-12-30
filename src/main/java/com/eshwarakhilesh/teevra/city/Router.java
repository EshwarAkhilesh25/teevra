package com.eshwarakhilesh.teevra.city;

import java.util.Arrays;
import java.util.Optional;

/**
 * Finds the fastest way. {@link #route} is A*: like Dijkstra's algorithm, but it looks towards the
 * target first. {@link #secondsTo} is Dijkstra's algorithm, started at the place where a passenger
 * waits, because one search then answers "how far away is each of these drivers?".
 */
public final class Router {
  public record Route(int[] junctions, double seconds, double meters) {}

  /** Reused by each thread, so that a search doesn't have to create thousands of objects. */
  private static final class Workspace {
    final double[] cost;
    final int[] cameFrom;
    final int[] touched;
    final Heap heap;
    int touchedCount;

    Workspace(int size) {
      cost = new double[size];
      Arrays.fill(cost, Double.POSITIVE_INFINITY);
      cameFrom = new int[size];
      touched = new int[size];
      heap = new Heap(size);
    }

    void reach(int junction, double newCost, int from, double priority) {
      if (cost[junction] == Double.POSITIVE_INFINITY) {
        touched[touchedCount++] = junction;
      }
      cost[junction] = newCost;
      cameFrom[junction] = from;
      heap.put(junction, priority);
    }

    void clear() {
      for (int i = 0; i < touchedCount; i++) {
        cost[touched[i]] = Double.POSITIVE_INFINITY;
      }
      touchedCount = 0;
      heap.clear();
    }
  }

  private final CityMap city;
  private final java.util.concurrent.ConcurrentLinkedQueue<Workspace> workspaces =
      new java.util.concurrent.ConcurrentLinkedQueue<>();

  public Router(CityMap city) {
    this.city = city;
  }

  private Workspace borrow() {
    Workspace workspace = workspaces.poll();
    return workspace != null ? workspace : new Workspace(city.junctions());
  }

  private void giveBack(Workspace workspace) {
    workspace.clear();
    workspaces.add(workspace);
  }

  /** The fastest route, or nothing if closed streets cut the target off. */
  public Optional<Route> route(int from, int to, Traffic traffic) {
    Workspace w = borrow();
    try {
      w.reach(from, 0, -1, traffic.atLeast(from, to));
      while (!w.heap.isEmpty()) {
        int current = w.heap.poll();
        if (current == to) {
          return Optional.of(trace(w, from, to));
        }
        for (int road = city.firstRoad[current]; road < city.firstRoad[current + 1]; road++) {
          int next = city.target[road];
          double cost = w.cost[current] + traffic.seconds(city.street[road]);
          if (cost < w.cost[next]) {
            w.reach(next, cost, current, cost + traffic.atLeast(next, to));
          }
        }
      }
      return Optional.empty();
    } finally {
      giveBack(w);
    }
  }

  private Route trace(Workspace w, int from, int to) {
    int length = 1;
    for (int at = to; at != from; at = w.cameFrom[at]) {
      length++;
    }
    int[] junctions = new int[length];
    double meters = 0;
    for (int at = to, i = length - 1; i >= 0; i--) {
      junctions[i] = at;
      if (i > 0) {
        int previous = w.cameFrom[at];
        meters += Math.hypot(city.x[at] - city.x[previous], city.y[at] - city.y[previous]);
        at = previous;
      }
    }
    return new Route(junctions, w.cost[to], meters);
  }

  /**
   * How long it takes from each of these junctions to the target. Junctions further away than the
   * limit get infinity. Streets take equally long in both directions, so searching backwards from
   * the target gives the same times.
   */
  public double[] secondsTo(int target, int[] from, double limit, Traffic traffic) {
    Workspace w = borrow();
    try {
      double[] result = new double[from.length];
      Arrays.fill(result, Double.POSITIVE_INFINITY);
      int missing = (int) Arrays.stream(from).distinct().count();
      w.reach(target, 0, -1, 0);
      while (!w.heap.isEmpty() && missing > 0) {
        int current = w.heap.poll();
        if (w.cost[current] > limit) {
          break;
        }
        boolean wanted = false;
        for (int i = 0; i < from.length; i++) {
          if (from[i] == current) {
            result[i] = w.cost[current];
            wanted = true;
          }
        }
        if (wanted) {
          missing--;
        }
        for (int road = city.firstRoad[current]; road < city.firstRoad[current + 1]; road++) {
          int next = city.target[road];
          double cost = w.cost[current] + traffic.seconds(city.street[road]);
          if (cost < w.cost[next]) {
            w.reach(next, cost, current, cost);
          }
        }
      }
      return result;
    } finally {
      giveBack(w);
    }
  }

  /** A binary heap of junctions that can also move a junction forward when it gets cheaper. */
  private static final class Heap {
    private final int[] items;
    private final double[] priority;
    private final int[] place;
    private int size;

    Heap(int capacity) {
      items = new int[capacity];
      priority = new double[capacity];
      place = new int[capacity];
      Arrays.fill(place, -1);
    }

    boolean isEmpty() {
      return size == 0;
    }

    void put(int item, double newPriority) {
      if (place[item] < 0) {
        place[item] = size;
        items[size++] = item;
      }
      priority[item] = newPriority;
      up(place[item]);
    }

    int poll() {
      int first = items[0];
      place[first] = -1;
      int last = items[--size];
      if (size > 0) {
        items[0] = last;
        place[last] = 0;
        down(0);
      }
      return first;
    }

    void clear() {
      for (int i = 0; i < size; i++) {
        place[items[i]] = -1;
      }
      size = 0;
    }

    private void up(int at) {
      while (at > 0 && priority[items[at]] < priority[items[(at - 1) / 2]]) {
        swap(at, (at - 1) / 2);
        at = (at - 1) / 2;
      }
    }

    private void down(int at) {
      while (true) {
        int smallest = at;
        for (int child = 2 * at + 1; child <= 2 * at + 2 && child < size; child++) {
          if (priority[items[child]] < priority[items[smallest]]) {
            smallest = child;
          }
        }
        if (smallest == at) {
          return;
        }
        swap(at, smallest);
        at = smallest;
      }
    }

    private void swap(int a, int b) {
      int item = items[a];
      items[a] = items[b];
      items[b] = item;
      place[items[a]] = a;
      place[items[b]] = b;
    }
  }
}
