export type Country = "SY" | "IQ";
export interface ProvinceDefinition {
  id: string; name: string; country: Country; x: number; y: number; neighbors: string[];
}
export const PROVINCES: ProvinceDefinition[] = [
  {id:"damascus",name:"دمشق",country:"SY",x:330,y:430,neighbors:["rif_dimashq","quneitra","daraa","homs"]},
  {id:"rif_dimashq",name:"ريف دمشق",country:"SY",x:390,y:500,neighbors:["damascus","daraa","suwayda","homs","hama"]},
  {id:"aleppo",name:"حلب",country:"SY",x:330,y:170,neighbors:["idlib","raqqa","hama"]},
  {id:"idlib",name:"إدلب",country:"SY",x:245,y:235,neighbors:["aleppo","latakia","hama"]},
  {id:"latakia",name:"اللاذقية",country:"SY",x:170,y:300,neighbors:["idlib","tartus","hama"]},
  {id:"tartus",name:"طرطوس",country:"SY",x:190,y:380,neighbors:["latakia","hama"]},
  {id:"hama",name:"حماة",country:"SY",x:300,y:330,neighbors:["aleppo","idlib","latakia","tartus","homs","rif_dimashq","raqqa"]},
  {id:"homs",name:"حمص",country:"SY",x:370,y:390,neighbors:["hama","rif_dimashq","damascus","raqqa","deir_ezzor"]},
  {id:"daraa",name:"درعا",country:"SY",x:300,y:520,neighbors:["damascus","rif_dimashq","quneitra","suwayda"]},
  {id:"suwayda",name:"السويداء",country:"SY",x:390,y:570,neighbors:["daraa","rif_dimashq"]},
  {id:"quneitra",name:"القنيطرة",country:"SY",x:245,y:465,neighbors:["damascus","daraa"]},
  {id:"raqqa",name:"الرقة",country:"SY",x:470,y:235,neighbors:["aleppo","hama","homs","deir_ezzor","hasakah"]},
  {id:"deir_ezzor",name:"دير الزور",country:"SY",x:540,y:345,neighbors:["raqqa","homs","hasakah","abu_kamal"]},
  {id:"hasakah",name:"الحسكة",country:"SY",x:480,y:125,neighbors:["raqqa","deir_ezzor","nineveh"]},
  {id:"abu_kamal",name:"البوكمال",country:"SY",x:610,y:455,neighbors:["deir_ezzor","anbar"]},

  {id:"anbar",name:"الأنبار",country:"IQ",x:710,y:420,neighbors:["abu_kamal","nineveh","salah_ad_din","baghdad","najaf","karbala"]},
  {id:"nineveh",name:"نينوى",country:"IQ",x:690,y:135,neighbors:["hasakah","anbar","salah_ad_din","erbil","dohuk"]},
  {id:"dohuk",name:"دهوك",country:"IQ",x:790,y:65,neighbors:["nineveh","erbil"]},
  {id:"erbil",name:"أربيل",country:"IQ",x:845,y:120,neighbors:["dohuk","nineveh","kirkuk","sulaymaniyah"]},
  {id:"sulaymaniyah",name:"السليمانية",country:"IQ",x:930,y:165,neighbors:["erbil","kirkuk","diyala"]},
  {id:"kirkuk",name:"كركوك",country:"IQ",x:835,y:205,neighbors:["nineveh","erbil","sulaymaniyah","salah_ad_din"]},
  {id:"salah_ad_din",name:"صلاح الدين",country:"IQ",x:760,y:275,neighbors:["nineveh","kirkuk","anbar","baghdad","diyala"]},
  {id:"diyala",name:"ديالى",country:"IQ",x:900,y:300,neighbors:["sulaymaniyah","kirkuk","salah_ad_din","baghdad","wasit"]},
  {id:"baghdad",name:"بغداد",country:"IQ",x:820,y:365,neighbors:["anbar","salah_ad_din","diyala","wasit","babylon"]},
  {id:"wasit",name:"واسط",country:"IQ",x:900,y:430,neighbors:["diyala","baghdad","babylon","qadisiyyah","maysan"]},
  {id:"babylon",name:"بابل",country:"IQ",x:790,y:440,neighbors:["baghdad","wasit","karbala","qadisiyyah","najaf"]},
  {id:"karbala",name:"كربلاء",country:"IQ",x:710,y:475,neighbors:["anbar","babylon","najaf"]},
  {id:"najaf",name:"النجف",country:"IQ",x:730,y:535,neighbors:["anbar","babylon","karbala","qadisiyyah"]},
  {id:"qadisiyyah",name:"القادسية",country:"IQ",x:820,y:525,neighbors:["najaf","babylon","wasit","muthanna"]},
  {id:"muthanna",name:"المثنى",country:"IQ",x:800,y:600,neighbors:["qadisiyyah","dhi_qar"]},
  {id:"dhi_qar",name:"ذي قار",country:"IQ",x:900,y:560,neighbors:["muthanna","maysan","basra"]},
  {id:"maysan",name:"ميسان",country:"IQ",x:960,y:465,neighbors:["wasit","dhi_qar","basra"]},
  {id:"basra",name:"البصرة",country:"IQ",x:950,y:610,neighbors:["dhi_qar","maysan"]}
];
export const PROVINCE_BY_ID = Object.fromEntries(PROVINCES.map(p => [p.id,p])) as Record<string,ProvinceDefinition>;
export const CAPITAL_PROVINCE: Record<Country,string> = {SY:"damascus",IQ:"baghdad"};
export function validateProvinceGraph(): boolean {
  return PROVINCES.every(p => p.neighbors.every(id => !!PROVINCE_BY_ID[id] && PROVINCE_BY_ID[id].neighbors.includes(p.id)));
}
