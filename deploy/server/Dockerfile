ARG IMMICH_VERSION
FROM ghcr.io/immich-app/immich-server:${IMMICH_VERSION}
ARG IMMICH_VERSION
RUN rm -rf /build/www
COPY www/ /build/www/
LABEL org.opencontainers.image.base.name="ghcr.io/immich-app/immich-server:${IMMICH_VERSION}"
