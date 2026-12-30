package com.eshwarakhilesh.teevra.lab;

import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

/** Spreads connections over several servers. It passes bytes on and doesn't look at them. */
public class LoadBalancer implements Closeable {
  private final ServerSocket door;
  private final List<Integer> servers = new CopyOnWriteArrayList<>();
  private final Map<Socket, Integer> connections = new ConcurrentHashMap<>();
  private final AtomicInteger next = new AtomicInteger();

  public LoadBalancer(int port) throws IOException {
    door = new ServerSocket(port, 500, InetAddress.getLoopbackAddress());
    Thread.ofVirtual().start(this::accept);
  }

  public int port() {
    return door.getLocalPort();
  }

  public void add(int server) {
    servers.add(server);
  }

  /** Cuts every connection to a server in the same moment, like a crash does. */
  public void cut(int server) {
    servers.remove((Integer) server);
    connections.forEach(
        (socket, port) -> {
          if (port == server) {
            close(socket);
          }
        });
  }

  private void accept() {
    while (!door.isClosed()) {
      try {
        Socket client = door.accept();
        Thread.ofVirtual().start(() -> connect(client));
      } catch (IOException e) {
        // Closed, or a client that left at once.
      }
    }
  }

  private void connect(Socket client) {
    for (int attempt = 0; attempt < Math.max(1, servers.size()); attempt++) {
      List<Integer> available = List.copyOf(servers);
      if (available.isEmpty()) {
        break;
      }
      int port = available.get(Math.floorMod(next.getAndIncrement(), available.size()));
      Socket server = new Socket();
      try {
        server.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 1000);
        client.setTcpNoDelay(true);
        server.setTcpNoDelay(true);
      } catch (IOException e) {
        close(server);
        continue;
      }
      connections.put(client, port);
      connections.put(server, port);
      if (!servers.contains(port)) {
        close(client);
        close(server);
      }
      Thread.ofVirtual().start(() -> copy(client, server));
      copy(server, client);
      return;
    }
    close(client);
  }

  private void copy(Socket from, Socket to) {
    try {
      from.getInputStream().transferTo(to.getOutputStream());
    } catch (IOException e) {
      // One side hung up, so the other one has to go as well.
    } finally {
      close(from);
      close(to);
    }
  }

  private void close(Socket socket) {
    connections.remove(socket);
    try {
      socket.close();
    } catch (IOException e) {
      // Already closed.
    }
  }

  @Override
  public void close() throws IOException {
    door.close();
    Set.copyOf(connections.keySet()).forEach(this::close);
  }
}
