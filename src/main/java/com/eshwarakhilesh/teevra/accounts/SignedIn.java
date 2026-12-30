package com.eshwarakhilesh.teevra.accounts;

import java.security.Principal;
import java.util.UUID;

/** Whoever is signed in. It is stored in the session, so it holds nothing secret. */
public record SignedIn(UUID id, String email, String name, Role role)
    implements Principal, java.io.Serializable {
  @Override
  public String getName() {
    return email;
  }
}
