package com.eshwarakhilesh.teevra.live;

import com.eshwarakhilesh.teevra.TeevraProperties;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Where the other servers deliver. Everyone else is told that there is nothing here. */
@RestController
@RequestMapping("/internal")
class InternalController {
  private final Peers peers;
  private final byte[] secret;

  InternalController(Peers peers, TeevraProperties settings) {
    this.peers = peers;
    this.secret = settings.clusterSecret().getBytes(StandardCharsets.UTF_8);
  }

  @PostMapping("/positions")
  ResponseEntity<Void> positions(
      @RequestHeader(name = "X-Cluster-Secret", required = false) String shown,
      @RequestBody byte[] frame) {
    if (!isServer(shown)) {
      return ResponseEntity.notFound().build();
    }
    peers.receivePositions(frame);
    return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
  }

  @PostMapping("/signals")
  ResponseEntity<Void> signals(
      @RequestHeader(name = "X-Cluster-Secret", required = false) String shown,
      @RequestBody List<Signal> signals) {
    if (!isServer(shown)) {
      return ResponseEntity.notFound().build();
    }
    signals.forEach(peers::receive);
    return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
  }

  /** Takes equally long for every wrong secret, so it can't be guessed letter by letter. */
  private boolean isServer(String shown) {
    return shown != null
        && MessageDigest.isEqual(shown.getBytes(StandardCharsets.UTF_8), secret);
  }
}
