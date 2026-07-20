FROM node:20-alpine

# Install curl for healthcheck
RUN apk add --no-cache curl

WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./

# Install dependencies
RUN npm ci --omit=dev

# Copy source code
COPY . .

# Expose port (Coolify will set PORT env var)
EXPOSE 3001

# Health check - uses PORT env var (Coolify sets it to 3000 by default)
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:${PORT:-3001}/lobby-counts || exit 1

# Start server
CMD ["node", "server.js"]
