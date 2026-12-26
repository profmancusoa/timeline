<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Evento } from './api.ts'
  import { nomeOra, nomeRipeti } from './testo.ts'

  interface Props {
    evento: Evento
    adesso: Date
    giorno?: string | null
    risultato?: boolean // nella ricerca al posto dell'ora c'è la data
    distanza?: number
    aperta: boolean
    apri: () => void
    children?: Snippet
  }
  let { evento, adesso, giorno = null, risultato = false, distanza = 0, aperta, apri, children }: Props = $props()

  const quando = $derived(new Date(evento.quando))
  const daFare = $derived(evento.stato === 'aperto')
  const minuti = $derived(Math.ceil((+quando - +adesso) / 60_000))
  const dettagli = $derived(
    [
      daFare && minuti <= 0 && 'Scaduto',
      daFare && minuti > 0 && minuti < 60 && (minuti === 1 ? 'Tra 1 minuto' : `Tra ${minuti} minuti`),
      daFare && evento.ripeti && nomeRipeti(evento.ripeti),
      evento.rinvii > 0 && `Rinviato ${evento.rinvii} ${evento.rinvii === 1 ? 'volta' : 'volte'}`,
      evento.tag.map((t) => `#${t}`).join(' '),
      evento.allegati.length > 0 && `${evento.allegati.length} ${evento.allegati.length === 1 ? 'allegato' : 'allegati'}`,
    ].filter(Boolean),
  )
</script>

{#if giorno}
  <h2 style:margin-top="{distanza}px">{giorno}</h2>
{/if}
<article id={evento.id} data-quando={evento.quando} class={{ 'da-fare': daFare, aperta }} style:margin-top="{giorno ? 0 : distanza}px">
  <time datetime={evento.quando}>
    {#if risultato}
      {quando.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}
      <small>{quando.getFullYear()}</small>
    {:else}
      {nomeOra(quando)}
    {/if}
  </time>
  <div class="contenuto">
    <button class="testo" aria-expanded={aperta} onclick={apri}>
      {evento.testo}
      {#if dettagli.length}<small>{dettagli.join(' · ')}</small>{/if}
    </button>
    {@render children?.()}
  </div>
</article>
