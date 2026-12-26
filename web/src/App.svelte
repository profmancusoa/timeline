<script lang="ts">
  import { onMount, tick } from 'svelte'
  import * as api from './api.ts'
  import { chiaveGiorno, componiData, nomeGiorno, nomeOra, separaTag } from './testo.ts'
  import Voce from './Voce.svelte'

  const PAGINA = 50
  const VUOTA: api.Pagina = { eventi: [], altri: null }
  const ATTESA_ANNULLA = 5000

  let adesso = $state(new Date())
  let futuro = $state(VUOTA) // task aperti, dal più vicino al più lontano
  let passato = $state(VUOTA) // registro, dal più recente
  let trovati = $state<api.Pagina | null>(null)
  let cerca = $state('')
  let riga = $state('')
  let data = $state('')
  let ora = $state('')
  let inModifica = $state<api.Evento | null>(null)
  let campoRiga: HTMLInputElement
  let aperta = $state<string | null>(null)
  let errore = $state('')
  let daEliminare = $state<api.Evento | null>(null)
  let timerElimina = 0
  let fascia = $state<HTMLElement>()
  let direzione = $state<'su' | 'giu' | null>(null)

  const visibile = (e: api.Evento) => e.id !== daEliminare?.id
  const inAlto = $derived(futuro.eventi.filter(visibile).reverse())
  const inBasso = $derived(passato.eventi.filter(visibile))
  const risultati = $derived(trovati?.eventi.filter(visibile) ?? [])

  const interpretazione = $derived.by(() => {
    try {
      const quando = componiData(data, ora, adesso)
      if (!quando) return 'Registro, adesso'
      const daFare = inModifica && dataInvariata(inModifica) ? inModifica.stato === 'aperto' : quando > adesso
      return `${daFare ? 'Da fare' : 'Registro'}: ${nomeGiorno(quando, adesso)}, ${nomeOra(quando)}`
    } catch (e) {
      return (e as Error).message
    }
  })

  // Il giorno si scrive solo quando cambia rispetto all'evento precedente.
  function giorno(evento: api.Evento, precedente: api.Evento | undefined): string | null {
    const d = new Date(evento.quando)
    if (precedente && chiaveGiorno(new Date(precedente.quando)) === chiaveGiorno(d)) return null
    return nomeGiorno(d, adesso)
  }

  async function prova(azione: () => Promise<void>) {
    try {
      await azione()
      errore = ''
    } catch (e) {
      errore = (e as Error).message
    }
  }

  const limite = (p: api.Pagina) => String(Math.min(200, Math.max(PAGINA, p.eventi.length)))

  async function ricarica() {
    adesso = new Date()
    const nuovi = await Promise.all([
      api.elenca({ stato: 'aperto', dopo: '1970-01-01', limite: limite(futuro) }),
      api.elenca({ stato: 'registrato', limite: limite(passato) }),
    ])
    ;[futuro, passato] = nuovi
    await aggiornaRicerca()
  }

  async function aggiornaRicerca() {
    const chiesto = cerca.trim()
    const pagina = chiesto ? await api.elenca({ cerca: chiesto, limite: String(PAGINA) }) : null
    if (chiesto === cerca.trim()) trovati = pagina // ignora le risposte arrivate in ritardo
  }

  async function altroFuturo() {
    const p = await api.elenca({ stato: 'aperto', dopo: futuro.altri! })
    futuro = { eventi: [...futuro.eventi, ...p.eventi], altri: p.altri }
  }

  async function altroPassato() {
    const p = await api.elenca({ stato: 'registrato', prima: passato.altri! })
    passato = { eventi: [...passato.eventi, ...p.eventi], altri: p.altri }
  }

  async function altriTrovati() {
    const chiesto = cerca.trim()
    const p = await api.elenca({ cerca: chiesto, prima: trovati!.altri! })
    if (trovati && chiesto === cerca.trim()) trovati = { eventi: [...trovati.eventi, ...p.eventi], altri: p.altri }
  }

  // I campi non hanno i secondi: se non sono stati toccati, la data non va
  // rimandata, altrimenti cambierebbe comunque.
  function dataInvariata(evento: api.Evento): boolean {
    const d = new Date(evento.quando)
    return data === chiaveGiorno(d) && ora === nomeOra(d)
  }

  async function salva() {
    const quando = componiData(data, ora, new Date())
    let salvato: api.Evento
    if (inModifica) {
      const nuovaData = dataInvariata(inModifica) ? undefined : (quando ?? new Date()).toISOString()
      salvato = await api.modifica(inModifica.id, { ...separaTag(riga), ...(nuovaData && { quando: nuovaData }) })
    } else {
      salvato = await api.crea({ ...separaTag(riga), ...(quando && { quando: quando.toISOString() }) })
      cerca = ''
    }
    svuota()
    await ricarica()
    await tick()
    document.getElementById(salvato.id)?.scrollIntoView({ block: 'nearest' })
  }

  function svuota() {
    riga = data = ora = ''
    inModifica = null
  }

  function modifica(evento: api.Evento) {
    const d = new Date(evento.quando)
    inModifica = evento
    riga = [evento.testo, ...evento.tag.map((t) => `#${t}`)].join(' ')
    data = chiaveGiorno(d)
    ora = nomeOra(d)
    aperta = null
    campoRiga.focus()
  }

  async function conserva(id: string) {
    await api.conserva(id)
    if (inModifica?.id === id) svuota()
    aperta = null
    await ricarica()
  }

  // L'eliminazione è definitiva: parte solo quando scade il tempo per annullare.
  async function elimina(evento: api.Evento) {
    await confermaElimina()
    daEliminare = evento
    aperta = null
    if (inModifica?.id === evento.id) svuota()
    timerElimina = window.setTimeout(() => prova(confermaElimina), ATTESA_ANNULLA)
  }

  async function confermaElimina() {
    clearTimeout(timerElimina)
    const evento = daEliminare
    if (!evento) return
    try {
      await api.elimina(evento.id)
      await ricarica()
    } finally {
      if (daEliminare === evento) daEliminare = null
    }
  }

  function annullaElimina() {
    clearTimeout(timerElimina)
    daEliminare = null
  }

  const vaiAdesso = () => fascia?.scrollIntoView({ block: 'center' })

  // Il pulsante "Adesso" compare quando la fascia esce dallo schermo.
  $effect(() => {
    if (!fascia) return
    const osservatore = new IntersectionObserver(([v]) => {
      if (!v || v.isIntersecting) direzione = null
      else direzione = v.boundingClientRect.top < (v.rootBounds?.top ?? 0) ? 'su' : 'giu'
    }, { root: fascia.closest('main') })
    osservatore.observe(fascia)
    return () => osservatore.disconnect()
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

<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && prova(ricarica)} />

{#snippet voce(evento: api.Evento, precedente: api.Evento | undefined)}
  <Voce
    {evento}
    {adesso}
    giorno={giorno(evento, precedente)}
    aperta={aperta === evento.id}
    apri={() => (aperta = aperta === evento.id ? null : evento.id)}
    conserva={() => prova(() => conserva(evento.id))}
    modifica={() => modifica(evento)}
    elimina={() => prova(() => elimina(evento))}
  />
{/snippet}

<header>
  <input type="search" aria-label="Cerca" placeholder="Cerca testo o #tag" bind:value={cerca} oninput={digita} />
</header>

<main>
  {#if trovati}
    <section class="passato">
      {#each risultati as evento, i (evento.id)}
        {@render voce(evento, risultati[i - 1])}
      {:else}
        <p>Nessun evento trovato</p>
      {/each}
      {#if trovati.altri}<button class="altri" onclick={() => prova(altriTrovati)}>Mostra altri</button>{/if}
    </section>
  {:else}
    <section class="futuro">
      {#if futuro.altri}<button class="altri" onclick={() => prova(altroFuturo)}>Mostra altri</button>{/if}
      {#each inAlto as evento, i (evento.id)}
        {@render voce(evento, inAlto[i - 1])}
      {:else}
        <p>Niente in programma</p>
      {/each}
    </section>
    <div class="adesso" bind:this={fascia}>
      <time>{nomeOra(adesso)}</time>
      <span>Adesso</span>
    </div>
    <section class="passato">
      {#each inBasso as evento, i (evento.id)}
        {@render voce(evento, inBasso[i - 1] ?? inAlto.at(-1))}
      {:else}
        <p>Il registro è vuoto</p>
      {/each}
      {#if passato.altri}<button class="altri" onclick={() => prova(altroPassato)}>Mostra altri</button>{/if}
    </section>
  {/if}
</main>

<footer>
  {#if !trovati && direzione}
    <button class="vai-adesso" onclick={vaiAdesso}>{direzione === 'su' ? '↑' : '↓'} Adesso</button>
  {/if}
  {#if daEliminare}
    <div class="avviso" role="status">
      <span>Eliminato: {daEliminare.testo}</span>
      <button onclick={annullaElimina}>Annulla</button>
    </div>
  {/if}
  {#if errore}<div class="avviso" role="alert">{errore}</div>{/if}
  <form onsubmit={(e) => { e.preventDefault(); prova(salva) }}>
    <output>{inModifica ? 'Modifica. ' : ''}{interpretazione}</output>
    <input
      class="riga"
      aria-label={inModifica ? 'Modifica evento' : 'Nuovo evento'}
      placeholder="Scrivi qui… #tag"
      required
      maxlength="1000"
      bind:value={riga}
      bind:this={campoRiga}
    />
    <input type="date" aria-label="Data, facoltativa" bind:value={data} />
    <input type="time" aria-label="Ora, facoltativa" bind:value={ora} />
    <button>Salva</button>
    {#if inModifica}<button type="button" class="annulla" onclick={svuota}>Annulla</button>{/if}
  </form>
</footer>
