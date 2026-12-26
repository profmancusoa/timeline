package io.github.profmancusoa.timeline

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** La pagina del Raspberry. Se non risponde, mostra gli allarmi che il telefono conosce già. */
class MainActivity : Activity() {
    private lateinit var pagina: WebView
    private lateinit var senzaRete: ScrollView
    private lateinit var prossimi: TextView
    private var fileScelti: ValueCallback<Array<Uri>>? = null
    private var aperto = ""
    private var fallita = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(s: Bundle?) {
        super.onCreate(s)
        pagina = WebView(this).apply {
            setBackgroundColor(getColor(R.color.scuro))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = Cliente()
            webChromeClient = Finestre()
        }
        senzaRete = ScrollView(this).apply {
            visibility = View.GONE
            addView(colonna(getColor(R.color.scuro)) {
                testo("Il Raspberry non risponde", 26f)
                testo("Gli allarmi già ricevuti suonano lo stesso.", 16f)
                pulsante("Riprova") { apri() }
                pulsante("Impostazioni") { impostazioni() }
                testo("Prossimi allarmi", 20f)
                prossimi = testo("", 16f)
            })
        }
        val tutto = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setContentView(FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.scuro))
            lasciaPosto()
            addView(pagina, tutto)
            addView(senzaRete, tutto)
        })
    }

    override fun onStart() {
        super.onStart()
        if (Archivio.server(this).isEmpty()) return impostazioni()
        Sincronia.ogniTanto(this)
        Sincronia.finita = { runOnUiThread { pagina.evaluateJavascript(RICARICA, null) } }
        if (aperto != Archivio.server(this) || fallita) apri()
        Sincronia.subito(this, tutto = true)
    }

    override fun onStop() {
        Sincronia.finita = null
        Sincronia.subito(this) // ciò che è cambiato nella pagina diventa allarme
        super.onStop()
    }

    private fun apri() {
        fallita = false
        aperto = Archivio.server(this)
        pagina.loadUrl(aperto)
    }

    private fun impostazioni() = startActivity(Intent(this, ImpostazioniActivity::class.java))

    private fun fallita(motivo: String) {
        fallita = true
        Archivio.annota(this, "pagina non aperta: $motivo")
    }

    private fun mostra(errore: Boolean) {
        senzaRete.visibility = if (errore) View.VISIBLE else View.GONE
        pagina.visibility = if (errore) View.GONE else View.VISIBLE
        if (errore) prossimi.text = elencoProssimi()
    }

    private inner class Cliente : WebViewClient() {
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            // La pagina ha modificato qualcosa: poco dopo si aggiornano gli allarmi.
            if (r.method != "GET") Sincronia.subito(this@MainActivity, 1_500)
            return null
        }

        // Allegati e siti esterni si aprono fuori dall'app.
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            val u = r.url.toString()
            if (u.startsWith(aperto) && "/api/" !in u) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, r.url))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this@MainActivity, "Nessuna app per aprire il file", Toast.LENGTH_LONG).show()
            }
            return true
        }

        override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
            if (r.isForMainFrame) fallita("${e.description}")
        }

        override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, e: WebResourceResponse) {
            if (r.isForMainFrame) fallita("errore ${e.statusCode}")
        }

        override fun onPageFinished(v: WebView, url: String) = mostra(fallita)
    }

    private inner class Finestre : WebChromeClient() {
        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                Archivio.annota(this@MainActivity, "errore nella pagina: ${m.message().take(200)}")
            }
            return true
        }

        override fun onShowFileChooser(v: WebView, esito: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
            fileScelti?.onReceiveValue(null)
            fileScelti = esito
            try {
                startActivityForResult(p.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.mode == FileChooserParams.MODE_OPEN_MULTIPLE), 1)
            } catch (_: ActivityNotFoundException) {
                fileScelti = null
                return false
            }
            return true
        }
    }

    @Deprecated("Senza AndroidX non c'è un'alternativa")
    override fun onActivityResult(richiesta: Int, codice: Int, dati: Intent?) {
        val piu = dati?.clipData?.takeIf { codice == RESULT_OK }
        fileScelti?.onReceiveValue(
            if (piu != null) Array(piu.itemCount) { piu.getItemAt(it).uri }
            else WebChromeClient.FileChooserParams.parseResult(codice, dati),
        )
        fileScelti = null
    }

    private companion object {
        // La pagina si rilegge da sola quando torna visibile.
        const val RICARICA = "document.dispatchEvent(new Event('visibilitychange'))"
    }
}

fun Activity.elencoProssimi() = Archivio.voci(this).sortedBy { it.prossimo }.take(8)
    .joinToString("\n") { "${Archivio.ora(it.prossimo).dropLast(3)}  ${it.testo}" }.ifEmpty { "Nessuno" }
