import { DurableObject } from "cloudflare:workers";
import { createMatch, buildForPlayer, upgradeForPlayer, repairForPlayer, demolishForPlayer, recruitUnit, moveUnit, processGameTick, publicMatch, mergeUnits, splitUnit, retreatUnit, scoutProvince, renameBattalion, type MatchState, type UnitType } from "./game/match";
import type { BuildingType } from "./game/economy";

interface RoomEnv {}
interface Player { id:string; name:string; token:string; joinedAt:number; }
interface RoomData { code:string; status:"waiting"|"full"|"started"; players:Player[]; createdAt:number; }

export class Room extends DurableObject<RoomEnv> {
  constructor(ctx:DurableObjectState,env:RoomEnv){super(ctx,env);}

  async fetch(request:Request):Promise<Response>{
    const url=new URL(request.url);
    if(url.pathname==="/init"&&request.method==="POST")return this.initialize(request);
    if(url.pathname==="/join"&&request.method==="POST")return this.join(request);
    if(url.pathname==="/ws")return this.handleWebSocketConnect(request,url);
    return Response.json({error:"Not found"},{status:404});
  }

  private async initialize(request:Request):Promise<Response>{
    const existing=await this.ctx.storage.get<RoomData>("room");
    if(existing)return Response.json({error:"الغرفة موجودة مسبقاً."},{status:409});
    const body=await request.json() as {code:string;playerName:string};
    const host:Player={id:crypto.randomUUID(),name:body.playerName,token:crypto.randomUUID(),joinedAt:Date.now()};
    const room:RoomData={code:body.code,status:"waiting",players:[host],createdAt:Date.now()};
    await this.ctx.storage.put("room",room);
    return Response.json(this.joinResponse(room,host));
  }

  private async join(request:Request):Promise<Response>{
    const body=await request.json() as {playerName:string};
    const now=Date.now();
    const outcome=await this.ctx.storage.transaction(async txn=>{
      const room=await txn.get<RoomData>("room");
      if(!room)return {error:"الغرفة غير موجودة.",status:404};
      if(room.players.length>=2)return {error:"الغرفة مكتملة.",status:409};
      const player:Player={id:crypto.randomUUID(),name:body.playerName,token:crypto.randomUUID(),joinedAt:now};
      room.players.push(player);room.status="started";
      const match=createMatch(
        {id:room.players[0].id,name:room.players[0].name},
        {id:player.id,name:player.name},now
      );
      await txn.put("room",room);
      await txn.put("match",match);
      return {room,player,match};
    });
    if("error" in outcome)return Response.json({error:outcome.error},{status:outcome.status});
    await this.ctx.storage.setAlarm(now+1000);
    this.broadcast({type:"room_updated",room:this.publicRoom(outcome.room!)});
    this.broadcastMatch(outcome.match!);
    return Response.json(this.joinResponse(outcome.room!,outcome.player!));
  }

  private joinResponse(room:RoomData,player:Player){
    return {code:room.code,playerId:player.id,token:player.token,players:room.players.map(({id,name})=>({id,name})),status:room.status};
  }

  private async handleWebSocketConnect(request:Request,url:URL):Promise<Response>{
    if(request.headers.get("Upgrade")!=="websocket")return new Response("WebSocket required",{status:426});
    const room=await this.ctx.storage.get<RoomData>("room");
    if(!room)return Response.json({error:"الغرفة غير موجودة."},{status:404});
    const playerId=url.searchParams.get("playerId"),token=url.searchParams.get("token");
    const player=room.players.find(p=>p.id===playerId&&p.token===token);
    if(!player)return Response.json({error:"بيانات اللاعب غير صحيحة."},{status:401});
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    this.ctx.acceptWebSocket(server,[player.id]);
    server.send(JSON.stringify({type:"room_updated",room:this.publicRoom(room)}));
    const match=await this.ctx.storage.get<MatchState>("match");
    if(match)server.send(JSON.stringify({type:"match_state",match:publicMatch(match,player.id)}));
    return new Response(null,{status:101,webSocket:client});
  }

  async webSocketMessage(socket:WebSocket,message:string|ArrayBuffer):Promise<void>{
    if(typeof message!=="string")return;
    let data:{type?:string;provinceId?:string;buildingId?:string;buildingType?:BuildingType;unitType?:UnitType;unitId?:string;targetProvinceId?:string;level?:number;unitIds?:string[];destinationProvinceId?:string;name?:string};
    try{data=JSON.parse(message);}catch{return;}
    if(data.type==="ping"){socket.send(JSON.stringify({type:"pong",at:Date.now()}));return;}
    const playerId=this.ctx.getTags(socket)[0];
    if(!playerId)return;
    if(data.type==="build"&&(!data.provinceId||!data.buildingType))return this.sendError(socket,"بيانات البناء ناقصة.");
    if(data.type==="upgrade"&&(!data.provinceId||!data.buildingId))return this.sendError(socket,"بيانات الترقية ناقصة.");
    if((data.type==="repair"||data.type==="demolish")&&(!data.provinceId||!data.buildingId))return this.sendError(socket,"حدد المحافظة والمبنى.");
    if(data.type==="recruit"&&(!data.provinceId||!data.unitType))return this.sendError(socket,"بيانات التجنيد ناقصة.");
    if(data.type==="move"&&(!data.unitId||!data.targetProvinceId))return this.sendError(socket,"بيانات الحركة ناقصة.");
    if(data.type==="merge"&&!data.unitIds)return this.sendError(socket,"حدد الوحدات المراد دمجها.");
    if(data.type==="split"&&!data.unitId)return this.sendError(socket,"حدد الكتيبة المراد تقسيمها.");
    if(data.type==="retreat"&&(!data.unitId||!data.destinationProvinceId))return this.sendError(socket,"حدد الوحدة ومحافظة الانسحاب.");
    if(data.type==="scout"&&(!data.unitId||!data.targetProvinceId))return this.sendError(socket,"حدد وحدة الاستطلاع والمحافظة المستهدفة.");
    if(data.type==="rename"&&(!data.unitId||!data.name))return this.sendError(socket,"أدخل اسم الكتيبة.");
    const now=Date.now();
    const outcome=await this.ctx.storage.transaction(async txn=>{
      const room=await txn.get<RoomData>("room");
      if(!room||room.status!=="started")return {error:"المباراة لم تبدأ بعد."};
      let match=await txn.get<MatchState>("match");
      if(!match)return {error:"بيانات المباراة غير متاحة."};
      if(match.winnerId)return {error:"انتهت المباراة بالفعل."};
      const tick=processGameTick(match,now);
      if(!tick.ok)return {error:"تعذر تحديث وقت المباراة."};
      match=tick.state;
      if(match.winnerId){await txn.put("match",match);return {error:"انتهت المباراة بالفعل."};}
      let action;
      switch(data.type){
        case "build": action=buildForPlayer(match,playerId,data.provinceId!,data.buildingType!,now);break;
        case "upgrade": action=upgradeForPlayer(match,playerId,data.provinceId!,data.buildingId!,now);break;
         case "repair": action=repairForPlayer(match,playerId,data.provinceId!,data.buildingId!);break;
         case "demolish": action=demolishForPlayer(match,playerId,data.provinceId!,data.buildingId!);break;
        case "recruit": action=recruitUnit(match,playerId,data.provinceId!,data.unitType!,now,data.level);break;
        case "move": action=moveUnit(match,playerId,data.unitId!,data.targetProvinceId!,now);break;
        case "merge": action=mergeUnits(match,playerId,data.unitIds!,now);break;
        case "split": action=splitUnit(match,playerId,data.unitId!,now);break;
        case "retreat": action=retreatUnit(match,playerId,data.unitId!,data.destinationProvinceId!,now);break;
        case "scout": action=scoutProvince(match,playerId,data.unitId!,data.targetProvinceId!);break;
        case "rename": action=renameBattalion(match,playerId,data.unitId!,data.name!);break;
        default: await txn.put("match",match);return {error:"الأمر غير معروف."};
      }
      if(!action.ok){await txn.put("match",match);return {error:this.errorText(action.error)};}
      match=action.state;
      await txn.put("match",match);
      return {match,message:action.message};
    });
    if("error" in outcome&&outcome.error){this.sendError(socket,outcome.error);return;}
    if(!outcome.match)return;
    await this.ctx.storage.setAlarm(Date.now()+1000);
    this.broadcastMatch(outcome.match);
    if(outcome.message)this.broadcast({type:"game_notice",message:outcome.message});
  }

  async alarm():Promise<void>{
    const now=Date.now();
    const outcome=await this.ctx.storage.transaction(async txn=>{
      const match=await txn.get<MatchState>("match");
      if(!match)return null;
      const result=processGameTick(match,now);
      if(!result.ok)return null;
      await txn.put("match",result.state);
      return result.state;
    });
    if(!outcome)return;
    this.broadcastMatch(outcome);
    if(!outcome.winnerId)await this.ctx.storage.setAlarm(now+1000);
  }

  private publicRoom(room:RoomData){
    return {code:room.code,status:room.status,players:room.players.map(({id,name})=>({id,name})),createdAt:room.createdAt};
  }
  private broadcastMatch(match:MatchState){
    for(const socket of this.ctx.getWebSockets()){
      const playerId=this.ctx.getTags(socket)[0];
      if(!playerId)continue;
      try{socket.send(JSON.stringify({type:"match_state",match:publicMatch(match,playerId)}));}catch{}
    }
  }
  private broadcast(message:unknown){
    const payload=JSON.stringify(message);
    for(const socket of this.ctx.getWebSockets()){try{socket.send(payload);}catch{}}
  }
  private sendError(socket:WebSocket,message:string){try{socket.send(JSON.stringify({type:"command_error",message}));}catch{}}
  private errorText(error:string){
    const messages:Record<string,string>={
      PLAYER_NOT_FOUND:"اللاعب غير موجود.",INVALID_BATTALION_NAME:"اسم الكتيبة يجب أن يكون بين حرفين و24 حرفاً.",NEED_MAIN_ARMS_FACTORY:"تحتاج إلى مصنع أسلحة رئيسي لتجنيد هذه الوحدة.",UNIT_NOT_IN_BATTLE:"لا يمكن الانسحاب إلا من معركة جارية.",ONLY_DEFENDER_CAN_RETREAT:"الانسحاب متاح للمدافع فقط.",UNIT_ALREADY_RETREATING:"الوحدة تنسحب بالفعل.",RETREAT_DESTINATION_NOT_FRIENDLY:"يجب اختيار محافظة تملكها للانسحاب.",RETREAT_DESTINATION_MUST_DIFFER:"اختر محافظة أخرى غير المحافظة الحالية.",SCOUT_UNIT_REQUIRED:"الاستطلاع يتطلب وحدة استطلاع.",SCOUT_TARGET_OUT_OF_RANGE:"المحافظة خارج مدى الاستطلاع (محافظتان).",PROVINCE_NOT_FOUND:"المحافظة غير موجودة.",NOT_PROVINCE_OWNER:"لا تملك هذه المحافظة.",
      BUILDING_NOT_FOUND:"المبنى غير موجود.",BUILDING_NOT_DAMAGED:"المبنى سليم ولا يحتاج إلى إصلاح.",UNKNOWN_BUILDING:"نوع المبنى غير معروف.",INSUFFICIENT_GOLD:"الذهب غير كافٍ.",
      PROVINCE_SLOTS_FULL:"اكتملت خانات البناء في المحافظة.",HOSPITAL_ALREADY_EXISTS:"يوجد مستشفى بالفعل في هذه المحافظة.",
      MAX_LEVEL_REACHED:"وصل المبنى إلى المستوى الأقصى.",BUILDING_NOT_UPGRADEABLE:"هذا المبنى غير قابل للترقية.",
      INVALID_TIME:"توقيت العملية غير صالح.",UNKNOWN_UNIT_TYPE:"نوع الوحدة غير معروف.",TOO_MANY_UNITS_TO_MERGE:"عدد الوحدات المحدد كبير جداً للدمج دفعة واحدة.",NEED_BARRACKS:"تحتاج إلى ثكنة لتجنيد الجنود.",NEED_AIRFIELD:"تحتاج إلى مطار حربي.",
      HELICOPTER_REQUIRES_AIRFIELD_LEVEL_3:"المروحية تتطلب مطاراً حربياً بالمستوى الثالث.",INVALID_UNIT_LEVEL:"مستوى الوحدة غير صالح.",
      UNIT_LEVEL_MATCHES_FACILITY:"مستوى الوحدة يطابق مستوى المبنى.",UNIT_NOT_FOUND:"الوحدة غير موجودة.",NOT_UNIT_OWNER:"هذه الوحدة ليست لك.",
      SELECT_AT_LEAST_TWO_UNITS:"اختر وحدتين على الأقل للدمج.",UNITS_MUST_MATCH_TYPE_AND_PROVINCE:"يمكن دمج وحدات النوع نفسه الموجودة في المحافظة نفسها فقط.",BATTALION_TOO_SMALL_TO_SPLIT:"يجب أن تضم الكتيبة وحدتين على الأقل لتقسيمها.",
      UNIT_IN_BATTLE:"لا يمكن تحريك وحدة أثناء المعركة أو الاستطلاع.",PROVINCES_NOT_CONNECTED:"لا يوجد اتصال بري مباشر بين المحافظات.",
      AIRCRAFT_REQUIRES_DESTINATION_AIRFIELD:"تحتاج الطائرات إلى مطار حربي في المحافظة المستهدفة.",AIRCRAFT_GROUNDED_BY_STORM:"العاصفة الشديدة تمنع تحرك الطائرات حتى تحسن الطقس.",PROVINCE_ALREADY_IN_ENEMY_BATTLE:"المحافظة تخوض معركة بالفعل."
    };
    return messages[error]??"تعذر تنفيذ الأمر.";
  }
  webSocketClose(socket:WebSocket,code:number,reason:string):void{
    try{if(code>=1000&&code<5000&&![1004,1005,1006,1015].includes(code))socket.close(code,reason);else socket.close();}catch{}
  }
}
