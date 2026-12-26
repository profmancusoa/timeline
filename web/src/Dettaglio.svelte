<script lang="ts">
  import { indirizzoAllegato, type Allegato, type Ambito, type Evento, type Rinvio } from './api.ts'
  import { chiaveGiorno, nomeDimensione } from './testo.ts'

  interface Props {
    evento: Evento
    adesso: Date
    nascosti: Set<string>
    conserva: () => void
    rinvia: (r: Rinvio) => void
    modifica: (ambito: Ambito) => void
    elimina: (ambito: Ambito) => void
    allega: (file: File[]) => void
    eliminaAllegato: (a: Allegato) => void
  }
  let { evento, adesso, nascosti, conserva, rinvia, modifica, elimina, allega, eliminaAllegato }: Props = $props()

  let pannello = $state<'rinvia' | 'modifica' | null>(null)
  let altroOrario = $state('')

  const daFare = $derived(evento.stato === 'aperto')
  const quando = $derived(new Date(evento.quando))
  // Rinviare ha senso solo per oggi: per i giorni dopo c'è Modifica.
  const rinviabile = $derived(daFare && chiaveGiorno(quando) <= chiaveGiorno(adesso))
  const stasera = $derived(new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate(), 20))
  const allegati = $derived(evento.allegati.filter((a) => !nascosti.has(a.id)))

  const apri = (p: typeof pannello) => (pannello = pannello === p ? null : p)
</script>

<div class="dettaglio">
  {#if evento.nota}<p class="nota">{evento.nota}</p>{/if}

  {#if allegati.length}
    <ul class="allegati">
      {#each allegati as a (a.id)}
        <li>
          <a href={indirizzoAllegato(a.id)} target="_blank" rel="noopener">
            {#if /^image\/(jpeg|png|webp|gif)$/.test(a.tipo)}
              <img src={indirizzoAllegato(a.id)} alt="" loading="lazy" />
            {/if}
            <span>{a.nome} <small>{nomeDimensione(a.dimensione)}</small></span>
          </a>
          <button aria-label="Elimina allegato {a.nome}" onclick={() => eliminaAllegato(a)}>×</button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="azioni">
    {#if daFare}<button class="conserva" onclick={conserva}>Conserva</button>{/if}
    <button onclick={() => elimina('questa')}>Elimina</button>
    {#if rinviabile}
      <button aria-expanded={pannello === 'rinvia'} onclick={() => apri('rinvia')}>Rinvia</button>
    {/if}
    <button
      aria-expanded={daFare && evento.ripeti ? pannello === 'modifica' : undefined}
      onclick={() => (daFare && evento.ripeti ? apri('modifica') : modifica('questa'))}>Modifica</button
    >
    <label class="pulsante">
      Allega
      <input
        type="file"
        multiple
        onchange={(e) => {
          allega([...(e.currentTarget.files ?? [])])
          e.currentTarget.value = ''
        }}
      />
    </label>
  </div>

  {#if pannello === 'rinvia' && rinviabile}
    <div class="azioni pannello" role="group" aria-label="Rinvia">
      <button onclick={() => rinvia({ minuti: 10 })}>10 min</button>
      <button onclick={() => rinvia({ minuti: 30 })}>30 min</button>
      {#if stasera > adesso && stasera > quando}
        <button onclick={() => rinvia({ a: 'stasera' })}>Stasera</button>
      {/if}
      <button onclick={() => rinvia({ a: 'domani' })}>Domani</button>
      <form
        onsubmit={(e) => {
          e.preventDefault()
          rinvia({ quando: new Date(altroOrario).toISOString() })
        }}
      >
        <input type="datetime-local" aria-label="Altro orario" required bind:value={altroOrario} />
        <button>Rinvia a questo orario</button>
      </form>
    </div>
  {:else if pannello === 'modifica'}
    <div class="azioni pannello" role="group" aria-label="Modifica ricorrenza">
      <button onclick={() => modifica('questa')}>Solo questa volta</button>
      <button onclick={() => modifica('successive')}>Da qui in avanti</button>
      <button onclick={() => elimina('successive')}>Termina ricorrenza</button>
    </div>
  {/if}
</div>
