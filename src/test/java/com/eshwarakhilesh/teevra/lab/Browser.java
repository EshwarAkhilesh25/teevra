package com.eshwarakhilesh.teevra.lab;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.BooleanSupplier;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Stands in for a person with a browser. */
public class Browser implements AutoCloseable {
  private static final JsonMapper JSON = new JsonMapper();

  public final String base;
  private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
  private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
  private WebSocket socket;

  /** The latest message of each kind. */
  public final Map<String, JsonNode> latest = new java.util.concurrent.ConcurrentHashMap<>();

  /** Every status that the own ride went through. */
  public final List<String> statuses = new CopyOnWriteArrayList<>();

  public volatile int cars;
  public volatile int frames;

  public Browser(String base) {
    this.base = base;
  }

  public HttpResponse<String> call(String method, String path, Object body) {
    try {
      if (!method.equals("GET") && token() == null) {
        call("GET", "/api/session", null);
      }
      HttpRequest.Builder request =
          HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofSeconds(20));
      if (token() != null) {
        request.header("X-XSRF-TOKEN", token());
      }
      if (body != null) {
        request.header("Content-Type", "application/json");
      }
      request.method(
          method,
          body == null
              ? HttpRequest.BodyPublishers.noBody()
              : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
      return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } catch (InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }

  public JsonNode json(String method, String path, Object body) {
    HttpResponse<String> response = call(method, path, body);
    if (response.statusCode() >= 300) {
      throw new IllegalStateException(
          method + " " + path + " answered " + response.statusCode() + " " + response.body());
    }
    return response.body().isEmpty() ? null : JSON.readTree(response.body());
  }

  private String token() {
    return cookies.getCookieStore().getCookies().stream()
        .filter(cookie -> cookie.getName().equals("XSRF-TOKEN") && !cookie.getValue().isEmpty())
        .map(HttpCookie::getValue)
        .findFirst()
        .orElse(null);
  }

  public Browser register(String name, String role) {
    json(
        "POST",
        "/api/accounts",
        Map.of(
            "email", name.toLowerCase() + "@example.com", "name", name, "password", "long-enough",
            "role", role));
    return this;
  }

  public Browser signIn(String email, String password) {
    json("POST", "/api/session", Map.of("email", email, "password", password));
    return this;
  }

  /** Opens the live connection, or opens it again after it was lost. */
  public Browser watch() {
    return watch(base, "");
  }

  /** The same from a page at another address. */
  public Browser watch(String origin, String query) {
    socket =
        http.newWebSocketBuilder()
            .header("Origin", origin)
            .connectTimeout(Duration.ofSeconds(5))
            .buildAsync(URI.create(base.replace("http", "ws") + "/live" + query), new Listener())
            .join();
    return this;
  }

  public void waitFor(BooleanSupplier condition, int seconds, String what) {
    long end = System.nanoTime() + seconds * 1_000_000_000L;
    while (!condition.getAsBoolean()) {
      if (System.nanoTime() > end) {
        throw new AssertionError("Waited too long for " + what + ". Seen: " + statuses + " " + latest.get("trip") + " " + latest.get("driver"));
      }
      try {
        Thread.sleep(20);
      } catch (InterruptedException e) {
        throw new IllegalStateException(e);
      }
    }
  }

  @Override
  public void close() {
    if (socket != null) {
      socket.abort();
    }
    http.shutdownNow();
  }

  private class Listener implements WebSocket.Listener {
    private final StringBuilder parts = new StringBuilder();
    private int bytes;

    @Override
    public CompletionStage<?> onText(WebSocket source, CharSequence data, boolean last) {
      parts.append(data);
      if (last) {
        JsonNode message = JSON.readTree(parts.toString());
        parts.setLength(0);
        String type = message.path("t").asString("");
        latest.put(type, message.path("data"));
        JsonNode ride = type.equals("driver") ? message.at("/data/trip") : message.path("data");
        if ((type.equals("trip") || type.equals("driver")) && ride.has("status")) {
          String status = ride.get("status").stringValue();
          if (statuses.isEmpty() || !statuses.getLast().equals(status)) {
            statuses.add(status);
          }
        }
      }
      source.request(1);
      return null;
    }

    @Override
    public CompletionStage<?> onBinary(WebSocket source, ByteBuffer data, boolean last) {
      bytes += data.remaining();
      if (last) {
        cars = bytes / 10;
        bytes = 0;
        frames++;
      }
      source.request(1);
      return null;
    }
  }
}
