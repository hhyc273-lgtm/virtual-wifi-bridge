package com.virtualwifibridge

import java.net.InetAddress

/**
 * Strict parser for RFC 5389 Binding Success responses.
 * Kept independent from sockets so malformed packets can be tested deterministically.
 */
internal object StunMessageParser {
    private const val BINDING_SUCCESS = 0x0101
    private const val MAGIC_COOKIE = 0x2112A442
    private const val XOR_MAPPED_ADDRESS = 0x0020
    private const val MAPPED_ADDRESS = 0x0001

    fun parse(
        packet: ByteArray,
        offset: Int,
        packetLength: Int,
        expectedTransactionId: ByteArray
    ): UdpCandidate {
        require(offset >= 0 && packetLength >= 20 && offset <= packet.size - packetLength) {
            "استجابة STUN غير مكتملة."
        }
        require(expectedTransactionId.size == 12) { "معرّف معاملة STUN غير صالح." }
        require(readU16(packet, offset) == BINDING_SUCCESS) { "استجابة STUN غير صالحة." }
        val messageLength = readU16(packet, offset + 2)
        require(readU32(packet, offset + 4) == MAGIC_COOKIE) { "استجابة STUN غير صالحة." }
        require(messageLength % 4 == 0 && messageLength == packetLength - 20) {
            "طول رسالة STUN غير متطابق."
        }
        for (i in expectedTransactionId.indices) {
            require(packet[offset + 8 + i] == expectedTransactionId[i]) {
                "معرّف معاملة STUN لا يطابق الطلب."
            }
        }

        var cursor = offset + 20
        val end = cursor + messageLength
        var xorMapped: UdpCandidate? = null
        var mapped: UdpCandidate? = null

        while (cursor < end) {
            require(cursor + 4 <= end) { "رأس خاصية STUN غير مكتمل." }
            val type = readU16(packet, cursor)
            val length = readU16(packet, cursor + 2)
            val value = cursor + 4
            require(value + length <= end) { "خاصية STUN غير مكتملة." }
            val paddedLength = (length + 3) and 3.inv()
            require(value + paddedLength <= end) { "حشو خاصية STUN غير مكتمل." }

            if (type == XOR_MAPPED_ADDRESS || type == MAPPED_ADDRESS) {
                require(length >= 4) { "خاصية عنوان STUN أقصر من الحد الأدنى." }
                val family = packet[value + 1].toInt() and 0xff
                if (family == 0x01) {
                    require(length == 8) { "طول عنوان IPv4 في STUN غير صالح." }
                    val encodedPort = readU16(packet, value + 2)
                    val port = if (type == XOR_MAPPED_ADDRESS) {
                        encodedPort xor ((MAGIC_COOKIE ushr 16) and 0xffff)
                    } else encodedPort
                    require(port in 1..65535) { "منفذ STUN المكتشف غير صالح." }
                    val addressBytes = ByteArray(4)
                    for (i in 0 until 4) {
                        val raw = packet[value + 4 + i].toInt() and 0xff
                        val decoded = if (type == XOR_MAPPED_ADDRESS) {
                            raw xor ((MAGIC_COOKIE ushr (24 - 8 * i)) and 0xff)
                        } else raw
                        addressBytes[i] = decoded.toByte()
                    }
                    val candidate = UdpCandidate(InetAddress.getByAddress(addressBytes).hostAddress, port)
                    if (type == XOR_MAPPED_ADDRESS) {
                        require(xorMapped == null) { "تكررت خاصية XOR-MAPPED-ADDRESS." }
                        xorMapped = candidate
                    } else {
                        require(mapped == null) { "تكررت خاصية MAPPED-ADDRESS." }
                        mapped = candidate
                    }
                } else if (family == 0x02) {
                    require(length == 20) { "طول عنوان IPv6 في STUN غير صالح." }
                } else {
                    error("نوع عنوان STUN غير معروف.")
                }
            }
            cursor = value + paddedLength
        }

        return xorMapped ?: mapped ?: error("لم يعثر خادم STUN على عنوان IPv4 صالح.")
    }

    private fun readU16(source: ByteArray, offset: Int): Int =
        ((source[offset].toInt() and 0xff) shl 8) or (source[offset + 1].toInt() and 0xff)

    private fun readU32(source: ByteArray, offset: Int): Int =
        ((source[offset].toInt() and 0xff) shl 24) or
            ((source[offset + 1].toInt() and 0xff) shl 16) or
            ((source[offset + 2].toInt() and 0xff) shl 8) or
            (source[offset + 3].toInt() and 0xff)
}
