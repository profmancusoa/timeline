import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, mkdirSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import multipart from '@fastify/multipart'
import Fastify, { type FastifyError } from 'fastify'
import { avviaBackup } from './backup.ts'
import { apriDb } from './db.ts'
import { creaEventi, Errore, type Ambito, type DatiEvento, type Filtro, type Rinvio } from './eventi.ts'

export interface Opzioni {
  dati: string
  backup?: string // se manca, nessun backup
  ora?: () => Date
  log?: boolean
  maxAllegato?: number
}

const data = { type: 'string', format: 'date-time' }
const campi = {
  testo: { type: 'string', minLength: 1, maxLength: 1000 },
  nota: { type: 'string', maxLength: 20_000 },
  quando: data,
  tag: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 50 } },
  ripeti: { type: 'array', maxItems: 7, items: { type: 'integer', minimum: 1, maximum: 7 } },
}
const ambito = { enum: ['questa', 'successive'] }
const corpo = (properties: object, altro: object = {}) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...altro,
})

// Solo questi tipi si aprono nel browser; gli altri vengono scaricati, così un
// file HTML allegato non può eseguire codice nella pagina dell'app.
const APRIBILI = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'])

type ConId = { Params: { id: string } }

export async function creaApp({ dati, backup: cartellaBackup, ora = () => new Date(), log = false, maxAllegato = 25 * 1024 * 1024 }: Opzioni) {
  const cartella = join(dati, 'allegati')
  mkdirSync(cartella, { recursive: true })
  const db = apriDb(join(dati, 'timeline.db'))
  const eventi = creaEventi(db, ora)
  const suDisco = (id: string) => join(cartella, id)

  const app = Fastify({
    logger: log,
    // I campi sconosciuti danno errore invece di essere scartati in silenzio.
    ajv: { customOptions: { removeAdditional: false } },
  })
  app.addHook('onClose', async () => void db.close())
  if (cartellaBackup) avviaBackup(app, db, cartella, cartellaBackup, ora)
  await app.register(multipart, { limits: { fileSize: maxAllegato, files: 1 } })

  app.setErrorHandler((errore: FastifyError, req, reply) => {
    const codice = errore.statusCode ?? 500
    if (codice >= 500) req.log.error(errore)
    return reply.code(codice).send({ errore: codice >= 500 ? 'Errore interno' : errore.message })
  })
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ errore: 'Percorso non trovato' }))

  app.get('/api/salute', async () => ({ ok: true }))

  app.get<{ Querystring: Filtro }>(
    '/api/eventi',
    {
      schema: {
        querystring: corpo({
          prima: { type: 'string' },
          dopo: { type: 'string' },
          cerca: { type: 'string', maxLength: 200 },
          stato: { enum: ['aperto', 'registrato'] },
          limite: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
        }),
      },
    },
    async (req) => eventi.elenca(req.query),
  )

  app.post<{ Body: DatiEvento }>(
    '/api/eventi',
    { schema: { body: corpo(campi, { required: ['testo'] }) } },
    async (req, reply) => reply.code(201).send(eventi.crea(req.body)),
  )

  app.get<ConId>('/api/eventi/:id', async (req) => eventi.leggi(req.params.id))

  app.patch<ConId & { Body: Partial<DatiEvento> & { ambito?: Ambito } }>(
    '/api/eventi/:id',
    { schema: { body: corpo({ ...campi, ambito }, { minProperties: 1 }) } },
    async (req) => {
      const { ambito, ...dati } = req.body
      return eventi.modifica(req.params.id, dati, ambito)
    },
  )

  app.delete<ConId & { Querystring: { ambito?: Ambito } }>(
    '/api/eventi/:id',
    { schema: { querystring: corpo({ ambito }) } },
    async (req, reply) => {
      for (const file of eventi.elimina(req.params.id, req.query.ambito)) await rm(suDisco(file), { force: true })
      return reply.code(204).send()
    },
  )

  app.post<ConId>('/api/eventi/:id/conserva', async (req) => eventi.conserva(req.params.id))

  app.post<ConId & { Body: Rinvio }>(
    '/api/eventi/:id/rinvia',
    {
      schema: {
        body: corpo(
          {
            minuti: { type: 'integer', minimum: 1, maximum: 60 * 24 * 365 },
            a: { enum: ['stasera', 'domani'] },
            quando: data,
          },
          { minProperties: 1, maxProperties: 1 },
        ),
      },
    },
    async (req) => eventi.rinvia(req.params.id, req.body),
  )

  app.get<{ Querystring: { inizia: string } }>(
    '/api/tag',
    { schema: { querystring: corpo({ inizia: { type: 'string', default: '' } }) } },
    async (req) => eventi.elencaTag(req.query.inizia),
  )

  app.post<ConId>('/api/eventi/:id/allegati', async (req, reply) => {
    eventi.leggi(req.params.id) // 404 prima di ricevere il file
    const file = await req.file()
    if (!file) throw new Errore(400, 'Manca il file')
    const id = randomUUID()
    try {
      await pipeline(file.file, createWriteStream(suDisco(id)))
      if (file.file.truncated) throw new Errore(413, 'File troppo grande')
      const { size } = await stat(suDisco(id))
      eventi.aggiungiAllegato(req.params.id, {
        id,
        nome: file.filename || 'allegato',
        tipo: file.mimetype,
        dimensione: size,
      })
    } catch (e) {
      await rm(suDisco(id), { force: true })
      throw e
    }
    return reply.code(201).send(eventi.leggi(req.params.id))
  })

  app.get<ConId>('/api/allegati/:id', async (req, reply) => {
    const a = eventi.allegato(req.params.id)
    const modo = APRIBILI.has(a.tipo) ? 'inline' : 'attachment'
    const nome = encodeURIComponent(a.nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
    return reply
      .type(modo === 'inline' ? a.tipo : 'application/octet-stream')
      .header('content-length', a.dimensione)
      .header('content-disposition', `${modo}; filename*=UTF-8''${nome}`)
      .header('x-content-type-options', 'nosniff')
      .send(createReadStream(suDisco(a.id)))
  })

  app.delete<ConId>('/api/allegati/:id', async (req, reply) => {
    eventi.eliminaAllegato(req.params.id)
    await rm(suDisco(req.params.id), { force: true })
    return reply.code(204).send()
  })

  return app
}
