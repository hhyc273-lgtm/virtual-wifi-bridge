// src/room.ts
import { DurableObject } from "cloudflare:workers";

// src/game/economy.ts
var BUILDING_SLOTS_PER_PROVINCE = 8;
var BUILD_COST = {
  gold_mine: 1500,
  main_arms_factory: 3e3,
  barracks: 2e3,
  war_airfield: 5e3,
  hospital: 2500
};
var UPGRADE_COST = {
  gold_mine: { 2: 2e3, 3: 2500 },
  barracks: { 2: 2e3, 3: 3e3 },
  war_airfield: { 2: 3e3, 3: 6e3 },
  hospital: { 2: 3500, 3: 5e3 },
  main_arms_factory: { 2: 3500, 3: 5e3 }
};
var GOLD_PRODUCTION = {
  1: { amount: 150, everyMs: 5e3 },
  2: { amount: 150, everyMs: 3e3 },
  3: { amount: 170, everyMs: 1e3 }
};
function createEconomy(playerIds, provinceOwners) {
  const players = {};
  for (const id of playerIds) players[id] = { id, gold: 1500 };
  const provinces = {};
  for (const [id, ownerId] of Object.entries(provinceOwners)) {
    if (!players[ownerId]) throw new Error("Province owner must be a player in this match.");
    provinces[id] = { id, ownerId, buildings: [] };
  }
  return { players, provinces };
}
function cloneState(state) {
  return {
    players: Object.fromEntries(Object.entries(state.players).map(([id, player]) => [id, { ...player }])),
    provinces: Object.fromEntries(
      Object.entries(state.provinces).map(([id, province]) => [
        id,
        { ...province, buildings: province.buildings.map((building) => ({ ...building, maxHp: building.maxHp ?? 100, hp: building.hp ?? building.maxHp ?? 100 })) }
      ])
    )
  };
}
function buildBuilding(state, playerId, provinceId, type, now) {
  if (!Number.isFinite(now) || now < 0) return { ok: false, error: "INVALID_TIME" };
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  if (!Object.prototype.hasOwnProperty.call(BUILD_COST, type)) return { ok: false, error: "UNKNOWN_BUILDING" };
  if (province.buildings.length >= BUILDING_SLOTS_PER_PROVINCE) {
    return { ok: false, error: "PROVINCE_SLOTS_FULL" };
  }
  if (type === "hospital" && province.buildings.some((building) => building.type === "hospital")) {
    return { ok: false, error: "HOSPITAL_ALREADY_EXISTS" };
  }
  const cost = BUILD_COST[type];
  if (player.gold < cost) return { ok: false, error: "INSUFFICIENT_GOLD" };
  const next = cloneState(state);
  next.players[playerId].gold -= cost;
  next.provinces[provinceId].buildings.push({
    id: crypto.randomUUID(),
    type,
    level: 1,
    createdAt: now,
    lastProductionAt: now,
    lastHealAt: now,
    hp: 100,
    maxHp: 100
  });
  return { ok: true, state: next };
}
function upgradeBuilding(state, playerId, provinceId, buildingId, now) {
  if (!Number.isFinite(now) || now < 0) return { ok: false, error: "INVALID_TIME" };
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  const building = province.buildings.find((item) => item.id === buildingId);
  if (!building) return { ok: false, error: "BUILDING_NOT_FOUND" };
  if (building.level >= 3) return { ok: false, error: "MAX_LEVEL_REACHED" };
  const nextLevel = building.level + 1;
  const cost = UPGRADE_COST[building.type]?.[nextLevel];
  if (cost === void 0) return { ok: false, error: "BUILDING_NOT_UPGRADEABLE" };
  if (player.gold < cost) return { ok: false, error: "INSUFFICIENT_GOLD" };
  const next = cloneState(state);
  next.players[playerId].gold -= cost;
  const nextBuilding = next.provinces[provinceId].buildings.find((item) => item.id === buildingId);
  nextBuilding.level = nextLevel;
  nextBuilding.lastProductionAt = now;
  nextBuilding.lastHealAt = now;
  return { ok: true, state: next };
}
function repairBuilding(state, playerId, provinceId, buildingId) {
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  const building = province.buildings.find((item) => item.id === buildingId);
  if (!building) return { ok: false, error: "BUILDING_NOT_FOUND" };
  const maxHp = building.maxHp ?? 100;
  const hp = building.hp ?? maxHp;
  if (hp >= maxHp) return { ok: false, error: "BUILDING_NOT_DAMAGED" };
  if (player.gold < 1e3) return { ok: false, error: "INSUFFICIENT_GOLD" };
  const next = cloneState(state);
  next.players[playerId].gold -= 1e3;
  const target = next.provinces[provinceId].buildings.find((item) => item.id === buildingId);
  target.maxHp = maxHp;
  target.hp = maxHp;
  return { ok: true, state: next };
}
function demolishBuilding(state, playerId, provinceId, buildingId) {
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  if (!province.buildings.some((item) => item.id === buildingId)) return { ok: false, error: "BUILDING_NOT_FOUND" };
  const next = cloneState(state);
  next.provinces[provinceId].buildings = next.provinces[provinceId].buildings.filter((item) => item.id !== buildingId);
  next.players[playerId].gold += 500;
  return { ok: true, state: next };
}
function processGoldProduction(state, now) {
  if (!Number.isFinite(now) || now < 0) return { ok: false, error: "INVALID_TIME" };
  const next = cloneState(state);
  for (const province of Object.values(next.provinces)) {
    const owner = next.players[province.ownerId];
    if (!owner) continue;
    for (const building of province.buildings) {
      if (building.type !== "gold_mine") continue;
      const production = GOLD_PRODUCTION[building.level];
      const elapsed = now - building.lastProductionAt;
      if (elapsed < 0) return { ok: false, error: "INVALID_TIME" };
      const intervals = Math.floor(elapsed / production.everyMs);
      if (intervals <= 0) continue;
      owner.gold += intervals * production.amount;
      building.lastProductionAt += intervals * production.everyMs;
    }
  }
  return { ok: true, state: next };
}

// src/game/map.ts
var PROVINCES = [
  { id: "damascus", name: "\u062F\u0645\u0634\u0642", country: "SY", x: 330, y: 430, neighbors: ["rif_dimashq", "quneitra", "daraa", "homs"] },
  { id: "rif_dimashq", name: "\u0631\u064A\u0641 \u062F\u0645\u0634\u0642", country: "SY", x: 390, y: 500, neighbors: ["damascus", "daraa", "suwayda", "homs", "hama"] },
  { id: "aleppo", name: "\u062D\u0644\u0628", country: "SY", x: 330, y: 170, neighbors: ["idlib", "raqqa", "hama"] },
  { id: "idlib", name: "\u0625\u062F\u0644\u0628", country: "SY", x: 245, y: 235, neighbors: ["aleppo", "latakia", "hama"] },
  { id: "latakia", name: "\u0627\u0644\u0644\u0627\u0630\u0642\u064A\u0629", country: "SY", x: 170, y: 300, neighbors: ["idlib", "tartus", "hama"] },
  { id: "tartus", name: "\u0637\u0631\u0637\u0648\u0633", country: "SY", x: 190, y: 380, neighbors: ["latakia", "hama"] },
  { id: "hama", name: "\u062D\u0645\u0627\u0629", country: "SY", x: 300, y: 330, neighbors: ["aleppo", "idlib", "latakia", "tartus", "homs", "rif_dimashq", "raqqa"] },
  { id: "homs", name: "\u062D\u0645\u0635", country: "SY", x: 370, y: 390, neighbors: ["hama", "rif_dimashq", "damascus", "raqqa", "deir_ezzor"] },
  { id: "daraa", name: "\u062F\u0631\u0639\u0627", country: "SY", x: 300, y: 520, neighbors: ["damascus", "rif_dimashq", "quneitra", "suwayda"] },
  { id: "suwayda", name: "\u0627\u0644\u0633\u0648\u064A\u062F\u0627\u0621", country: "SY", x: 390, y: 570, neighbors: ["daraa", "rif_dimashq"] },
  { id: "quneitra", name: "\u0627\u0644\u0642\u0646\u064A\u0637\u0631\u0629", country: "SY", x: 245, y: 465, neighbors: ["damascus", "daraa"] },
  { id: "raqqa", name: "\u0627\u0644\u0631\u0642\u0629", country: "SY", x: 470, y: 235, neighbors: ["aleppo", "hama", "homs", "deir_ezzor", "hasakah"] },
  { id: "deir_ezzor", name: "\u062F\u064A\u0631 \u0627\u0644\u0632\u0648\u0631", country: "SY", x: 540, y: 345, neighbors: ["raqqa", "homs", "hasakah", "anbar"] },
  { id: "hasakah", name: "\u0627\u0644\u062D\u0633\u0643\u0629", country: "SY", x: 480, y: 125, neighbors: ["raqqa", "deir_ezzor", "nineveh"] },
  { id: "anbar", name: "\u0627\u0644\u0623\u0646\u0628\u0627\u0631", country: "IQ", x: 710, y: 420, neighbors: ["deir_ezzor", "nineveh", "salah_ad_din", "baghdad", "najaf", "karbala"] },
  { id: "nineveh", name: "\u0646\u064A\u0646\u0648\u0649", country: "IQ", x: 690, y: 135, neighbors: ["hasakah", "anbar", "salah_ad_din", "erbil", "dohuk", "kirkuk"] },
  { id: "dohuk", name: "\u062F\u0647\u0648\u0643", country: "IQ", x: 790, y: 65, neighbors: ["nineveh", "erbil"] },
  { id: "erbil", name: "\u0623\u0631\u0628\u064A\u0644", country: "IQ", x: 845, y: 120, neighbors: ["dohuk", "nineveh", "kirkuk", "sulaymaniyah"] },
  { id: "sulaymaniyah", name: "\u0627\u0644\u0633\u0644\u064A\u0645\u0627\u0646\u064A\u0629", country: "IQ", x: 930, y: 165, neighbors: ["erbil", "kirkuk", "diyala"] },
  { id: "kirkuk", name: "\u0643\u0631\u0643\u0648\u0643", country: "IQ", x: 835, y: 205, neighbors: ["nineveh", "erbil", "sulaymaniyah", "salah_ad_din", "diyala"] },
  { id: "salah_ad_din", name: "\u0635\u0644\u0627\u062D \u0627\u0644\u062F\u064A\u0646", country: "IQ", x: 760, y: 275, neighbors: ["nineveh", "kirkuk", "anbar", "baghdad", "diyala"] },
  { id: "diyala", name: "\u062F\u064A\u0627\u0644\u0649", country: "IQ", x: 900, y: 300, neighbors: ["sulaymaniyah", "kirkuk", "salah_ad_din", "baghdad", "wasit"] },
  { id: "baghdad", name: "\u0628\u063A\u062F\u0627\u062F", country: "IQ", x: 820, y: 365, neighbors: ["anbar", "salah_ad_din", "diyala", "wasit", "babylon"] },
  { id: "wasit", name: "\u0648\u0627\u0633\u0637", country: "IQ", x: 900, y: 430, neighbors: ["diyala", "baghdad", "babylon", "qadisiyyah", "maysan"] },
  { id: "babylon", name: "\u0628\u0627\u0628\u0644", country: "IQ", x: 790, y: 440, neighbors: ["baghdad", "wasit", "karbala", "qadisiyyah", "najaf"] },
  { id: "karbala", name: "\u0643\u0631\u0628\u0644\u0627\u0621", country: "IQ", x: 710, y: 475, neighbors: ["anbar", "babylon", "najaf"] },
  { id: "najaf", name: "\u0627\u0644\u0646\u062C\u0641", country: "IQ", x: 730, y: 535, neighbors: ["anbar", "babylon", "karbala", "qadisiyyah"] },
  { id: "qadisiyyah", name: "\u0627\u0644\u0642\u0627\u062F\u0633\u064A\u0629", country: "IQ", x: 820, y: 525, neighbors: ["najaf", "babylon", "wasit", "muthanna"] },
  { id: "muthanna", name: "\u0627\u0644\u0645\u062B\u0646\u0649", country: "IQ", x: 800, y: 600, neighbors: ["qadisiyyah", "dhi_qar"] },
  { id: "dhi_qar", name: "\u0630\u064A \u0642\u0627\u0631", country: "IQ", x: 900, y: 560, neighbors: ["muthanna", "maysan", "basra"] },
  { id: "maysan", name: "\u0645\u064A\u0633\u0627\u0646", country: "IQ", x: 960, y: 465, neighbors: ["wasit", "dhi_qar", "basra"] },
  { id: "basra", name: "\u0627\u0644\u0628\u0635\u0631\u0629", country: "IQ", x: 950, y: 610, neighbors: ["dhi_qar", "maysan"] }
];
var PROVINCE_BY_ID = Object.fromEntries(PROVINCES.map((p) => [p.id, p]));
var CAPITAL_PROVINCE = { SY: "damascus", IQ: "baghdad" };

// src/game/match.ts
var WEATHER_TYPES = ["sunny", "rain", "dust", "fog", "storm"];
var WEATHER_INTERVAL = 18e4;
var unitStats = (type, level) => {
  if (type === "soldier") return [{ cost: 1e3, hp: 15, damage: 3 }, { cost: 1500, hp: 25, damage: 8 }, { cost: 2500, hp: 35, damage: 15 }][level - 1];
  if (type === "scout") return [{ cost: 1200, hp: 12, damage: 1 }][level - 1];
  if (type === "tank") return [{ cost: 4e3, hp: 90, damage: 24 }, { cost: 5e3, hp: 115, damage: 34 }, { cost: 6500, hp: 145, damage: 48 }][level - 1];
  if (type === "artillery") return [{ cost: 3500, hp: 35, damage: 42 }, { cost: 4500, hp: 45, damage: 58 }, { cost: 6e3, hp: 60, damage: 75 }][level - 1];
  if (type === "fighter") return [{ cost: 3e3, hp: 50, damage: 30 }, { cost: 4e3, hp: 65, damage: 36 }, { cost: 5e3, hp: 75, damage: 45 }][level - 1];
  return [{ cost: 4500, hp: 100, damage: 30 }, { cost: 5e3, hp: 120, damage: 45 }][level - 1];
};
var clone = (s) => ({
  ...s,
  players: Object.fromEntries(Object.entries(s.players).map(([k, v]) => [k, { ...v }])),
  economy: { players: Object.fromEntries(Object.entries(s.economy.players).map(([k, v]) => [k, { ...v }])), provinces: Object.fromEntries(Object.entries(s.economy.provinces).map(([k, v]) => [k, { ...v, buildings: v.buildings.map((b) => ({ ...b, maxHp: b.maxHp ?? 100, hp: b.hp ?? b.maxHp ?? 100 })) }])) },
  units: Object.fromEntries(Object.entries(s.units).map(([k, v]) => [k, { ...v, components: (v.components ?? Array.from({ length: Math.max(1, v.count ?? 1) }, () => ({ type: v.type, level: v.level, hp: v.hp / Math.max(1, v.count ?? 1), maxHp: v.maxHp / Math.max(1, v.count ?? 1), damage: v.damage / Math.max(1, v.count ?? 1) }))).map((component) => ({ ...component })) }])),
  battles: Object.fromEntries(Object.entries(s.battles).map(([k, v]) => [k, { ...v }])),
  scoutedProvinces: Object.fromEntries(Object.entries(s.scoutedProvinces ?? {}).map(([k, v]) => [k, [...v]])),
  weather: s.weather ?? "sunny",
  nextWeatherChangeAt: s.nextWeatherChangeAt ?? s.lastTickAt + WEATHER_INTERVAL
});
function createMatch(playerA, playerB, now) {
  const players = {
    [playerA.id]: { ...playerA, country: "SY" },
    [playerB.id]: { ...playerB, country: "IQ" }
  };
  const owners = {};
  for (const p of PROVINCES) owners[p.id] = players[Object.keys(players).find((id) => players[id].country === p.country)].id;
  return { players, economy: createEconomy([playerA.id, playerB.id], owners), units: {}, battles: {}, scoutedProvinces: { [playerA.id]: [], [playerB.id]: [] }, weather: "sunny", nextWeatherChangeAt: now + WEATHER_INTERVAL, startedAt: now, winnerId: null, lastTickAt: now };
}
function buildForPlayer(state, playerId, provinceId, type, now) {
  const r = buildBuilding(state.economy, playerId, provinceId, type, now);
  if (!r.ok) return { ok: false, error: r.error };
  const next = clone(state);
  next.economy = r.state;
  return { ok: true, state: next };
}
function upgradeForPlayer(state, playerId, provinceId, buildingId, now) {
  const r = upgradeBuilding(state.economy, playerId, provinceId, buildingId, now);
  if (!r.ok) return { ok: false, error: r.error };
  const next = clone(state);
  next.economy = r.state;
  return { ok: true, state: next };
}
function repairForPlayer(state, playerId, provinceId, buildingId) {
  const result = repairBuilding(state.economy, playerId, provinceId, buildingId);
  if (!result.ok) return { ok: false, error: result.error };
  const next = clone(state);
  next.economy = result.state;
  return { ok: true, state: next, message: "\u062A\u0645 \u0625\u0635\u0644\u0627\u062D \u0627\u0644\u0645\u0628\u0646\u0649 \u0628\u0627\u0644\u0643\u0627\u0645\u0644 \u0645\u0642\u0627\u0628\u0644 1000 \u0639\u0645\u0644\u0629." };
}
function demolishForPlayer(state, playerId, provinceId, buildingId) {
  const result = demolishBuilding(state.economy, playerId, provinceId, buildingId);
  if (!result.ok) return { ok: false, error: result.error };
  const next = clone(state);
  next.economy = result.state;
  return { ok: true, state: next, message: "\u062A\u0645 \u0647\u062F\u0645 \u0627\u0644\u0645\u0628\u0646\u0649 \u0648\u0625\u0636\u0627\u0641\u0629 500 \u0639\u0645\u0644\u0629 \u0625\u0644\u0649 \u0631\u0635\u064A\u062F\u0643." };
}
function recruitUnit(state, playerId, provinceId, type, now, requestedLevel) {
  if (!["soldier", "scout", "tank", "artillery", "fighter", "helicopter"].includes(type)) return { ok: false, error: "UNKNOWN_UNIT_TYPE" };
  const province = state.economy.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  const buildingType = type === "soldier" || type === "scout" ? "barracks" : type === "tank" || type === "artillery" ? "main_arms_factory" : "war_airfield";
  const facility = province.buildings.find((b) => b.type === buildingType);
  if (!facility) return { ok: false, error: buildingType === "barracks" ? "NEED_BARRACKS" : buildingType === "main_arms_factory" ? "NEED_MAIN_ARMS_FACTORY" : "NEED_AIRFIELD" };
  let level = facility.level;
  if (type === "helicopter") {
    if (facility.level < 3) return { ok: false, error: "HELICOPTER_REQUIRES_AIRFIELD_LEVEL_3" };
    level = requestedLevel === 2 ? 2 : 1;
  }
  if (type === "scout") level = 1;
  const stats = unitStats(type, level);
  if (!stats) return { ok: false, error: "INVALID_UNIT_LEVEL" };
  if (type !== "helicopter" && requestedLevel !== void 0 && requestedLevel !== facility.level) return { ok: false, error: "UNIT_LEVEL_MATCHES_FACILITY" };
  const next = clone(state);
  if (next.economy.players[playerId].gold < stats.cost) return { ok: false, error: "INSUFFICIENT_GOLD" };
  next.economy.players[playerId].gold -= stats.cost;
  const id = crypto.randomUUID();
  next.units[id] = { id, ownerId: playerId, provinceId, type, level, count: 1, hp: stats.hp, maxHp: stats.hp, damage: stats.damage, components: [{ type, level, hp: stats.hp, maxHp: stats.hp, damage: stats.damage }], createdAt: now };
  return { ok: true, state: next };
}
function mergeUnits(state, playerId, unitIds, now) {
  if (unitIds.length < 2 || new Set(unitIds).size !== unitIds.length) return { ok: false, error: "SELECT_AT_LEAST_TWO_UNITS" };
  if (unitIds.length > 100) return { ok: false, error: "TOO_MANY_UNITS_TO_MERGE" };
  const selected = [];
  for (const id of unitIds) {
    const unit = state.units[id];
    if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
    selected.push(unit);
  }
  const first = selected[0];
  if (selected.some((u) => u.ownerId !== playerId)) return { ok: false, error: "NOT_UNIT_OWNER" };
  if (selected.some((u) => u.type !== first.type || u.provinceId !== first.provinceId)) return { ok: false, error: "UNITS_MUST_MATCH_TYPE_AND_PROVINCE" };
  if (state.battles[first.provinceId]) return { ok: false, error: "UNIT_IN_BATTLE" };
  const next = clone(state);
  const mergedId = crypto.randomUUID();
  const count = selected.reduce((n, u) => n + u.count, 0);
  const components = selected.flatMap((u) => u.components.map((component) => ({ ...component })));
  next.units[mergedId] = { id: mergedId, ownerId: playerId, provinceId: first.provinceId, type: first.type, level: Math.max(...components.map((component) => component.level)), count: components.length, hp: components.reduce((n, u) => n + u.hp, 0), maxHp: components.reduce((n, u) => n + u.maxHp, 0), damage: components.reduce((n, u) => n + u.damage, 0), components, createdAt: now };
  for (const id of unitIds) delete next.units[id];
  return { ok: true, state: next, message: "\u062A\u0645 \u062F\u0645\u062C \u0627\u0644\u0648\u062D\u062F\u0627\u062A \u0627\u0644\u0645\u062A\u0648\u0627\u0641\u0642\u0629 \u0641\u064A \u0643\u062A\u064A\u0628\u0629 \u0648\u0627\u062D\u062F\u0629." };
}
function splitUnit(state, playerId, unitId, now) {
  const unit = state.units[unitId];
  if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
  if (unit.ownerId !== playerId) return { ok: false, error: "NOT_UNIT_OWNER" };
  if (unit.count < 2) return { ok: false, error: "BATTALION_TOO_SMALL_TO_SPLIT" };
  if (state.battles[unit.provinceId]) return { ok: false, error: "UNIT_IN_BATTLE" };
  const next = clone(state), source = next.units[unitId];
  const splitAt = Math.floor(source.components.length / 2);
  const firstComponents = source.components.slice(0, splitAt), secondComponents = source.components.slice(splitAt);
  const summarize = (components) => ({ components, count: components.length, level: Math.max(...components.map((c) => c.level)), hp: components.reduce((n, c) => n + c.hp, 0), maxHp: components.reduce((n, c) => n + c.maxHp, 0), damage: components.reduce((n, c) => n + c.damage, 0) });
  const first = summarize(firstComponents), second = summarize(secondComponents), newId = crypto.randomUUID();
  Object.assign(source, first);
  next.units[newId] = { ...source, id: newId, ...second, createdAt: now };
  return { ok: true, state: next, message: "\u062A\u0645 \u062A\u0642\u0633\u064A\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629 \u0625\u0644\u0649 \u0648\u062D\u062F\u062A\u064A\u0646." };
}
function renameBattalion(state, playerId, unitId, name) {
  const unit = state.units[unitId];
  if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
  if (unit.ownerId !== playerId) return { ok: false, error: "NOT_UNIT_OWNER" };
  const clean = name.trim().replace(/\\s+/g, " ");
  if (clean.length < 2 || clean.length > 24) return { ok: false, error: "INVALID_BATTALION_NAME" };
  const next = clone(state);
  next.units[unitId].name = clean;
  return { ok: true, state: next, message: "\u062A\u0645 \u062A\u062D\u062F\u064A\u062B \u0627\u0633\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629." };
}
function moveUnit(state, playerId, unitId, targetProvinceId, now) {
  const unit = state.units[unitId], target = state.economy.provinces[targetProvinceId];
  if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
  if (unit.ownerId !== playerId) return { ok: false, error: "NOT_UNIT_OWNER" };
  if (!target) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (state.battles[unit.provinceId] || unit.retreat || unit.moving) return { ok: false, error: "UNIT_IN_BATTLE" };
  if (!PROVINCE_BY_ID[unit.provinceId].neighbors.includes(targetProvinceId)) return { ok: false, error: "PROVINCES_NOT_CONNECTED" };
  if (["fighter", "helicopter"].includes(unit.type) && !target.buildings.some((b) => b.type === "war_airfield")) return { ok: false, error: "AIRCRAFT_REQUIRES_DESTINATION_AIRFIELD" };
  if (["fighter", "helicopter"].includes(unit.type) && state.weather === "storm") return { ok: false, error: "AIRCRAFT_GROUNDED_BY_STORM" };
  const next = clone(state);
  const moving = next.units[unitId];
  const travelMs = { soldier: 6e3, scout: 5e3, tank: 1e4, artillery: 12e3, fighter: 4e3, helicopter: 5e3 };
  moving.moving = { destinationProvinceId: targetProvinceId, arrivesAt: now + travelMs[moving.type] };
  return { ok: true, state: next, message: "\u0628\u062F\u0623\u062A \u062D\u0631\u0643\u0629 \u0627\u0644\u0648\u062D\u062F\u0629\u061B \u0633\u062A\u0635\u0644 \u062E\u0644\u0627\u0644 " + Math.ceil(travelMs[moving.type] / 1e3) + " \u062B\u0648\u0627\u0646\u064D." };
}
function retreatUnit(state, playerId, unitId, destinationProvinceId, now) {
  const unit = state.units[unitId], destination = state.economy.provinces[destinationProvinceId];
  if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
  if (unit.ownerId !== playerId) return { ok: false, error: "NOT_UNIT_OWNER" };
  const battle = state.battles[unit.provinceId];
  if (!battle) return { ok: false, error: "UNIT_NOT_IN_BATTLE" };
  if (battle.defenderId !== playerId) return { ok: false, error: "ONLY_DEFENDER_CAN_RETREAT" };
  if (unit.retreat) return { ok: false, error: "UNIT_ALREADY_RETREATING" };
  if (!destination) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (destination.ownerId !== playerId) return { ok: false, error: "RETREAT_DESTINATION_NOT_FRIENDLY" };
  if (destinationProvinceId === unit.provinceId) return { ok: false, error: "RETREAT_DESTINATION_MUST_DIFFER" };
  const next = clone(state), moving = next.units[unitId];
  for (const component of moving.components) component.hp = component.hp * 0.7;
  moving.hp = moving.components.reduce((n, c) => n + c.hp, 0);
  moving.retreat = { destinationProvinceId, endsAt: now + 5e3 };
  moving.damagePenaltyUntil = now + 6e4;
  return { ok: true, state: next, message: "\u0628\u062F\u0623 \u0627\u0646\u0633\u062D\u0627\u0628 \u0627\u0644\u0648\u062D\u062F\u0629\u061B \u0633\u062A\u0628\u0642\u0649 \u0645\u0639\u0631\u0636\u0629 \u0644\u0644\u0646\u064A\u0631\u0627\u0646 \u0644\u0645\u062F\u0629 5 \u062B\u0648\u0627\u0646\u064D \u0642\u0628\u0644 \u0648\u0635\u0648\u0644\u0647\u0627." };
}
function scoutProvince(state, playerId, unitId, targetProvinceId) {
  const unit = state.units[unitId], target = state.economy.provinces[targetProvinceId];
  if (!unit) return { ok: false, error: "UNIT_NOT_FOUND" };
  if (unit.ownerId !== playerId) return { ok: false, error: "NOT_UNIT_OWNER" };
  if (unit.type !== "scout") return { ok: false, error: "SCOUT_UNIT_REQUIRED" };
  if (state.battles[unit.provinceId] || unit.retreat) return { ok: false, error: "UNIT_IN_BATTLE" };
  if (targetProvinceId === unit.provinceId) return { ok: false, error: "SCOUT_TARGET_OUT_OF_RANGE" };
  if (!target) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  const origin = PROVINCE_BY_ID[unit.provinceId];
  const effectiveRange = state.weather === "fog" || state.weather === "dust" ? 1 : 2;
  const distanceTwo = origin.neighbors.includes(targetProvinceId) || origin.neighbors.some((id) => PROVINCE_BY_ID[id]?.neighbors.includes(targetProvinceId));
  const distanceOne = origin.neighbors.includes(targetProvinceId);
  if (!(effectiveRange === 1 ? distanceOne : distanceTwo)) return { ok: false, error: "SCOUT_TARGET_OUT_OF_RANGE" };
  const next = clone(state), known = next.scoutedProvinces[playerId] ?? [];
  if (!known.includes(targetProvinceId)) known.push(targetProvinceId);
  next.scoutedProvinces[playerId] = known;
  return { ok: true, state: next, message: "\u0627\u0643\u062A\u0645\u0644 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639\u061B \u0643\u064F\u0634\u0641\u062A \u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629." };
}
function applyDamage(units, damage) {
  let remaining = damage;
  const components = units.flatMap((unit) => unit.components.map((component) => ({ unit, component }))).sort((a, b) => a.component.hp - b.component.hp);
  for (const item of components) {
    if (remaining <= 0) break;
    const dealt = Math.min(item.component.hp, remaining);
    item.component.hp -= dealt;
    remaining -= dealt;
  }
  for (const unit of units) {
    unit.components = unit.components.filter((component) => component.hp > 0);
    unit.count = unit.components.length;
    unit.hp = unit.components.reduce((sum, component) => sum + component.hp, 0);
    unit.maxHp = unit.components.reduce((sum, component) => sum + component.maxHp, 0);
    unit.damage = unit.components.reduce((sum, component) => sum + component.damage, 0);
    if (unit.components.length) unit.level = Math.max(...unit.components.map((component) => component.level));
  }
  return units.filter((unit) => unit.components.length > 0);
}
function checkWinner(state) {
  const owners = new Set(Object.values(state.economy.provinces).map((p) => p.ownerId));
  if (owners.size === 1) state.winnerId = [...owners][0];
}
function processGameTick(state, now) {
  const prod = processGoldProduction(state.economy, now);
  if (!prod.ok) return { ok: false, error: prod.error };
  const next = clone(state);
  next.economy = prod.state;
  next.lastTickAt = now;
  if (now >= next.nextWeatherChangeAt) {
    const periods = Math.floor((now - next.nextWeatherChangeAt) / WEATHER_INTERVAL) + 1;
    let weather = next.weather;
    for (let i = 0; i < periods; i++) {
      const choices = WEATHER_TYPES.filter((item) => item !== weather);
      weather = choices[Math.floor(Math.random() * choices.length)];
    }
    next.weather = weather;
    next.nextWeatherChangeAt += periods * WEATHER_INTERVAL;
  }
  for (const province of Object.values(next.economy.provinces)) {
    for (const hospital of province.buildings.filter((b) => b.type === "hospital")) {
      const intervals = Math.floor((now - hospital.lastHealAt) / 3e4);
      if (intervals <= 0) continue;
      const percent = { 1: 0.1, 2: 0.12, 3: 0.15 }[hospital.level];
      const patients = Object.values(next.units).filter((u) => u.provinceId === province.id && u.ownerId === province.ownerId && u.hp < u.maxHp);
      for (let tick = 0; tick < intervals; tick++) for (const unit of patients) {
        for (const component of unit.components) component.hp = Math.min(component.maxHp, component.hp + component.maxHp * percent);
        unit.hp = unit.components.reduce((sum, component) => sum + component.hp, 0);
      }
      hospital.lastHealAt += intervals * 3e4;
    }
  }
  for (const [provinceId, battle] of Object.entries(next.battles)) {
    if (now - (battle.startedAt + battle.round * 5e3) < 5e3) continue;
    const attackers = Object.values(next.units).filter((u) => u.provinceId === provinceId && u.ownerId === battle.attackerId);
    const defenders = Object.values(next.units).filter((u) => u.provinceId === provinceId && u.ownerId === battle.defenderId);
    if (!attackers.length) {
      delete next.battles[provinceId];
      continue;
    }
    if (!defenders.length) {
      next.economy.provinces[provinceId].ownerId = battle.attackerId;
      delete next.battles[provinceId];
      continue;
    }
    const weatherMultiplier = (unit) => {
      if (next.weather === "rain" && unit.type === "artillery") return 0.75;
      if (next.weather === "fog" && unit.type === "artillery") return 0.85;
      if (next.weather === "dust" && (unit.type === "fighter" || unit.type === "helicopter")) return 0.8;
      if (next.weather === "storm" && (unit.type === "fighter" || unit.type === "helicopter")) return 0.55;
      return 1;
    };
    const matchup = (attacker, defender) => {
      if (attacker === "tank") return defender === "soldier" || defender === "scout" ? 1.3 : defender === "artillery" ? 0.85 : defender === "fighter" || defender === "helicopter" ? 0.55 : 1;
      if (attacker === "artillery") return defender === "tank" ? 1.45 : defender === "soldier" || defender === "scout" ? 1.15 : defender === "fighter" || defender === "helicopter" ? 0.45 : 1;
      if (attacker === "fighter") return defender === "fighter" || defender === "helicopter" ? 1.55 : defender === "soldier" || defender === "scout" ? 0.55 : 0.7;
      if (attacker === "helicopter") return defender === "soldier" || defender === "scout" || defender === "artillery" ? 1.35 : defender === "tank" ? 0.8 : defender === "fighter" ? 0.5 : 1;
      if (attacker === "soldier") return defender === "scout" ? 1.2 : 1;
      return 1;
    };
    const calculateDamage = (source, targets) => source.reduce((sum, unit) => {
      if (unit.retreat) return sum;
      const penalty = unit.damagePenaltyUntil && now < unit.damagePenaltyUntil ? 0.8 : 1;
      const targetComponents = targets.flatMap((target) => target.components);
      const weighted = targetComponents.length ? targetComponents.reduce((n, target) => n + matchup(unit.type, target.type), 0) / targetComponents.length : 1;
      return sum + unit.damage * penalty * weatherMultiplier(unit) * weighted;
    }, 0);
    const attackDamage = calculateDamage(attackers, defenders);
    const defenseDamage = calculateDamage(defenders, attackers);
    const targetProvince = next.economy.provinces[provinceId];
    const targetBuilding = targetProvince?.buildings[0];
    const structureDamage = Math.max(1, Math.ceil(attackers.filter((unit) => !unit.retreat).reduce((sum, unit) => sum + unit.damage, 0) * 0.1));
    if (targetBuilding && targetProvince.ownerId === battle.defenderId) {
      targetBuilding.maxHp = targetBuilding.maxHp ?? 100;
      targetBuilding.hp = targetBuilding.hp ?? targetBuilding.maxHp;
      targetBuilding.hp = Math.max(0, targetBuilding.hp - structureDamage);
      if (targetBuilding.hp <= 0) {
        targetProvince.buildings.shift();
        next.economy.players[battle.attackerId].gold += 500;
      }
    }
    const aliveDefenders = applyDamage(defenders, attackDamage);
    const aliveAttackers = applyDamage(attackers, defenseDamage);
    for (const u of defenders) if (u.hp <= 0) delete next.units[u.id];
    for (const u of attackers) if (u.hp <= 0) delete next.units[u.id];
    battle.round++;
    if (!aliveAttackers.length) {
      delete next.battles[provinceId];
      continue;
    }
    if (!aliveDefenders.length) {
      next.economy.provinces[provinceId].ownerId = battle.attackerId;
      delete next.battles[provinceId];
    }
  }
  for (const unit of Object.values(next.units)) {
    if (unit.retreat && now >= unit.retreat.endsAt) {
      unit.provinceId = unit.retreat.destinationProvinceId;
      delete unit.retreat;
    }
    if (unit.moving && now >= unit.moving.arrivesAt) {
      const destinationId = unit.moving.destinationProvinceId;
      const destination = next.economy.provinces[destinationId];
      delete unit.moving;
      if (destination) {
        const enemyUnits = Object.values(next.units).filter((other) => other.id !== unit.id && other.provinceId === destinationId && other.ownerId !== unit.ownerId && !other.moving);
        const battle = next.battles[destinationId];
        unit.provinceId = destinationId;
        if (battle) {
        } else if (!enemyUnits.length && destination.ownerId !== unit.ownerId) {
          destination.ownerId = unit.ownerId;
        } else if (enemyUnits.length) {
          if (destination.ownerId === unit.ownerId) next.battles[destinationId] = { provinceId: destinationId, attackerId: enemyUnits[0].ownerId, defenderId: unit.ownerId, startedAt: now, round: 0 };
          else next.battles[destinationId] = { provinceId: destinationId, attackerId: unit.ownerId, defenderId: destination.ownerId, startedAt: now, round: 0 };
        }
      }
    }
  }
  checkWinner(next);
  return { ok: true, state: next };
}
function publicMatch(state, viewerId) {
  const known = new Set(state.scoutedProvinces?.[viewerId] ?? []);
  return {
    players: Object.values(state.players).map((p) => ({ id: p.id, name: p.name, country: p.country })),
    provinces: Object.values(state.economy.provinces).map((p) => ({ id: p.id, name: PROVINCE_BY_ID[p.id].name, country: PROVINCE_BY_ID[p.id].country, ownerId: p.ownerId, buildings: p.ownerId === viewerId || known.has(p.id) ? p.buildings : [], intelKnown: p.ownerId === viewerId || known.has(p.id) })),
    units: Object.values(state.units).filter((u) => u.ownerId === viewerId || !!state.battles[u.provinceId] || known.has(u.provinceId)),
    battles: Object.values(state.battles),
    weather: state.weather ?? "sunny",
    nextWeatherChangeAt: state.nextWeatherChangeAt ?? state.lastTickAt + WEATHER_INTERVAL,
    me: { ...state.economy.players[viewerId], country: state.players[viewerId]?.country, capitalProvinceId: state.players[viewerId] ? CAPITAL_PROVINCE[state.players[viewerId].country] : void 0 },
    winnerId: state.winnerId,
    startedAt: state.startedAt
  };
}

// src/room.ts
var Room = class extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") return this.initialize(request);
    if (url.pathname === "/join" && request.method === "POST") return this.join(request);
    if (url.pathname === "/ws") return this.handleWebSocketConnect(request, url);
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  async initialize(request) {
    const existing = await this.ctx.storage.get("room");
    if (existing) return Response.json({ error: "\u0627\u0644\u063A\u0631\u0641\u0629 \u0645\u0648\u062C\u0648\u062F\u0629 \u0645\u0633\u0628\u0642\u0627\u064B." }, { status: 409 });
    const body = await request.json();
    const host = { id: crypto.randomUUID(), name: body.playerName, token: crypto.randomUUID(), joinedAt: Date.now() };
    const room = { code: body.code, status: "waiting", players: [host], createdAt: Date.now() };
    await this.ctx.storage.put("room", room);
    return Response.json(this.joinResponse(room, host));
  }
  async join(request) {
    const body = await request.json();
    const now = Date.now();
    const outcome = await this.ctx.storage.transaction(async (txn) => {
      const room = await txn.get("room");
      if (!room) return { error: "\u0627\u0644\u063A\u0631\u0641\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629.", status: 404 };
      if (room.players.length >= 2) return { error: "\u0627\u0644\u063A\u0631\u0641\u0629 \u0645\u0643\u062A\u0645\u0644\u0629.", status: 409 };
      const player = { id: crypto.randomUUID(), name: body.playerName, token: crypto.randomUUID(), joinedAt: now };
      room.players.push(player);
      room.status = "started";
      const match = createMatch(
        { id: room.players[0].id, name: room.players[0].name },
        { id: player.id, name: player.name },
        now
      );
      await txn.put("room", room);
      await txn.put("match", match);
      return { room, player, match };
    });
    if ("error" in outcome) return Response.json({ error: outcome.error }, { status: outcome.status });
    await this.ctx.storage.setAlarm(now + 1e3);
    this.broadcast({ type: "room_updated", room: this.publicRoom(outcome.room) });
    this.broadcastMatch(outcome.match);
    return Response.json(this.joinResponse(outcome.room, outcome.player));
  }
  joinResponse(room, player) {
    return { code: room.code, playerId: player.id, token: player.token, players: room.players.map(({ id, name }) => ({ id, name })), status: room.status };
  }
  async handleWebSocketConnect(request, url) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required", { status: 426 });
    const room = await this.ctx.storage.get("room");
    if (!room) return Response.json({ error: "\u0627\u0644\u063A\u0631\u0641\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629." }, { status: 404 });
    const playerId = url.searchParams.get("playerId"), token = url.searchParams.get("token");
    const player = room.players.find((p) => p.id === playerId && p.token === token);
    if (!player) return Response.json({ error: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0644\u0627\u0639\u0628 \u063A\u064A\u0631 \u0635\u062D\u064A\u062D\u0629." }, { status: 401 });
    const pair = new WebSocketPair(), client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server, [player.id]);
    server.send(JSON.stringify({ type: "room_updated", room: this.publicRoom(room) }));
    const match = await this.ctx.storage.get("match");
    if (match) server.send(JSON.stringify({ type: "match_state", match: publicMatch(match, player.id) }));
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(socket, message) {
    if (typeof message !== "string") return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }
    if (data.type === "ping") {
      socket.send(JSON.stringify({ type: "pong", at: Date.now() }));
      return;
    }
    const playerId = this.ctx.getTags(socket)[0];
    if (!playerId) return;
    if (data.type === "build" && (!data.provinceId || !data.buildingType)) return this.sendError(socket, "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0628\u0646\u0627\u0621 \u0646\u0627\u0642\u0635\u0629.");
    if (data.type === "upgrade" && (!data.provinceId || !data.buildingId)) return this.sendError(socket, "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062A\u0631\u0642\u064A\u0629 \u0646\u0627\u0642\u0635\u0629.");
    if ((data.type === "repair" || data.type === "demolish") && (!data.provinceId || !data.buildingId)) return this.sendError(socket, "\u062D\u062F\u062F \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0648\u0627\u0644\u0645\u0628\u0646\u0649.");
    if (data.type === "recruit" && (!data.provinceId || !data.unitType)) return this.sendError(socket, "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062A\u062C\u0646\u064A\u062F \u0646\u0627\u0642\u0635\u0629.");
    if (data.type === "move" && (!data.unitId || !data.targetProvinceId)) return this.sendError(socket, "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u062D\u0631\u0643\u0629 \u0646\u0627\u0642\u0635\u0629.");
    if (data.type === "merge" && !data.unitIds) return this.sendError(socket, "\u062D\u062F\u062F \u0627\u0644\u0648\u062D\u062F\u0627\u062A \u0627\u0644\u0645\u0631\u0627\u062F \u062F\u0645\u062C\u0647\u0627.");
    if (data.type === "split" && !data.unitId) return this.sendError(socket, "\u062D\u062F\u062F \u0627\u0644\u0643\u062A\u064A\u0628\u0629 \u0627\u0644\u0645\u0631\u0627\u062F \u062A\u0642\u0633\u064A\u0645\u0647\u0627.");
    if (data.type === "retreat" && (!data.unitId || !data.destinationProvinceId)) return this.sendError(socket, "\u062D\u062F\u062F \u0627\u0644\u0648\u062D\u062F\u0629 \u0648\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u0627\u0646\u0633\u062D\u0627\u0628.");
    if (data.type === "scout" && (!data.unitId || !data.targetProvinceId)) return this.sendError(socket, "\u062D\u062F\u062F \u0648\u062D\u062F\u0629 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639 \u0648\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u0645\u0633\u062A\u0647\u062F\u0641\u0629.");
    if (data.type === "rename" && (!data.unitId || !data.name)) return this.sendError(socket, "\u0623\u062F\u062E\u0644 \u0627\u0633\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629.");
    const now = Date.now();
    const outcome = await this.ctx.storage.transaction(async (txn) => {
      const room = await txn.get("room");
      if (!room || room.status !== "started") return { error: "\u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u0644\u0645 \u062A\u0628\u062F\u0623 \u0628\u0639\u062F." };
      let match = await txn.get("match");
      if (!match) return { error: "\u0628\u064A\u0627\u0646\u0627\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629." };
      if (match.winnerId) return { error: "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u0628\u0627\u0644\u0641\u0639\u0644." };
      const tick = processGameTick(match, now);
      if (!tick.ok) return { error: "\u062A\u0639\u0630\u0631 \u062A\u062D\u062F\u064A\u062B \u0648\u0642\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629." };
      match = tick.state;
      if (match.winnerId) {
        await txn.put("match", match);
        return { error: "\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u0628\u0627\u0644\u0641\u0639\u0644." };
      }
      let action;
      switch (data.type) {
        case "build":
          action = buildForPlayer(match, playerId, data.provinceId, data.buildingType, now);
          break;
        case "upgrade":
          action = upgradeForPlayer(match, playerId, data.provinceId, data.buildingId, now);
          break;
        case "repair":
          action = repairForPlayer(match, playerId, data.provinceId, data.buildingId);
          break;
        case "demolish":
          action = demolishForPlayer(match, playerId, data.provinceId, data.buildingId);
          break;
        case "recruit":
          action = recruitUnit(match, playerId, data.provinceId, data.unitType, now, data.level);
          break;
        case "move":
          action = moveUnit(match, playerId, data.unitId, data.targetProvinceId, now);
          break;
        case "merge":
          action = mergeUnits(match, playerId, data.unitIds, now);
          break;
        case "split":
          action = splitUnit(match, playerId, data.unitId, now);
          break;
        case "retreat":
          action = retreatUnit(match, playerId, data.unitId, data.destinationProvinceId, now);
          break;
        case "scout":
          action = scoutProvince(match, playerId, data.unitId, data.targetProvinceId);
          break;
        case "rename":
          action = renameBattalion(match, playerId, data.unitId, data.name);
          break;
        default:
          await txn.put("match", match);
          return { error: "\u0627\u0644\u0623\u0645\u0631 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641." };
      }
      if (!action.ok) {
        await txn.put("match", match);
        return { error: this.errorText(action.error) };
      }
      match = action.state;
      await txn.put("match", match);
      return { match, message: action.message };
    });
    if ("error" in outcome && outcome.error) {
      this.sendError(socket, outcome.error);
      return;
    }
    if (!outcome.match) return;
    await this.ctx.storage.setAlarm(Date.now() + 1e3);
    this.broadcastMatch(outcome.match);
    if (outcome.message) this.broadcast({ type: "game_notice", message: outcome.message });
  }
  async alarm() {
    const now = Date.now();
    const outcome = await this.ctx.storage.transaction(async (txn) => {
      const match = await txn.get("match");
      if (!match) return null;
      const result = processGameTick(match, now);
      if (!result.ok) return null;
      await txn.put("match", result.state);
      return result.state;
    });
    if (!outcome) return;
    this.broadcastMatch(outcome);
    if (!outcome.winnerId) await this.ctx.storage.setAlarm(now + 1e3);
  }
  publicRoom(room) {
    return { code: room.code, status: room.status, players: room.players.map(({ id, name }) => ({ id, name })), createdAt: room.createdAt };
  }
  broadcastMatch(match) {
    for (const socket of this.ctx.getWebSockets()) {
      const playerId = this.ctx.getTags(socket)[0];
      if (!playerId) continue;
      try {
        socket.send(JSON.stringify({ type: "match_state", match: publicMatch(match, playerId) }));
      } catch {
      }
    }
  }
  broadcast(message) {
    const payload = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch {
      }
    }
  }
  sendError(socket, message) {
    try {
      socket.send(JSON.stringify({ type: "command_error", message }));
    } catch {
    }
  }
  errorText(error) {
    const messages = {
      PLAYER_NOT_FOUND: "\u0627\u0644\u0644\u0627\u0639\u0628 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F.",
      INVALID_BATTALION_NAME: "\u0627\u0633\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629 \u064A\u062C\u0628 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0628\u064A\u0646 \u062D\u0631\u0641\u064A\u0646 \u064824 \u062D\u0631\u0641\u0627\u064B.",
      NEED_MAIN_ARMS_FACTORY: "\u062A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0645\u0635\u0646\u0639 \u0623\u0633\u0644\u062D\u0629 \u0631\u0626\u064A\u0633\u064A \u0644\u062A\u062C\u0646\u064A\u062F \u0647\u0630\u0647 \u0627\u0644\u0648\u062D\u062F\u0629.",
      UNIT_NOT_IN_BATTLE: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0627\u0644\u0627\u0646\u0633\u062D\u0627\u0628 \u0625\u0644\u0627 \u0645\u0646 \u0645\u0639\u0631\u0643\u0629 \u062C\u0627\u0631\u064A\u0629.",
      ONLY_DEFENDER_CAN_RETREAT: "\u0627\u0644\u0627\u0646\u0633\u062D\u0627\u0628 \u0645\u062A\u0627\u062D \u0644\u0644\u0645\u062F\u0627\u0641\u0639 \u0641\u0642\u0637.",
      UNIT_ALREADY_RETREATING: "\u0627\u0644\u0648\u062D\u062F\u0629 \u062A\u0646\u0633\u062D\u0628 \u0628\u0627\u0644\u0641\u0639\u0644.",
      RETREAT_DESTINATION_NOT_FRIENDLY: "\u064A\u062C\u0628 \u0627\u062E\u062A\u064A\u0627\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u062A\u0645\u0644\u0643\u0647\u0627 \u0644\u0644\u0627\u0646\u0633\u062D\u0627\u0628.",
      RETREAT_DESTINATION_MUST_DIFFER: "\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0623\u062E\u0631\u0649 \u063A\u064A\u0631 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u062D\u0627\u0644\u064A\u0629.",
      SCOUT_UNIT_REQUIRED: "\u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639 \u064A\u062A\u0637\u0644\u0628 \u0648\u062D\u062F\u0629 \u0627\u0633\u062A\u0637\u0644\u0627\u0639.",
      SCOUT_TARGET_OUT_OF_RANGE: "\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u062E\u0627\u0631\u062C \u0645\u062F\u0649 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639 (\u0645\u062D\u0627\u0641\u0638\u062A\u0627\u0646).",
      PROVINCE_NOT_FOUND: "\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629.",
      NOT_PROVINCE_OWNER: "\u0644\u0627 \u062A\u0645\u0644\u0643 \u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629.",
      BUILDING_NOT_FOUND: "\u0627\u0644\u0645\u0628\u0646\u0649 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F.",
      BUILDING_NOT_DAMAGED: "\u0627\u0644\u0645\u0628\u0646\u0649 \u0633\u0644\u064A\u0645 \u0648\u0644\u0627 \u064A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0625\u0635\u0644\u0627\u062D.",
      UNKNOWN_BUILDING: "\u0646\u0648\u0639 \u0627\u0644\u0645\u0628\u0646\u0649 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641.",
      INSUFFICIENT_GOLD: "\u0627\u0644\u0630\u0647\u0628 \u063A\u064A\u0631 \u0643\u0627\u0641\u064D.",
      PROVINCE_SLOTS_FULL: "\u0627\u0643\u062A\u0645\u0644\u062A \u062E\u0627\u0646\u0627\u062A \u0627\u0644\u0628\u0646\u0627\u0621 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629.",
      HOSPITAL_ALREADY_EXISTS: "\u064A\u0648\u062C\u062F \u0645\u0633\u062A\u0634\u0641\u0649 \u0628\u0627\u0644\u0641\u0639\u0644 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629.",
      MAX_LEVEL_REACHED: "\u0648\u0635\u0644 \u0627\u0644\u0645\u0628\u0646\u0649 \u0625\u0644\u0649 \u0627\u0644\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0623\u0642\u0635\u0649.",
      BUILDING_NOT_UPGRADEABLE: "\u0647\u0630\u0627 \u0627\u0644\u0645\u0628\u0646\u0649 \u063A\u064A\u0631 \u0642\u0627\u0628\u0644 \u0644\u0644\u062A\u0631\u0642\u064A\u0629.",
      INVALID_TIME: "\u062A\u0648\u0642\u064A\u062A \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.",
      UNKNOWN_UNIT_TYPE: "\u0646\u0648\u0639 \u0627\u0644\u0648\u062D\u062F\u0629 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641.",
      TOO_MANY_UNITS_TO_MERGE: "\u0639\u062F\u062F \u0627\u0644\u0648\u062D\u062F\u0627\u062A \u0627\u0644\u0645\u062D\u062F\u062F \u0643\u0628\u064A\u0631 \u062C\u062F\u0627\u064B \u0644\u0644\u062F\u0645\u062C \u062F\u0641\u0639\u0629 \u0648\u0627\u062D\u062F\u0629.",
      NEED_BARRACKS: "\u062A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u062B\u0643\u0646\u0629 \u0644\u062A\u062C\u0646\u064A\u062F \u0627\u0644\u062C\u0646\u0648\u062F.",
      NEED_AIRFIELD: "\u062A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0645\u0637\u0627\u0631 \u062D\u0631\u0628\u064A.",
      HELICOPTER_REQUIRES_AIRFIELD_LEVEL_3: "\u0627\u0644\u0645\u0631\u0648\u062D\u064A\u0629 \u062A\u062A\u0637\u0644\u0628 \u0645\u0637\u0627\u0631\u0627\u064B \u062D\u0631\u0628\u064A\u0627\u064B \u0628\u0627\u0644\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062B\u0627\u0644\u062B.",
      INVALID_UNIT_LEVEL: "\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0648\u062D\u062F\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.",
      UNIT_LEVEL_MATCHES_FACILITY: "\u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0648\u062D\u062F\u0629 \u064A\u0637\u0627\u0628\u0642 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u0645\u0628\u0646\u0649.",
      UNIT_NOT_FOUND: "\u0627\u0644\u0648\u062D\u062F\u0629 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629.",
      NOT_UNIT_OWNER: "\u0647\u0630\u0647 \u0627\u0644\u0648\u062D\u062F\u0629 \u0644\u064A\u0633\u062A \u0644\u0643.",
      SELECT_AT_LEAST_TWO_UNITS: "\u0627\u062E\u062A\u0631 \u0648\u062D\u062F\u062A\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0644\u0644\u062F\u0645\u062C.",
      UNITS_MUST_MATCH_TYPE_AND_PROVINCE: "\u064A\u0645\u0643\u0646 \u062F\u0645\u062C \u0648\u062D\u062F\u0627\u062A \u0627\u0644\u0646\u0648\u0639 \u0646\u0641\u0633\u0647 \u0627\u0644\u0645\u0648\u062C\u0648\u062F\u0629 \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0646\u0641\u0633\u0647\u0627 \u0641\u0642\u0637.",
      BATTALION_TOO_SMALL_TO_SPLIT: "\u064A\u062C\u0628 \u0623\u0646 \u062A\u0636\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629 \u0648\u062D\u062F\u062A\u064A\u0646 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644 \u0644\u062A\u0642\u0633\u064A\u0645\u0647\u0627.",
      UNIT_IN_BATTLE: "\u0644\u0627 \u064A\u0645\u0643\u0646 \u062A\u062D\u0631\u064A\u0643 \u0648\u062D\u062F\u0629 \u0623\u062B\u0646\u0627\u0621 \u0627\u0644\u0645\u0639\u0631\u0643\u0629 \u0623\u0648 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639.",
      PROVINCES_NOT_CONNECTED: "\u0644\u0627 \u064A\u0648\u062C\u062F \u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u064A \u0645\u0628\u0627\u0634\u0631 \u0628\u064A\u0646 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0627\u062A.",
      AIRCRAFT_REQUIRES_DESTINATION_AIRFIELD: "\u062A\u062D\u062A\u0627\u062C \u0627\u0644\u0637\u0627\u0626\u0631\u0627\u062A \u0625\u0644\u0649 \u0645\u0637\u0627\u0631 \u062D\u0631\u0628\u064A \u0641\u064A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u0645\u0633\u062A\u0647\u062F\u0641\u0629.",
      AIRCRAFT_GROUNDED_BY_STORM: "\u0627\u0644\u0639\u0627\u0635\u0641\u0629 \u0627\u0644\u0634\u062F\u064A\u062F\u0629 \u062A\u0645\u0646\u0639 \u062A\u062D\u0631\u0643 \u0627\u0644\u0637\u0627\u0626\u0631\u0627\u062A \u062D\u062A\u0649 \u062A\u062D\u0633\u0646 \u0627\u0644\u0637\u0642\u0633.",
      PROVINCE_ALREADY_IN_ENEMY_BATTLE: "\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u062A\u062E\u0648\u0636 \u0645\u0639\u0631\u0643\u0629 \u0628\u0627\u0644\u0641\u0639\u0644."
    };
    return messages[error] ?? "\u062A\u0639\u0630\u0631 \u062A\u0646\u0641\u064A\u0630 \u0627\u0644\u0623\u0645\u0631.";
  }
  webSocketClose(socket, code, reason) {
    try {
      if (code >= 1e3 && code < 5e3 && ![1004, 1005, 1006, 1015].includes(code)) socket.close(code, reason);
      else socket.close();
    } catch {
    }
  }
};

// src/embedded-assets.ts
var EMBEDDED_ASSETS = {
  "/": {
    "contentType": "text/html; charset=utf-8",
    "body": '<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n  <meta name="theme-color" content="#101a16"><meta name="mobile-web-app-capable" content="yes">\n  <meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n  <link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">\n  <meta name="description" content="Generals Arabia \u2014 \u0644\u0639\u0628\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u062D\u0631\u0628\u064A\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 \u0639\u0628\u0631 \u0627\u0644\u0625\u0646\u062A\u0631\u0646\u062A">\n  <title>Generals Arabia</title><link rel="stylesheet" href="/styles.css">\n</head>\n<body>\n<header class="topbar"><a class="brand" href="/" aria-label="Generals Arabia"><span class="brand-mark">GA</span><span><strong>GENERALS ARABIA</strong><small>\u0642\u064A\u0627\u062F\u0629 \u2022 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u2022 \u0633\u064A\u0637\u0631\u0629</small></span></a><span class="connection"><i id="connectionDot"></i><span id="connectionText">\u062C\u0627\u0631\u064D \u0627\u0644\u0627\u062A\u0635\u0627\u0644</span></span></header>\n<main class="layout">\n  <section class="hero"><div class="eyebrow">\u0633\u0627\u062D\u0629 \u0627\u0644\u0645\u0639\u0631\u0643\u0629 \u062A\u0628\u062F\u0623 \u0628\u0642\u0631\u0627\u0631</div><h1>\u0642\u064F\u062F \u062C\u064A\u0634\u0643.<br><em>\u0648\u0627\u0635\u0646\u0639 \u062D\u062F\u0648\u062F\u0643.</em></h1><p>\u0644\u0639\u0628\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u062D\u0631\u0628\u064A\u0629 \u0622\u0646\u064A\u0629\u060C \u0645\u0648\u0627\u062C\u0647\u0629 \u0644\u0627\u0639\u0628 \u0636\u062F \u0644\u0627\u0639\u0628\u060C \u0639\u0644\u0649 \u062E\u0631\u064A\u0637\u0629 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0627\u062A \u0641\u064A \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642.</p><div class="hero-tags"><span>1 \u0636\u062F 1</span><span>\u0648\u0642\u062A \u062D\u0642\u064A\u0642\u064A</span><span>32 \u0645\u062D\u0627\u0641\u0638\u0629</span></div></section>\n  <section class="panel" aria-labelledby="roomTitle"><div class="panel-head"><div><div class="eyebrow">\u0627\u0644\u0642\u064A\u0627\u062F\u0629 \u0648\u0627\u0644\u0633\u064A\u0637\u0631\u0629</div><h2 id="roomTitle">\u063A\u0631\u0641 \u0627\u0644\u0645\u0639\u0627\u0631\u0643</h2></div><span class="live-mark">ONLINE</span></div>\n    <label for="playerName">\u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0626\u062F</label><input id="playerName" maxlength="20" placeholder="\u0627\u0643\u062A\u0628 \u0627\u0633\u0645\u0643 \u062F\u0627\u062E\u0644 \u0627\u0644\u0644\u0639\u0628\u0629" autocomplete="nickname">\n    <button id="createRoom" class="primary">\u0625\u0646\u0634\u0627\u0621 \u063A\u0631\u0641\u0629 \u062C\u062F\u064A\u062F\u0629 <span>\u2190</span></button><div class="separator"><span>\u0623\u0648 \u0627\u0646\u0636\u0645 \u0625\u0644\u0649 \u0645\u0639\u0631\u0643\u0629</span></div>\n    <div class="join-row"><input id="roomCode" maxlength="6" placeholder="\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629" aria-label="\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629" dir="ltr"><button id="joinRoom" class="secondary">\u0627\u0646\u0636\u0645\u0627\u0645</button></div>\n    <p id="feedback" class="feedback" role="status">\u0623\u0646\u0634\u0626 \u063A\u0631\u0641\u0629 \u0648\u0634\u0627\u0631\u0643 \u0631\u0645\u0632\u0647\u0627 \u0645\u0639 \u0644\u0627\u0639\u0628 \u0622\u062E\u0631.</p>\n  </section>\n  <section id="lobby" class="panel lobby hidden"><div class="panel-head"><div><div class="eyebrow">\u063A\u0631\u0641\u0629 \u0627\u0644\u0645\u0639\u0631\u0643\u0629</div><h2>\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629</h2></div><span id="roomStatus" class="status-pill">\u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0644\u0627\u0639\u0628</span></div>\n    <div class="room-code"><span>\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629</span><strong id="roomCodeDisplay">------</strong><button id="copyCode" class="copy">\u0646\u0633\u062E</button></div><div id="players" class="players"></div>\n    <p id="lobbyHint" class="muted">\u062A\u0628\u062F\u0623 \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B \u0639\u0646\u062F \u0627\u0646\u0636\u0645\u0627\u0645 \u0627\u0644\u0644\u0627\u0639\u0628 \u0627\u0644\u062B\u0627\u0646\u064A. \u0633\u0648\u0631\u064A\u0627 \u0644\u0644\u0642\u0627\u0626\u062F \u0627\u0644\u0623\u0648\u0644 \u0648\u0627\u0644\u0639\u0631\u0627\u0642 \u0644\u0644\u0642\u0627\u0626\u062F \u0627\u0644\u062B\u0627\u0646\u064A.</p>\n  </section>\n  <section id="gameView" class="game-view hidden">\n    <div class="game-head"><div><div class="eyebrow">\u0645\u0633\u0631\u062D \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A</div><h2>\u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642</h2></div><div class="head-status"><div class="weather-chip"><span id="weatherStatus">\u2600\uFE0F \u0645\u0634\u0645\u0633</span><small id="weatherTimer">\u064A\u062A\u063A\u064A\u0631 \u0627\u0644\u0637\u0642\u0633 \u0628\u0639\u062F 03:00</small></div><div class="resources"><span>\u0631\u0635\u064A\u062F \u0627\u0644\u0630\u0647\u0628</span><strong id="gold">1500</strong><span id="countryName">\u2014</span></div></div></div>\n    <div class="game-grid">\n      <div class="map-panel" id="mapPanel"><div class="map-toolbar"><span>\u0627\u0644\u062E\u0631\u064A\u0637\u0629 \u0627\u0644\u0645\u064A\u062F\u0627\u0646\u064A\u0629 \xB7 \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642</span><span class="map-gesture-hint">\u0642\u0631\u0651\u0628 \u0623\u0648 \u0623\u0628\u0639\u062F \u0625\u0635\u0628\u0639\u064A\u0646 \u0644\u062A\u0643\u0628\u064A\u0631 \u0648\u062A\u0635\u063A\u064A\u0631 \u0627\u0644\u062E\u0631\u064A\u0637\u0629</span><span class="legend"><i class="mine-dot"></i> \u0644\u0643 <i class="enemy-dot"></i> \u0644\u0644\u062E\u0635\u0645</span></div><svg id="warMap" viewBox="0 0 1000 680" role="img" aria-label="\u062E\u0631\u064A\u0637\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u0644\u0645\u062D\u0627\u0641\u0638\u0627\u062A \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642"></svg><div class="map-foot">\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0644\u0639\u0631\u0636 \u0642\u0648\u0627\u062A\u0647\u0627 \u0648\u0645\u0646\u0634\u0622\u062A\u0647\u0627. \u0627\u0644\u0644\u0648\u0646 \u0627\u0644\u0623\u062E\u0636\u0631 \u0644\u0643\u060C \u0648\u0627\u0644\u0631\u0645\u0644\u064A \u0644\u0644\u062E\u0635\u0645.</div></div>\n      <aside class="command-panel">\n        <div class="command-title"><span class="eyebrow">\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u0645\u062D\u062F\u062F\u0629</span><h3 id="provinceName">\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629</h3><p id="provinceOwner" class="muted">\u2014</p></div>\n        <div class="stat-row"><span>\u0627\u0644\u0645\u0628\u0627\u0646\u064A</span><b id="buildingCount">0 / 8</b></div><div id="buildingList" class="building-list"></div>\n        <div class="action-block"><label for="buildingType">\u0625\u0646\u0634\u0627\u0621 \u0645\u0628\u0646\u0649</label><select id="buildingType"><option value="gold_mine">\u0645\u0646\u062C\u0645 \u0630\u0647\u0628 \u2014 1500</option><option value="main_arms_factory">\u0645\u0635\u0646\u0639 \u0623\u0633\u0644\u062D\u0629 \u0631\u0626\u064A\u0633\u064A \u2014 3000 (\u064A\u0641\u062A\u062D \u0627\u0644\u062F\u0628\u0627\u0628\u0627\u062A \u0648\u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629)</option><option value="barracks">\u062B\u0643\u0646\u0629 \u2014 2000</option><option value="war_airfield">\u0645\u0637\u0627\u0631 \u062D\u0631\u0628\u064A \u2014 5000</option><option value="hospital">\u0645\u0633\u062A\u0634\u0641\u0649 \u2014 2500</option></select><button id="buildButton" class="secondary full">\u0628\u0646\u0627\u0621</button><p class="control-hint">\u062A\u0631\u0642\u064A\u0629 \u0627\u0644\u0645\u0635\u0646\u0639 \u062A\u0631\u0641\u0639 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062F\u0628\u0627\u0628\u0627\u062A \u0648\u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629 \u0627\u0644\u062C\u062F\u064A\u062F\u0629.</p></div>\n        <div class="action-block"><label for="unitType">\u062A\u062C\u0646\u064A\u062F \u0648\u062D\u062F\u0627\u062A</label><select id="unitType"><option value="soldier">\u062C\u0646\u0648\u062F \u2014 \u0627\u0644\u062B\u0643\u0646\u0629</option><option value="scout">\u0643\u0634\u0651\u0627\u0641 \u2014 1200 \u0630\u0647\u0628 / \u0627\u0644\u062B\u0643\u0646\u0629</option><option value="tank">\u062F\u0628\u0627\u0628\u0629 \u2014 4000 \u0630\u0647\u0628 / \u0627\u0644\u0645\u0635\u0646\u0639</option><option value="artillery">\u0645\u062F\u0641\u0639\u064A\u0629 \u2014 3500 \u0630\u0647\u0628 / \u0627\u0644\u0645\u0635\u0646\u0639</option><option value="fighter">\u0645\u0642\u0627\u062A\u0644\u0629</option><option value="helicopter">\u0645\u0631\u0648\u062D\u064A\u0629 \u0645\u0633\u062A\u0648\u0649 1</option><option value="helicopter2">\u0645\u0631\u0648\u062D\u064A\u0629 \u0645\u0633\u062A\u0648\u0649 2</option></select><button id="recruitButton" class="secondary full">\u062A\u062C\u0646\u064A\u062F \u0627\u0644\u0648\u062D\u062F\u0629</button></div>\n        <div class="action-block"><div class="section-label">\u0642\u0648\u0627\u062A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629</div><div id="unitList" class="unit-list"></div><div id="battalionActions" class="battalion-actions"></div></div>\n        <p id="gameMessage" class="feedback">\u0627\u062E\u062A\u0631 \u0648\u062D\u062F\u0629 \u062B\u0645 \u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0645\u062C\u0627\u0648\u0631\u0629 \u0644\u062A\u062D\u0631\u064A\u0643\u0647\u0627 \u0623\u0648 \u0645\u0647\u0627\u062C\u0645\u062A\u0647\u0627.</p><div class="event-log"><div class="section-label">\u0633\u062C\u0644 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A</div><div id="eventLog" class="event-items"><span class="muted">\u0633\u062A\u0638\u0647\u0631 \u0647\u0646\u0627 \u0622\u062E\u0631 \u0623\u062D\u062F\u0627\u062B \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629.</span></div></div>\n      </aside>\n    </div>\n    <div id="winnerBanner" class="winner hidden"></div>\n  </section>\n  <footer>\u0646\u0633\u062E\u0629 \u062A\u062C\u0631\u064A\u0628\u064A\u0629 \u0642\u064A\u062F \u0627\u0644\u062A\u0637\u0648\u064A\u0631 \u2014 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u0644\u0639\u0628\u0629 \u0648\u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0645\u0648\u0627\u0631\u062F \u062A\u062A\u0645 \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645.</footer>\n</main>\n<script src="/app.js" defer><\/script><script>if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));<\/script>\n</body></html>'
  },
  "/index.html": {
    "contentType": "text/html; charset=utf-8",
    "body": '<!doctype html>\n<html lang="ar" dir="rtl">\n<head>\n  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n  <meta name="theme-color" content="#101a16"><meta name="mobile-web-app-capable" content="yes">\n  <meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\n  <link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">\n  <meta name="description" content="Generals Arabia \u2014 \u0644\u0639\u0628\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u062D\u0631\u0628\u064A\u0629 \u0645\u0628\u0627\u0634\u0631\u0629 \u0639\u0628\u0631 \u0627\u0644\u0625\u0646\u062A\u0631\u0646\u062A">\n  <title>Generals Arabia</title><link rel="stylesheet" href="/styles.css">\n</head>\n<body>\n<header class="topbar"><a class="brand" href="/" aria-label="Generals Arabia"><span class="brand-mark">GA</span><span><strong>GENERALS ARABIA</strong><small>\u0642\u064A\u0627\u062F\u0629 \u2022 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u2022 \u0633\u064A\u0637\u0631\u0629</small></span></a><span class="connection"><i id="connectionDot"></i><span id="connectionText">\u062C\u0627\u0631\u064D \u0627\u0644\u0627\u062A\u0635\u0627\u0644</span></span></header>\n<main class="layout">\n  <section class="hero"><div class="eyebrow">\u0633\u0627\u062D\u0629 \u0627\u0644\u0645\u0639\u0631\u0643\u0629 \u062A\u0628\u062F\u0623 \u0628\u0642\u0631\u0627\u0631</div><h1>\u0642\u064F\u062F \u062C\u064A\u0634\u0643.<br><em>\u0648\u0627\u0635\u0646\u0639 \u062D\u062F\u0648\u062F\u0643.</em></h1><p>\u0644\u0639\u0628\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u062D\u0631\u0628\u064A\u0629 \u0622\u0646\u064A\u0629\u060C \u0645\u0648\u0627\u062C\u0647\u0629 \u0644\u0627\u0639\u0628 \u0636\u062F \u0644\u0627\u0639\u0628\u060C \u0639\u0644\u0649 \u062E\u0631\u064A\u0637\u0629 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0627\u062A \u0641\u064A \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642.</p><div class="hero-tags"><span>1 \u0636\u062F 1</span><span>\u0648\u0642\u062A \u062D\u0642\u064A\u0642\u064A</span><span>32 \u0645\u062D\u0627\u0641\u0638\u0629</span></div></section>\n  <section class="panel" aria-labelledby="roomTitle"><div class="panel-head"><div><div class="eyebrow">\u0627\u0644\u0642\u064A\u0627\u062F\u0629 \u0648\u0627\u0644\u0633\u064A\u0637\u0631\u0629</div><h2 id="roomTitle">\u063A\u0631\u0641 \u0627\u0644\u0645\u0639\u0627\u0631\u0643</h2></div><span class="live-mark">ONLINE</span></div>\n    <label for="playerName">\u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0626\u062F</label><input id="playerName" maxlength="20" placeholder="\u0627\u0643\u062A\u0628 \u0627\u0633\u0645\u0643 \u062F\u0627\u062E\u0644 \u0627\u0644\u0644\u0639\u0628\u0629" autocomplete="nickname">\n    <button id="createRoom" class="primary">\u0625\u0646\u0634\u0627\u0621 \u063A\u0631\u0641\u0629 \u062C\u062F\u064A\u062F\u0629 <span>\u2190</span></button><div class="separator"><span>\u0623\u0648 \u0627\u0646\u0636\u0645 \u0625\u0644\u0649 \u0645\u0639\u0631\u0643\u0629</span></div>\n    <div class="join-row"><input id="roomCode" maxlength="6" placeholder="\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629" aria-label="\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629" dir="ltr"><button id="joinRoom" class="secondary">\u0627\u0646\u0636\u0645\u0627\u0645</button></div>\n    <p id="feedback" class="feedback" role="status">\u0623\u0646\u0634\u0626 \u063A\u0631\u0641\u0629 \u0648\u0634\u0627\u0631\u0643 \u0631\u0645\u0632\u0647\u0627 \u0645\u0639 \u0644\u0627\u0639\u0628 \u0622\u062E\u0631.</p>\n  </section>\n  <section id="lobby" class="panel lobby hidden"><div class="panel-head"><div><div class="eyebrow">\u063A\u0631\u0641\u0629 \u0627\u0644\u0645\u0639\u0631\u0643\u0629</div><h2>\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629</h2></div><span id="roomStatus" class="status-pill">\u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0644\u0627\u0639\u0628</span></div>\n    <div class="room-code"><span>\u0631\u0645\u0632 \u0627\u0644\u063A\u0631\u0641\u0629</span><strong id="roomCodeDisplay">------</strong><button id="copyCode" class="copy">\u0646\u0633\u062E</button></div><div id="players" class="players"></div>\n    <p id="lobbyHint" class="muted">\u062A\u0628\u062F\u0623 \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u062A\u0644\u0642\u0627\u0626\u064A\u0627\u064B \u0639\u0646\u062F \u0627\u0646\u0636\u0645\u0627\u0645 \u0627\u0644\u0644\u0627\u0639\u0628 \u0627\u0644\u062B\u0627\u0646\u064A. \u0633\u0648\u0631\u064A\u0627 \u0644\u0644\u0642\u0627\u0626\u062F \u0627\u0644\u0623\u0648\u0644 \u0648\u0627\u0644\u0639\u0631\u0627\u0642 \u0644\u0644\u0642\u0627\u0626\u062F \u0627\u0644\u062B\u0627\u0646\u064A.</p>\n  </section>\n  <section id="gameView" class="game-view hidden">\n    <div class="game-head"><div><div class="eyebrow">\u0645\u0633\u0631\u062D \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A</div><h2>\u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642</h2></div><div class="head-status"><div class="weather-chip"><span id="weatherStatus">\u2600\uFE0F \u0645\u0634\u0645\u0633</span><small id="weatherTimer">\u064A\u062A\u063A\u064A\u0631 \u0627\u0644\u0637\u0642\u0633 \u0628\u0639\u062F 03:00</small></div><div class="resources"><span>\u0631\u0635\u064A\u062F \u0627\u0644\u0630\u0647\u0628</span><strong id="gold">1500</strong><span id="countryName">\u2014</span></div></div></div>\n    <div class="game-grid">\n      <div class="map-panel" id="mapPanel"><div class="map-toolbar"><span>\u0627\u0644\u062E\u0631\u064A\u0637\u0629 \u0627\u0644\u0645\u064A\u062F\u0627\u0646\u064A\u0629 \xB7 \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642</span><span class="map-gesture-hint">\u0642\u0631\u0651\u0628 \u0623\u0648 \u0623\u0628\u0639\u062F \u0625\u0635\u0628\u0639\u064A\u0646 \u0644\u062A\u0643\u0628\u064A\u0631 \u0648\u062A\u0635\u063A\u064A\u0631 \u0627\u0644\u062E\u0631\u064A\u0637\u0629</span><span class="legend"><i class="mine-dot"></i> \u0644\u0643 <i class="enemy-dot"></i> \u0644\u0644\u062E\u0635\u0645</span></div><svg id="warMap" viewBox="0 0 1000 680" role="img" aria-label="\u062E\u0631\u064A\u0637\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u0644\u0645\u062D\u0627\u0641\u0638\u0627\u062A \u0633\u0648\u0631\u064A\u0627 \u0648\u0627\u0644\u0639\u0631\u0627\u0642"></svg><div class="map-foot">\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0644\u0639\u0631\u0636 \u0642\u0648\u0627\u062A\u0647\u0627 \u0648\u0645\u0646\u0634\u0622\u062A\u0647\u0627. \u0627\u0644\u0644\u0648\u0646 \u0627\u0644\u0623\u062E\u0636\u0631 \u0644\u0643\u060C \u0648\u0627\u0644\u0631\u0645\u0644\u064A \u0644\u0644\u062E\u0635\u0645.</div></div>\n      <aside class="command-panel">\n        <div class="command-title"><span class="eyebrow">\u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0627\u0644\u0645\u062D\u062F\u062F\u0629</span><h3 id="provinceName">\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629</h3><p id="provinceOwner" class="muted">\u2014</p></div>\n        <div class="stat-row"><span>\u0627\u0644\u0645\u0628\u0627\u0646\u064A</span><b id="buildingCount">0 / 8</b></div><div id="buildingList" class="building-list"></div>\n        <div class="action-block"><label for="buildingType">\u0625\u0646\u0634\u0627\u0621 \u0645\u0628\u0646\u0649</label><select id="buildingType"><option value="gold_mine">\u0645\u0646\u062C\u0645 \u0630\u0647\u0628 \u2014 1500</option><option value="main_arms_factory">\u0645\u0635\u0646\u0639 \u0623\u0633\u0644\u062D\u0629 \u0631\u0626\u064A\u0633\u064A \u2014 3000 (\u064A\u0641\u062A\u062D \u0627\u0644\u062F\u0628\u0627\u0628\u0627\u062A \u0648\u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629)</option><option value="barracks">\u062B\u0643\u0646\u0629 \u2014 2000</option><option value="war_airfield">\u0645\u0637\u0627\u0631 \u062D\u0631\u0628\u064A \u2014 5000</option><option value="hospital">\u0645\u0633\u062A\u0634\u0641\u0649 \u2014 2500</option></select><button id="buildButton" class="secondary full">\u0628\u0646\u0627\u0621</button><p class="control-hint">\u062A\u0631\u0642\u064A\u0629 \u0627\u0644\u0645\u0635\u0646\u0639 \u062A\u0631\u0641\u0639 \u0645\u0633\u062A\u0648\u0649 \u0627\u0644\u062F\u0628\u0627\u0628\u0627\u062A \u0648\u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629 \u0627\u0644\u062C\u062F\u064A\u062F\u0629.</p></div>\n        <div class="action-block"><label for="unitType">\u062A\u062C\u0646\u064A\u062F \u0648\u062D\u062F\u0627\u062A</label><select id="unitType"><option value="soldier">\u062C\u0646\u0648\u062F \u2014 \u0627\u0644\u062B\u0643\u0646\u0629</option><option value="scout">\u0643\u0634\u0651\u0627\u0641 \u2014 1200 \u0630\u0647\u0628 / \u0627\u0644\u062B\u0643\u0646\u0629</option><option value="tank">\u062F\u0628\u0627\u0628\u0629 \u2014 4000 \u0630\u0647\u0628 / \u0627\u0644\u0645\u0635\u0646\u0639</option><option value="artillery">\u0645\u062F\u0641\u0639\u064A\u0629 \u2014 3500 \u0630\u0647\u0628 / \u0627\u0644\u0645\u0635\u0646\u0639</option><option value="fighter">\u0645\u0642\u0627\u062A\u0644\u0629</option><option value="helicopter">\u0645\u0631\u0648\u062D\u064A\u0629 \u0645\u0633\u062A\u0648\u0649 1</option><option value="helicopter2">\u0645\u0631\u0648\u062D\u064A\u0629 \u0645\u0633\u062A\u0648\u0649 2</option></select><button id="recruitButton" class="secondary full">\u062A\u062C\u0646\u064A\u062F \u0627\u0644\u0648\u062D\u062F\u0629</button></div>\n        <div class="action-block"><div class="section-label">\u0642\u0648\u0627\u062A \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629</div><div id="unitList" class="unit-list"></div><div id="battalionActions" class="battalion-actions"></div></div>\n        <p id="gameMessage" class="feedback">\u0627\u062E\u062A\u0631 \u0648\u062D\u062F\u0629 \u062B\u0645 \u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0645\u062C\u0627\u0648\u0631\u0629 \u0644\u062A\u062D\u0631\u064A\u0643\u0647\u0627 \u0623\u0648 \u0645\u0647\u0627\u062C\u0645\u062A\u0647\u0627.</p><div class="event-log"><div class="section-label">\u0633\u062C\u0644 \u0627\u0644\u0639\u0645\u0644\u064A\u0627\u062A</div><div id="eventLog" class="event-items"><span class="muted">\u0633\u062A\u0638\u0647\u0631 \u0647\u0646\u0627 \u0622\u062E\u0631 \u0623\u062D\u062F\u0627\u062B \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629.</span></div></div>\n      </aside>\n    </div>\n    <div id="winnerBanner" class="winner hidden"></div>\n  </section>\n  <footer>\u0646\u0633\u062E\u0629 \u062A\u062C\u0631\u064A\u0628\u064A\u0629 \u0642\u064A\u062F \u0627\u0644\u062A\u0637\u0648\u064A\u0631 \u2014 \u0623\u0648\u0627\u0645\u0631 \u0627\u0644\u0644\u0639\u0628\u0629 \u0648\u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u0627\u0644\u0645\u0648\u0627\u0631\u062F \u062A\u062A\u0645 \u0639\u0644\u0649 \u0627\u0644\u062E\u0627\u062F\u0645.</footer>\n</main>\n<script src="/app.js" defer><\/script><script>if("serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));<\/script>\n</body></html>'
  },
  "/app.js": {
    "contentType": "text/javascript; charset=utf-8",
    "body": 'const $=id=>document.getElementById(id);\nlet session=null,socket=null,match=null,provinceDefs=[],selectedProvinceId=null,selectedUnitId=null,actionMode=null,mapZoom=1,eventHistory=[];\nconst buildingNames={gold_mine:"\u0645\u0646\u062C\u0645 \u0630\u0647\u0628",main_arms_factory:"\u0645\u0635\u0646\u0639 \u0623\u0633\u0644\u062D\u0629 \u0631\u0626\u064A\u0633\u064A",barracks:"\u062B\u0643\u0646\u0629",war_airfield:"\u0645\u0637\u0627\u0631 \u062D\u0631\u0628\u064A",hospital:"\u0645\u0633\u062A\u0634\u0641\u0649"};\nconst unitNames={soldier:"\u062C\u0646\u062F\u064A",scout:"\u0643\u0634\u0651\u0627\u0641",tank:"\u062F\u0628\u0627\u0628\u0629",artillery:"\u0645\u062F\u0641\u0639\u064A\u0629",fighter:"\u0645\u0642\u0627\u062A\u0644\u0629",helicopter:"\u0645\u0631\u0648\u062D\u064A\u0629"};\nconst weatherInfo={sunny:["\u2600\uFE0F","\u0637\u0642\u0633 \u0635\u0627\u0641\u064D","\u0644\u0627 \u062A\u0648\u062C\u062F \u062A\u0623\u062B\u064A\u0631\u0627\u062A \u0639\u0644\u0649 \u0627\u0644\u0642\u0648\u0627\u062A."],rain:["\u{1F327}\uFE0F","\u0623\u0645\u0637\u0627\u0631","\u062A\u0646\u062E\u0641\u0636 \u0642\u0648\u0629 \u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629 25% \u0628\u0633\u0628\u0628 \u0635\u0639\u0648\u0628\u0629 \u0627\u0644\u0631\u0624\u064A\u0629 \u0648\u0627\u0644\u062D\u0631\u0643\u0629."],dust:["\u{1F32B}\uFE0F","\u0639\u0627\u0635\u0641\u0629 \u063A\u0628\u0627\u0631\u064A\u0629","\u064A\u0646\u062E\u0641\u0636 \u0645\u062F\u0649 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639 \u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0648\u0627\u062D\u062F\u0629 \u0648\u062A\u062A\u0631\u0627\u062C\u0639 \u0642\u0648\u0629 \u0627\u0644\u0637\u064A\u0631\u0627\u0646 20%."],fog:["\u{1F301}","\u0636\u0628\u0627\u0628","\u064A\u0646\u062E\u0641\u0636 \u0645\u062F\u0649 \u0627\u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639 \u0644\u0645\u062D\u0627\u0641\u0638\u0629 \u0648\u0627\u062D\u062F\u0629 \u0648\u062A\u062A\u0631\u0627\u062C\u0639 \u0642\u0648\u0629 \u0627\u0644\u0645\u062F\u0641\u0639\u064A\u0629 15%."],storm:["\u26C8\uFE0F","\u0639\u0627\u0635\u0641\u0629 \u0634\u062F\u064A\u062F\u0629","\u062A\u062A\u0648\u0642\u0641 \u062D\u0631\u0643\u0629 \u0627\u0644\u0637\u0627\u0626\u0631\u0627\u062A \u0648\u062A\u0646\u062E\u0641\u0636 \u0642\u0648\u062A\u0647\u0627 \u0627\u0644\u0642\u062A\u0627\u0644\u064A\u0629 45%."]};\nfunction recordEvent(message){eventHistory.unshift({message,time:new Date().toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"})});eventHistory=eventHistory.slice(0,6);const list=$("eventLog");if(!list)return;list.replaceChildren();eventHistory.forEach(item=>{const row=document.createElement("div");row.className="event-row";const time=document.createElement("small");time.textContent=item.time;const text=document.createElement("span");text.textContent=item.message;row.append(time,text);list.append(row);});}\nfunction feedback(message,kind=""){ $("feedback").textContent=message;$("feedback").className="feedback "+kind; }\nfunction gameFeedback(message,kind=""){ $("gameMessage").textContent=message;$("gameMessage").className="feedback "+kind; }\nfunction playerName(){return $("playerName").value.trim()||"\u0627\u0644\u0642\u0627\u0626\u062F";}\nasync function api(path,body){const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"\u062A\u0639\u0630\u0631 \u062A\u0646\u0641\u064A\u0630 \u0627\u0644\u0637\u0644\u0628.");return d;}\nfunction renderPlayers(players=[]){$("players").replaceChildren();players.forEach((p,i)=>{const row=document.createElement("div");row.className="player";const av=document.createElement("span");av.className="avatar";av.textContent=i+1;const name=document.createElement("b");name.textContent=p.name;const status=document.createElement("small");status.textContent=i===0?"\u0633\u0648\u0631\u064A\u0627":"\u0627\u0644\u0639\u0631\u0627\u0642";row.append(av,name,status);$("players").append(row);});}\nfunction showRoom(data){session={...session,...data};$("lobby").classList.remove("hidden");$("roomCodeDisplay").textContent=data.code||session.code;$("roomStatus").textContent=(data.status||session.status)==="started"?"\u0628\u062F\u0623\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629":(data.status||session.status)==="full"?"\u0627\u0643\u062A\u0645\u0644 \u0627\u0644\u0644\u0627\u0639\u0628\u0648\u0646":"\u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0644\u0627\u0639\u0628";renderPlayers(data.players||session.players||[]);}\nfunction connect(){if(!session)return;if(socket)socket.close();const scheme=location.protocol==="https:"?"wss:":"ws:";socket=new WebSocket(`${scheme}//${location.host}/api/rooms/${session.code}/ws?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);\nsocket.addEventListener("open",()=>{$("connectionText").textContent="\u0645\u062A\u0635\u0644 \u0628\u0627\u0644\u063A\u0631\u0641\u0629";$("connectionDot").parentElement.classList.add("online");feedback("\u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0627\u0644\u063A\u0631\u0641\u0629 \u0645\u0628\u0627\u0634\u0631.","success");});\nsocket.addEventListener("message",event=>{let m;try{m=JSON.parse(event.data);}catch{return;}if(m.type==="room_updated")showRoom({...session,...m.room});if(m.type==="match_state"){match=m.match;renderGame();}if(m.type==="command_error"){gameFeedback(m.message,"error");recordEvent("\u062A\u0639\u0630\u0631 \u0627\u0644\u0623\u0645\u0631: "+m.message);}if(m.type==="game_notice"){gameFeedback(m.message,"success");recordEvent(m.message);}});\nsocket.addEventListener("close",()=>{$("connectionText").textContent="\u0627\u0646\u0642\u0637\u0639 \u0627\u062A\u0635\u0627\u0644 \u0627\u0644\u063A\u0631\u0641\u0629";$("connectionDot").parentElement.classList.remove("online");});}\nfunction send(command){if(!socket||socket.readyState!==WebSocket.OPEN)return gameFeedback("\u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0627\u0644\u062E\u0627\u062F\u0645 \u063A\u064A\u0631 \u062C\u0627\u0647\u0632.","error");socket.send(JSON.stringify(command));}\nfunction updateWeatherTimer(){const left=Math.max(0,(Number(match?.nextWeatherChangeAt||Date.now())-Date.now()));const seconds=Math.ceil(left/1000);const timer=$("weatherTimer");if(timer)timer.textContent="\u064A\u062A\u063A\u064A\u0631 \u0628\u0639\u062F "+String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");}\nlet mapPointers=new Map(),pinchStart=null,lastMapGestureAt=0;\nfunction svgPoint(svg,p){const r=svg.getBoundingClientRect();const vb=svg.viewBox.baseVal;return{x:vb.x+(p.x-r.left)/r.width*vb.width,y:vb.y+(p.y-r.top)/r.height*vb.height};}\nfunction setupMapGestures(){\n const svg=$("warMap");if(!svg||svg.dataset.gesturesReady)return;svg.dataset.gesturesReady="1";\n const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);\n svg.addEventListener("pointerdown",e=>{try{svg.setPointerCapture(e.pointerId);}catch{}mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mapPointers.size===2){lastMapGestureAt=Date.now();const pts=[...mapPointers.values()];const vb=svg.viewBox.baseVal;pinchStart={distance:distance(pts[0],pts[1]),view:{x:vb.x,y:vb.y,width:vb.width,height:vb.height},mid:{x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2}};e.preventDefault();}});\n svg.addEventListener("pointermove",e=>{if(!mapPointers.has(e.pointerId))return;mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mapPointers.size<2||!pinchStart)return;e.preventDefault();const pts=[...mapPointers.values()],d=distance(pts[0],pts[1]);if(!d)return;const rect=svg.getBoundingClientRect(),start=pinchStart.view;const scale=Math.max(.62,Math.min(2.2,pinchStart.distance/d));const width=Math.max(455,Math.min(1613,start.width*scale)),height=start.height*(width/start.width);const mid={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2};const anchorX=start.x+(pinchStart.mid.x-rect.left)/rect.width*start.width;const anchorY=start.y+(pinchStart.mid.y-rect.top)/rect.height*start.height;const x=anchorX-(mid.x-rect.left)/rect.width*width;const y=anchorY-(mid.y-rect.top)/rect.height*height;svg.setAttribute("viewBox",x+" "+y+" "+width+" "+height);mapZoom=1000/width;});\n const end=e=>{mapPointers.delete(e.pointerId);if(mapPointers.size<2)pinchStart=null;};svg.addEventListener("pointerup",end);svg.addEventListener("pointercancel",end);svg.addEventListener("pointerleave",e=>{if(e.buttons===0)end(e);});\n}\nfunction renderMap(){\n const svg=$("warMap");svg.replaceChildren();if(!provinceDefs.length)return;\n const ns="http://www.w3.org/2000/svg",byId=Object.fromEntries(provinceDefs.map(p=>[p.id,p]));\n const make=(tag,attrs)=>{const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));return e;};\n const defs=make("defs",{});\n const sea=make("linearGradient",{id:"landShade",x1:"0%",y1:"0%",x2:"100%",y2:"100%"});\n sea.append(make("stop",{offset:"0%","stop-color":"#526c50"}),make("stop",{offset:"100%","stop-color":"#263d30"}));defs.append(sea);svg.append(defs);\n svg.append(make("path",{d:"M205 105 C245 82 305 76 356 91 L414 112 462 154 492 204 514 258 502 306 525 355 500 407 461 456 421 512 365 570 309 568 262 542 222 505 190 460 169 406 145 355 153 299 165 244 177 185 Z",class:"country-shape syria-shape"}));\n svg.append(make("path",{d:"M612 75 C663 51 719 35 773 47 L838 54 900 81 948 129 970 191 964 253 978 318 960 378 979 443 955 509 925 566 877 625 820 615 771 589 720 559 684 515 654 464 635 406 617 349 602 287 594 224 603 160 Z",class:"country-shape iraq-shape"}));\n const countryA=make("text",{x:255,y:145,class:"country-label"});countryA.textContent="\u0633\u0648\u0631\u064A\u0627";svg.append(countryA);\n const countryB=make("text",{x:860,y:90,class:"country-label"});countryB.textContent="\u0627\u0644\u0639\u0631\u0627\u0642";svg.append(countryB);\n const edgeSet=new Set();\n provinceDefs.forEach(p=>p.neighbors.forEach(n=>{const key=[p.id,n].sort().join("|");if(edgeSet.has(key)||!byId[n])return;edgeSet.add(key);const q=byId[n];svg.append(make("line",{x1:p.x,y1:p.y,x2:q.x,y2:q.y,class:"map-edge"}));}));\n provinceDefs.forEach(p=>{\n  const owner=match?.provinces?.find(x=>x.id===p.id)?.ownerId;\n  const mine=owner===session?.playerId;\n  const group=make("g",{class:"province-node"+(selectedProvinceId===p.id?" selected":"")});\n  group.append(make("circle",{cx:p.x,cy:p.y,r:13,class:mine?"node-own":"node-enemy"}));\n  if(match?.battles?.some(b=>b.provinceId===p.id))group.append(make("circle",{cx:p.x,cy:p.y,r:21,class:"battle-ring"}));\n  const units=(match?.units||[]).filter(u=>u.provinceId===p.id);\n  const unitCount=units.reduce((sum,u)=>sum+(u.count||1),0);\n  if(unitCount)group.append(make("circle",{cx:p.x+15,cy:p.y-15,r:9,class:"unit-count"}));\n  if(unitCount){const t=make("text",{x:p.x+15,y:p.y-11,class:"unit-count-text"});t.textContent=String(unitCount);group.append(t);}\n  const label=make("text",{x:p.x,y:p.y+29,class:"province-label"});label.textContent=p.name;group.append(label);\n  group.addEventListener("click",event=>{if(Date.now()-lastMapGestureAt<500){event.preventDefault();event.stopPropagation();return;}onProvinceClick(p.id);});svg.append(group);\n });\n}\nfunction onProvinceClick(id){\n if(actionMode==="retreat"&&selectedUnitId){send({type:"retreat",unitId:selectedUnitId,destinationProvinceId:id});actionMode=null;selectedUnitId=null;return;}\n if(actionMode==="scout"&&selectedUnitId){send({type:"scout",unitId:selectedUnitId,targetProvinceId:id});actionMode=null;selectedUnitId=null;return;}\n if(selectedUnitId){const unit=match?.units?.find(u=>u.id===selectedUnitId);if(unit&&unit.provinceId!==id){send({type:"move",unitId:selectedUnitId,targetProvinceId:id});selectedUnitId=null;return;}}\n selectedProvinceId=id;selectedUnitId=null;renderGame();\n}\nfunction renderGame(){\n if(!match)return;$("gameView").classList.remove("hidden");\n $("gold").textContent=Number(match.me?.gold||0).toLocaleString("en-US");\n $("countryName").textContent=match.me?.country==="SY"?"\u0642\u064A\u0627\u062F\u0629 \u0633\u0648\u0631\u064A\u0627":"\u0642\u064A\u0627\u062F\u0629 \u0627\u0644\u0639\u0631\u0627\u0642";\n const weather=weatherInfo[match.weather]||weatherInfo.sunny;$("weatherStatus").textContent=weather[0]+" "+weather[1];$("weatherStatus").title=weather[2];$("weatherStatus").parentElement.title=weather[2];$("mapPanel")?.setAttribute("data-weather",match.weather||"sunny");updateWeatherTimer();\n const p=match.provinces.find(x=>x.id===selectedProvinceId)||match.provinces.find(x=>x.id===match.me?.capitalProvinceId)||match.provinces.find(x=>x.ownerId===session.playerId);\n if(p)selectedProvinceId=p.id;\n const selected=match.provinces.find(x=>x.id===selectedProvinceId);\n $("provinceName").textContent=selected?.name||"\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629";\n const owner=match.players.find(x=>x.id===selected?.ownerId);\n $("provinceOwner").textContent=selected?(selected.ownerId===session.playerId?"\u062A\u062D\u062A \u0633\u064A\u0637\u0631\u062A\u0643":"\u062A\u062D\u062A \u0633\u064A\u0637\u0631\u0629 "+(owner?.name||"\u0627\u0644\u062E\u0635\u0645")):"\u2014";\n $("buildingCount").textContent=selected?.intelKnown===false?"\u063A\u064A\u0631 \u0645\u0643\u0634\u0648\u0641":(selected?.buildings.length||0)+" / 8";\n $("buildingList").replaceChildren();\n if(selected?.intelKnown===false){const hidden=document.createElement("p");hidden.className="muted";hidden.textContent="\u0645\u0639\u0644\u0648\u0645\u0627\u062A \u0645\u0646\u0634\u0622\u062A \u0627\u0644\u062E\u0635\u0645 \u063A\u064A\u0631 \u0645\u0643\u0634\u0648\u0641\u0629."; $("buildingList").append(hidden);}\n (selected?.buildings||[]).forEach(b=>{const row=document.createElement("div");row.className="building-row";const label=document.createElement("span");const hp=Math.max(0,Math.ceil(b.hp??100)),maxHp=Math.max(1,Math.ceil(b.maxHp??100));label.textContent=buildingNames[b.type]+" \u2014 \u0627\u0644\u0645\u0633\u062A\u0648\u0649 "+b.level+" \xB7 \u0627\u0644\u0635\u062D\u0629 "+hp+"/"+maxHp;row.append(label);if(selected.ownerId===session.playerId){if(hp<maxHp){const repair=document.createElement("button");repair.className="tiny-button";repair.textContent="\u0625\u0635\u0644\u0627\u062D \xB7 1000";repair.addEventListener("click",()=>send({type:"repair",provinceId:selected.id,buildingId:b.id}));row.append(repair);}if(b.level<3){const up=document.createElement("button");up.className="tiny-button";up.textContent="\u062A\u0631\u0642\u064A\u0629";up.addEventListener("click",()=>send({type:"upgrade",provinceId:selected.id,buildingId:b.id}));row.append(up);}const demolish=document.createElement("button");demolish.className="tiny-button";demolish.textContent="\u0647\u062F\u0645 \xB7 +500";demolish.addEventListener("click",()=>{if(confirm("\u0647\u0644 \u062A\u0631\u064A\u062F \u0647\u062F\u0645 "+buildingNames[b.type]+"\u061F \u0633\u062A\u062D\u0635\u0644 \u0639\u0644\u0649 500 \u0639\u0645\u0644\u0629 \u0648\u0644\u0646 \u064A\u0645\u0643\u0646 \u0627\u0644\u062A\u0631\u0627\u062C\u0639."))send({type:"demolish",provinceId:selected.id,buildingId:b.id});});row.append(demolish);} $("buildingList").append(row);});\n $("unitList").replaceChildren();\n const units=(match.units||[]).filter(u=>u.provinceId===selectedProvinceId);\n if(!units.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="\u0644\u0627 \u062A\u0648\u062C\u062F \u0648\u062D\u062F\u0627\u062A \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u062D\u0627\u0641\u0638\u0629."; $("unitList").append(empty);}\n units.forEach(u=>{const row=document.createElement("button");row.className="unit-row"+(selectedUnitId===u.id?" active":"");row.textContent=(u.ownerId===session.playerId?"\u0642\u0648\u0627\u062A\u0643: ":"\u0642\u0648\u0627\u062A \u0627\u0644\u062E\u0635\u0645: ")+(u.name?u.name+" \xB7 ":"")+unitNames[u.type]+" \xD7"+(u.count||1)+" \xB7 "+Math.ceil(u.hp)+"/"+Math.ceil(u.maxHp)+" \u0635\u062D\u0629"+(u.moving?" \xB7 \u062A\u062A\u062D\u0631\u0643 \u0625\u0644\u0649 "+(match.provinces.find(p=>p.id===u.moving.destinationProvinceId)?.name||"\u0648\u062C\u0647\u062A\u0647\u0627"):"")+(u.retreat?" \xB7 \u062A\u0646\u0633\u062D\u0628":"");row.disabled=u.ownerId!==session.playerId;row.addEventListener("click",()=>{selectedUnitId=u.id;gameFeedback("\u062A\u0645 \u0627\u062E\u062A\u064A\u0627\u0631 \u0627\u0644\u0648\u062D\u062F\u0629. \u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0645\u062C\u0627\u0648\u0631\u0629 \u0639\u0644\u0649 \u0627\u0644\u062E\u0631\u064A\u0637\u0629 \u0644\u0644\u062A\u062D\u0631\u0643 \u0623\u0648 \u0627\u0644\u0647\u062C\u0648\u0645.");renderGame();});$("unitList").append(row);});\n const actions=$("battalionActions");actions.replaceChildren();\n const selectedUnit=(match.units||[]).find(u=>u.id===selectedUnitId);\n if(selectedUnit&&selectedUnit.ownerId===session.playerId&&match.battles?.some(b=>b.provinceId===selectedUnit.provinceId)){const retreat=document.createElement("button");retreat.className="tiny-button";retreat.textContent="\u0627\u0646\u0633\u062D\u0627\u0628 \u0625\u0644\u0649 \u0645\u062D\u0627\u0641\u0638\u0629 \u0635\u062F\u064A\u0642\u0629";retreat.addEventListener("click",()=>{actionMode="retreat";gameFeedback("\u0627\u062E\u062A\u0631 \u0639\u0644\u0649 \u0627\u0644\u062E\u0631\u064A\u0637\u0629 \u0623\u064A \u0645\u062D\u0627\u0641\u0638\u0629 \u062A\u0645\u0644\u0643\u0647\u0627 \u0644\u062A\u0643\u0648\u0646 \u0648\u062C\u0647\u0629 \u0627\u0644\u0627\u0646\u0633\u062D\u0627\u0628.");});actions.append(retreat);}\n if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat){const rename=document.createElement("button");rename.className="tiny-button";rename.textContent="\u062A\u0633\u0645\u064A\u0629 \u0627\u0644\u0643\u062A\u064A\u0628\u0629";rename.addEventListener("click",()=>{const name=prompt("\u0627\u0643\u062A\u0628 \u0627\u0633\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629 (2\u201324 \u062D\u0631\u0641\u0627\u064B):",selectedUnit.name||"");if(name!==null)send({type:"rename",unitId:selectedUnit.id,name});});actions.append(rename);}\n if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat&&selectedUnit.type==="scout"){const scout=document.createElement("button");scout.className="tiny-button";scout.textContent="\u0627\u0633\u062A\u0637\u0644\u0627\u0639 \u0645\u062D\u0627\u0641\u0638\u0629";scout.addEventListener("click",()=>{actionMode="scout";gameFeedback("\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0636\u0645\u0646 \u0645\u062F\u0649 \u0645\u062D\u0627\u0641\u0638\u062A\u064A\u0646 \u0644\u0627\u0633\u062A\u0637\u0644\u0627\u0639\u0647\u0627.");});actions.append(scout);}\n if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat&&selectedUnit.count>=2){const split=document.createElement("button");split.className="tiny-button";split.textContent="\u062A\u0642\u0633\u064A\u0645 \u0627\u0644\u0643\u062A\u064A\u0628\u0629";split.addEventListener("click",()=>send({type:"split",unitId:selectedUnit.id}));actions.append(split);}\n if(selected&&selected.ownerId===session.playerId){const groups={};units.filter(u=>u.ownerId===session.playerId).forEach(u=>(groups[u.type]??=[]).push(u));Object.entries(groups).filter(([type,list])=>list.length>=2).forEach(([type,list])=>{const merge=document.createElement("button");merge.className="tiny-button";merge.textContent="\u062F\u0645\u062C "+unitNames[type];merge.addEventListener("click",()=>send({type:"merge",unitIds:list.map(u=>u.id)}));actions.append(merge);});}\n renderMap();\n if(match.winnerId){const winner=match.players.find(x=>x.id===match.winnerId);$("winnerBanner").textContent="\u0627\u0646\u062A\u0647\u062A \u0627\u0644\u0645\u0628\u0627\u0631\u0627\u0629 \u2014 \u0627\u0644\u0641\u0627\u0626\u0632: "+(winner?.name||"");$("winnerBanner").classList.remove("hidden");}\n}\n$("createRoom").addEventListener("click",async()=>{$("createRoom").disabled=true;feedback("\u062C\u0627\u0631\u064D \u0625\u0646\u0634\u0627\u0621 \u0627\u0644\u063A\u0631\u0641\u0629...");try{const d=await api("/api/rooms",{playerName:playerName()});session=d;showRoom(d);connect();}catch(e){feedback(e.message,"error");}finally{$("createRoom").disabled=false;}});\n$("joinRoom").addEventListener("click",async()=>{const code=$("roomCode").value.trim().toUpperCase();if(!/^[A-Z0-9]{6}$/.test(code))return feedback("\u0623\u062F\u062E\u0644 \u0631\u0645\u0632\u0627\u064B \u0635\u062D\u064A\u062D\u0627\u064B \u0645\u0646 6 \u062E\u0627\u0646\u0627\u062A.","error");$("joinRoom").disabled=true;feedback("\u062C\u0627\u0631\u064D \u0627\u0644\u0627\u0646\u0636\u0645\u0627\u0645...");try{const d=await api(`/api/rooms/${code}/join`,{playerName:playerName()});session=d;showRoom(d);connect();}catch(e){feedback(e.message,"error");}finally{$("joinRoom").disabled=false;}});\n$("copyCode").addEventListener("click",async()=>{if(!session)return;try{await navigator.clipboard.writeText(session.code);$("copyCode").textContent="\u062A\u0645 \u0627\u0644\u0646\u0633\u062E";}catch{feedback("\u0627\u0646\u0633\u062E \u0627\u0644\u0631\u0645\u0632 \u064A\u062F\u0648\u064A\u0627\u064B.","error");}});\n$("roomCode").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6));\n$("buildButton").addEventListener("click",()=>{if(!selectedProvinceId)return gameFeedback("\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0623\u0648\u0644\u0627\u064B.","error");send({type:"build",provinceId:selectedProvinceId,buildingType:$("buildingType").value});});\n$("recruitButton").addEventListener("click",()=>{if(!selectedProvinceId)return gameFeedback("\u0627\u062E\u062A\u0631 \u0645\u062D\u0627\u0641\u0638\u0629 \u0623\u0648\u0644\u0627\u064B.","error");const choice=$("unitType").value;const v=choice==="helicopter2"?"helicopter":choice;send({type:"recruit",provinceId:selectedProvinceId,unitType:v,level:choice==="helicopter2"?2:choice==="helicopter"?1:undefined});});\nfetch("/api/map").then(r=>r.json()).then(d=>{provinceDefs=d.provinces||[];renderMap();}).catch(()=>{});\nsetupMapGestures();\nsetInterval(updateWeatherTimer,1000);\nfetch("/api/health").then(r=>r.json()).then(d=>{$("connectionText").textContent=d.ok?"\u0627\u0644\u062E\u062F\u0645\u0629 \u062C\u0627\u0647\u0632\u0629":"\u0627\u0644\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D\u0629";$("connectionDot").parentElement.classList.toggle("online",!!d.ok);}).catch(()=>{$("connectionText").textContent="\u063A\u064A\u0631 \u0645\u062A\u0635\u0644 \u0628\u0627\u0644\u062E\u0627\u062F\u0645";});\n'
  },
  "/styles.css": {
    "contentType": "text/css; charset=utf-8",
    "body": `:root{color-scheme:dark;--bg:#101a16;--panel:#18251f;--line:#304237;--gold:#c9a45c;--cream:#eee8d8;--muted:#a5b1a7;--green:#9bb77a}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 75% 0%,#263b2c 0,transparent 42%),var(--bg);color:var(--cream);font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;min-height:100vh}.topbar{height:76px;border-bottom:1px solid #ffffff12;display:flex;align-items:center;justify-content:space-between;padding:0 max(5vw,20px)}.brand{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none}.brand-mark{width:42px;height:42px;border:1px solid var(--gold);display:grid;place-items:center;color:var(--gold);font-weight:700;letter-spacing:-2px}.brand strong,.brand small{display:block}.brand strong{font-size:13px;letter-spacing:1.8px}.brand small{font-size:11px;color:var(--muted);margin-top:3px}.connection{font-size:12px;color:var(--muted);display:flex;align-items:center;gap:8px}.connection i{width:8px;height:8px;border-radius:50%;background:#c18c4e;box-shadow:0 0 12px currentColor}.connection.online i{background:#8fbf75}.layout{max-width:1120px;margin:auto;padding:65px 24px 24px;display:grid;grid-template-columns:1.05fr .95fr;gap:28px;align-items:start}.hero{padding:24px 4px}.eyebrow{font-size:11px;letter-spacing:1.5px;color:var(--gold);font-weight:600}.hero h1{font-size:clamp(42px,6vw,68px);line-height:1.22;margin:18px 0;font-weight:700}.hero h1 em{font-style:normal;color:var(--green)}.hero p{max-width:460px;color:var(--muted);line-height:2;font-size:15px}.hero-tags{display:flex;gap:9px;flex-wrap:wrap;margin-top:28px}.hero-tags span,.status-pill{border:1px solid var(--line);padding:7px 12px;border-radius:3px;font-size:11px;color:#c4d0c4}.panel{background:linear-gradient(145deg,#1d2c24,#17221d);border:1px solid var(--line);padding:25px;border-radius:8px;box-shadow:0 18px 55px #0003}.panel-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}.panel h2,.map-copy h2{font-size:23px;margin:5px 0 0}.live-mark{font-size:10px;letter-spacing:1px;color:var(--green);border:1px solid #607b4b;padding:5px 8px}label{display:block;font-size:12px;color:#c4d0c4;margin-bottom:8px}input{width:100%;background:#101a16;border:1px solid #3b5042;border-radius:4px;padding:13px;color:white;font:inherit;outline:none}input:focus{border-color:var(--gold)}button{font:inherit;cursor:pointer;border-radius:4px}.primary,.secondary{padding:12px 16px;font-weight:600}.primary{width:100%;margin-top:12px;background:var(--gold);border:1px solid var(--gold);color:#171a14;display:flex;justify-content:space-between}.primary:hover{background:#ddbd7d}.separator{display:flex;align-items:center;gap:12px;color:#819087;font-size:11px;margin:20px 0}.separator:before,.separator:after{content:'';height:1px;background:var(--line);flex:1}.join-row{display:flex;gap:9px}.join-row input{flex:1;min-width:0;text-transform:uppercase;letter-spacing:3px}.secondary,.copy{background:transparent;border:1px solid var(--gold);color:var(--gold)}.feedback{font-size:12px;color:var(--muted);min-height:20px;margin:14px 0 0}.feedback.error{color:#e29b87}.feedback.success{color:var(--green)}.lobby{grid-column:2}.hidden{display:none}.room-code{background:#101a16;border:1px dashed #53684f;padding:14px;display:flex;align-items:center;gap:12px}.room-code span{font-size:12px;color:var(--muted)}.room-code strong{font-size:22px;letter-spacing:4px;color:var(--gold);direction:ltr}.copy{margin-right:auto;padding:6px 12px;font-size:11px}.players{display:grid;gap:8px;margin-top:14px}.player{display:flex;align-items:center;gap:10px;background:#ffffff08;padding:11px;border:1px solid #ffffff0c}.player b{font-size:13px}.player small{margin-right:auto;color:var(--green);font-size:11px}.avatar{width:30px;height:30px;border:1px solid #71845f;display:grid;place-items:center;color:var(--green)}.muted{font-size:11px;color:var(--muted);line-height:1.8}.map-preview{grid-column:1/-1;border:1px solid var(--line);border-radius:8px;overflow:hidden;display:grid;grid-template-columns:.8fr 1.2fr;background:#17251e;min-height:230px}.map-copy{padding:28px}.map-copy p{font-size:12px;color:var(--muted);line-height:1.9;max-width:280px}.map-art{position:relative;overflow:hidden;background:radial-gradient(ellipse at 45% 48%,#647b4c55,transparent 58%),linear-gradient(135deg,#273b2c,#17251f)}.map-grid{position:absolute;inset:0;background-image:linear-gradient(#ffffff0a 1px,transparent 1px),linear-gradient(90deg,#ffffff0a 1px,transparent 1px);background-size:28px 28px;transform:perspective(300px) rotateX(12deg) scale(1.2)}.map-label{position:absolute;color:#d4d8c1;font-size:18px;font-weight:600;text-shadow:0 2px 8px #000}.label-one{top:37%;right:26%}.label-two{top:48%;left:23%}.map-pin{position:absolute;width:9px;height:9px;border-radius:50%;background:var(--gold);box-shadow:0 0 0 6px #c9a45c30,0 0 20px var(--gold)}.pin-one{top:44%;right:40%}.pin-two{top:54%;left:39%}footer{grid-column:1/-1;text-align:center;color:#78867b;font-size:11px;padding:20px 0}@media(max-width:760px){.layout{grid-template-columns:1fr;padding:34px 16px 20px;gap:18px}.hero{padding:8px 3px}.hero h1{font-size:46px}.panel,.lobby,.map-preview,footer{grid-column:1}.map-preview{grid-template-columns:1fr}.map-art{min-height:150px}.topbar{height:66px;padding:0 16px}.brand strong{font-size:11px}}

/* Live strategy layer */
.game-view{grid-column:1/-1;background:#15221c;border:1px solid var(--line);border-radius:8px;padding:18px;min-width:0}
.game-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:14px}.game-head h2{margin:4px 0;font-size:24px}
.resources{display:flex;align-items:center;gap:12px;background:#0e1713;border:1px solid #435442;padding:10px 14px;color:var(--muted);font-size:12px}.resources strong{color:var(--gold);font-size:20px;direction:ltr}.resources span:last-child{color:var(--green);border-right:1px solid #3a4b3d;padding-right:12px}
.game-grid{display:grid;grid-template-columns:minmax(0,1fr) 310px;gap:14px}.map-panel{background:#101a16;border:1px solid #35483a;border-radius:6px;min-width:0;overflow:hidden}.map-toolbar{display:flex;justify-content:space-between;padding:10px 13px;color:var(--muted);font-size:11px;border-bottom:1px solid #ffffff12}.legend{display:flex;align-items:center;gap:7px}.legend i{width:8px;height:8px;border-radius:50%;display:inline-block}.mine-dot{background:#9bb77a}.enemy-dot{background:#bb7867}
#warMap{display:block;width:100%;height:auto;min-height:340px;background:radial-gradient(ellipse at 55% 45%,#304535 0%,#192a21 55%,#101a16 100%)}.map-edge{stroke:#9eae8b;stroke-opacity:.22;stroke-width:2;stroke-dasharray:4 5}.province-node{cursor:pointer}.province-node circle{transition:stroke .15s,fill .15s}.node-own{fill:#799b5d;stroke:#c1d99b;stroke-width:2}.node-enemy{fill:#9c6255;stroke:#dba18e;stroke-width:2}.province-node.selected circle:first-child{stroke:#f2cf79;stroke-width:5}.province-label{font-family:Tahoma,sans-serif;font-size:15px;fill:#f0eddf;text-anchor:middle;paint-order:stroke;stroke:#101a16;stroke-width:4px;stroke-linejoin:round;pointer-events:none}.unit-count{fill:#d3ad5e;stroke:#fff0c6;stroke-width:1}.unit-count-text{font-family:Tahoma,sans-serif;font-size:10px;fill:#1a1b13;text-anchor:middle;font-weight:bold;pointer-events:none}.map-foot{font-size:10px;color:#829184;padding:9px 12px;border-top:1px solid #ffffff10}
.command-panel{background:#1b2a22;border:1px solid #34483a;border-radius:6px;padding:14px;min-width:0}.command-title h3{margin:5px 0;font-size:20px;color:var(--cream)}.stat-row{display:flex;justify-content:space-between;padding:12px 0;border-bottom:1px solid #ffffff12;font-size:12px;color:var(--muted)}.stat-row b{color:var(--cream)}.building-list,.unit-list{display:grid;gap:6px;margin:9px 0 14px}.building-row{display:flex;justify-content:space-between;align-items:center;gap:6px;background:#101a16;padding:8px;font-size:11px;color:#d7dfd4}.tiny-button{background:transparent;border:1px solid var(--gold);color:var(--gold);padding:4px 7px;font-size:10px}.action-block{border-top:1px solid #ffffff12;padding-top:12px;margin-top:12px}.action-block label,.section-label{font-size:11px;color:#c4d0c4;margin-bottom:7px;display:block}.action-block select{width:100%;background:#101a16;color:#f1eddf;border:1px solid #465b49;padding:10px;border-radius:4px;font:inherit;font-size:12px}.full{width:100%;margin-top:7px;padding:9px}.unit-row{width:100%;text-align:right;background:#101a16;border:1px solid #3d5141;color:#e4e7d9;padding:8px;font:inherit;font-size:11px}.unit-row.active{border-color:var(--gold);background:#4b4229}.unit-row:disabled{opacity:.7;cursor:default}.winner{margin-top:14px;padding:14px;text-align:center;border:1px solid var(--gold);color:#f1d28b;background:#40351f}.game-message{min-height:32px}.lobby{grid-column:2}
@media(max-width:850px){.game-grid{grid-template-columns:1fr}.command-panel{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.command-title,.stat-row,.building-list{grid-column:1/-1}.action-block{min-width:0}.resources{gap:7px;padding:8px;font-size:10px}.resources strong{font-size:16px}#warMap{min-height:260px}}
@media(max-width:520px){.game-view{padding:10px}.game-head{align-items:flex-start;flex-direction:column}.command-panel{display:block}.province-label{font-size:16px}#warMap{min-height:220px}}

.battalion-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.battalion-actions button{font:inherit}

/* Cleaner regional command map and live weather */
.head-status{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.weather-chip{border:1px solid #52684b;background:#202f25;color:#e5d9b7;padding:9px 12px;border-radius:5px;font-size:12px;white-space:nowrap}
.map-panel{background:linear-gradient(145deg,#172820,#101b17)}
#warMap{min-height:360px;background:radial-gradient(ellipse at 52% 48%,#405b4055 0%,#203629 54%,#111c17 100%)}
.country-shape{stroke-width:3;stroke-linejoin:round;opacity:.86}
.syria-shape{fill:#38533c;stroke:#71866a}
.iraq-shape{fill:#344b3b;stroke:#71866a}
.country-label{font-family:Tahoma,sans-serif;font-size:34px;font-weight:700;fill:#d9e2ce;opacity:.16;text-anchor:middle;pointer-events:none}
.map-edge{stroke:#c1cdb1;stroke-opacity:.24;stroke-width:1.5;stroke-dasharray:3 5}
.province-node circle:first-child{filter:drop-shadow(0 2px 3px #0008)}
.node-own{fill:#8cae70;stroke:#d1e1a8;stroke-width:2}
.node-enemy{fill:#a66e61;stroke:#e0aa97;stroke-width:2}
.province-label{font-size:14px;stroke-width:4.5px;fill:#f3f0e4}
.province-node.selected circle:first-child{stroke:#f4d27e;stroke-width:4}
.map-foot{line-height:1.7}
@media(max-width:850px){.head-status{width:100%;justify-content:space-between}.weather-chip{font-size:11px;padding:8px}.resources{flex:1;justify-content:space-between}#warMap{min-height:300px}}
@media(max-width:520px){#warMap{min-height:240px}.province-label{font-size:15px}.country-label{font-size:29px}}

/* Calm, readable field command interface */
.weather-chip{display:grid;gap:3px;min-width:132px}
.weather-chip small{font-size:10px;color:#aebba8;direction:rtl}
.control-hint{margin:6px 0 0;color:#91a18e;font-size:10px;line-height:1.7}
.map-toolbar{background:#17251d}
#warMap{background:radial-gradient(ellipse at 48% 44%,#526b4b 0%,#304735 46%,#17281f 100%);touch-action:pan-y}
.country-shape{stroke-width:2.2;opacity:.92}
.syria-shape{fill:#526b4a;stroke:#9aab83}
.iraq-shape{fill:#405d49;stroke:#8ea77e}
.country-label{fill:#e1e7d6;opacity:.24;font-size:31px;letter-spacing:2px}
.map-edge{stroke:#d4ddc6;stroke-opacity:.2;stroke-width:1.25;stroke-dasharray:2 5}
.province-node circle:first-child{r:11;stroke-width:1.8}
.province-node.selected circle:first-child{r:14;stroke-width:3}
.province-label{font-size:13px;stroke-width:4px}
.unit-count{fill:#e6c77f;stroke:#4a3c20;stroke-width:1.2}
.map-panel[data-weather="rain"] #warMap{background:linear-gradient(#344a4c66,#344a4c66),radial-gradient(ellipse at 48% 44%,#526b4b,#17281f)}
.map-panel[data-weather="dust"] #warMap{background:linear-gradient(#9b875044,#9b875044),radial-gradient(ellipse at 48% 44%,#526b4b,#17281f)}
.map-panel[data-weather="fog"] #warMap{background:linear-gradient(#aab7ad55,#aab7ad55),radial-gradient(ellipse at 48% 44%,#526b4b,#17281f)}
.map-panel[data-weather="storm"] #warMap{background:linear-gradient(#26313b88,#26313b88),radial-gradient(ellipse at 48% 44%,#526b4b,#17281f)}
@media(max-width:520px){.weather-chip{min-width:0}.weather-chip small{font-size:9px}.province-label{font-size:14px}}

.map-zoom{display:flex;gap:4px;align-items:center}.map-zoom button{min-width:27px;height:25px;padding:2px 7px;background:#17271e;border:1px solid #52684b;color:#e6d6ad;font:inherit;font-size:11px;border-radius:3px}.map-zoom button:active{background:#3a503b}
@media(max-width:520px){.map-toolbar{gap:8px;flex-wrap:wrap}.map-zoom{order:3;width:100%}}

.event-log{border-top:1px solid #ffffff12;margin-top:12px;padding-top:10px}.event-items{display:grid;gap:5px}.event-row{display:flex;gap:10px;align-items:flex-start;background:#101a16;border-right:2px solid #b8954a;padding:6px 8px;font-size:10px;color:#d7dfd4}.event-row small{color:#9bb77a;white-space:nowrap}.battle-ring{fill:none;stroke:#e5a06e;stroke-width:2;stroke-dasharray:4 3;opacity:.95;pointer-events:none}

#warMap{touch-action:none;overscroll-behavior:contain}.map-gesture-hint{font-size:10px;color:#b9c5ad;padding:4px 8px;border:1px solid #52684b55;border-radius:4px;background:#17271e88}
`
  },
  "/manifest.webmanifest": {
    "contentType": "application/manifest+json",
    "body": '{\n  "name": "Generals Arabia",\n  "short_name": "Generals",\n  "description": "\u0644\u0639\u0628\u0629 \u0627\u0633\u062A\u0631\u0627\u062A\u064A\u062C\u064A\u0629 \u062D\u0631\u0628\u064A\u0629 \u0645\u0628\u0627\u0634\u0631\u0629",\n  "lang": "ar",\n  "dir": "rtl",\n  "start_url": "/",\n  "scope": "/",\n  "display": "standalone",\n  "orientation": "landscape",\n  "background_color": "#101a16",\n  "theme_color": "#101a16",\n  "icons": [\n    {\n      "src": "/icons/icon.svg",\n      "sizes": "any",\n      "type": "image/svg+xml",\n      "purpose": "any maskable"\n    }\n  ]\n}\n'
  },
  "/sw.js": {
    "contentType": "text/javascript; charset=utf-8",
    "body": 'const CACHE = "generals-arabia-shell-v1";\nconst SHELL = ["/", "/styles.css", "/app.js", "/manifest.webmanifest", "/icons/icon.svg"];\n\nself.addEventListener("install", event => {\n  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));\n  self.skipWaiting();\n});\n\nself.addEventListener("activate", event => {\n  event.waitUntil(\n    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))\n  );\n  self.clients.claim();\n});\n\nself.addEventListener("fetch", event => {\n  const request = event.request;\n  const url = new URL(request.url);\n  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;\n  event.respondWith(\n    fetch(request).then(response => {\n      if (response.ok) {\n        const copy = response.clone();\n        caches.open(CACHE).then(cache => cache.put(request, copy));\n      }\n      return response;\n    }).catch(() => caches.match(request).then(cached => cached || caches.match("/")))\n  );\n});\n'
  },
  "/icons/icon.svg": {
    "contentType": "image/svg+xml",
    "body": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n<rect width="512" height="512" rx="112" fill="#101a16"/>\n<path d="M256 54 424 151v210L256 458 88 361V151z" fill="#1d2c24" stroke="#c9a45c" stroke-width="12"/>\n<path d="M150 342V170h48l116 105V170h48v172h-45L198 233v109z" fill="#eee8d8"/>\n<path d="M256 86v62m-31-31h62" stroke="#c9a45c" stroke-width="12" stroke-linecap="round"/>\n</svg>\n'
  }
};

// src/index.ts
var json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return json({ ok: true, game: "Generals Arabia", service: "cloudflare-worker", status: "playable-alpha" });
    }
    if (url.pathname === "/api/map" && request.method === "GET") {
      return json({ provinces: PROVINCES });
    }
    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const playerName = String(body.playerName || "\u0627\u0644\u0642\u0627\u0626\u062F").trim().slice(0, 20);
      if (!playerName) return json({ error: "\u0623\u062F\u062E\u0644 \u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0626\u062F." }, 400);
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
      const body = await request.json().catch(() => ({}));
      const playerName = String(body.playerName || "\u0627\u0644\u0642\u0627\u0626\u062F").trim().slice(0, 20);
      if (!playerName) return json({ error: "\u0623\u062F\u062E\u0644 \u0627\u0633\u0645 \u0627\u0644\u0642\u0627\u0626\u062F." }, 400);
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
    if (url.pathname.startsWith("/api/")) return json({ error: "\u0627\u0644\u0645\u0633\u0627\u0631 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F." }, 404);
    const asset = EMBEDDED_ASSETS[url.pathname];
    if (asset && request.method === "GET") return new Response(asset.body, { headers: { "content-type": asset.contentType, "cache-control": "public, max-age=300" } });
    return new Response("\u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F", { status: 404 });
  }
};
export {
  Room,
  index_default as default
};
