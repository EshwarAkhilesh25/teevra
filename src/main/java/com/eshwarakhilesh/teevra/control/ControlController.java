package com.eshwarakhilesh.teevra.control;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.control.ControlService.Report;
import com.eshwarakhilesh.teevra.shared.Problem;
import com.eshwarakhilesh.teevra.trips.Conditions;
import com.eshwarakhilesh.teevra.trips.Conditions.Settings;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/control")
class ControlController {
  record Change(
      @Min(0) @Max(3000) int drivers,
      @NotNull @DecimalMin("0") @DecimalMax("30") BigDecimal demand,
      boolean rushHour,
      boolean rain) {}

  record Closure(boolean closed) {}

  private final Conditions conditions;
  private final ControlService control;
  private final CityMap city;
  private final TeevraProperties settings;

  ControlController(Conditions conditions, ControlService control, CityMap city, TeevraProperties settings) {
    this.conditions = conditions;
    this.control = control;
    this.city = city;
    this.settings = settings;
  }

  @GetMapping
  Report report() {
    return control.report();
  }

  @PutMapping("/settings")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void change(@Valid @RequestBody Change body) {
    if (body.drivers() > settings.maxDrivers()) {
      throw Problem.conflict(
          "This server is small. It has room for %d drivers.".formatted(settings.maxDrivers()));
    }
    conditions.change(
        new Settings(body.drivers(), body.demand(), body.rushHour(), body.rain()));
  }

  @PutMapping("/streets/{street}")
  @ResponseStatus(HttpStatus.NO_CONTENT)
  void close(@PathVariable int street, @RequestBody Closure body) {
    if (street < 0 || street >= city.streets().size()) {
      throw Problem.notFound("This street isn't on the map");
    }
    conditions.close(street, body.closed());
  }
}
