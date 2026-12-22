import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBuilding,
  createEconomy,
  demolishBuilding,
  processGoldProduction,
  repairBuilding,
  upgradeBuilding
} from "./economy";
import type { EconomyState } from "./economy";

function makeState() {
  return createEconomy(["p1", "p2"], { north: "p1", south: "p2" });
}

test("starting gold is 1500 and gold is the only economy resource", () => {
  const state = makeState();
  assert.equal(state.players.p1.gold, 1500);
  assert.deepEqual(Object.keys(state.players.p1), ["id", "gold"]);
});

test("gold mine build and level 2/3 upgrades charge the agreed costs", () => {
  let state = makeState();
  const built = buildBuilding(state, "p1", "north", "gold_mine", 1000);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  state = built.state;
  assert.equal(state.players.p1.gold, 0);

  const richState = {
    ...state,
    players: { ...state.players, p1: { ...state.players.p1, gold: 4500 } }
  };
  const mineId = richState.provinces.north.buildings[0].id;
  const level2 = upgradeBuilding(richState, "p1", "north", mineId, 1000);
  assert.equal(level2.ok, true);
  if (!level2.ok) return;
  assert.equal(level2.state.players.p1.gold, 2500);
  assert.equal(level2.state.provinces.north.buildings[0].level, 2);

  const level3 = upgradeBuilding(level2.state, "p1", "north", mineId, 2000);
  assert.equal(level3.ok, true);
  if (!level3.ok) return;
  assert.equal(level3.state.players.p1.gold, 0);
  assert.equal(level3.state.provinces.north.buildings[0].level, 3);
});

test("gold mine produces at its level's agreed interval", () => {
  const state = makeState();
  const built = buildBuilding(state, "p1", "north", "gold_mine", 0);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const tick = processGoldProduction(built.state, 15000);
  assert.equal(tick.ok, true);
  if (!tick.ok) return;
  assert.equal(tick.state.players.p1.gold, 450);
});

test("only one hospital is allowed in a province", () => {
  const state = {
    ...makeState(),
    players: { p1: { id: "p1", gold: 10000 }, p2: { id: "p2", gold: 1500 } }
  };
  const first = buildBuilding(state, "p1", "north", "hospital", 0);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  const second = buildBuilding(first.state, "p1", "north", "hospital", 0);
  assert.deepEqual(second, { ok: false, error: "HOSPITAL_ALREADY_EXISTS" });
});

test("enemy cannot build in a province they do not own", () => {
  const result = buildBuilding(makeState(), "p1", "south", "gold_mine", 0);
  assert.deepEqual(result, { ok: false, error: "NOT_PROVINCE_OWNER" });
});

test("province building capacity is eight", () => {
  let state: EconomyState = {
    ...makeState(),
    players: { p1: { id: "p1", gold: 50000 }, p2: { id: "p2", gold: 1500 } }
  };
  for (let i = 0; i < 8; i++) {
    const result = buildBuilding(state, "p1", "north", "barracks", i);
    assert.equal(result.ok, true);
    if (result.ok) state = result.state;
  }
  const ninth = buildBuilding(state, "p1", "north", "barracks", 9);
  assert.deepEqual(ninth, { ok: false, error: "PROVINCE_SLOTS_FULL" });
});


test("damaged buildings can be fully repaired for exactly 1000 gold",()=>{
  const base=makeState();
  const built=buildBuilding({...base,players:{...base.players,p1:{id:"p1",gold:3000}}},"p1","north","barracks",0);
  assert.equal(built.ok,true);if(!built.ok)return;
  const buildingId=built.state.provinces.north.buildings[0].id;
  const damaged={...built.state,players:{...built.state.players,p1:{id:"p1",gold:1500}},provinces:{...built.state.provinces,north:{...built.state.provinces.north,buildings:[{...built.state.provinces.north.buildings[0],hp:35}]}}};
  const repaired=repairBuilding(damaged,"p1","north",buildingId);
  assert.equal(repaired.ok,true);if(!repaired.ok)return;
  assert.equal(repaired.state.players.p1.gold,500);
  assert.equal(repaired.state.provinces.north.buildings[0].hp,100);
  assert.equal(repairBuilding(repaired.state,"p1","north",buildingId).ok,false);
});

test("demolishing an owned building removes it and refunds exactly 500 gold",()=>{
  const base={...makeState(),players:{p1:{id:"p1",gold:3000},p2:{id:"p2",gold:1500}}};
  const built=buildBuilding(base,"p1","north","barracks",0);
  assert.equal(built.ok,true);if(!built.ok)return;
  const buildingId=built.state.provinces.north.buildings[0].id;
  const demolished=demolishBuilding(built.state,"p1","north",buildingId);
  assert.equal(demolished.ok,true);if(!demolished.ok)return;
  assert.equal(demolished.state.players.p1.gold,1500);
  assert.equal(demolished.state.provinces.north.buildings.length,0);
  assert.deepEqual(demolishBuilding(built.state,"p2","north",buildingId),{ok:false,error:"NOT_PROVINCE_OWNER"});
});
