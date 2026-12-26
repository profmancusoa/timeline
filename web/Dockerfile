FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS sviluppo
WORKDIR /app
ENV TZ=Europe/Rome
RUN chown node:node /app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]

FROM sviluppo AS compila
RUN npm run build

# Solo file statici e nginx, che inoltra /api al server
FROM nginx:stable-alpine-slim AS produzione
# All'avvio nginx sostituisce le variabili e crea conf.d/default.conf
ENV PORTA=80 API=http://api:3000
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=compila /app/dist /usr/share/nginx/html
