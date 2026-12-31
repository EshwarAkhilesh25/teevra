package com.eshwarakhilesh.teevra;

import com.eshwarakhilesh.teevra.city.CityGenerator;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
@ConfigurationPropertiesScan
public class TeevraApplication {
  public static void main(String[] args) {
    useDatabaseUrl(System.getenv("DATABASE_URL"));
    SpringApplication.run(TeevraApplication.class, args);
  }

  /**
   * Many hosts describe the database in one address, postgresql://user:password@host:port/name. Java
   * wants the three parts on their own.
   */
  static void useDatabaseUrl(String address) {
    if (address == null || address.isBlank()) {
      return;
    }
    URI uri = URI.create(address);
    String[] user = uri.getRawUserInfo().split(":", 2);
    System.setProperty(
        "spring.datasource.url",
        "jdbc:postgresql://%s%s%s%s"
            .formatted(
                // Neon also offers an address that shares connections. Signals between servers need a
                // connection of their own, so we take the direct one.
                uri.getHost().replace("-pooler.", "."),
                uri.getPort() < 0 ? "" : ":" + uri.getPort(),
                uri.getPath(),
                uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()));
    System.setProperty("spring.datasource.username", decode(user[0]));
    System.setProperty("spring.datasource.password", decode(user[1]));
  }

  private static String decode(String text) {
    // A plus is a plus here. Only in forms does it mean a space.
    return URLDecoder.decode(text.replace("+", "%2B"), StandardCharsets.UTF_8);
  }

  @Bean
  CityMap city() {
    return CityGenerator.draw(7);
  }

  @Bean
  Router router(CityMap city) {
    return new Router(city);
  }
}
