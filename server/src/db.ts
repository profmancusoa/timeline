import { DatabaseSync } from 'node:sqlite'

// Ogni voce porta il database alla versione successiva. Non modificare quelle
// già usate: aggiungerne una in fondo.
const MIGRAZIONI = [
  `
  CREATE TABLE eventi (
    n          INTEGER PRIMARY KEY,
    id         TEXT NOT NULL UNIQUE,
    testo      TEXT NOT NULL,
    nota       TEXT NOT NULL DEFAULT '',
    quando     TEXT NOT NULL,              -- UTC ISO 8601, ordinabile come testo
    previsto   TEXT NOT NULL,              -- come "quando", ma prima dei rinvii
    stato      TEXT NOT NULL CHECK (stato IN ('aperto', 'registrato')),
    rinvii     INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX eventi_quando ON eventi (quando, id);

  CREATE TABLE tag (
    evento INTEGER NOT NULL REFERENCES eventi (n) ON DELETE CASCADE,
    nome   TEXT NOT NULL,
    PRIMARY KEY (evento, nome)
  ) WITHOUT ROWID;
  CREATE INDEX tag_nome ON tag (nome);

  CREATE TABLE allegati (
    id         TEXT PRIMARY KEY,
    evento     INTEGER NOT NULL REFERENCES eventi (n) ON DELETE CASCADE,
    nome       TEXT NOT NULL,
    tipo       TEXT NOT NULL,
    dimensione INTEGER NOT NULL
  );
  CREATE INDEX allegati_evento ON allegati (evento);

  -- rowid = eventi.n
  CREATE VIRTUAL TABLE ricerca USING fts5 (
    testo, nota, tag, tokenize = "unicode61 remove_diacritics 2"
  );
  `,
]

export function transazione<T>(db: DatabaseSync, azione: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const risultato = azione()
    db.exec('COMMIT')
    return risultato
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw e
  }
}

export function apriDb(percorso: string): DatabaseSync {
  const db = new DatabaseSync(percorso)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON')
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = user_version; v < MIGRAZIONI.length; v++) {
    transazione(db, () => db.exec(`${MIGRAZIONI[v]}; PRAGMA user_version = ${v + 1}`))
  }
  return db
}
