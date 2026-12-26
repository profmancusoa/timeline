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
  tag: string[]
  allegati: Allegato[]
}

export interface DatiEvento {
  testo: string
  nota?: string
  quando?: string
  tag?: string[]
}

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

type Riga = Omit<Evento, 'tag' | 'allegati'> & { n: number }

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

export function creaEventi(db: DatabaseSync, ora: () => Date) {
  const statoPer = (quando: string): Stato => (new Date(quando) > ora() ? 'aperto' : 'registrato')

  const colonna = (sql: string, n: number) =>
    db.prepare(sql).all(n).map((r) => String(Object.values(r)[0]))

  function completa({ n, ...riga }: Riga): Evento {
    return {
      ...riga,
      tag: colonna('SELECT nome FROM tag WHERE evento = ? ORDER BY nome', n),
      allegati: db
        .prepare('SELECT id, nome, tipo, dimensione FROM allegati WHERE evento = ? ORDER BY rowid')
        .all(n) as unknown as Allegato[],
    }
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

  const crea = (dati: DatiEvento): Evento => transazione(db, () => {
    const id = randomUUID()
    const quando = (dati.quando ? new Date(dati.quando) : ora()).toISOString()
    const { lastInsertRowid } = db
      .prepare('INSERT INTO eventi (id, testo, nota, quando, previsto, stato) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, testoPulito(dati.testo), dati.nota ?? '', quando, quando, statoPer(quando))
    const n = Number(lastInsertRowid)
    scriviTag(n, normalizzaTag(dati.tag ?? []))
    indicizza(n)
    return leggi(id)
  })

  const modifica = (id: string, dati: Partial<DatiEvento>): Evento => transazione(db, () => {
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
  })

  // Restituisce gli id degli allegati, i cui file vanno tolti dal disco.
  const elimina = (id: string): string[] => transazione(db, () => {
    const { n } = riga(id)
    const file = colonna('SELECT id FROM allegati WHERE evento = ?', n)
    db.prepare('DELETE FROM ricerca WHERE rowid = ?').run(n)
    db.prepare('DELETE FROM eventi WHERE n = ?').run(n)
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
  function elenca(f: Filtro): { eventi: Evento[]; altri: string | null } {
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
      if (!query) return { eventi: [], altri: null }
      dove.push('n IN (SELECT rowid FROM ricerca WHERE ricerca MATCH ?)')
      valori.push(query)
    }
    const verso = f.dopo !== undefined ? 'ASC' : 'DESC'
    const righe = db
      .prepare(
        `SELECT * FROM eventi ${dove.length ? `WHERE ${dove.join(' AND ')}` : ''}
         ORDER BY quando ${verso}, id ${verso} LIMIT ?`,
      )
      .all(...valori, f.limite + 1) as unknown as Riga[]
    const pagina = righe.slice(0, f.limite)
    const ultimo = pagina.at(-1)
    return {
      eventi: pagina.map(completa),
      altri: righe.length > f.limite && ultimo ? `${ultimo.quando}_${ultimo.id}` : null,
    }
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
