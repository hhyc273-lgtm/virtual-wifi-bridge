package com.virtualwifibridge

import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class UdpPeerProbeTest {
    @Test
    fun twoLocalPeersCompleteAuthenticatedUdpHandshake() {
        val sessionId = "0123456789abcdef0123456789abcdef"
        val token = "a".repeat(64)
        val loopback = InetAddress.getByName("127.0.0.1")
        val firstSocket = DatagramSocket(0, loopback)
        val secondSocket = DatagramSocket(0, loopback)
        val first = UdpPeerProbe(sessionId, token, firstSocket)
        val second = UdpPeerProbe(sessionId, token, secondSocket)
        val executor = Executors.newFixedThreadPool(2)

        try {
            val firstTarget = UdpCandidate("127.0.0.1", secondSocket.localPort)
            val secondTarget = UdpCandidate("127.0.0.1", firstSocket.localPort)
            val firstResult = executor.submit<String> { first.connectTo(firstTarget, 3_000) }
            val secondResult = executor.submit<String> { second.connectTo(secondTarget, 3_000) }

            assertTrue(firstResult.get(4, TimeUnit.SECONDS).startsWith("127.0.0.1:"))
            assertTrue(secondResult.get(4, TimeUnit.SECONDS).startsWith("127.0.0.1:"))
        } finally {
            first.close()
            second.close()
            executor.shutdownNow()
        }
    }

    @Test
    fun mismatchedSessionKeysCannotAuthenticatePeer() {
        val sessionId = "0123456789abcdef0123456789abcdef"
        val loopback = InetAddress.getByName("127.0.0.1")
        val firstSocket = DatagramSocket(0, loopback)
        val secondSocket = DatagramSocket(0, loopback)
        val first = UdpPeerProbe(sessionId, "a".repeat(64), firstSocket)
        val second = UdpPeerProbe(sessionId, "b".repeat(64), secondSocket)

        try {
            val firstTarget = UdpCandidate("127.0.0.1", secondSocket.localPort)
            val secondTarget = UdpCandidate("127.0.0.1", firstSocket.localPort)
            val executor = Executors.newFixedThreadPool(2)
            try {
                val firstResult = executor.submit<Boolean> {
                    try { first.connectTo(firstTarget, 700); false }
                    catch (_: IllegalStateException) { true }
                }
                val secondResult = executor.submit<Boolean> {
                    try { second.connectTo(secondTarget, 700); false }
                    catch (_: IllegalStateException) { true }
                }
                assertTrue("First peer must reject the wrong session key", firstResult.get(2, TimeUnit.SECONDS))
                assertTrue("Second peer must reject the wrong session key", secondResult.get(2, TimeUnit.SECONDS))
            } finally {
                executor.shutdownNow()
            }
        } finally {
            first.close()
            second.close()
        }
    }

    @Test
    fun parsesOnlyValidIpv4Candidates() {
        val candidate = UdpCandidate.parse("192.0.2.10:3478")
        assertTrue(candidate.host == "192.0.2.10")
        assertTrue(candidate.port == 3478)
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsOutOfRangeCandidatePort() {
        UdpCandidate.parse("192.0.2.10:70000")
    }
}
