import { copyFile, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { backup, type DatabaseSync } from 'node:sqlite'
import type { FastifyInstance } from 'fastify'

const COPIE = 30
const ORA = 3_600_000
const NOME = /^timeline-\d{4}-\d{2}-\d{2}\.db$/

// Una copia del database al giorno, le ultime 30. Gli allegati non cambiano mai,
// quindi si copiano solo quelli nuovi e non si cancellano.
export async function faiBackup(db: DatabaseSync, allegati: string, destinazione: string, adesso: Date) {
  await mkdir(join(destinazione, 'allegati'), { recursive: true })
  const giorno = adesso.toLocaleDateString('sv') // AAAA-MM-GG
  const file = `timeline-${giorno}.db`
  if ((await readdir(destinazione)).includes(file)) return

  const copiati = new Set(await readdir(join(destinazione, 'allegati')))
  for (const nome of await readdir(allegati)) {
    if (!copiati.has(nome)) await copia(join(allegati, nome), join(destinazione, 'allegati', nome))
  }
  // Il nome definitivo arriva solo a copia finita: un file a metà non inganna.
  const provvisorio = join(destinazione, `${file}.parziale`)
  await rm(provvisorio, { force: true })
  await backup(db, provvisorio)
  await rename(provvisorio, join(destinazione, file))

  const vecchi = (await readdir(destinazione)).filter((n) => NOME.test(n)).sort().slice(0, -COPIE)
  for (const nome of vecchi) await rm(join(destinazione, nome))
}

async function copia(da: string, a: string) {
  await copyFile(da, `${a}.parziale`)
  await rename(`${a}.parziale`, a)
}

export function avviaBackup(
  app: FastifyInstance,
  db: DatabaseSync,
  allegati: string,
  destinazione: string,
  ora: () => Date,
) {
  let inCorso = Promise.resolve()
  const prova = () => {
    inCorso = inCorso
      .then(() => faiBackup(db, allegati, destinazione, ora()))
      .catch((e) => app.log.error(e, 'Backup non riuscito'))
  }
  const timer = setInterval(prova, ORA)
  app.addHook('onReady', async () => prova())
  app.addHook('preClose', async () => {
    clearInterval(timer)
    await inCorso
  })
}
