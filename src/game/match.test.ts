import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, buildForPlayer, upgradeForPlayer, recruitUnit, moveUnit, processGameTick, mergeUnits, splitUnit, publicMatch, retreatUnit, scoutProvince, renameBattalion } from "./match";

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
  const units=Object.values(m.units).filter(u=>u.ownerId==="p1");
  for(const unit of units){const move=moveUnit(m,"p1",unit.id,"anbar",1000);assert.equal(move.ok,true);if(move.ok)m=move.state;}
  assert.equal(m.battles.anbar,undefined);
  const arrival=processGameTick(m,7000);assert.equal(arrival.ok,true);if(!arrival.ok)return;m=arrival.state;
  assert.ok(m.battles.anbar);
  for(const t of [12000,17000,22000]){const tick=processGameTick(m,t);assert.equal(tick.ok,true);if(tick.ok)m=tick.state;}
  assert.equal(m.economy.provinces.anbar.ownerId,"p1");
  assert.equal(m.battles.anbar,undefined);
});

test("hospital heals friendly units by its level percentage every 30 seconds",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",7000);
  const b=buildForPlayer(m,"p1","damascus","barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  const h=buildForPlayer(m,"p1","damascus","hospital",0);assert.equal(h.ok,true);if(!h.ok)return;m=h.state;
  const r=recruitUnit(m,"p1","damascus","soldier",0);assert.equal(r.ok,true);if(!r.ok)return;m=r.state;
  const unit=Object.values(m.units)[0];unit.hp=5;unit.components[0].hp=5;
  const tick=processGameTick(m,30000);assert.equal(tick.ok,true);if(!tick.ok)return;
  assert.equal(tick.state.units[unit.id].hp,6.5);
});
test("same-type battalions merge and split without losing total strength",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",7000);
  const b=buildForPlayer(m,"p1","damascus","barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  for(let i=0;i<2;i++){const r=recruitUnit(m,"p1","damascus","soldier",0);assert.equal(r.ok,true);if(r.ok)m=r.state;}
  const ids=Object.values(m.units).map(u=>u.id);
  const merged=mergeUnits(m,"p1",ids,1000);assert.equal(merged.ok,true);if(!merged.ok)return;
  const battalion=Object.values(merged.state.units)[0];assert.equal(battalion.count,2);assert.equal(battalion.maxHp,30);assert.equal(battalion.damage,6);
  const split=splitUnit(merged.state,"p1",battalion.id,2000);assert.equal(split.ok,true);if(!split.ok)return;
  assert.equal(Object.keys(split.state.units).length,2);
  assert.equal(Object.values(split.state.units).reduce((n,u)=>n+u.maxHp,0),30);
  assert.equal(Object.values(split.state.units).reduce((n,u)=>n+u.damage,0),6);
});

test("enemy units and buildings remain hidden until a battle reveals contact",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p2",5000);
  const built=buildForPlayer(m,"p2","anbar","barracks",0);assert.equal(built.ok,true);if(!built.ok)return;m=built.state;
  m.units.enemy={id:"enemy",ownerId:"p2",provinceId:"anbar",type:"soldier",level:1,count:1,hp:15,maxHp:15,damage:3,components:[{type:"soldier",level:1,hp:15,maxHp:15,damage:3}],createdAt:0};
  let view=publicMatch(m,"p1");
  assert.equal(view.units.length,0);
  assert.equal(view.provinces.find(p=>p.id==="anbar")?.intelKnown,false);
  assert.equal(view.provinces.find(p=>p.id==="anbar")?.buildings.length,0);
  m.battles.anbar={provinceId:"anbar",attackerId:"p1",defenderId:"p2",startedAt:0,round:0};
  view=publicMatch(m,"p1");
  assert.equal(view.units.length,1);
});

test("splitting a mixed-level battalion restores each member's own stats and health",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",8000);
  const b=buildForPlayer(m,"p1","damascus","barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  const first=recruitUnit(m,"p1","damascus","soldier",0);assert.equal(first.ok,true);if(!first.ok)return;m=first.state;
  const barracks=m.economy.provinces.damascus.buildings.find(x=>x.type==="barracks")!;
  const up=upgradeForPlayer(m,"p1","damascus",barracks.id,1000);assert.equal(up.ok,true);if(!up.ok)return;m=up.state;
  const second=recruitUnit(m,"p1","damascus","soldier",2000);assert.equal(second.ok,true);if(!second.ok)return;m=second.state;
  const members=Object.values(m.units);members[0].hp=10;members[0].components[0].hp=10;
  const merged=mergeUnits(m,"p1",members.map(x=>x.id),3000);assert.equal(merged.ok,true);if(!merged.ok)return;
  const battalion=Object.values(merged.state.units)[0];assert.equal(battalion.hp,35);assert.equal(battalion.maxHp,40);assert.equal(battalion.damage,11);
  const split=splitUnit(merged.state,"p1",battalion.id,4000);assert.equal(split.ok,true);if(!split.ok)return;
  const restored=Object.values(split.state.units).sort((a,b)=>a.level-b.level);
  assert.deepEqual(restored.map(u=>u.level),[1,2]);
  assert.deepEqual(restored.map(u=>u.hp),[10,25]);
  assert.deepEqual(restored.map(u=>u.maxHp),[15,25]);
  assert.deepEqual(restored.map(u=>u.damage),[3,8]);
});

test("friendly reinforcements can enter a province already under attack",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",10000);m=wealthy(m,"p2",5000);
  for(const provinceId of ["deir_ezzor","homs"]){const b=buildForPlayer(m,"p1",provinceId,"barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;}
  const enemyBuilding=buildForPlayer(m,"p2","anbar","barracks",0);assert.equal(enemyBuilding.ok,true);if(!enemyBuilding.ok)return;m=enemyBuilding.state;
  for(const provinceId of ["deir_ezzor","homs"]){const u=recruitUnit(m,"p1",provinceId,"soldier",0);assert.equal(u.ok,true);if(u.ok)m=u.state;}
  const enemy=recruitUnit(m,"p2","anbar","soldier",0);assert.equal(enemy.ok,true);if(!enemy.ok)return;m=enemy.state;
  const attacker=Object.values(m.units).find(u=>u.ownerId==="p2")!;
  const attack=moveUnit(m,"p2",attacker.id,"deir_ezzor",1000);assert.equal(attack.ok,true);if(!attack.ok)return;m=attack.state;
  const attackArrival=processGameTick(m,7000);assert.equal(attackArrival.ok,true);if(!attackArrival.ok)return;m=attackArrival.state;
  const reinforcement=Object.values(m.units).find(u=>u.ownerId==="p1"&&u.provinceId==="homs")!;
  const move=moveUnit(m,"p1",reinforcement.id,"deir_ezzor",7500);assert.equal(move.ok,true);if(!move.ok)return;m=move.state;
  const arrival=processGameTick(m,13500);assert.equal(arrival.ok,true);if(!arrival.ok)return;m=arrival.state;
  assert.equal(Object.values(m.units).filter(u=>u.ownerId==="p1"&&u.provinceId==="deir_ezzor").length,2);
  assert.equal(m.battles.deir_ezzor?.defenderId,"p1");
});


test("attacking forces damage enemy buildings during active combat",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",10000);m=wealthy(m,"p2",10000);
  const own=buildForPlayer(m,"p1","deir_ezzor","barracks",0);assert.equal(own.ok,true);if(!own.ok)return;m=own.state;
  const enemy=buildForPlayer(m,"p2","anbar","barracks",0);assert.equal(enemy.ok,true);if(!enemy.ok)return;m=enemy.state;
  const a=recruitUnit(m,"p1","deir_ezzor","soldier",0);assert.equal(a.ok,true);if(!a.ok)return;m=a.state;
  const d=recruitUnit(m,"p2","anbar","soldier",0);assert.equal(d.ok,true);if(!d.ok)return;m=d.state;
  const attacker=Object.values(m.units).find(u=>u.ownerId==="p1")!;
  const move=moveUnit(m,"p1",attacker.id,"anbar",1000);assert.equal(move.ok,true);if(!move.ok)return;m=move.state;
  const arrived=processGameTick(m,7000);assert.equal(arrived.ok,true);if(!arrived.ok)return;m=arrived.state;
  const round=processGameTick(m,12000);assert.equal(round.ok,true);if(!round.ok)return;m=round.state;
  assert.equal(m.economy.provinces.anbar.buildings[0].hp,99);
});

test("scout reveals enemy province buildings and units within two-province range",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",8000);m=wealthy(m,"p2",5000);
  const barracks=buildForPlayer(m,"p1","raqqa","barracks",0);assert.equal(barracks.ok,true);if(!barracks.ok)return;m=barracks.state;
  const enemyBarracks=buildForPlayer(m,"p2","anbar","barracks",0);assert.equal(enemyBarracks.ok,true);if(!enemyBarracks.ok)return;m=enemyBarracks.state;
  const enemy=recruitUnit(m,"p2","anbar","soldier",0);assert.equal(enemy.ok,true);if(!enemy.ok)return;m=enemy.state;
  const scout=recruitUnit(m,"p1","raqqa","scout",0);assert.equal(scout.ok,true);if(!scout.ok)return;m=scout.state;
  const scoutUnit=Object.values(m.units).find(u=>u.type==="scout")!;
  assert.equal(publicMatch(m,"p1").provinces.find(p=>p.id==="anbar")?.intelKnown,false);
  const result=scoutProvince(m,"p1",scoutUnit.id,"anbar");assert.equal(result.ok,true);if(!result.ok)return;
  const view=publicMatch(result.state,"p1");
  assert.equal(view.provinces.find(p=>p.id==="anbar")?.intelKnown,true);
  assert.equal(view.provinces.find(p=>p.id==="anbar")?.buildings.length,1);
  assert.equal(view.units.some(u=>u.ownerId==="p2"&&u.provinceId==="anbar"),true);
});

test("main arms factory unlocks tanks and artillery but not without the factory",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",20000);
  const denied=recruitUnit(m,"p1","damascus","tank",0);assert.equal(denied.ok,false);if(!denied.ok)assert.equal(denied.error,"NEED_MAIN_ARMS_FACTORY");
  const factory=buildForPlayer(m,"p1","damascus","main_arms_factory",0);assert.equal(factory.ok,true);if(!factory.ok)return;m=factory.state;
  const tank=recruitUnit(m,"p1","damascus","tank",1000);assert.equal(tank.ok,true);if(!tank.ok)return;m=tank.state;
  const artillery=recruitUnit(m,"p1","damascus","artillery",2000);assert.equal(artillery.ok,true);if(!artillery.ok)return;m=artillery.state;
  assert.deepEqual(Object.values(m.units).map(u=>u.type).sort(),["artillery","tank"]);
  assert.equal(Object.values(m.units).find(u=>u.type==="tank")?.hp,90);
});

test("attacking player cannot use the defender retreat command",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m.units.attacker={id:"attacker",ownerId:"p1",provinceId:"anbar",type:"soldier",level:1,count:1,hp:15,maxHp:15,damage:3,components:[{type:"soldier",level:1,hp:15,maxHp:15,damage:3}],createdAt:0};
  m.battles.anbar={provinceId:"anbar",attackerId:"p1",defenderId:"p2",startedAt:0,round:0};
  const result=retreatUnit(m,"p1","attacker","damascus",1000);
  assert.equal(result.ok,false);if(!result.ok)assert.equal(result.error,"ONLY_DEFENDER_CAN_RETREAT");
});

test("retreat reduces health, locks the unit for five seconds and applies temporary damage penalty",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",5000);
  const barracks=buildForPlayer(m,"p1","deir_ezzor","barracks",0);assert.equal(barracks.ok,true);if(!barracks.ok)return;m=barracks.state;
  const recruited=recruitUnit(m,"p1","deir_ezzor","soldier",0);assert.equal(recruited.ok,true);if(!recruited.ok)return;m=recruited.state;
  const unit=Object.values(m.units)[0];
  m.units.enemy={id:"enemy",ownerId:"p2",provinceId:"deir_ezzor",type:"soldier",level:1,count:1,hp:15,maxHp:15,damage:3,components:[{type:"soldier",level:1,hp:15,maxHp:15,damage:3}],createdAt:0};
  m.battles.deir_ezzor={provinceId:"deir_ezzor",attackerId:"p2",defenderId:"p1",startedAt:0,round:0};
  const result=retreatUnit(m,"p1",unit.id,"damascus",1000);assert.equal(result.ok,true);if(!result.ok)return;
  assert.equal(result.state.units[unit.id].hp,10.5);
  assert.equal(result.state.units[unit.id].retreat?.endsAt,6000);
  assert.equal(result.state.units[unit.id].damagePenaltyUntil,61000);
  const tick=processGameTick(result.state,6000);assert.equal(tick.ok,true);if(!tick.ok)return;
  assert.equal(tick.state.units[unit.id].provinceId,"damascus");
  assert.equal(tick.state.units[unit.id].retreat,undefined);
});


test("main arms factory upgrades unlock stronger tanks and artillery",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",30000);
  const factory=buildForPlayer(m,"p1","damascus","main_arms_factory",0);assert.equal(factory.ok,true);if(!factory.ok)return;m=factory.state;
  const building=m.economy.provinces.damascus.buildings.find(b=>b.type==="main_arms_factory")!;
  const upgrade=upgradeForPlayer(m,"p1","damascus",building.id,1000);assert.equal(upgrade.ok,true);if(!upgrade.ok)return;m=upgrade.state;
  const tank=recruitUnit(m,"p1","damascus","tank",2000);assert.equal(tank.ok,true);if(!tank.ok)return;m=tank.state;
  const unit=Object.values(m.units)[0];assert.equal(unit.level,2);assert.equal(unit.maxHp,115);assert.equal(unit.damage,34);
});

test("weather is public, changes over time and restricts aircraft in severe storms",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",30000);
  assert.equal(publicMatch(m,"p1").weather,"sunny");
  m.weather="storm";m.nextWeatherChangeAt=999999;
  const view=publicMatch(m,"p1");assert.equal(view.weather,"storm");
  const b=buildForPlayer(m,"p1","damascus","war_airfield",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  const landing=buildForPlayer(m,"p1","homs","war_airfield",0);assert.equal(landing.ok,true);if(!landing.ok)return;m=landing.state;
  const air=recruitUnit(m,"p1","damascus","fighter",0);assert.equal(air.ok,true);if(!air.ok)return;m=air.state;
  const moved=moveUnit(m,"p1",Object.values(m.units)[0].id,"homs",1000);
  assert.equal(moved.ok,false);if(!moved.ok)assert.equal(moved.error,"AIRCRAFT_GROUNDED_BY_STORM");
});

test("weather changes automatically after its three-minute interval",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  const tick=processGameTick(m,180000);assert.equal(tick.ok,true);if(!tick.ok)return;
  assert.notEqual(tick.state.weather,"sunny");
  assert.equal(tick.state.nextWeatherChangeAt,360000);
});


test("factory upgrades unlock stronger new tank levels",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",30000);
  const built=buildForPlayer(m,"p1","damascus","main_arms_factory",0);assert.equal(built.ok,true);if(!built.ok)return;m=built.state;
  const factory=m.economy.provinces.damascus.buildings.find(b=>b.type==="main_arms_factory")!;
  const first=recruitUnit(m,"p1","damascus","tank",1000);assert.equal(first.ok,true);if(!first.ok)return;m=first.state;
  const upgrade=upgradeForPlayer(m,"p1","damascus",factory.id,2000);assert.equal(upgrade.ok,true);if(!upgrade.ok)return;m=upgrade.state;
  const second=recruitUnit(m,"p1","damascus","tank",3000);assert.equal(second.ok,true);if(!second.ok)return;m=second.state;
  const tanks=Object.values(m.units).filter(u=>u.type==="tank").sort((a,b)=>a.level-b.level);
  assert.deepEqual(tanks.map(u=>u.level),[1,2]);assert.deepEqual(tanks.map(u=>u.damage),[24,34]);
});

test("severe storms ground aircraft and weather changes on schedule",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m.weather="storm";m.nextWeatherChangeAt=180000;m=wealthy(m,"p1",18000);
  const airfield=buildForPlayer(m,"p1","damascus","war_airfield",0);assert.equal(airfield.ok,true);if(!airfield.ok)return;m=airfield.state;
  const destinationAirfield=buildForPlayer(m,"p1","homs","war_airfield",0);assert.equal(destinationAirfield.ok,true);if(!destinationAirfield.ok)return;m=destinationAirfield.state;
  const fighter=recruitUnit(m,"p1","damascus","fighter",0);assert.equal(fighter.ok,true);if(!fighter.ok)return;m=fighter.state;
  const aircraft=Object.values(m.units)[0];
  const move=moveUnit(m,"p1",aircraft.id,"homs",1000);assert.equal(move.ok,false);if(!move.ok)assert.equal(move.error,"AIRCRAFT_GROUNDED_BY_STORM");
  const tick=processGameTick(m,180000);assert.equal(tick.ok,true);if(!tick.ok)return;
  assert.notEqual(tick.state.weather,"storm");
});


test("unit classes have distinct combat matchups: tanks beat infantry and fighters counter aircraft",()=>{
  const base=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  const make=(id:string,ownerId:string,type:any,damage:number)=>({id,ownerId,provinceId:"anbar",type,level:1 as const,count:1,hp:100,maxHp:100,damage,components:[{type,level:1 as const,hp:100,maxHp:100,damage}],createdAt:0});
  const tank=make("tank","p1","tank",24);
  const infantry=make("infantry","p2","soldier",3);
  const fighter=make("fighter","p1","fighter",30);
  const helicopter=make("helicopter","p2","helicopter",30);
  const tankMatch={...base,units:{tank,infantry},battles:{anbar:{provinceId:"anbar",attackerId:"p1",defenderId:"p2",startedAt:0,round:0}}};
  const airMatch={...base,units:{fighter,helicopter},battles:{anbar:{provinceId:"anbar",attackerId:"p1",defenderId:"p2",startedAt:0,round:0}}};
  const tankTick=processGameTick(tankMatch,5000);assert.equal(tankTick.ok,true);if(!tankTick.ok)return;
  const airTick=processGameTick(airMatch,5000);assert.equal(airTick.ok,true);if(!airTick.ok)return;
  assert.ok(tankTick.state.units.infantry.hp<100-24);
  assert.ok(airTick.state.units.helicopter.hp<100-30);
});


test("battalion names can be set by their owner and reject invalid lengths",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);
  m=wealthy(m,"p1",5000);
  const b=buildForPlayer(m,"p1","damascus","barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  const r=recruitUnit(m,"p1","damascus","soldier",0);assert.equal(r.ok,true);if(!r.ok)return;m=r.state;
  const unit=Object.values(m.units)[0];
  const renamed=renameBattalion(m,"p1",unit.id,"حرس العاصمة");assert.equal(renamed.ok,true);if(renamed.ok)assert.equal(renamed.state.units[unit.id].name,"حرس العاصمة");
  const invalid=renameBattalion(m,"p1",unit.id,"x");assert.equal(invalid.ok,false);
});


test("movement takes time based on unit class and resolves capture only on arrival",()=>{
  let m=createMatch({id:"p1",name:"الأول"},{id:"p2",name:"الثاني"},0);m=wealthy(m,"p1",5000);
  const b=buildForPlayer(m,"p1","deir_ezzor","barracks",0);assert.equal(b.ok,true);if(!b.ok)return;m=b.state;
  const r=recruitUnit(m,"p1","deir_ezzor","soldier",0);assert.equal(r.ok,true);if(!r.ok)return;m=r.state;
  const unit=Object.values(m.units)[0];const move=moveUnit(m,"p1",unit.id,"anbar",1000);assert.equal(move.ok,true);if(!move.ok)return;m=move.state;
  assert.equal(m.units[unit.id].provinceId,"deir_ezzor");assert.equal(m.units[unit.id].moving?.arrivesAt,7000);
  const early=processGameTick(m,6999);assert.equal(early.ok,true);if(!early.ok)return;assert.equal(early.state.economy.provinces.anbar.ownerId,"p2");
  const arrival=processGameTick(early.state,7000);assert.equal(arrival.ok,true);if(!arrival.ok)return;assert.equal(arrival.state.units[unit.id].provinceId,"anbar");assert.equal(arrival.state.units[unit.id].moving,undefined);assert.equal(arrival.state.economy.provinces.anbar.ownerId,"p1");
});
