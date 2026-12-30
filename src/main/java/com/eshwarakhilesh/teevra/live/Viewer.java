package com.eshwarakhilesh.teevra.live;

import com.eshwarakhilesh.teevra.accounts.SignedIn;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * One open page. Messages are written by a thread of its own, so that a slow phone doesn't hold up
 * anybody else.
 */
class Viewer {
  private static final TextMessage STOP = new TextMessage("");

  final SignedIn user;
  volatile int driver = -1;
  volatile UUID trip;
  volatile boolean active;

  private final WebSocketSession session;
  private final BlockingQueue<WebSocketMessage<?>> outbox = new ArrayBlockingQueue<>(400);
  private volatile long lastHeard = System.nanoTime();

  Viewer(WebSocketSession session, SignedIn user) {
    this.session = session;
    this.user = user;
    Thread.ofVirtual().name("viewer").start(this::write);
  }

  void send(WebSocketMessage<?> message) {
    if (!outbox.offer(message)) {
      close();
    }
  }

  /** Car positions are left out while others are still waiting. The next ones are newer anyway. */
  void show(BinaryMessage positions) {
    if (outbox.size() < 6) {
      send(positions);
    }
  }

  void heard(TextMessage message) {
    lastHeard = System.nanoTime();
    // Sent back as it is, which lets the page measure how long it takes.
    send(message);
  }

  boolean isSilent() {
    boolean silent = System.nanoTime() - lastHeard > 40_000_000_000L;
    if (silent) {
      close();
    }
    return silent;
  }

  void close() {
    outbox.clear();
    outbox.offer(STOP);
  }

  private void write() {
    try (session) {
      while (true) {
        WebSocketMessage<?> message = outbox.take();
        if (message == STOP) {
          return;
        }
        session.sendMessage(message);
      }
    } catch (IOException | IllegalStateException e) {
      // The page is gone. The handler tidies up.
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }
}
