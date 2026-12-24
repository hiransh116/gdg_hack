import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {understandRequest,makeProposal,confirmProposal,matchRequest} from "../src/assistant.ts";
import type {Product,LocalState,Intent} from "../src/assistant.ts";
const products:Product[]=JSON.parse(readFileSync(new URL("../fixtures/assistant-catalog.json",import.meta.url),"utf8"));
const intent:Intent={transcript:"add two Amul milk 500 ml",action:"ADD_ITEMS",items:[{name:"milk",brand:"Amul",packSize:"500 ml",quantity:2}]};
const state=():LocalState=>({cart:{version:0,items:[]},merchantId:"demo-store",proposals:{},applied:{}});
test("missing quantity, multiple packs and wrong merchant never silently resolve",()=>{
  assert.equal(matchRequest({...intent.items[0],quantity:null},products,"demo-store").status,"MISSING_QUANTITY");
  assert.equal(matchRequest({...intent.items[0],packSize:null},products,"demo-store").status,"CHOOSE_PRODUCT");
  assert.equal(matchRequest(intent.items[0],products,"other").status,"NO_MATCH");
});
test("confirmation adds once, rejects stale/expired proposals and does not partially write",()=>{
  const s=state(),p=makeProposal(intent,products,s);s.proposals[p.id]=p;
  const next=confirmProposal(s,p.id,products);
  assert.equal(next.cart.items[0].quantity,2);assert.equal(s.cart.items.length,0);
  assert.deepEqual(confirmProposal(next,p.id,products),next);
  assert.throws(()=>confirmProposal({...s,cart:{...s.cart,version:1}},p.id,products));
  p.expiresAt="2000-01-01T00:00:00Z";
  assert.throws(()=>confirmProposal(s,p.id,products));
});
test("catalog changes and incomplete requests block confirmation",()=>{
  const s=state(),p=makeProposal(intent,products,s);s.proposals[p.id]=p;
  assert.throws(()=>confirmProposal(s,p.id,[]));
  p.rows[0].status="CHOOSE_PRODUCT";
  assert.throws(()=>confirmProposal(s,p.id,products));
});
test("Gemini is used for text; invalid quantities, malformed output and failures fail closed",async()=>{
  let calls=0;
  const parsed=await understandRequest({kind:"text",text:intent.transcript},async parts=>{calls++;assert.equal(parts[1].type,"text");return JSON.stringify(intent);});
  assert.equal(parsed.status,"PARSED");assert.equal(calls,1);
  assert.equal((await understandRequest({kind:"text",text:"add milk"},async()=>JSON.stringify({...intent,items:[{...intent.items[0],quantity:0}]}))).status,"INVALID_MODEL_OUTPUT");
  assert.equal((await understandRequest({kind:"text",text:"add milk"},async()=>{throw Error();})).status,"MANUAL_REQUIRED");
  assert.equal((await understandRequest({kind:"text",text:"add milk"},async()=>"invalid")).status,"INVALID_MODEL_OUTPUT");
});
test("audio reaches Gemini as inline audio; fake MIME and unsupported files are rejected",async()=>{
  const wav=Buffer.alloc(44);wav.write("RIFF");wav.write("WAVE",8);
  const result=await understandRequest({kind:"audio",bytes:wav,mimeType:"audio/wav"},async parts=>{assert.equal(parts[1].type,"audio");return JSON.stringify(intent);});
  assert.equal(result.status,"PARSED");
  const bad=await understandRequest({kind:"audio",bytes:new Uint8Array(20),mimeType:"audio/wav"},async()=>{throw Error("must not run");});
  assert.equal(bad.status,"INVALID_INPUT");
});
