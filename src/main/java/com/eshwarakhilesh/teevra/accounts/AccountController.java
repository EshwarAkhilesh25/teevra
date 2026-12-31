package com.eshwarakhilesh.teevra.accounts;

import com.eshwarakhilesh.teevra.trips.DriverService;
import com.eshwarakhilesh.teevra.shared.Problem;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class AccountController {
  record Registration(
      @NotBlank(message = "Enter your email")
          @Email(message = "Enter a full email address")
          @Size(max = 254, message = "This is too long")
          String email,
      @NotBlank(message = "Enter your name") @Size(max = 60, message = "This is too long")
          String name,
      @NotBlank(message = "Choose a password")
          @Size(min = 8, message = "Use at least 8 characters")
          @Size(max = 72, message = "Use at most 72 characters")
          String password,
      @NotNull(message = "Choose") Role role) {
    @AssertTrue(message = "Nobody can register as a controller")
    boolean isRole() {
      return role != Role.CONTROLLER;
    }
  }

  record Credentials(
      @NotBlank(message = "Enter your email") String email,
      @NotBlank(message = "Enter your password") String password) {}

  record NewName(
      @NotBlank(message = "Enter your name") @Size(max = 60, message = "This is too long")
          String name) {}

  record Me(UUID id, String email, String name, Role role) {
    static Me of(SignedIn user) {
      return new Me(user.id(), user.email(), user.name(), user.role());
    }
  }

  record Ticket(String ticket) {}

  private final AccountService accounts;
  private final DriverService drivers;
  private final SecurityContextRepository contexts;
  private final Tickets tickets;
  private final ObjectProvider<Guests.Invitation> shared;

  AccountController(
      AccountService accounts, DriverService drivers, SecurityContextRepository contexts,
      Tickets tickets,
      ObjectProvider<Guests.Invitation> shared) {
    this.accounts = accounts;
    this.drivers = drivers;
    this.contexts = contexts;
    this.tickets = tickets;
    this.shared = shared;
  }

  @PostMapping("/api/accounts")
  @ResponseStatus(HttpStatus.CREATED)
  Me register(
      @Valid @RequestBody Registration body,
      HttpServletRequest request,
      HttpServletResponse response) {
    SignedIn user =
        accounts.register(body.email(), body.name(), body.password(), body.role());
    if (user.role() == Role.DRIVER) {
      drivers.create(user);
    }
    return enter(user, request, response);
  }

  @PostMapping("/api/session")
  Me signIn(
      @Valid @RequestBody Credentials body,
      HttpServletRequest request,
      HttpServletResponse response) {
    SignedIn user =
        accounts
            .signIn(body.email(), body.password())
            .orElseThrow(() -> new BadCredentialsException("Wrong email or password"));
    return enter(user, request, response);
  }

  @GetMapping("/api/session")
  Me me(@AuthenticationPrincipal SignedIn user) {
    return Me.of(user);
  }

  /** For the live connection, if it goes to another address than this page. See Tickets. */
  @GetMapping("/api/session/ticket")
  Ticket ticket(@AuthenticationPrincipal SignedIn user) {
    return new Ticket(tickets.issue(user));
  }

  @PutMapping("/api/session")
  Me rename(
      @AuthenticationPrincipal SignedIn user,
      @Valid @RequestBody NewName body,
      HttpServletRequest request,
      HttpServletResponse response) {
    // Only where strangers share them. In the local demo they belong to one person.
    if (shared.getIfAvailable() != null && Guests.includes(user)) {
      throw Problem.forbidden("Everybody uses this demo account, so its name stays as it is");
    }
    SignedIn renamed = accounts.rename(user, body.name());
    drivers.rename(renamed.id(), renamed.name());
    return enter(renamed, request, response);
  }

  private Me enter(
      SignedIn user, HttpServletRequest request, HttpServletResponse response) {
    // A new session id at sign-in, so an id planted earlier in the browser is worthless.
    if (request.getSession(false) != null) {
      request.changeSessionId();
    }
    SecurityContext context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(
        UsernamePasswordAuthenticationToken.authenticated(
            user, null, List.of(new SimpleGrantedAuthority("ROLE_" + user.role()))));
    SecurityContextHolder.setContext(context);
    contexts.saveContext(context, request, response);
    return Me.of(user);
  }
}
