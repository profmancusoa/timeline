package io.github.profmancusoa.timeline

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Una risposta da consegnare al server, non prima di `dal`. */
data class Risposta(val voce: Voce, val scelta: Scelta, val a: Long, val data: Long, val dal: Long)

/** Ciò che l'app ricorda: indirizzo del server, task aperti, risposte da consegnare, registro. */
object Archivio {
    const val PROVA = "prova"

    // Memoria leggibile anche dopo un riavvio, prima che il telefono sia sbloccato.
    private fun memoria(c: Context): SharedPreferences =
        c.createDeviceProtectedStorageContext().getSharedPreferences("timeline", Context.MODE_PRIVATE)

    private fun scrivi(c: Context, chiave: String, valore: String) {
        memoria(c).edit().putString(chiave, valore).commit()
    }

    private fun <T> elenco(c: Context, chiave: String, leggi: (JSONObject) -> T): List<T> {
        val a = JSONArray(memoria(c).getString(chiave, "[]"))
        return List(a.length()) { leggi(a.getJSONObject(it)) }
    }

    fun server(c: Context): String = memoria(c).getString("server", "")!!
    fun server(c: Context, indirizzo: String) = scrivi(c, "server", indirizzo)

    fun voci(c: Context) = elenco(c, "voci", ::voce)
    fun coda(c: Context) = elenco(c, "coda", ::risposta)
    private fun voci(c: Context, v: List<Voce>) = scrivi(c, "voci", JSONArray(v.map(::json)).toString())
    private fun coda(c: Context, r: List<Risposta>) = scrivi(c, "coda", JSONArray(r.map(::json)).toString())

    @Synchronized
    fun aggiungi(c: Context, v: Voce) = voci(c, voci(c).filter { it.id != v.id } + v)

    /** Il task da far suonare adesso; prenota subito il tentativo dopo, nel caso il sistema chiuda l'app. */
    @Synchronized
    fun scatta(c: Context, adesso: Long): Voce? {
        val v = voci(c).filter { it.prossimo <= adesso }.minByOrNull { it.quando } ?: return null
        aggiungi(c, v.copy(prossimo = riprova(adesso)))
        return v
    }

    @Synchronized
    fun rispondi(c: Context, r: Risposta) {
        if (r.scelta == Scelta.RINVIA) aggiungi(c, r.voce.copy(quando = r.a, prossimo = r.a))
        else voci(c, voci(c).filter { it.id != r.voce.id })
        if (r.voce.id != PROVA) coda(c, coda(c).filter { it.voce.id != r.voce.id } + r)
    }

    /** Annulla un Elimina non ancora consegnato. */
    @Synchronized
    fun ripristina(c: Context, id: String, adesso: Long) {
        val r = coda(c).find { it.voce.id == id && it.scelta == Scelta.ELIMINA } ?: return
        coda(c, coda(c) - r)
        aggiungi(c, r.voce.copy(prossimo = riprova(adesso)))
    }

    @Synchronized
    fun consegnata(c: Context, r: Risposta) = coda(c, coda(c) - r)

    @Synchronized
    fun aggiorna(c: Context, remoti: List<Voce>, adesso: Long) {
        val locali = voci(c)
        voci(c, unisci(locali, remoti, coda(c).associate { it.voce.id to it.scelta }, adesso) + locali.filter { it.id == PROVA })
    }

    fun registro(c: Context) = memoria(c).getString("registro", "")!!

    @Synchronized
    fun svuotaRegistro(c: Context) = scrivi(c, "registro", "")

    @Synchronized
    fun annota(c: Context, testo: String) =
        scrivi(c, "registro", (listOf("${ora(System.currentTimeMillis())}  $testo") + registro(c).lines()).take(80).joinToString("\n"))

    /** Solo quando cambia, per non riempire il registro. */
    @Synchronized
    fun annotaProssimo(c: Context, v: Voce?) {
        val riga = if (v == null) "nessun allarme" else "prossimo allarme ${ora(v.prossimo)}: ${v.testo}"
        if (riga == memoria(c).getString("prossimo", "")) return
        scrivi(c, "prossimo", riga)
        annota(c, riga)
    }

    fun ora(t: Long): String = SimpleDateFormat("d/M HH:mm:ss", Locale.ITALY).format(Date(t))

    private fun json(v: Voce): JSONObject = JSONObject().put("id", v.id).put("testo", v.testo).put("tag", JSONArray(v.tag))
        .put("quando", v.quando).put("previsto", v.previsto).put("prossimo", v.prossimo)

    private fun voce(o: JSONObject) = Voce(
        o.getString("id"), o.getString("testo"), o.getJSONArray("tag").let { t -> List(t.length()) { t.getString(it) } },
        o.getLong("quando"), o.getLong("previsto"), o.getLong("prossimo"),
    )

    private fun json(r: Risposta): JSONObject =
        JSONObject().put("voce", json(r.voce)).put("scelta", r.scelta.name).put("a", r.a).put("data", r.data).put("dal", r.dal)

    private fun risposta(o: JSONObject) = Risposta(
        voce(o.getJSONObject("voce")), Scelta.valueOf(o.getString("scelta")), o.getLong("a"), o.getLong("data"), o.getLong("dal"),
    )
}
