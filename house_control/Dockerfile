# Home Assistant's base image is multi-platform: no per-arch name or BUILD_FROM argument needed.
FROM ghcr.io/home-assistant/base:latest

LABEL \
    io.hass.type="addon" \
    io.hass.name="House Control" \
    io.hass.description="Your home as a live 3D model" \
    org.opencontainers.image.title="House Control" \
    org.opencontainers.image.source="https://github.com/johan-duplessis/house-control" \
    org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache nodejs

WORKDIR /app
COPY server.mjs /app/server.mjs
COPY www /app/www

CMD [ "node", "/app/server.mjs" ]
