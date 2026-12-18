# Swarm Surge: static PWA served by nginx.
#
#   docker build -t swarm-surge .
#   docker run -d --name swarm-surge -p 8081:8080 swarm-surge
#   open http://localhost:8081
#
# Or simply:  docker compose up -d --build
#
# Uses the unprivileged nginx image: it runs as a non-root user and listens
# on port 8080 inside the container.

FROM nginxinc/nginx-unprivileged:stable-alpine

LABEL org.opencontainers.image.title="Swarm Surge" \
      org.opencontainers.image.description="An original crowd-runner arcade PWA: fire, multiply through gates, overwhelm the enemy base"

# Replace the default site with ours.
COPY --chown=nginx:nginx docker/nginx.conf /etc/nginx/conf.d/default.conf

# Game files only (see .dockerignore).
COPY --chown=nginx:nginx index.html manifest.json sw.js /usr/share/nginx/html/
COPY --chown=nginx:nginx css   /usr/share/nginx/html/css
COPY --chown=nginx:nginx js    /usr/share/nginx/html/js
COPY --chown=nginx:nginx icons /usr/share/nginx/html/icons

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
