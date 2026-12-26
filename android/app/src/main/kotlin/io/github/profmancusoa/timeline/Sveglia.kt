package io.github.profmancusoa.timeline

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

object Sveglia {
    private const val ATTESA_ANNULLA = 10_000L
    const val ANNULLA = "annulla"

    /** Affida al sistema il primo allarme in scadenza. Va richiamata a ogni cambiamento. */
    fun programma(c: Context) {
        val sistema = c.getSystemService(AlarmManager::class.java)
        val scatta = PendingIntent.getBroadcast(
            c, 0, Intent(c, AllarmeReceiver::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val voce = Archivio.voci(c).minByOrNull { it.prossimo }
        Archivio.annotaProssimo(c, voce)
        if (voce == null) return sistema.cancel(scatta)
        val apri = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        sistema.setAlarmClock(
            AlarmManager.AlarmClockInfo(maxOf(voce.prossimo, System.currentTimeMillis() + 1_000), apri), scatta,
        )
    }

    /** Restituisce quanto aspettare prima della consegna: il tempo per annullare un Elimina. */
    fun rispondi(c: Context, v: Voce, scelta: Scelta, a: Long): Long {
        val adesso = System.currentTimeMillis()
        val attesa = if (scelta == Scelta.ELIMINA) ATTESA_ANNULLA else 0
        Archivio.rispondi(c, Risposta(v, scelta, a, adesso, adesso + attesa))
        Archivio.annota(c, "${scelta.name.lowercase()}: ${v.testo}" + if (a > 0) " alle ${Archivio.ora(a)}" else "")
        programma(c)
        return attesa
    }
}

class AllarmeReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val adesso = System.currentTimeMillis()
        if (i.action == Sveglia.ANNULLA) {
            Archivio.ripristina(c, i.getStringExtra("id")!!, adesso)
            if (SuonaService.inCorso == null) c.stopService(Intent(c, SuonaService::class.java))
            return Sveglia.programma(c)
        }
        // Uno alla volta: il successivo parte quando questo finisce.
        val v = if (SuonaService.inCorso == null) Archivio.scatta(c, adesso) else null
        if (v != null) {
            Archivio.annota(c, "scatta, ritardo ${(adesso - v.prossimo) / 1000} s: ${v.testo}")
            SuonaService.avvia(c, v)
        }
        if (SuonaService.inCorso == null) Sveglia.programma(c)
    }
}

/** Android dimentica gli allarmi a ogni riavvio o aggiornamento. */
class RipristinoReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        Archivio.annota(c, i.action.orEmpty().substringAfterLast('.').lowercase())
        Sveglia.programma(c)
        if (i.action != Intent.ACTION_LOCKED_BOOT_COMPLETED) Sincronia.ogniTanto(c)
    }
}
