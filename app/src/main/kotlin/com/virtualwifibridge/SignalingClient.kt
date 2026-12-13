package com.virtualwifibridge

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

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

    fun connect() {
        val request = Request.Builder()
            .url(session.connectionUrl(role))
            .header("Authorization", "Bearer ${session.token}")
            .build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                listener.onConnected()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val message = JSONObject(text)
                    val type = message.optString("type")
                    val from = message.optString("from")
                    if (type !in ALLOWED_TYPES || from == role.wireValue) {
                        listener.onDisconnected("وصلت رسالة إشارة غير متوقعة.")
                        return
                    }
                    listener.onSignal(type, message.optJSONObject("payload"))
                } catch (_: Exception) {
                    listener.onDisconnected("تعذر قراءة رسالة الإشارة.")
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                listener.onDisconnected(reason.ifBlank { "أُغلقت جلسة الإشارة." })
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                listener.onDisconnected(t.message ?: "فشل اتصال الإشارة.")
            }
        })
    }

    fun send(type: String, payload: JSONObject? = null): Boolean {
        if (type !in ALLOWED_TYPES) return false
        val message = JSONObject().put("type", type).put("payload", payload ?: JSONObject())
        return socket?.send(message.toString()) == true
    }

    fun close() {
        socket?.close(1000, "client_closed")
        socket = null
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    private companion object {
        val ALLOWED_TYPES = setOf("offer", "answer", "ice", "ready", "reject", "bye")
    }
}
