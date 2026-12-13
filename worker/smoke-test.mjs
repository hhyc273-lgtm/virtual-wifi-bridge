const BASE = process.env.TORN_WORKER_URL || "http://127.0.0.1:8787";

async function call(path, options = {}) {
  const response = await fetch(BASE + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} failed (${response.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

const ownerPublicKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const memberPublicKey = "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";

const health = await call("/health");
if (!health.ok || health.service !== "TORN") throw new Error("Health check did not identify TORN.");

const session = await call("/api/sessions", { method: "POST", body: JSON.stringify({}) });
if (!/^[a-f0-9]{32}$/.test(session.sessionId || "")) throw new Error("Signaling session ID is invalid.");
if (!/^[a-f0-9]{64}$/.test(session.token || "")) throw new Error("Signaling session token is invalid.");
if (!session.websocketUrl?.startsWith("wss://") || session.expiresInSeconds !== 1800) {
  throw new Error("Signaling session response is incomplete or has an unexpected lifetime.");
}
const missingUpgrade = await fetch(session.websocketUrl.replace(/^wss:\/\//, "http://"), { headers: { Authorization: `Bearer ${session.token}` } });
if (missingUpgrade.status !== 426) throw new Error("Signaling endpoint should require a WebSocket upgrade.");

if (typeof WebSocket !== "function") throw new Error("Node.js WebSocket support is required for signaling smoke tests.");
function connectSignaling(role) {
  const url = session.websocketUrl
    .replace(/^wss:\/\//, "ws://") +
    `?token=${session.token}&role=${role}`;
  const socket = new WebSocket(url);
  const queued = [];
  const waiters = [];
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else queued.push(message);
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const nextMessage = () => {
    if (queued.length) return Promise.resolve(queued.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for a signaling message.")), 5000);
      waiters.push(message => { clearTimeout(timer); resolve(message); });
    });
  };
  return { socket, opened, nextMessage };
}

const sender = connectSignaling("sender");
await sender.opened;
sender.socket.send(JSON.stringify({
  type: "ice",
  payload: { protocol: "udp", candidate: "203.0.113.10:41000" }
}));
await new Promise(resolve => setTimeout(resolve, 150));

const receiver = connectSignaling("receiver");
const replayedCandidatePromise = receiver.nextMessage();
await receiver.opened;
const replayedCandidate = await replayedCandidatePromise;
if (replayedCandidate.type !== "ice" || replayedCandidate.from !== "sender" ||
    replayedCandidate.payload?.candidate !== "203.0.113.10:41000") {
  throw new Error("Late signaling peer did not receive the cached ICE candidate.");
}

const senderCandidatePromise = sender.nextMessage();
receiver.socket.send(JSON.stringify({
  type: "ice",
  payload: { protocol: "udp", candidate: "198.51.100.20:42000" }
}));
const relayedCandidate = await senderCandidatePromise;
if (relayedCandidate.type !== "ice" || relayedCandidate.from !== "receiver" ||
    relayedCandidate.payload?.candidate !== "198.51.100.20:42000") {
  throw new Error("Connected signaling peer did not receive the ICE candidate.");
}
sender.socket.close();
receiver.socket.close();

const network = await call("/api/networks", {
  method: "POST",
  body: JSON.stringify({ publicKey: ownerPublicKey, deviceName: "Smoke owner" })
});
if (!network.networkId || !network.ownerToken || !network.inviteCode) throw new Error("Network creation response is incomplete.");

const join = await call("/api/networks/join", {
  method: "POST",
  body: JSON.stringify({ inviteCode: network.inviteCode, publicKey: memberPublicKey, deviceName: "Smoke member" })
});
if (join.status !== "pending" || !join.memberToken || !join.requestId) throw new Error("Join request was not created as pending.");

const pendingStatus = await call(`/api/networks/${network.networkId}/status`, {
  headers: { Authorization: `Bearer ${join.memberToken}` }
});
if (pendingStatus.status !== "pending") throw new Error("Member should be pending before owner approval.");

const ownerHeaders = { Authorization: `Bearer ${network.ownerToken}` };
const beforeApproval = await call(`/api/networks/${network.networkId}/members`, { headers: ownerHeaders });
if (beforeApproval.pendingRequests?.length !== 1) throw new Error("Owner did not receive the pending request.");

await call(`/api/networks/${network.networkId}/approve`, {
  method: "POST",
  headers: ownerHeaders,
  body: JSON.stringify({ requestId: join.requestId })
});

const approvedStatus = await call(`/api/networks/${network.networkId}/status`, {
  headers: { Authorization: `Bearer ${join.memberToken}` }
});
if (approvedStatus.status !== "approved" || approvedStatus.ipAddress !== "10.77.0.2") {
  throw new Error("Approved member did not receive the expected administrative IP.");
}

const afterApproval = await call(`/api/networks/${network.networkId}/members`, { headers: ownerHeaders });
if (afterApproval.members?.length !== 2 || afterApproval.pendingRequests?.length !== 0) {
  throw new Error("Owner member list was not updated after approval.");
}

const memberPeers = await call(`/api/networks/${network.networkId}/peers`, {
  headers: { Authorization: `Bearer ${join.memberToken}` }
});
if (memberPeers.networkId !== network.networkId || memberPeers.peers?.length !== 2 ||
    !memberPeers.peers.some(peer => peer.publicKey === ownerPublicKey && peer.ipAddress === "10.77.0.1") ||
    !memberPeers.peers.some(peer => peer.publicKey === memberPublicKey && peer.ipAddress === "10.77.0.2")) {
  throw new Error("Approved member did not receive the authenticated public peer roster.");
}
const unauthorizedPeers = await fetch(BASE + `/api/networks/${network.networkId}/peers`, {
  headers: { Authorization: "Bearer invalid-token" }
});
if (unauthorizedPeers.status !== 403) throw new Error("Unapproved callers must not access the peer roster.");


const joinedMember = afterApproval.members.find(member => member.deviceId !== "owner");
if (!joinedMember) throw new Error("Approved device was not listed.");

const rotated = await call(`/api/networks/${network.networkId}/rotate-invite`, {
  method: "POST",
  headers: ownerHeaders,
  body: JSON.stringify({})
});
if (!rotated.inviteCode || rotated.inviteCode === network.inviteCode) throw new Error("Invite rotation did not issue a new code.");

const oldInviteResponse = await fetch(BASE + "/api/networks/join", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ inviteCode: network.inviteCode, publicKey: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=", deviceName: "Old invite test" })
});
if (oldInviteResponse.status !== 403) throw new Error("The previous invite code should have been revoked.");

await call(`/api/networks/${network.networkId}/remove`, {
  method: "POST",
  headers: ownerHeaders,
  body: JSON.stringify({ deviceId: joinedMember.deviceId })
});
const removedResponse = await fetch(BASE + `/api/networks/${network.networkId}/status`, {
  headers: { Authorization: `Bearer ${join.memberToken}` }
});
if (removedResponse.status !== 403) throw new Error("Removed member token should no longer authorize access.");


const malformedPairCode = await fetch(BASE + "/api/pairing/claim", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ code: "1234" })
});
if (malformedPairCode.status !== 404) throw new Error("Pairing codes must contain exactly eight digits.");

const receiverPair = await call("/api/pairing/receiver", { method: "POST", body: JSON.stringify({}) });
if (!/^[0-9]{8}$/.test(receiverPair.code || "") ||
    !/^[a-f0-9]{32}$/.test(receiverPair.sessionId || "") ||
    !/^[a-f0-9]{64}$/.test(receiverPair.receiverToken || "") ||
    receiverPair.expiresInSeconds !== 600) {
  throw new Error("Receiver pairing response is invalid.");
}
const senderPair = await call("/api/pairing/claim", {
  method: "POST", body: JSON.stringify({ code: receiverPair.code })
});
if (senderPair.sessionId !== receiverPair.sessionId ||
    !/^[a-f0-9]{64}$/.test(senderPair.senderToken || "")) {
  throw new Error("Sender could not claim the one-time receiver code.");
}
const replay = await fetch(BASE + "/api/pairing/claim", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ code: receiverPair.code })
});
if (replay.status !== 404) throw new Error("A pairing code must not be reusable.");

async function openPairSocket(token, role, beforeOpen) {
  const socket = new WebSocket(receiverPair.websocketUrl.replace("wss://", "ws://") +
    `?token=${token}&role=${role}`);
  if (beforeOpen) beforeOpen(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return socket;
}
const waitFor = (socket, expectedType) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${expectedType}.`)), 5000);
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.type === expectedType) { clearTimeout(timer); resolve(message); }
  });
});
// Deliberately connect the sender first and send the request before the receiver
// WebSocket opens. The Worker must queue and replay the consent request.
const senderSocket = await openPairSocket(senderPair.senderToken, "sender");
senderSocket.send(JSON.stringify({ type: "pair-request", payload: { deviceName: "TORN sender" } }));
let receiverRequest;
const receiverSocket = await openPairSocket(receiverPair.receiverToken, "receiver");
receiverRequest = waitFor(receiverSocket, "pair-request");
receiverSocket.send(JSON.stringify({ type: "receiver-ready", payload: {} }));
if ((await receiverRequest).from !== "sender") throw new Error("Ready receiver did not receive the queued sender consent request.");
const senderAccepted = waitFor(senderSocket, "pair-accept");
receiverSocket.send(JSON.stringify({ type: "pair-accept", payload: {} }));
if ((await senderAccepted).from !== "receiver") throw new Error("Sender did not receive receiver consent.");
receiverSocket.close();
senderSocket.close();

  const wrongRole = new WebSocket(receiverPair.websocketUrl.replace("wss://", "ws://") +
  `?token=${receiverPair.receiverToken}&role=sender`);
const wrongRoleResult = await new Promise(resolve => {
  wrongRole.addEventListener("open", () => resolve("open"), { once: true });
  wrongRole.addEventListener("error", () => resolve("rejected"), { once: true });
  wrongRole.addEventListener("close", () => resolve("rejected"), { once: true });
});
if (wrongRoleResult !== "rejected") throw new Error("Receiver credentials must not authorize the sender role.");
const wrongReceiverRole = new WebSocket(receiverPair.websocketUrl.replace("wss://", "ws://") +
  `?token=${senderPair.senderToken}&role=receiver`);
const wrongReceiverRoleResult = await new Promise(resolve => {
  wrongReceiverRole.addEventListener("open", () => resolve("open"), { once: true });
  wrongReceiverRole.addEventListener("error", () => resolve("rejected"), { once: true });
  wrongReceiverRole.addEventListener("close", () => resolve("rejected"), { once: true });
});
if (wrongReceiverRoleResult !== "rejected") throw new Error("Sender credentials must not authorize the receiver role.");

console.log("TORN Worker smoke test passed: create, invite, join approval, IP allocation, invite rotation and device revocation and one-time pairing.");
