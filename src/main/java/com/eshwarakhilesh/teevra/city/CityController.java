package com.eshwarakhilesh.teevra.city;

import com.eshwarakhilesh.teevra.city.CityMap.District;
import com.eshwarakhilesh.teevra.city.CityMap.Park;
import com.eshwarakhilesh.teevra.city.CityMap.Place;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class CityController {
  /**
   * Lists of numbers instead of objects keep the map small: x, y, column and row of each junction;
   * start, end and kind of each street.
   */
  record Drawing(
      int width,
      int height,
      int zoneColumns,
      int zoneRows,
      int[] junctions,
      int[] streets,
      int[] river,
      double riverHalfWidth,
      List<int[]> lakes,
      List<int[]> metro,
      List<Park> parks,
      List<District> districts,
      List<Place> places) {}

  private final Drawing drawing;

  CityController(CityMap city) {
    int[] junctions =
        IntStream.range(0, city.junctions())
            .flatMap(
                i ->
                    IntStream.of(
                        (int) Math.round(city.x(i)),
                        (int) Math.round(city.y(i)),
                        city.column(i),
                        city.row(i)))
            .toArray();
    int[] streets =
        city.streets().stream()
            .flatMapToInt(s -> IntStream.of(s.from(), s.to(), s.kind().ordinal()))
            .toArray();
    int[] river =
        Arrays.stream(IntStream.rangeClosed(-4, 88).toArray())
            .flatMap(i -> IntStream.of(i * 300, (int) CityMap.riverY(i * 300)))
            .toArray();
    drawing =
        new Drawing(
            CityMap.WIDTH, CityMap.HEIGHT, CityMap.ZONE_COLUMNS, CityMap.ZONE_ROWS, junctions,
            streets, river, CityMap.RIVER_HALF_WIDTH, points(Hyderabad.LAKES),
            points(Hyderabad.METRO), city.parks(), city.districts(),
            city.places());
  }

  private static List<int[]> points(List<Hyderabad.Line> lines) {
    return lines.stream()
        .map(
            line ->
                IntStream.range(0, line.x().length)
                    .flatMap(i -> IntStream.of((int) line.x()[i], (int) line.y()[i]))
                    .toArray())
        .toList();
  }

  @GetMapping("/api/city")
  ResponseEntity<Drawing> city() {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePublic())
        .body(drawing);
  }
}
