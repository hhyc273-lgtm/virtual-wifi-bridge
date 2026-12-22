const $=id=>document.getElementById(id);
let session=null,socket=null,match=null,provinceDefs=[],selectedProvinceId=null,selectedUnitId=null,actionMode=null,mapZoom=1,eventHistory=[];
const buildingNames={gold_mine:"منجم ذهب",main_arms_factory:"مصنع أسلحة رئيسي",barracks:"ثكنة",war_airfield:"مطار حربي",hospital:"مستشفى"};
const unitNames={soldier:"جندي",scout:"كشّاف",tank:"دبابة",artillery:"مدفعية",fighter:"مقاتلة",helicopter:"مروحية"};
const weatherInfo={sunny:["☀️","طقس صافٍ","لا توجد تأثيرات على القوات."],rain:["🌧️","أمطار","تنخفض قوة المدفعية 25% بسبب صعوبة الرؤية والحركة."],dust:["🌫️","عاصفة غبارية","ينخفض مدى الاستطلاع لمحافظة واحدة وتتراجع قوة الطيران 20%."],fog:["🌁","ضباب","ينخفض مدى الاستطلاع لمحافظة واحدة وتتراجع قوة المدفعية 15%."],storm:["⛈️","عاصفة شديدة","تتوقف حركة الطائرات وتنخفض قوتها القتالية 45%."]};
function recordEvent(message){eventHistory.unshift({message,time:new Date().toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"})});eventHistory=eventHistory.slice(0,6);const list=$("eventLog");if(!list)return;list.replaceChildren();eventHistory.forEach(item=>{const row=document.createElement("div");row.className="event-row";const time=document.createElement("small");time.textContent=item.time;const text=document.createElement("span");text.textContent=item.message;row.append(time,text);list.append(row);});}
function feedback(message,kind=""){ $("feedback").textContent=message;$("feedback").className="feedback "+kind; }
function gameFeedback(message,kind=""){ $("gameMessage").textContent=message;$("gameMessage").className="feedback "+kind; }
function playerName(){return $("playerName").value.trim()||"القائد";}
async function api(path,body){const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"تعذر تنفيذ الطلب.");return d;}
function renderPlayers(players=[]){$("players").replaceChildren();players.forEach((p,i)=>{const row=document.createElement("div");row.className="player";const av=document.createElement("span");av.className="avatar";av.textContent=i+1;const name=document.createElement("b");name.textContent=p.name;const status=document.createElement("small");status.textContent=i===0?"سوريا":"العراق";row.append(av,name,status);$("players").append(row);});}
function showRoom(data){session={...session,...data};$("lobby").classList.remove("hidden");$("roomCodeDisplay").textContent=data.code||session.code;$("roomStatus").textContent=(data.status||session.status)==="started"?"بدأت المباراة":(data.status||session.status)==="full"?"اكتمل اللاعبون":"بانتظار لاعب";renderPlayers(data.players||session.players||[]);}
function connect(){if(!session)return;if(socket)socket.close();const scheme=location.protocol==="https:"?"wss:":"ws:";socket=new WebSocket(`${scheme}//${location.host}/api/rooms/${session.code}/ws?playerId=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`);
socket.addEventListener("open",()=>{$("connectionText").textContent="متصل بالغرفة";$("connectionDot").parentElement.classList.add("online");feedback("الاتصال بالغرفة مباشر.","success");});
socket.addEventListener("message",event=>{let m;try{m=JSON.parse(event.data);}catch{return;}if(m.type==="room_updated")showRoom({...session,...m.room});if(m.type==="match_state"){match=m.match;renderGame();}if(m.type==="command_error"){gameFeedback(m.message,"error");recordEvent("تعذر الأمر: "+m.message);}if(m.type==="game_notice"){gameFeedback(m.message,"success");recordEvent(m.message);}});
socket.addEventListener("close",()=>{$("connectionText").textContent="انقطع اتصال الغرفة";$("connectionDot").parentElement.classList.remove("online");});}
function send(command){if(!socket||socket.readyState!==WebSocket.OPEN)return gameFeedback("الاتصال بالخادم غير جاهز.","error");socket.send(JSON.stringify(command));}
function updateWeatherTimer(){const left=Math.max(0,(Number(match?.nextWeatherChangeAt||Date.now())-Date.now()));const seconds=Math.ceil(left/1000);const timer=$("weatherTimer");if(timer)timer.textContent="يتغير بعد "+String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");}
let mapPointers=new Map(),pinchStart=null,lastMapGestureAt=0;
function svgPoint(svg,p){const r=svg.getBoundingClientRect();const vb=svg.viewBox.baseVal;return{x:vb.x+(p.x-r.left)/r.width*vb.width,y:vb.y+(p.y-r.top)/r.height*vb.height};}
function setupMapGestures(){
 const svg=$("warMap");if(!svg||svg.dataset.gesturesReady)return;svg.dataset.gesturesReady="1";
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 svg.addEventListener("pointerdown",e=>{try{svg.setPointerCapture(e.pointerId);}catch{}mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mapPointers.size===2){lastMapGestureAt=Date.now();const pts=[...mapPointers.values()];const vb=svg.viewBox.baseVal;pinchStart={distance:distance(pts[0],pts[1]),view:{x:vb.x,y:vb.y,width:vb.width,height:vb.height},mid:{x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2}};e.preventDefault();}});
 svg.addEventListener("pointermove",e=>{if(!mapPointers.has(e.pointerId))return;mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mapPointers.size<2||!pinchStart)return;e.preventDefault();const pts=[...mapPointers.values()],d=distance(pts[0],pts[1]);if(!d)return;const rect=svg.getBoundingClientRect(),start=pinchStart.view;const scale=Math.max(.62,Math.min(2.2,pinchStart.distance/d));const width=Math.max(455,Math.min(1613,start.width*scale)),height=start.height*(width/start.width);const mid={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2};const anchorX=start.x+(pinchStart.mid.x-rect.left)/rect.width*start.width;const anchorY=start.y+(pinchStart.mid.y-rect.top)/rect.height*start.height;const x=anchorX-(mid.x-rect.left)/rect.width*width;const y=anchorY-(mid.y-rect.top)/rect.height*height;svg.setAttribute("viewBox",x+" "+y+" "+width+" "+height);mapZoom=1000/width;});
 const end=e=>{mapPointers.delete(e.pointerId);if(mapPointers.size<2)pinchStart=null;};svg.addEventListener("pointerup",end);svg.addEventListener("pointercancel",end);svg.addEventListener("pointerleave",e=>{if(e.buttons===0)end(e);});
}
function renderMap(){
 const svg=$("warMap");svg.replaceChildren();if(!provinceDefs.length)return;
 const ns="http://www.w3.org/2000/svg",byId=Object.fromEntries(provinceDefs.map(p=>[p.id,p]));
 const make=(tag,attrs)=>{const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));return e;};
 const defs=make("defs",{});
 const sea=make("linearGradient",{id:"landShade",x1:"0%",y1:"0%",x2:"100%",y2:"100%"});
 sea.append(make("stop",{offset:"0%","stop-color":"#526c50"}),make("stop",{offset:"100%","stop-color":"#263d30"}));defs.append(sea);svg.append(defs);
 svg.append(make("path",{d:"M205 105 C245 82 305 76 356 91 L414 112 462 154 492 204 514 258 502 306 525 355 500 407 461 456 421 512 365 570 309 568 262 542 222 505 190 460 169 406 145 355 153 299 165 244 177 185 Z",class:"country-shape syria-shape"}));
 svg.append(make("path",{d:"M612 75 C663 51 719 35 773 47 L838 54 900 81 948 129 970 191 964 253 978 318 960 378 979 443 955 509 925 566 877 625 820 615 771 589 720 559 684 515 654 464 635 406 617 349 602 287 594 224 603 160 Z",class:"country-shape iraq-shape"}));
 const countryA=make("text",{x:255,y:145,class:"country-label"});countryA.textContent="سوريا";svg.append(countryA);
 const countryB=make("text",{x:860,y:90,class:"country-label"});countryB.textContent="العراق";svg.append(countryB);
 const edgeSet=new Set();
 provinceDefs.forEach(p=>p.neighbors.forEach(n=>{const key=[p.id,n].sort().join("|");if(edgeSet.has(key)||!byId[n])return;edgeSet.add(key);const q=byId[n];svg.append(make("line",{x1:p.x,y1:p.y,x2:q.x,y2:q.y,class:"map-edge"}));}));
 provinceDefs.forEach(p=>{
  const owner=match?.provinces?.find(x=>x.id===p.id)?.ownerId;
  const mine=owner===session?.playerId;
  const group=make("g",{class:"province-node"+(selectedProvinceId===p.id?" selected":"")});
  group.append(make("circle",{cx:p.x,cy:p.y,r:13,class:mine?"node-own":"node-enemy"}));
  if(match?.battles?.some(b=>b.provinceId===p.id))group.append(make("circle",{cx:p.x,cy:p.y,r:21,class:"battle-ring"}));
  const units=(match?.units||[]).filter(u=>u.provinceId===p.id);
  const unitCount=units.reduce((sum,u)=>sum+(u.count||1),0);
  if(unitCount)group.append(make("circle",{cx:p.x+15,cy:p.y-15,r:9,class:"unit-count"}));
  if(unitCount){const t=make("text",{x:p.x+15,y:p.y-11,class:"unit-count-text"});t.textContent=String(unitCount);group.append(t);}
  const label=make("text",{x:p.x,y:p.y+29,class:"province-label"});label.textContent=p.name;group.append(label);
  group.addEventListener("click",event=>{if(Date.now()-lastMapGestureAt<500){event.preventDefault();event.stopPropagation();return;}onProvinceClick(p.id);});svg.append(group);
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
 const weather=weatherInfo[match.weather]||weatherInfo.sunny;$("weatherStatus").textContent=weather[0]+" "+weather[1];$("weatherStatus").title=weather[2];$("weatherStatus").parentElement.title=weather[2];$("mapPanel")?.setAttribute("data-weather",match.weather||"sunny");updateWeatherTimer();
 const p=match.provinces.find(x=>x.id===selectedProvinceId)||match.provinces.find(x=>x.id===match.me?.capitalProvinceId)||match.provinces.find(x=>x.ownerId===session.playerId);
 if(p)selectedProvinceId=p.id;
 const selected=match.provinces.find(x=>x.id===selectedProvinceId);
 $("provinceName").textContent=selected?.name||"اختر محافظة";
 const owner=match.players.find(x=>x.id===selected?.ownerId);
 $("provinceOwner").textContent=selected?(selected.ownerId===session.playerId?"تحت سيطرتك":"تحت سيطرة "+(owner?.name||"الخصم")):"—";
 $("buildingCount").textContent=selected?.intelKnown===false?"غير مكشوف":(selected?.buildings.length||0)+" / 8";
 $("buildingList").replaceChildren();
 if(selected?.intelKnown===false){const hidden=document.createElement("p");hidden.className="muted";hidden.textContent="معلومات منشآت الخصم غير مكشوفة."; $("buildingList").append(hidden);}
 (selected?.buildings||[]).forEach(b=>{const row=document.createElement("div");row.className="building-row";const label=document.createElement("span");const hp=Math.max(0,Math.ceil(b.hp??100)),maxHp=Math.max(1,Math.ceil(b.maxHp??100));label.textContent=buildingNames[b.type]+" — المستوى "+b.level+" · الصحة "+hp+"/"+maxHp;row.append(label);if(selected.ownerId===session.playerId){if(hp<maxHp){const repair=document.createElement("button");repair.className="tiny-button";repair.textContent="إصلاح · 1000";repair.addEventListener("click",()=>send({type:"repair",provinceId:selected.id,buildingId:b.id}));row.append(repair);}if(b.level<3){const up=document.createElement("button");up.className="tiny-button";up.textContent="ترقية";up.addEventListener("click",()=>send({type:"upgrade",provinceId:selected.id,buildingId:b.id}));row.append(up);}const demolish=document.createElement("button");demolish.className="tiny-button";demolish.textContent="هدم · +500";demolish.addEventListener("click",()=>{if(confirm("هل تريد هدم "+buildingNames[b.type]+"؟ ستحصل على 500 عملة ولن يمكن التراجع."))send({type:"demolish",provinceId:selected.id,buildingId:b.id});});row.append(demolish);} $("buildingList").append(row);});
 $("unitList").replaceChildren();
 const units=(match.units||[]).filter(u=>u.provinceId===selectedProvinceId);
 if(!units.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="لا توجد وحدات في هذه المحافظة."; $("unitList").append(empty);}
 units.forEach(u=>{const row=document.createElement("button");row.className="unit-row"+(selectedUnitId===u.id?" active":"");row.textContent=(u.ownerId===session.playerId?"قواتك: ":"قوات الخصم: ")+(u.name?u.name+" · ":"")+unitNames[u.type]+" ×"+(u.count||1)+" · "+Math.ceil(u.hp)+"/"+Math.ceil(u.maxHp)+" صحة"+(u.moving?" · تتحرك إلى "+(match.provinces.find(p=>p.id===u.moving.destinationProvinceId)?.name||"وجهتها"):"")+(u.retreat?" · تنسحب":"");row.disabled=u.ownerId!==session.playerId;row.addEventListener("click",()=>{selectedUnitId=u.id;gameFeedback("تم اختيار الوحدة. اختر محافظة مجاورة على الخريطة للتحرك أو الهجوم.");renderGame();});$("unitList").append(row);});
 const actions=$("battalionActions");actions.replaceChildren();
 const selectedUnit=(match.units||[]).find(u=>u.id===selectedUnitId);
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&match.battles?.some(b=>b.provinceId===selectedUnit.provinceId)){const retreat=document.createElement("button");retreat.className="tiny-button";retreat.textContent="انسحاب إلى محافظة صديقة";retreat.addEventListener("click",()=>{actionMode="retreat";gameFeedback("اختر على الخريطة أي محافظة تملكها لتكون وجهة الانسحاب.");});actions.append(retreat);}
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat){const rename=document.createElement("button");rename.className="tiny-button";rename.textContent="تسمية الكتيبة";rename.addEventListener("click",()=>{const name=prompt("اكتب اسم الكتيبة (2–24 حرفاً):",selectedUnit.name||"");if(name!==null)send({type:"rename",unitId:selectedUnit.id,name});});actions.append(rename);}
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat&&selectedUnit.type==="scout"){const scout=document.createElement("button");scout.className="tiny-button";scout.textContent="استطلاع محافظة";scout.addEventListener("click",()=>{actionMode="scout";gameFeedback("اختر محافظة ضمن مدى محافظتين لاستطلاعها.");});actions.append(scout);}
 if(selectedUnit&&selectedUnit.ownerId===session.playerId&&!selectedUnit.moving&&!selectedUnit.retreat&&selectedUnit.count>=2){const split=document.createElement("button");split.className="tiny-button";split.textContent="تقسيم الكتيبة";split.addEventListener("click",()=>send({type:"split",unitId:selectedUnit.id}));actions.append(split);}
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
setupMapGestures();
setInterval(updateWeatherTimer,1000);
fetch("/api/health").then(r=>r.json()).then(d=>{$("connectionText").textContent=d.ok?"الخدمة جاهزة":"الخدمة غير متاحة";$("connectionDot").parentElement.classList.toggle("online",!!d.ok);}).catch(()=>{$("connectionText").textContent="غير متصل بالخادم";});
