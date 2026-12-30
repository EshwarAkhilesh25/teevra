package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.shared.Problem;
import com.eshwarakhilesh.teevra.trips.TripService.Quotes;
import com.eshwarakhilesh.teevra.trips.TripViews.TripView;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
class TripController {
  record Wish(@NotNull Integer pickup, @NotNull Integer dropoff) {}

  record Order(@NotNull UUID quote) {}

  record Rating(@Min(1) @Max(5) int stars) {}

  private final TripService trips;
  private final TripViews views;
  private final CityMap city;

  TripController(TripService trips, TripViews views, CityMap city) {
    this.trips = trips;
    this.views = views;
    this.city = city;
  }

  @PostMapping("/quotes")
  Quotes quote(@AuthenticationPrincipal SignedIn rider, @Valid @RequestBody Wish body) {
    for (int junction : new int[] {body.pickup(), body.dropoff()}) {
      if (junction < 0 || junction >= city.junctions()) {
        throw Problem.notFound("This place isn't on the map");
      }
    }
    return trips.quote(rider, body.pickup(), body.dropoff());
  }

  @PostMapping("/trips")
  @ResponseStatus(HttpStatus.CREATED)
  Map<String, UUID> request(
      @AuthenticationPrincipal SignedIn rider, @Valid @RequestBody Order body) {
    return Map.of("id", trips.request(rider, body.quote()));
  }

  @GetMapping("/trips")
  List<TripView> history(@AuthenticationPrincipal SignedIn rider) {
    return trips.history(rider).stream().map(views::view).toList();
  }

  @PostMapping("/trips/{id}/cancellation")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void cancel(@AuthenticationPrincipal SignedIn rider, @PathVariable UUID id) {
    trips.cancel(rider, id);
  }

  @PutMapping("/trips/{id}/rating")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void rate(
      @AuthenticationPrincipal SignedIn rider,
      @PathVariable UUID id,
      @Valid @RequestBody Rating body) {
    trips.rate(rider, id, body.stars());
  }
}
