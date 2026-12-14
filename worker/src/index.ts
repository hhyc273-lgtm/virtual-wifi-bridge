import { DurableObject } from "cloudflare:workers";

interface Env {
  SESSIONS: DurableObjectNamespace<TransferSession>;
}

type PeerRole = "sender" | "receiver";
type SignalType = "offer" | "answer" | "ice" | "ready" | "reject" | "bye" | "pair-request" | "pair-accept" | "pair-reject" | "receiver-ready";

type NetworkMember = { deviceId: string; deviceName: string; publicKey: string; ipAddress: string; tokenHash: string; joinedAt: number };
type JoinRequest = { requestId: string; deviceName: string; publicKey: string; tokenHash: string; requestedAt: number; status: "pending" | "approved" | "rejected"; ipAddress?: string };
type NetworkRecord = { networkId: string; ownerTokenHash: string; inviteSecretHash: string; members: NetworkMember[]; requests: JoinRequest[] };
const MAX_NETWORK_MEMBERS = 32;
function validNetworkId(value: string): boolean { return /^[a-f0-9]{24}$/.test(value); }
function bearer(request: Request): string { const value = request.headers.get("Authorization") ?? ""; return value.startsWith("Bearer ") ? value.slice(7) : ""; }
function safeEqual(a: string, b: string): boolean { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
function cleanDeviceName(value: unknown): string { if (typeof value !== "string") return "جهاز"; return value.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 48) || "جهاز"; }
function validPublicKey(value: unknown): value is string { return typeof value === "string" && /^[A-Za-z0-9+/]{42,44}={0,2}$/.test(value); }
async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 8192) return null;
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_SIGNAL_BYTES = 64 * 1024;
const ALLOWED_SIGNAL_TYPES = new Set<SignalType>([
  "offer", "answer", "ice", "ready", "reject", "bye", "pair-request", "pair-accept", "pair-reject", "receiver-ready"
]);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
}

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomPairingCode(): string {
  const limit = Math.floor(0x100000000 / 100000000) * 100000000;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0] >= limit);
  return String(value[0] % 100000000).padStart(8, "0");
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
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400"
        }
      });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "TORN", stage: "network-control-plane", features: ["signaling", "private-networks", "device-approval", "one-time-pairing", "receiver-consent"] });
    }

    if (url.pathname === "/api/pairing/receiver" && request.method === "POST") {
      const body = await readJson(request);
      const sessionId = randomHex(16);
      const receiverToken = randomHex(32);
      const expiresAt = Date.now() + 10 * 60 * 1000;
      const code = randomPairingCode();
      const codeHash = await sha256Hex(code);
      const sessionStub = env.SESSIONS.getByName(sessionId);
      const initialized = await sessionStub.fetch("https://session.internal/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenHash: await sha256Hex(receiverToken), expiresAt, paired: true })
      });
      if (!initialized.ok) return json({ error: "session_creation_failed" }, 500);
      const pairStub = env.SESSIONS.getByName(`pair-${codeHash}`);
      const registered = await pairStub.fetch("https://pair.internal/pair-create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeHash, sessionId, expiresAt })
      });
      if (!registered.ok) return json({ error: "pair_code_creation_failed" }, 500);
      return json({ code, sessionId, receiverToken, expiresAt, expiresInSeconds: 600,
        websocketUrl: `wss://${url.host}/api/sessions/${sessionId}/ws` }, 201);
    }

    if (url.pathname === "/api/pairing/claim" && request.method === "POST") {
      const body = await readJson(request);
      const code = typeof body?.code === "string" ? body.code.trim() : "";
      if (!/^[0-9]{8}$/.test(code)) return json({ error: "invalid_or_expired_code" }, 404);
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const rateKey = await sha256Hex(ip);
      const rateStub = env.SESSIONS.getByName(`pair-rate-${rateKey}`);
      const rateResponse = await rateStub.fetch("https://pair.internal/rate-limit", { method: "POST" });
      if (rateResponse.status === 429) return json({ error: "too_many_code_attempts" }, 429);
      const codeHash = await sha256Hex(code);
      const pairStub = env.SESSIONS.getByName(`pair-${codeHash}`);
      const claimed = await pairStub.fetch("https://pair.internal/pair-claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeHash })
      });
      const pairData = await claimed.json() as Record<string, unknown>;
      if (!claimed.ok || typeof pairData.sessionId !== "string") return json({ error: "invalid_or_expired_code" }, 404);
      const senderToken = randomHex(32);
      const sessionStub = env.SESSIONS.getByName(pairData.sessionId);
      const authorized = await sessionStub.fetch("https://session.internal/claim-sender", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senderTokenHash: await sha256Hex(senderToken) })
      });
      if (!authorized.ok) return json({ error: "pairing_already_used" }, 409);
      return json({ sessionId: pairData.sessionId, senderToken, expiresAt: pairData.expiresAt,
        websocketUrl: `wss://${url.host}/api/sessions/${pairData.sessionId}/ws` }, 200);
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


    if (url.pathname === "/api/networks" && request.method === "POST") {
      const body = await readJson(request);
      if (!body || !validPublicKey(body.publicKey)) return json({ error: "valid_public_key_required" }, 400);
      const networkId = randomHex(12);
      const ownerToken = randomHex(32);
      const inviteSecret = randomHex(16);
      const stub = env.SESSIONS.getByName(`network-${networkId}`);
      const created = await stub.fetch("https://network.internal/network-create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ networkId, ownerTokenHash: await sha256Hex(ownerToken), inviteSecretHash: await sha256Hex(inviteSecret), publicKey: body.publicKey, deviceName: cleanDeviceName(body.deviceName) })
      });
      if (!created.ok) return json({ error: "network_creation_failed" }, 500);
      return json({ networkId, ownerToken, inviteCode: `${networkId}.${inviteSecret}`, ipAddress: "10.77.0.1", status: "created" }, 201);
    }

    if (url.pathname === "/api/networks/join" && request.method === "POST") {
      const body = await readJson(request);
      const inviteCode = typeof body?.inviteCode === "string" ? body.inviteCode.trim() : "";
      const match = inviteCode.match(/^([a-f0-9]{24})\.([a-f0-9]{32})$/);
      if (!match || !validPublicKey(body?.publicKey)) return json({ error: "invalid_invite_or_public_key" }, 400);
      const memberToken = randomHex(32);
      const stub = env.SESSIONS.getByName(`network-${match[1]}`);
      const joined = await stub.fetch("https://network.internal/join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteSecretHash: await sha256Hex(match[2]), tokenHash: await sha256Hex(memberToken), publicKey: body.publicKey, deviceName: cleanDeviceName(body.deviceName) })
      });
      const data = await joined.json() as Record<string, unknown>;
      if (!joined.ok) return json(data, joined.status);
      return json({ networkId: match[1], memberToken, requestId: data.requestId, status: "pending" }, 201);
    }

    const networkMatch = url.pathname.match(/^\/api\/networks\/([a-f0-9]{24})\/(members|peers|approve|reject|status|rotate-invite|remove)$/);
    if (networkMatch) {
      const [, networkId, action] = networkMatch;
      const stub = env.SESSIONS.getByName(`network-${networkId}`);
      const headers = new Headers({ "Authorization": `Bearer ${bearer(request)}` });
      let body = request.method === "POST" ? await request.text() : undefined;
      if (action === "rotate-invite" && request.method === "POST") {
        const inviteSecret = randomHex(16);
        body = JSON.stringify({ inviteSecretHash: await sha256Hex(inviteSecret) });
        headers.set("Content-Type", "application/json");
        const rotated = await stub.fetch(new Request("https://network.internal/rotate-invite", { method: "POST", headers, body }));
        if (!rotated.ok) return new Response(await rotated.text(), { status: rotated.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
        return json({ inviteCode: `${networkId}.${inviteSecret}` });
      }
      if (body !== undefined) headers.set("Content-Type", "application/json");
      const result = await stub.fetch(new Request(`https://network.internal/${action}`, { method: request.method, headers, body }));
      return new Response(await result.text(), { status: result.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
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

  private async trace(event: string, role: PeerRole | "unknown" = "unknown", fields: Record<string, unknown> = {}): Promise<void> {
    const sessionTag = (await sha256Hex(this.ctx.id.toString())).slice(0, 10);
    console.log(JSON.stringify({ component: "torn-signaling", at: new Date().toISOString(), sessionTag, event, role, ...fields }));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/rate-limit" && request.method === "POST") {
      const now = Date.now();
      const allowed = await this.ctx.storage.transaction(async txn => {
        const state = await txn.get<{ windowStartedAt: number; count: number }>("rate");
        const current = !state || now - state.windowStartedAt >= 10 * 60 * 1000
          ? { windowStartedAt: now, count: 0 } : state;
        current.count += 1;
        await txn.put("rate", current);
        return current.count <= 10;
      });
      return new Response(allowed ? "ok" : "rate_limited", { status: allowed ? 200 : 429 });
    }

    if (url.pathname === "/pair-create" && request.method === "POST") {
      const body = await request.json() as { codeHash?: string; sessionId?: string; expiresAt?: number };
      if (!body.codeHash || !/^[a-f0-9]{64}$/.test(body.codeHash) ||
          !body.sessionId || !validSessionId(body.sessionId) ||
          typeof body.expiresAt !== "number" || body.expiresAt <= Date.now()) {
        return new Response("invalid_pair", { status: 400 });
      }
      if (await this.ctx.storage.get("pair")) return new Response("already_created", { status: 409 });
      await this.ctx.storage.put("pair", { codeHash: body.codeHash, sessionId: body.sessionId,
        expiresAt: body.expiresAt, attempts: 0, consumed: false });
      await this.ctx.storage.setAlarm(body.expiresAt);
      return new Response("created", { status: 201 });
    }

    if (url.pathname === "/pair-claim" && request.method === "POST") {
      const body = await request.json() as { codeHash?: string };
      const result = await this.ctx.storage.transaction(async txn => {
        const pair = await txn.get<{ codeHash: string; sessionId: string; expiresAt: number; attempts: number; consumed: boolean }>("pair");
        if (!pair || pair.expiresAt <= Date.now() || pair.consumed ||
            typeof body.codeHash !== "string" || !safeEqual(pair.codeHash, body.codeHash)) {
          if (pair && !pair.consumed && pair.expiresAt > Date.now()) {
            pair.attempts += 1;
            if (pair.attempts >= 5) pair.consumed = true;
            await txn.put("pair", pair);
          }
          return null;
        }
        pair.consumed = true;
        await txn.put("pair", pair);
        return { sessionId: pair.sessionId, expiresAt: pair.expiresAt };
      });
      return result ? json(result) : json({ error: "invalid_or_expired_code" }, 404);
    }

    if (url.pathname === "/claim-sender" && request.method === "POST") {
      const body = await request.json() as { senderTokenHash?: string };
      if (!body.senderTokenHash || !/^[a-f0-9]{64}$/.test(body.senderTokenHash)) {
        return new Response("invalid_sender_token", { status: 400 });
      }
      const result = await this.ctx.storage.transaction(async txn => {
        const session = await txn.get<{ tokenHash: string; expiresAt: number; senderTokenHash?: string }>("session");
        if (!session || session.expiresAt <= Date.now() || session.senderTokenHash) return false;
        session.senderTokenHash = body.senderTokenHash;
        await txn.put("session", session);
        return true;
      });
      return new Response(result ? "claimed" : "already_claimed", { status: result ? 200 : 409 });
    }

    if (url.pathname === "/create" && request.method === "POST") {
      const body = await request.json() as { tokenHash?: string; expiresAt?: number; paired?: boolean };
      if (!body.tokenHash || !/^[a-f0-9]{64}$/.test(body.tokenHash) ||
          typeof body.expiresAt !== "number" || body.expiresAt <= Date.now()) {
        return new Response("invalid_session", { status: 400 });
      }

      const existing = await this.ctx.storage.get("session");
      if (existing) return new Response("already_created", { status: 409 });

      await this.ctx.storage.put("session", {
        tokenHash: body.tokenHash,
        expiresAt: body.expiresAt,
        paired: body.paired === true
      });
      await this.ctx.storage.setAlarm(body.expiresAt);
      return new Response("created", { status: 201 });
    }


    if (url.pathname === "/network-create" && request.method === "POST") return this.createNetwork(request);
    if (url.pathname === "/join" && request.method === "POST") return this.joinNetwork(request);
    if (url.pathname === "/members" && request.method === "GET") return this.listMembers(request);
    if (url.pathname === "/peers" && request.method === "GET") return this.listPeers(request);
    if (url.pathname === "/approve" && request.method === "POST") return this.approveRequest(request);
    if (url.pathname === "/reject" && request.method === "POST") return this.rejectRequest(request);
    if (url.pathname === "/status" && request.method === "GET") return this.memberStatus(request);
    if (url.pathname === "/rotate-invite" && request.method === "POST") return this.rotateInvite(request);
    if (url.pathname === "/remove" && request.method === "POST") return this.removeMember(request);

    if (url.pathname !== "/ws" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("not_found", { status: 404 });
    }

    // Prefer the Authorization header so the bearer token is not exposed in URL logs.
    // Query-token fallback is retained temporarily for older clients and CI smoke tests.
    const token = bearer(request) || url.searchParams.get("token") || "";
    const role = url.searchParams.get("role") as PeerRole | null;
    if (!token || (role !== "sender" && role !== "receiver")) {
      return new Response("unauthorized", { status: 401 });
    }

    const stored = await this.ctx.storage.get<{ tokenHash: string; senderTokenHash?: string; expiresAt: number; paired?: boolean }>("session");
    const expectedTokenHash = stored?.paired
      ? (role === "sender" ? stored.senderTokenHash : stored.tokenHash)
      : stored?.tokenHash;
    if (!stored || stored.expiresAt <= Date.now() ||
        !expectedTokenHash || !safeEqual(await sha256Hex(token), expectedTokenHash)) {
      await this.trace("ws_rejected", role, { reason: "session_invalid_or_expired" });
      return new Response("session_invalid_or_expired", { status: 401 });
    }

    if (this.ctx.getWebSockets(role).length > 0) {
      await this.trace("ws_rejected", role, { reason: "role_already_connected", peerCount: this.ctx.getWebSockets(role).length });
      return new Response("role_already_connected", { status: 409 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ role, connectedAt: Date.now() });

    // Wait for the receiver app to confirm its WebSocket is open before
    // delivering any queued consent request.
    if (role === "receiver") {
      await this.ctx.storage.put("receiver:ready", false);
    }
    await this.trace("ws_open", role, { readyState: server.readyState, rolePeerCount: this.ctx.getWebSockets(role).length });

    // ICE candidates may arrive before the other peer opens its WebSocket.
    // Replay the latest candidate from the opposite role on late connection.
    const oppositeRole: PeerRole = role === "sender" ? "receiver" : "sender";
    const cachedCandidate = await this.ctx.storage.get<unknown>(`ice:${oppositeRole}`);
    if (cachedCandidate !== undefined) {
      server.send(JSON.stringify({
        type: "ice",
        from: oppositeRole,
        payload: cachedCandidate
      }));
    }

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }


  private async createNetwork(request: Request): Promise<Response> {
    const body = await readJson(request);
    if (!body || typeof body.networkId !== "string" || !validNetworkId(body.networkId) ||
        typeof body.ownerTokenHash !== "string" || !/^[a-f0-9]{64}$/.test(body.ownerTokenHash) ||
        typeof body.inviteSecretHash !== "string" || !/^[a-f0-9]{64}$/.test(body.inviteSecretHash) ||
        !validPublicKey(body.publicKey)) return json({ error: "invalid_network_data" }, 400);
    if (await this.ctx.storage.get("network")) return json({ error: "network_exists" }, 409);
    const now = Date.now();
    const record: NetworkRecord = {
      networkId: body.networkId,
      ownerTokenHash: body.ownerTokenHash,
      inviteSecretHash: body.inviteSecretHash,
      members: [{ deviceId: "owner", deviceName: cleanDeviceName(body.deviceName), publicKey: body.publicKey, ipAddress: "10.77.0.1", tokenHash: body.ownerTokenHash, joinedAt: now }],
      requests: []
    };
    await this.ctx.storage.put("network", record);
    return json({ ok: true }, 201);
  }

  private async joinNetwork(request: Request): Promise<Response> {
    const body = await readJson(request);
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!body || typeof body.inviteSecretHash !== "string" || !safeEqual(body.inviteSecretHash, record.inviteSecretHash) ||
        typeof body.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(body.tokenHash) || !validPublicKey(body.publicKey)) {
      return json({ error: "invalid_invite" }, 403);
    }
    if (record.members.length + record.requests.filter(r => r.status === "pending").length >= MAX_NETWORK_MEMBERS) return json({ error: "network_full" }, 409);
    if (record.members.some(m => m.publicKey === body.publicKey) || record.requests.some(r => r.publicKey === body.publicKey && r.status === "pending")) {
      return json({ error: "device_already_registered" }, 409);
    }
    const requestId = randomHex(12);
    record.requests.push({ requestId, deviceName: cleanDeviceName(body.deviceName), publicKey: body.publicKey, tokenHash: body.tokenHash, requestedAt: Date.now(), status: "pending" });
    await this.ctx.storage.put("network", record);
    return json({ requestId, status: "pending" }, 201);
  }

  private async isNetworkOwner(request: Request, record: NetworkRecord): Promise<boolean> {
    const token = bearer(request);
    return !!token && safeEqual(await sha256Hex(token), record.ownerTokenHash);
  }

  private async listMembers(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!await this.isNetworkOwner(request, record)) return json({ error: "owner_authorization_required" }, 403);
    return json({
      networkId: record.networkId,
      members: record.members.map(({ tokenHash: _secret, ...member }) => member),
      pendingRequests: record.requests.filter(r => r.status === "pending").map(r => ({ requestId: r.requestId, deviceName: r.deviceName, publicKey: r.publicKey, requestedAt: r.requestedAt }))
    });
  }

  private async listPeers(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    const token = bearer(request);
    if (!token) return json({ error: "member_authorization_required" }, 403);
    const tokenHash = await sha256Hex(token);
    const isApprovedMember = record.members.some(member => safeEqual(member.tokenHash, tokenHash));
    if (!isApprovedMember) return json({ error: "member_authorization_required" }, 403);
    // Share only the public WireGuard roster with approved members; never expose bearer hashes.
    return json({
      networkId: record.networkId,
      peers: record.members.map(({ publicKey, ipAddress }) => ({ publicKey, ipAddress }))
    });
  }

  private async approveRequest(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!await this.isNetworkOwner(request, record)) return json({ error: "owner_authorization_required" }, 403);
    const body = await readJson(request);
    const req = record.requests.find(r => r.requestId === body?.requestId && r.status === "pending");
    if (!req) return json({ error: "request_not_found" }, 404);
    if (record.members.length >= MAX_NETWORK_MEMBERS) return json({ error: "network_full" }, 409);
    const used = new Set(record.members.map(m => m.ipAddress));
    let host = 2;
    while (host <= 254 && used.has(`10.77.0.${host}`)) host++;
    if (host > 254) return json({ error: "ip_pool_exhausted" }, 409);
    const ipAddress = `10.77.0.${host}`;
    record.members.push({ deviceId: randomHex(8), deviceName: req.deviceName, publicKey: req.publicKey, ipAddress, tokenHash: req.tokenHash, joinedAt: Date.now() });
    req.status = "approved";
    req.ipAddress = ipAddress;
    await this.ctx.storage.put("network", record);
    return json({ ok: true, ipAddress });
  }

  private async rejectRequest(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!await this.isNetworkOwner(request, record)) return json({ error: "owner_authorization_required" }, 403);
    const body = await readJson(request);
    const req = record.requests.find(r => r.requestId === body?.requestId && r.status === "pending");
    if (!req) return json({ error: "request_not_found" }, 404);
    req.status = "rejected";
    await this.ctx.storage.put("network", record);
    return json({ ok: true });
  }


  private async rotateInvite(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!await this.isNetworkOwner(request, record)) return json({ error: "owner_authorization_required" }, 403);
    const body = await readJson(request);
    if (!body || typeof body.inviteSecretHash !== "string" || !/^[a-f0-9]{64}$/.test(body.inviteSecretHash)) {
      return json({ error: "invalid_invite_secret" }, 400);
    }
    record.inviteSecretHash = body.inviteSecretHash;
    await this.ctx.storage.put("network", record);
    return json({ ok: true });
  }

  private async removeMember(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    if (!await this.isNetworkOwner(request, record)) return json({ error: "owner_authorization_required" }, 403);
    const body = await readJson(request);
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId : "";
    if (!deviceId || deviceId === "owner") return json({ error: "invalid_device_id" }, 400);
    const index = record.members.findIndex(member => member.deviceId === deviceId);
    if (index < 0) return json({ error: "device_not_found" }, 404);
    const [removed] = record.members.splice(index, 1);
    record.requests = record.requests.filter(joinRequest => joinRequest.tokenHash !== removed.tokenHash);
    await this.ctx.storage.put("network", record);
    return json({ ok: true });
  }

  private async memberStatus(request: Request): Promise<Response> {
    const record = await this.ctx.storage.get<NetworkRecord>("network");
    if (!record) return json({ error: "network_not_found" }, 404);
    const tokenHash = await sha256Hex(bearer(request));
    const member = record.members.find(m => safeEqual(m.tokenHash, tokenHash));
    if (member) return json({ status: "approved", deviceName: member.deviceName, ipAddress: member.ipAddress, membersCount: record.members.length });
    const req = record.requests.find(r => safeEqual(r.tokenHash, tokenHash));
    if (!req) return json({ error: "invalid_member_token" }, 403);
    return json({ status: req.status, deviceName: req.deviceName, ipAddress: req.ipAddress ?? null });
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
      await this.trace("message_rejected", role, { reason: "unsupported_signal" });
      socket.close(1008, "unsupported_signal");
      return;
    }

    await this.trace("message_received", role, {
      type: parsed.type,
      messageBytes: new TextEncoder().encode(raw).byteLength,
      readyState: socket.readyState,
      oppositePeerCount: this.ctx.getWebSockets(role === "sender" ? "receiver" : "sender").length
    });

    const payload = parsed.payload ?? null;
    const envelope = JSON.stringify({
      type: parsed.type,
      from: role,
      payload
    });

    // Keep only the most recent ICE candidate for each side. This closes the
    // race where one peer advertises before the other peer has connected.
    if (parsed.type === "ice") {
      await this.ctx.storage.put(`ice:${role}`, payload);
    }

    // The receiver explicitly announces that its client-side WebSocket is
    // open. This avoids sending a queued prompt during the HTTP upgrade race.
    if (parsed.type === "receiver-ready" && role === "receiver") {
      await this.ctx.storage.put("receiver:ready", true);
      const pending = await this.ctx.storage.get<unknown>("pending:pair-request");
      const delivered = await this.ctx.storage.get<boolean>("pair-request:delivered");
      await this.trace("receiver_ready", role, { hasPendingRequest: pending !== undefined, alreadyDelivered: delivered === true, readyState: socket.readyState });
      if (pending !== undefined && !delivered) {
        try {
          socket.send(JSON.stringify({ type: "pair-request", from: "sender", payload: pending }));
          await this.ctx.storage.put("pair-request:delivered", true);
          await this.trace("pair_request_forward_attempt", role, { target: "receiver", readyState: socket.readyState, sendCall: "returned_without_throw" });
        } catch {
          await this.ctx.storage.put("pair-request:delivered", false);
          await this.trace("pair_request_forward_error", role, { target: "receiver", readyState: socket.readyState });
        }
      }
      return;
    }

    // Keep the request until the receiver accepts/rejects it. Sender retries
    // are deduplicated, and reconnecting receivers can receive it again.
    if (parsed.type === "pair-request" && role === "sender") {
      const delivered = await this.ctx.storage.get<boolean>("pair-request:delivered");
      if (delivered) {
        await this.trace("pair_request_ignored", role, { reason: "already_delivered" });
        return;
      }
      await this.ctx.storage.put("pending:pair-request", payload);
      const receiverReady = await this.ctx.storage.get<boolean>("receiver:ready");
      const receivers = receiverReady ? this.ctx.getWebSockets("receiver") : [];
      await this.trace("pair_request_queued", role, { receiverReady, receiverPeerCount: receivers.length });
      if (receiverReady) {
        let sent = false;
        for (const peer of receivers) {
          try {
            peer.send(JSON.stringify({ type: "pair-request", from: "sender", payload }));
            sent = true;
            await this.trace("pair_request_forward_attempt", role, { target: "receiver", readyState: peer.readyState, sendCall: "returned_without_throw" });
          } catch {
            await this.trace("pair_request_forward_error", role, { target: "receiver", readyState: peer.readyState });
          }
        }
        await this.ctx.storage.put("pair-request:delivered", sent);
        await this.trace("pair_request_delivery_state", role, { sent });
      }
      return;
    }

    if ((parsed.type === "pair-accept" || parsed.type === "pair-reject") && role === "receiver") {
      await this.trace("pair_request_resolved", role, { type: parsed.type });
      await this.ctx.storage.delete("pending:pair-request");
      await this.ctx.storage.delete("pair-request:delivered");
    }

    const peers = this.ctx.getWebSockets(role === "sender" ? "receiver" : "sender");
    let forwarded = 0;
    let forwardErrors = 0;
    for (const peer of peers) {
      try {
        peer.send(envelope);
        forwarded += 1;
      } catch {
        forwardErrors += 1;
      }
    }
    await this.trace("message_forwarded", role, { type: parsed.type, peerCount: peers.length, forwarded, forwardErrors });
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    const role = (socket.deserializeAttachment() as { role?: PeerRole } | null)?.role;
    await this.trace("ws_close", role === "sender" || role === "receiver" ? role : "unknown", { readyState: socket.readyState });
    if (role === "sender" || role === "receiver") {
      // Do not replay an endpoint that belonged to a closed socket after reconnect.
      await this.ctx.storage.delete(`ice:${role}`);
      if (role === "receiver") {
        await this.ctx.storage.put("receiver:ready", false);
        await this.ctx.storage.put("pair-request:delivered", false);
      }
    }
    try {
      socket.close();
    } catch {
      // The peer may already have completed the close handshake.
    }
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    const role = (socket.deserializeAttachment() as { role?: PeerRole } | null)?.role;
    await this.trace("ws_error", role === "sender" || role === "receiver" ? role : "unknown", { readyState: socket.readyState });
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
