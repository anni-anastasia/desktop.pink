# Stage 1: test and build the user interface
# (the result is plain JavaScript, so this runs on the build machine for every target platform)
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

# Stage 2: libraries of the generator. sharp (images) is different for every platform.
FROM node:24-alpine AS deps
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 3: generator, finished user interface and nginx
FROM node:24-alpine
RUN apk add --no-cache nginx && mkdir /dist && chown node:node /dist
ENV NODE_ENV=production CONTENT_DIR=/content OUT_DIR=/dist
WORKDIR /app
COPY --from=deps /src/node_modules ./node_modules
COPY --from=build /src/package.json /src/LICENSE /src/nginx.conf ./
COPY --from=build /src/generator ./generator
COPY --from=build /src/modules ./modules
COPY --from=build /src/dist ./dist
USER node
VOLUME /dist
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=1 CMD grep -qx ok /tmp/status && wget -qO /dev/null http://127.0.0.1:8080/
ENTRYPOINT ["node", "/app/generator/cli.mjs"]
CMD ["serve"]
