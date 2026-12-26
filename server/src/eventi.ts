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
  volte: number | null // turni rimasti, questo compreso; null se non è un turno da fare
  tag: string[]
  allegati: Allegato[]
}

export interface DatiEvento {
  testo: string
  nota?: string
  quando?: string
  tag?: string[]
  ripeti?: number[] // giorni della settimana, 1 = lunedì ... 7 = domenica
  volte?: number // quanti turni in tutto, obbligatorio con "ripeti"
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

type Riga = Omit<Evento, 'tag' | 'allegati' | 'ripeti' | 'volte'> & { n: number; turno: string | null }

interface Serie {
  n: number
  testo: string
  nota: string
  tag: string
  giorni: string
  ora: string
  da: string
  fine: string // esclusa
}

const ORA_STASERA = 20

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

// Gli orari della serie dopo il momento indicato. Non finiscono mai: sta a chi li legge fermarsi.
function* turni(s: Pick<Serie, 'giorni' | 'ora'>, dopo: Date): Generator<Date, never> {
  const giorni: number[] = JSON.parse(s.giorni)
  const [ore = 0, minuti = 0] = s.ora.split(':').map(Number)
  for (let i = 0; ; i++) {
    const turno = new Date(dopo.getFullYear(), dopo.getMonth(), dopo.getDate() + i, ore, minuti)
    if (turno > dopo && giorni.includes(turno.getDay() || 7)) yield turno
  }
}

export function creaEventi(db: DatabaseSync, ora: () => Date) {
  const statoPer = (quando: string): Stato => (new Date(quando) > ora() ? 'aperto' : 'registrato')

  const colonna = (sql: string, n: number) =>
    db.prepare(sql).all(n).map((r) => String(Object.values(r)[0]))

  function completa({ n, turno, ...riga }: Riga): Evento {
    return {
      ...riga,
      ripeti: riga.serie === null ? null : JSON.parse(serie(riga.serie).giorni),
      volte: volteRimaste({ ...riga, turno }),
      tag: colonna('SELECT nome FROM tag WHERE evento = ? ORDER BY nome', n),
      allegati: db
        .prepare('SELECT id, nome, tipo, dimensione FROM allegati WHERE evento = ? ORDER BY rowid')
        .all(n) as unknown as Allegato[],
    }
  }

  const serie = (n: number) => db.prepare('SELECT * FROM serie WHERE n = ?').get(n) as unknown as Serie

  function volteRimaste(r: Pick<Riga, 'serie' | 'turno' | 'stato'>): number | null {
    if (r.serie === null || r.turno === null || r.stato !== 'aperto') return null
    const s = serie(r.serie)
    const fine = new Date(s.fine)
    let volte = 0
    for (const turno of turni(s, new Date(new Date(r.turno).getTime() - 1))) {
      if (turno >= fine) break
      volte++
    }
    return volte
  }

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

  // Crea la serie con tutti i suoi turni e restituisce il primo.
  function creaSerie(
    dati: { testo: string; nota: string; tag: string[]; giorni: number[]; volte: number },
    orario: Date,
    da: Date,
  ): Riga {
    const due = (n: number) => String(n).padStart(2, '0')
    const giorni = JSON.stringify([...new Set(dati.giorni)].sort())
    const ora = `${due(orario.getHours())}:${due(orario.getMinutes())}`
    const orari = turni({ giorni, ora }, da).take(dati.volte).toArray()
    const fine = new Date(orari.at(-1)!.getTime() + 1)
    const { lastInsertRowid } = db
      .prepare('INSERT INTO serie (testo, nota, tag, giorni, ora, da, fine) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(dati.testo, dati.nota, JSON.stringify(dati.tag), giorni, ora, da.toISOString(), fine.toISOString())
    const [primo] = orari.map((turno) =>
      inserisci(dati.testo, dati.nota, dati.tag, turno.toISOString(), Number(lastInsertRowid)),
    )
    return riga(primo!)
  }

  // Toglie gli eventi rimasti aperti quando è già arrivato il successivo. Quelli con allegati restano, per non perdere file.
  function togliSuperati() {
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
      if (!dati.volte) throw new Errore(400, 'Manca il numero di volte')
      const inizio = new Date(quando.getTime() - 1)
      const da = inizio > ora() ? inizio : ora()
      const { ripeti: giorni, volte } = dati
      return leggi(creaSerie({ testo, nota: dati.nota ?? '', tag, giorni, volte }, quando, da).id)
    }
    if (dati.volte) throw new Errore(400, 'Il numero di volte vale solo per una ricorrenza')
    return leggi(inserisci(testo, dati.nota ?? '', tag, quando.toISOString()))
  })

  // Sostituisce questo evento e i seguenti con una nuova serie.
  function modificaSuccessive(r: Riga, dati: Partial<DatiEvento>): Evento {
    const giorni = dati.ripeti ?? (r.serie === null ? [] : JSON.parse(serie(r.serie).giorni))
    const vecchia = completa(r)
    // Va letto prima di interrompere la serie, che ne cambia la fine.
    const volte = dati.volte ?? vecchia.volte
    interrompi(r)
    if (!giorni.length) {
      if (dati.volte) throw new Errore(400, 'Il numero di volte vale solo per una ricorrenza')
      stacca(r.n)
      return modificaUno(r.id, dati)
    }
    if (!volte) throw new Errore(400, 'Manca il numero di volte')
    const orario = new Date(dati.quando ?? r.previsto)
    const inizio = new Date(r.turno ?? orario)
    inizio.setHours(0, 0, 0, 0)
    const primo = creaSerie(
      {
        testo: testoPulito(dati.testo ?? r.testo),
        nota: dati.nota ?? r.nota,
        tag: normalizzaTag(dati.tag ?? vecchia.tag),
        giorni,
        volte,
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
      if (dati.ripeti || dati.volte) throw new Errore(400, 'La ricorrenza si cambia solo da qui in avanti')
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
    let quando = new Date(adesso)
    if ('minuti' in rinvio) {
      quando = new Date(adesso.getTime() + rinvio.minuti * 60_000)
    } else if ('quando' in rinvio) {
      quando = new Date(rinvio.quando)
    } else if (rinvio.a === 'stasera') {
      quando.setHours(ORA_STASERA, 0, 0, 0)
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
  const elenca = (f: Filtro): { eventi: Evento[]; altri: string | null } => transazione(db, () => {
    togliSuperati()
    const righe = cercaRighe(f)
    const pagina = righe.slice(0, f.limite)
    const ultimo = pagina.at(-1)
    return {
      eventi: pagina.map(completa),
      altri: righe.length > f.limite && ultimo ? `${ultimo.quando}_${ultimo.id}` : null,
    }
  })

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
