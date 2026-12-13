package com.virtualwifibridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StunMessageParserTest {
    private val transaction = ByteArray(12) { it.toByte() }

    @Test
    fun parsesXorMappedIpv4Address() {
        val response = response(attribute(0x0020, byteArrayOf(
            0, 1, 0x12, 0x34,
            (203 xor 0x21).toByte(), (0 xor 0x12).toByte(),
            (113 xor 0xA4).toByte(), (9 xor 0x42).toByte()
        )))
        assertEquals("203.0.113.9:${0x1234 xor 0x2112}",
            StunMessageParser.parse(response, 0, response.size, transaction).toString())
    }

    @Test
    fun prefersXorMappedOverLegacyMapped() {
        val legacy = attribute(0x0001, byteArrayOf(0, 1, 0x13, 0x88, 8, 8, 8, 8).map { it.toByte() }.toByteArray())
        val xor = attribute(0x0020, byteArrayOf(
            0, 1, 0x32, 0x44,
            (203 xor 0x21).toByte(), (0 xor 0x12).toByte(),
            (113 xor 0xA4).toByte(), (9 xor 0x42).toByte()
        ))
        val response = response(legacy + xor)
        assertEquals("203.0.113.9:${0x3244 xor 0x2112}",
            StunMessageParser.parse(response, 0, response.size, transaction).toString())
    }

    @Test
    fun rejectsTruncatedAndMismatchedPackets() {
        val response = response(attribute(0x0020, byteArrayOf(0, 1, 0x12, 0x34, 1, 2, 3, 4)))
        assertTrue(runCatching {
            StunMessageParser.parse(response, 0, response.size - 1, transaction)
        }.isFailure)
        assertTrue(runCatching {
            StunMessageParser.parse(response, 0, response.size, ByteArray(12))
        }.isFailure)
    }

    @Test
    fun rejectsMalformedAttributeLengthAndDuplicateMappedAttribute() {
        val malformed = response(byteArrayOf(0, 0x20, 0, 20, 0, 1, 0, 1))
        assertTrue(runCatching {
            StunMessageParser.parse(malformed, 0, malformed.size, transaction)
        }.isFailure)

        val mapped = attribute(0x0020, byteArrayOf(0, 1, 0, 1, 1, 2, 3, 4))
        val duplicate = response(mapped + mapped)
        assertTrue(runCatching {
            StunMessageParser.parse(duplicate, 0, duplicate.size, transaction)
        }.isFailure)
    }

    private fun response(attributes: ByteArray): ByteArray {
        val result = ByteArray(20 + attributes.size)
        put16(result, 0, 0x0101)
        put16(result, 2, attributes.size)
        put32(result, 4, 0x2112A442)
        System.arraycopy(transaction, 0, result, 8, 12)
        System.arraycopy(attributes, 0, result, 20, attributes.size)
        return result
    }

    private fun attribute(type: Int, value: ByteArray): ByteArray {
        val padded = (value.size + 3) and 3.inv()
        val result = ByteArray(4 + padded)
        put16(result, 0, type)
        put16(result, 2, value.size)
        System.arraycopy(value, 0, result, 4, value.size)
        return result
    }

    private fun put16(target: ByteArray, offset: Int, value: Int) {
        target[offset] = (value ushr 8).toByte()
        target[offset + 1] = value.toByte()
    }

    private fun put32(target: ByteArray, offset: Int, value: Int) {
        target[offset] = (value ushr 24).toByte()
        target[offset + 1] = (value ushr 16).toByte()
        target[offset + 2] = (value ushr 8).toByte()
        target[offset + 3] = value.toByte()
    }
}
