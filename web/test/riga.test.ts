import assert from 'node:assert/strict'
import { test } from 'node:test'
import { interpreta } from '../src/riga.ts'

const adesso = new Date('2026-12-26T15:40:00+01:00') // sabato

function casi(nome: string, attesi: [string, string, string?, string?, number[]?, number?][]) {
  test(nome, () => {
    for (const [riga, testo, data = '', ora = '', ripeti = [], volte = null] of attesi) {
      const { tag: _, ...r } = interpreta(riga, adesso)
      assert.deepEqual(r, { testo, data, ora, ripeti, volte }, riga)
    }
  })
}

casi('esempi della specifica', [
  ['pagato dentista 120€ #dentista', 'pagato dentista 120€'],
  ['ieri cambiato filtro caldaia #casa', 'cambiato filtro caldaia', '2026-12-25'],
  ['domani 16:30 prendere Anna alla fermata', 'prendere Anna alla fermata', '2026-12-27', '16:30'],
  ['ogni martedì 16:30 prendere Anna alla fermata', 'prendere Anna alla fermata', '', '16:30', [2]],
])

casi('data e ora anche in fondo, in ogni ordine', [
  ['prendere Anna domani alle 16:30', 'prendere Anna', '2026-12-27', '16:30'],
  ['cena da Luca alle 20 domani #amici', 'cena da Luca', '2026-12-27', '20:00'],
  ['Domani chiamare idraulico alle 9', 'chiamare idraulico', '2026-12-27', '09:00'],
  ['16:30 preso Anna', 'preso Anna', '', '16:30'],
  ['alle ore 18.15 riunione', 'riunione', '', '18:15'],
  ['stasera pizza', 'pizza', '2026-12-26', '20:00'],
  ['stasera alle 21 pizza', 'pizza', '2026-12-26', '21:00'],
  ['alle 21 stasera pizza', 'pizza', '2026-12-26', '21:00'],
])

casi('giorni della settimana', [
  ['lunedi 9:00 idraulico', 'idraulico', '2026-12-28', '09:00'],
  ['sabato 18:00 spesa', 'spesa', '2026-12-26', '18:00'],
  ['sabato 9:00 spesa', 'spesa', '2027-01-02', '09:00'],
  ['sabato scorso spesa', 'spesa', '2026-12-19'],
  ['venerdì scorso pagato bollo', 'pagato bollo', '2026-12-25'],
  ['domenica scorsa stadio', 'stadio', '2026-12-20'],
  ['ogni lunedì, mercoledì e venerdì alle 7 corsa', 'corsa', '', '07:00', [1, 3, 5]],
  ['pillola ogni giorno alle 8', 'pillola', '', '08:00', [1, 2, 3, 4, 5, 6, 7]],
])

casi('numero di volte', [
  ['ogni martedì 16:30 per 10 volte fisioterapia', 'fisioterapia', '', '16:30', [2], 10],
  ['pillola ogni giorno alle 8 per 5 volte', 'pillola', '', '08:00', [1, 2, 3, 4, 5, 6, 7], 5],
  ['provato per 3 volte', 'provato per 3 volte'],
  ['domani alle 9 chiamare per 2 volte', 'chiamare per 2 volte', '2026-12-27', '09:00'],
])

casi('date esplicite e durate', [
  ['20 novembre cambio gomme', 'cambio gomme', '2026-11-20'],
  ['5 gennaio 10:00 visita', 'visita', '2027-01-05', '10:00'],
  ['visita 5/1 alle 10', 'visita', '2027-01-05', '10:00'],
  ['3/2/25 pulizia denti', 'pulizia denti', '2025-02-03'],
  ['29 febbraio 2028 9:00 festa', 'festa', '2028-02-29', '09:00'],
  ["l'altro ieri spesa", 'spesa', '2026-12-24'],
  ['tra 3 giorni alle 9 analisi', 'analisi', '2026-12-29', '09:00'],
  ['tra 20 minuti spegnere forno', 'spegnere forno', '2026-12-26', '16:00'],
  ["tra mezz'ora forno", 'forno', '2026-12-26', '16:10'],
  ['tra 10 ore x', 'x', '2026-12-27', '01:40'],
])

casi('ciò che non è una data resta nel testo', [
  ['comprare regalo per domani', 'comprare regalo per domani'],
  ['pagata bolletta del 15/12', 'pagata bolletta del 15/12'],
  ['consegnare entro venerdì', 'consegnare entro venerdì'],
  ['parlato di domani con Luca', 'parlato di domani con Luca'],
  ['negozio aperto dalle 9 alle 18', 'negozio aperto dalle 9 alle 18'],
  ['31/2 errore', '31/2 errore'],
  ['25:70 errore', '25:70 errore'],
  ['domaniamo', 'domaniamo'],
  ['speso 16.30', 'speso 16.30'],
  ['ogni tanto correre', 'ogni tanto correre'],
])

test('i tag si leggono ovunque', () => {
  assert.deepEqual(interpreta('domani 9:00 #casa filtro #gas', adesso).tag, ['casa', 'gas'])
})
