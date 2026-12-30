package com.eshwarakhilesh.teevra;

import com.eshwarakhilesh.teevra.city.CityGenerator;
import com.eshwarakhilesh.teevra.city.CityMap;
import com.eshwarakhilesh.teevra.city.Router;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
@ConfigurationPropertiesScan
public class TeevraApplication {
  public static void main(String[] args) {
    SpringApplication.run(TeevraApplication.class, args);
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
