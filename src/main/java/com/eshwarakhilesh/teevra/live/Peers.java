package com.eshwarakhilesh.teevra.live;

import com.eshwarakhilesh.teevra.TeevraProperties;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * The connection between servers. Positions and signals go directly from server to server, because
 * a position is worthless half a second later and storing it would only cost time.
 */
@Component
public class Peers {
  private record Server(String name, String url) {}

  /** One other server, with a thread that sends to it. */
  private final class Link {
    final Server server;
    final LinkedBlockingQueue<Signal> signals = new LinkedBlockingQueue<>(5000);
    volatile byte[] positions;
    volatile boolean open = true;

    Link(Server server) {
      this.server = server;
      Thread.ofVirtual().name("to-" + server.name()).start(this::send);
    }

    private void send() {
      while (open && running) {
        try {
          Thread.sleep(60);
          byte[] latest = positions;
          if (latest != null) {
            // Only the newest positions count. Older ones that weren't sent yet are skipped.
            positions = null;
            post("positions", "application/octet-stream", latest);
          }
          List<Signal> batch = new ArrayList<>();
          signals.drainTo(batch, 500);
          if (!batch.isEmpty()) {
            post("signals", "application/json", json.writeValueAsBytes(batch));
          }
        } catch (InterruptedException e) {
          return;
        } catch (Exception e) {
          log.debug("{} can't be reached: {}", server.name(), e.toString());
        }
      }
    }

    private void post(String path, String type, byte[] body) throws Exception {
      HttpRequest request =
          HttpRequest.newBuilder(URI.create(server.url() + "/internal/" + path))
              .timeout(Duration.ofSeconds(1))
              .header("Content-Type", type)
              .header("X-Cluster-Secret", settings.clusterSecret())
              .POST(HttpRequest.BodyPublishers.ofByteArray(body))
              .build();
      http.send(request, HttpResponse.BodyHandlers.discarding());
    }
  }

  private static final Logger log = LoggerFactory.getLogger(Peers.class);

  private final TeevraProperties settings;
  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final HttpClient http =
      HttpClient.newBuilder()
          .version(HttpClient.Version.HTTP_1_1)
          .connectTimeout(Duration.ofMillis(500))
          .build();
  private final Map<String, Link> links = new ConcurrentHashMap<>();
  private final List<Consumer<Signal>> signalListeners = new CopyOnWriteArrayList<>();
  private final List<Consumer<byte[]>> positionListeners = new CopyOnWriteArrayList<>();
  private volatile boolean running = true;

  Peers(TeevraProperties settings, JdbcClient jdbc, JsonMapper json) {
    this.settings = settings;
    this.jdbc = jdbc;
    this.json = json;
  }

  public void onSignal(Consumer<Signal> listener) {
    signalListeners.add(listener);
  }

  public void onPositions(Consumer<byte[]> listener) {
    positionListeners.add(listener);
  }

  public void publish(Signal.Type type, Object data) {
    Signal signal = new Signal(type, json.valueToTree(data));
    links.values().forEach(link -> link.signals.offer(signal));
    receive(signal);
  }

  public void publishPositions(byte[] frame) {
    links.values().forEach(link -> link.positions = frame);
    receivePositions(frame);
  }

  void receive(Signal signal) {
    signalListeners.forEach(listener -> listener.accept(signal));
  }

  void receivePositions(byte[] frame) {
    positionListeners.forEach(listener -> listener.accept(frame));
  }

  /** Says "I'm here" and finds out who else is. Called every second. */
  public int meet() {
    jdbc.sql(
            """
            insert into servers (name, url, seen_at) values (:name, :url, now())
            on conflict (name) do update set url = excluded.url, seen_at = now()""")
        .param("name", settings.serverName())
        .param("url", settings.serverUrl())
        .update();
    List<Server> alive =
        jdbc.sql(
                "select name, url from servers where seen_at > now() - make_interval(secs => :time)")
            .param("time", settings.leaseTime().toMillis() / 1000.0)
            .query(Server.class)
            .list();
    for (Server server : alive) {
      Link link = links.get(server.name());
      boolean moved = link != null && !link.server.equals(server);
      if (!server.name().equals(settings.serverName()) && (link == null || moved)) {
        if (moved) {
          link.open = false;
        }
        links.put(server.name(), new Link(server));
      }
    }
    links
        .values()
        .removeIf(
            link -> {
              boolean gone = !alive.contains(link.server);
              link.open &= !gone;
              return gone;
            });
    return Math.max(1, alive.size());
  }

  @PreDestroy
  void stop() {
    running = false;
  }
}
