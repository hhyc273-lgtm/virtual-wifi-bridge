const $=id=>document.getElementById(id);
let session=null,socket=null,match=null,provinceDefs=[],selectedProvinceId=null,selectedUnitId=null,actionMode=null;
const buildingNames={gold_mine:"منجم ذهب",main_arms_factory:"مصنع أسلحة رئيسي",barracks:"ثكنة",war_airfield:"مطار حربي",hospital:"مستشفى"};
const unitNames={soldier:"جندي",scout:"كشّاف",tank:"دبابة",artillery:"مدفعية",fighter:"مقاتلة",helicopter:"مروحية"};
const weatherInfo={sunny:["☀️","مشمس","الظروف طبيعية لجميع القوات."],rain:["🌧️","أمطار","تنخفض فعالية المدفعية بنسبة 25%."],dust:["🌫️","غبار","ينخفض مدى الاستطلاع إلى محافظة واحدة وتتراجع فعالية الطيران 20%."],fog:["🌁","ضباب","ينخفض مدى الاستطلاع إلى محافظة واحدة وتتراجع فعالية المدفعية 15%."],storm:["⛈️","عاصفة شديدة","يتوقف تحرك الطائرات وتنخفض فعاليتها القتالية 45%." ]};
function feedback(message,kind=""){ $("feedback").textContent=message;$("feedback").className="feedback "+kind; }
function gameFeedback(message,kind=""){ $("gameMessage").textContent=message;$("gameMessage").className="feedback "+kind; }
function playerName(){return $("playerName").value.trim()||"القائد";}
async function api(path,body){const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"تعذر تنفيذ الطلب.");return d;}
function renderPlayers(players=[]){$("players").replaceChildren();players.forEach((p,i)=>{const row=document.createElement("div");row.className="player";const av=document.createElement("span");av.className="avatar";av.textContent=i+1;const name=document.createElement("b");name.textContent=p.name;const status=document.createElement("small");status.textContent=i===0?"سوريا":"العراق";row.append(av,name,status);$("players").append(row);});}
function showRoom(data){session={...session,...data};$("lobby").classList.remove("hidden");$("roomCodeDisplay").textContent=data.code||session.code;$("roomStatus").textContent=(data.status||session.status)==="started"?"بدأت المباراة":(data.status||session.status)==="full"?"اكتمل اللاعبون":"بانتظار لاعب";renderPlayers(data.players||session.players||[]);}
function connect(){if(!session)return;if(socket)socket.close();const scheme=location.protocol==="https:"?"wss:":"ws:";socket=new WebSocket(`${scheme}//${location.host}/api/rooms/${session.code}/ws?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
socket.addEventListener("open",()=>{$("connectionText").textContent="متصل بالغرفة";$("connectionDot").parentElement.classList.add("online");feedback("الاتصال بالغرفة مباشر.","success");});
socket.addEventListener("message",event=>{let m;try{m=JSON.parse(event.data);}catch{return;}if(m.type==="room_updated")showRoom({...session,...m.room});if(m.type==="match_state"){match=m.match;renderGame();}if(m.type==="command_error")gameFeedback(m.message,"error");if(m.type==="game_notice")gameFeedback(m.message,"success");});
socket.addEventListener("close",()=>{$("connectionText").textContent="انقطع اتصال الغرفة";$("connectionDot").parentElement.classList.remove("online");});}
function send(command){if(!socket||socket.readyState!==WebSocket.OPEN)return gameFeedback("الاتصال بالخادم غير جاهز.","error");socket.send(JSON.stringify(command));}
function renderMap(){
 const svg=$("warMap");svg.replaceChildren();if(!provinceDefs.length)return;
 const ns="http://www.w3.org/2000/svg",byId=Object.fromEntries(provinceDefs.map(p=>[p.id,p]));
 const make=(tag,attrs)=>{const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));return e;};
 const defs=make("defs",{});
 const sea=make("linearGradient",{id:"landShade",x1:"0%",y1:"0%",x2:"100%",y2:"100%"});
 sea.append(make("stop",{offset:"0%","stop-color":"#526c50"}),make("stop",{offset:"100%","stop-color":"#263d30"}));defs.append(sea);svg.append(defs);
 svg.append(make("path",{d:"M276 88 L360 96 L420 128 L468 184 L520 250 L535 320 L500 390 L460 455 L420 520 L350 584 L285 570 L230 535 L185 480 L150 405 L132 330 L155 255 L190 190 L220 130 Z",class:"country-shape syria-shape"}));
 svg.append(make("path",{d:"M626 74 L720 42 L825 55 L910 92 L962 170 L978 270 L960 370 L982 470 L950 565 L888 635 L805 615 L730 580 L675 520 L640 440 L615 350 L600 255 L612 170 Z",class:"country-shape iraq-shape"}));
 const countryA=make("text",{x:255,y:145,class:"country-label"});countryA.textContent="سوريا";svg.append(countryA);
 const countryB=make("text",{x:860,y:90,class:"country-label"});countryB.textContent="العراق";svg.append(countryB);
 const edgeSet=new Set();
 provinceDefs.forEach(p=>p.neighbors.forEach(n=>{const key=[p.id,n].sort().join("|");if(edgeSet.has(key)||!byId[n])return;edgeSet.add(key);const q=byId[n];svg.append(make("line",{x1:p.x,y1:p.y,x2:q.x,y2:q.y,class:"map-edge"}));}));
 provinceDefs.forEach(p=>{
  const owner=match?.provinces?.find(x=>x.id===p.id)?.ownerId;
  const mine=owner===session?.playerId;
  const group=make("g",{class:"province-node"+(selectedProvinceId===p.id?" selected":"")});
  group.append(make("circle",{cx:p.x,cy:p.y,r:13,class:mine?"node-own":"node-enemy"}));
  const units=(match?.units||[]).filter(u=>u.provinceId===p.id);
  const unitCount=units.reduce((sum,u)=>sum+(u.count||1),0);
  if(unitCount)group.append(make("circle",{cx:p.x+15,cy:p.y-15,r:9,class:"unit-count"}));
  if(unitCount){const t=make("text",{x:p.x+15,y:p.y-11,class:"unit-count-text"});t.textContent=String(unitCount);group.append(t);}
  const label=make("text",{x:p.x,y:p.y+29,class:"province-label"});label.textContent=p.name;group.append(label);
  group.addEventListener("click",()=>onProvinceClick(p.id));svg.append(group);
 });
}
function onProvinceClick(id){
 if(actionMode==="retreat"&&selectedUnitId){send({type:"retreat",unitId:selectedUnitId,destinationProvinceId:id});actionMode=null;selectedUnitId=null;return;}
 if(actionMode==="scout"&&selectedUnitId){send({type:"scout",unitId:selectedUnitId,targetProvinceId:id});actionMode=null;selectedUnitId=null;return;}
 if(selectedUnitId){const unit=match?.units?.find(u=>u.id===selectedUnitId);if(unit&&unit.provinceId!==id){send({type:"move",unitId:selectedUnitId,targetProvinceId:id});selectedUnitId=null;return;}}
 selectedProvinceId=id;selectedUnitId=null;renderGame();
}
function renderGame(){
 if(!match)return;$("gameView").classList.remove("hidden");
 $("gold").textContent=Number(match.me?.gold||0).toLocaleString("en-US");
 $("countryName").textContent=match.me?.country==="SY"?"قيادة سوريا":"قيادة العراق";
 const weather=weatherInfo[match.weather]||weatherInfo.sunny;$("weatherStatus").textContent=weather[0]+" "+weather[1];$("weatherStatus").title=weather[2];
 const p=match.provinces.find(x=>x.id===selectedProvinceId)||match.provinces.find(x=>x.id===match.me?.capitalProvinceId)||match.provinces.find(x=>x.ownerId===session.playerId);
 if(p)selectedProvinceId=p.id;
 const selected=match.provinces.find(x=>x.id===selectedProvinceId);
 $("provinceName").textContent=selected?.name||"اختر محافظة";
 const owner=match.players.find(x=>x.id===selected?.ownerId);
 $("provinceOwner").textContent=selected?(selected.ownerId===session.playerId?"تحت سيطرتك":"تحت سيطرة "+(owner?.name||"الخصم")):"—";
 $("buildingCount").textContent=selected?.intelKnown===false?"غير مكشوف":(selected?.buildings.length||0)+" / 8";
 $("buildingList").replaceChildren();
 if(selected?.intelKnown===false){const hidden=document.createElement("p");hidden.className="muted";hidden.textContent="معلومات منشآت الخصم غير مكشوفة."; $("buildingList").append(hidden);}
 (selected?.buildings||[]).forEach(b=>{const row=document.createElement("div");row.className="building-row";const label=document.createElement("span");label.textContent=buildingNames[b.type]+" — المستوى "+b.level;row.append(label);if(selected.ownerId===session.playerId&&b.level<3){const up=document.createElement("button");up.className="tiny-button";up.textContent="ترقية";up.addEventListener("click",()=>send({type:"upgrade",provinceId:selected.id,buildingId:b.id}));row.append(up);} $("buildingList").append(row);});
 $("unitList").replaceChildren();
 const units=(match.units||[]).filter(u=>u.provinceId===selectedProvinceId);
 if(!units.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="لا توجد وحدات في هذه المحافظة."; $("unitList").append(empty);}
 units.forEach(u=>{const row=document.createElement("button");row.className="unit-row"+(selectedUnitId===u.id?" active":"");row.textContent=(u.ownerId===session.playerId?"قواتك: ":"قوات الخصم: ")+unitNames[u.type]+" ×"+(u.count||1)+" · "+Math.ceil(u.hp)+"/"+Math.ceil(u.maxHp)+" صحة";row.disabled=u.ownerId!==session.playerId;row.addEventListener("click",()=>{selectedUnitId=u.id;gameFeedback("تم اختيار الوحدة. اختر محافظة مجاورة على الخريطة للتحرك أو الهجوم.");renderGame();});$("unitList").append(row);});
 const actions=$("battalionActions");actions.replaceChildren();
 const selectedUnit=(match.units||[]).find(u=>u.id===selectedUnitId);
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&match.battles?.some(b=>b.provinceId===selectedUnit.provinceId)){const retreat=document.createElement("button");retreat.className="tiny-button";retreat.textContent="انسحاب إلى محافظة صديقة";retreat.addEventListener("click",()=>{actionMode="retreat";gameFeedback("اختر على الخريطة أي محافظة تملكها لتكون وجهة الانسحاب.");});actions.append(retreat);}
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&selectedUnit.type==="scout"){const scout=document.createElement("button");scout.className="tiny-button";scout.textContent="استطلاع محافظة";scout.addEventListener("click",()=>{actionMode="scout";gameFeedback("اختر محافظة ضمن مدى محافظتين لاستطلاعها.");});actions.append(scout);}
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&selectedUnit.count>=2){const split=document.createElement("button");split.className="tiny-button";split.textContent="تقسيم الكتيبة";split.addEventListener("click",()=>send({type:"split",unitId:selectedUnit.id}));actions.append(split);}
 if(selected&&selected.ownerId===session.playerId){const groups={};units.filter(u=>u.ownerId===session.playerId).forEach(u=>(groups[u.type]??=[]).push(u));Object.entries(groups).filter(([type,list])=>list.length>=2).forEach(([type,list])=>{const merge=document.createElement("button");merge.className="tiny-button";merge.textContent="دمج "+unitNames[type];merge.addEventListener("click",()=>send({type:"merge",unitIds:list.map(u=>u.id)}));actions.append(merge);});}
 renderMap();
 if(match.winnerId){const winner=match.players.find(x=>x.id===match.winnerId);$("winnerBanner").textContent="انتهت المباراة — الفائز: "+(winner?.name||"");$("winnerBanner").classList.remove("hidden");}
}
$("createRoom").addEventListener("click",async()=>{$("createRoom").disabled=true;feedback("جارٍ إنشاء الغرفة...");try{const d=await api("/api/rooms",{playerName:playerName()});session=d;showRoom(d);connect();}catch(e){feedback(e.message,"error");}finally{$("createRoom").disabled=false;}});
$("joinRoom").addEventListener("click",async()=>{const code=$("roomCode").value.trim().toUpperCase();if(!/^[A-Z0-9]{6}$/.test(code))return feedback("أدخل رمزاً صحيحاً من 6 خانات.","error");$("joinRoom").disabled=true;feedback("جارٍ الانضمام...");try{const d=await api(`/api/rooms/${code}/join`,{playerName:playerName()});session=d;showRoom(d);connect();}catch(e){feedback(e.message,"error");}finally{$("joinRoom").disabled=false;}});
$("copyCode").addEventListener("click",async()=>{if(!session)return;try{await navigator.clipboard.writeText(session.code);$("copyCode").textContent="تم النسخ";}catch{feedback("انسخ الرمز يدوياً.","error");}});
$("roomCode").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6));
$("buildButton").addEventListener("click",()=>{if(!selectedProvinceId)return gameFeedback("اختر محافظة أولاً.","error");send({type:"build",provinceId:selectedProvinceId,buildingType:$("buildingType").value});});
$("recruitButton").addEventListener("click",()=>{if(!selectedProvinceId)return gameFeedback("اختر محافظة أولاً.","error");const choice=$("unitType").value;const v=choice==="helicopter2"?"helicopter":choice;send({type:"recruit",provinceId:selectedProvinceId,unitType:v,level:choice==="helicopter2"?2:choice==="helicopter"?1:undefined});});
fetch("/api/map").then(r=>r.json()).then(d=>{provinceDefs=d.provinces||[];renderMap();}).catch(()=>{});
fetch("/api/health").then(r=>r.json()).then(d=>{$("connectionText").textContent=d.ok?"الخدمة جاهزة":"الخدمة غير متاحة";$("connectionDot").parentElement.classList.toggle("online",!!d.ok);}).catch(()=>{$("connectionText").textContent="غير متصل بالخادم";});
