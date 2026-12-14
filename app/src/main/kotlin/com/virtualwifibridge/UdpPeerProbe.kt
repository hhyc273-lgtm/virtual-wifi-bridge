package com.virtualwifibridge

import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Authenticated UDP rendezvous probe. STUN and peer traffic share one socket,
 * preserving the local mapping as far as the NAT permits.
 *
 * This is a connectivity experiment, not a production ICE implementation.
 */
class UdpPeerProbe(
    private val sessionId: String,
    sessionToken: String,
    private val socket: DatagramSocket = DatagramSocket()
) : AutoCloseable {
    private val key = MessageDigest.getInstance("SHA-256")
        .digest(sessionToken.toByteArray(Charsets.UTF_8))
    @Volatile private var closed = false
    private val localNonce = randomHex(16)

    /** Local UDP port reserved for the probe; WireGuard can reuse it after close(). */
    val localPort: Int
        get() = socket.localPort

    init {
        require(sessionId.matches(Regex("^[a-f0-9]{32}$"))) { "معرّف جلسة غير صالح." }
        require(sessionToken.matches(Regex("^[a-f0-9]{64}$"))) { "رمز جلسة غير صالح." }
    }

    fun discoverCandidate(): UdpCandidate {
        checkOpen()
        return StunClient.discoverServerReflexiveCandidate(socket)
    }

    /** Local IPv4 host candidates sharing this probe UDP socket. */
    fun discoverLocalCandidates(): List<UdpCandidate> {
        checkOpen()
        return StunClient.discoverLocalCandidates(socket)
    }

    /**
     * Simultaneously sends authenticated probes and answers peer probes.
     * A successful result means authenticated UDP packets crossed both ways;
     * it does not mean IP packets or WireGuard are running.
     */
    fun connectTo(candidate: UdpCandidate, timeoutMs: Long = 12_000): String {
        checkOpen()
        val expectedAddress = InetAddress.getByName(candidate.host)
        val target = InetSocketAddress(expectedAddress, candidate.port)
        val deadline = System.nanoTime() + timeoutMs * 1_000_000
        var nextSend = 0L
        var acknowledged = false
        var observedPeer: InetSocketAddress? = null
        socket.soTimeout = 250

        while (!closed && System.nanoTime() < deadline && !acknowledged) {
            val now = System.nanoTime()
            if (now >= nextSend) {
                sendPacket(target, "hello", localNonce, "")
                nextSend = now + 300_000_000L
            }

            val bytes = ByteArray(MAX_PACKET_BYTES)
            val packet = DatagramPacket(bytes, bytes.size)
            try {
                socket.receive(packet)
                if (packet.address != expectedAddress) continue
                val message = try {
                    JSONObject(String(packet.data, packet.offset, packet.length, Charsets.UTF_8))
                } catch (_: Exception) {
                    continue
                }
                if (!verify(message)) continue
                val type = message.optString("type")
                val nonce = message.optString("nonce")
                val echo = message.optString("echo")
                if (!nonce.matches(NONCE_PATTERN)) continue

                val source = InetSocketAddress(packet.address, packet.port)
                when (type) {
                    "hello" -> {
                        observedPeer = source
                        sendPacket(source, "ack", localNonce, nonce)
                    }
                    "ack" -> {
                        if (echo == localNonce) {
                            observedPeer = source
                            acknowledged = true
                        }
                    }
                }
            } catch (_: java.net.SocketTimeoutException) {
                // Continue bounded retries until the deadline.
            }
        }

        checkOpen()
        if (!acknowledged || observedPeer == null) {
            throw IllegalStateException(
                "لم يكتمل تبادل UDP المباشر خلال المهلة. قد يمنع نوع NAT هذا الاتصال أو تحتاج الشبكة إلى Relay."
            )
        }
        return "${observedPeer.address.hostAddress}:${observedPeer.port}"
    }

    private fun sendPacket(target: InetSocketAddress, type: String, nonce: String, echo: String) {
        val message = JSONObject()
            .put("v", 1)
            .put("sid", sessionId)
            .put("type", type)
            .put("nonce", nonce)
            .put("echo", echo)
        message.put("mac", mac(type, nonce, echo))
        val data = message.toString().toByteArray(Charsets.UTF_8)
        require(data.size <= MAX_PACKET_BYTES) { "حزمة UDP أكبر من الحد المسموح." }
        socket.send(DatagramPacket(data, data.size, target))
    }

    private fun verify(message: JSONObject): Boolean {
        if (message.optInt("v") != 1 || message.optString("sid") != sessionId) return false
        val type = message.optString("type")
        if (type != "hello" && type != "ack") return false
        val nonce = message.optString("nonce")
        val echo = message.optString("echo")
        if (!nonce.matches(NONCE_PATTERN)) return false
        if (type == "ack" && !echo.matches(NONCE_PATTERN)) return false
        if (type == "hello" && echo.isNotEmpty()) return false
        return MessageDigest.isEqual(
            mac(type, nonce, echo).toByteArray(Charsets.US_ASCII),
            message.optString("mac").toByteArray(Charsets.US_ASCII)
        )
    }

    private fun mac(type: String, nonce: String, echo: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        val canonical = "TORN-UDP-1|$sessionId|$type|$nonce|$echo"
        return mac.doFinal(canonical.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }

    private fun randomHex(bytes: Int): String =
        ByteArray(bytes).also { SecureRandom().nextBytes(it) }
            .joinToString("") { "%02x".format(it) }

    private fun checkOpen() {
        check(!closed && !socket.isClosed) { "مقبس UDP مغلق." }
    }

    override fun close() {
        closed = true
        socket.close()
    }

    private companion object {
        const val MAX_PACKET_BYTES = 512
        val NONCE_PATTERN = Regex("^[a-f0-9]{32}$")
    }
}
