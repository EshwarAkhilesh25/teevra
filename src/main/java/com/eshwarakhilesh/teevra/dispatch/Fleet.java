package com.eshwarakhilesh.teevra.dispatch;

import com.eshwarakhilesh.teevra.city.HexGrid;
import com.eshwarakhilesh.teevra.live.Peers;
import com.eshwarakhilesh.teevra.trips.Kind;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.function.IntPredicate;
import org.springframework.stereotype.Component;

/**
 * Where all cars are, as far as this server has heard. It is replaced as a whole twice a second and
 * kept only in memory: after a restart it is complete again within half a second.
 */
@Component
public class Fleet {
  public static final int FREE = 0;
  public static final int TO_PICKUP = 1;
  public static final int RIDING = 2;

  /** Ten bytes per car: id, x and y in eighths of a metre, direction, kind and state, junction. */
  private static final int SIZE = 10;

  public record Car(int id, Kind kind, int state, double x, double y, double heading, int junction) {}

  private record Snapshot(Car[] byId, int[][] byCell, int count, long at) {}

  private volatile Snapshot now = new Snapshot(new Car[0], new int[HexGrid.CELLS][], 0, 0);

  Fleet(Peers peers) {
    peers.onPositions(this::replace);
  }

  public static byte[] write(Collection<Car> cars) {
    ByteBuffer buffer = ByteBuffer.allocate(cars.size() * SIZE);
    for (Car car : cars) {
      buffer.putShort((short) car.id());
      buffer.putShort((short) Math.clamp(Math.round(car.x() * 2), 0, 65535));
      buffer.putShort((short) Math.clamp(Math.round(car.y() * 2), 0, 65535));
      buffer.put((byte) Math.floorMod(Math.round(car.heading() / (2 * Math.PI) * 256), 256));
      buffer.put((byte) (car.kind().ordinal() << 4 | car.state()));
      buffer.putShort((short) car.junction());
    }
    return buffer.array();
  }

  static List<Car> read(byte[] frame) {
    ByteBuffer buffer = ByteBuffer.wrap(frame);
    List<Car> cars = new ArrayList<>(frame.length / SIZE);
    while (buffer.remaining() >= SIZE) {
      int id = Short.toUnsignedInt(buffer.getShort());
      double x = Short.toUnsignedInt(buffer.getShort()) / 2.0;
      double y = Short.toUnsignedInt(buffer.getShort()) / 2.0;
      double heading = Byte.toUnsignedInt(buffer.get()) / 256.0 * 2 * Math.PI;
      int flags = buffer.get();
      int junction = Short.toUnsignedInt(buffer.getShort());
      cars.add(new Car(id, Kind.values()[flags >> 4 & 1], flags & 15, x, y, heading, junction));
    }
    return cars;
  }

  private void replace(byte[] frame) {
    List<Car> cars = read(frame);
    Car[] byId = new Car[cars.stream().mapToInt(Car::id).max().orElse(0) + 1];
    int[] counts = new int[HexGrid.CELLS];
    int[] cells = new int[cars.size()];
    for (int i = 0; i < cells.length; i++) {
      Car car = cars.get(i);
      byId[car.id()] = car;
      cells[i] = car.state() == FREE ? HexGrid.cell(car.x(), car.y()) : -1;
      if (cells[i] >= 0) {
        counts[cells[i]]++;
      }
    }
    int[][] byCell = new int[HexGrid.CELLS][];
    for (int i = 0; i < cells.length; i++) {
      int cell = cells[i];
      if (cell >= 0) {
        if (byCell[cell] == null) {
          byCell[cell] = new int[counts[cell]];
        }
        byCell[cell][--counts[cell]] = cars.get(i).id();
      }
    }
    now = new Snapshot(byId, byCell, cells.length, System.nanoTime());
  }

  public Car find(int id) {
    Car[] cars = now.byId();
    return id < cars.length ? cars[id] : null;
  }

  public int count() {
    return now.count();
  }

  /** Whether positions have arrived lately. Without them, nobody should be sent anywhere. */
  public boolean isFresh() {
    return System.nanoTime() - now.at() < 3_000_000_000L && now.count() > 0;
  }

  public int freeIn(int cell) {
    int[] ids = now.byCell()[cell];
    return ids == null ? 0 : ids.length;
  }

  /**
   * The closest free cars of a kind. Looks at one ring of hexagons after another, and stops when
   * everything further out is certainly further away.
   */
  public List<Car> nearest(double x, double y, Kind kind, int wanted, IntPredicate allowed) {
    Snapshot snapshot = now;
    Comparator<Car> closest =
        Comparator.comparingDouble(car -> Math.hypot(car.x() - x, car.y() - y));
    List<Car> found = new ArrayList<>();
    int middle = HexGrid.cell(x, y);
    for (int distance = 0; distance <= 14; distance++) {
      if (found.size() >= wanted) {
        found.sort(closest);
        found = new ArrayList<>(found.subList(0, wanted));
        Car last = found.getLast();
        if (Math.hypot(last.x() - x, last.y() - y) <= HexGrid.nearest(distance)) {
          break;
        }
      }
      for (int cell : HexGrid.ring(middle, distance)) {
        int[] ids = snapshot.byCell()[cell];
        if (ids != null) {
          Arrays.stream(ids)
              .mapToObj(id -> snapshot.byId()[id])
              .filter(car -> car.kind() == kind && allowed.test(car.id()))
              .forEach(found::add);
        }
      }
    }
    found.sort(closest);
    return found.subList(0, Math.min(wanted, found.size()));
  }
}
