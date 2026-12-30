package com.eshwarakhilesh.teevra.lab;

import com.eshwarakhilesh.teevra.accounts.AccountService;
import com.eshwarakhilesh.teevra.accounts.Role;
import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.trips.DriverService;
import java.io.IOException;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.util.List;

/**
 * Three servers, a load balancer, a database and a whole city on your own machine: {@code
 * ./gradlew bootTestRun}, or run-demo.bat on Windows. All data is temporary.
 */
public class Demo {
  /** Accounts that anybody may use in the demo. */
  record Guest(Role role, String name, String email, String password) {}

  static final List<Guest> GUESTS =
      List.of(
          new Guest(Role.RIDER, "Asha", "asha@example.com", "demo-password"),
          new Guest(Role.DRIVER, "Ravi", "ravi@example.com", "demo-password"),
          new Guest(Role.CONTROLLER, "Meera", "meera@example.com", "demo-password"));

  /** Where a phone in the same network finds the demo, or null. */
  static volatile String phoneUrl;

  public static void main(String[] args) throws Exception {
    System.out.printf("%n  Starting three servers and a city...%n");
    // Only if asked for: then every device in the same network can open the demo.
    InetAddress network = System.getenv("TEEVRA_PHONE") == null ? null : networkAddress();
    Cluster cluster =
        new Cluster(
            network == null ? InetAddress.getLoopbackAddress() : new InetSocketAddress(0).getAddress(),
            3, freePort(), "--teevra.lab=true");
    if (network != null) {
      phoneUrl = cluster.url().replace("localhost", network.getHostAddress());
    }
    Runtime.getRuntime()
        .addShutdownHook(
            new Thread(
                () -> {
                  try {
                    cluster.close();
                  } catch (IOException e) {
                    // We are leaving anyway.
                  }
                }));
    for (Guest guest : GUESTS) {
      SignedIn user =
          cluster
              .bean(AccountService.class)
              .register(guest.email(), guest.name(), guest.password(), guest.role());
      if (guest.role() == Role.DRIVER) {
        cluster.bean(DriverService.class).create(user);
      }
    }
    System.out.printf(
        "%n  Teevra is running at %s%n%n  Choose on the first page whether you want to ride, drive"
            + " or run the city.%n%n",
        cluster.url());
    if (phoneUrl != null) {
      System.out.printf("  On a phone in the same Wi-Fi, open %s%n%n", phoneUrl);
    }
    if (System.getProperty("os.name").startsWith("Windows")) {
      new ProcessBuilder("rundll32", "url.dll,FileProtocolHandler", cluster.url()).start();
    }
    Thread.currentThread().join();
  }

  /** The address of this computer in its own network, such as 192.168.1.20. */
  private static InetAddress networkAddress() throws IOException {
    // Nothing is sent. This only asks which network the way to the outside begins in, which leaves
    // out the networks of virtual machines.
    try (DatagramSocket socket = new DatagramSocket()) {
      socket.connect(new InetSocketAddress("192.0.2.1", 9));
      InetAddress address = socket.getLocalAddress();
      return address.isLoopbackAddress() || address.isAnyLocalAddress() ? null : address;
    }
  }

  /** 8090, or any free port if something else is already using it. */
  private static int freePort() {
    // Windows treats "only this computer" and "every network" as separate, so both are tried.
    try {
      new ServerSocket(8090, 1, InetAddress.getLoopbackAddress()).close();
      new ServerSocket(8090).close();
      return 8090;
    } catch (IOException e) {
      return 0;
    }
  }
}
