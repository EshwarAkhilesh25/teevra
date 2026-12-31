package com.eshwarakhilesh.teevra.accounts;

import com.eshwarakhilesh.teevra.TeevraProperties;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Service;

/**
 * Lets a page open its live connection at another address, where the browser doesn't send the
 * session cookie. A ticket says who somebody is, is signed, and is worthless after half a minute.
 */
@Service
public class Tickets {
  private static final long LIFETIME_MILLIS = 30_000;

  private final SecretKeySpec key;
  private final AccountService accounts;

  Tickets(TeevraProperties settings, AccountService accounts) {
    this.key =
        new SecretKeySpec(settings.clusterSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    this.accounts = accounts;
  }

  public String issue(SignedIn user) {
    return issue(user, System.currentTimeMillis() + LIFETIME_MILLIS);
  }

  String issue(SignedIn user, long until) {
    String content = user.id() + "." + until;
    return content + "." + sign(content);
  }

  public Optional<SignedIn> read(String ticket) {
    int end = ticket.lastIndexOf('.');
    if (end < 0
        || !MessageDigest.isEqual(
            ticket.substring(end + 1).getBytes(StandardCharsets.UTF_8),
            sign(ticket.substring(0, end)).getBytes(StandardCharsets.UTF_8))) {
      return Optional.empty();
    }
    // Only we can have written this, so it has the right form.
    String[] parts = ticket.substring(0, end).split("\\.");
    return Long.parseLong(parts[1]) < System.currentTimeMillis()
        ? Optional.empty()
        : accounts.find(UUID.fromString(parts[0]));
  }

  private String sign(String content) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(key);
      // The first word keeps this apart from anything else the secret may ever sign.
      return Base64.getUrlEncoder()
          .withoutPadding()
          .encodeToString(mac.doFinal(("live:" + content).getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }
}
