package io.github.profmancusoa.timeline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class RegoleTest {
    private fun t(s: String) = LocalDateTime.parse("2026-12-$s").atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
    private fun voce(id: String, quando: Long, prossimo: Long = quando) = Voce(id, id, emptyList(), quando, quando, prossimo)

    @Test fun `senza risposta riprova dopo 15 minuti, ma non di notte`() {
        assertEquals(t("26T16:15"), riprova(t("26T16:00")))
        assertEquals(t("26T21:59"), riprova(t("26T21:44")))
        assertEquals(t("27T07:00"), riprova(t("26T21:45")))
        assertEquals(t("27T07:00"), riprova(t("26T23:45")))
        assertEquals(t("27T07:00"), riprova(t("27T05:00")))
        assertEquals(t("27T07:05"), riprova(t("27T06:50")))
    }

    @Test fun `stasera e domani`() {
        assertEquals(t("26T20:00"), stasera(t("26T16:00")))
        assertNull(stasera(t("26T20:00")))
        assertEquals(t("27T09:15"), domani(t("26T16:00"), t("20T09:15")))
    }

    private val adesso = t("26T16:00")
    private fun unisci(locali: List<Voce>, remoti: List<Voce>, vararg coda: Pair<String, Scelta>) =
        unisci(locali, remoti, coda.toMap(), adesso).associate { it.id to it.prossimo }

    @Test fun `i task nuovi suonano alla loro ora, quelli scaduti da poco subito`() {
        val remoti = listOf(voce("domani", t("27T09:00")), voce("appena", t("26T15:50")), voce("vecchio", t("20T09:00")))
        assertEquals(mapOf("domani" to t("27T09:00"), "appena" to adesso, "vecchio" to t("26T16:15")), unisci(emptyList(), remoti))
    }

    @Test fun `il tentativo già prenotato resta, se il task non è stato spostato`() {
        val locali = listOf(voce("a", t("26T15:00"), t("26T16:10")), voce("b", t("26T15:00"), t("26T16:10")), voce("chiuso", t("28T10:00")))
        val remoti = listOf(voce("a", t("26T15:00")), voce("b", t("26T18:00")))
        assertEquals(mapOf("a" to t("26T16:10"), "b" to t("26T18:00")), unisci(locali, remoti))
    }

    @Test fun `le risposte non consegnate valgono più del server`() {
        val remoti = listOf(voce("fatto", t("26T15:00")), voce("via", t("26T15:00")), voce("dopo", t("26T15:00")))
        val locali = listOf(voce("dopo", t("26T20:00")))
        assertEquals(
            mapOf("dopo" to t("26T20:00")),
            unisci(locali, remoti, "fatto" to Scelta.CONSERVA, "via" to Scelta.ELIMINA, "dopo" to Scelta.RINVIA),
        )
    }
}
