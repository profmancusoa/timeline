import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { creaApp } from '../src/app.ts'
import { apriDb } from '../src/db.ts'

let app: Awaited<ReturnType<typeof creaApp>>
let dati: string
let adesso: Date

beforeEach(async () => {
  dati = mkdtempSync(join(tmpdir(), 'timeline-'))
  adesso = new Date('2026-12-26T15:40:00+01:00') // sabato
  app = await creaApp({ dati, ora: () => adesso })
})
afterEach(async () => {
  await app.close()
  rmSync(dati, { recursive: true })
})

interface E { id: string; testo: string; quando: string; stato: string; tag: string[]; ripeti: number[] | null; volte: number | null; nota: string; allegati: object[] }
async function chiama(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const r = await app.inject({ method, url, ...(payload && { payload }) })
  return { codice: r.statusCode, corpo: r.body ? r.json() : null }
}
const crea = async (d: object): Promise<E> => {
  const r = await chiama('POST', '/api/eventi', d)
  assert.equal(r.codice, 201, JSON.stringify(r.corpo))
  return r.corpo
}
const aperti = async (limite = 5): Promise<E[]> =>
  (await chiama('GET', `/api/eventi?stato=aperto&dopo=1970-01-01&limite=${limite}`)).corpo.eventi
const locale = (e: { quando: string }) => new Date(e.quando).toLocaleString('sv').slice(0, 16)
const anna = () => crea({ testo: 'Prendere Anna', tag: ['scuola'], quando: '2026-12-26T16:30:00+01:00', ripeti: [2], volte: 13 })
async function allega(id: string) {
  const form = new FormData()
  form.append('file', new Blob(['x'], { type: 'image/png' }), 'x.png')
  assert.equal((await app.inject({ method: 'POST', url: `/api/eventi/${id}/allegati`, payload: form })).statusCode, 201)
}

test('una serie crea tutti i suoi turni, e il tempo che passa non ne aggiunge', async () => {
  const primo = await anna()
  assert.equal(locale(primo), '2026-12-29 16:30')
  assert.deepEqual(primo.ripeti, [2])
  const visti: E[] = []
  let dopo: string | null = '1970-01-01'
  while (dopo) {
    const { corpo } = await chiama('GET', `/api/eventi?stato=aperto&limite=4&dopo=${encodeURIComponent(dopo)}`)
    visti.push(...corpo.eventi)
    dopo = corpo.altri
  }
  assert.equal(visti.length, 13)
  for (const [i, e] of visti.entries()) {
    assert.equal(e.quando, new Date(2026, 11, 29 + 7 * i, 16, 30).toISOString())
  }
  adesso = new Date('2027-01-20T10:00:00+01:00')
  assert.equal((await aperti(50)).at(-1)!.id, visti.at(-1)!.id)
})

test('le volte rimaste si contano da ogni turno', async () => {
  const primo = await crea({ testo: 'Fisioterapia', quando: '2026-12-29T16:30:00+01:00', ripeti: [2], volte: 20 })
  assert.equal(primo.volte, 20)
  const tutti = await aperti(50)
  assert.deepEqual(tutti.map((e) => e.volte), Array.from({ length: 20 }, (_, i) => 20 - i))
  assert.equal(locale(tutti.at(-1)!), '2027-05-11 16:30') // con l'ora legale
  // Un turno eliminato non viene recuperato in fondo.
  await chiama('DELETE', `/api/eventi/${tutti[3]!.id}`)
  assert.equal((await aperti(50)).length, 19)
  adesso = new Date('2027-08-01T10:00:00+02:00')
  assert.deepEqual((await aperti(50)).map((e) => e.id), [tutti.at(-1)!.id])
})

test('da qui in avanti il numero di volte resta o si cambia', async () => {
  await crea({ testo: 'x', quando: '2026-12-27T09:00:00+01:00', ripeti: [1, 2, 3, 4, 5, 6, 7], volte: 10 })
  const cambia = async (n: number, d: object) =>
    chiama('PATCH', `/api/eventi/${(await aperti(50))[n]!.id}`, { ambito: 'successive', ...d })
  assert.equal((await cambia(4, { testo: 'y' })).corpo.volte, 6)
  assert.equal((await aperti(50)).length, 10)
  assert.equal((await cambia(4, { volte: 2 })).corpo.volte, 2)
  assert.equal((await aperti(50)).length, 6)
})

test('il numero di volte è obbligatorio per le ricorrenze, e solo per quelle', async () => {
  const quando = '2026-12-28T19:00:00+01:00'
  assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', quando, volte: 3 })).codice, 400)
  for (const volte of [0, 366, 1.5]) {
    assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', quando, ripeti: [1], volte })).codice, 400)
  }
  assert.match((await chiama('POST', '/api/eventi', { testo: 'x', quando, ripeti: [1] })).corpo.errore, /numero di volte/)
  const uno = await crea({ testo: 'x', quando })
  assert.equal((await chiama('PATCH', `/api/eventi/${uno.id}`, { ambito: 'successive', ripeti: [1] })).codice, 400)
  assert.equal((await chiama('PATCH', `/api/eventi/${uno.id}`, { volte: 3 })).codice, 400)
  assert.equal((await chiama('PATCH', `/api/eventi/${uno.id}`, { ambito: 'successive', volte: 3 })).codice, 400)
  await chiama('PATCH', `/api/eventi/${uno.id}`, { ambito: 'successive', ripeti: [1], volte: 3 })
  assert.equal((await aperti(50)).length, 3)
})

test('una serie può iniziare lontano', async () => {
  const e = await crea({ testo: 'Corso', quando: '2027-09-06T18:00:00+02:00', ripeti: [1], volte: 2 })
  assert.equal(locale(e), '2027-09-06 18:00')
})

test("se l'ora di oggi è già passata si parte dal turno dopo", async () => {
  const e = await crea({ testo: 'x', quando: '2026-12-26T09:00:00+01:00', ripeti: [1, 2, 3, 4, 5, 6, 7], volte: 3 })
  assert.equal(locale(e), '2026-12-27 09:00')
  assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', ripeti: [1], volte: 3 })).codice, 400)
  assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', ripeti: [8], volte: 3, quando: adesso })).codice, 400)
})

test('eliminare o rinviare vale per una volta sola', async () => {
  const primo = await anna()
  await chiama('DELETE', `/api/eventi/${primo.id}`)
  const [secondo] = await aperti()
  assert.equal(locale(secondo!), '2027-01-05 16:30')
  await chiama('PATCH', `/api/eventi/${secondo!.id}`, { testo: 'Prendere Anna in stazione', quando: '2027-01-05T17:00:00+01:00' })
  assert.deepEqual((await aperti(3)).map((e) => [e.testo, locale(e)]), [
    ['Prendere Anna in stazione', '2027-01-05 17:00'],
    ['Prendere Anna', '2027-01-12 16:30'],
    ['Prendere Anna', '2027-01-19 16:30'],
  ])
})

test('il nuovo turno sostituisce quello rimasto aperto, salvo allegati', async () => {
  const primo = await anna()
  adesso = new Date('2027-01-05T16:29:00+01:00')
  assert.equal((await aperti(1))[0]!.id, primo.id)
  adesso = new Date('2027-01-05T16:31:00+01:00')
  const [secondo] = await aperti(1)
  assert.equal(locale(secondo!), '2027-01-05 16:30')
  await allega(secondo!.id)
  adesso = new Date('2027-01-12T16:31:00+01:00')
  assert.equal((await aperti(1))[0]!.id, secondo!.id)
})

test('modifica da qui in avanti', async () => {
  await anna()
  const [primo, secondo, terzo] = await aperti()
  await allega(secondo!.id)
  await allega(terzo!.id)
  const r = await chiama('PATCH', `/api/eventi/${secondo!.id}`, {
    ambito: 'successive', testo: 'Prendere Anna a danza', ripeti: [3, 5], quando: '2027-01-05T18:00:00+01:00',
  })
  assert.equal(r.codice, 200, JSON.stringify(r.corpo))
  assert.equal(r.corpo.allegati.length, 1)
  assert.deepEqual(r.corpo.tag, ['scuola'])
  assert.deepEqual((await aperti()).map((e) => [e.testo, locale(e), e.ripeti]), [
    ['Prendere Anna', locale(primo!), [2]],
    ['Prendere Anna a danza', '2027-01-06 18:00', [3, 5]],
    ['Prendere Anna a danza', '2027-01-08 18:00', [3, 5]],
    ['Prendere Anna', '2027-01-12 16:30', null], // aveva un allegato: resta da solo
    ['Prendere Anna a danza', '2027-01-13 18:00', [3, 5]],
  ])
})

test('da singolo a ricorrente e viceversa', async () => {
  const uno = await crea({ testo: 'Palestra', nota: 'borsa', quando: '2026-12-28T19:00:00+01:00' })
  const serie = (await chiama('PATCH', `/api/eventi/${uno.id}`, { ambito: 'successive', ripeti: [1, 4], volte: 3 })).corpo
  assert.equal(serie.nota, 'borsa')
  assert.deepEqual((await aperti(3)).map(locale), ['2026-12-28 19:00', '2026-12-31 19:00', '2027-01-04 19:00'])
  await chiama('PATCH', `/api/eventi/${serie.id}`, { ambito: 'successive', ripeti: [] })
  assert.deepEqual((await aperti()).map((e) => [locale(e), e.ripeti]), [['2026-12-28 19:00', null]])
})

test('termina la ricorrenza e conserva quanto già registrato', async () => {
  const primo = await anna()
  await chiama('POST', `/api/eventi/${primo.id}/conserva`)
  const [secondo, terzo] = await aperti()
  assert.equal((await chiama('DELETE', `/api/eventi/${terzo!.id}?ambito=successive`)).codice, 204)
  adesso = new Date('2027-01-01T10:00:00+01:00')
  assert.deepEqual((await aperti()).map((e) => e.id), [secondo!.id])
  assert.equal((await chiama('GET', `/api/eventi/${primo.id}`)).corpo.stato, 'registrato')
  assert.equal((await chiama('DELETE', `/api/eventi/${primo.id}?ambito=successive`)).codice, 409)
})

test('la ricerca mostra tutti i turni', async () => {
  const primo = await anna()
  await chiama('POST', `/api/eventi/${primo.id}/conserva`)
  const { eventi } = (await chiama('GET', '/api/eventi?cerca=anna')).corpo
  assert.equal(eventi.length, 13)
  assert.equal(eventi.filter((e: E) => e.stato === 'aperto').length, 12)
})

test('il rinvio in minuti parte sempre da adesso', async () => {
  const { id } = await crea({ testo: 'x', quando: '2026-12-26T16:30:00+01:00' })
  assert.equal(locale((await chiama('POST', `/api/eventi/${id}/rinvia`, { minuti: 30 })).corpo), '2026-12-26 16:10')
})

test('le serie senza fine si fermano ai turni già creati', () => {
  const file = join(dati, 'vecchio.db')
  apriDb(file).close()
  const db = new DatabaseSync(file)
  db.exec(`
    ALTER TABLE serie ADD COLUMN generata TEXT NOT NULL DEFAULT '';
    INSERT INTO serie (testo, nota, tag, giorni, ora, da, generata, fine) VALUES
      ('a', '', '[]', '[2]', '16:30', '2026-12-26', '2027-03-26', NULL),
      ('b', '', '[]', '[2]', '16:30', '2026-12-26', '2027-03-26', '2027-01-05');
    PRAGMA user_version = 2`)
  db.close()
  const nuovo = apriDb(file)
  const fini = nuovo.prepare('SELECT fine FROM serie ORDER BY n').all().map((r) => r.fine)
  nuovo.close()
  assert.deepEqual(fini, ['2027-03-26', '2027-01-05'])
})
