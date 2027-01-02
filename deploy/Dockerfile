# The whole product in one image: the server and the screens it hands out.
#
# Behind a company proxy with its own certificate: docker build --secret id=ca,src=/path/to/ca.crt ...
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_EXTRA_CA_CERTS=/run/secrets/ca NODE_NO_WARNINGS=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/bridge/package.json apps/bridge/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/core/package.json packages/core/
COPY packages/dish-library/package.json packages/dish-library/
COPY packages/uae-rules/package.json packages/uae-rules/

FROM base AS screens
RUN --mount=type=secret,id=ca pnpm install --frozen-lockfile
COPY . .
RUN --mount=type=secret,id=ca pnpm build

FROM base AS server
RUN --mount=type=secret,id=ca pnpm install --frozen-lockfile --prod --filter @mubinflow/api...

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production MF_WEB_DIR=/app/apps/web/dist MF_DATA_DIR=/data
COPY --from=server /app ./
COPY scripts ./scripts
COPY packages ./packages
COPY apps/api ./apps/api
# The words on receipts and tickets: printed paper says what the screens say.
COPY apps/web/src/shared/i18n/locales ./apps/web/src/shared/i18n/locales
# The front door for https in a venue (compose service "https-venue").
COPY deploy/box ./deploy/box
# The bridge to the venue's network printers (compose service "bridge").
COPY apps/bridge ./apps/bridge
COPY --from=screens /app/apps/web/dist ./apps/web/dist
RUN install -d -o node -g node /data /certificates /bridge
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/api/src/main.ts"]
