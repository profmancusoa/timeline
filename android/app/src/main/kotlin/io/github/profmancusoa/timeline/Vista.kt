package io.github.profmancusoa.timeline

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView

val NERO = Color.rgb(28, 13, 8)

private fun Context.dp(n: Int) = (n * resources.displayMetrics.density).toInt()

fun Context.colonna(sfondo: Int, contenuto: LinearLayout.() -> Unit) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setBackgroundColor(sfondo)
    val lato = context.dp(20)
    setPadding(lato, lato, lato, lato)
    lasciaPosto(lato)
    contenuto()
}

/** Da Android 15 le app stanno anche sotto le barre di sistema e la tastiera. */
fun View.lasciaPosto(lato: Int = 0) = setOnApplyWindowInsetsListener { v, i ->
    val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
    v.setPadding(lato + b.left, lato + b.top, lato + b.right, lato + b.bottom)
    i
}

private fun LinearLayout.sotto(altezza: Int = LinearLayout.LayoutParams.WRAP_CONTENT) =
    LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, altezza).apply { topMargin = context.dp(10) }

fun LinearLayout.testo(t: String, corpo: Float, colore: Int = Color.WHITE) = TextView(context).apply {
    text = t
    textSize = corpo
    setTextColor(colore)
}.also { addView(it, sotto()) }

fun LinearLayout.pulsante(
    t: String, altezza: Int = 52, sfondo: Int = Color.WHITE, colore: Int = NERO, azione: () -> Unit,
) = Button(context).apply {
    text = t
    textSize = if (altezza > 60) 20f else 16f
    isAllCaps = false
    setTextColor(colore)
    backgroundTintList = ColorStateList.valueOf(sfondo)
    setOnClickListener { azione() }
}.also { addView(it, sotto(context.dp(altezza))) }

fun LinearLayout.gruppo(contenuto: LinearLayout.() -> Unit) = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    contenuto()
}.also { addView(it, sotto()) }

fun LinearLayout.campo(esempio: String) = EditText(context).apply {
    hint = esempio
    textSize = 18f
    isSingleLine = true
    setTextColor(Color.WHITE)
    setHintTextColor(Color.LTGRAY)
}.also { addView(it, sotto()) }
