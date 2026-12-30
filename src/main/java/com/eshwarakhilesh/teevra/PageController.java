package com.eshwarakhilesh.teevra;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** The addresses of the web app all lead to the same page, which decides what to show. */
@Controller
class PageController {
  @GetMapping({"/sign-in", "/register", "/handbook", "/ride", "/trips", "/drive", "/control", "/account"})
  String page() {
    return "forward:/index.html";
  }
}
