# App pública de las webs de restaurante (Next.js standalone).
FROM oven/bun:1-alpine AS builder
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache tini
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
# CHEFCHEK_API_URL y SITES_REVALIDATE_SECRET se dan al arrancar el contenedor.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
# /api/revalidate responde 401 sin secreto: basta para saber que el servidor vive.
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/api/revalidate',(r)=>{process.exit(r.statusCode<500?0:1)})"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]
