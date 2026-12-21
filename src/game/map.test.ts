import test from "node:test";
import assert from "node:assert/strict";
import { PROVINCES, PROVINCE_BY_ID, validateProvinceGraph } from "./map";

test("map contains the 14 Syrian and 18 Iraqi governorates",()=>{
  assert.equal(PROVINCES.length,32);
  assert.equal(PROVINCES.filter(p=>p.country==="SY").length,14);
  assert.equal(PROVINCES.filter(p=>p.country==="IQ").length,18);
});
test("every movement edge exists in both directions",()=>{
  assert.equal(validateProvinceGraph(),true);
  for(const p of PROVINCES)for(const n of p.neighbors)assert.ok(PROVINCE_BY_ID[n].neighbors.includes(p.id));
});
