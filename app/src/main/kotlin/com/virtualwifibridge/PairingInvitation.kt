package com.virtualwifibridge

/** A one-time code paired with receiver-only signaling credentials. */
data class PairingInvitation(val code: String, val session: SignalingSession)
