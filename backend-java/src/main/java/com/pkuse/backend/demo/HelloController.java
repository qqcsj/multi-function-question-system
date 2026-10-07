package com.pkuse.backend.demo;

import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HelloController {
    @RequestMapping("/test/hello")
    public String helloWorld(){
        return "Hello World!";
    }
}
