package com.eshwarakhilesh.teevra.accounts;

import com.eshwarakhilesh.teevra.TeevraProperties;
import com.eshwarakhilesh.teevra.shared.Problem;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class AccountService {
  private record Row(UUID id, String email, String name, String passwordHash, Role role) {}

  private final JdbcClient jdbc;
  private final PasswordEncoder passwords;
  private final TeevraProperties settings;
  private final String unknown;

  AccountService(JdbcClient jdbc, PasswordEncoder passwords, TeevraProperties settings) {
    this.jdbc = jdbc;
    this.passwords = passwords;
    this.settings = settings;
    this.unknown = passwords.encode("nobody has this password");
  }

  public SignedIn register(String email, String name, String password, Role role) {
    try {
      UUID id =
          jdbc.sql(
                  """
                  insert into accounts (email, name, password_hash, role)
                  values (:email, :name, :hash, :role) returning id""")
              .param("email", email.strip())
              .param("name", name.strip())
              .param("hash", passwords.encode(password))
              .param("role", role.name())
              .query(UUID.class)
              .single();
      return new SignedIn(id, email.strip(), name.strip(), role);
    } catch (DuplicateKeyException e) {
      throw Problem.conflict("There is already an account with this email");
    }
  }

  public SignedIn rename(SignedIn user, String name) {
    jdbc.sql("update accounts set name = :name where id = :id")
        .param("name", name.strip())
        .param("id", user.id())
        .update();
    return new SignedIn(user.id(), user.email(), name.strip(), user.role());
  }

  /** Attempts are counted before the password is checked, so parallel guesses gain nothing. */
  public Optional<SignedIn> signIn(String email, String password) {
    String key = email.strip().toLowerCase();
    int attempts =
        jdbc.sql(
                """
                insert into sign_in_attempts as a (email, attempts, window_ends_at)
                values (:email, 1, now() + make_interval(secs => :window))
                on conflict (email) do update set
                  attempts = case when a.window_ends_at < now() then 1 else a.attempts + 1 end,
                  window_ends_at = case when a.window_ends_at < now()
                    then excluded.window_ends_at else a.window_ends_at end
                returning attempts""")
            .param("email", key)
            .param("window", settings.signInWindow().toSeconds())
            .query(Integer.class)
            .single();
    if (attempts > settings.maxSignInAttempts()) {
      throw Problem.tooMany("Too many attempts. Wait a few minutes and try again.");
    }
    Optional<Row> row = row(email);
    // Unknown addresses take just as long, so the answer time doesn't reveal who has an account.
    boolean matches = passwords.matches(password, row.map(Row::passwordHash).orElse(unknown));
    if (row.isEmpty() || !matches) {
      return Optional.empty();
    }
    jdbc.sql("delete from sign_in_attempts where email = :email").param("email", key).update();
    return row.map(r -> new SignedIn(r.id(), r.email(), r.name(), r.role()));
  }

  /** Who somebody is now, whatever their session says. */
  public Optional<SignedIn> find(UUID id) {
    return jdbc.sql("select id, email, name, role from accounts where id = :id")
        .param("id", id)
        .query(SignedIn.class)
        .optional();
  }

  public Optional<SignedIn> find(String email) {
    return row(email).map(r -> new SignedIn(r.id(), r.email(), r.name(), r.role()));
  }

  private Optional<Row> row(String email) {
    return jdbc.sql(
            "select id, email, name, password_hash, role from accounts where lower(email) = lower(:email)")
        .param("email", email.strip())
        .query(Row.class)
        .optional();
  }
}
