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

Sul Raspberry (sistema a 64 bit, con Docker) vanno solo le due immagini, il
compose e il registro. Si costruisce tutto sul PC. Negli esempi `pi@raspberry` è
l'accesso SSH e `1.0.0` la versione, scritta in `compose.produzione.yaml`.

### Prima installazione

**1. PC: costruire le immagini e salvarle in un file**

```sh
cd /home/monk/Projects/timeline
docker compose -f compose.produzione.yaml build
docker image ls | grep 1.0.0
docker save timeline-api:1.0.0 timeline-web:1.0.0 | gzip > /tmp/timeline-1.0.0.tar.gz
```

`docker image ls` deve mostrare `timeline-api` e `timeline-web`.

**2. PC: copiare immagini, compose e registro**

L'app sul PC si ferma, perché la copia del registro sia completa, e resta ferma:
da qui in poi il registro vero è quello del Raspberry.

```sh
docker compose stop
ssh pi@raspberry mkdir -p timeline
scp /tmp/timeline-1.0.0.tar.gz pi@raspberry:timeline/
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
scp -r dati pi@raspberry:timeline/
```

**3. Raspberry: caricare le immagini**

```sh
ssh pi@raspberry
cd timeline
ls . dati
docker load -i timeline-1.0.0.tar.gz
docker image ls | grep 1.0.0
```

`ls` deve mostrare `compose.yaml`, `dati` e il file delle immagini, e dentro `dati`
`allegati` e `timeline.db`. `docker image ls` deve mostrare le stesse due immagini
del passo 1.

**4. Raspberry: controllare che le porte siano libere**

```sh
sudo ss -ltnp | grep -E ':(3000|8080) '
```

Se non mostra nulla, sono libere. Altrimenti si scelgono altre porte, verificate
allo stesso modo, in un file `.env` nella cartella `timeline`. Resta valido anche
dopo gli aggiornamenti:

```sh
PORTA_API=3001   # al posto di 3000, solo interna
PORTA=8090       # al posto di 8080, quella della pagina
```

**5. Raspberry: avviare**

```sh
docker compose up -d
docker compose ps
```

I container nascono qui. Quando `api` è `healthy`, la pagina risponde su
`http://raspberry:8080`, dalla tailnet e dalla rete di casa, **senza password**.
L'API ascolta solo dentro il Raspberry.

### Aggiornare

Esempio per la versione `1.0.1`. **Il registro non si copia più**: si
sovrascriverebbe quello del Raspberry.

Sul PC, dopo aver scritto `1.0.1` per entrambe le immagini in `compose.produzione.yaml`:

```sh
docker compose -f compose.produzione.yaml build
docker save timeline-api:1.0.1 timeline-web:1.0.1 | gzip > /tmp/timeline-1.0.1.tar.gz
scp /tmp/timeline-1.0.1.tar.gz pi@raspberry:timeline/
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
```

Sul Raspberry, nella cartella `timeline`:

```sh
docker load -i timeline-1.0.1.tar.gz
docker compose up -d
docker compose ps
```

### Tornare indietro

Le versioni vecchie restano sul Raspberry (`docker image ls | grep timeline`). Si
rimette il numero precedente in `timeline/compose.yaml` e si rilancia
`docker compose up -d`. Vale per il programma, non per il registro, che un
aggiornamento può aver convertito a un formato nuovo.

### Se qualcosa non va

- `No such image` o immagine non trovata: la versione in `compose.yaml` non è tra
  quelle di `docker image ls`. Rifare `docker load` con il file di quella versione.
- `permission denied` da Docker: usare `sudo docker ...`.
- `exec format error`: il sistema è a 32 bit; `uname -m` deve rispondere `aarch64`.
- Errore sul database nei log: `dati/` deve appartenere all'utente con id 1000,
  `sudo chown -R 1000:1000 dati`.
- `EADDRINUSE` nei log di `api`, o `Address in use` in quelli di `web`: porta
  occupata, vedi il passo 4 della prima installazione.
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
