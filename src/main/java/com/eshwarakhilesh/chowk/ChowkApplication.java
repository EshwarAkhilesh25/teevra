package com.eshwarakhilesh.chowk;

import com.eshwarakhilesh.chowk.city.CityGenerator;
import com.eshwarakhilesh.chowk.city.CityMap;
import com.eshwarakhilesh.chowk.city.Router;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
@ConfigurationPropertiesScan
public class ChowkApplication {
  public static void main(String[] args) {
    SpringApplication.run(ChowkApplication.class, args);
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
