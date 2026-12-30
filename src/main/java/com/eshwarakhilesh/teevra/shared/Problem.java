package com.eshwarakhilesh.teevra.shared;

import org.springframework.http.HttpStatus;

/** A request that can't be fulfilled, with a message meant for the person who made it. */
public class Problem extends RuntimeException {
  private final HttpStatus status;

  private Problem(HttpStatus status, String message) {
    super(message);
    this.status = status;
  }

  public static Problem notFound(String message) {
    return new Problem(HttpStatus.NOT_FOUND, message);
  }

  public static Problem forbidden(String message) {
    return new Problem(HttpStatus.FORBIDDEN, message);
  }

  public static Problem conflict(String message) {
    return new Problem(HttpStatus.CONFLICT, message);
  }

  public static Problem tooMany(String message) {
    return new Problem(HttpStatus.TOO_MANY_REQUESTS, message);
  }

  HttpStatus status() {
    return status;
  }
}
