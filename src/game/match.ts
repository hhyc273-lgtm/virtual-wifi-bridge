import { buildBuilding, createEconomy, processGoldProduction, upgradeBuilding, repairBuilding, demolishBuilding, type BuildingType, type EconomyState } from "./economy";
import { PROVINCES, PROVINCE_BY_ID, CAPITAL_PROVINCE, type Country } from "./map";

export type UnitType = "soldier" | "scout" | "tank" | "artillery" | "fighter" | "helicopter";
export interface UnitComponent { type:UnitType; level:1|2|3; hp:number; maxHp:number; damage:number; }
export interface MilitaryUnit {
  id: string; ownerId: string; provinceId: string; type: UnitType; name?:string;
  level: 1 | 2 | 3; count:number; hp: number; maxHp: number; damage: number; components:UnitComponent[]; createdAt: number; retreat?:{destinationProvinceId:string;endsAt:number}; damagePenaltyUntil?:number; moving?:{destinationProvinceId:string;arrivesAt:number};
}
export interface Battle {
  provinceId: string; attackerId: string; defenderId: string;
  startedAt: number; round: number;
}
export type WeatherType = "sunny" | "rain" | "dust" | "fog" | "storm";
export const WEATHER_LABELS:Record<WeatherType,string>={sunny:"مشمس",rain:"أمطار",dust:"غبار",fog:"ضباب",storm:"عاصفة شديدة"};
const WEATHER_TYPES:WeatherType[]=["sunny","rain","dust","fog","storm"];
const WEATHER_INTERVAL=180000;
export interface MatchState {
  players: Record<string,{id:string;name:string;country:Country}>;
  economy: EconomyState;
  units: Record<string,MilitaryUnit>;
  battles: Record<string,Battle>;
  startedAt: number;
  winnerId: string | null;
  lastTickAt: number;
  scoutedProvinces: Record<string,string[]>;
  weather: WeatherType;
  nextWeatherChangeAt: number;
}
export type GameActionResult = {ok:true;state:MatchState;message?:string}|{ok:false;error:string};

const unitStats = (type:UnitType, level:number) => {
  if(type==="soldier") return [{cost:1000,hp:15,damage:3},{cost:1500,hp:25,damage:8},{cost:2500,hp:35,damage:15}][level-1];
  if(type==="scout") return [{cost:1200,hp:12,damage:1}][level-1];
  if(type==="tank") return [{cost:4000,hp:90,damage:24},{cost:5000,hp:115,damage:34},{cost:6500,hp:145,damage:48}][level-1];
  if(type==="artillery") return [{cost:3500,hp:35,damage:42},{cost:4500,hp:45,damage:58},{cost:6000,hp:60,damage:75}][level-1];
  if(type==="fighter") return [{cost:3000,hp:50,damage:30},{cost:4000,hp:65,damage:36},{cost:5000,hp:75,damage:45}][level-1];
  return [{cost:4500,hp:100,damage:30},{cost:5000,hp:120,damage:45}][level-1];
};
const clone = (s:MatchState):MatchState => ({
  ...s, players:Object.fromEntries(Object.entries(s.players).map(([k,v])=>[k,{...v}])),
  economy:{players:Object.fromEntries(Object.entries(s.economy.players).map(([k,v])=>[k,{...v}])),provinces:Object.fromEntries(Object.entries(s.economy.provinces).map(([k,v])=>[k,{...v,buildings:v.buildings.map(b=>({...b,maxHp:b.maxHp??100,hp:b.hp??b.maxHp??100}))}]))},
  units:Object.fromEntries(Object.entries(s.units).map(([k,v])=>[k,{...v,components:(v.components??Array.from({length:Math.max(1,v.count??1)},()=>({type:v.type,level:v.level,hp:v.hp/Math.max(1,v.count??1),maxHp:v.maxHp/Math.max(1,v.count??1),damage:v.damage/Math.max(1,v.count??1)}))).map(component=>({...component}))}])),
  battles:Object.fromEntries(Object.entries(s.battles).map(([k,v])=>[k,{...v}])), scoutedProvinces:Object.fromEntries(Object.entries(s.scoutedProvinces??{}).map(([k,v])=>[k,[...v]])), weather:s.weather??"sunny", nextWeatherChangeAt:s.nextWeatherChangeAt??s.lastTickAt+WEATHER_INTERVAL
});
export function createMatch(playerA:{id:string;name:string},playerB:{id:string;name:string},now:number):MatchState {
  const players:MatchState["players"] = {
    [playerA.id]:{...playerA,country:"SY"},[playerB.id]:{...playerB,country:"IQ"}
  };
  const owners:Record<string,string>={};
  for(const p of PROVINCES) owners[p.id]=players[Object.keys(players).find(id=>players[id].country===p.country)!].id;
  return {players,economy:createEconomy([playerA.id,playerB.id],owners),units:{},battles:{},scoutedProvinces:{[playerA.id]:[],[playerB.id]:[]},weather:"sunny",nextWeatherChangeAt:now+WEATHER_INTERVAL,startedAt:now,winnerId:null,lastTickAt:now};
}
export function buildForPlayer(state:MatchState,playerId:string,provinceId:string,type:BuildingType,now:number):GameActionResult {
  const r=buildBuilding(state.economy,playerId,provinceId,type,now);
  if(!r.ok) return {ok:false,error:r.error};
  const next=clone(state); next.economy=r.state; return {ok:true,state:next};
}
export function upgradeForPlayer(state:MatchState,playerId:string,provinceId:string,buildingId:string,now:number):GameActionResult {
  const r=upgradeBuilding(state.economy,playerId,provinceId,buildingId,now);
  if(!r.ok) return {ok:false,error:r.error};
  const next=clone(state); next.economy=r.state; return {ok:true,state:next};
}
export function repairForPlayer(state:MatchState,playerId:string,provinceId:string,buildingId:string):GameActionResult {
  const result=repairBuilding(state.economy,playerId,provinceId,buildingId);
  if(!result.ok)return {ok:false,error:result.error};
  const next=clone(state);next.economy=result.state;
  return {ok:true,state:next,message:"تم إصلاح المبنى بالكامل مقابل 1000 عملة."};
}
export function demolishForPlayer(state:MatchState,playerId:string,provinceId:string,buildingId:string):GameActionResult {
  const result=demolishBuilding(state.economy,playerId,provinceId,buildingId);
  if(!result.ok)return {ok:false,error:result.error};
  const next=clone(state);next.economy=result.state;
  return {ok:true,state:next,message:"تم هدم المبنى وإضافة 500 عملة إلى رصيدك."};
}
export function recruitUnit(state:MatchState,playerId:string,provinceId:string,type:UnitType,now:number,requestedLevel?:number):GameActionResult {
  if(!["soldier","scout","tank","artillery","fighter","helicopter"].includes(type))return {ok:false,error:"UNKNOWN_UNIT_TYPE"};
  const province=state.economy.provinces[provinceId];
  if(!province) return {ok:false,error:"PROVINCE_NOT_FOUND"};
  if(province.ownerId!==playerId) return {ok:false,error:"NOT_PROVINCE_OWNER"};
  const buildingType=type==="soldier"||type==="scout"?"barracks":type==="tank"||type==="artillery"?"main_arms_factory":"war_airfield";
  const facility=province.buildings.find(b=>b.type===buildingType);
  if(!facility) return {ok:false,error:buildingType==="barracks"?"NEED_BARRACKS":buildingType==="main_arms_factory"?"NEED_MAIN_ARMS_FACTORY":"NEED_AIRFIELD"};
  let level=facility.level;
  if(type==="helicopter") {
    if(facility.level<3) return {ok:false,error:"HELICOPTER_REQUIRES_AIRFIELD_LEVEL_3"};
    level=requestedLevel===2?2:1;
  }
  if(type==="scout")level=1;
  const stats=unitStats(type,level);
  if(!stats) return {ok:false,error:"INVALID_UNIT_LEVEL"};
  if(type!=="helicopter" && requestedLevel!==undefined && requestedLevel!==facility.level) return {ok:false,error:"UNIT_LEVEL_MATCHES_FACILITY"};
  const next=clone(state);
  if(next.economy.players[playerId].gold<stats.cost) return {ok:false,error:"INSUFFICIENT_GOLD"};
  next.economy.players[playerId].gold-=stats.cost;
  const id=crypto.randomUUID();
  next.units[id]={id,ownerId:playerId,provinceId,type,level:level as 1|2|3,count:1,hp:stats.hp,maxHp:stats.hp,damage:stats.damage,components:[{type,level:level as 1|2|3,hp:stats.hp,maxHp:stats.hp,damage:stats.damage}],createdAt:now};
  return {ok:true,state:next};
}
export function mergeUnits(state:MatchState,playerId:string,unitIds:string[],now:number):GameActionResult {
  if(unitIds.length<2||new Set(unitIds).size!==unitIds.length)return {ok:false,error:"SELECT_AT_LEAST_TWO_UNITS"};
  if(unitIds.length>100)return {ok:false,error:"TOO_MANY_UNITS_TO_MERGE"};
  const selected:MilitaryUnit[]=[];
  for(const id of unitIds){const unit=state.units[id];if(!unit)return {ok:false,error:"UNIT_NOT_FOUND"};selected.push(unit);}
  const first=selected[0];
  if(selected.some(u=>u.ownerId!==playerId))return {ok:false,error:"NOT_UNIT_OWNER"};
  if(selected.some(u=>u.type!==first.type||u.provinceId!==first.provinceId))return {ok:false,error:"UNITS_MUST_MATCH_TYPE_AND_PROVINCE"};
  if(state.battles[first.provinceId])return {ok:false,error:"UNIT_IN_BATTLE"};
  const next=clone(state);
  const mergedId=crypto.randomUUID();
  const count=selected.reduce((n,u)=>n+u.count,0);
  const components=selected.flatMap(u=>u.components.map(component=>({...component})));
  next.units[mergedId]={id:mergedId,ownerId:playerId,provinceId:first.provinceId,type:first.type,level:Math.max(...components.map(component=>component.level)) as 1|2|3,count:components.length,hp:components.reduce((n,u)=>n+u.hp,0),maxHp:components.reduce((n,u)=>n+u.maxHp,0),damage:components.reduce((n,u)=>n+u.damage,0),components,createdAt:now};
  for(const id of unitIds)delete next.units[id];
  return {ok:true,state:next,message:"تم دمج الوحدات المتوافقة في كتيبة واحدة."};
}
export function splitUnit(state:MatchState,playerId:string,unitId:string,now:number):GameActionResult {
  const unit=state.units[unitId];
  if(!unit)return {ok:false,error:"UNIT_NOT_FOUND"};
  if(unit.ownerId!==playerId)return {ok:false,error:"NOT_UNIT_OWNER"};
  if(unit.count<2)return {ok:false,error:"BATTALION_TOO_SMALL_TO_SPLIT"};
  if(state.battles[unit.provinceId])return {ok:false,error:"UNIT_IN_BATTLE"};
  const next=clone(state),source=next.units[unitId];
  const splitAt=Math.floor(source.components.length/2);
  const firstComponents=source.components.slice(0,splitAt),secondComponents=source.components.slice(splitAt);
  const summarize=(components:UnitComponent[])=>({components,count:components.length,level:Math.max(...components.map(c=>c.level)) as 1|2|3,hp:components.reduce((n,c)=>n+c.hp,0),maxHp:components.reduce((n,c)=>n+c.maxHp,0),damage:components.reduce((n,c)=>n+c.damage,0)});
  const first=summarize(firstComponents),second=summarize(secondComponents),newId=crypto.randomUUID();
  Object.assign(source,first);
  next.units[newId]={...source,id:newId,...second,createdAt:now};
  return {ok:true,state:next,message:"تم تقسيم الكتيبة إلى وحدتين."};
}
export function renameBattalion(state:MatchState,playerId:string,unitId:string,name:string):GameActionResult {
  const unit=state.units[unitId];
  if(!unit)return {ok:false,error:"UNIT_NOT_FOUND"};
  if(unit.ownerId!==playerId)return {ok:false,error:"NOT_UNIT_OWNER"};
  const clean=name.trim().replace(/\\s+/g," ");
  if(clean.length<2||clean.length>24)return {ok:false,error:"INVALID_BATTALION_NAME"};
  const next=clone(state);next.units[unitId].name=clean;
  return {ok:true,state:next,message:"تم تحديث اسم الكتيبة."};
}
export function moveUnit(state:MatchState,playerId:string,unitId:string,targetProvinceId:string,now:number):GameActionResult {
  const unit=state.units[unitId], target=state.economy.provinces[targetProvinceId];
  if(!unit) return {ok:false,error:"UNIT_NOT_FOUND"};
  if(unit.ownerId!==playerId) return {ok:false,error:"NOT_UNIT_OWNER"};
  if(!target) return {ok:false,error:"PROVINCE_NOT_FOUND"};
  if(state.battles[unit.provinceId] || unit.retreat || unit.moving) return {ok:false,error:"UNIT_IN_BATTLE"};
  if(!PROVINCE_BY_ID[unit.provinceId].neighbors.includes(targetProvinceId)) return {ok:false,error:"PROVINCES_NOT_CONNECTED"};
  if(["fighter","helicopter"].includes(unit.type) && !target.buildings.some(b=>b.type==="war_airfield")) return {ok:false,error:"AIRCRAFT_REQUIRES_DESTINATION_AIRFIELD"};
  if(["fighter","helicopter"].includes(unit.type)&&state.weather==="storm")return {ok:false,error:"AIRCRAFT_GROUNDED_BY_STORM"};
  const next=clone(state); const moving=next.units[unitId];
  const travelMs:Record<UnitType,number>={soldier:6000,scout:5000,tank:10000,artillery:12000,fighter:4000,helicopter:5000};
  moving.moving={destinationProvinceId:targetProvinceId,arrivesAt:now+travelMs[moving.type]};
  return {ok:true,state:next,message:"بدأت حركة الوحدة؛ ستصل خلال "+Math.ceil(travelMs[moving.type]/1000)+" ثوانٍ."};
}
export function retreatUnit(state:MatchState,playerId:string,unitId:string,destinationProvinceId:string,now:number):GameActionResult {
  const unit=state.units[unitId],destination=state.economy.provinces[destinationProvinceId];
  if(!unit)return {ok:false,error:"UNIT_NOT_FOUND"};
  if(unit.ownerId!==playerId)return {ok:false,error:"NOT_UNIT_OWNER"};
  const battle=state.battles[unit.provinceId];
  if(!battle)return {ok:false,error:"UNIT_NOT_IN_BATTLE"};
  if(battle.defenderId!==playerId)return {ok:false,error:"ONLY_DEFENDER_CAN_RETREAT"};
  if(unit.retreat)return {ok:false,error:"UNIT_ALREADY_RETREATING"};
  if(!destination)return {ok:false,error:"PROVINCE_NOT_FOUND"};
  if(destination.ownerId!==playerId)return {ok:false,error:"RETREAT_DESTINATION_NOT_FRIENDLY"};
  if(destinationProvinceId===unit.provinceId)return {ok:false,error:"RETREAT_DESTINATION_MUST_DIFFER"};
  const next=clone(state),moving=next.units[unitId];
  for(const component of moving.components)component.hp=component.hp*0.7;
  moving.hp=moving.components.reduce((n,c)=>n+c.hp,0);
  moving.retreat={destinationProvinceId,endsAt:now+5000};
  moving.damagePenaltyUntil=now+60000;
  return {ok:true,state:next,message:"بدأ انسحاب الوحدة؛ ستبقى معرضة للنيران لمدة 5 ثوانٍ قبل وصولها."};
}
export function scoutProvince(state:MatchState,playerId:string,unitId:string,targetProvinceId:string):GameActionResult {
  const unit=state.units[unitId],target=state.economy.provinces[targetProvinceId];
  if(!unit)return {ok:false,error:"UNIT_NOT_FOUND"};
  if(unit.ownerId!==playerId)return {ok:false,error:"NOT_UNIT_OWNER"};
  if(unit.type!=="scout")return {ok:false,error:"SCOUT_UNIT_REQUIRED"};
  if(state.battles[unit.provinceId]||unit.retreat)return {ok:false,error:"UNIT_IN_BATTLE"};
  if(targetProvinceId===unit.provinceId)return {ok:false,error:"SCOUT_TARGET_OUT_OF_RANGE"};
  if(!target)return {ok:false,error:"PROVINCE_NOT_FOUND"};
  const origin=PROVINCE_BY_ID[unit.provinceId];
  const effectiveRange=state.weather==="fog"||state.weather==="dust"?1:2;
  const distanceTwo=origin.neighbors.includes(targetProvinceId)||origin.neighbors.some(id=>PROVINCE_BY_ID[id]?.neighbors.includes(targetProvinceId));
  const distanceOne=origin.neighbors.includes(targetProvinceId);
  if(!(effectiveRange===1?distanceOne:distanceTwo))return {ok:false,error:"SCOUT_TARGET_OUT_OF_RANGE"};
  const next=clone(state),known=next.scoutedProvinces[playerId]??[];
  if(!known.includes(targetProvinceId))known.push(targetProvinceId);
  next.scoutedProvinces[playerId]=known;
  return {ok:true,state:next,message:"اكتمل الاستطلاع؛ كُشفت معلومات المحافظة."};
}
function applyDamage(units:MilitaryUnit[],damage:number):MilitaryUnit[] {
  let remaining=damage;
  const components=units.flatMap(unit=>unit.components.map(component=>({unit,component}))).sort((a,b)=>a.component.hp-b.component.hp);
  for(const item of components){if(remaining<=0)break;const dealt=Math.min(item.component.hp,remaining);item.component.hp-=dealt;remaining-=dealt;}
  for(const unit of units){
    unit.components=unit.components.filter(component=>component.hp>0);
    unit.count=unit.components.length;
    unit.hp=unit.components.reduce((sum,component)=>sum+component.hp,0);
    unit.maxHp=unit.components.reduce((sum,component)=>sum+component.maxHp,0);
    unit.damage=unit.components.reduce((sum,component)=>sum+component.damage,0);
    if(unit.components.length)unit.level=Math.max(...unit.components.map(component=>component.level)) as 1|2|3;
  }
  return units.filter(unit=>unit.components.length>0);
}
function checkWinner(state:MatchState) {
  const owners=new Set(Object.values(state.economy.provinces).map(p=>p.ownerId));
  if(owners.size===1) state.winnerId=[...owners][0];
}
export function processGameTick(state:MatchState,now:number):GameActionResult {
  const prod=processGoldProduction(state.economy,now);
  if(!prod.ok) return {ok:false,error:prod.error};
  const next=clone(state); next.economy=prod.state; next.lastTickAt=now;
  if(now>=next.nextWeatherChangeAt){const periods=Math.floor((now-next.nextWeatherChangeAt)/WEATHER_INTERVAL)+1;let weather=next.weather;for(let i=0;i<periods;i++){const choices=WEATHER_TYPES.filter(item=>item!==weather);weather=choices[Math.floor(Math.random()*choices.length)];}next.weather=weather;next.nextWeatherChangeAt+=periods*WEATHER_INTERVAL;}
  // Hospitals treat every friendly damaged unit in their province on their own 30-second timer.
  for(const province of Object.values(next.economy.provinces)){
    for(const hospital of province.buildings.filter(b=>b.type==="hospital")){
      const intervals=Math.floor((now-hospital.lastHealAt)/30000);
      if(intervals<=0)continue;
      const percent=({1:0.10,2:0.12,3:0.15} as Record<number,number>)[hospital.level];
      const patients=Object.values(next.units).filter(u=>u.provinceId===province.id&&u.ownerId===province.ownerId&&u.hp<u.maxHp);
      for(let tick=0;tick<intervals;tick++)for(const unit of patients){for(const component of unit.components)component.hp=Math.min(component.maxHp,component.hp+component.maxHp*percent);unit.hp=unit.components.reduce((sum,component)=>sum+component.hp,0);}
      hospital.lastHealAt+=intervals*30000;
    }
  }
  // One simultaneous exchange every five seconds; hospital healing continues during combat.
  for(const [provinceId,battle] of Object.entries(next.battles)){
    if(now-(battle.startedAt+battle.round*5000)<5000)continue;
    const attackers=Object.values(next.units).filter(u=>u.provinceId===provinceId&&u.ownerId===battle.attackerId);
    const defenders=Object.values(next.units).filter(u=>u.provinceId===provinceId&&u.ownerId===battle.defenderId);
    if(!attackers.length){delete next.battles[provinceId];continue;}
    if(!defenders.length){next.economy.provinces[provinceId].ownerId=battle.attackerId;delete next.battles[provinceId];continue;}
    const weatherMultiplier=(unit:MilitaryUnit)=>{
      if(next.weather==="rain"&&unit.type==="artillery")return 0.75;
      if(next.weather==="fog"&&unit.type==="artillery")return 0.85;
      if(next.weather==="dust"&&(unit.type==="fighter"||unit.type==="helicopter"))return 0.8;
      if(next.weather==="storm"&&(unit.type==="fighter"||unit.type==="helicopter"))return 0.55;
      return 1;
    };
    const matchup=(attacker:UnitType,defender:UnitType):number=>{
      if(attacker==="tank")return defender==="soldier"||defender==="scout"?1.3:defender==="artillery"?0.85:defender==="fighter"||defender==="helicopter"?0.55:1;
      if(attacker==="artillery")return defender==="tank"?1.45:defender==="soldier"||defender==="scout"?1.15:defender==="fighter"||defender==="helicopter"?0.45:1;
      if(attacker==="fighter")return defender==="fighter"||defender==="helicopter"?1.55:defender==="soldier"||defender==="scout"?0.55:0.7;
      if(attacker==="helicopter")return defender==="soldier"||defender==="scout"||defender==="artillery"?1.35:defender==="tank"?0.8:defender==="fighter"?0.5:1;
      if(attacker==="soldier")return defender==="scout"?1.2:1;
      return 1;
    };
    const calculateDamage=(source:MilitaryUnit[],targets:MilitaryUnit[])=>source.reduce((sum,unit)=>{
      if(unit.retreat)return sum;
      const penalty=unit.damagePenaltyUntil&&now<unit.damagePenaltyUntil?0.8:1;
      const targetComponents=targets.flatMap(target=>target.components);
      const weighted=targetComponents.length?targetComponents.reduce((n,target)=>n+matchup(unit.type,target.type),0)/targetComponents.length:1;
      return sum+unit.damage*penalty*weatherMultiplier(unit)*weighted;
    },0);
    const attackDamage=calculateDamage(attackers,defenders);
    const defenseDamage=calculateDamage(defenders,attackers);
    // Attackers also damage one enemy structure each combat round. Destroyed buildings yield 500 gold.
    const targetProvince=next.economy.provinces[provinceId];
    const targetBuilding=targetProvince?.buildings[0];
    const structureDamage=Math.max(1,Math.ceil(attackers.filter(unit=>!unit.retreat).reduce((sum,unit)=>sum+unit.damage,0)*0.1));
    if(targetBuilding&&targetProvince.ownerId===battle.defenderId){
      targetBuilding.maxHp=targetBuilding.maxHp??100;
      targetBuilding.hp=targetBuilding.hp??targetBuilding.maxHp;
      targetBuilding.hp=Math.max(0,targetBuilding.hp-structureDamage);
      if(targetBuilding.hp<=0){
        targetProvince.buildings.shift();
        next.economy.players[battle.attackerId].gold+=500;
      }
    }
    const aliveDefenders=applyDamage(defenders,attackDamage);
    const aliveAttackers=applyDamage(attackers,defenseDamage);
    for(const u of defenders)if(u.hp<=0)delete next.units[u.id];
    for(const u of attackers)if(u.hp<=0)delete next.units[u.id];
    battle.round++;
    if(!aliveAttackers.length){delete next.battles[provinceId];continue;}
    if(!aliveDefenders.length){next.economy.provinces[provinceId].ownerId=battle.attackerId;delete next.battles[provinceId];}
  }
  for(const unit of Object.values(next.units)){
    if(unit.retreat&&now>=unit.retreat.endsAt){unit.provinceId=unit.retreat.destinationProvinceId;delete unit.retreat;}
    if(unit.moving&&now>=unit.moving.arrivesAt){
      const destinationId=unit.moving.destinationProvinceId;
      const destination=next.economy.provinces[destinationId];
      delete unit.moving;
      if(destination){
        const enemyUnits=Object.values(next.units).filter(other=>other.id!==unit.id&&other.provinceId===destinationId&&other.ownerId!==unit.ownerId&&!other.moving);
        const battle=next.battles[destinationId];
        unit.provinceId=destinationId;
        if(battle){
          // The arriving unit joins the existing battle; never replace its original sides.
        }else if(!enemyUnits.length&&destination.ownerId!==unit.ownerId){
          destination.ownerId=unit.ownerId;
        }else if(enemyUnits.length){
          if(destination.ownerId===unit.ownerId)next.battles[destinationId]={provinceId:destinationId,attackerId:enemyUnits[0].ownerId,defenderId:unit.ownerId,startedAt:now,round:0};
          else next.battles[destinationId]={provinceId:destinationId,attackerId:unit.ownerId,defenderId:destination.ownerId,startedAt:now,round:0};
        }
      }
    }
  }
  checkWinner(next);
  return {ok:true,state:next};
}
export function publicMatch(state:MatchState,viewerId:string) {
  const known=new Set(state.scoutedProvinces?.[viewerId]??[]);
  return {
    players:Object.values(state.players).map(p=>({id:p.id,name:p.name,country:p.country})),
    provinces:Object.values(state.economy.provinces).map(p=>({id:p.id,name:PROVINCE_BY_ID[p.id].name,country:PROVINCE_BY_ID[p.id].country,ownerId:p.ownerId,buildings:p.ownerId===viewerId||known.has(p.id)?p.buildings:[],intelKnown:p.ownerId===viewerId||known.has(p.id)})),
    units:Object.values(state.units).filter(u=>u.ownerId===viewerId||!!state.battles[u.provinceId]||known.has(u.provinceId)),
    battles:Object.values(state.battles),
    weather:state.weather??"sunny",nextWeatherChangeAt:state.nextWeatherChangeAt??state.lastTickAt+WEATHER_INTERVAL,
    me:{...state.economy.players[viewerId],country:state.players[viewerId]?.country,capitalProvinceId:state.players[viewerId]?CAPITAL_PROVINCE[state.players[viewerId].country]:undefined},
    winnerId:state.winnerId,startedAt:state.startedAt
  };
}
