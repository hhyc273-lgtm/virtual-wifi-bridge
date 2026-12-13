package com.virtualwifibridge

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Small Android HTTP client for TORN's control plane.
 * It never sends the device's private key; only the public WireGuard key is registered.
 */
class NetworkApi {
    fun createSignalingSession(): JSONObject =
        request("POST", "/api/sessions", body = JSONObject())

    /** Creates a receiver invitation. The short code is single-use; the session token stays private. */
    fun createReceiverPairing(): PairingInvitation {
        val response = request("POST", "/api/pairing/receiver", body = JSONObject())
        val sessionJson = JSONObject(response.toString())
            .put("token", response.getString("receiverToken"))
        return PairingInvitation(
            code = response.getString("code"),
            session = SignalingSession.fromJson(sessionJson)
        )
    }

    /** Claims a receiver's short-lived code and returns sender-only signaling credentials. */
    fun claimReceiverPairing(code: String): SignalingSession {
        val response = request("POST", "/api/pairing/claim",
            body = JSONObject().put("code", code.trim()))
        val sessionJson = JSONObject(response.toString())
            .put("token", response.getString("senderToken"))
        return SignalingSession.fromJson(sessionJson)
    }

    fun createNetwork(publicKey: String, deviceName: String): JSONObject =
        request("POST", "/api/networks", body = JSONObject()
            .put("publicKey", publicKey)
            .put("deviceName", deviceName))

    fun joinNetwork(inviteCode: String, publicKey: String, deviceName: String): JSONObject =
        request("POST", "/api/networks/join", body = JSONObject()
            .put("inviteCode", inviteCode.trim())
            .put("publicKey", publicKey)
            .put("deviceName", deviceName))

    fun getStatus(credentials: StoredNetworkCredentials): JSONObject =
        request("GET", "/api/networks/${credentials.networkId}/status", credentials.token)

    fun getMembers(credentials: StoredNetworkCredentials): JSONObject =
        request("GET", "/api/networks/${credentials.networkId}/members", credentials.token)

    fun getPeers(credentials: StoredNetworkCredentials): JSONObject =
        request("GET", "/api/networks/${credentials.networkId}/peers", credentials.token)

    fun approve(credentials: StoredNetworkCredentials, requestId: String): JSONObject =
        request("POST", "/api/networks/${credentials.networkId}/approve", credentials.token,
            JSONObject().put("requestId", requestId))

    fun reject(credentials: StoredNetworkCredentials, requestId: String): JSONObject =
        request("POST", "/api/networks/${credentials.networkId}/reject", credentials.token,
            JSONObject().put("requestId", requestId))

    fun rotateInvite(credentials: StoredNetworkCredentials): JSONObject =
        request("POST", "/api/networks/${credentials.networkId}/rotate-invite", credentials.token, JSONObject())

    fun removeMember(credentials: StoredNetworkCredentials, deviceId: String): JSONObject =
        request("POST", "/api/networks/${credentials.networkId}/remove", credentials.token,
            JSONObject().put("deviceId", deviceId))

    private fun request(
        method: String,
        path: String,
        token: String? = null,
        body: JSONObject? = null
    ): JSONObject {
        val connection = (URL(BASE_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 12_000
            readTimeout = 12_000
            setRequestProperty("Accept", "application/json")
            if (token != null) setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }

        try {
            if (body != null) {
                connection.outputStream.use { stream ->
                    stream.write(body.toString().toByteArray(Charsets.UTF_8))
                }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val response = if (responseText.isBlank()) JSONObject() else JSONObject(responseText)
            if (status !in 200..299) {
                val code = response.optString("error").ifBlank { "http_$status" }
                throw IOException(errorMessage(code))
            }
            return response
        } finally {
            connection.disconnect()
        }
    }

    private fun errorMessage(code: String): String = when (code) {
        "invalid_invite", "invalid_invite_or_public_key" -> "رمز الدعوة غير صحيح."
        "network_not_found" -> "لم يتم العثور على الشبكة."
        "network_full" -> "وصلت الشبكة إلى الحد الأقصى للأجهزة."
        "device_already_registered" -> "هذا الجهاز مسجل أو لديه طلب انضمام مسبق."
        "owner_authorization_required" -> "لا تملك صلاحية إدارة هذه الشبكة."
        "request_not_found" -> "طلب الانضمام لم يعد متاحاً."
        "invalid_or_expired_code" -> "رمز الاستقبال غير صحيح أو انتهت صلاحيته."
        "too_many_code_attempts" -> "تم تجاوز عدد المحاولات. انتظر قليلاً ثم حاول مجدداً."
        "pairing_already_used" -> "تم استخدام رمز الاستقبال مسبقاً."
        "invalid_member_token" -> "بيانات عضوية الشبكة غير صالحة."
        else -> "تعذر تنفيذ الطلب: $code"
    }

    private companion object {
        const val BASE_URL = "https://virtual-wifi-bridge.mafia-game-d12.workers.dev"
    }
}
