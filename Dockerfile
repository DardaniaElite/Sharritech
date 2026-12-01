# ---- SharriTech production image ----
FROM node:22-alpine AS base
WORKDIR /app
ENV NODE_ENV=production

# sharp needs these at runtime on Alpine
RUN apk add --no-cache vips-dev

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY server.js ./
COPY data ./data

# Uploads and the data store must be mounted as volumes in production.
RUN mkdir -p /app/uploads /app/data && chown -R node:node /app
USER node

ENV PORT=3000 HOST=0.0.0.0
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
