import {createServer} from 'node:http';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getAppCheck} from 'firebase-admin/app-check';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {configuration,identifier} from './policy.mjs';
import {razorpayProvider} from './provider.mjs';
import {Payments} from './service.mjs';

const config=configuration(process.env);
let service,db;
if(config.mode!=='disabled'){
 initializeApp({projectId:config.projectId});db=getFirestore();service=new Payments(db,razorpayProvider(process.env),config);
}
async function body(req){const chunks=[];let size=0;for await(const part of req){size+=part.length;if(size>32768)throw new Error('Request too large');chunks.push(part);}return Buffer.concat(chunks).toString('utf8');}
async function identity(req){
 const match=/^Bearer (.+)$/.exec(req.headers.authorization||'');if(!match)throw new Error('Unauthorized');
 const token=await getAuth().verifyIdToken(match[1],true);
 if(token.email_verified!==true||token.cartsyncTeam!==true)throw new Error('Unauthorized');
 if(config.requireAppCheck)await getAppCheck().verifyToken(String(req.headers['x-firebase-appcheck']||''));
 // Shared persistent limiter; each backend instance observes the same limit.
 const ref=db.doc(`paymentRateLimits/${token.uid}`),now=Date.now();
 await db.runTransaction(async tx=>{const s=(await tx.get(ref)).data();const fresh=!s||now-s.start>60000;if(!fresh&&s.count>=30)throw new Error('Too many requests');tx.set(ref,{start:fresh?now:s.start,count:fresh?1:s.count+1,expiresAt:Timestamp.fromMillis(now+120000)});});
 return token;
}
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 if(req.headers.origin===config.origin){res.setHeader('Access-Control-Allow-Origin',config.origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type,X-Firebase-AppCheck');res.setHeader('Access-Control-Allow-Methods','POST,GET,OPTIONS');}
 if(req.method==='OPTIONS'){res.writeHead(req.headers.origin===config.origin?204:403);res.end();return;}
 const url=new URL(req.url,'http://localhost');
 if(req.method==='GET'&&url.pathname==='/health'){send(200,{mode:config.mode});return;}
 if(!service){send(503,{error:'Payments are not activated'});return;}
 try{
  if(req.method==='POST'&&url.pathname==='/webhooks/razorpay'){
   const raw=await body(req);await service.webhook(raw,String(req.headers['x-razorpay-signature']||''),String(req.headers['x-razorpay-event-id']||''));send(200,{received:true});return;
  }
  if(req.method!=='POST'||req.headers.origin!==config.origin){send(403,{error:'Forbidden'});return;}
  const actor=await identity(req),input=JSON.parse(await body(req)||'{}'),poolId=identifier(input.poolId);
  if(url.pathname==='/checkout'){send(200,await service.checkout(poolId,actor.uid));return;}
  if(url.pathname==='/verify'){const i=await service.verify(poolId,actor.uid,input.paymentId,input.signature);send(200,{state:i.state});return;}
  if(url.pathname==='/cancel'){await service.cancel(poolId,actor.uid,actor.cartsyncAdmin===true);send(200,{state:'cancelled',refunds:'pending_provider_confirmation'});return;}
  if(actor.cartsyncAdmin!==true){send(403,{error:'Administrator required'});return;}
  if(url.pathname==='/admin/quote'){await service.quote(poolId,actor.uid,input.quote);send(200,{state:'collecting'});return;}
  if(url.pathname==='/admin/approve-order'){await service.approveOrder(poolId,actor.uid,input.proof);send(200,{state:'release_approved'});return;}
  send(404,{error:'Unknown endpoint'});
 }catch(e){
  // Provider exceptions can include credentials/customer details. Never return or log raw exceptions.
  const unauthorized=e?.message==='Unauthorized'||String(e?.code||'').startsWith('auth/');
  send(unauthorized?401:409,{error:unauthorized?'Sign in with an approved account.':'Request could not be completed. Refresh payment status before retrying; contact the project owner if it remains pending.'});
 }
});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(Number(process.env.PORT||8787),'0.0.0.0',()=>console.log(`CartSync payment API: ${config.mode}`));
