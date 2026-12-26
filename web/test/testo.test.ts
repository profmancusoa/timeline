import assert from 'node:assert/strict'
import { test } from 'node:test'
import { componiData, nomeGiorno, separaTag } from '../src/testo.ts'

const adesso = new Date('2026-12-26T15:40:00+01:00')

test('separa i tag dal testo', () => {
  assert.deepEqual(separaTag('pagato dentista 120€ #dentista'), { testo: 'pagato dentista 120€', tag: ['dentista'] })
  assert.deepEqual(separaTag('#casa filtro  #caldaia-gas ok'), { testo: 'filtro ok', tag: ['casa', 'caldaia-gas'] })
  assert.deepEqual(separaTag('via a#b # c'), { testo: 'via a#b # c', tag: [] })
})

test('compone data e ora', () => {
  assert.equal(componiData('', '', adesso), undefined)
  assert.deepEqual(componiData('', '16:30', adesso), new Date('2026-12-26T16:30:00+01:00'))
  assert.deepEqual(componiData('2027-07-01', '09:00', adesso), new Date('2027-07-01T09:00:00+02:00'))
  assert.throws(() => componiData('2026-12-27', '', adesso), /Manca l'ora/)
})

test('nomi dei giorni', () => {
  assert.equal(nomeGiorno(adesso, adesso), 'Oggi, sabato 26 dicembre')
  assert.equal(nomeGiorno(new Date('2025-02-20T12:00:00+01:00'), adesso), 'Giovedì 20 febbraio 2025')
})
