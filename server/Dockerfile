FROM node:24-bookworm-slim AS sviluppo
WORKDIR /app
ENV TZ=Europe/Rome DATI=/dati
RUN mkdir /dati && chown node:node /app /dati
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]

# Le dipendenze sono solo JavaScript, quindi si installano sul PC anche quando
# l'immagine è per il Raspberry: nella fase finale non ci devono essere RUN.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS dipendenze
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /dati

FROM node:24-bookworm-slim AS produzione
WORKDIR /app
ENV TZ=Europe/Rome DATI=/dati NODE_ENV=production
COPY --from=dipendenze --chown=node:node /dati /dati
COPY --from=dipendenze /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
CMD ["node", "src/main.ts"]
