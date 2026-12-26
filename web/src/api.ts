export interface Allegato {
  id: string
  nome: string
  tipo: string
  dimensione: number
}

export interface Evento {
  id: string
  testo: string
  nota: string
  quando: string
  stato: 'aperto' | 'registrato'
  rinvii: number
  serie: number | null
  ripeti: number[] | null // giorni della settimana, 1 = lunedì ... 7 = domenica
  volte: number | null // turni rimasti, questo compreso; null se non è un turno da fare
  tag: string[]
  allegati: Allegato[]
}

export interface Pagina {
  eventi: Evento[]
  altri: string | null
}

export interface Dati {
  testo: string
  tag: string[]
  nota: string
  quando?: string
  ripeti?: number[]
  volte?: number
}

export type Ambito = 'questa' | 'successive'
export type Rinvio = { minuti: number } | { a: 'stasera' | 'domani' } | { quando: string }

async function chiama<T>(metodo: string, percorso: string, corpo?: object): Promise<T> {
  let risposta: Response
  try {
    risposta = await fetch(`/api${percorso}`, {
      method: metodo,
      ...(corpo instanceof FormData
        ? { body: corpo }
        : corpo && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }),
    })
  } catch {
    throw new Error('Il server non risponde')
  }
  if (!risposta.ok) {
    const dettagli = await risposta.json().catch(() => null)
    throw new Error(dettagli?.errore ?? 'Il server non risponde')
  }
  return risposta.status === 204 ? (undefined as T) : risposta.json()
}

export const elenca = (filtro: Record<string, string>) =>
  chiama<Pagina>('GET', `/eventi?${new URLSearchParams(filtro)}`)
export const crea = (dati: Dati) => chiama<Evento>('POST', '/eventi', dati)
export const modifica = (id: string, dati: Dati & { ambito: Ambito }) =>
  chiama<Evento>('PATCH', `/eventi/${id}`, dati)
export const conserva = (id: string) => chiama<Evento>('POST', `/eventi/${id}/conserva`)
export const rinvia = (id: string, rinvio: Rinvio) => chiama<Evento>('POST', `/eventi/${id}/rinvia`, rinvio)
export const elimina = (id: string, ambito: Ambito = 'questa') =>
  chiama<void>('DELETE', `/eventi/${id}?ambito=${ambito}`)
export const suggerisciTag = (inizia: string) =>
  chiama<{ nome: string; usi: number }[]>('GET', `/tag?${new URLSearchParams({ inizia })}`)

export function allega(id: string, file: File) {
  const modulo = new FormData()
  modulo.append('file', file)
  return chiama<Evento>('POST', `/eventi/${id}/allegati`, modulo)
}
export const eliminaAllegato = (id: string) => chiama<void>('DELETE', `/allegati/${id}`)
export const indirizzoAllegato = (id: string) => `/api/allegati/${id}`
