package com.eshwarakhilesh.chowk;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** The settings are explained in application.properties. */
@ConfigurationProperties("chowk")
public record ChowkProperties(
    String serverName,
    String serverUrl,
    String clusterSecret,
    boolean simulation,
    double pace,
    Duration leaseTime,
    Duration offerTime,
    int maxSignInAttempts,
    Duration signInWindow) {}
