package com.eshwarakhilesh.teevra;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** The settings are explained in application.properties. */
@ConfigurationProperties("teevra")
public record TeevraProperties(
    String serverName,
    String serverUrl,
    String clusterSecret,
    boolean simulation,
    double pace,
    Duration leaseTime,
    Duration offerTime,
    int maxSignInAttempts,
    Duration signInWindow,
    List<String> webUrls,
    int maxDrivers) {}
