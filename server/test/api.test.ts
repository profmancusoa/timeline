import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { creaApp } from '../src/app.ts'

let app: Awaited<ReturnType<typeof creaApp>>
let dati: string
let adesso: Date

beforeEach(async () => {
  dati = mkdtempSync(join(tmpdir(), 'timeline-'))
  adesso = new Date('2026-12-26T15:40:00+01:00')
  app = await creaApp({ dati, ora: () => adesso, maxAllegato: 1000 })
})
afterEach(async () => {
  await app.close()
  rmSync(dati, { recursive: true })
})

async function chiama(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const r = await app.inject({ method, url, ...(payload && { payload }) })
  return { codice: r.statusCode, corpo: r.body ? r.json() : null }
}
const crea = async (dati: object) => {
  const r = await chiama('POST', '/api/eventi', dati)
  assert.equal(r.codice, 201, JSON.stringify(r.corpo))
  return r.corpo
}
const testi = async (query: string): Promise<string[]> =>
  (await chiama('GET', `/api/eventi?${query}`)).corpo.eventi.map((e: { testo: string }) => e.testo)
const iso = (s: string) => new Date(s).toISOString()

function carica(id: string, nome: string, tipo: string, contenuto: string) {
  const form = new FormData()
  form.append('file', new Blob([contenuto], { type: tipo }), nome)
  return app.inject({ method: 'POST', url: `/api/eventi/${id}/allegati`, payload: form })
}

test('la data decide se è registro o task', async () => {
  const senzaData = await crea({ testo: 'pagato dentista' })
  assert.equal(senzaData.stato, 'registrato')
  assert.equal(senzaData.quando, adesso.toISOString())
  assert.equal((await crea({ testo: 'x', quando: '2026-12-25T10:00:00+01:00' })).stato, 'registrato')
  assert.equal((await crea({ testo: 'x', quando: '2026-12-27T10:00:00+01:00' })).stato, 'aperto')
})

test('rifiuta dati non validi', async () => {
  for (const dati of [
    {},
    { testo: '   ' },
    { testo: 'x', quando: 'domani' },
    { testo: 'x', tag: ['due parole'] },
    { testo: 'x', sconosciuto: 1 },
  ]) {
    assert.equal((await chiama('POST', '/api/eventi', dati)).codice, 400, JSON.stringify(dati))
  }
  assert.deepEqual(await testi(''), [])
})

test('conserva registra il momento in cui si preme', async () => {
  const { id } = await crea({ testo: 'bonifico', quando: '2026-12-26T16:30:00+01:00' })
  adesso = new Date('2026-12-28T09:00:00+01:00')
  const r = await chiama('POST', `/api/eventi/${id}/conserva`)
  assert.equal(r.corpo.stato, 'registrato')
  assert.equal(r.corpo.quando, adesso.toISOString())
  assert.equal((await chiama('POST', `/api/eventi/${id}/conserva`)).codice, 409)
  assert.equal((await chiama('POST', `/api/eventi/${id}/rinvia`, { minuti: 10 })).codice, 409)
})

test('rinvia', async () => {
  const { id } = await crea({ testo: 'idraulico', quando: '2026-12-26T16:30:00+01:00' })
  const rinvia = (r: object) => chiama('POST', `/api/eventi/${id}/rinvia`, r)
  adesso = new Date('2026-12-26T16:31:00+01:00')
  assert.equal((await rinvia({ minuti: 10 })).corpo.quando, iso('2026-12-26T16:41:00+01:00'))
  assert.equal((await rinvia({ a: 'stasera' })).corpo.quando, iso('2026-12-26T20:00:00+01:00'))
  // "domani" riprende l'ora originale, non quella dell'ultimo rinvio
  const domani = (await rinvia({ a: 'domani' })).corpo
  assert.equal(domani.quando, iso('2026-12-27T16:30:00+01:00'))
  assert.equal(domani.rinvii, 3)
  adesso = new Date('2026-12-26T21:00:00+01:00')
  assert.equal((await rinvia({ a: 'stasera' })).codice, 409)
  assert.equal((await rinvia({ quando: '2026-12-26T10:00:00+01:00' })).codice, 409)
  assert.equal((await rinvia({})).codice, 400)
  assert.equal((await rinvia({ minuti: 5, a: 'domani' })).codice, 400)
})

test('"domani" mantiene l\'ora anche al cambio dell\'ora legale', async () => {
  adesso = new Date('2027-03-27T09:00:00+01:00')
  const { id } = await crea({ testo: 'x', quando: '2027-03-27T16:30:00+01:00' })
  const r = await chiama('POST', `/api/eventi/${id}/rinvia`, { a: 'domani' })
  assert.equal(r.corpo.quando, iso('2027-03-28T16:30:00+02:00'))
})

test('modifica anche il passato', async () => {
  const { id } = await crea({ testo: 'pagato dentista', tag: ['dentista'] })
  const r = await chiama('PATCH', `/api/eventi/${id}`, {
    testo: 'pagato oculista',
    tag: ['#Salute', 'salute'],
    quando: '2026-12-20T10:00:00+01:00',
  })
  assert.equal(r.corpo.quando, iso('2026-12-20T10:00:00+01:00'))
  assert.deepEqual(r.corpo.tag, ['salute'])
  assert.deepEqual(await testi('cerca=dentista'), [])
  assert.deepEqual(await testi('cerca=oculista'), ['pagato oculista'])
  assert.equal((await chiama('PATCH', '/api/eventi/inesistente', { nota: 'x' })).codice, 404)
})

test('salvare un task scaduto senza cambiare la data non lo chiude', async () => {
  const e = await crea({ testo: 'x', quando: '2026-12-26T16:30:00+01:00' })
  adesso = new Date('2026-12-26T17:00:00+01:00')
  const r = await chiama('PATCH', `/api/eventi/${e.id}`, { nota: 'ciao', quando: e.quando })
  assert.equal(r.corpo.stato, 'aperto')
})

test('timeline: pagine nei due versi, senza salti né doppioni', async () => {
  const stessaData = '2026-12-20T10:00:00+01:00'
  for (const testo of ['a', 'b', 'c', 'd', 'e']) await crea({ testo, quando: stessaData })
  await crea({ testo: 'futuro 2', quando: '2026-12-29T10:00:00+01:00' })
  await crea({ testo: 'futuro 1', quando: '2026-12-27T10:00:00+01:00' })

  const ora = encodeURIComponent(adesso.toISOString())
  assert.deepEqual(await testi(`dopo=${ora}`), ['futuro 1', 'futuro 2'])

  const visti: string[] = []
  let cursore: string | null = adesso.toISOString()
  while (cursore) {
    const { corpo } = await chiama('GET', `/api/eventi?limite=2&prima=${encodeURIComponent(cursore)}`)
    visti.push(...corpo.eventi.map((e: { testo: string }) => e.testo))
    cursore = corpo.altri
  }
  assert.deepEqual(visti.sort(), ['a', 'b', 'c', 'd', 'e'])
  assert.equal((await chiama('GET', '/api/eventi?prima=boh')).codice, 400)
})

test('ricerca in testo, note e tag, dal più recente', async () => {
  await crea({ testo: 'Telefonato al dentista', quando: '2026-11-10T09:00:00+01:00' })
  await crea({ testo: 'Pulizia', tag: ['dentista'], quando: '2026-06-09T09:00:00+02:00' })
  await crea({ testo: 'Bonifico 120€', nota: 'per il Dentista', quando: '2026-12-23T10:00:00+01:00' })
  await crea({ testo: 'Caffè con Luca' })
  assert.deepEqual(await testi('cerca=dentista'), ['Bonifico 120€', 'Telefonato al dentista', 'Pulizia'])
  assert.deepEqual(await testi('cerca=denti'), ['Bonifico 120€', 'Telefonato al dentista', 'Pulizia'])
  assert.deepEqual(await testi('cerca=%23dentista'), ['Pulizia'])
  assert.deepEqual(await testi('cerca=bonifico+dentista'), ['Bonifico 120€'])
  assert.deepEqual(await testi('cerca=caffe'), ['Caffè con Luca'])
  for (const strano of ['"', '*', 'AND', 'a"b', '(', 'testo:x', '-', '€', '']) {
    assert.equal((await chiama('GET', `/api/eventi?cerca=${encodeURIComponent(strano)}`)).codice, 200, strano)
  }
})

test('suggerisce i tag dal più usato', async () => {
  await crea({ testo: 'x', tag: ['dentista', 'casa'] })
  await crea({ testo: 'y', tag: ['dentista', 'denaro'] })
  const r = await chiama('GET', '/api/tag?inizia=de')
  assert.deepEqual(r.corpo, [{ nome: 'dentista', usi: 2 }, { nome: 'denaro', usi: 1 }])
})

test('allegati: carica, scarica, elimina con l\'evento', async () => {
  const { id } = await crea({ testo: 'pagato dentista' })
  const r = await carica(id, 'ricevuta è (1).pdf', 'application/pdf', 'contenuto')
  assert.equal(r.statusCode, 201, r.body)
  const [a] = r.json().allegati
  assert.equal(a.nome, 'ricevuta è (1).pdf')
  assert.equal(a.dimensione, 9)

  const scaricato = await app.inject(`/api/allegati/${a.id}`)
  assert.equal(scaricato.body, 'contenuto')
  assert.equal(scaricato.headers['content-type'], 'application/pdf')
  assert.match(String(scaricato.headers['content-disposition']), /^inline; .*ricevuta%20%C3%A8%20%281%29\.pdf$/)

  assert.equal((await chiama('DELETE', `/api/eventi/${id}`)).codice, 204)
  assert.equal((await chiama('GET', `/api/eventi/${id}`)).codice, 404)
  assert.equal((await chiama('GET', `/api/allegati/${a.id}`)).codice, 404)
  assert.deepEqual(readdirSync(join(dati, 'allegati')), [])
  assert.deepEqual(await testi('cerca=dentista'), [])
})

test('allegati: HTML mai aperto nel browser, file troppo grandi rifiutati', async () => {
  const { id } = await crea({ testo: 'x' })
  const html = (await carica(id, 'a.html', 'text/html', '<script>1</script>')).json().allegati[0]
  const r = await app.inject(`/api/allegati/${html.id}`)
  assert.equal(r.headers['content-type'], 'application/octet-stream')
  assert.match(String(r.headers['content-disposition']), /^attachment/)

  assert.equal((await carica(id, 'g.pdf', 'application/pdf', 'x'.repeat(2000))).statusCode, 413)
  assert.equal(readdirSync(join(dati, 'allegati')).length, 1)
  assert.equal((await chiama('DELETE', `/api/allegati/${html.id}`)).codice, 204)
  assert.deepEqual(readdirSync(join(dati, 'allegati')), [])
})
