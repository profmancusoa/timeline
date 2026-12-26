<script lang="ts">
  import type { Evento } from './api.ts'
  import { nomeOra } from './testo.ts'

  interface Props {
    evento: Evento
    giorno: string | null
    adesso: Date
    aperta: boolean
    apri: () => void
    conserva: () => void
    modifica: () => void
    elimina: () => void
  }
  let { evento, giorno, adesso, aperta, apri, conserva, modifica, elimina }: Props = $props()

  const quando = $derived(new Date(evento.quando))
  const daFare = $derived(evento.stato === 'aperto')
  const dettagli = $derived(
    [
      daFare && quando <= adesso && 'Scaduto',
      evento.rinvii > 0 && `Rinviato ${evento.rinvii} ${evento.rinvii === 1 ? 'volta' : 'volte'}`,
      ...evento.tag.map((t) => `#${t}`),
    ]
      .filter(Boolean)
      .join(' '),
  )
</script>

{#if giorno}
  <h2>{giorno}</h2>
{/if}
<article id={evento.id} class={{ 'da-fare': daFare }}>
  <time datetime={evento.quando}>{nomeOra(quando)}</time>
  <div class="contenuto">
    <button class="testo" aria-expanded={aperta} onclick={apri}>
      {evento.testo}
      {#if dettagli}<small>{dettagli}</small>{/if}
    </button>
    {#if aperta}
      <div class="azioni">
        {#if daFare}<button class="conserva" onclick={conserva}>Conserva</button>{/if}
        <button onclick={modifica}>Modifica</button>
        <button onclick={elimina}>Elimina</button>
      </div>
    {/if}
  </div>
</article>
