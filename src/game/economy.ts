export const BUILDING_SLOTS_PER_PROVINCE = 8;

export type BuildingType =
  | "gold_mine"
  | "main_arms_factory"
  | "barracks"
  | "war_airfield"
  | "hospital";

export interface Building {
  id: string;
  type: BuildingType;
  level: 1 | 2 | 3;
  createdAt: number;
  lastProductionAt: number;
  lastHealAt: number;
  hp: number;
  maxHp: number;
}

export interface ProvinceEconomy {
  id: string;
  ownerId: string;
  buildings: Building[];
}

export interface PlayerEconomy {
  id: string;
  gold: number;
}

export interface EconomyState {
  players: Record<string, PlayerEconomy>;
  provinces: Record<string, ProvinceEconomy>;
}

export type EconomyError =
  | "PLAYER_NOT_FOUND"
  | "PROVINCE_NOT_FOUND"
  | "NOT_PROVINCE_OWNER"
  | "BUILDING_NOT_FOUND"
  | "UNKNOWN_BUILDING"
  | "INSUFFICIENT_GOLD"
  | "PROVINCE_SLOTS_FULL"
  | "HOSPITAL_ALREADY_EXISTS"
  | "MAX_LEVEL_REACHED"
  | "BUILDING_NOT_UPGRADEABLE"
  | "INVALID_TIME"
  | "BUILDING_NOT_DAMAGED";

export type EconomyResult =
  | { ok: true; state: EconomyState }
  | { ok: false; error: EconomyError };

const BUILD_COST: Record<BuildingType, number> = {
  gold_mine: 1500,
  main_arms_factory: 3000,
  barracks: 2000,
  war_airfield: 5000,
  hospital: 2500
};

const UPGRADE_COST: Partial<Record<BuildingType, Record<number, number>>> = {
  gold_mine: { 2: 2000, 3: 2500 },
  barracks: { 2: 2000, 3: 3000 },
  war_airfield: { 2: 3000, 3: 6000 },
  hospital: { 2: 3500, 3: 5000 },
  main_arms_factory: { 2: 3500, 3: 5000 }
};

const GOLD_PRODUCTION: Record<number, { amount: number; everyMs: number }> = {
  1: { amount: 150, everyMs: 5000 },
  2: { amount: 150, everyMs: 3000 },
  3: { amount: 170, everyMs: 1000 }
};

export function createEconomy(playerIds: string[], provinceOwners: Record<string, string>): EconomyState {
  const players: Record<string, PlayerEconomy> = {};
  for (const id of playerIds) players[id] = { id, gold: 1500 };

  const provinces: Record<string, ProvinceEconomy> = {};
  for (const [id, ownerId] of Object.entries(provinceOwners)) {
    if (!players[ownerId]) throw new Error("Province owner must be a player in this match.");
    provinces[id] = { id, ownerId, buildings: [] };
  }
  return { players, provinces };
}

function cloneState(state: EconomyState): EconomyState {
  return {
    players: Object.fromEntries(Object.entries(state.players).map(([id, player]) => [id, { ...player }])),
    provinces: Object.fromEntries(
      Object.entries(state.provinces).map(([id, province]) => [
        id,
        { ...province, buildings: province.buildings.map(building => ({ ...building, maxHp: building.maxHp ?? 100, hp: building.hp ?? building.maxHp ?? 100 })) }
      ])
    )
  };
}

export function buildBuilding(
  state: EconomyState,
  playerId: string,
  provinceId: string,
  type: BuildingType,
  now: number
): EconomyResult {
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
  if (type === "hospital" && province.buildings.some(building => building.type === "hospital")) {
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

export function upgradeBuilding(
  state: EconomyState,
  playerId: string,
  provinceId: string,
  buildingId: string,
  now: number
): EconomyResult {
  if (!Number.isFinite(now) || now < 0) return { ok: false, error: "INVALID_TIME" };
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  const building = province.buildings.find(item => item.id === buildingId);
  if (!building) return { ok: false, error: "BUILDING_NOT_FOUND" };
  if (building.level >= 3) return { ok: false, error: "MAX_LEVEL_REACHED" };

  const nextLevel = building.level + 1;
  const cost = UPGRADE_COST[building.type]?.[nextLevel];
  if (cost === undefined) return { ok: false, error: "BUILDING_NOT_UPGRADEABLE" };
  if (player.gold < cost) return { ok: false, error: "INSUFFICIENT_GOLD" };

  const next = cloneState(state);
  next.players[playerId].gold -= cost;
  const nextBuilding = next.provinces[provinceId].buildings.find(item => item.id === buildingId)!;
  nextBuilding.level = nextLevel as 2 | 3;
  nextBuilding.lastProductionAt = now;
  nextBuilding.lastHealAt = now;
  return { ok: true, state: next };
}

/** Fully restores a damaged building for the agreed fixed repair cost. */
export function repairBuilding(
  state: EconomyState,
  playerId: string,
  provinceId: string,
  buildingId: string
): EconomyResult {
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  const building = province.buildings.find(item => item.id === buildingId);
  if (!building) return { ok: false, error: "BUILDING_NOT_FOUND" };
  const maxHp = building.maxHp ?? 100;
  const hp = building.hp ?? maxHp;
  if (hp >= maxHp) return { ok: false, error: "BUILDING_NOT_DAMAGED" };
  if (player.gold < 1000) return { ok: false, error: "INSUFFICIENT_GOLD" };
  const next = cloneState(state);
  next.players[playerId].gold -= 1000;
  const target = next.provinces[provinceId].buildings.find(item => item.id === buildingId)!;
  target.maxHp = maxHp;
  target.hp = maxHp;
  return { ok: true, state: next };
}

/** Demolishes an owned building and refunds 500 gold. */
export function demolishBuilding(
  state: EconomyState,
  playerId: string,
  provinceId: string,
  buildingId: string
): EconomyResult {
  const player = state.players[playerId];
  if (!player) return { ok: false, error: "PLAYER_NOT_FOUND" };
  const province = state.provinces[provinceId];
  if (!province) return { ok: false, error: "PROVINCE_NOT_FOUND" };
  if (province.ownerId !== playerId) return { ok: false, error: "NOT_PROVINCE_OWNER" };
  if (!province.buildings.some(item => item.id === buildingId)) return { ok: false, error: "BUILDING_NOT_FOUND" };
  const next = cloneState(state);
  next.provinces[provinceId].buildings = next.provinces[provinceId].buildings.filter(item => item.id !== buildingId);
  next.players[playerId].gold += 500;
  return { ok: true, state: next, message: "تم هدم المبنى واسترداد 500 عملة." } as EconomyResult;
}

/** Credits every complete production interval since the previous processing timestamp. */
export function processGoldProduction(state: EconomyState, now: number): EconomyResult {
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
