package io.github.profmancusoa.timeline

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.VibratorManager

/**
 * Prima vibra e lampeggia, poi suona anche, finché non si risponde.
 * In silenzioso non suona.
 */
class SuonaService : Service() {
    private var attivo = false
    private var consegne = 0
    private var suono: MediaPlayer? = null
    private val vibrazione by lazy { getSystemService(VibratorManager::class.java).defaultVibrator }
    private val attesa = Handler(Looper.getMainLooper())

    override fun onBind(i: Intent?) = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val v = inCorso
        if (v == null) {
            if (consegne == 0) stopSelf()
            return START_NOT_STICKY
        }
        when (i?.action) {
            CONSERVA -> rispondi(v, Scelta.CONSERVA)
            ELIMINA -> rispondi(v, Scelta.ELIMINA)
            RINVIA -> rispondi(v, Scelta.RINVIA, i.getLongExtra("a", System.currentTimeMillis() + 10 * MINUTO))
            ZITTO -> {
                zitto()
                scade(MINUTO) // il tempo di scegliere un orario
            }
            else -> comincia(v)
        }
        return START_NOT_STICKY
    }

    private fun comincia(v: Voce) {
        startForeground(1, notifica(v), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        if (attivo) return
        attivo = true
        @Suppress("DEPRECATION")
        vibrazione.vibrate(VibrationEffect.createWaveform(longArrayOf(0, ACCESO, SPENTO), 0), sveglia)
        lampeggia(true)
        attesa.postDelayed(::suona, SOLO_VIBRAZIONE)
        scade(SOLO_VIBRAZIONE + SUONO)
    }

    /** Senza risposta il task resta com'è: il prossimo tentativo è già prenotato. */
    private fun scade(tra: Long) {
        attesa.postDelayed({
            Archivio.annota(this, "nessuna risposta")
            stopSelf()
        }, tra)
    }

    /**
     * Smette di suonare, ma il servizio resta attivo finché il server non ha ricevuto
     * la risposta: chiuso prima, Android congelerebbe l'app e la consegna con lei.
     */
    private fun rispondi(v: Voce, scelta: Scelta, a: Long = 0) {
        zitto()
        attivo = false
        inCorso = null
        schermata?.finish()
        val ritardo = Sveglia.rispondi(this, v, scelta, a)
        if (v.id == Archivio.PROVA) {
            if (consegne == 0) stopSelf()
            return
        }
        startForeground(1, conferma(v, scelta), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        sveglio(this)
        consegne++
        Sincronia.subito(this, ritardo) {
            mainExecutor.execute {
                consegne--
                if (consegne == 0 && inCorso == null) stopSelf()
            }
        }
    }

    private fun conferma(v: Voce, scelta: Scelta): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel("conferme", "Conferme", NotificationManager.IMPORTANCE_DEFAULT).apply { setSound(null, null) },
        )
        val fatto = when (scelta) {
            Scelta.CONSERVA -> "Conservato"
            Scelta.ELIMINA -> "Eliminato"
            Scelta.RINVIA -> "Rinviato"
        }
        val n = Notification.Builder(this, "conferme").setSmallIcon(R.drawable.notifica).setColor(getColor(R.color.accento))
            .setContentTitle("$fatto: ${v.testo}")
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        if (scelta == Scelta.ELIMINA) {
            val annulla = PendingIntent.getBroadcast(
                this, 0, Intent(this, AllarmeReceiver::class.java).setAction(Sveglia.ANNULLA).putExtra("id", v.id),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            n.addAction(Notification.Action.Builder(null, "Annulla", annulla).build())
        }
        return n.build()
    }

    private fun zitto() {
        attesa.removeCallbacksAndMessages(null)
        suono?.release()
        suono = null
        vibrazione.cancel()
        schermata?.lampo(false)
    }

    /** Lo schermo, a ritmo con la vibrazione. */
    private fun lampeggia(acceso: Boolean) {
        schermata?.lampo(acceso)
        attesa.postDelayed({ lampeggia(!acceso) }, if (acceso) ACCESO else SPENTO)
    }

    private fun suona() {
        if (getSystemService(AudioManager::class.java).ringerMode != AudioManager.RINGER_MODE_NORMAL) {
            return
        }
        suono = MediaPlayer().apply {
            setAudioAttributes(sveglia)
            resources.openRawResourceFd(R.raw.allarme).use { setDataSource(it) }
            isLooping = true
            prepare()
        }
        alza(1)
        suono?.start()
    }

    /** Volume in dieci passi, uno al secondo. */
    private fun alza(passo: Int) {
        suono?.setVolume(passo / 10f, passo / 10f)
        if (passo < 10) attesa.postDelayed({ alza(passo + 1) }, 1_000)
    }

    override fun onDestroy() {
        zitto()
        schermata?.finish()
        inCorso = null
        Sveglia.programma(this)
        blocco?.let { if (it.isHeld) it.release() }
    }

    private fun notifica(v: Voce): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CANALE, "Allarmi", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(null, null) // suono e vibrazione li gestisce il servizio
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            },
        )
        val apri = PendingIntent.getActivity(
            this, 1, Intent(this, AllarmeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE,
        )
        fun azione(nome: String, codice: String) = Notification.Action.Builder(
            null, nome, PendingIntent.getService(this, 0, risposta(this, codice), PendingIntent.FLAG_IMMUTABLE),
        ).build()
        return Notification.Builder(this, CANALE)
            .setSmallIcon(R.drawable.notifica)
            .setColor(getColor(R.color.accento))
            .setContentTitle(v.testo)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(apri)
            .setFullScreenIntent(apri, true)
            .addAction(azione("Conserva", CONSERVA))
            .addAction(azione("Elimina", ELIMINA))
            .addAction(azione("Rinvia 10 min", RINVIA))
            .build()
    }

    companion object {
        const val CONSERVA = "conserva"
        const val ELIMINA = "elimina"
        const val RINVIA = "rinvia"
        const val ZITTO = "zitto"
        private const val CANALE = "allarmi"
        private const val ACCESO = 700L
        private const val SPENTO = 500L
        private const val SOLO_VIBRAZIONE = 30_000L
        private const val SUONO = 15_000L

        // USAGE_ALARM usa il volume della sveglia, anche con "Non disturbare".
        private val sveglia = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        private var blocco: PowerManager.WakeLock? = null

        /** La schermata aperta, da chiudere quando l'allarme finisce. */
        var schermata: AllarmeActivity? = null

        /** Il task che sta suonando. */
        @Volatile var inCorso: Voce? = null

        fun risposta(c: Context, azione: String): Intent = Intent(c, SuonaService::class.java).setAction(azione)

        /** Si ferma da solo se nel frattempo il task è stato chiuso altrove. */
        fun controlla(c: Context) {
            val v = inCorso ?: return
            if (Archivio.voci(c).none { it.id == v.id }) c.stopService(Intent(c, SuonaService::class.java))
        }

        fun avvia(c: Context, v: Voce) {
            inCorso = v
            sveglio(c)
            c.startForegroundService(Intent(c, SuonaService::class.java))
        }

        /** Il telefono non deve riaddormentarsi finché l'allarme non è chiuso e consegnato. */
        private fun sveglio(c: Context) {
            blocco?.let { if (it.isHeld) it.release() }
            blocco = c.getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "timeline:allarme")
                .apply { acquire(SOLO_VIBRAZIONE + SUONO + MINUTO) }
        }
    }
}
