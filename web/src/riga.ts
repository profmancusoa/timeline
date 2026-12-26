import { chiaveGiorno, nomeOra, separaTag } from './testo.ts'

export interface Riga {
  testo: string
  tag: string[]
  data: string // AAAA-MM-GG, oppure vuota
  ora: string // HH:MM, oppure vuota
  ripeti: number[] // 1 = lunedì ... 7 = domenica
  volte: number | null // null = non detto
}

type Trovato = Partial<Pick<Riga, 'ora' | 'ripeti' | 'volte'>> & { giorno?: Date; settimana?: number }
interface Regola {
  tipo: string
  forma: string
  leggi: (m: RegExpMatchArray, adesso: Date) => Trovato | null
}

const GIORNI = ['luned[iì]', 'marted[iì]', 'mercoled[iì]', 'gioved[iì]', 'venerd[iì]', 'sabato', 'domenica']
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const G = `(?:${GIORNI.join('|')})`
const MESE =
  '(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)'

const numeroGiorno = (nome: string) => GIORNI.findIndex((g) => new RegExp(`^${g}$`, 'i').test(nome)) + 1

export function sposta(d: Date, giorni: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + giorni, d.getHours(), d.getMinutes())
}

function oraValida(ore: string, minuti = '00'): Trovato | null {
  if (Number(ore) > 23 || Number(minuti) > 59) return null
  return { ora: `${ore.padStart(2, '0')}:${minuti}` }
}

// Senza anno si intende la data più vicina a oggi: a dicembre "5 gennaio" è il
// prossimo, "20 novembre" quello passato.
function dataValida(giorno: number, mese: number, anno: string | undefined, adesso: Date): Trovato | null {
  const anni = anno
    ? [Number(anno.length === 2 ? `20${anno}` : anno)]
    : [-1, 0, 1].map((n) => adesso.getFullYear() + n)
  const [d] = anni
    .map((a) => new Date(a, mese - 1, giorno))
    .filter((d) => d.getMonth() === mese - 1 && d.getDate() === giorno)
    .sort((a, b) => Math.abs(+a - +adesso) - Math.abs(+b - +adesso))
  return d ? { giorno: d } : null
}

const fraGiorni = (n: number) => (_: RegExpMatchArray, adesso: Date) => ({ giorno: sposta(adesso, n) })

const REGOLE: Regola[] = [
  { tipo: 'giorno', forma: '(?:ogni giorno|tutti i giorni)', leggi: () => ({ ripeti: [1, 2, 3, 4, 5, 6, 7] }) },
  {
    tipo: 'giorno',
    forma: `ogni (${G}(?:(?:, ?| e |, e )${G})*)`,
    leggi: (m) => ({ ripeti: [...m[1]!.matchAll(new RegExp(G, 'gi'))].map((g) => numeroGiorno(g[0])).sort() }),
  },
  { tipo: 'giorno', forma: "(?:l'altro ieri|altro ieri|altroieri)", leggi: fraGiorni(-2) },
  { tipo: 'giorno', forma: 'ieri', leggi: fraGiorni(-1) },
  { tipo: 'giorno', forma: 'oggi', leggi: fraGiorni(0) },
  { tipo: 'giorno', forma: 'domani', leggi: fraGiorni(1) },
  { tipo: 'giorno', forma: 'dopodomani', leggi: fraGiorni(2) },
  { tipo: 'giorno', forma: 'stasera', leggi: (_, adesso) => ({ giorno: adesso, ora: '20:00' }) },
  {
    tipo: 'giorno',
    forma: `(${G}) scors[oa]`,
    leggi: (m, adesso) => ({ giorno: sposta(adesso, -((((adesso.getDay() || 7) - numeroGiorno(m[1]!) + 6) % 7) + 1)) }),
  },
  { tipo: 'giorno', forma: `(${G})(?: prossim[oa])?`, leggi: (m) => ({ settimana: numeroGiorno(m[1]!) }) },
  {
    tipo: 'giorno',
    forma: '(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?',
    leggi: (m, adesso) => dataValida(Number(m[1]), Number(m[2]), m[3], adesso),
  },
  {
    tipo: 'giorno',
    forma: `(\\d{1,2}) (${MESE})(?: (\\d{4}))?`,
    leggi: (m, adesso) =>
      dataValida(Number(m[1]), MESI.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1, m[3], adesso),
  },
  {
    tipo: 'giorno',
    forma: 'tra (\\d{1,3}|un|una) (giorn[oi]|settiman[ae])',
    leggi: (m, adesso) => ({
      giorno: sposta(adesso, (Number(m[1]) || 1) * (m[2]!.toLowerCase().startsWith('s') ? 7 : 1)),
    }),
  },
  {
    tipo: 'giorno',
    forma: "tra (?:(\\d{1,3}) (minut[oi]|min|or[ae])|(un'ora|mezz'ora))",
    leggi: (m, adesso) => {
      const minuti = m[3] ? (/^un/i.test(m[3]) ? 60 : 30) : Number(m[1]) * (/^or/i.test(m[2]!) ? 60 : 1)
      const d = new Date(adesso.getTime() + minuti * 60_000)
      return { giorno: d, ora: nomeOra(d) }
    },
  },
  { tipo: 'ora', forma: '(?:alle ore|alle|ore) (\\d{1,2})(?:[:.](\\d{2}))?', leggi: (m) => oraValida(m[1]!, m[2]) },
  {
    tipo: 'volte',
    forma: 'per (\\d{1,3}) volte',
    leggi: (m) => (Number(m[1]) >= 1 && Number(m[1]) <= 365 ? { volte: Number(m[1]) } : null),
  },
  { tipo: 'ora', forma: '(\\d{1,2}):(\\d{2})', leggi: (m) => oraValida(m[1]!, m[2]) },
]

// "regalo per domani" o "bolletta del 15/12" parlano di una data, non la fissano.
const LEGATA = /(?:^|\s)(?:a|al|alla|con|da|dal|dalla|dalle|di|del|della|entro|fino a|fino al|fra|per|per il|tra|dalle \S+)$/i

// Cerca data e ora solo all'inizio e alla fine della riga: nel mezzo di solito
// fanno parte del testo.
export function interpreta(riga: string, adesso: Date, conVolte = true): Riga {
  const separata = separaTag(riga)
  let testo = separata.testo
  const usati = new Set<string>(conVolte ? [] : ['volte'])
  let trovato: Trovato = {}

  const cerca = (dove: 'inizio' | 'fine'): boolean => {
    for (const { tipo, forma, leggi } of REGOLE) {
      if (usati.has(tipo)) continue
      const m = testo.match(new RegExp(dove === 'inizio' ? `^${forma}(?=[\\s,]|$)` : `(?<=^|[\\s,])${forma}$`, 'i'))
      if (!m) continue
      const prima = testo.slice(0, m.index).replace(/[\s,]+$/, '')
      if (dove === 'fine' && LEGATA.test(prima)) continue
      const letto = leggi(m, adesso)
      if (!letto) continue
      usati.add(tipo)
      trovato = { ...letto, ...trovato, ...(tipo === 'ora' && letto) }
      testo = dove === 'inizio' ? testo.slice(m[0].length).replace(/^[\s,]+/, '') : prima
      return true
    }
    return false
  }
  while (cerca('inizio'));
  while (cerca('fine'));

  const { ora = '', ripeti = [], volte = null, settimana } = trovato
  // Senza una ricorrenza "per 10 volte" fa parte del testo.
  if (volte && !ripeti.length) return interpreta(riga, adesso, false)
  let { giorno } = trovato
  if (settimana) {
    // Il nome di un giorno indica il prossimo; vale oggi solo se l'ora deve ancora venire.
    let fra = (settimana - (adesso.getDay() || 7) + 7) % 7
    if (fra === 0 && ora <= nomeOra(adesso)) fra = 7
    giorno = sposta(adesso, fra)
  }
  return { testo, tag: separata.tag, data: giorno ? chiaveGiorno(giorno) : '', ora, ripeti, volte }
}
