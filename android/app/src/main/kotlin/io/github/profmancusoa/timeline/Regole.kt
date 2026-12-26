package io.github.profmancusoa.timeline

import java.time.Instant
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/** Un task aperto. `prossimo` è quando suona: dopo `quando`, se non si è risposto. */
data class Voce(
    val id: String,
    val testo: String,
    val tag: List<String>,
    val quando: Long,
    val previsto: Long,
    val prossimo: Long = quando,
)

enum class Scelta { CONSERVA, ELIMINA, RINVIA }

const val MINUTO = 60_000L
private const val RIPROVA = 15 * MINUTO
private val SILENZIO_DA = LocalTime.of(22, 0)
private val SILENZIO_A = LocalTime.of(7, 0)

private fun locale(t: Long): LocalDateTime = LocalDateTime.ofInstant(Instant.ofEpochMilli(t), ZoneId.systemDefault())
private fun LocalDateTime.millis() = atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

/** Senza risposta si riprova dopo 15 minuti, ma non di notte. */
fun riprova(adesso: Long): Long {
    val t = locale(adesso + RIPROVA)
    return when {
        t.toLocalTime() >= SILENZIO_DA -> t.toLocalDate().plusDays(1).atTime(SILENZIO_A).millis()
        t.toLocalTime() < SILENZIO_A -> t.toLocalDate().atTime(SILENZIO_A).millis()
        else -> t.millis()
    }
}

/** Le 20 di oggi, o null se sono già passate. */
fun stasera(adesso: Long): Long? = locale(adesso).toLocalDate().atTime(20, 0).millis().takeIf { it > adesso }

/** Domani all'ora prevista in origine. */
fun domani(adesso: Long, previsto: Long): Long =
    locale(adesso).toLocalDate().plusDays(1).atTime(locale(previsto).toLocalTime()).millis()

/**
 * I task da tenere sul telefono dopo aver letto quelli del server.
 * Le risposte non ancora consegnate valgono più di ciò che dice il server.
 */
fun unisci(locali: List<Voce>, remoti: List<Voce>, inCoda: Map<String, Scelta>, adesso: Long): List<Voce> {
    val noti = locali.associateBy { it.id }
    return remoti.mapNotNull { r ->
        val nota = noti[r.id]
        when (inCoda[r.id]) {
            Scelta.CONSERVA, Scelta.ELIMINA -> null
            Scelta.RINVIA -> nota ?: r
            null -> r.copy(
                prossimo = when {
                    nota != null && nota.quando == r.quando -> nota.prossimo
                    r.quando > adesso -> r.quando
                    // Arrivato tardi: se è appena scaduto suona, altrimenti aspetta il giro dopo.
                    adesso - r.quando < RIPROVA -> adesso
                    else -> riprova(adesso)
                },
            )
        }
    }
}
