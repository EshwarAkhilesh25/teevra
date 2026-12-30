package com.eshwarakhilesh.teevra.trips;

import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.shared.Problem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.List;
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
@RequestMapping("/api/driver")
@ResponseStatus(HttpStatus.NO_CONTENT)
class DriverController {
  record Presence(boolean online, @NotNull Kind kind) {}

  record Goal(@NotNull Integer junction) {}

  record Answer(boolean accept) {}

  private final DriverService drivers;
  private final TripService trips;
  private final TripViews views;
  private final CityMap city;

  DriverController(DriverService drivers, TripService trips, TripViews views, CityMap city) {
    this.drivers = drivers;
    this.trips = trips;
    this.views = views;
    this.city = city;
  }

  @GetMapping("/trips")
  @ResponseStatus(HttpStatus.OK)
  List<TripViews.TripView> finished(@AuthenticationPrincipal SignedIn user) {
    return trips.finishedBy(drivers.find(user.id()).id()).stream().map(views::view).toList();
  }

  @PutMapping("/presence")
  void presence(@AuthenticationPrincipal SignedIn user, @Valid @RequestBody Presence body) {
    if (body.online()) {
      drivers.goOnline(user.id(), body.kind());
    } else {
      drivers.goOffline(user.id());
    }
    trips.tell(null, null, drivers.find(user.id()).id());
  }

  @PutMapping("/goal")
  void goal(@AuthenticationPrincipal SignedIn user, @Valid @RequestBody Goal body) {
    if (body.junction() < 0 || body.junction() >= city.junctions()) {
      throw Problem.notFound("This place isn't on the map");
    }
    drivers.driveTo(user.id(), body.junction());
  }

  @PostMapping("/offers/{trip}/answer")
  void answer(
      @AuthenticationPrincipal SignedIn user, @PathVariable UUID trip, @RequestBody Answer body) {
    int driver = drivers.find(user.id()).id();
    boolean done = body.accept() ? trips.accept(trip, driver) : trips.refuse(trip, driver, false);
    if (!done) {
      throw Problem.conflict("This ride is no longer available");
    }
  }
}
