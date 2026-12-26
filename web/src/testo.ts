const TAG = /(?<=^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu

// "pagato dentista #salute" → testo "pagato dentista", tag ["salute"]
export function separaTag(riga: string): { testo: string; tag: string[] } {
  return {
    testo: riga.replace(TAG, '').replace(/\s+/g, ' ').trim(),
    tag: [...riga.matchAll(TAG)].map((m) => m[1]!),
  }
}

const MEZZOGIORNO = '12:00'

// Unisce i campi data e ora. undefined = adesso.
export function componiData(data: string, ora: string, ripeti: number[], adesso: Date): Date | undefined {
  const oggi = chiaveGiorno(adesso)
  if (!ora) {
    if (ripeti.length || data > oggi) throw new Error("Manca l'ora")
    if (!data || data === oggi) return undefined
    return new Date(`${data}T${MEZZOGIORNO}`) // giorno passato, ora non detta
  }
  const d = new Date(`${data || oggi}T${ora}`)
  if (Number.isNaN(d.getTime())) throw new Error('Data non valida')
  return d
}

// Il primo turno di una ricorrenza, come lo calcola il server.
export function primoTurno(quando: Date, ripeti: number[], adesso: Date): Date {
  const da = quando > adesso ? quando : adesso
  for (let i = 0; ; i++) {
    const d = new Date(da.getFullYear(), da.getMonth(), da.getDate() + i, quando.getHours(), quando.getMinutes())
    if (d >= da && ripeti.includes(d.getDay() || 7)) return d
  }
}

export const GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica']

export function nomeRipeti(ripeti: number[]): string {
  if (ripeti.length === 7) return 'Ogni giorno'
  return `Ogni ${new Intl.ListFormat('it-IT').format(ripeti.map((g) => GIORNI[g - 1]!))}`
}

export function nomeDimensione(byte: number): string {
  return byte < 1e6 ? `${Math.max(1, Math.round(byte / 1e3))} kB` : `${(byte / 1e6).toFixed(1).replace('.', ',')} MB`
}

export function chiaveGiorno(d: Date): string {
  const due = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`
}

export function nomeGiorno(d: Date, adesso: Date): string {
  const nome = d.toLocaleDateString('it-IT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(d.getFullYear() !== adesso.getFullYear() && { year: 'numeric' }),
  })
  if (chiaveGiorno(d) === chiaveGiorno(adesso)) return `Oggi, ${nome}`
  return nome[0]!.toUpperCase() + nome.slice(1)
}

// Spazio in pixel tra due momenti della timeline. Cresce con la radice del
// tempo: si distinguono le ore dai giorni senza che un mese occupi più schermate.
// 1 ora = 8, 1 giorno = 39, 1 settimana = 104, oltre 5 settimane = 240.
export function spazio(a: Date, b: Date): number {
  const ore = Math.abs(+a - +b) / 3_600_000
  return Math.round(Math.min(240, 8 * Math.sqrt(ore)))
}

export const nomeOra = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
