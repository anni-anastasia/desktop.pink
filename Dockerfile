# Two images from one file: "site" is the public website (default), "admin" the admin panel.
#   docker build .                   docker build --target admin .

# Stage 1: test and build both user interfaces
# (the result is plain JavaScript, so this runs on the build machine for every target platform)
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build && npm run build:admin
# The public image gets nothing that belongs to the admin panel.
RUN cp -r modules /site-modules && find /site-modules -mindepth 2 -maxdepth 2 -name 'admin.*' -exec rm -r {} +

# Stage 2: libraries of both servers. sharp (images) is different for every platform.
FROM node:24-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 3: the admin panel. It uses parts of the generator, and the modules describe their settings.
FROM node:24-alpine AS admin
# If this container is the first one that uses the volume /site, Docker takes the owner from here.
# The website must be able to write there.
RUN mkdir /content /data /site && chown node:node /content /data /site
ENV NODE_ENV=production CONTENT_DIR=/content DATA_DIR=/data STATUS_JSON=/site/status.json UI_DIR=/app/dist-admin
WORKDIR /app
COPY --from=deps /src/node_modules ./node_modules
COPY --from=build /src/package.json /src/LICENSE ./
COPY --from=build /src/generator ./generator
COPY --from=build /src/modules ./modules
COPY --from=build /src/admin/server ./admin/server
COPY --from=build /src/dist-admin ./dist-admin
USER node
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO /dev/null http://127.0.0.1:8081/api/session
ENTRYPOINT ["node", "/app/admin/server/main.mjs"]
CMD ["serve"]

# Stage 4: generator, finished user interface and nginx. Must stay the last one, so that it is the default.
FROM node:24-alpine AS site
RUN apk add --no-cache nginx && mkdir /dist && chown node:node /dist
ENV NODE_ENV=production CONTENT_DIR=/content OUT_DIR=/dist
WORKDIR /app
COPY --from=deps /src/node_modules ./node_modules
COPY --from=build /src/package.json /src/LICENSE /src/nginx.conf ./
COPY --from=build /src/generator ./generator
COPY --from=build /site-modules ./modules
COPY --from=build /src/dist ./dist
USER node
VOLUME /dist
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=1 CMD grep -qx ok /tmp/status && wget -qO /dev/null http://127.0.0.1:8080/
ENTRYPOINT ["node", "/app/generator/cli.mjs"]
CMD ["serve"]
