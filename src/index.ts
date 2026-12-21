import { Room } from "./room";
import { PROVINCES } from "./game/map";
import { EMBEDDED_ASSETS } from "./embedded-assets";
// Static UI files are embedded into the Worker bundle for one-step deployment.\n// Bundle output is generated in CI before Cloudflare upload.

export { Room };

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return json({ ok: true, game: "Generals Arabia", service: "cloudflare-worker", status: "playable-alpha" });
    }
    if (url.pathname === "/api/map" && request.method === "GET") {
      return json({ provinces: PROVINCES });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { playerName?: string };
      const playerName = String(body.playerName || "القائد").trim().slice(0, 20);
      if (!playerName) return json({ error: "أدخل اسم القائد." }, 400);
      const code = roomCode();
      const stub = env.ROOMS.getByName(code);
      const response = await stub.fetch("https://room.internal/init", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, playerName })
      });
      return new Response(response.body, { status: response.status, headers: response.headers });
    }

    const joinMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/join$/);
    if (joinMatch && request.method === "POST") {
      const body = await request.json().catch(() => ({})) as { playerName?: string };
      const playerName = String(body.playerName || "القائد").trim().slice(0, 20);
      if (!playerName) return json({ error: "أدخل اسم القائد." }, 400);
      const stub = env.ROOMS.getByName(joinMatch[1]);
      return stub.fetch("https://room.internal/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerName })
      });
    }

    const wsMatch = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ws$/);
    if (wsMatch) {
      const stub = env.ROOMS.getByName(wsMatch[1]);
      return stub.fetch(new Request("https://room.internal/ws" + url.search, request));
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "المسار غير موجود." }, 404);
    const asset = EMBEDDED_ASSETS[url.pathname];
    if (asset && request.method === "GET") return new Response(asset.body, { headers: { "content-type": asset.contentType, "cache-control": "public, max-age=300" } });
    return new Response("غير موجود", { status: 404 });
  }
};
