import {readFileSync,writeFileSync,mkdirSync,openSync,closeSync,unlinkSync,renameSync,existsSync} from "node:fs";
import {resolve,extname} from "node:path";
import {geminiRunner} from "./extract.ts";
import {understandRequest,makeProposal,confirmProposal} from "./assistant.ts";
import type {Product,LocalState,AssistantInput} from "./assistant.ts";

const args=process.argv.slice(2);
const arg=(flag:string)=>{const i=args.indexOf(flag);return i<0?undefined:args[i+1];};
const folder=resolve("private-inputs/assistant");
mkdirSync(folder,{recursive:true});
const path=resolve(folder,"state.json");
const catalog=JSON.parse(readFileSync(arg("--catalog")??new URL("../fixtures/assistant-catalog.json",import.meta.url),"utf8")) as Product[];
if(!Array.isArray(catalog)||new Set(catalog.map(p=>p.id)).size!==catalog.length)throw Error("Invalid catalog or duplicate product IDs.");
const fresh=():LocalState=>({merchantId:arg("--merchant")??"demo-store",cart:{version:0,items:[]},proposals:{},applied:{}});
const load=():LocalState=>existsSync(path)?JSON.parse(readFileSync(path,"utf8")):fresh();
function update(fn:(s:LocalState)=>LocalState){
  const lock=resolve(folder,"state.lock");
  const fd=openSync(lock,"wx");
  try{const next=fn(load());writeFileSync(`${path}.tmp`,JSON.stringify(next,null,2));renameSync(`${path}.tmp`,path);return next;}
  finally{closeSync(fd);unlinkSync(lock);}
}
try{
  if(args.includes("--show-cart"))console.log(JSON.stringify(load().cart,null,2));
  else if(arg("--confirm")){
    const id=arg("--confirm")!;
    const s=update(state=>confirmProposal(state,id,catalog));
    console.log(JSON.stringify({status:"ADDED",proposalId:id,cart:s.cart},null,2));
  }else{
    const text=arg("--text"),audio=arg("--audio");
    if(!!text===!!audio)throw Error('Use --text "add 2 Amul milk 500 ml" OR --audio path.wav; then --confirm proposalId. Use --show-cart to inspect.');
    const state=load();
    if(arg("--merchant")&&arg("--merchant")!==state.merchantId)throw Error("Local cart already belongs to another merchant.");
    const mimes:Record<string,string>={".wav":"audio/wav",".mp3":"audio/mp3",".webm":"audio/webm",".ogg":"audio/ogg",".m4a":"audio/m4a"};
    const input:AssistantInput=text?{kind:"text",text}:{kind:"audio",bytes:readFileSync(audio!),mimeType:mimes[extname(audio!).toLowerCase()]??"unsupported"};
    const parsed=await understandRequest(input,geminiRunner(process.env.GEMINI_API_KEY,process.env.GEMINI_CHAT_MODEL??process.env.GEMINI_MODEL??"gemini-3.5-flash-lite"));
    if(parsed.status!=="PARSED"){console.log(JSON.stringify(parsed,null,2));process.exitCode=1;}
    else if(parsed.intent.action!=="ADD_ITEMS"||!parsed.intent.items.length)console.log(JSON.stringify({status:"UNSUPPORTED",message:"Please explicitly request products to add. Remove/replace commands are not supported."}));
    else{
      const proposal=makeProposal(parsed.intent,catalog,state);
      update(current=>{if(current.cart.version!==proposal.cartVersion)throw Error("Cart changed; submit again.");current.proposals[proposal.id]=proposal;return current;});
      console.log(JSON.stringify({status:proposal.rows.every(r=>r.status==="MATCHED")?"CONFIRM_REQUIRED":"CLARIFICATION_REQUIRED",proposal,message:"Check transcript, product, pack and quantity. Clarifications: submit a complete corrected request. Confirm only when every row matches.",catalogSource:"Local prototype catalog; not live merchant inventory."},null,2));
    }
  }
}catch(error){console.error(error instanceof Error?error.message:"Request failed");process.exitCode=1;}
