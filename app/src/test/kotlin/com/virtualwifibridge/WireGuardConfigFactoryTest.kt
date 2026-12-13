package com.virtualwifibridge

import com.wireguard.config.Config
import com.wireguard.crypto.KeyPair
import org.junit.Assert.assertTrue
import org.junit.Test

class WireGuardConfigFactoryTest {
    @Test
    fun createsMinimalSplitTunnelConfiguration() {
        val local = KeyPair()
        val remote = KeyPair()
        val configText = WireGuardConfigFactory.build(
            privateKeyBase64 = local.privateKey.toBase64(),
            localOverlayIp = "10.77.0.1",
            listenPort = 43210,
            remotePublicKeyBase64 = remote.publicKey.toBase64(),
            remoteOverlayIp = "10.77.0.2",
            remoteEndpoint = "198.51.100.20:54321"
        )

        val parsed = Config.parse(configText.byteInputStream())
        val normalized = parsed.toWgQuickString()
        assertTrue(normalized.contains("Address = 10.77.0.1/32"))
        assertTrue(normalized.contains("ListenPort = 43210"))
        assertTrue(normalized.contains("AllowedIPs = 10.77.0.2/32"))
        assertTrue(normalized.contains("Endpoint = 198.51.100.20:54321"))
        assertTrue(normalized.contains("PersistentKeepalive = 25"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsInvalidOverlayAddress() {
        WireGuardConfigFactory.build(
            privateKeyBase64 = KeyPair().privateKey.toBase64(),
            localOverlayIp = "0.0.0.0",
            listenPort = 43210,
            remotePublicKeyBase64 = KeyPair().publicKey.toBase64(),
            remoteOverlayIp = "10.77.0.2",
            remoteEndpoint = "198.51.100.20:54321"
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsInvalidRemoteEndpoint() {
        WireGuardConfigFactory.build(
            privateKeyBase64 = KeyPair().privateKey.toBase64(),
            localOverlayIp = "10.77.0.1",
            listenPort = 43210,
            remotePublicKeyBase64 = KeyPair().publicKey.toBase64(),
            remoteOverlayIp = "10.77.0.2",
            remoteEndpoint = "not-an-ip:99999"
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun rejectsSameLocalAndRemoteOverlayAddress() {
        WireGuardConfigFactory.build(
            privateKeyBase64 = KeyPair().privateKey.toBase64(),
            localOverlayIp = "10.77.0.2",
            listenPort = 43210,
            remotePublicKeyBase64 = KeyPair().publicKey.toBase64(),
            remoteOverlayIp = "10.77.0.2",
            remoteEndpoint = "198.51.100.20:54321"
        )
    }
}
