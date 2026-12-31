package com.eshwarakhilesh.teevra.lab;

import com.eshwarakhilesh.teevra.accounts.Guests;
import com.eshwarakhilesh.teevra.accounts.Role;
import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.shared.Problem;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Extras for the demo. They live with the tests, so no released version contains them. */
@RestController
@RequestMapping("/api/lab")
@ConditionalOnProperty("teevra.lab")
class LabController {
  record State(List<Cluster.Status> servers, List<Guests.Guest> accounts, String phoneUrl) {}

  record Switch(boolean running) {}

  private final Cluster cluster;

  LabController(Cluster cluster) {
    this.cluster = cluster;
  }

  @GetMapping
  State state() {
    return new State(cluster.status(), Guests.ALL, Demo.phoneUrl);
  }

  @PutMapping("/servers/{index}")
  @ResponseStatus(HttpStatus.ACCEPTED)
  void change(
      @AuthenticationPrincipal SignedIn user, @PathVariable int index, @RequestBody Switch body) {
    if (user.role() != Role.CONTROLLER) {
      throw Problem.forbidden("Only the control room can do this");
    }
    if (!body.running() && cluster.running() < 2) {
      throw Problem.conflict("One server has to stay");
    }
    // Later, because it may be the very server that is answering this request.
    Thread.ofPlatform()
        .start(
            () -> {
              try {
                Thread.sleep(150);
              } catch (InterruptedException e) {
                return;
              }
              if (body.running()) {
                cluster.start(index);
              } else {
                cluster.crash(index);
              }
            });
  }
}
