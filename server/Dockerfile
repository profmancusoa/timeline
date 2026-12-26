FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV TZ=Europe/Rome DATI=/dati BACKUP=/backup
RUN mkdir /dati /backup && chown node:node /app /dati /backup
USER node
COPY --chown=node:node package.json package-lock.json ./

# Sviluppo: src e test arrivano dal PC tramite compose.yaml
FROM base AS sviluppo
RUN npm ci
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]

# Produzione: è l'immagine per il Raspberry
FROM base AS produzione
ENV NODE_ENV=production
RUN npm ci --omit=dev
COPY --chown=node:node src ./src
CMD ["node", "src/main.ts"]
