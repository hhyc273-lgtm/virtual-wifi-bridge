# Worker API — Signaling Foundation

## Health check

`GET https://virtual-wifi-bridge.mafia-game-d12.workers.dev/health`

Returns the service status. This does not indicate that a file transfer is active.

## Create a session

`POST https://virtual-wifi-bridge.mafia-game-d12.workers.dev/api/sessions`

No request body is required.

Example response:

```json
{
  "sessionId": "32-character-hex-id",
  "token": "64-character-hex-bearer-token",
  "expiresAt": 0,
  "expiresInSeconds": 1800,
  "websocketUrl": "wss://virtual-wifi-bridge.mafia-game-d12.workers.dev/api/sessions/..."
}
```

Share the session ID and token only with the intended recipient. The token is a bearer credential.

## Connect to signaling

Connect to the returned WebSocket URL with:

- `token=<session token>`
- `role=sender` on the sending phone
- `role=receiver` on the receiving phone

Example:

`wss://virtual-wifi-bridge.mafia-game-d12.workers.dev/api/sessions/SESSION_ID/ws?token=TOKEN&role=sender`

Each role can have one active connection. Sessions expire after 30 minutes.

## Signaling message format

Send JSON messages with one of these types:

- `offer`
- `answer`
- `ice`
- `ready`
- `reject`
- `bye`

Example:

```json
{ "type": "ready", "payload": null }
```

The other peer receives an envelope containing `type`, `from`, and `payload`.

## Important limitations

- This service only coordinates WebRTC signaling. It does not carry file bytes.
- The Android client does not yet establish a WebRTC peer connection.
- No TURN/relay service is configured.
- Do not treat a successful WebSocket connection as proof that a direct peer connection will work.
- Signaling payloads are limited to 64 KiB.
