package io.github.profmancusoa.timeline

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Consegna le risposte al server e scarica i task aperti. Una alla volta, su un solo thread. */
object Sincronia {
    private const val OGNI_TANTO = 1
    private const val RECUPERO = 2
    private val fila = Executors.newSingleThreadScheduledExecutor()

    /** Chiamata dopo ogni sincronizzazione riuscita. */
    @Volatile var finita: (() -> Unit)? = null

    class Rifiutata(val codice: Int) : IOException("Il server ha risposto $codice")

    /** Con `tutto` consegna anche gli Elimina che si potrebbero ancora annullare. */
    fun subito(contesto: Context, ritardo: Long = 0, tutto: Boolean = false, esito: (Exception?) -> Unit = {}) {
        val c = contesto.applicationContext
        fila.schedule({ esito(esegui(c, tutto)) }, ritardo, TimeUnit.MILLISECONDS)
        // Se il sistema chiude l'app prima, o manca la rete, ci riprova lui.
        if (ritardo > 0) recupera(c, ritardo + 5_000)
    }

    fun ogniTanto(c: Context) {
        val sistema = c.getSystemService(JobScheduler::class.java)
        if (sistema.getPendingJob(OGNI_TANTO) == null) {
            sistema.schedule(lavoro(c, OGNI_TANTO).setPeriodic(15 * MINUTO).setPersisted(true).build())
        }
    }

    private fun recupera(c: Context, attesa: Long) {
        c.getSystemService(JobScheduler::class.java)
            .schedule(lavoro(c, RECUPERO).setMinimumLatency(attesa).setPersisted(true).build())
    }

    private fun lavoro(c: Context, id: Int) = JobInfo.Builder(id, ComponentName(c, SincroniaJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)

    private fun esegui(c: Context, tutto: Boolean): Exception? {
        if (Archivio.server(c).isEmpty()) return null
        var errore: Exception? = null
        val adesso = System.currentTimeMillis()
        // Una consegna fallita resta in coda, ma non deve impedire di ricevere i task nuovi.
        for (r in Archivio.coda(c).filter { tutto || it.dal <= adesso }) {
            try {
                consegna(c, r)
            } catch (e: Exception) {
                errore = e
                Archivio.annota(c, "non consegnato, riprovo: ${r.scelta.name.lowercase()} ${r.voce.testo} (${motivo(e)})")
            }
        }
        try {
            val remoti = scarica(c)
            Archivio.aggiorna(c, remoti, System.currentTimeMillis())
            Sveglia.programma(c)
            SuonaService.controlla(c)
            finita?.invoke()
        } catch (e: Exception) {
            errore = e
            Archivio.annota(c, "task non ricevuti: ${motivo(e)}")
        }
        val prima = Archivio.coda(c).minOfOrNull { it.dal }
        if (prima != null) recupera(c, maxOf(prima - System.currentTimeMillis(), 30_000))
        return errore
    }

    private fun motivo(e: Exception) = "${e.javaClass.simpleName} ${e.message}"

    private fun consegna(c: Context, r: Risposta) {
        val percorso = "/api/eventi/${r.voce.id}"
        try {
            when (r.scelta) {
                // Senza corpo Android dichiara un modulo web, che il server rifiuta (415).
                Scelta.ELIMINA -> chiama(c, "DELETE", percorso, JSONObject())
                Scelta.RINVIA -> chiama(c, "POST", "$percorso/rinvia", JSONObject().put("quando", iso(r.a)))
                Scelta.CONSERVA -> {
                    chiama(c, "POST", "$percorso/conserva", JSONObject())
                    // Consegnata in ritardo: vale l'ora in cui si è premuto.
                    if (System.currentTimeMillis() - r.data > MINUTO) {
                        chiama(c, "PATCH", percorso, JSONObject().put("quando", iso(r.data)))
                    }
                }
            }
        } catch (e: Rifiutata) {
            if (e.codice != 404 && e.codice != 409) throw e // resta in coda
            // Nel frattempo il task è stato chiuso o spostato altrove: vale quello.
            Archivio.annota(c, "risposta superata (${e.codice}): ${r.voce.testo}")
        }
        Archivio.consegnata(c, r)
        Archivio.annota(c, "consegnato: ${r.scelta.name.lowercase()} ${r.voce.testo}")
    }

    private fun scarica(c: Context): List<Voce> {
        val voci = mutableListOf<Voce>()
        var dopo: String? = "1970-01-01"
        while (dopo != null) {
            val pagina = JSONObject(
                chiama(c, "GET", "/api/eventi?stato=aperto&limite=200&dopo=${URLEncoder.encode(dopo, "UTF-8")}"),
            )
            val eventi = pagina.getJSONArray("eventi")
            for (i in 0 until eventi.length()) {
                val e = eventi.getJSONObject(i)
                val tag = e.getJSONArray("tag")
                voci += Voce(
                    e.getString("id"), e.getString("testo"), List(tag.length()) { tag.getString(it) },
                    Instant.parse(e.getString("quando")).toEpochMilli(), Instant.parse(e.getString("previsto")).toEpochMilli(),
                )
            }
            dopo = if (pagina.isNull("altri")) null else pagina.getString("altri")
        }
        return voci
    }

    private fun iso(t: Long) = Instant.ofEpochMilli(t).toString()

    fun chiama(c: Context, metodo: String, percorso: String, corpo: JSONObject? = null, server: String = Archivio.server(c)): String {
        val rete = URL(server + percorso).openConnection() as HttpURLConnection
        try {
            rete.requestMethod = metodo
            rete.connectTimeout = 8_000
            rete.readTimeout = 15_000
            if (corpo != null) {
                rete.doOutput = true
                rete.setRequestProperty("content-type", "application/json")
                rete.outputStream.use { it.write(corpo.toString().toByteArray()) }
            }
            if (rete.responseCode >= 300) throw Rifiutata(rete.responseCode)
            return rete.inputStream.bufferedReader().readText()
        } finally {
            rete.disconnect()
        }
    }
}

class SincroniaJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        Sincronia.subito(this) { errore -> jobFinished(p, errore != null) }
        return true
    }

    override fun onStopJob(p: JobParameters) = true
}
