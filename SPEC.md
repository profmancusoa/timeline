# Timeline: specifica

Stato: bozza del 26 dicembre 2026. Sviluppate: API, web app con le ricorrenze e app Android con gli allarmi (vedi `README.md`). Le scelte fatte durante lo sviluppo sono in `DECISIONI.md`.

Le voci segnate con **(proposta)** sono state suggerite durante la discussione ma non confermate esplicitamente.

## Scopo

Un'app personale che tiene su un'unica linea del tempo:

- **i task da fare**, anche brevi, con un allarme che li ricorda;
- **il registro di ciò che è avvenuto**, da ritrovare in pochi secondi.

Due casi d'uso di riferimento:

1. *Prendere la figlia alla fermata alle 16:30.* L'allarme suona, lo chiudo, non mi serve conservarlo.
2. *Bonifico al dentista.* Lo registro con la ricevuta. Un mese dopo cerco "dentista" e trovo la data.

## Modello

Esiste un solo tipo di elemento, l'**evento**. È la data a determinarne il comportamento:

| Data | Significato | Allarme |
|---|---|---|
| Passata o attuale | Registro | No |
| Futura | Task da fare | Sempre |

Un evento contiene: testo, data e ora, tag, nota, allegati, eventuale ricorrenza, numero di rinvii.

- Un task futuro ha sempre un giorno e un'ora. Non esistono task senza data.
- Un task diventa registro quando viene **chiuso**, non quando scade.
- Il passato è modificabile.

## Inserimento

Una sola riga di testo in fondo alla schermata. Su telefono si apre con il pulsante **+** e si richiude dopo il salvataggio; su computer è sempre visibile.

| Testo scritto | Risultato |
|---|---|
| `pagato dentista 120€ #dentista` | Registro, adesso |
| `ieri cambiato filtro caldaia #casa` | Registro, ieri |
| `domani 16:30 prendere Anna alla fermata` | Task con allarme |
| `ogni martedì 16:30 per 10 volte fisioterapia` | Task ricorrente, 10 occorrenze |

- Prima di salvare, un'anteprima mostra come la riga è stata interpretata. Data, ora e tag si correggono con un tocco.
- Un'ora senza giorno significa oggi, anche se è già passata.
- Un giorno futuro senza ora: l'app chiede l'ora.
- Se la data non viene riconosciuta, l'app non indovina: propone "adesso, registro".
- I tag sono facoltativi. Mentre si scrive vengono suggeriti quelli già usati.
- Gli allegati si aggiungono con un pulsante accanto alla riga.
- Su Android si può condividere un file verso l'app, che apre la riga con l'allegato già inserito.

## Allarme

Quando suona ci sono tre scelte:

- **Conserva:** il task è fatto e resta nello storico.
- **Elimina:** il task sparisce, che sia stato fatto oppure no.
- **Rinvia:** 10 minuti, 30 minuti, stasera, domani, altro orario.

Regole:

- I rinvii sono illimitati. I minuti si contano sempre da adesso.
- "Stasera" significa alle 20:00, "domani" alla stessa ora del task.
- Un task si può chiudere anche prima che suoni: lo si apre e si preme *Conserva* o *Elimina*. L'allarme non suona più.
- Se due allarmi suonano insieme, si vedono uno alla volta, in ordine di orario.
- Non si può zittire un allarme senza scegliere.
- Senza risposta, l'allarme si rinvia da solo di 15 minuti, finché non si sceglie.
- Fascia di silenzio 22:00-7:00, valida solo per i rinvii automatici, che riprendono alle 7:00. Un allarme impostato in quella fascia suona comunque.
- Con *Conserva*, la data registrata è il momento in cui si preme, correggibile a mano. **(proposta)**
- Dopo *Elimina* l'eliminazione è definitiva, salvo un "Annulla" disponibile per qualche secondo. **(proposta)**
- Il numero di rinvii è visibile sul task ("Rinviato 3 volte"). **(proposta)**
- L'allarme vibra e fa lampeggiare lo schermo per 30 secondi, poi suona per altri 15, sempre più forte. In silenzioso non suona. Senza risposta si ferma fino al rinvio automatico.
- Il rinvio automatico non sposta il task: sulla timeline resta "Scaduto" alla sua ora.

## Ricorrenze

- Ogni giorno, oppure ogni settimana nei giorni scelti.
- Si indica sempre **quante volte** ripetere, da 1 a 365, contando ogni occorrenza. Tutte compaiono subito nella timeline e nella ricerca, poi la ricorrenza finisce. Un'occorrenza eliminata non viene recuperata.
- A ogni occorrenza si sceglie se conservare, eliminare o rinviare.
- *Elimina* e *Rinvia* valgono solo per quella occorrenza. Per fermare la serie c'è "Termina ricorrenza". **(proposta)**
- Modificando un'occorrenza, l'app chiede "solo questa volta" o "da qui in avanti". **(proposta)**
- Se un'occorrenza è ancora aperta quando arriva la successiva, la nuova la sostituisce. **(proposta)**

## Timeline

- Verticale, con **il futuro in alto e il passato in basso**.
- Una linea continua con un punto per evento. La fascia "Adesso" separa futuro (sfondo chiaro) e passato (sfondo scuro).
- All'apertura è posizionata su "Adesso".
- I giorni vuoti non compaiono, ma lo spazio tra gli eventi, e tra questi e "Adesso", cresce con il tempo che li separa: sempre più piano e fino a un massimo.
- Si scorre con il dito, o con rotella e touchpad sul computer.
- Quando "Adesso" esce dallo schermo compare un pulsante che ci riporta: freccia in su dal passato, in giù dal futuro.
- Mentre si scorre, il mese resta visibile in alto. Toccandolo si sceglie una data a cui saltare.
- Toccando un evento lo si apre, per vederlo, modificarlo o eliminarlo. Nessun gesto laterale sugli eventi.

## Ricerca

- Cerca insieme nel testo e nei tag.
- Mostra i risultati su una linea del tempo, dal più recente, con la data in evidenza.
- La distanza tra i risultati riflette il tempo trascorso.

## Architettura

- **Server:** Raspberry Pi 4 di casa, raggiungibile da Tailscale e dalla rete di casa. Nulla è esposto su internet.
- **Dati:** database SQLite e una cartella per gli allegati.
- **Linguaggio:** TypeScript ovunque; un po' di Kotlin solo per gli allarmi Android.
- **Programma server:** Node.js con Fastify, in un container Docker sia sul PC sia sul Raspberry.
- **Interfaccia:** Svelte.
- **Web:** una web app servita dal Raspberry in HTTP, da un container separato (nginx) che inoltra le richieste al server.
- **Android:** un'app in Kotlin che mostra la pagina del server e gestisce gli allarmi. L'indirizzo del server si scrive nell'app.
- **Allarmi:** programmati sul telefono, così suonano anche con Raspberry o rete non raggiungibili.
- **Offline:** il telefono conserva i task aperti e le risposte agli allarmi, che consegna appena possibile. La timeline e l'inserimento richiedono la rete.
- **Backup:** non è compito dell'applicazione. Vanno copiati `timeline.db` e `allegati/`, con uno strumento esterno.

Rischio noto: un task creato dal computer deve raggiungere il telefono prima di poter suonare. Android può ritardare la sincronizzazione in background, quindi un allarme a pochi minuti potrebbe saltare. Da valutare una notifica push dal Raspberry, per esempio con ntfy.

## Fasi (proposta)

1. **Registro web:** inserimento, timeline, ricerca, tag, allegati, modifica. Gli allarmi si salvano ma **non suonano**. Prima in locale sul computer, poi sul Raspberry.
2. **App Android:** allarmi, rinvio automatico, uso offline, condivisione dei file verso l'app.
3. **Extra:** Google Calendar in sola lettura.

## Fuori dalla prima versione

- Google Calendar (fase 3)
- Uso da parte di più persone
- iPhone

## Da riprendere più avanti

- App Android: timeline e inserimento senza rete, condivisione di un file verso l'app.
- Accesso con password: per ora no, basta la protezione di Tailscale.
- Ricerca tollerante agli errori di battitura (`denitista` → `dentista`).

## Anteprima grafica

- Immagine: `anteprima.png`
- Online (privata): https://claude.ai/artifact/8s2LVeqDp4oZgyWm7QgaR4
