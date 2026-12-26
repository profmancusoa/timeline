package io.github.profmancusoa.timeline

import android.Manifest
import android.app.Activity
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** Indirizzo del Raspberry, permessi e diagnosi. Si riapre tenendo premuta l'icona dell'app. */
class ImpostazioniActivity : Activity() {
    private lateinit var indirizzo: EditText
    private lateinit var esito: TextView
    private lateinit var timeline: Button
    private lateinit var controlli: TextView
    private lateinit var prossimi: TextView
    private lateinit var registro: TextView

    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        volumeControlStream = AudioManager.STREAM_ALARM
        setContentView(ScrollView(this).apply {
            isFillViewport = true
            addView(colonna(getColor(R.color.scuro)) {
                testo("Impostazioni", 26f)
                testo("Indirizzo del Raspberry", 16f)
                indirizzo = campo("http://100.x.y.z:8080").apply {
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                    setText(Archivio.server(context))
                }
                pulsante("Salva e collega") { collega() }
                esito = testo("", 16f, getColor(R.color.accento))
                timeline = pulsante("Apri la timeline", sfondo = getColor(R.color.accento)) {
                    startActivity(Intent(context, MainActivity::class.java))
                    finish()
                }

                testo("Permessi per gli allarmi", 20f)
                controlli = testo("", 16f)
                pulsante("Notifiche") {
                    apri(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
                }
                if (Build.MANUFACTURER.equals("Xiaomi", ignoreCase = true)) {
                    pulsante("Xiaomi: avvio automatico") {
                        apri(Intent().setComponent(ComponentName(
                            "com.miui.securitycenter",
                            "com.miui.permcenter.autostart.AutoStartManagementActivity",
                        )))
                    }
                    pulsante("Xiaomi: altre autorizzazioni") {
                        apri(Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", packageName))
                    }
                }
                pulsante("Batteria e dettagli app") { apri(dettagli()) }
                pulsante("Prova un allarme tra 1 minuto") { prova() }

                testo("Prossimi allarmi", 20f)
                prossimi = testo("", 16f)
                testo("Registro dell'app", 20f)
                pulsante("Svuota registro dell'app") {
                    Archivio.svuotaRegistro(context)
                    aggiorna()
                }
                registro = testo("", 14f)
            })
        })
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 0)
    }

    override fun onResume() {
        super.onResume()
        aggiorna()
    }

    override fun onRequestPermissionsResult(codice: Int, permessi: Array<String>, esiti: IntArray) = aggiorna()

    private fun aggiorna() {
        timeline.visibility = if (Archivio.server(this).isEmpty()) View.GONE else View.VISIBLE
        val audio = getSystemService(AudioManager::class.java)
        val notifiche = getSystemService(NotificationManager::class.java).areNotificationsEnabled()
        controlli.text = "Notifiche: ${if (notifiche) "attive" else "DISATTIVATE"}\n" +
            "Volume sveglia: ${audio.getStreamVolume(AudioManager.STREAM_ALARM)} su ${audio.getStreamMaxVolume(AudioManager.STREAM_ALARM)}"
        prossimi.text = elencoProssimi()
        registro.text = Archivio.registro(this).ifBlank { "Ancora vuoto" }
    }

    private fun collega() {
        var server = indirizzo.text.toString().trim().trimEnd('/')
        if ("://" !in server) server = "http://$server"
        esito.text = "Collegamento…"
        Thread {
            val errore = try {
                val risposta = Sincronia.chiama(this, "GET", "/api/salute", server = server)
                if ("\"ok\":true" in risposta) null else "Non è il server di Timeline"
            } catch (e: Exception) {
                "Non risponde: ${e.message}"
            }
            if (errore == null) Archivio.server(this, server)
            runOnUiThread {
                esito.text = errore ?: "Collegato"
                if (errore == null) Sincronia.subito(this) { runOnUiThread { aggiorna() } }
            }
        }.start()
    }

    private fun prova() {
        val tra = System.currentTimeMillis() + MINUTO
        Archivio.aggiungi(this, Voce(Archivio.PROVA, "Allarme di prova", emptyList(), tra, tra))
        Sveglia.programma(this)
        aggiorna()
    }

    private fun dettagli() = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))

    private fun apri(i: Intent) {
        try {
            startActivity(i)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "Schermata non trovata su questo telefono", Toast.LENGTH_LONG).show()
        } catch (_: SecurityException) {
            startActivity(dettagli())
        }
    }
}
