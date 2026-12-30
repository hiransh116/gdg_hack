import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomInt} from 'node:crypto';
import {createRequire} from 'node:module';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {initializeApp,deleteApp} from 'firebase/app';
import {connectFirestoreEmulator,getFirestore,doc,getDocFromServer,getDocs,collection,setDoc,updateDoc,deleteDoc,serverTimestamp,writeBatch} from 'firebase/firestore';
import type {User} from 'firebase/auth';
import {saveUpiProfile,publishUpiBill,updateUpiEntry} from '../src/app/upi-actions.ts';
import {allocateReceipt,bankReference,profileInput,rupeesToPaise,upiLink} from '../src/app/upi-models.ts';

test('UPI input validation, exact paise allocation and safe encoded links',()=>{
 assert.equal(rupeesToPaise('523.50'),52350);assert.throws(()=>rupeesToPaise('5.999'));assert.throws(()=>rupeesToPaise('-10'));assert.throws(()=>profileInput('javascript:bad','Bad'));
 assert.equal(bankReference(' 123456789012 '),'123456789012');assert.throws(()=>bankReference('UPI12345'));
 const group={hostId:'a',memberIds:['a','b','c','d'],subtotalPaise:10,memberCarts:{a:{subtotalPaise:1},b:{subtotalPaise:2},c:{subtotalPaise:3},d:{subtotalPaise:4}}};
 for(let total=100;total<400;total++){const a=allocateReceipt(group,total);assert.equal(Object.values(a).reduce((s,n)=>s+n,0),total);assert.ok(Object.values(a).every(Number.isInteger));assert.equal(a.b,Math.floor(total*2/10));}
 const link=new URL(upiLink({upiId:'test@bank',payeeName:'Test & Member'},12345,'bill-ref','Shared purchase'));
 assert.equal(link.protocol,'upi:');assert.equal(link.searchParams.get('am'),'123.45');assert.equal(link.searchParams.get('pa'),'test@bank');assert.equal(link.searchParams.get('pn'),'Test & Member');assert.equal(link.searchParams.get('cu'),'INR');
});

test('a real locally generated QR decodes to the exact UPI request',()=>{
 const req=createRequire(new URL('../package.json',import.meta.url)),QRCode=req('qrcode'),decode=req('jsqr');
 const uri=upiLink({upiId:'pilot@bank',payeeName:'Pilot Host'},54321,'CSQRtest','Shared purchase');
 const qr=QRCode.create(uri,{errorCorrectionLevel:'M'}),scale=6,margin=4,size=(qr.modules.size+margin*2)*scale,pixels=new Uint8ClampedArray(size*size*4).fill(255);
 for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(y,x))for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){const offset=(((y+margin)*scale+dy)*size+(x+margin)*scale+dx)*4;pixels[offset]=pixels[offset+1]=pixels[offset+2]=0;}
 assert.equal(decode(pixels,size,size)?.data,uri);
});

test('four-member direct UPI receipt, verification, unique references, refund and audit security',async()=>{
 const projectId='demo-cartsync',run=crypto.randomUUID(),poolId=`upi-${run}`;
 const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080,rules:await readFile(new URL('../../firestore.rules',import.meta.url),'utf8')}});
 const users=Array.from({length:6},(_,i)=>{
  const uid=`upi-${run}-${i}`,app=initializeApp({projectId},uid),db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:uid,email_verified:true,cartsyncTeam:i!==4,auth_time:i===5?1:Math.floor(Date.now()/1000)}});
  return {uid,app,db,user:{uid} as User};
 });
 const [host,a,b,c,outsider,stale]=users;
 const members=[host,a,b,c],group={hostId:host.uid,memberIds:members.map(u=>u.uid),state:'OPEN',subtotalPaise:190000,memberCarts:Object.fromEntries(members.map((u,i)=>[u.uid,{items:{milk:i+1},subtotalPaise:[60000,35000,45000,50000][i]}]))};
 // Synthetic emulator receipt only; no real purchase or bank transaction is performed.
 const receipt='data:image/jpeg;base64,/9j/2Q==',total=211137;
 const paymentRef=String(randomInt(100000000000,1000000000000)),refundRef=String(randomInt(100000000000,1000000000000)),secondRef=String(randomInt(100000000000,1000000000000));
 const action=(actor:typeof host,payer:typeof host,name:any,input:any={})=>updateUpiEntry(actor.db,actor.user,poolId,payer.uid,name,input);
 const entry=async(user:typeof host,payer=user)=>(await getDocFromServer(doc(user.db,'upiEntries',poolId,'members',payer.uid))).data()!;
 try{
  await env.withSecurityRulesDisabled(async ctx=>{const{doc,setDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');await setDoc(doc(ctx.firestore(),'groups',poolId),group);});
  await assert.rejects(saveUpiProfile(stale.db,stale.user,'stale@bank','Stale Member'));
  await assert.rejects(saveUpiProfile(outsider.db,outsider.user,'outsider@bank','Outsider'));
  await saveUpiProfile(host.db,host.user,'HOST@bank','Host Member');
  await assertFails(getDocFromServer(doc(a.db,'upiProfiles',host.uid)));
  await assert.rejects(publishUpiBill(host.db,host.user,poolId,total,receipt),/placing/i);
  await env.withSecurityRulesDisabled(async ctx=>{const{doc,updateDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');await updateDoc(doc(ctx.firestore(),'groups',poolId),{state:'ORDERED'});});
  await assert.rejects(publishUpiBill(a.db,a.user,poolId,total,receipt));
  await assert.rejects(publishUpiBill(host.db,host.user,poolId,total,'data:image/svg+xml;base64,AAAA'));
  async function forgeBill(changeAmounts:boolean,omitReceipt:boolean){
   const amounts=allocateReceipt(group,total);if(changeAmounts){amounts[a.uid]++;amounts[host.uid]--;}
   const batch=writeBatch(host.db);
   batch.set(doc(host.db,'upiBills',poolId),{poolId,hostId:host.uid,memberIds:group.memberIds,upiId:'host@bank',payeeName:'Host Member',totalPaise:total,memberAmounts:amounts,method:'proportional-cart-v1',verification:'MANUAL',createdAt:serverTimestamp()});
   if(!omitReceipt)batch.set(doc(host.db,'upiReceipts',poolId),{poolId,hostId:host.uid,imageData:receipt,createdAt:serverTimestamp()});
   for(const u of [a,b,c])batch.set(doc(host.db,'upiEntries',poolId,'members',u.uid),{billId:poolId,payerId:u.uid,hostId:host.uid,amountPaise:amounts[u.uid],status:'PENDING',paymentReference:'',refundReference:'',refundUpiId:'',refundPayeeName:'',refundSent:false,refundReason:'',reviewNote:'',revision:0,lastEventId:'',verification:'MANUAL',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
   await assertFails(batch.commit());
  }
  await forgeBill(true,false);await forgeBill(false,true);
  await publishUpiBill(host.db,host.user,poolId,total,receipt);
  const bill=(await getDocFromServer(doc(a.db,'upiBills',poolId))).data()!;
  assert.deepEqual(bill['memberAmounts'],allocateReceipt(group,total));assert.equal(bill['verification'],'MANUAL');
  await assert.rejects(publishUpiBill(host.db,host.user,poolId,total,receipt),/frozen/);
  await assertFails(updateDoc(doc(host.db,'upiBills',poolId),{upiId:'redirect@bank'}));
  await saveUpiProfile(host.db,host.user,'newhost@bank','Host Member');
  assert.equal((await getDocFromServer(doc(a.db,'upiBills',poolId))).data()!['upiId'],'host@bank');
  await assertFails(getDocFromServer(doc(outsider.db,'upiBills',poolId)));
  await assertFails(getDocFromServer(doc(stale.db,'upiBills',poolId)));
  await assertFails(getDocFromServer(doc(outsider.db,'upiReceipts',poolId)));
  assert.equal((await getDocFromServer(doc(a.db,'upiReceipts',poolId))).data()!['imageData'],receipt);
  await assertFails(getDocFromServer(doc(b.db,'upiEntries',poolId,'members',a.uid)));
  assert.equal((await getDocs(collection(host.db,'upiEntries',poolId,'members'))).size,3);
  await assertFails(getDocs(collection(a.db,'upiEntries',poolId,'members')));
  const pending=await entry(a);upiLink({upiId:bill['upiId'],payeeName:bill['payeeName']},pending['amountPaise'],'ref','Test');assert.equal((await entry(a))['status'],'PENDING');
  await assertFails(updateDoc(doc(a.db,'upiEntries',poolId,'members',a.uid),{status:'PAID',updatedAt:serverTimestamp()}));
  const duplicated=await Promise.allSettled([action(a,a,'SUBMIT_PAYMENT',{reference:paymentRef}),action(b,b,'SUBMIT_PAYMENT',{reference:paymentRef})]);
  assert.equal(duplicated.filter(r=>r.status==='fulfilled').length,1);
  const winner=(await entry(a))['status']==='AWAITING_VERIFICATION'?a:b,loser=winner===a?b:a;
  assert.equal((await entry(loser))['status'],'PENDING');
  async function forgeAction(actor:typeof host,payer:typeof host,actionName:string,status:string,change:any={}){
   const old=await entry(actor,payer),batch=writeBatch(actor.db),eventId=crypto.randomUUID();
   batch.update(doc(actor.db,'upiEntries',poolId,'members',payer.uid),{...change,status,reviewNote:'forged attestation',revision:old['revision']+1,lastEventId:eventId,updatedAt:serverTimestamp()});
   batch.set(doc(actor.db,'upiEntries',poolId,'members',payer.uid,'events',eventId),{actorId:actor.uid,from:old['status'],to:status,action:actionName,reference:'',note:'forged attestation',revision:old['revision']+1,at:serverTimestamp()});
   await assertFails(batch.commit());
  }
  await forgeAction(winner,winner,'APPROVE_PAYMENT','PAID');
  await forgeAction(host,winner,'APPROVE_PAYMENT','PAID',{verification:'BANK_VERIFIED'});
  await assert.rejects(action(winner,winner,'APPROVE_PAYMENT'));
  await assert.rejects(action(c,winner,'REJECT_PAYMENT',{note:'Not host'}));
  await assertFails(updateDoc(doc(host.db,'upiEntries',poolId,'members',winner.uid),{amountPaise:1}));
  await action(host,winner,'REJECT_PAYMENT',{note:'Cannot locate reference yet'});
  await assert.rejects(action(winner,winner,'SUBMIT_PAYMENT',{reference:paymentRef}));
  await action(host,winner,'APPROVE_PAYMENT',{note:'Checked bank credit manually'});
  await assert.rejects(action(host,winner,'APPROVE_PAYMENT'));
  assert.equal((await entry(winner))['status'],'PAID');
  await action(winner,winner,'REQUEST_REFUND',{note:'Purchase returned',upiId:'payer@bank',payeeName:'Original Payer'});
  await forgeAction(host,winner,'SET_REFUND_DESTINATION','REFUND_PENDING',{refundUpiId:'wrong@bank',refundPayeeName:'Wrong Person'});
  await assertFails(updateDoc(doc(host.db,'upiEntries',poolId,'members',winner.uid),{refundUpiId:'wrong@bank'}));
  await assert.rejects(action(winner,winner,'CONFIRM_REFUND'));
  const refundClaims=await Promise.allSettled([action(host,winner,'SEND_REFUND',{reference:refundRef}),action(host,winner,'SEND_REFUND',{reference:refundRef})]);assert.equal(refundClaims.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await entry(winner))['status'],'REFUND_PENDING');
  await forgeAction(host,winner,'CONFIRM_REFUND','REFUNDED');
  await assert.rejects(action(host,winner,'CONFIRM_REFUND'));
  await action(winner,winner,'CONFIRM_REFUND');assert.equal((await entry(winner))['status'],'REFUNDED');
  await action(loser,loser,'SUBMIT_PAYMENT',{reference:secondRef});await action(host,loser,'APPROVE_PAYMENT');
  await action(host,loser,'REQUEST_REFUND',{note:'Refund arranged'});
  await assert.rejects(action(host,loser,'SET_REFUND_DESTINATION',{upiId:'wrong@bank',payeeName:'Wrong Person'}));
  await action(loser,loser,'SET_REFUND_DESTINATION',{upiId:'member@bank',payeeName:'Member Payer'});
  await action(host,loser,'CANCEL_REFUND',{note:'Destination entered incorrectly; request again'});
  assert.equal((await entry(loser))['status'],'PAID');
  const history=await getDocs(collection(winner.db,'upiEntries',poolId,'members',winner.uid,'events'));
  assert.equal(history.size,6);const first=history.docs[0];
  await assertFails(updateDoc(doc(host.db,'upiEntries',poolId,'members',winner.uid,'events',first.id),{note:'Edited'}));
  await assertFails(deleteDoc(doc(winner.db,'upiEntries',poolId,'members',winner.uid)));
  await assertFails(getDocs(collection(c.db,'upiEntries',poolId,'members',winner.uid,'events')));
  await assertFails(setDoc(doc(host.db,'upiReferences',paymentRef),{createdBy:host.uid}));
  assert.equal((await entry(winner))['verification'],'MANUAL');
 }finally{await Promise.all(users.map(u=>deleteApp(u.app)));await env.cleanup();}
});
