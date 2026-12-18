# Prism Grid — static PWA served by nginx.
#
#   docker build -t prism-grid .
#   docker run -d --name prism-grid -p 8080:8080 prism-grid
#   open http://localhost:8080
#
# Uses the unprivileged nginx image: it runs as a non-root user and listens
# on port 8080 inside the container.

FROM nginxinc/nginx-unprivileged:stable-alpine

LABEL org.opencontainers.image.title="Prism Grid" \
      org.opencontainers.image.description="An original 8x8 block-puzzle PWA (Classic, Adventure, Daily Challenge)"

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
