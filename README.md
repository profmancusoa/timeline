# Timeline

I task e la loro storia su un'unica linea del tempo: sopra "Adesso" quello che c'è
da fare, sotto quello che è già successo.

![Timeline, ricerca e inserimento su telefono; sotto, la versione per computer](anteprima.png)

Cosa fa l'app: `SPEC.md`. L'API è in `server/`, la pagina web in `web/`, l'app
Android con gli allarmi in `android/`.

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
l'accesso SSH e `1.2.0` la versione, scritta in `compose.produzione.yaml`.

### Prima installazione

**1. PC: costruire le immagini e salvarle in un file**

```sh
cd /home/monk/Projects/timeline
docker compose -f compose.produzione.yaml build
docker image ls | grep 1.2.0
docker save timeline-api:1.2.0 timeline-web:1.2.0 | gzip > /tmp/timeline-1.2.0.tar.gz
```

`docker image ls` deve mostrare `timeline-api` e `timeline-web`.

**2. PC: copiare immagini, compose e registro**

L'app sul PC si ferma, perché la copia del registro sia completa, e resta ferma:
da qui in poi il registro vero è quello del Raspberry.

```sh
docker compose stop
ssh pi@raspberry mkdir -p timeline
scp /tmp/timeline-1.2.0.tar.gz pi@raspberry:timeline/
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
scp -r dati pi@raspberry:timeline/
```

**3. Raspberry: caricare le immagini**

```sh
ssh pi@raspberry
cd timeline
ls . dati
docker load -i timeline-1.2.0.tar.gz
docker image ls | grep 1.2.0
```

`ls` deve mostrare `compose.yaml`, `dati` e il file delle immagini, e dentro `dati`
`allegati` e `timeline.db`. `docker image ls` deve mostrare le stesse due immagini
del passo 1.

**4. Raspberry: controllare che le porte siano libere**

```sh
sudo ss -ltnp | grep -E ':(3001|8080) '
```

Se non mostra nulla, sono libere. Altrimenti si cambiano in `compose.produzione.yaml`
sul PC e si ricopia il file: 8080 è la pagina, 3001 l'API (compare due volte).

**5. Raspberry: avviare**

```sh
docker compose up -d
docker compose ps
```

I container nascono qui. Quando `api` è `healthy`, la pagina risponde su
`http://raspberry:8080`, dalla tailnet e dalla rete di casa, **senza password**.
L'API ascolta solo dentro il Raspberry.

### Accesso con Tailscale

Noi raggiungiamo il Raspberry con [Tailscale](https://tailscale.com), anche da
fuori casa e senza esporre nulla su internet. Non è obbligatorio: l'app funziona
con qualsiasi rete che arrivi al Raspberry. Non avendo password, però, non va
esposta su internet.

Con l'IP Tailscale del Raspberry (`tailscale ip -4`) basta `http://100.x.y.z:8080`.

Con il nome, invece, il browser può passare da solo a `https`, a cui l'app non
risponde: nei log di `web` compaiono errori 400 con `\x16\x03\x01`. L'HTTPS lo
aggiunge Tailscale, sul Raspberry:

```sh
tailscale serve status                     # mostra se la 443 è già usata da altro
sudo tailscale serve --bg --https=443 8080
```

La pagina risponde su `https://raspberry.<tailnet>.ts.net`, solo dentro la tailnet.
La prima volta può essere richiesto di abilitare i certificati HTTPS nell'account
Tailscale; il nome completo del Raspberry finisce nei registri pubblici dei certificati.

- Più app sullo stesso Raspberry: una porta HTTPS diversa per ciascuna, per
  esempio `--https=8443 9000` per un'app sulla porta 9000.
- Disattivare: `sudo tailscale serve --https=443 off`.
- Non usare `tailscale funnel`: quello espone su internet.

### Aggiornare

Esempio per la versione `1.2.1`. **Il registro non si copia più**: si
sovrascriverebbe quello del Raspberry.

Sul PC, dopo aver scritto `1.2.1` per entrambe le immagini in `compose.produzione.yaml`:

```sh
docker compose -f compose.produzione.yaml build
docker save timeline-api:1.2.1 timeline-web:1.2.1 | gzip > /tmp/timeline-1.2.1.tar.gz
scp /tmp/timeline-1.2.1.tar.gz pi@raspberry:timeline/
scp compose.produzione.yaml pi@raspberry:timeline/compose.yaml
```

Sul Raspberry, nella cartella `timeline`:

```sh
docker load -i timeline-1.2.1.tar.gz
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

## App Android

Mostra la pagina del server e fa suonare i task, anche senza rete. Serve Android 12
o successivo. Si costruisce con Docker, senza installare altro; la prima volta
scarica l'Android SDK e costruendo se ne accetta la [licenza](https://developer.android.com/studio/terms).

```sh
cd android
mkdir -p chiavi
docker compose run --rm --build app    # costruisce app/build/outputs/apk/release/app-release.apk
docker compose run --rm app gradle --no-daemon testDebugUnitTest   # test
```

La chiave che firma l'app nasce in `android/chiavi/debug.keystore`, fuori da git. Va
conservata: senza, per aggiornare l'app bisogna prima disinstallarla. Va bene per uso
personale; per distribuire l'app ne serve una propria, protetta da password.

Per scaricarla dal telefono, sulla stessa rete Wi-Fi del PC:

```sh
python3 -m http.server -d app/build/outputs/apk/release
```

e dal telefono si apre `http://IP-DEL-PC:8000/app-release.apk`. Per ogni aggiornamento
va aumentato `versionCode` in `app/build.gradle.kts`.

Al primo avvio l'app chiede l'indirizzo del server, che resta solo sul telefono. Le
impostazioni si riaprono tenendo premuta l'icona: contengono anche una prova
dell'allarme e un registro per capire che cosa non va.

Alcuni produttori bloccano le app in background. Su Xiaomi servono: avvio automatico
attivo, risparmio energetico su "Nessuna restrizione", "Mostra su schermata di blocco"
e "Finestre pop-up in background" consentiti, "Sospendi attività app se inutilizzata"
disattivato.

## API

Date in ISO 8601 con fuso (`2026-12-27T16:30:00+01:00`); in risposta sono in UTC.

| Richiesta | Cosa fa |
|---|---|
| `POST /api/eventi` | Crea: `testo`, e facoltativi `quando` (se manca: adesso), `nota`, `tag`, `ripeti`, `volte` |
| `GET /api/eventi` | Elenca. Parametri: `prima`, `dopo`, `cerca`, `stato`, `limite` |
| `GET /api/eventi/:id` | Legge un evento |
| `PATCH /api/eventi/:id` | Modifica gli stessi campi; con `ambito: "successive"` vale da qui in avanti |
| `DELETE /api/eventi/:id` | Elimina, allegati compresi; con `?ambito=successive` termina la ricorrenza |
| `POST /api/eventi/:id/conserva` | Chiude il task: diventa registro con la data di adesso |
| `POST /api/eventi/:id/rinvia` | Uno tra `minuti`, `a` (`stasera`, `domani`), `quando` |
| `POST /api/eventi/:id/allegati` | Carica un file (multipart, massimo 25 MB) |
| `GET`, `DELETE /api/allegati/:id` | Apre o elimina un allegato |
| `GET /api/tag?inizia=de` | Suggerisce i tag, dal più usato |

`ripeti` è l'elenco dei giorni della settimana, da 1 (lunedì) a 7 (domenica). `volte` è il
numero totale di occorrenze, da 1 a 365, ed è obbligatorio con `ripeti`.
In risposta è quante ne restano, compresa quella letta.

Se un elenco continua, `altri` contiene il valore da passare in `prima` (o in
`dopo`, se si sta andando verso il futuro).

## Licenza

[MIT](LICENSE)
