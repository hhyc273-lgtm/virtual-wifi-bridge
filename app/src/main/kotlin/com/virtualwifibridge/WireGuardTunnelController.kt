package com.virtualwifibridge

import android.content.Context
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel

/**
 * Thin process-wide controller for the official WireGuard Android userspace backend.
 * All start/stop calls must be made off the main thread.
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

    companion object {
        @Volatile private var instance: WireGuardTunnelController? = null

        fun get(context: Context): WireGuardTunnelController =
            instance ?: synchronized(this) {
                instance ?: WireGuardTunnelController(context).also { instance = it }
            }
    }
}
