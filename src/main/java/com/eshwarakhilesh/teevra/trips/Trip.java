package com.eshwarakhilesh.teevra.trips;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

/** A row of the table with the same name. */
public record Trip(
    UUID id,
    UUID riderId,
    String riderName,
    Kind kind,
    int zone,
    int pickup,
    int dropoff,
    BigDecimal surge,
    int farePaise,
    int meters,
    int seconds,
    Status status,
    Integer driverId,
    OffsetDateTime offerUntil,
    OffsetDateTime requestedAt,
    OffsetDateTime pickedUpAt,
    OffsetDateTime endedAt,
    Integer stars) {

  public enum Status {
    SEARCHING,
    OFFERED,
    ASSIGNED,
    ARRIVED,
    RIDING,
    COMPLETED,
    CANCELLED,
    UNSERVED;

    public boolean isOver() {
      return compareTo(RIDING) > 0;
    }
  }
}
