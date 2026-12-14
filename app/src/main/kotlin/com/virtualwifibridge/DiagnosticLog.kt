package com.virtualwifibridge

import android.util.Log
import androidx.compose.runtime.mutableStateListOf

/** Temporary, payload-free diagnostics for the TORN pairing investigation. */
object DiagnosticLog {
    val entries = mutableStateListOf<String>()

    @Synchronized
    fun record(role: String, event: String, detail: String = "") {
        val safeDetail = detail.replace(Regex("[\\r\\n\\t]"), " ").take(120)
        val line = "${System.currentTimeMillis()} | ${role.take(12)} | ${event.take(40)} | $safeDetail"
        entries.add(line)
        while (entries.size > 80) entries.removeAt(0)
        Log.i("TORN-DIAG", line)
    }

    @Synchronized
    fun clear() {
        entries.clear()
    }

    fun copyText(): String = entries.joinToString("\n")
}
