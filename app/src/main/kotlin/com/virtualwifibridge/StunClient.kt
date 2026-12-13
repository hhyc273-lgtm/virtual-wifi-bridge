package com.virtualwifibridge

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.SecureRandom

/**
 * Minimal RFC 5389 STUN Binding client.
 *
 * Returns the server-reflexive IPv4 address and port observed by the STUN server.
 * This is only a connectivity diagnostic/candidate discovery step; it does not
 * perform ICE, UDP hole punching, peer authentication, or VPN tunnelling.
 */
object StunClient {
    private const val STUN_HOST = "stun.l.google.com"
    private const val STUN_PORT = 19302
    private const val MAGIC_COOKIE = 0x2112A442
    private const val BINDING_REQUEST = 0x0001
    private const val BINDING_SUCCESS = 0x0101
    private const val XOR_MAPPED_ADDRESS = 0x0020
    private const val MAPPED_ADDRESS = 0x0001
    private const val TIMEOUT_MS = 4_500

    fun discoverServerReflexiveCandidate(): String {
        val serverAddress = InetAddress.getByName(STUN_HOST)
        val transactionId = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val request = ByteArray(20)
        writeU16(request, 0, BINDING_REQUEST)
        writeU16(request, 2, 0)
        writeU32(request, 4, MAGIC_COOKIE)
        System.arraycopy(transactionId, 0, request, 8, transactionId.size)

        DatagramSocket().use { socket ->
            socket.soTimeout = TIMEOUT_MS
            socket.send(
                DatagramPacket(
                    request,
                    request.size,
                    InetSocketAddress(serverAddress, STUN_PORT)
                )
            )

            val responseBytes = ByteArray(512)
            val responsePacket = DatagramPacket(responseBytes, responseBytes.size)
            socket.receive(responsePacket)

            if (responsePacket.address != serverAddress || responsePacket.port != STUN_PORT) {
                error("استجابة STUN واردة من مصدر غير متوقع.")
            }
            if (responsePacket.length < 20) error("استجابة STUN غير مكتملة.")

            val data = responsePacket.data
            val offset = responsePacket.offset
            if (readU16(data, offset) != BINDING_SUCCESS ||
                readU32(data, offset + 4) != MAGIC_COOKIE) {
                error("استجابة STUN غير صالحة.")
            }
            for (i in transactionId.indices) {
                if (data[offset + 8 + i] != transactionId[i]) {
                    error("معرّف معاملة STUN لا يطابق الطلب.")
                }
            }

            val messageLength = readU16(data, offset + 2)
            if (messageLength + 20 > responsePacket.length) {
                error("طول رسالة STUN غير متطابق.")
            }

            var cursor = offset + 20
            val end = cursor + messageLength
            var mapped: String? = null
            var legacyMapped: String? = null
            while (cursor + 4 <= end) {
                val type = readU16(data, cursor)
                val length = readU16(data, cursor + 2)
                val value = cursor + 4
                if (value + length > end) error("خاصية STUN غير مكتملة.")
                if (length >= 8 && data[value + 1].toInt() == 0x01) {
                    val port = readU16(data, value + 2)
                    val addressBytes = ByteArray(4)
                    for (i in 0 until 4) {
                        val raw = data[value + 4 + i].toInt() and 0xff
                        addressBytes[i] = when (type) {
                            XOR_MAPPED_ADDRESS -> (raw xor ((MAGIC_COOKIE ushr (24 - 8 * i)) and 0xff)).toByte()
                            MAPPED_ADDRESS -> raw.toByte()
                            else -> raw.toByte()
                        }
                    }
                    val decodedPort = if (type == XOR_MAPPED_ADDRESS) {
                        port xor ((MAGIC_COOKIE ushr 16) and 0xffff)
                    } else port
                    val candidate = "${InetAddress.getByAddress(addressBytes).hostAddress}:$decodedPort"
                    if (type == XOR_MAPPED_ADDRESS) mapped = candidate
                    if (type == MAPPED_ADDRESS) legacyMapped = candidate
                }
                cursor = value + ((length + 3) / 4) * 4
            }
            return mapped ?: legacyMapped ?: error("لم يعثر خادم STUN على عنوان IPv4 صالح.")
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
        ((source[offset].toInt() and 0xff) shl 8) or
            (source[offset + 1].toInt() and 0xff)

    private fun readU32(source: ByteArray, offset: Int): Int =
        ((source[offset].toInt() and 0xff) shl 24) or
            ((source[offset + 1].toInt() and 0xff) shl 16) or
            ((source[offset + 2].toInt() and 0xff) shl 8) or
            (source[offset + 3].toInt() and 0xff)
}
