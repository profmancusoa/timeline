const TAG = /(?<=^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu

// "pagato dentista #salute" → testo "pagato dentista", tag ["salute"]
export function separaTag(riga: string): { testo: string; tag: string[] } {
  return {
    testo: riga.replace(TAG, '').replace(/\s+/g, ' ').trim(),
    tag: [...riga.matchAll(TAG)].map((m) => m[1]!),
  }
}

// Unisce i campi data e ora. undefined = adesso.
export function componiData(data: string, ora: string, adesso: Date): Date | undefined {
  if (!data && !ora) return undefined
  if (!ora) throw new Error("Manca l'ora")
  return new Date(`${data || chiaveGiorno(adesso)}T${ora}`)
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

export const nomeOra = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
