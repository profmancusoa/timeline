import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { transazione } from './db.ts'

export type Stato = 'aperto' | 'registrato'

export interface Allegato {
  id: string
  nome: string
  tipo: string
  dimensione: number
}

export interface Evento {
  id: string
  testo: string
  nota: string
  quando: string
  previsto: string
  stato: Stato
  rinvii: number
  serie: number | null
  ripeti: number[] | null
  tag: string[]
  allegati: Allegato[]
}

export interface DatiEvento {
  testo: string
  nota?: string
  quando?: string
  tag?: string[]
  ripeti?: number[] // giorni della settimana, 1 = lunedì ... 7 = domenica
}

// "successive" = questo evento e tutti i seguenti della serie
export type Ambito = 'questa' | 'successive'

export interface Filtro {
  prima?: string
  dopo?: string
  cerca?: string
  stato?: Stato
  limite: number
}

export type Rinvio = { minuti: number } | { a: 'stasera' | 'domani' } | { quando: string }

export class Errore extends Error {
  statusCode: number
  constructor(statusCode: number, messaggio: string) {
    super(messaggio)
    this.statusCode = statusCode
  }
}

type Riga = Omit<Evento, 'tag' | 'allegati' | 'ripeti'> & { n: number; turno: string | null }

interface Serie {
  n: number
  testo: string
  nota: string
  tag: string
  giorni: string
  ora: string
  da: string
  generata: string
  fine: string | null
}

const ORA_STASERA = 20
const GIORNO = 86_400_000
const GENERA_SUBITO = 90 * GIORNO
const GENERA_AL_MASSIMO = 5 * 365 * GIORNO

function normalizzaTag(tag: string[]): string[] {
  const puliti = tag.map((t) => t.trim().replace(/^#/, '').toLowerCase())
  for (const t of puliti) {
    if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(t)) throw new Errore(400, `Tag non valido: "${t}"`)
  }
  return [...new Set(puliti)].sort()
}

function testoPulito(testo: string): string {
  const t = testo.trim()
  if (!t) throw new Errore(400, 'Il testo non può essere vuoto')
  return t
}

// Trasforma ciò che scrive l'utente in una query FTS5: tutte le parole devono
// esserci, anche solo come inizio di parola. "#casa" cerca solo nei tag.
function queryRicerca(cerca: string): string | null {
  const termini = cerca
    .split(/\s+/)
    .filter((t) => /[\p{L}\p{N}]/u.test(t))
    .map((t) => {
      const parola = `"${t.replace(/^#/, '').replaceAll('"', '""')}"*`
      return t.startsWith('#') ? `tag : ${parola}` : parola
    })
  return termini.length ? termini.join(' AND ') : null
}

// Un cursore è una data, oppure "data_id" per riprendere da un evento preciso
// anche quando più eventi hanno la stessa data.
function leggiCursore(cursore: string): [string, string] {
  const [data = '', id = ''] = cursore.split('_')
  const d = new Date(data)
  if (Number.isNaN(d.getTime())) throw new Errore(400, `Cursore non valido: "${cursore}"`)
  return [d.toISOString(), id]
}

export function creaEventi(db: DatabaseSync, ora: () => Date) {
  const statoPer = (quando: string): Stato => (new Date(quando) > ora() ? 'aperto' : 'registrato')

  const colonna = (sql: string, n: number) =>
    db.prepare(sql).all(n).map((r) => String(Object.values(r)[0]))

  function completa({ n, turno: _, ...riga }: Riga): Evento {
    return {
      ...riga,
      ripeti: riga.serie === null ? null : JSON.parse(serie(riga.serie).giorni),
      tag: colonna('SELECT nome FROM tag WHERE evento = ? ORDER BY nome', n),
      allegati: db
        .prepare('SELECT id, nome, tipo, dimensione FROM allegati WHERE evento = ? ORDER BY rowid')
        .all(n) as unknown as Allegato[],
    }
  }

  const serie = (n: number) => db.prepare('SELECT * FROM serie WHERE n = ?').get(n) as unknown as Serie

  function riga(id: string): Riga {
    const r = db.prepare('SELECT * FROM eventi WHERE id = ?').get(id) as unknown as Riga | undefined
    if (!r) throw new Errore(404, 'Evento non trovato')
    return r
  }

  function rigaAperta(id: string): Riga {
    const r = riga(id)
    if (r.stato !== 'aperto') throw new Errore(409, 'Il task è già stato chiuso')
    return r
  }

  function scriviTag(n: number, tag: string[]) {
    db.prepare('DELETE FROM tag WHERE evento = ?').run(n)
    const inserisci = db.prepare('INSERT INTO tag (evento, nome) VALUES (?, ?)')
    for (const t of tag) inserisci.run(n, t)
  }

  function indicizza(n: number) {
    db.prepare('DELETE FROM ricerca WHERE rowid = ?').run(n)
    db.prepare(
      `INSERT INTO ricerca (rowid, testo, nota, tag)
       SELECT n, testo, nota, (SELECT coalesce(group_concat(nome, ' '), '') FROM tag WHERE evento = n)
       FROM eventi WHERE n = ?`,
    ).run(n)
  }

  const leggi = (id: string) => completa(riga(id))

  function inserisci(testo: string, nota: string, tag: string[], quando: string, turnoDi?: number): string {
    const id = randomUUID()
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO eventi (id, testo, nota, quando, previsto, stato, serie, turno)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id, testo, nota, quando, quando,
        turnoDi === undefined ? statoPer(quando) : 'aperto',
        turnoDi ?? null,
        turnoDi === undefined ? null : quando,
      )
    const n = Number(lastInsertRowid)
    scriviTag(n, tag)
    indicizza(n)
    return id
  }

  // Aggiunge gli eventi della serie fino alla data indicata. Riprende sempre da
  // dove era arrivata, quindi un evento eliminato non ricompare.
  function genera(s: Serie, fino: Date) {
    const generata = new Date(s.generata)
    if (fino <= generata) return
    const giorni: number[] = JSON.parse(s.giorni)
    const tag: string[] = JSON.parse(s.tag)
    const [ore = 0, minuti = 0] = s.ora.split(':').map(Number)
    const fine = s.fine ? new Date(s.fine) : null
    const g = generata
    for (let i = 0; ; i++) {
      const turno = new Date(g.getFullYear(), g.getMonth(), g.getDate() + i, ore, minuti)
      if (turno > fino || (fine && turno >= fine)) break
      if (turno <= generata || !giorni.includes(turno.getDay() || 7)) continue
      inserisci(s.testo, s.nota, tag, turno.toISOString(), s.n)
    }
    db.prepare('UPDATE serie SET generata = ? WHERE n = ?').run(fino.toISOString(), s.n)
  }

  const traMillisecondi = (ms: number) => new Date(ora().getTime() + ms)

  function creaSerie(dati: { testo: string; nota: string; tag: string[]; giorni: number[] }, orario: Date, da: Date) {
    const due = (n: number) => String(n).padStart(2, '0')
    const { lastInsertRowid } = db
      .prepare('INSERT INTO serie (testo, nota, tag, giorni, ora, da, generata) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(
        dati.testo, dati.nota, JSON.stringify(dati.tag),
        JSON.stringify([...new Set(dati.giorni)].sort()),
        `${due(orario.getHours())}:${due(orario.getMinutes())}`,
        da.toISOString(), da.toISOString(),
      )
    const n = Number(lastInsertRowid)
    // Almeno una settimana dopo l'inizio, così il primo evento esiste sempre.
    genera(serie(n), new Date(Math.max(traMillisecondi(GENERA_SUBITO).getTime(), da.getTime() + 8 * GIORNO)))
    return db.prepare('SELECT * FROM eventi WHERE serie = ? ORDER BY turno LIMIT 1').get(n) as unknown as Riga
  }

  // Estende le serie attive e toglie gli eventi rimasti aperti quando è già
  // arrivato il successivo. Quelli con allegati restano, per non perdere file.
  function aggiornaSerie(fino: Date) {
    const daEstendere = db
      .prepare('SELECT * FROM serie WHERE generata < ? AND (fine IS NULL OR generata < fine)')
      .all(fino.toISOString()) as unknown as Serie[]
    for (const s of daEstendere) genera(s, fino)

    const adesso = ora().toISOString()
    const superati = db
      .prepare(
        `SELECT id FROM eventi e WHERE serie IS NOT NULL AND stato = 'aperto' AND quando <= ?
         AND EXISTS (SELECT 1 FROM eventi d WHERE d.serie = e.serie AND d.turno > e.turno AND d.turno <= ?)
         AND NOT EXISTS (SELECT 1 FROM allegati WHERE evento = e.n)`,
      )
      .all(adesso, adesso)
    for (const { id } of superati) togli(riga(String(id)).n)
  }

  function togli(n: number) {
    db.prepare('DELETE FROM ricerca WHERE rowid = ?').run(n)
    db.prepare('DELETE FROM eventi WHERE n = ?').run(n)
  }

  // Ferma la serie prima di questo evento e toglie i successivi ancora aperti.
  // Quelli con allegati restano come task singoli.
  function interrompi(r: Riga) {
    if (r.serie === null) return
    db.prepare('UPDATE serie SET fine = ? WHERE n = ?').run(r.turno, r.serie)
    const seguenti = db
      .prepare(
        `SELECT n, EXISTS (SELECT 1 FROM allegati WHERE evento = e.n) AS allegati
         FROM eventi e WHERE serie = ? AND turno > ? AND stato = 'aperto'`,
      )
      .all(r.serie, r.turno) as { n: number; allegati: number }[]
    for (const s of seguenti) {
      if (s.allegati) stacca(s.n)
      else togli(s.n)
    }
  }

  const stacca = (n: number) => db.prepare('UPDATE eventi SET serie = NULL, turno = NULL WHERE n = ?').run(n)

  const crea = (dati: DatiEvento): Evento => transazione(db, () => {
    const testo = testoPulito(dati.testo)
    const tag = normalizzaTag(dati.tag ?? [])
    const quando = dati.quando ? new Date(dati.quando) : ora()
    if (dati.ripeti?.length) {
      if (!dati.quando) throw new Errore(400, "Una ricorrenza ha bisogno dell'ora")
      if (quando > traMillisecondi(GENERA_AL_MASSIMO)) throw new Errore(400, 'La data è troppo lontana')
      const inizio = new Date(quando.getTime() - 1)
      const da = inizio > ora() ? inizio : ora()
      return leggi(creaSerie({ testo, nota: dati.nota ?? '', tag, giorni: dati.ripeti }, quando, da).id)
    }
    return leggi(inserisci(testo, dati.nota ?? '', tag, quando.toISOString()))
  })

  // Sostituisce questo evento e i seguenti con una nuova serie.
  function modificaSuccessive(r: Riga, dati: Partial<DatiEvento>): Evento {
    const giorni = dati.ripeti ?? (r.serie === null ? [] : JSON.parse(serie(r.serie).giorni))
    const vecchia = completa(r)
    interrompi(r)
    if (!giorni.length) {
      stacca(r.n)
      return modificaUno(r.id, dati)
    }
    const orario = new Date(dati.quando ?? r.previsto)
    const inizio = new Date(r.turno ?? orario)
    inizio.setHours(0, 0, 0, 0)
    const primo = creaSerie(
      {
        testo: testoPulito(dati.testo ?? r.testo),
        nota: dati.nota ?? r.nota,
        tag: normalizzaTag(dati.tag ?? vecchia.tag),
        giorni,
      },
      orario,
      new Date(inizio.getTime() - 1),
    )
    db.prepare('UPDATE allegati SET evento = ? WHERE evento = ?').run(primo.n, r.n)
    togli(r.n)
    return leggi(primo.id)
  }

  const modifica = (id: string, dati: Partial<DatiEvento>, ambito: Ambito = 'questa'): Evento =>
    transazione(db, () => {
      if (ambito === 'successive') return modificaSuccessive(rigaAperta(id), dati)
      if (dati.ripeti) throw new Errore(400, 'La ricorrenza si cambia solo da qui in avanti')
      return modificaUno(id, dati)
    })

  function modificaUno(id: string, dati: Partial<DatiEvento>): Evento {
    const r = riga(id)
    if (dati.testo !== undefined) {
      db.prepare('UPDATE eventi SET testo = ? WHERE n = ?').run(testoPulito(dati.testo), r.n)
    }
    if (dati.nota !== undefined) db.prepare('UPDATE eventi SET nota = ? WHERE n = ?').run(dati.nota, r.n)
    if (dati.quando !== undefined) {
      const quando = new Date(dati.quando).toISOString()
      // Una data invariata non deve chiudere un task scaduto né azzerare i rinvii.
      if (quando !== r.quando) {
        db.prepare('UPDATE eventi SET quando = ?, previsto = ?, stato = ?, rinvii = 0 WHERE n = ?').run(
          quando,
          quando,
          statoPer(quando),
          r.n,
        )
      }
    }
    if (dati.tag !== undefined) scriviTag(r.n, normalizzaTag(dati.tag))
    indicizza(r.n)
    return leggi(id)
  }

  // Restituisce gli id degli allegati, i cui file vanno tolti dal disco.
  const elimina = (id: string, ambito: Ambito = 'questa'): string[] => transazione(db, () => {
    const r = riga(id)
    const { n } = r
    if (ambito === 'successive') interrompi(rigaAperta(id))
    const file = colonna('SELECT id FROM allegati WHERE evento = ?', n)
    togli(n)
    return file
  })

  function conserva(id: string): Evento {
    const { n } = rigaAperta(id)
    db.prepare("UPDATE eventi SET stato = 'registrato', quando = ? WHERE n = ?").run(ora().toISOString(), n)
    return leggi(id)
  }

  function rinvia(id: string, rinvio: Rinvio): Evento {
    const r = rigaAperta(id)
    const adesso = ora()
    // Un task non ancora scaduto si sposta in avanti dalla sua ora, non da adesso.
    const partenza = new Date(Math.max(adesso.getTime(), new Date(r.quando).getTime()))
    let quando = new Date(adesso)
    if ('minuti' in rinvio) {
      quando = new Date(partenza.getTime() + rinvio.minuti * 60_000)
    } else if ('quando' in rinvio) {
      quando = new Date(rinvio.quando)
    } else if (rinvio.a === 'stasera') {
      quando.setHours(ORA_STASERA, 0, 0, 0)
      if (quando <= partenza) throw new Errore(409, 'Stasera è prima dell\'ora attuale del task')
    } else {
      const previsto = new Date(r.previsto)
      quando.setDate(quando.getDate() + 1)
      quando.setHours(previsto.getHours(), previsto.getMinutes(), 0, 0)
    }
    if (quando <= adesso) throw new Errore(409, "L'orario scelto è già passato")
    db.prepare('UPDATE eventi SET quando = ?, rinvii = rinvii + 1 WHERE n = ?').run(quando.toISOString(), r.n)
    return leggi(id)
  }

  // Dal più recente al più vecchio; con "dopo", dal più vicino al più lontano.
  // Verso il futuro le serie vanno generate almeno fino all'ultimo evento della
  // pagina, altrimenti la pagina salterebbe quelli non ancora creati.
  const elenca = (f: Filtro): { eventi: Evento[]; altri: string | null } => transazione(db, () => {
    const massimo = traMillisecondi(GENERA_AL_MASSIMO)
    let fino = traMillisecondi(GENERA_SUBITO)
    if (f.dopo !== undefined) {
      const dopo = new Date(leggiCursore(f.dopo)[0]).getTime() + GENERA_SUBITO
      fino = new Date(Math.min(massimo.getTime(), Math.max(fino.getTime(), dopo)))
    }
    aggiornaSerie(fino)
    let righe = cercaRighe(f)
    while (f.dopo !== undefined && fino < massimo && serieAttive()) {
      if (righe.length > f.limite && new Date(righe.at(-1)!.quando) <= fino) break
      fino = new Date(Math.min(massimo.getTime(), fino.getTime() + 4 * GENERA_SUBITO))
      aggiornaSerie(fino)
      righe = cercaRighe(f)
    }
    const pagina = righe.slice(0, f.limite)
    const ultimo = pagina.at(-1)
    return {
      eventi: pagina.map(completa),
      altri: righe.length > f.limite && ultimo ? `${ultimo.quando}_${ultimo.id}` : null,
    }
  })

  const serieAttive = () => db.prepare('SELECT 1 FROM serie WHERE fine IS NULL LIMIT 1').get() !== undefined

  // Una riga in più del limite, per sapere se ce ne sono altre.
  function cercaRighe(f: Filtro): Riga[] {
    const dove: string[] = []
    const valori: SQLInputValue[] = []
    if (f.prima !== undefined) {
      dove.push('(quando, id) < (?, ?)')
      valori.push(...leggiCursore(f.prima))
    }
    if (f.dopo !== undefined) {
      dove.push('(quando, id) > (?, ?)')
      valori.push(...leggiCursore(f.dopo))
    }
    if (f.stato) {
      dove.push('stato = ?')
      valori.push(f.stato)
    }
    if (f.cerca !== undefined) {
      const query = queryRicerca(f.cerca)
      if (!query) return []
      dove.push('n IN (SELECT rowid FROM ricerca WHERE ricerca MATCH ?)')
      valori.push(query)
      // Di una serie basta il prossimo evento, altrimenti riempirebbe i risultati.
      dove.push(`(serie IS NULL OR stato = 'registrato' OR NOT EXISTS (
        SELECT 1 FROM eventi p WHERE p.serie = eventi.serie AND p.stato = 'aperto'
        AND (p.quando, p.id) < (eventi.quando, eventi.id)))`)
    }
    const verso = f.dopo !== undefined ? 'ASC' : 'DESC'
    return db
      .prepare(
        `SELECT * FROM eventi ${dove.length ? `WHERE ${dove.join(' AND ')}` : ''}
         ORDER BY quando ${verso}, id ${verso} LIMIT ?`,
      )
      .all(...valori, f.limite + 1) as unknown as Riga[]
  }

  function elencaTag(inizia: string): { nome: string; usi: number }[] {
    const inizio = inizia.replace(/^#/, '').toLowerCase()
    return db
      .prepare(
        `SELECT nome, count(*) AS usi FROM tag WHERE substr(nome, 1, length(?)) = ?
         GROUP BY nome ORDER BY usi DESC, nome`,
      )
      .all(inizio, inizio) as unknown as { nome: string; usi: number }[]
  }

  function aggiungiAllegato(evento: string, a: Allegato) {
    db.prepare('INSERT INTO allegati (id, evento, nome, tipo, dimensione) VALUES (?, ?, ?, ?, ?)').run(
      a.id,
      riga(evento).n,
      a.nome,
      a.tipo,
      a.dimensione,
    )
  }

  function allegato(id: string): Allegato {
    const a = db.prepare('SELECT id, nome, tipo, dimensione FROM allegati WHERE id = ?').get(id)
    if (!a) throw new Errore(404, 'Allegato non trovato')
    return a as unknown as Allegato
  }

  function eliminaAllegato(id: string) {
    db.prepare('DELETE FROM allegati WHERE id = ?').run(allegato(id).id)
  }

  return {
    leggi, crea, modifica, elimina, conserva, rinvia, elenca, elencaTag,
    aggiungiAllegato, allegato, eliminaAllegato,
  }
}
