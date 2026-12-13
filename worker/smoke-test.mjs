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

console.log("TORN Worker smoke test passed: create, invite, join approval, IP allocation, invite rotation and device revocation.");
