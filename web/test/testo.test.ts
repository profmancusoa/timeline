import assert from 'node:assert/strict'
import { test } from 'node:test'
import { componiData, nomeGiorno, nomeRipeti, primoTurno, separaTag, spazio } from '../src/testo.ts'

const adesso = new Date('2026-12-26T15:40:00+01:00')

test('separa i tag dal testo', () => {
  assert.deepEqual(separaTag('pagato dentista 120€ #dentista'), { testo: 'pagato dentista 120€', tag: ['dentista'] })
  assert.deepEqual(separaTag('#casa filtro  #caldaia-gas ok'), { testo: 'filtro ok', tag: ['casa', 'caldaia-gas'] })
  assert.deepEqual(separaTag('via a#b # c'), { testo: 'via a#b # c', tag: [] })
})

test('compone data e ora', () => {
  const componi = (data: string, ora: string, ripeti: number[] = []) => componiData(data, ora, ripeti, adesso)
  assert.equal(componi('', ''), undefined)
  assert.equal(componi('2026-12-26', ''), undefined)
  assert.deepEqual(componi('', '16:30'), new Date('2026-12-26T16:30:00+01:00'))
  assert.deepEqual(componi('2027-07-01', '09:00'), new Date('2027-07-01T09:00:00+02:00'))
  assert.deepEqual(componi('2026-12-25', ''), new Date('2026-12-25T12:00:00+01:00'))
  assert.throws(() => componi('2026-12-27', ''), /Manca l'ora/)
  assert.throws(() => componi('', '', [2]), /Manca l'ora/)
})

test('ricorrenze', () => {
  assert.equal(nomeRipeti([2]), 'Ogni martedì')
  assert.equal(nomeRipeti([1, 4]), 'Ogni lunedì e giovedì')
  assert.equal(nomeRipeti([1, 2, 3, 4, 5, 6, 7]), 'Ogni giorno')
  assert.deepEqual(primoTurno(new Date('2026-12-26T16:30:00+01:00'), [2], adesso), new Date('2026-12-29T16:30:00+01:00'))
  assert.deepEqual(primoTurno(new Date('2026-12-26T09:00:00+01:00'), [6], adesso), new Date('2027-01-02T09:00:00+01:00'))
})

test('nomi dei giorni', () => {
  assert.equal(nomeGiorno(adesso, adesso), 'Oggi, sabato 26 dicembre')
  assert.equal(nomeGiorno(new Date('2025-02-20T12:00:00+01:00'), adesso), 'Giovedì 20 febbraio 2025')
})

test('lo spazio cresce sempre con il tempo, fino a un massimo', () => {
  const fra = (ore: number) => spazio(adesso, new Date(+adesso + ore * 3_600_000))
  assert.deepEqual([0, 1, 24, 72, 168].map(fra), [0, 8, 39, 68, 104])
  assert.equal(fra(24 * 30) > fra(24 * 14), true)
  assert.equal(fra(24 * 365), 240)
  assert.equal(fra(-24), fra(24))
})
