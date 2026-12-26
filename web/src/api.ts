export interface Evento {
  id: string
  testo: string
  quando: string
  stato: 'aperto' | 'registrato'
  rinvii: number
  tag: string[]
}

export interface Pagina {
  eventi: Evento[]
  altri: string | null
}

async function chiama<T>(metodo: string, percorso: string, corpo?: object): Promise<T> {
  let risposta: Response
  try {
    risposta = await fetch(`/api${percorso}`, {
      method: metodo,
      ...(corpo && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) }),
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
export interface Dati {
  testo: string
  tag: string[]
  quando?: string
}

export const crea = (dati: Dati) => chiama<Evento>('POST', '/eventi', dati)
export const modifica = (id: string, dati: Dati) => chiama<Evento>('PATCH', `/eventi/${id}`, dati)
export const conserva = (id: string) => chiama<Evento>('POST', `/eventi/${id}/conserva`)
export const elimina = (id: string) => chiama<void>('DELETE', `/eventi/${id}`)
