# Timeline

Cosa fa l'app: `SPEC.md`. L'API è in `server/`, la pagina web in `web/`.

## Sviluppo

Serve solo Docker. La prima volta: `mkdir dati`.

```sh
docker compose up -d --build            # avvia: pagina su http://localhost:5173, API su :3000
docker compose logs -f                  # log
docker compose run --rm api npm test    # test (anche con web al posto di api)
docker compose run --rm api npm run tipi  # controllo dei tipi (idem)
docker compose down                     # ferma (i dati restano)
```

Le modifiche in `server/src` e `web/src` si applicano da sole. Dopo una modifica a
`package.json` serve di nuovo `--build`.

I dati stanno in `dati/`: `timeline.db` e la cartella `allegati/`.

## Raspberry

Sul Raspberry (sistema a 64 bit, con Docker) vanno solo le due immagini e il
compose. Si costruisce tutto sul PC. Negli esempi `pi@raspberry` è l'accesso SSH.

### 1. Sul PC: salvare le immagini in un file

```sh
docker compose -f compose.produzione.yaml build
docker save $(docker compose -f compose.produzione.yaml config --images) | gzip > /tmp/timeline.tar.gz
```

La versione delle immagini (per esempio `timeline-api:1.0.0`) è scritta in
`compose.produzione.yaml`.

### 2. Sul PC: copiare i file

```sh
ssh pi@raspberry mkdir -p timeline
scp /tmp/timeline.tar.gz pi@raspberry:timeline/
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
```

**Solo la prima volta**, anche il registro del PC. Rifarlo sovrascriverebbe
quello del Raspberry. Sempre dal PC, prima si ferma l'app, perché la copia sia
completa:

```sh
docker compose stop
scp -r dati pi@raspberry:timeline/
```

Sul PC l'app resta ferma: da qui in poi il registro vero è quello del Raspberry.
Per riaccenderla quando serve allo sviluppo: `docker compose up -d`, sul PC.

### 3. Sul Raspberry: caricare le immagini e avviare

Qui i container non esistono ancora: li crea `docker compose up -d`.

```sh
ssh pi@raspberry
cd timeline
docker load -i timeline.tar.gz
docker compose up -d
docker compose ps
```

Quando `api` è `healthy`, la pagina risponde su `http://raspberry:8080`, dalla
tailnet e dalla rete di casa, **senza password**. L'API ascolta solo dentro il
Raspberry, sulla porta 3000.

### Aggiornare

Aumentare la versione delle due immagini in `compose.produzione.yaml`, poi
ripetere i passi 1, 2 (**senza `dati`**) e 3.

Le versioni vecchie restano sul Raspberry. `docker compose ps` mostra quella in
uso, `docker image ls | grep timeline` tutte. Per tornare indietro si rimette il
numero precedente in `timeline/compose.yaml` e si rilancia `docker compose up -d`:
vale per il programma, non per il registro, che un aggiornamento può aver
convertito a un formato nuovo. Per eliminare una versione:
`docker image rm timeline-api:1.0.0 timeline-web:1.0.0`.

In alternativa, tutto dal PC e senza file intermedio:

```sh
docker compose -f compose.produzione.yaml build
docker save $(docker compose -f compose.produzione.yaml config --images) | gzip | ssh pi@raspberry 'gunzip | docker load'
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
ssh pi@raspberry 'cd timeline && docker compose up -d'
```

### Se qualcosa non va

- `permission denied` da Docker: usare `sudo docker ...`.
- `exec format error`: il sistema è a 32 bit; `uname -m` deve rispondere `aarch64`.
- Errore sul database nei log: `dati/` deve appartenere all'utente con id 1000,
  `sudo chown -R 1000:1000 dati`.
- Porta occupata: creare `timeline/.env` con `PORTA=8090` (pagina) o `PORTA_API=3001`.
- Altro: `docker compose logs`.

## API

Date in ISO 8601 con fuso (`2026-12-27T16:30:00+01:00`); in risposta sono in UTC.

| Richiesta | Cosa fa |
|---|---|
| `POST /api/eventi` | Crea: `testo`, e facoltativi `quando` (se manca: adesso), `nota`, `tag`, `ripeti` |
| `GET /api/eventi` | Elenca. Parametri: `prima`, `dopo`, `cerca`, `stato`, `limite` |
| `GET /api/eventi/:id` | Legge un evento |
| `PATCH /api/eventi/:id` | Modifica gli stessi campi; con `ambito: "successive"` vale da qui in avanti |
| `DELETE /api/eventi/:id` | Elimina, allegati compresi; con `?ambito=successive` termina la ricorrenza |
| `POST /api/eventi/:id/conserva` | Chiude il task: diventa registro con la data di adesso |
| `POST /api/eventi/:id/rinvia` | Uno tra `minuti`, `a` (`stasera`, `domani`), `quando` |
| `POST /api/eventi/:id/allegati` | Carica un file (multipart, massimo 25 MB) |
| `GET`, `DELETE /api/allegati/:id` | Apre o elimina un allegato |
| `GET /api/tag?inizia=de` | Suggerisce i tag, dal più usato |

`ripeti` è l'elenco dei giorni della settimana, da 1 (lunedì) a 7 (domenica).

Se un elenco continua, `altri` contiene il valore da passare in `prima` (o in
`dopo`, se si sta andando verso il futuro).
