FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY web ./
RUN npm run build

FROM eclipse-temurin:21-jdk AS build
WORKDIR /build
COPY gradlew settings.gradle build.gradle ./
COPY gradle gradle
COPY src/main src/main
COPY --from=web /web/dist web/dist
RUN ./gradlew --no-daemon bootJar

FROM eclipse-temurin:21-jre
RUN useradd --system --no-create-home teevra
COPY --from=build /build/build/libs/*.jar /teevra.jar
USER teevra
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/teevra.jar"]
