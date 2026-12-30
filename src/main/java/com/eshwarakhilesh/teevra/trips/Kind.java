package com.eshwarakhilesh.teevra.trips;

public enum Kind {
  AUTO(3000, 1400, 100),
  CAB(5000, 2000, 150);

  private final int base;
  private final int perKilometer;
  private final int perMinute;

  Kind(int base, int perKilometer, int perMinute) {
    this.base = base;
    this.perKilometer = perKilometer;
    this.perMinute = perMinute;
  }

  /** What a price consists of, in paise. The parts always add up to the price. */
  public record Parts(int base, int distance, int time, int surge) {}

  public Parts parts(int farePaise, double meters, double seconds) {
    int distance = (int) Math.round(meters / 1000 * perKilometer);
    int time = (int) Math.round(seconds / 60 * perMinute);
    // Whatever is left comes from surge, and from rounding to whole rupees.
    return new Parts(base, distance, time, farePaise - base - distance - time);
  }

  /** The price in paise, always whole rupees. */
  public int fare(double meters, double seconds, double surge) {
    double paise = (base + meters / 1000 * perKilometer + seconds / 60 * perMinute) * surge;
    return (int) Math.round(paise / 100) * 100;
  }
}
