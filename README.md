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
