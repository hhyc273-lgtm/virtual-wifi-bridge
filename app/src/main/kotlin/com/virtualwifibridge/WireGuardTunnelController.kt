package com.virtualwifibridge

import android.content.Context
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.crypto.Key

data class WireGuardDiagnostics(
    val isRunning: Boolean,
    val rxBytes: Long,
    val txBytes: Long,
    val latestHandshakeEpochMillis: Long
)

/**
 * Process-wide controller around the official WireGuard Android userspace backend.
 * All backend calls must be made off the main thread.
 */
class WireGuardTunnelController private constructor(context: Context) {
    private val backend = GoBackend(context.applicationContext)
    private val tunnel = object : Tunnel {
        override fun getName(): String = "TORN"
        override fun onStateChange(newState: Tunnel.State) = Unit
    }

    @Synchronized
    fun start(configText: String): Tunnel.State {
        val config = WireGuardConfigFactory.validate(configText)
        return backend.setState(tunnel, Tunnel.State.UP, config)
    }

    @Synchronized
    fun stop(): Tunnel.State = backend.setState(tunnel, Tunnel.State.DOWN, null)

    @Synchronized
    fun isRunning(): Boolean = backend.getState(tunnel) == Tunnel.State.UP

    /** Reads WireGuard's peer counters and handshake timestamp separately from interface state. */
    @Synchronized
    fun diagnostics(remotePublicKeyBase64: String?): WireGuardDiagnostics {
        val running = backend.getState(tunnel) == Tunnel.State.UP
        if (!running || remotePublicKeyBase64.isNullOrBlank()) {
            return WireGuardDiagnostics(running, 0L, 0L, 0L)
        }
        val peerKey = Key.fromBase64(remotePublicKeyBase64)
        val peerStats = backend.getStatistics(tunnel).peer(peerKey)
        return WireGuardDiagnostics(
            isRunning = true,
            rxBytes = peerStats?.rxBytes() ?: 0L,
            txBytes = peerStats?.txBytes() ?: 0L,
            latestHandshakeEpochMillis = peerStats?.latestHandshakeEpochMillis() ?: 0L
        )
    }

    companion object {
        @Volatile private var instance: WireGuardTunnelController? = null
        fun get(context: Context): WireGuardTunnelController =
            instance ?: synchronized(this) {
                instance ?: WireGuardTunnelController(context).also { instance = it }
            }
    }
}
