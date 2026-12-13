package com.virtualwifibridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StunClientTest {
    @Test
    fun usesSeveralIndependentGoogleStunEndpoints() {
        val hosts = StunClient.fallbackServerHosts()
        assertEquals(5, hosts.size)
        assertEquals("stun.l.google.com", hosts.first())
        assertEquals("stun4.l.google.com", hosts.last())
        assertEquals(hosts.size, hosts.toSet().size)
    }

    @Test
    fun udpCandidateParserRejectsInvalidAddressesAndPorts() {
        assertEquals(UdpCandidate("203.0.113.8", 4567), UdpCandidate.parse("203.0.113.8:4567"))
        assertTrue(runCatching { UdpCandidate.parse("999.0.0.1:1234") }.isFailure)
        assertTrue(runCatching { UdpCandidate.parse("203.0.113.8:0") }.isFailure)
        assertTrue(runCatching { UdpCandidate.parse("hostname:1234") }.isFailure)
    }
}
