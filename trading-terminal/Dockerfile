FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY backend/package*.json backend/
COPY frontend/package*.json frontend/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production TERMINAL_HOST=0.0.0.0
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 8100
CMD ["node","backend/dist/server.js"]
