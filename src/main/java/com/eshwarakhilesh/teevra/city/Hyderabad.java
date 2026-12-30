package com.eshwarakhilesh.teevra.city;

import java.util.List;

/**
 * What the map knows about the real Hyderabad: where its landmarks, lakes, main roads and the river
 * are. Positions were entered by hand and are right to within a few hundred metres. The small
 * streets between the main roads are drawn by {@link CityGenerator}.
 */
final class Hyderabad {
  private static final double WEST = 78.3350;
  private static final double NORTH = 17.4937;
  private static final double METERS_PER_LONGITUDE = 106_170;
  private static final double METERS_PER_LATITUDE = 110_680;

  record Landmark(String name, String sort, double x, double y) {}

  /** A main road, or anything else that is a line on the map. */
  record Line(String name, double[] x, double[] y) {}

  private Hyderabad() {}

  static double x(double longitude) {
    return (longitude - WEST) * METERS_PER_LONGITUDE;
  }

  static double y(double latitude) {
    return (NORTH - latitude) * METERS_PER_LATITUDE;
  }

  private static Landmark at(String name, String sort, double latitude, double longitude) {
    return new Landmark(name, sort, x(longitude), y(latitude));
  }

  /** Coordinates alternate between longitude and latitude, as in "78.4747, 17.3616". */
  private static Line line(String name, double... coordinates) {
    double[] x = new double[coordinates.length / 2];
    double[] y = new double[x.length];
    for (int i = 0; i < x.length; i++) {
      x[i] = x(coordinates[i * 2]);
      y[i] = y(coordinates[i * 2 + 1]);
    }
    return new Line(name, x, y);
  }

  static final List<Landmark> LANDMARKS =
      List.of(
          at("Charminar", "sight", 17.3616, 78.4747),
          at("Golconda Fort", "sight", 17.3833, 78.4011),
          at("Cyber Towers", "work", 17.4504, 78.3808),
          at("Cable Bridge", "sight", 17.4300, 78.3950),
          at("Secunderabad Station", "station", 17.4337, 78.5016),
          at("Nampally Station", "station", 17.3924, 78.4675),
          at("Birla Mandir", "sight", 17.4062, 78.4691),
          at("Tank Bund", "sight", 17.4225, 78.4888),
          at("Necklace Road", "sight", 17.4240, 78.4622),
          at("Falaknuma Palace", "sight", 17.3315, 78.4674),
          at("Salar Jung Museum", "sight", 17.3702, 78.4804),
          at("Osmania University", "school", 17.4135, 78.5287),
          at("Gachibowli Stadium", "sight", 17.4470, 78.3440),
          at("Gachibowli Circle", "work", 17.4401, 78.3489),
          at("Inorbit Mall", "market", 17.4347, 78.3830),
          at("Jubilee Hills Check Post", "work", 17.4335, 78.4140),
          at("KBR Park", "sight", 17.4205, 78.4290),
          at("Panjagutta", "work", 17.4265, 78.4515),
          at("Ameerpet Metro", "station", 17.4365, 78.4483),
          at("Paradise Circle", "market", 17.4416, 78.4870),
          at("Kukatpally", "market", 17.4870, 78.3996),
          at("NIMS Hospital", "hospital", 17.4215, 78.4535),
          at("Osmania Hospital", "hospital", 17.3735, 78.4745),
          at("MGBS Bus Station", "station", 17.3784, 78.4830),
          at("Dilsukhnagar", "market", 17.3688, 78.5247),
          at("LB Nagar Metro", "station", 17.3457, 78.5522),
          at("Uppal Stadium", "sight", 17.4065, 78.5505),
          at("Mehdipatnam", "market", 17.3950, 78.4400),
          at("Zoological Park", "sight", 17.3510, 78.4560),
          at("Qutb Shahi Tombs", "sight", 17.3949, 78.3949),
          at("Abids", "market", 17.3930, 78.4772),
          at("Begumpet", "work", 17.4440, 78.4664));

  static final List<CityMap.District> DISTRICTS =
      List.of(
          district("Old City", 17.3580, 78.4850),
          district("Golconda", 17.3780, 78.3960),
          district("HITEC City", 17.4540, 78.3760),
          district("Gachibowli", 17.4300, 78.3480),
          district("Kondapur", 17.4680, 78.3530),
          district("Jubilee Hills", 17.4290, 78.4080),
          district("Banjara Hills", 17.4130, 78.4380),
          district("Kukatpally", 17.4830, 78.4100),
          district("Begumpet", 17.4480, 78.4600),
          district("Bowenpally", 17.4740, 78.4800),
          district("Secunderabad", 17.4430, 78.5050),
          district("Malkajgiri", 17.4560, 78.5350),
          district("Himayatnagar", 17.4040, 78.4880),
          district("Osmania", 17.4180, 78.5230),
          district("Uppal", 17.4020, 78.5520),
          district("Dilsukhnagar", 17.3650, 78.5290),
          district("LB Nagar", 17.3480, 78.5480),
          district("Mehdipatnam", 17.3930, 78.4330),
          district("Attapur", 17.3640, 78.4230),
          district("Narsingi", 17.3930, 78.3580));

  private static CityMap.District district(String name, double latitude, double longitude) {
    return new CityMap.District(name, x(longitude), y(latitude));
  }

  static final List<CityMap.Park> PARKS =
      List.of(
          park(17.4205, 78.4205, 780, 900),
          park(17.3490, 78.4490, 620, 640),
          park(17.3835, 78.4010, 700, 620),
          park(17.4580, 78.3590, 480, 640),
          park(17.4170, 78.5330, 560, 480));

  private static CityMap.Park park(double latitude, double longitude, double rx, double ry) {
    return new CityMap.Park(x(longitude), y(latitude), rx, ry);
  }

  static final List<Line> LAKES =
      List.of(
          line(
              "Hussain Sagar", 78.4720, 17.4105, 78.4780, 17.4118, 78.4825, 17.4165, 78.4862,
              17.4225, 78.4868, 17.4285, 78.4820, 17.4318, 78.4750, 17.4335, 78.4690, 17.4300,
              78.4650, 17.4250, 78.4640, 17.4180, 78.4665, 17.4130),
          line(
              "Durgam Cheruvu", 78.3855, 17.4350, 78.3885, 17.4378, 78.3915, 17.4340, 78.3940,
              17.4290, 78.3930, 17.4240, 78.3895, 17.4260, 78.3875, 17.4305),
          line(
              "Mir Alam Tank", 78.4390, 17.3430, 78.4430, 17.3395, 78.4480, 17.3385, 78.4470,
              17.3425, 78.4430, 17.3455));

  /** The Musi, from west to east. */
  static final Line RIVER =
      line(
          "Musi", 78.2950, 17.3700, 78.3350, 17.3670, 78.3700, 17.3710, 78.4000, 17.3665, 78.4250,
          17.3735, 78.4420, 17.3700, 78.4583, 17.3672, 78.4775, 17.3718, 78.4905, 17.3752, 78.5125,
          17.3805, 78.5350, 17.3790, 78.5560, 17.3835, 78.6000, 17.3860);

  static final List<Line> ROADS =
      List.of(
          line(
              "Mumbai Highway", 78.3700, 17.4937, 78.3996, 17.4870, 78.4180, 17.4700, 78.4290,
              17.4570, 78.4400, 17.4430, 78.4483, 17.4365, 78.4515, 17.4265, 78.4590, 17.4130,
              78.4655, 17.4040, 78.4700, 17.3935, 78.4780, 17.3850, 78.4860, 17.3795, 78.4985,
              17.3710, 78.5247, 17.3688, 78.5400, 17.3560, 78.5522, 17.3457, 78.5639, 17.3400),
          line(
              "Old Mumbai Highway", 78.3350, 17.4440, 78.3489, 17.4401, 78.3720, 17.4290, 78.3850,
              17.4130, 78.4080, 17.4000, 78.4400, 17.3950, 78.4540, 17.4010, 78.4655, 17.4040),
          line("Banjara Hills Road", 78.4540, 17.4010, 78.4470, 17.4130, 78.4515, 17.4265),
          line(
              "HITEC City Road", 78.4515, 17.4265, 78.4350, 17.4320, 78.4140, 17.4335, 78.3990,
              17.4420, 78.3808, 17.4504, 78.3700, 17.4600, 78.3560, 17.4680),
          line(
              "Cable Bridge", 78.4140, 17.4335, 78.4020, 17.4285, 78.3960, 17.4295, 78.3840,
              17.4320, 78.3760, 17.4390, 78.3808, 17.4504),
          line("Mindspace Road", 78.3760, 17.4390, 78.3720, 17.4290),
          line("JNTU Road", 78.3808, 17.4504, 78.3900, 17.4700, 78.3920, 17.4885),
          line(
              "Sardar Patel Road", 78.4483, 17.4365, 78.4664, 17.4440, 78.4870, 17.4416, 78.5016,
              17.4337, 78.5300, 17.4280, 78.5480, 17.4180, 78.5590, 17.4010),
          line(
              "Tank Bund", 78.4655, 17.4040, 78.4740, 17.4070, 78.4810, 17.4100, 78.4860, 17.4165,
              78.4895, 17.4240, 78.4890, 17.4325, 78.4870, 17.4416),
          line(
              "Necklace Road", 78.4590, 17.4130, 78.4612, 17.4200, 78.4625, 17.4270, 78.4680,
              17.4340, 78.4760, 17.4365, 78.4890, 17.4325),
          line(
              "Inner Ring Road", 78.5590, 17.4010, 78.5580, 17.3830, 78.5540, 17.3690, 78.5522,
              17.3457),
          line(
              "Charminar Road", 78.4740, 17.4070, 78.4772, 17.3960, 78.4780, 17.3850, 78.4775,
              17.3712, 78.4747, 17.3616, 78.4715, 17.3450, 78.4695, 17.3330, 78.4690, 17.3270),
          line(
              "PVNR Expressway", 78.4400, 17.3950, 78.4310, 17.3780, 78.4300, 17.3640, 78.4330,
              17.3400, 78.4310, 17.3270),
          line(
              "Golconda Road", 78.4400, 17.3950, 78.4220, 17.3870, 78.4080, 17.3760, 78.3930,
              17.3770, 78.3860, 17.3920, 78.3850, 17.4130),
          line(
              "Amberpet Road", 78.4772, 17.3960, 78.4960, 17.3960, 78.5140, 17.3930, 78.5350,
              17.3990, 78.5590, 17.4010),
          line("Moosarambagh Road", 78.5140, 17.3930, 78.5125, 17.3790, 78.5180, 17.3690),
          line(
              "Musheerabad Road", 78.5016, 17.4337, 78.5010, 17.4170, 78.4980, 17.4060, 78.4960,
              17.3960, 78.4860, 17.3795),
          line("Bowenpally Road", 78.4870, 17.4416, 78.4830, 17.4640, 78.4750, 17.4800, 78.4700, 17.4937),
          line("Malkajgiri Road", 78.5016, 17.4337, 78.5200, 17.4500, 78.5450, 17.4650, 78.5639, 17.4780),
          line("Balanagar Road", 78.4830, 17.4640, 78.4500, 17.4690, 78.4180, 17.4700),
          line(
              "South Ring", 78.4330, 17.3400, 78.4690, 17.3330, 78.5000, 17.3400, 78.5250, 17.3480,
              78.5522, 17.3457),
          line(
              "Narsingi Road", 78.3489, 17.4401, 78.3450, 17.4100, 78.3620, 17.3850, 78.3800,
              17.3600, 78.4000, 17.3400, 78.4330, 17.3400),
          line("Film Nagar Road", 78.4140, 17.4335, 78.4090, 17.4150, 78.4080, 17.4000),
          line("Kondapur Road", 78.3489, 17.4401, 78.3560, 17.4680, 78.3700, 17.4937));

  /** The two longest metro lines follow these roads on pillars above the traffic. */
  static final List<Line> METRO =
      List.of(
          join("Red Line", ROADS.get(0)),
          join("Blue Line", backwards(ROADS.get(7)), ROADS.get(3)));

  private static Line backwards(Line line) {
    int length = line.x().length;
    double[] x = new double[length];
    double[] y = new double[length];
    for (int i = 0; i < length; i++) {
      x[i] = line.x()[length - 1 - i];
      y[i] = line.y()[length - 1 - i];
    }
    return new Line(line.name(), x, y);
  }

  private static Line join(String name, Line... lines) {
    return new Line(
        name,
        java.util.Arrays.stream(lines).flatMapToDouble(l -> java.util.Arrays.stream(l.x())).toArray(),
        java.util.Arrays.stream(lines).flatMapToDouble(l -> java.util.Arrays.stream(l.y())).toArray());
  }
}
