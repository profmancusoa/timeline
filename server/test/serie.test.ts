import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { creaApp } from '../src/app.ts'
import { faiBackup } from '../src/backup.ts'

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

interface E { id: string; testo: string; quando: string; stato: string; tag: string[]; ripeti: number[] | null; nota: string; allegati: object[] }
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
const anna = () => crea({ testo: 'Prendere Anna', tag: ['scuola'], quando: '2026-12-26T16:30:00+01:00', ripeti: [2] })
async function allega(id: string) {
  const form = new FormData()
  form.append('file', new Blob(['x'], { type: 'image/png' }), 'x.png')
  assert.equal((await app.inject({ method: 'POST', url: `/api/eventi/${id}/allegati`, payload: form })).statusCode, 201)
}

test('una serie genera tutti gli eventi, a pagine', async () => {
  const primo = await anna()
  assert.equal(locale(primo), '2026-12-29 16:30')
  assert.deepEqual(primo.ripeti, [2])
  await crea({ testo: 'Lontano', quando: '2028-01-05T10:00:00+01:00' })
  const visti: E[] = []
  let dopo = '1970-01-01'
  while (visti.length < 60) {
    const { corpo } = await chiama('GET', `/api/eventi?stato=aperto&limite=7&dopo=${encodeURIComponent(dopo)}`)
    visti.push(...corpo.eventi)
    dopo = corpo.altri
  }
  assert.deepEqual(visti.map((e) => e.quando), visti.map((e) => e.quando).toSorted())
  const serie = visti.filter((e) => e.testo === 'Prendere Anna')
  assert.ok(serie.every((e) => new Date(e.quando).getDay() === 2 && locale(e).endsWith('16:30'))) // anche d'estate
  assert.equal(visti.length - serie.length, 1)
  for (let i = 1; i < serie.length; i++) {
    const giorni = (Date.parse(serie[i]!.quando) - Date.parse(serie[i - 1]!.quando)) / 86_400_000
    assert.equal(Math.round(giorni), 7)
  }
})

test("se l'ora di oggi è già passata si parte dal turno dopo", async () => {
  const e = await crea({ testo: 'x', quando: '2026-12-26T09:00:00+01:00', ripeti: [1, 2, 3, 4, 5, 6, 7] })
  assert.equal(locale(e), '2026-12-27 09:00')
  assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', ripeti: [1] })).codice, 400)
  assert.equal((await chiama('POST', '/api/eventi', { testo: 'x', ripeti: [8], quando: adesso })).codice, 400)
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
  const serie = (await chiama('PATCH', `/api/eventi/${uno.id}`, { ambito: 'successive', ripeti: [1, 4] })).corpo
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

test('la ricerca mostra di una serie solo il prossimo turno', async () => {
  const primo = await anna()
  await chiama('POST', `/api/eventi/${primo.id}/conserva`)
  const { eventi } = (await chiama('GET', '/api/eventi?cerca=anna')).corpo
  assert.deepEqual(eventi.map((e: E) => e.stato), ['aperto', 'registrato'])
  assert.equal(locale(eventi[0]), '2027-01-05 16:30')
})

test('rinviare un task non ancora scaduto parte dalla sua ora', async () => {
  const { id } = await crea({ testo: 'x', quando: '2026-12-26T16:30:00+01:00' })
  const r = await chiama('POST', `/api/eventi/${id}/rinvia`, { minuti: 30 })
  assert.equal(locale(r.corpo), '2026-12-26 17:00')
  const tardi = await crea({ testo: 'x', quando: '2026-12-26T21:00:00+01:00' })
  assert.equal((await chiama('POST', `/api/eventi/${tardi.id}/rinvia`, { a: 'stasera' })).codice, 409)
})

test('backup: una copia al giorno, leggibile, le ultime 30', async () => {
  await crea({ testo: 'importante' })
  const db = new DatabaseSync(join(dati, 'timeline.db'))
  const da = join(dati, 'allegati')
  const a = join(dati, 'copie')
  writeFileSync(join(da, 'ricevuta'), 'x')
  for (let g = 1; g <= 32; g++) await faiBackup(db, da, a, new Date(2027, 0, g, 12))
  await faiBackup(db, da, a, new Date(2027, 1, 1, 18))
  db.close()
  const copie = readdirSync(a).filter((n) => n.endsWith('.db')).sort()
  assert.equal(copie.length, 30)
  assert.equal(copie.at(-1), 'timeline-2027-02-01.db')
  assert.deepEqual(readdirSync(join(a, 'allegati')), ['ricevuta'])
  const copia = new DatabaseSync(join(a, copie[0]!))
  assert.equal(copia.prepare('SELECT testo FROM eventi').get()!.testo, 'importante')
  copia.close()
})
