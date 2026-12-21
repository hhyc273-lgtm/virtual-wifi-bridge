const $ = (id) => document.getElementById(id);
let session = null;
let socket = null;

function feedback(message, kind = "") {
  $("feedback").textContent = message;
  $("feedback").className = "feedback " + kind;
}
function playerName() {
  return $("playerName").value.trim() || "القائد";
}
async function api(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "تعذر تنفيذ الطلب.");
  return data;
}
function renderPlayers(players = []) {
  $("players").innerHTML = "";
  players.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "player";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = index + 1;
    const name = document.createElement("b");
    name.textContent = player.name;
    const status = document.createElement("small");
    status.textContent = index === 0 ? "مضيف الغرفة" : "انضم حديثاً";
    row.append(avatar, name, status);
    $("players").append(row);
  });
}
function showRoom(data) {
  session = data;
  $("lobby").classList.remove("hidden");
  $("roomCodeDisplay").textContent = data.code;
  $("roomStatus").textContent = data.status === "full" ? "اكتمل اللاعبون" : "بانتظار لاعب";
  renderPlayers(data.players);
}
function connect() {
  if (!session) return;
  if (socket) socket.close();
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${scheme}//${location.host}/api/rooms/${session.code}/ws?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
  socket.addEventListener("open", () => {
    $("connectionText").textContent = "متصل بالغرفة";
    $("connectionDot").parentElement.classList.add("online");
    feedback("الاتصال بالغرفة مباشر.", "success");
  });
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.type === "room_updated") showRoom({ ...session, ...message.room });
  });
  socket.addEventListener("close", () => {
    $("connectionText").textContent = "انقطع اتصال الغرفة";
    $("connectionDot").parentElement.classList.remove("online");
  });
}
$("createRoom").addEventListener("click", async () => {
  $("createRoom").disabled = true;
  feedback("جارٍ إنشاء الغرفة...");
  try {
    const data = await api("/api/rooms", { playerName: playerName() });
    showRoom(data);
    connect();
  } catch (error) { feedback(error.message, "error"); }
  finally { $("createRoom").disabled = false; }
});
$("joinRoom").addEventListener("click", async () => {
  const code = $("roomCode").value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return feedback("أدخل رمزاً صحيحاً من 6 خانات.", "error");
  $("joinRoom").disabled = true;
  feedback("جارٍ الانضمام إلى الغرفة...");
  try {
    const data = await api(`/api/rooms/${code}/join`, { playerName: playerName() });
    showRoom(data);
    connect();
  } catch (error) { feedback(error.message, "error"); }
  finally { $("joinRoom").disabled = false; }
});
$("copyCode").addEventListener("click", async () => {
  if (!session) return;
  try { await navigator.clipboard.writeText(session.code); $("copyCode").textContent = "تم النسخ"; }
  catch { feedback("تعذر النسخ تلقائياً؛ انسخ الرمز يدوياً.", "error"); }
});
$("roomCode").addEventListener("input", event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6); });
fetch("/api/health").then(r => r.json()).then(data => {
  $("connectionText").textContent = data.ok ? "الخدمة جاهزة" : "الخدمة غير متاحة";
  $("connectionDot").parentElement.classList.toggle("online", !!data.ok);
}).catch(() => { $("connectionText").textContent = "غير متصل بالخادم"; });
