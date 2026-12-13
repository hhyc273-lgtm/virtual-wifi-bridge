package com.virtualwifibridge

import com.wireguard.config.Config
import com.wireguard.crypto.Key
import java.io.ByteArrayInputStream

/**
 * Builds a minimal split-tunnel WireGuard config for one approved TORN peer.
 * The peer endpoint is the authenticated UDP endpoint discovered by the probe.
 */
object WireGuardConfigFactory {
    fun build(
        privateKeyBase64: String,
        localOverlayIp: String,
        listenPort: Int,
        remotePublicKeyBase64: String,
        remoteOverlayIp: String,
        remoteEndpoint: String
    ): String {
        require(listenPort in 1..65535) { "منفذ الاستماع المحلي غير صالح." }
        requireOverlayIp(localOverlayIp)
        requireOverlayIp(remoteOverlayIp)
        require(localOverlayIp != remoteOverlayIp) { "عنوانا الجهازين متطابقان." }
        require(privateKeyBase64.isNotBlank()) { "المفتاح الخاص غير متوفر." }
        Key.fromBase64(privateKeyBase64)
        Key.fromBase64(remotePublicKeyBase64)

        val endpoint = UdpCandidate.parse(remoteEndpoint)
        require(endpoint.host.matches(Regex("^(?:[0-9]{1,3}\\.){3}[0-9]{1,3}$"))) {
            "عنوان الطرف الآخر يجب أن يكون IPv4."
        }

        return buildString {
            appendLine("[Interface]")
            appendLine("PrivateKey = $privateKeyBase64")
            appendLine("Address = $localOverlayIp/32")
            appendLine("ListenPort = $listenPort")
            appendLine("MTU = 1280")
            appendLine()
            appendLine("[Peer]")
            appendLine("PublicKey = $remotePublicKeyBase64")
            appendLine("AllowedIPs = $remoteOverlayIp/32")
            appendLine("Endpoint = $endpoint")
            appendLine("PersistentKeepalive = 25")
        }
    }

    fun validate(text: String): Config =
        Config.parse(ByteArrayInputStream(text.toByteArray(Charsets.UTF_8)))

    private fun requireOverlayIp(value: String) {
        require(value.matches(Regex("^10\\.77\\.0\\.(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])$"))) {
            "عنوان الشبكة الافتراضية غير صالح."
        }
    }
}
