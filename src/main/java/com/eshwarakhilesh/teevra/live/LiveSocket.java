package com.eshwarakhilesh.teevra.live;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.accounts.Role;
import com.eshwarakhilesh.teevra.accounts.SignedIn;
import com.eshwarakhilesh.teevra.accounts.Tickets;
import com.eshwarakhilesh.teevra.control.ControlService;
import com.eshwarakhilesh.teevra.trips.Conditions;
import com.eshwarakhilesh.teevra.trips.DriverService;
import com.eshwarakhilesh.teevra.trips.DriverService.DriverView;
import com.eshwarakhilesh.teevra.trips.Surge;
import com.eshwarakhilesh.teevra.trips.Trip;
import com.eshwarakhilesh.teevra.trips.TripService;
import com.eshwarakhilesh.teevra.trips.TripViews;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Keeps every open page up to date. Everybody sees the cars, without names. Passengers and drivers
 * also get their own ride, and the control room gets its numbers.
 */
@Component
class LiveSocket extends TextWebSocketHandler {
  private static final Logger log = LoggerFactory.getLogger(LiveSocket.class);

  private final Map<String, Viewer> viewers = new ConcurrentHashMap<>();
  private final ConcurrentLinkedQueue<JsonNode> events = new ConcurrentLinkedQueue<>();
  private final JsonMapper json;
  private final TeevraProperties settings;
  private final Conditions conditions;
  private final Surge surge;
  private final TripService trips;
  private final TripViews views;
  private final DriverService drivers;
  private final ControlService control;
  private final Tickets tickets;
  private volatile Conditions.State shown;

  LiveSocket(
      JsonMapper json,
      TeevraProperties settings,
      Conditions conditions,
      Surge surge,
      TripService trips,
      TripViews views,
      DriverService drivers,
      ControlService control,
      Tickets tickets,
      Peers peers) {
    this.json = json;
    this.settings = settings;
    this.conditions = conditions;
    this.surge = surge;
    this.trips = trips;
    this.views = views;
    this.drivers = drivers;
    this.control = control;
    this.tickets = tickets;
    peers.onPositions(
        frame -> {
          BinaryMessage message = new BinaryMessage(frame);
          viewers.values().forEach(viewer -> viewer.show(message));
        });
    peers.onSignal(this::hear);
  }

  private void hear(Signal signal) {
    switch (signal.type()) {
      case EVENT -> events.add(signal.data());
      case SURGE -> send(viewers.values(), "surge", signal.data());
      case TRIP -> {
        JsonNode rider = signal.data().path("rider");
        JsonNode driver = signal.data().path("driver");
        for (Viewer viewer : viewers.values()) {
          boolean concerned =
              viewer.user != null
                  && (rider.isString() && rider.stringValue().equals(viewer.user.id().toString())
                      || driver.isInt() && driver.intValue() == viewer.driver
                      || viewer.trip != null
                          && viewer.trip.toString().equals(signal.data().path("trip").asString("")));
          if (concerned) {
            Thread.ofVirtual().start(() -> updateOwn(viewer));
          }
        }
      }
      default -> {}
    }
  }

  /** By the session cookie, or with a ticket if the page comes from another address. */
  private SignedIn who(WebSocketSession session) {
    if (session.getPrincipal() instanceof Authentication authentication
        && authentication.getPrincipal() instanceof SignedIn signedIn) {
      return signedIn;
    }
    String query = session.getUri() == null ? null : session.getUri().getQuery();
    return query != null && query.startsWith("ticket=")
        ? tickets.read(query.substring("ticket=".length())).orElse(null)
        : null;
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) {
    SignedIn user = who(session);
    Viewer viewer = new Viewer(session, user);
    if (user != null && user.role() == Role.DRIVER) {
      viewer.driver = drivers.find(user.id()).id();
    }
    viewer.send(text("hello", Map.of("server", settings.serverName(), "pace", settings.pace())));
    viewer.send(text("conditions", conditions.state()));
    viewer.send(text("surge", surge.factors()));
    updateOwn(viewer);
    viewers.put(session.getId(), viewer);
  }

  /** The ride of a passenger, or the whole situation of a driver. */
  private void updateOwn(Viewer viewer) {
    if (viewer.user == null || viewer.user.role() == Role.CONTROLLER) {
      return;
    }
    try {
      if (viewer.user.role() == Role.DRIVER) {
        viewer.active = true;
        viewer.send(text("driver", drivers.view(viewer.user.id())));
      } else {
        Optional<Trip> trip = trips.ofRider(viewer.user.id());
        viewer.trip = trip.map(Trip::id).orElse(null);
        viewer.active = trip.isPresent() && !trip.get().status().isOver();
        viewer.send(text("trip", trip.map(views::view).orElse(null)));
      }
    } catch (RuntimeException e) {
      log.warn("Could not update {}", viewer.user.id(), e);
    }
  }

  @Scheduled(fixedDelay = 250)
  void showEvents() {
    List<JsonNode> list = new ArrayList<>();
    for (JsonNode event; (event = events.poll()) != null; ) {
      list.add(event);
    }
    if (!list.isEmpty()) {
      send(viewers.values(), "events", list);
    }
    Conditions.State now = conditions.state();
    if (now != shown) {
      shown = now;
      send(viewers.values(), "conditions", now);
    }
  }

  /** Signals can get lost, so drivers and everybody with a ride also get a fresh look every second. */
  @Scheduled(fixedDelay = 1000)
  void updateActive() {
    viewers.values().stream()
        .filter(viewer -> viewer.active)
        .forEach(viewer -> Thread.ofVirtual().start(() -> updateOwn(viewer)));
    viewers.values().removeIf(Viewer::isSilent);
  }

  @Scheduled(fixedDelay = 1500)
  void updateControlRooms() {
    List<Viewer> rooms =
        viewers.values().stream()
            .filter(viewer -> viewer.user != null && viewer.user.role() == Role.CONTROLLER)
            .toList();
    if (!rooms.isEmpty()) {
      send(rooms, "control", control.report());
    }
  }

  private void send(Collection<Viewer> receivers, String type, Object data) {
    if (!receivers.isEmpty()) {
      WebSocketMessage<?> message = text(type, data);
      receivers.forEach(viewer -> viewer.send(message));
    }
  }

  private TextMessage text(String type, Object data) {
    java.util.LinkedHashMap<String, Object> message = new java.util.LinkedHashMap<>();
    message.put("t", type);
    message.put("data", data);
    return new TextMessage(json.writeValueAsString(message));
  }

  /** Pages only say that they are still there. Everything else goes through normal requests. */
  @Override
  protected void handleTextMessage(WebSocketSession session, TextMessage message) {
    Viewer viewer = viewers.get(session.getId());
    if (viewer != null && message.getPayloadLength() < 40) {
      viewer.heard(message);
    }
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    Viewer viewer = viewers.remove(session.getId());
    if (viewer != null) {
      viewer.close();
    }
  }

  @Configuration
  @EnableWebSocket
  static class Setup implements WebSocketConfigurer {
    private final LiveSocket socket;
    private final TeevraProperties settings;

    Setup(LiveSocket socket, TeevraProperties settings) {
      this.socket = socket;
      this.settings = settings;
    }

    /** Only our own pages may connect: those from this address, and from the ones in WEB_URLS. */
    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
      var handler = registry.addHandler(socket, "/live");
      if (!settings.webUrls().isEmpty()) {
        handler.setAllowedOrigins(settings.webUrls().toArray(String[]::new));
      }
    }
  }
}
