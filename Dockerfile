# Stage 1: test and build the user interface
# (plain JavaScript only, so it runs on the build machine for every target platform)
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build && npm prune --omit=dev

# Stage 2: generator, finished user interface and nginx
FROM node:24-alpine
RUN apk add --no-cache nginx && mkdir /dist && chown node:node /dist
ENV NODE_ENV=production CONTENT_DIR=/content OUT_DIR=/dist
WORKDIR /app
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/package.json /src/LICENSE /src/nginx.conf ./
COPY --from=build /src/generator ./generator
COPY --from=build /src/dist ./dist
USER node
VOLUME /dist
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=1 CMD grep -qx ok /tmp/status && wget -qO /dev/null http://127.0.0.1:8080/
ENTRYPOINT ["node", "/app/generator/cli.mjs"]
CMD ["serve"]
