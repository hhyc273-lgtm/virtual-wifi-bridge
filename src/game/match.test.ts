import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, buildForPlayer, recruitUnit, moveUnit, processGameTick } from "./match";

function wealthy(state:any,playerId:string,gold:number){
  return {...state,economy:{...state.economy,players:{...state.economy.players,[playerId]:{...state.economy.players[playerId],gold}}}};
}
test("match assigns Syria and Iraq and initializes all governorates",()=>{
  const m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},1000);
  assert.equal(m.players.p1.country,"SY");assert.equal(m.players.p2.country,"IQ");
  assert.equal(Object.keys(m.economy.provinces).length,32);
  assert.equal(m.economy.players.p1.gold,1500);
});
test("barracks recruitment creates the agreed soldier stats",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",5000);
  const built=buildForPlayer(m,"p1","damascus","barracks",0);assert.equal(built.ok,true);if(!built.ok)return;
  const recruited=recruitUnit(built.state,"p1","damascus","soldier",1000);assert.equal(recruited.ok,true);if(!recruited.ok)return;
  const unit=Object.values(recruited.state.units)[0];
  assert.equal(unit.maxHp,15);assert.equal(unit.damage,3);assert.equal(recruited.state.economy.players.p1.gold,2000);
});
test("attacking an occupied adjacent governorate starts timed combat and captures it when defenders fall",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",10000);m=wealthy(m,"p2",5000);
  const b1=buildForPlayer(m,"p1","deir_ezzor","barracks",0);assert.equal(b1.ok,true);if(!b1.ok)return;m=b1.state;
  const b2=buildForPlayer(m,"p2","anbar","barracks",0);assert.equal(b2.ok,true);if(!b2.ok)return;m=b2.state;
  for(let i=0;i<2;i++){const r=recruitUnit(m,"p1","deir_ezzor","soldier",0);assert.equal(r.ok,true);if(r.ok)m=r.state;}
  const d=recruitUnit(m,"p2","anbar","soldier",0);assert.equal(d.ok,true);if(!d.ok)return;m=d.state;
  const unit=Object.values(m.units).find(u=>u.ownerId==="p1")!;
  const move=moveUnit(m,"p1",unit.id,"anbar",1000);assert.equal(move.ok,true);if(!move.ok)return;m=move.state;
  assert.ok(m.battles.anbar);
  for(const t of [6000,11000,16000]){const tick=processGameTick(m,t);assert.equal(tick.ok,true);if(tick.ok)m=tick.state;}
  assert.equal(m.economy.provinces.anbar.ownerId,"p1");
  assert.equal(m.battles.anbar,undefined);
});
