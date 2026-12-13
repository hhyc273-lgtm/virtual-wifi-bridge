import { DurableObject } from "cloudflare:workers";

interface Env {
  SESSIONS: DurableObjectNamespace<TransferSession>;
}

type PeerRole = "sender" | "receiver";
type SignalType = "offer" | "answer" | "ice" | "ready" | "reject" | "bye";

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_SIGNAL_BYTES = 64 * 1024;
const ALLOWED_SIGNAL_TYPES = new Set<SignalType>([
  "offer", "answer", "ice", "ready", "reject", "bye"
]);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function validSessionId(value: string): boolean {
  return /^[a-f0-9]{32}$/.test(value);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400"
        }
      });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "virtual-wifi-bridge", stage: "signaling-foundation" });
    }

    if (url.pathname === "/api/sessions" && request.method === "POST") {
      const sessionId = randomHex(16);
      const token = randomHex(32);
      const expiresAt = Date.now() + SESSION_TTL_MS;
      const stub = env.SESSIONS.getByName(sessionId);
      const initResponse = await stub.fetch("https://session.internal/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenHash: await sha256Hex(token), expiresAt })
      });

      if (!initResponse.ok) {
        return json({ error: "session_creation_failed" }, 500);
      }

      return json({
        sessionId,
        token,
        expiresAt,
        expiresInSeconds: Math.floor(SESSION_TTL_MS / 1000),
        websocketUrl: `wss://${url.host}/api/sessions/${sessionId}/ws`
      }, 201);
    }

    const match = url.pathname.match(/^\/api\/sessions\/([a-f0-9]{32})\/ws$/);
    if (match && request.method === "GET") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ error: "websocket_upgrade_required" }, 426);
      }
      const stub = env.SESSIONS.getByName(match[1]);
      const internalUrl = new URL("https://session.internal/ws");
      internalUrl.search = url.search;
      return stub.fetch(new Request(internalUrl, request));
    }

    return json({ error: "not_found" }, 404);
  }
};

export class TransferSession extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/create" && request.method === "POST") {
      const body = await request.json() as { tokenHash?: string; expiresAt?: number };
      if (!body.tokenHash || !/^[a-f0-9]{64}$/.test(body.tokenHash) ||
          typeof body.expiresAt !== "number" || body.expiresAt <= Date.now()) {
        return new Response("invalid_session", { status: 400 });
      }

      const existing = await this.ctx.storage.get("session");
      if (existing) return new Response("already_created", { status: 409 });

      await this.ctx.storage.put("session", {
        tokenHash: body.tokenHash,
        expiresAt: body.expiresAt
      });
      await this.ctx.storage.setAlarm(body.expiresAt);
      return new Response("created", { status: 201 });
    }

    if (url.pathname !== "/ws" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("not_found", { status: 404 });
    }

    const token = url.searchParams.get("token") ?? "";
    const role = url.searchParams.get("role") as PeerRole | null;
    if (!token || (role !== "sender" && role !== "receiver")) {
      return new Response("unauthorized", { status: 401 });
    }

    const stored = await this.ctx.storage.get<{ tokenHash: string; expiresAt: number }>("session");
    if (!stored || stored.expiresAt <= Date.now() ||
        await sha256Hex(token) !== stored.tokenHash) {
      return new Response("session_invalid_or_expired", { status: 401 });
    }

    if (this.ctx.getWebSockets(role).length > 0) {
      return new Response("role_already_connected", { status: 409 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role, connectedAt: Date.now() });

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const role = (socket.deserializeAttachment() as { role?: PeerRole } | null)?.role;
    if (role !== "sender" && role !== "receiver") {
      socket.close(1008, "invalid_peer");
      return;
    }

    const raw = typeof message === "string"
      ? message
      : new TextDecoder().decode(message);

    if (new TextEncoder().encode(raw).byteLength > MAX_SIGNAL_BYTES) {
      socket.close(1009, "message_too_large");
      return;
    }

    let parsed: { type?: string; payload?: unknown };
    try {
      parsed = JSON.parse(raw) as { type?: string; payload?: unknown };
    } catch {
      socket.close(1007, "invalid_json");
      return;
    }

    if (!parsed.type || !ALLOWED_SIGNAL_TYPES.has(parsed.type as SignalType)) {
      socket.close(1008, "unsupported_signal");
      return;
    }

    const envelope = JSON.stringify({
      type: parsed.type,
      from: role,
      payload: parsed.payload ?? null
    });

    for (const peer of this.ctx.getWebSockets(role === "sender" ? "receiver" : "sender")) {
      try {
        peer.send(envelope);
      } catch {
        // A disconnected peer will be handled by the next connection attempt.
      }
    }
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    try {
      socket.close();
    } catch {
      // The peer may already have completed the close handshake.
    }
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    try {
      socket.close(1011, "socket_error");
    } catch {
      // Ignore an already closed socket.
    }
  }

  async alarm(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.close(1000, "session_expired");
      } catch {
        // Ignore closed sockets.
      }
    }
    await this.ctx.storage.deleteAll();
  }
}
