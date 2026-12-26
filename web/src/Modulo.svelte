<script lang="ts">
  import * as api from './api.ts'
  import { interpreta } from './riga.ts'
  import {
    chiaveGiorno, componiData, GIORNI, nomeDimensione, nomeGiorno, nomeOra, nomeRipeti, primoTurno, separaTag,
  } from './testo.ts'

  interface Props {
    adesso: Date
    salvato: (evento: api.Evento, nuovo: boolean) => Promise<void>
    prova: (azione: () => Promise<void>) => Promise<void>
    chiudi: (() => void) | null // null se il modulo è sempre visibile
  }
  let { adesso, salvato, prova, chiudi }: Props = $props()

  const MASSIMO = 25 * 1024 * 1024
  const VUOTO = {
    riga: '',
    nota: '',
    conNota: false,
    conRipeti: false,
    file: [] as File[],
    // Finché è null, data e ora sono quelle lette nel testo.
    scelta: null as { data: string; ora: string; ripeti: number[]; volte: number | null } | null,
    letterale: false, // il testo non va interpretato
  }

  let bozza = $state({ ...VUOTO })
  let inModifica = $state<{ evento: api.Evento; ambito: api.Ambito } | null>(null)
  let sospesa: typeof VUOTO | null = null // ciò che si stava scrivendo prima di una modifica
  let salvataggio = $state(false)
  let suggeriti = $state<string[]>([])
  let campo: HTMLInputElement

  const letta = $derived(
    bozza.letterale ? { ...separaTag(bozza.riga), data: '', ora: '', ripeti: [], volte: null } : interpreta(bozza.riga, adesso),
  )
  const campi = $derived(bozza.scelta ?? { data: letta.data, ora: letta.ora, ripeti: letta.ripeti, volte: letta.volte })
  const riconosciuta = $derived(Boolean(letta.data || letta.ora || letta.ripeti.length))
  const soloOrario = $derived(inModifica?.ambito === 'successive')
  const mostraRipeti = $derived(bozza.conRipeti || campi.ripeti.length > 0)

  // I campi non hanno i secondi: se non sono stati toccati, la data non va
  // rimandata, altrimenti cambierebbe comunque.
  function dataInvariata(): boolean {
    if (!inModifica) return false
    const d = new Date(inModifica.evento.quando)
    return campi.data === chiaveGiorno(d) && campi.ora === nomeOra(d)
  }

  function volteScelte(): number | undefined {
    if (!campi.ripeti.length) return undefined
    if (!campi.volte) throw new Error('Manca il numero di volte')
    return campi.volte
  }

  const interpretazione = $derived.by(() => {
    try {
      const quando = componiData(campi.data, campi.ora, campi.ripeti, adesso)
      const volte = volteScelte()
      if (!quando) return 'Registro, adesso'
      if (campi.ripeti.length) {
        const primo = primoTurno(quando, campi.ripeti, adesso)
        return `${nomeRipeti(campi.ripeti)} alle ${nomeOra(quando)}, ${volte === 1 ? '1 volta' : `${volte} volte`}, da ${nomeGiorno(primo, adesso).toLowerCase()}`
      }
      const daFare = dataInvariata() ? inModifica?.evento.stato === 'aperto' : quando > adesso
      return `${daFare ? 'Da fare' : 'Registro'}: ${nomeGiorno(quando, adesso)}, ${nomeOra(quando)}`
    } catch (e) {
      return (e as Error).message
    }
  })

  function correggi(parte: Partial<typeof campi>) {
    bozza.scelta = { ...campi, ...parte }
  }

  function scambiaGiorno(g: number) {
    const ripeti = campi.ripeti.includes(g) ? campi.ripeti.filter((x) => x !== g) : [...campi.ripeti, g].sort()
    bozza.conRipeti = true
    correggi({ ripeti })
  }

  function togliRipeti() {
    bozza.conRipeti = false
    if (campi.ripeti.length) correggi({ ripeti: [], volte: null })
  }

  export const scrivi = () => campo.focus()

  export function modifica(evento: api.Evento, ambito: api.Ambito) {
    if (!inModifica) sospesa = $state.snapshot(bozza) as typeof VUOTO
    const d = new Date(evento.quando)
    inModifica = { evento, ambito }
    bozza = {
      ...VUOTO,
      riga: [evento.testo, ...evento.tag.map((t) => `#${t}`)].join(' '),
      nota: evento.nota,
      conNota: evento.nota !== '',
      scelta: {
        data: chiaveGiorno(d),
        ora: nomeOra(d),
        ripeti: ambito === 'successive' ? (evento.ripeti ?? []) : [],
        volte: ambito === 'successive' ? evento.volte : null,
      },
      letterale: true,
    }
    campo.focus()
  }

  export function lascia(id: string) {
    if (inModifica?.evento.id === id) annulla()
  }

  function svuota() {
    bozza = sospesa ?? { ...VUOTO }
    sospesa = null
    inModifica = null
    suggeriti = []
  }

  // Chiudendo un evento nuovo, ciò che si è scritto resta per dopo.
  function annulla() {
    if (inModifica) svuota()
    chiudi?.()
  }

  async function salva() {
    if (salvataggio) return
    const quando = componiData(campi.data, campi.ora, campi.ripeti, new Date())
    const volte = volteScelte()
    if (!letta.testo) throw new Error('Manca il testo')
    const grande = bozza.file.find((f) => f.size > MASSIMO)
    if (grande) throw new Error(`"${grande.name}" supera i 25 MB`)
    const comuni = { testo: letta.testo, tag: letta.tag, nota: bozza.nota.trim() }
    salvataggio = true
    try {
      let evento: api.Evento
      if (inModifica) {
        const { evento: e } = inModifica
        // Rendere ricorrente un task singolo significa farlo da qui in avanti.
        const ambito = campi.ripeti.length ? 'successive' : inModifica.ambito
        const nuovaData = dataInvariata() ? undefined : (quando ?? new Date()).toISOString()
        evento = await api.modifica(e.id, {
          ...comuni,
          ambito,
          ...(ambito === 'successive' && { ripeti: [...campi.ripeti], ...(volte && { volte }) }),
          ...(nuovaData && { quando: nuovaData }),
        })
      } else {
        evento = await api.crea({
          ...comuni,
          ...(quando && { quando: quando.toISOString() }),
          ...(campi.ripeti.length && { ripeti: [...campi.ripeti], volte }),
        })
      }
      // Da qui l'evento esiste: il modulo si svuota anche se un allegato fallisce,
      // altrimenti premendo di nuovo Salva se ne creerebbe un doppione.
      const file = bozza.file
      const nuovo = !inModifica
      svuota()
      chiudi?.()
      const errori: string[] = []
      for (const f of file) await api.allega(evento.id, f).catch((e) => errori.push(`${f.name}: ${e.message}`))
      await salvato(evento, nuovo)
      if (errori.length) throw new Error(`Evento salvato, ma non gli allegati. ${errori.join('; ')}`)
    } finally {
      salvataggio = false
    }
  }

  const TAG_IN_CORSO = /(?:^|\s)#([\p{L}\p{N}_-]*)$/u

  async function suggerisci() {
    const prima = bozza.riga.slice(0, campo.selectionStart ?? undefined)
    const inizio = prima.match(TAG_IN_CORSO)?.[1]
    if (inizio === undefined) return void (suggeriti = [])
    // I suggerimenti sono un aiuto: se il server non risponde si scrive lo stesso.
    const trovati = await api.suggerisciTag(inizio).catch(() => [])
    if (bozza.riga.slice(0, campo.selectionStart ?? undefined) !== prima) return
    suggeriti = trovati.map((t) => t.nome).filter((n) => n !== inizio && !letta.tag.includes(n)).slice(0, 6)
  }

  function completa(tag: string) {
    const fine = campo.selectionStart ?? bozza.riga.length
    const prima = bozza.riga.slice(0, fine).replace(/#[\p{L}\p{N}_-]*$/u, `#${tag} `)
    bozza.riga = prima + bozza.riga.slice(fine).trimStart()
    suggeriti = []
    campo.focus()
  }
</script>

<form class="modulo" onsubmit={(e) => { e.preventDefault(); prova(salva) }}>
  <div class="stato">
    <output>{inModifica ? 'Modifica. ' : ''}{interpretazione}</output>
    {#if riconosciuta && !bozza.scelta}
      <button type="button" class="lieve" onclick={() => (bozza.letterale = true)}>Non è una data</button>
    {/if}
    {#if !(inModifica && (inModifica.evento.stato === 'registrato' || (inModifica.evento.ripeti && !soloOrario)))}
      <button type="button" class="lieve" aria-pressed={mostraRipeti} onclick={() => (mostraRipeti ? togliRipeti() : (bozza.conRipeti = true))}>Ripeti</button>
    {/if}
    <button type="button" class="lieve" aria-pressed={bozza.conNota} onclick={() => (bozza.conNota = !bozza.conNota)}>Nota</button>
    {#if inModifica || chiudi}
      <button type="button" class="lieve" onclick={annulla}>{inModifica ? 'Annulla' : 'Chiudi'}</button>
    {/if}
  </div>

  {#if mostraRipeti}
    <div class="giorni" role="group" aria-label="Giorni in cui ripetere">
      {#each GIORNI as nome, i (nome)}
        <button type="button" aria-label={nome} aria-pressed={campi.ripeti.includes(i + 1)} onclick={() => scambiaGiorno(i + 1)}>
          {nome.slice(0, 2)}
        </button>
      {/each}
    </div>
    <label class="volte">
      Quante volte
      <input
        type="number"
        id="volte"
        min="1"
        max="365"
        required={campi.ripeti.length > 0}
        value={campi.volte ?? ''}
        oninput={(e) => correggi({ volte: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}
      />
    </label>
  {/if}
  {#if bozza.conNota}
    <textarea id="nota" aria-label="Nota" placeholder="Nota" rows="3" maxlength="20000" bind:value={bozza.nota}></textarea>
  {/if}
  {#if bozza.file.length}
    <ul class="scelti">
      {#each bozza.file as f, i (f)}
        <li>
          {f.name} <small>{nomeDimensione(f.size)}</small>
          <button type="button" aria-label="Togli {f.name}" onclick={() => (bozza.file = bozza.file.filter((_, j) => j !== i))}>×</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if suggeriti.length}
    <div class="suggeriti" role="group" aria-label="Tag già usati">
      {#each suggeriti as tag (tag)}
        <button type="button" onclick={() => completa(tag)}>#{tag}</button>
      {/each}
    </div>
  {/if}

  <div class="riga">
    <input
      id="riga"
      aria-label={inModifica ? 'Modifica evento' : 'Nuovo evento'}
      placeholder="domani 16:30 dentista #salute"
      autocomplete="off"
      required
      maxlength="1000"
      bind:value={bozza.riga}
      bind:this={campo}
      oninput={suggerisci}
    />
    <label class="graffetta" title="Allega file">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 11l-8.500 8.500a5 5 0 0 1-7-7L13 4a3.300 3.300 0 0 1 4.700 4.700L9.300 17.100a1.600 1.600 0 0 1-2.300-2.300L14.500 7.300" /></svg>
      <input
        type="file"
        multiple
        aria-label="Allega file"
        onchange={(e) => {
          bozza.file = [...bozza.file, ...(e.currentTarget.files ?? [])]
          e.currentTarget.value = ''
        }}
      />
    </label>
  </div>
  <div class="quando">
    {#if !soloOrario}
      <input type="date" id="data" aria-label="Data, facoltativa" value={campi.data} onchange={(e) => correggi({ data: e.currentTarget.value })} />
    {/if}
    <input type="time" id="ora" aria-label="Ora, facoltativa" value={campi.ora} onchange={(e) => correggi({ ora: e.currentTarget.value })} />
    <button class="salva" disabled={salvataggio}>Salva</button>
  </div>
</form>
