# Decisioni

Prese il 26 dicembre 2026 sviluppando la web app completa in assenza
dell'utente. Per ognuna: la scelta fatta e l'alternativa scartata.
Riviste con l'utente lo stesso giorno: la colonna Esito riporta la sua risposta.

## Principali

| # | Questione | Scelta | Alternativa | Esito |
|---|---|---|---|---|
| 1 | Allarmi nella pagina web | Non suonano: un task scaduto resta sopra "Adesso" con scritto "Scaduto" | Suono o avviso quando la pagina è aperta | confermata |
| 2 | Rinvio automatico di 30 minuti e silenzio notturno | Rimandati all'app Android: senza un allarme che suona, il task si sposterebbe da solo senza avvisare | Farli fare al server | confermata |
| 3 | Turno ricorrente rimasto aperto | All'arrivo del successivo viene **eliminato**, senza passare dal registro. Se ha allegati resta | Tenerli tutti finché non si chiudono | confermata |
| 4 | Backup | Una copia al giorno in `backup/`, le ultime 30. È **sullo stesso disco**: protegge dagli errori, non da un guasto | Copia su un altro dispositivo, da decidere con il Raspberry | **rettificata:** nessun backup, non è compito dell'applicazione |

## Riga di inserimento

| # | Questione | Scelta | Alternativa | Esito |
|---|---|---|---|---|
| 5 | Campi data e ora | Restano visibili e si compilano da soli mentre si scrive; toccandoli si corregge | Nasconderli e mostrarli solo toccando l'anteprima | confermata |
| 6 | Dove si cercano data e ora | Solo all'inizio e alla fine del testo, e non dopo parole come "per", "del", "entro" ("regalo per domani") | Ovunque nel testo | confermata |
| 7 | Testo scambiato per una data | Pulsante "Non è una data" | Nessun rimedio oltre a riscrivere | confermata |
| 8 | Giorno passato senza ora ("ieri …") | Ore 12:00 | L'ora attuale, o chiederla | confermata |
| 9 | Nome di un giorno ("martedì") | Il prossimo; "martedì scorso" per il passato | Il più vicino | confermata |
| 10 | Data senza anno ("5/1") | La più vicina a oggi, passata o futura | Sempre l'anno in corso | confermata |
| 11 | Mentre si modifica un evento | Il testo non viene interpretato: data e ora si cambiano nei campi | Interpretarlo anche lì | confermata |

## Task e ricorrenze

| # | Questione | Scelta | Alternativa | Esito |
|---|---|---|---|---|
| 12 | Quando si può rinviare | Solo i task di oggi o scaduti; per gli altri c'è Modifica | Sempre | confermata |
| 13 | Rinvio di un task non ancora scaduto | I minuti partono dalla sua ora, non da adesso | Da adesso | **rettificata:** i minuti partono da adesso |
| 14 | "Da qui in avanti" | Sostituisce tutti i turni seguenti, anche quelli modificati uno a uno | Conservare le singole modifiche | confermata |
| 15 | Fin dove si vedono le ricorrenze | 5 anni avanti | Senza limite | **rettificata:** 3 mesi, poi sostituiti da un numero di volte obbligatorio |
| 16 | Ricorrenze nella ricerca | Solo il prossimo turno, più quelli già registrati | Tutti i turni futuri | **rettificata:** tutti i turni |

## Aspetto e uso

| # | Questione | Scelta | Alternativa | Esito |
|---|---|---|---|---|
| 17 | Dettaglio di un evento | Su telefono si apre sotto l'evento, su computer nel pannello a destra | Pannello o pagina a parte ovunque | confermata |
| 18 | Mese in alto | Sempre visibile, anche su "Adesso", così si può saltare a una data da subito | Solo mentre si scorre | confermata |
| 19 | Distanze nella ricerca | Proporzionali al tempo, ma con un massimo | Sempre proporzionali | confermata |
| 20 | Annulla | 5 secondi anche per allegati e fine di una ricorrenza | Solo per gli eventi | confermata |

## Rimasto fuori

Come da `SPEC.md`: allarmi, uso offline e condivisione di file verso l'app
(app Android), Google Calendar, password. Non è stata preparata nemmeno
l'installazione sul Raspberry.
