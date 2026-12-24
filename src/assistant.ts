import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {Buffer} from "node:buffer";
import type {ModelRunner, Part} from "./extract.ts";
import {validateShape} from "./validation.ts";

const schema=JSON.parse(readFileSync(new URL("../contracts/cart-assistant.schema.json",import.meta.url),"utf8"));
const prompt=readFileSync(new URL("../prompts/cart-assistant.txt",import.meta.url),"utf8");
export type RequestedItem={name:string;brand:string|null;packSize:string|null;quantity:number|null};
export type Intent={transcript:string;action:"ADD_ITEMS"|"UNSUPPORTED";items:RequestedItem[]};
export type Product={id:string;merchantId:string;name:string;brand:string|null;packSize:string;aliases:string[];observedPricePaise:number|null;priceObservedAt:string|null};
export type AssistantInput={kind:"text";text:string}|{kind:"audio";bytes:Uint8Array;mimeType:string};

function audioValid(bytes:Uint8Array,mime:string){
  const b=Buffer.from(bytes);
  if(b.length<12||b.length>5*1024*1024)return false;
  if(mime==="audio/wav")return b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WAVE";
  if(mime==="audio/webm")return b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]));
  if(mime==="audio/ogg")return b.toString("ascii",0,4)==="OggS";
  if(mime==="audio/mp3")return b.toString("ascii",0,3)==="ID3"||(b[0]===255&&(b[1]&224)===224);
  if(mime==="audio/m4a")return b.toString("ascii",4,8)==="ftyp";
  return false;
}
export async function understandRequest(input:AssistantInput,run:ModelRunner){
  const parts:Part[]=[{type:"text",text:prompt}];
  if(input.kind==="text"){
    if(!input.text?.trim()||input.text.length>4000)return {status:"INVALID_INPUT" as const};
    parts.push({type:"text",text:input.text});
  }else{
    if(!audioValid(input.bytes,input.mimeType))return {status:"INVALID_INPUT" as const};
    parts.push({type:"audio",data:Buffer.from(input.bytes).toString("base64"),mime_type:input.mimeType});
  }
  let raw:string;
  try{raw=await run(parts,schema);}catch{return {status:"MANUAL_REQUIRED" as const,message:"Gemini unavailable. Retry or enter products manually."};}
  try{
    if(raw.length>32_000)throw Error();
    const intent=JSON.parse(raw) as Intent;
    validateShape(intent,schema);
    if(!["ADD_ITEMS","UNSUPPORTED"].includes(intent.action)||intent.items.length>20||intent.items.some(i=>i.quantity!==null&&(i.quantity<1||i.quantity>100)))throw Error();
    if(intent.action==="UNSUPPORTED"&&intent.items.length)throw Error();
    return {status:"PARSED" as const,intent};
  }catch{return {status:"INVALID_MODEL_OUTPUT" as const};}
}

const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}.]+/gu," ").trim().replace(/\s+/g," ");
const pack=(s:string)=>norm(s).replace(/\s/g,"");
export function matchRequest(item:RequestedItem,products:Product[],merchantId:string){
  const query=norm(item.name);
  const candidates=products.filter(p=>{
    if(p.merchantId!==merchantId)return false;
    if(item.brand&&norm(p.brand??"")!==norm(item.brand))return false;
    if(item.packSize&&pack(p.packSize)!==pack(item.packSize))return false;
    return [p.name,...p.aliases].some(label=>norm(label)===query || query.split(" ").every(word=>norm(label).split(" ").includes(word)));
  });
  const status=item.quantity===null?"MISSING_QUANTITY":candidates.length===0?"NO_MATCH":candidates.length>1?"CHOOSE_PRODUCT":"MATCHED";
  return {request:item,status,candidates};
}
export type Cart={version:number;items:{productId:string;quantity:number}[]};
export type Proposal={id:string;merchantId:string;cartVersion:number;createdAt:string;expiresAt:string;transcript:string;rows:ReturnType<typeof matchRequest>[]};
export type LocalState={cart:Cart;merchantId:string;proposals:Record<string,Proposal>;applied:Record<string,number>};
export function makeProposal(intent:Intent,products:Product[],state:LocalState):Proposal{
  if(intent.action!=="ADD_ITEMS"||!intent.items.length)throw Error("Only explicit add requests are supported.");
  return {id:randomUUID(),merchantId:state.merchantId,cartVersion:state.cart.version,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+15*60_000).toISOString(),transcript:intent.transcript,rows:intent.items.map(i=>matchRequest(i,products,state.merchantId))};
}
export function confirmProposal(state:LocalState,id:string,products:Product[]):LocalState{
  if(Object.hasOwn(state.applied,id))return state;
  const p=state.proposals[id];
  if(!p||p.merchantId!==state.merchantId||Date.parse(p.expiresAt)<Date.now())throw Error("Proposal missing or expired. Submit again.");
  if(p.cartVersion!==state.cart.version)throw Error("Cart changed. Submit again and review the new proposal.");
  if(p.rows.some(r=>r.status!=="MATCHED"||r.request.quantity===null||r.candidates.length!==1))throw Error("Resolve missing quantities or ambiguous products before confirming.");
  const next=structuredClone(state);
  for(const row of p.rows){
    const current=matchRequest(row.request,products,state.merchantId);
    if(current.status!=="MATCHED"||current.candidates[0].id!==row.candidates[0].id)throw Error("Catalog changed. Submit again.");
    const q=row.request.quantity!;
    if(!Number.isInteger(q)||q<1||q>100)throw Error("Invalid quantity.");
    const existing=next.cart.items.find(i=>i.productId===current.candidates[0].id);
    if(existing){if(existing.quantity+q>100)throw Error("Cart quantity limit exceeded.");existing.quantity+=q;}
    else next.cart.items.push({productId:current.candidates[0].id,quantity:q});
  }
  next.cart.version++;
  next.applied[id]=next.cart.version;
  return next;
}
