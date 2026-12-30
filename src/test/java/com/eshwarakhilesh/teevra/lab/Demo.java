package com.eshwarakhilesh.teevra.lab;

import com.eshwarakhilesh.teevra.accounts.AccountService;
import com.eshwarakhilesh.teevra.accounts.Role;
import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.trips.DriverService;
import java.io.IOException;
import java.net.InetAddress;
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

  public static void main(String[] args) throws Exception {
    System.out.printf("%n  Starting three servers and a city...%n");
    Cluster cluster = new Cluster(3, freePort(), "--teevra.lab=true");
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
    if (System.getProperty("os.name").startsWith("Windows")) {
      new ProcessBuilder("rundll32", "url.dll,FileProtocolHandler", cluster.url()).start();
    }
    Thread.currentThread().join();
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
