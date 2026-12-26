package io.github.profmancusoa.timeline

import android.app.Activity
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.graphics.Color
import android.media.AudioManager
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * La schermata che compare quando l'allarme scatta, anche a telefono bloccato.
 * Un'app non può accendere e spegnere lo schermo: lo copre tutto e passa dal bianco al nero.
 */
class AllarmeActivity : Activity() {
    private lateinit var sfondo: View
    private lateinit var titolo: TextView
    private lateinit var scelte: LinearLayout

    override fun onCreate(stato: Bundle?) {
        super.onCreate(stato)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.attributes = window.attributes.apply { screenBrightness = 1f }
        // Il lampo passa anche sotto le barre di sistema. Nasconderle no: la prima
        // volta Android copre tutto con un avviso, pulsanti compresi.
        @Suppress("DEPRECATION")
        window.setDecorFitsSystemWindows(false)
        volumeControlStream = AudioManager.STREAM_ALARM
        val v = SuonaService.inCorso ?: return finish()
        sfondo = colonna(Color.BLACK) {
            gravity = Gravity.BOTTOM
            titolo = testo(v.testo, 34f)
            scelte = gruppo {
                scelta("Conserva") { rispondi(SuonaService.CONSERVA) }
                scelta("Elimina") { rispondi(SuonaService.ELIMINA) }
                scelta("Rinvia") { mostraRinvii(v) }
            }
        }
        setContentView(sfondo)
        SuonaService.schermata = this
    }

    private fun LinearLayout.scelta(nome: String, azione: () -> Unit) =
        pulsante(nome, 60, getColor(R.color.accento), azione = azione)

    private fun rispondi(azione: String) {
        startService(SuonaService.risposta(this, azione))
    }

    private fun rinvia(a: Long) {
        startService(SuonaService.risposta(this, SuonaService.RINVIA).putExtra("a", a))
    }

    /** Smette di suonare e lascia un minuto per scegliere. */
    private fun mostraRinvii(v: Voce) {
        rispondi(SuonaService.ZITTO)
        val adesso = System.currentTimeMillis()
        scelte.removeAllViews()
        scelte.scelta("10 minuti") { rinvia(System.currentTimeMillis() + 10 * MINUTO) }
        scelte.scelta("30 minuti") { rinvia(System.currentTimeMillis() + 30 * MINUTO) }
        stasera(adesso)?.let { scelte.scelta("Stasera alle 20") { rinvia(it) } }
        val domani = domani(adesso, v.previsto)
        scelte.scelta("Domani alle ${Archivio.ora(domani).substringAfter(' ').dropLast(3)}") { rinvia(domani) }
        scelte.scelta("Altro orario") { scegliOrario() }
    }

    private fun scegliOrario() {
        val adesso = LocalDateTime.now()
        DatePickerDialog(this, { _, anno, mese, giorno ->
            TimePickerDialog(this, { _, ore, minuti ->
                val a = LocalDateTime.of(anno, mese + 1, giorno, ore, minuti)
                if (a > LocalDateTime.now()) rinvia(a.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli())
                else Toast.makeText(this, "L'orario scelto è già passato", Toast.LENGTH_LONG).show()
            }, adesso.hour, adesso.minute, true).show()
        }, adesso.year, adesso.monthValue - 1, adesso.dayOfMonth).show()
    }

    fun lampo(acceso: Boolean) {
        sfondo.setBackgroundColor(if (acceso) Color.WHITE else Color.BLACK)
        titolo.setTextColor(if (acceso) Color.BLACK else Color.WHITE)
    }

    override fun onDestroy() {
        if (SuonaService.schermata === this) SuonaService.schermata = null
        super.onDestroy()
    }
}
