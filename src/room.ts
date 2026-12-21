interface Player {
  id: string;
  name: string;
  token: string;
  joinedAt: number;
}

interface RoomData {
  code: string;
  status: "waiting" | "full";
  players: Player[];
  createdAt: number;
}

export class Room {
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") return this.initialize(request);
    if (url.pathname === "/join" && request.method === "POST") return this.join(request);
    if (url.pathname === "/ws") return this.connect(request, url);
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  private async initialize(request: Request): Promise<Response> {
    const existing = await this.state.storage.get<RoomData>("room");
    if (existing) return Response.json({ error: "الغرفة موجودة مسبقاً." }, { status: 409 });
    const body = await request.json() as { code: string; playerName: string };
    const host: Player = {
      id: crypto.randomUUID(),
      name: body.playerName,
      token: crypto.randomUUID(),
      joinedAt: Date.now()
    };
    const room: RoomData = { code: body.code, status: "waiting", players: [host], createdAt: Date.now() };
    await this.state.storage.put("room", room);
    return Response.json({ code: room.code, playerId: host.id, token: host.token, players: room.players.map(({id,name}) => ({id,name})), status: room.status });
  }

  private async join(request: Request): Promise<Response> {
    const room = await this.state.storage.get<RoomData>("room");
    if (!room) return Response.json({ error: "الغرفة غير موجودة." }, { status: 404 });
    if (room.players.length >= 2) return Response.json({ error: "الغرفة مكتملة." }, { status: 409 });
    const body = await request.json() as { playerName: string };
    const player: Player = {
      id: crypto.randomUUID(),
      name: body.playerName,
      token: crypto.randomUUID(),
      joinedAt: Date.now()
    };
    room.players.push(player);
    room.status = "full";
    await this.state.storage.put("room", room);
    this.broadcast({ type: "room_updated", room: this.publicRoom(room) });
    return Response.json({ code: room.code, playerId: player.id, token: player.token, players: room.players.map(({id,name}) => ({id,name})), status: room.status });
  }

  private async connect(request: Request, url: URL): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required", { status: 426 });
    const room = await this.state.storage.get<RoomData>("room");
    if (!room) return Response.json({ error: "الغرفة غير موجودة." }, { status: 404 });
    const playerId = url.searchParams.get("playerId");
    const token = url.searchParams.get("token");
    const player = room.players.find(p => p.id === playerId && p.token === token);
    if (!player) return Response.json({ error: "بيانات اللاعب غير صحيحة." }, { status: 401 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server, [player.id]);
    server.send(JSON.stringify({ type: "room_updated", room: this.publicRoom(room) }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== "string") return;
    let data: { type?: string };
    try { data = JSON.parse(message); } catch { return; }
    if (data.type === "ping") socket.send(JSON.stringify({ type: "pong", at: Date.now() }));
    // Game commands will be added only after their rules and validation are specified.
  }

  webSocketClose(socket: WebSocket): void {
    try { socket.close(); } catch { /* already closed */ }
  }

  private publicRoom(room: RoomData) {
    return { code: room.code, status: room.status, players: room.players.map(({id,name}) => ({id,name})), createdAt: room.createdAt };
  }

  private broadcast(message: unknown) {
    const payload = JSON.stringify(message);
    for (const socket of this.state.getWebSockets()) {
      try { socket.send(payload); } catch { /* stale connection */ }
    }
  }
}
