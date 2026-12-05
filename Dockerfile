# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

# Copy workspace manifests for deterministic npm ci
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY Gossip_Backend/package.json ./Gossip_Backend/
COPY Gossip_App/package.json ./Gossip_App/

RUN npm ci --workspace=Gossip_Backend --workspace=@gossip/shared

# Copy shared & backend source and bundle with tsup
COPY packages/shared ./packages/shared
COPY Gossip_Backend ./Gossip_Backend

RUN npm run build --workspace=Gossip_Backend


FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY Gossip_Backend/package.json ./Gossip_Backend/
COPY Gossip_App/package.json ./Gossip_App/

RUN npm ci --omit=dev --workspace=Gossip_Backend && npm cache clean --force

COPY --from=builder /app/Gossip_Backend/dist ./Gossip_Backend/dist

# Ensure runtime directories exist and are writable by the non-root node user
RUN mkdir -p /app/Gossip_Backend/uploads /app/Gossip_Backend/logs \
  && chown -R node:node /app/Gossip_Backend

USER node
WORKDIR /app/Gossip_Backend

EXPOSE 5000

CMD ["node", "dist/index.js"]
