package com.virtualwifibridge

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.InetSocketAddress
import java.security.SecureRandom

data class UdpCandidate(val host: String, val port: Int) {
    override fun toString(): String = "$host:$port"

    fun isPrivateNetworkAddress(): Boolean = try {
        InetAddress.getByName(host).isSiteLocalAddress
    } catch (_: Exception) { false }

    companion object {
        fun parse(value: String): UdpCandidate {
            val parts = value.trim().split(":")
            require(parts.size == 2) { "عنوان UDP غير صالح." }
            val host = parts[0]
            require(host.matches(Regex("^(?:[0-9]{1,3}\\.){3}[0-9]{1,3}$"))) { "عنوان IPv4 غير صالح." }
            require(host.split(".").all { it.toInt() in 0..255 }) { "عنوان IPv4 غير صالح." }
            val port = parts[1].toIntOrNull()
            require(port != null && port in 1..65535) { "منفذ UDP غير صالح." }
            return UdpCandidate(host, port)
        }
    }
}

/**
 * RFC 5389 Binding discovery with multiple public STUN endpoints.
 * The socket overload deliberately leaves the socket open so peer probes
 * can reuse the same local UDP socket and preserve its NAT mapping.
 *
 * STUN only discovers a server-reflexive address. It does not guarantee that
 * two peers can reach each other (symmetric NAT/firewalls may still require a relay).
 */
object StunClient {
    private const val STUN_PORT = 19302
    private const val MAGIC_COOKIE = 0x2112A442
    private const val BINDING_REQUEST = 0x0001
    private const val BINDING_SUCCESS = 0x0101
    private const val XOR_MAPPED_ADDRESS = 0x0020
    private const val MAPPED_ADDRESS = 0x0001
    private const val TIMEOUT_MS = 2_800

    private val servers = listOf(
        "stun.l.google.com",
        "stun1.l.google.com",
        "stun2.l.google.com",
        "stun3.l.google.com",
        "stun4.l.google.com"
    )

    internal fun fallbackServerHosts(): List<String> = servers.toList()

    fun discoverServerReflexiveCandidate(): String =
        DatagramSocket().use { discoverServerReflexiveCandidate(it).toString() }

    /** Discover IPv4 addresses on active LAN interfaces using this socket's port. */
    fun discoverLocalCandidates(socket: DatagramSocket): List<UdpCandidate> {
        require(!socket.isClosed) { "مقبس UDP مغلق." }
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
        val found = mutableListOf<Pair<Int, UdpCandidate>>()
        while (interfaces.hasMoreElements()) {
            val networkInterface = interfaces.nextElement()
            try {
                if (!networkInterface.isUp || networkInterface.isLoopback) continue
                val priority = if (networkInterface.name.startsWith("wlan", true) ||
                    networkInterface.name.startsWith("wifi", true)) 0 else 1
                val addresses = networkInterface.inetAddresses
                while (addresses.hasMoreElements()) {
                    val address = addresses.nextElement()
                    if (address !is Inet4Address || address.isAnyLocalAddress ||
                        address.isLoopbackAddress || address.isLinkLocalAddress ||
                        !address.isSiteLocalAddress) continue
                    val host = address.hostAddress ?: continue
                    if (host.startsWith("10.77.0.")) continue
                    found += priority to UdpCandidate(host, socket.localPort)
                }
            } catch (_: Exception) {
                // Ignore interfaces that disappear during a network transition.
            }
        }
        return found.sortedBy { it.first }.map { it.second }.distinctBy { it.host }.take(4)
    }

    fun discoverServerReflexiveCandidate(socket: DatagramSocket): UdpCandidate {
        require(!socket.isClosed) { "مقبس UDP مغلق." }
        val previousTimeout = socket.soTimeout
        val failures = mutableListOf<String>()
        try {
            socket.soTimeout = TIMEOUT_MS
            for (host in servers) {
                try {
                    val address = InetAddress.getByName(host)
                    return queryServer(socket, host, address)
                } catch (error: Exception) {
                    val reason = error.message?.takeIf { it.isNotBlank() } ?: error.javaClass.simpleName
                    failures += "$host: $reason"
                }
            }
        } finally {
            socket.soTimeout = previousTimeout
        }
        throw IllegalStateException(
            "تعذر الوصول إلى جميع خوادم STUN المتاحة. تحقق من اتصال الإنترنت أو سماح الشبكة بحزم UDP. " +
                failures.joinToString(" | ")
        )
    }

    private fun queryServer(
        socket: DatagramSocket,
        host: String,
        serverAddress: InetAddress
    ): UdpCandidate {
        val transactionId = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val request = ByteArray(20)
        writeU16(request, 0, BINDING_REQUEST)
        writeU16(request, 2, 0)
        writeU32(request, 4, MAGIC_COOKIE)
        System.arraycopy(transactionId, 0, request, 8, transactionId.size)

        socket.send(DatagramPacket(request, request.size, InetSocketAddress(serverAddress, STUN_PORT)))
        val responseBytes = ByteArray(512)
        val responsePacket = DatagramPacket(responseBytes, responseBytes.size)
        socket.receive(responsePacket)

        if (responsePacket.address != serverAddress || responsePacket.port != STUN_PORT) {
            error("استجابة STUN واردة من مصدر غير متوقع.")
        }
        return try {
            StunMessageParser.parse(
                responsePacket.data,
                responsePacket.offset,
                responsePacket.length,
                transactionId
            )
        } catch (error: IllegalArgumentException) {
            throw IllegalArgumentException("${error.message} ($host).", error)
        }
    }

    private fun writeU16(target: ByteArray, offset: Int, value: Int) {
        target[offset] = (value ushr 8).toByte()
        target[offset + 1] = value.toByte()
    }

    private fun writeU32(target: ByteArray, offset: Int, value: Int) {
        target[offset] = (value ushr 24).toByte()
        target[offset + 1] = (value ushr 16).toByte()
        target[offset + 2] = (value ushr 8).toByte()
        target[offset + 3] = value.toByte()
    }

    private fun readU16(source: ByteArray, offset: Int): Int =
        ((source[offset].toInt() and 0xff) shl 8) or (source[offset + 1].toInt() and 0xff)

    private fun readU32(source: ByteArray, offset: Int): Int =
        ((source[offset].toInt() and 0xff) shl 24) or
            ((source[offset + 1].toInt() and 0xff) shl 16) or
            ((source[offset + 2].toInt() and 0xff) shl 8) or
            (source[offset + 3].toInt() and 0xff)
}
