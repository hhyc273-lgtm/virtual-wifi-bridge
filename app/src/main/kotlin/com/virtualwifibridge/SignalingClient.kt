package com.virtualwifibridge

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

enum class SignalRole(val wireValue: String) {
    INITIATOR("sender"),
    RESPONDER("receiver")
}

data class SignalingSession(
    val sessionId: String,
    val token: String,
    val websocketUrl: String,
    val expiresAt: Long
) {
    fun connectionUrl(role: SignalRole): String =
        "$websocketUrl?role=${role.wireValue}"

    fun shareCode(): String = "$sessionId.$token"

    companion object {
        fun fromJson(value: JSONObject): SignalingSession {
            val id = value.getString("sessionId")
            val token = value.getString("token")
            require(id.matches(Regex("^[a-f0-9]{32}$"))) { "معرّف جلسة الإشارة غير صالح." }
            require(token.matches(Regex("^[a-f0-9]{64}$"))) { "رمز جلسة الإشارة غير صالح." }
            val url = value.getString("websocketUrl")
            require(url.startsWith("wss://")) { "عنوان اتصال الإشارة غير آمن." }
            return SignalingSession(id, token, url, value.getLong("expiresAt"))
        }

        fun fromShareCode(code: String, websocketBase: String = "wss://virtual-wifi-bridge.mafia-game-d12.workers.dev/api/sessions"): SignalingSession {
            val parts = code.trim().split(".")
            require(parts.size == 2) { "رمز الجلسة يجب أن يكون بالصيغة الصحيحة." }
            require(parts[0].matches(Regex("^[a-f0-9]{32}$")) &&
                parts[1].matches(Regex("^[a-f0-9]{64}$"))) { "رمز جلسة الإشارة غير صالح." }
            return SignalingSession(
                sessionId = parts[0],
                token = parts[1],
                websocketUrl = "$websocketBase/${parts[0]}/ws",
                expiresAt = 0L
            )
        }
    }
}

/**
 * Authenticated, short-lived WebSocket signaling transport.
 * It transports negotiation messages only; it is not a VPN or data tunnel.
 */
class SignalingClient(
    private val session: SignalingSession,
    private val role: SignalRole,
    private val listener: Listener
) {
    interface Listener {
        fun onConnected()
        fun onSignal(type: String, payload: JSONObject?)
        fun onDisconnected(reason: String)
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    @Volatile private var socket: WebSocket? = null
    private val closed = AtomicBoolean(false)
    private val reconnectAttempts = AtomicInteger(0)
    private val reconnectScheduler = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var reconnectTask: ScheduledFuture<*>? = null

    fun connect() {
        if (closed.get()) return
        openSocket()
    }

    private fun openSocket() {
        if (closed.get()) return
        val request = Request.Builder()
            .url(session.connectionUrl(role))
            .header("Authorization", "Bearer ${session.token}")
            .build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                DiagnosticLog.record(role.wireValue, "ws_open", "http=${response.code}")
                if (closed.get()) {
                    webSocket.close(1000, "client_closed")
                    return
                }
                reconnectAttempts.set(0)
                listener.onConnected()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (closed.get()) return
                try {
                    val message = JSONObject(text)
                    val type = message.optString("type")
                    val from = message.optString("from")
                    DiagnosticLog.record(role.wireValue, "ws_message_in", "type=$type from=$from")
                    if (type !in ALLOWED_TYPES || from == role.wireValue) {
                        DiagnosticLog.record(role.wireValue, "ws_message_rejected", "type=$type from=$from")
                        listener.onDisconnected("وصلت رسالة إشارة غير متوقعة.")
                        return
                    }
                    listener.onSignal(type, message.optJSONObject("payload"))
                } catch (_: Exception) {
                    listener.onDisconnected("تعذر قراءة رسالة الإشارة.")
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                DiagnosticLog.record(role.wireValue, "ws_closed", "code=$code reason=${reason.take(48)}")
                if (closed.get() || socket !== webSocket) return
                val detail = reason.ifBlank { "أُغلقت جلسة الإشارة." }
                if (reason == "session_expired" || code == 1008) {
                    listener.onDisconnected("$detail انتهت الجلسة؛ أنشئ رمزاً جديداً.")
                } else {
                    scheduleReconnect(detail)
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                DiagnosticLog.record(role.wireValue, "ws_failure", "error=${t.javaClass.simpleName} http=${response?.code ?: 0}")
                if (closed.get() || socket !== webSocket) return
                scheduleReconnect(t.message ?: "انقطع اتصال الإشارة.")
            }
        })
    }

    private fun scheduleReconnect(reason: String) {
        if (closed.get()) return
        if (session.expiresAt > 0L && System.currentTimeMillis() >= session.expiresAt) {
            listener.onDisconnected("انتهت صلاحية جلسة الإشارة؛ أنشئ رمزاً جديداً.")
            return
        }
        val attempt = reconnectAttempts.incrementAndGet()
        if (attempt > MAX_RECONNECT_ATTEMPTS) {
            listener.onDisconnected("$reason تعذرت إعادة الاتصال بعد عدة محاولات؛ أعد إنشاء الجلسة.")
            return
        }
        val delaySeconds = (1L shl (attempt - 1).coerceAtMost(5)).coerceAtMost(30L)
        listener.onDisconnected("$reason — ستتم إعادة المحاولة خلال $delaySeconds ثانية.")
        reconnectTask?.cancel(false)
        reconnectTask = reconnectScheduler.schedule(
            { openSocket() },
            delaySeconds,
            TimeUnit.SECONDS
        )
    }

    fun send(type: String, payload: JSONObject? = null): Boolean {
        if (closed.get() || type !in ALLOWED_TYPES) {
            DiagnosticLog.record(role.wireValue, "ws_send_skipped", "type=$type closed=${closed.get()}")
            return false
        }
        val message = JSONObject().put("type", type).put("payload", payload ?: JSONObject())
        val queued = socket?.send(message.toString()) == true
        DiagnosticLog.record(role.wireValue, "ws_send", "type=$type queued=$queued")
        return queued
    }

    fun close() {
        DiagnosticLog.record(role.wireValue, "ws_client_close_called")
        if (!closed.compareAndSet(false, true)) return
        reconnectTask?.cancel(true)
        reconnectScheduler.shutdownNow()
        socket?.close(1000, "client_closed")
        socket = null
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    private companion object {
        const val MAX_RECONNECT_ATTEMPTS = 10
        val ALLOWED_TYPES = setOf("offer", "answer", "ice", "ready", "reject", "bye", "pair-request", "pair-accept", "pair-reject", "receiver-ready")
    }
}
