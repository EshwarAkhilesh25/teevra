package com.eshwarakhilesh.teevra.accounts;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.trips.Conditions;
import com.eshwarakhilesh.teevra.trips.DriverService;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Accounts that anybody may use. They only exist where DEMO_ACCOUNTS is switched on. */
public final class Guests {
  /** Their password is public, so it isn't a secret. */
  public record Guest(Role role, String name, String email, String password) {}

  public static final List<Guest> ALL =
      List.of(
          new Guest(Role.RIDER, "Eshwar", "eshwar@example.com", "demo-password"),
          new Guest(Role.DRIVER, "Akhilesh", "akhilesh@example.com", "demo-password"),
          new Guest(Role.CONTROLLER, "Chowdary", "chowdary@example.com", "demo-password"));

  private Guests() {}

  static boolean includes(SignedIn user) {
    return ALL.stream().anyMatch(guest -> guest.email().equals(user.email()));
  }

  @Component
  @ConditionalOnProperty("teevra.demo-accounts")
  static class Host {
    private final AccountService accounts;
    private final DriverService drivers;

    Host(AccountService accounts, DriverService drivers) {
      this.accounts = accounts;
      this.drivers = drivers;
    }

    @EventListener(ApplicationReadyEvent.class)
    void invite() {
      for (Guest guest : ALL) {
        if (accounts.find(guest.email()).isPresent()) {
          continue;
        }
        try {
          SignedIn user =
              accounts.register(guest.email(), guest.name(), guest.password(), guest.role());
          if (guest.role() == Role.DRIVER) {
            drivers.create(user);
          }
        } catch (com.eshwarakhilesh.teevra.shared.Problem | DuplicateKeyException e) {
          // Another server was faster.
        }
      }
    }
  }

  @RestController
  @ConditionalOnProperty("teevra.demo-accounts")
  @ConditionalOnProperty(name = "teevra.lab", havingValue = "false", matchIfMissing = true)
  static class Invitation {
    record View(List<Object> servers, List<Guest> accounts, String phoneUrl, int maxDrivers) {}

    private final Conditions conditions;
    private final TeevraProperties settings;

    Invitation(Conditions conditions, TeevraProperties settings) {
      this.conditions = conditions;
      this.settings = settings;
    }

    /** The same address and form as the laboratory of the local demo, without its servers. */
    @GetMapping("/api/lab")
    View view() {
      return new View(List.of(), ALL, null, settings.maxDrivers());
    }

    /** Everybody can use the control room, so the city goes back to normal by itself. */
    @Scheduled(initialDelay = 0, fixedDelay = 3_600_000)
    void tidyUp() {
      conditions.reset(settings.maxDrivers());
    }
  }
}
