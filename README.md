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
compose. Si costruisce tutto sul PC; `utente@raspberry` è l'accesso SSH.

La prima volta, per copiare anche il registro del PC:

```sh
ssh utente@raspberry mkdir -p timeline
scp compose.produzione.yaml utente@raspberry:timeline/compose.yaml
docker compose stop api          # così la copia del registro è completa
scp -r dati utente@raspberry:timeline/
docker compose start api
```

Per installare e per ogni aggiornamento:

```sh
docker compose -f compose.produzione.yaml build
docker save timeline-api:produzione timeline-web:produzione | gzip | ssh utente@raspberry 'gunzip | docker load'
ssh utente@raspberry 'cd timeline && docker compose up -d'
```

La pagina risponde su `http://raspberry:8080`, dalla tailnet e dalla rete di
casa, **senza password**. L'API ascolta solo dentro il Raspberry, sulla porta 3000.
Se le porte sono occupate, si cambiano in `timeline/.env`: `PORTA` e `PORTA_API`.

La cartella `dati/` deve appartenere all'utente con id 1000.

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
