# Multi-stage build for efficient container size
FROM node:26-alpine AS builder

# Build arguments
ARG VERSION="unknown"
ARG COMMIT_SHA="unknown"
ARG BUILD_DATE="unknown"
ARG GITHUB_TOKEN

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies with GitHub Packages auth
RUN echo "@wyre-ai:registry=https://npm.pkg.github.com" > .npmrc && \
    echo "//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}" >> .npmrc && \
    npm ci --ignore-scripts && \
    rm -f .npmrc

# Copy source code
COPY . .

# Build the application
RUN npm run build

# Production stage
FROM node:26-alpine AS production

# Pull patched busybox (1.38.0-r13+) for CVE-2026-124747, CVE-2026-38753,
# CVE-2026-38755 and CVE-2025-60876; the node:26-alpine base still ships 1.38.0-r9
RUN apk upgrade --no-cache busybox busybox-binsh

# Create a non-root user for security
RUN addgroup -g 1001 -S ninjaone && \
    adduser -S ninjaone -u 1001 -G ninjaone

# Set working directory
WORKDIR /app

# Copy package files and built application from builder stage
COPY package*.json ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules

# Prune dev dependencies (avoids re-installing git deps which need build tools)
RUN npm prune --omit=dev && npm cache clean --force

# Remove the npm CLI bundled in the base image; the runtime only needs node
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create logs directory
RUN mkdir -p /app/logs && chown -R ninjaone:ninjaone /app

# Switch to non-root user
USER ninjaone

# Expose port for HTTP transport
EXPOSE 8080

# Health check against the HTTP endpoint. Use 127.0.0.1, not localhost: inside
# the container localhost resolves to ::1 (IPv6), but the server binds
# MCP_HTTP_HOST=0.0.0.0 (IPv4-only), so an IPv6 probe gets connection refused
# and the container reports unhealthy forever even though the endpoint is
# fine. Read the port from MCP_HTTP_PORT so a non-default port doesn't hit
# the same failure mode. 0.0.0.0 is safe here only because startup refuses to
# listen without a real CONDUIT_S2S_SECRET.
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider "http://127.0.0.1:${MCP_HTTP_PORT:-8080}/health" || exit 1

# Set environment variables. 0.0.0.0 is safe only because HTTP startup refuses
# to listen without a real CONDUIT_S2S_SECRET. AUTH_MODE=gateway never falls
# back to image env credentials.
ENV NODE_ENV=production
ENV LOG_LEVEL=info
ENV MCP_TRANSPORT=http
ENV MCP_HTTP_PORT=8080
ENV MCP_HTTP_HOST=0.0.0.0
ENV AUTH_MODE=gateway

# Define volume for logs
VOLUME ["/app/logs"]

# Start the application
CMD ["node", "dist/index.js"]

# Build arguments for runtime
ARG VERSION="unknown"
ARG COMMIT_SHA="unknown"
ARG BUILD_DATE="unknown"

# OCI Labels for metadata
LABEL maintainer="engineering@wyre.ai"
LABEL version="${VERSION}"
LABEL description="NinjaOne MCP Server - Model Context Protocol server for NinjaOne RMM"
LABEL org.opencontainers.image.title="ninjaone-mcp"
LABEL org.opencontainers.image.description="Model Context Protocol server for NinjaOne RMM integration"
LABEL org.opencontainers.image.version="${VERSION}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.revision="${COMMIT_SHA}"
LABEL org.opencontainers.image.source="https://github.com/WYRE-AI/ninjaone-mcp"
LABEL org.opencontainers.image.documentation="https://github.com/WYRE-AI/ninjaone-mcp/blob/main/README.md"
LABEL org.opencontainers.image.url="https://github.com/WYRE-AI/ninjaone-mcp/pkgs/container/ninjaone-mcp"
LABEL org.opencontainers.image.vendor="Wyre Technology"
LABEL org.opencontainers.image.licenses="Apache-2.0"
LABEL io.modelcontextprotocol.server.name="io.github.WYRE-AI/ninjaone-mcp"