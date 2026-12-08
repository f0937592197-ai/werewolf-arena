# ==========================================
# Werewolf Arena - Docker Container Setup
# Zero-cost lightweight production image
# ==========================================
FROM node:22-slim AS builder

WORKDIR /app

# Copy dependency manifests
COPY package.json package-lock.json ./

# Install all dependencies (including devDependencies for build & tsx)
RUN npm ci

# Copy application source code
COPY tsconfig.json vite.config.ts tailwind.config.ts postcss.config.js index.html ./
COPY shared ./shared
COPY src ./src
COPY server ./server

# Build Vite SPA frontend
RUN npm run build

# ==========================================
# Production Runtime Stage
# ==========================================
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001

# Install curl for healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# Copy built artifacts and dependencies from builder
COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/shared ./shared
COPY --from=builder /app/server ./server

# Create data directory for local match store fallback
RUN mkdir -p /app/data

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:3001/api/health || exit 1

CMD ["npm", "start"]
