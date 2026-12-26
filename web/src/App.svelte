<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import * as api from './api.ts'
  import Dettaglio from './Dettaglio.svelte'
  import Modulo from './Modulo.svelte'
  import { chiaveGiorno, nomeGiorno, nomeOra, spazio } from './testo.ts'
  import Voce from './Voce.svelte'

  const PAGINA = 50
  const VUOTA: api.Pagina = { eventi: [], altri: null }
  const ATTESA_ANNULLA = 5000
  const FUTURO = { stato: 'aperto', dopo: '1970-01-01' }
  const PASSATO = { stato: 'registrato' }

  interface Eliminazione {
    testo: string
    nascosti: Set<string> // eventi e allegati già tolti dalla vista
    esegui: () => Promise<void>
  }

  let adesso = $state(new Date())
  let futuro = $state.raw(VUOTA) // task aperti, dal più vicino al più lontano
  let passato = $state.raw(VUOTA) // registro, dal più recente
  let trovati = $state.raw<api.Pagina | null>(null)
  let cerca = $state('')
  let aperta = $state<string | null>(null)
  let errore = $state('')
  let eliminazione = $state.raw<Eliminazione | null>(null)
  let timerElimina = 0
  let mese = $state('')
  let direzione = $state<'su' | 'giu' | null>(null)

  let principale: HTMLElement
  let scegliData = $state<HTMLInputElement>()
  let fascia = $state<HTMLElement>()
  let modulo: Modulo
  let moduloAperto = $state(false) // conta solo su schermi piccoli
  const largo = new MediaQuery('min-width: 1000px')

  const nascosti = $derived(eliminazione?.nascosti ?? new Set<string>())
  const visibile = (e: api.Evento) => !nascosti.has(e.id)
  const inAlto = $derived(futuro.eventi.filter(visibile).reverse())
  const inBasso = $derived(passato.eventi.filter(visibile))
  const risultati = $derived(trovati?.eventi.filter(visibile) ?? [])
  const scelto = $derived((trovati ? risultati : [...inAlto, ...inBasso]).find((e) => e.id === aperta))

  // Il giorno si scrive solo quando cambia rispetto all'evento precedente.
  function giorno(evento: api.Evento, precedente: api.Evento | undefined): string | null {
    const d = new Date(evento.quando)
    if (precedente && chiaveGiorno(new Date(precedente.quando)) === chiaveGiorno(d)) return null
    return nomeGiorno(d, adesso)
  }

  const momento = (e: api.Evento | undefined) => (e ? new Date(e.quando) : adesso)
  // Un task scaduto resta attaccato ad "Adesso".
  const spazioAdesso = $derived(inAlto.length && momento(inAlto.at(-1)) > adesso ? spazio(momento(inAlto.at(-1)), adesso) : 0)

  // Nella ricerca lo spazio cresce con il tempo trascorso, fino a un massimo.
  function distanzaRisultati(evento: api.Evento, precedente: api.Evento | undefined): number {
    if (!precedente) return 0
    const giorni = (Date.parse(precedente.quando) - Date.parse(evento.quando)) / 86_400_000
    return Math.round(Math.min(120, giorni * 0.4))
  }

  async function prova(azione: () => Promise<void>) {
    try {
      errore = ''
      await azione()
    } catch (e) {
      errore = (e as Error).message
    }
  }

  // Rilegge tante pagine quante erano già aperte, per non accorciare la timeline.
  async function rileggi(filtro: Record<string, string>, quanti: number): Promise<api.Pagina> {
    let p = await api.elenca({ ...filtro, limite: String(Math.min(200, Math.max(PAGINA, quanti))) })
    while (p.altri && p.eventi.length < quanti) p = await continua(p, filtro)
    return p
  }

  async function continua(p: api.Pagina, filtro: Record<string, string>): Promise<api.Pagina> {
    const verso = 'dopo' in filtro ? 'dopo' : 'prima'
    const q = await api.elenca({ ...filtro, limite: '200', [verso]: p.altri! })
    return { eventi: [...p.eventi, ...q.eventi], altri: q.altri }
  }

  async function ricarica() {
    const [f, p] = await Promise.all([
      rileggi(FUTURO, futuro.eventi.length),
      rileggi(PASSATO, passato.eventi.length),
    ])
    await senzaSalti(() => {
      adesso = new Date()
      futuro = f
      passato = p
    })
    await aggiornaRicerca()
  }

  // Aggiungere eventi in alto non deve spostare ciò che si sta guardando.
  async function senzaSalti(cambia: () => void) {
    const fermo = primoVisibile() ?? fascia
    const prima = fermo?.getBoundingClientRect().top ?? 0
    cambia()
    await tick()
    if (fermo?.isConnected) principale.scrollTop += fermo.getBoundingClientRect().top - prima
  }

  // Gli eventi sono in ordine sullo schermo, quindi basta una ricerca binaria.
  function primoVisibile(): HTMLElement | undefined {
    const voci = principale.querySelectorAll<HTMLElement>('article')
    const bordo = principale.getBoundingClientRect().top
    let da = 0
    let a = voci.length
    while (da < a) {
      const m = (da + a) >> 1
      if (voci[m]!.getBoundingClientRect().bottom > bordo + 1) a = m
      else da = m + 1
    }
    return voci[da]
  }

  async function aggiornaRicerca() {
    const chiesto = cerca.trim()
    const pagina = chiesto ? await rileggi({ cerca: chiesto }, trovati?.eventi.length ?? 0) : null
    if (chiesto === cerca.trim()) trovati = pagina // ignora le risposte arrivate in ritardo
  }

  const inCarico = new Set<string>()
  async function carica(verso: 'futuro' | 'passato' | 'trovati') {
    if (inCarico.has(verso)) return
    inCarico.add(verso)
    try {
      if (verso === 'futuro' && futuro.altri) {
        const p = await continua(futuro, FUTURO)
        await senzaSalti(() => (futuro = p))
      } else if (verso === 'passato' && passato.altri) {
        passato = await continua(passato, PASSATO)
      } else if (verso === 'trovati' && trovati?.altri) {
        const chiesto = cerca.trim()
        const p = await continua(trovati, { cerca: chiesto })
        if (chiesto === cerca.trim()) trovati = p
      }
    } finally {
      inCarico.delete(verso)
    }
  }

  // Carica da solo quando il pulsante "Mostra altri" si avvicina allo schermo.
  function automatico(nodo: HTMLElement) {
    const osservatore = new IntersectionObserver(([v]) => v?.isIntersecting && nodo.click(), {
      root: principale,
      rootMargin: '600px 0px',
    })
    osservatore.observe(nodo)
    return () => osservatore.disconnect()
  }

  async function vaiA(data: string) {
    if (!data) return
    const oggi = chiaveGiorno(new Date())
    if (data === oggi) return vaiAdesso()
    const fine = new Date(`${data}T23:59:59.999`)
    const ultimo = (p: api.Pagina) => new Date(p.eventi.at(-1)?.quando ?? 0)
    if (data > oggi) {
      let p = futuro
      while (p.altri && ultimo(p) <= fine) p = await continua(p, FUTURO)
      futuro = p
    } else {
      let p = passato
      while (p.altri && ultimo(p) > fine) p = await continua(p, PASSATO)
      passato = p
    }
    await tick()
    const voci = [...principale.querySelectorAll<HTMLElement>('article')]
    const voce = voci.find((v) => new Date(v.dataset.quando!) <= fine) ?? voci.at(-1)
    // Il titolo del giorno sta subito sopra l'evento.
    const titolo = voce?.previousElementSibling
    ;(titolo?.tagName === 'H2' ? titolo : voce)?.scrollIntoView({ block: 'start' })
  }

  async function salvato(evento: api.Evento, nuovo: boolean) {
    if (nuovo) cerca = ''
    else if (aperta) aperta = evento.id
    await ricarica()
    if (!trovati && !document.getElementById(evento.id)) await vaiA(chiaveGiorno(new Date(evento.quando)))
    await tick()
    document.getElementById(evento.id)?.scrollIntoView({ block: 'nearest' })
  }

  async function apriModulo(azione: () => void) {
    moduloAperto = true
    await tick() // un campo nascosto non può ricevere il cursore
    azione()
  }

  async function chiudi(evento: api.Evento, azione: Promise<unknown>) {
    await azione
    aperta = null
    modulo.lascia(evento.id)
    await ricarica()
  }

  // L'eliminazione è definitiva: parte solo quando scade il tempo per annullare.
  async function rimanda(e: Eliminazione) {
    await confermaElimina()
    eliminazione = e
    timerElimina = window.setTimeout(() => prova(confermaElimina), ATTESA_ANNULLA)
  }

  async function confermaElimina() {
    clearTimeout(timerElimina)
    const e = eliminazione
    if (!e) return
    try {
      await e.esegui()
      await ricarica()
    } finally {
      if (eliminazione === e) eliminazione = null
    }
  }

  function annullaElimina() {
    clearTimeout(timerElimina)
    eliminazione = null
  }

  async function elimina(evento: api.Evento, ambito: api.Ambito) {
    const tolti = ambito === 'questa'
      ? [evento]
      : futuro.eventi.filter((e) => e.serie === evento.serie && e.quando >= evento.quando)
    await rimanda({
      testo: `${ambito === 'questa' ? 'Eliminato' : 'Ricorrenza terminata'}: ${evento.testo}`,
      nascosti: new Set([evento.id, ...tolti.map((e) => e.id)]),
      esegui: () => api.elimina(evento.id, ambito),
    })
    aperta = null
    modulo.lascia(evento.id)
  }

  const eliminaAllegato = (a: api.Allegato) =>
    rimanda({ testo: `Eliminato: ${a.nome}`, nascosti: new Set([a.id]), esegui: () => api.eliminaAllegato(a.id) })

  async function allega(evento: api.Evento, file: File[]) {
    try {
      for (const f of file) await api.allega(evento.id, f)
    } finally {
      await ricarica()
    }
  }

  const vaiAdesso = () => fascia?.scrollIntoView({ block: 'center' })

  // Aggiorna il mese in alto e il pulsante "Adesso".
  function guardaDove() {
    const voce = primoVisibile()
    const d = voce ? new Date(voce.dataset.quando!) : adesso
    const nome = d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
    mese = nome[0]!.toUpperCase() + nome.slice(1)
    if (!fascia) return
    const f = fascia.getBoundingClientRect()
    const p = principale.getBoundingClientRect()
    direzione = f.bottom <= p.top ? 'su' : f.top >= p.bottom ? 'giu' : null
  }

  $effect(() => {
    void [inAlto, inBasso, fascia, trovati]
    guardaDove()
  })

  let timerCerca = 0
  function digita() {
    clearTimeout(timerCerca)
    timerCerca = window.setTimeout(() => prova(aggiornaRicerca), 200)
  }

  onMount(() => {
    prova(ricarica).then(tick).then(vaiAdesso)
    const orologio = setInterval(() => (adesso = new Date()), 10_000)
    return () => clearInterval(orologio)
  })
</script>

<svelte:window onresize={guardaDove} />
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && prova(ricarica)} />

{#snippet dettaglio(evento: api.Evento)}
  {#key evento.id}
    <Dettaglio
      {evento}
      {adesso}
      {nascosti}
      conserva={() => prova(() => chiudi(evento, api.conserva(evento.id)))}
      rinvia={(r) => prova(() => chiudi(evento, api.rinvia(evento.id, r)))}
      modifica={(ambito) => {
        apriModulo(() => modulo.modifica(evento, ambito))
        if (!largo.current) aperta = null
      }}
      elimina={(ambito) => prova(() => elimina(evento, ambito))}
      allega={(file) => prova(() => allega(evento, file))}
      eliminaAllegato={(a) => prova(() => eliminaAllegato(a))}
    />
  {/key}
{/snippet}

{#snippet voce(evento: api.Evento, precedente: api.Evento | undefined, distanza: number, risultato: boolean)}
  <Voce
    {evento}
    {adesso}
    {risultato}
    giorno={risultato ? null : giorno(evento, precedente)}
    {distanza}
    aperta={aperta === evento.id}
    apri={() => (aperta = aperta === evento.id ? null : evento.id)}
  >
    {#if aperta === evento.id && !largo.current}{@render dettaglio(evento)}{/if}
  </Voce>
{/snippet}

{#snippet altri(verso: 'futuro' | 'passato' | 'trovati')}
  <button class="altri" {@attach automatico} onclick={() => prova(() => carica(verso))}>Mostra altri</button>
{/snippet}

<div class="colonna">
  <header>
    <input id="cerca" type="search" aria-label="Cerca" placeholder="Cerca testo o #tag" bind:value={cerca} oninput={digita} />
    {#if !trovati}
      <div class="mese">
        <button onclick={() => scegliData?.showPicker()} aria-label="{mese}, vai a una data">{mese} ▾</button>
        <input type="date" tabindex="-1" aria-label="Vai alla data" bind:this={scegliData} onchange={(e) => { const d = e.currentTarget.value; prova(() => vaiA(d)) }} />
      </div>
    {/if}
  </header>

  <main bind:this={principale} onscroll={guardaDove}>
    {#if trovati}
      <section class="passato ricerca">
        {#each risultati as evento, i (evento.id)}
          {@render voce(evento, risultati[i - 1], distanzaRisultati(evento, risultati[i - 1]), true)}
        {:else}
          <p>Nessun evento trovato</p>
        {/each}
        {#if trovati.altri}{@render altri('trovati')}{/if}
      </section>
    {:else}
      <section class="futuro">
        {#if futuro.altri}{@render altri('futuro')}{/if}
        {#each inAlto as evento, i (evento.id)}
          {@render voce(evento, inAlto[i - 1], i ? spazio(momento(inAlto[i - 1]), momento(evento)) : 0, false)}
        {:else}
          <p>Niente in programma</p>
        {/each}
        <div style:height="{spazioAdesso}px"></div>
      </section>
      <div class="adesso" bind:this={fascia}>
        <time>{nomeOra(adesso)}</time>
        <span>Adesso</span>
      </div>
      <section class="passato">
        {#each inBasso as evento, i (evento.id)}
          {@render voce(evento, inBasso[i - 1] ?? inAlto.at(-1), spazio(momento(inBasso[i - 1]), momento(evento)), false)}
        {:else}
          <p>Il registro è vuoto</p>
        {/each}
        {#if passato.altri}{@render altri('passato')}{/if}
      </section>
    {/if}
  </main>

  <footer>
    <div class="galleggianti">
      {#if !trovati && direzione}
        <button class="vai-adesso" onclick={vaiAdesso}>{direzione === 'su' ? '↑' : '↓'} Adesso</button>
      {/if}
      {#if !largo.current && !moduloAperto}
        <button class="nuovo" aria-label="Aggiungi" onclick={() => apriModulo(modulo.scrivi)}>
          <svg viewBox="0 0 24 24" width="28" height="28" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      {/if}
    </div>
    {#if eliminazione}
      <div class="avviso" role="status">
        <span>{eliminazione.testo}</span>
        <button onclick={annullaElimina}>Annulla</button>
      </div>
    {/if}
    {#if errore}
      <div class="avviso" role="alert">
        <span>{errore}</span>
        <button onclick={() => (errore = '')}>Chiudi</button>
      </div>
    {/if}
    <div hidden={!largo.current && !moduloAperto}>
      <Modulo
        bind:this={modulo}
        {adesso}
        {salvato}
        {prova}
        chiudi={largo.current ? null : () => (moduloAperto = false)}
      />
    </div>
  </footer>
</div>

{#if largo.current}
  <aside>
    {#if scelto}
      <h1>{scelto.testo}</h1>
      <p>{nomeGiorno(new Date(scelto.quando), adesso)}, {nomeOra(new Date(scelto.quando))}</p>
      {#if scelto.tag.length}<p>{scelto.tag.map((t) => `#${t}`).join(' ')}</p>{/if}
      {@render dettaglio(scelto)}
    {:else}
      <p>Scegli un evento per vederlo qui.</p>
    {/if}
  </aside>
{/if}
