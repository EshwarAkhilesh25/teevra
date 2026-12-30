package com.eshwarakhilesh.teevra.live;

import tools.jackson.databind.JsonNode;

/**
 * A short message to all servers. Signals may get lost: they only make things faster. Whatever
 * matters is in the database, and everyone who needs it also looks there regularly.
 */
public record Signal(Type type, JsonNode data) {
  public enum Type {
    /** A trip of a real person changed. */
    TRIP,
    /** Something to show on the map. */
    EVENT,
    SURGE,
    SETTINGS,
    MATCHING
  }
}
