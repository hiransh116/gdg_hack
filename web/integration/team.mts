import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, GoogleAuthProvider, signInWithCredential, signOut } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, onSnapshot, query, where, serverTimestamp, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { executeSparkAction } from '../src/app/spark-actions.ts';
import {createRequire} from 'node:module';

async function eventually(check:()=>boolean, label:string) {
  const until=Date.now()+15000;
  while(!check()) {
    if(Date.now()>until) assert.fail(`Timed out: ${label}`);
    await new Promise(resolve=>setTimeout(resolve,50));
  }
}

test('four Google-emulator accounts retain private carts and receive shared pool updates through pickup', async()=>{
  const projectId='demo-cartsync';
  const run=crypto.randomUUID();
  const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080,rules:await readFile(new URL('../../firestore.rules',import.meta.url),'utf8')}});
  const products=Array.from({length:6},(_,i)=>({id:`team-${run}-${i}`,pricePaise:1000+i*100}));
  const pointId=`team-${run}`;
  await env.withSecurityRulesDisabled(async context=>{
    const {doc,setDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');
    for(const product of products) await setDoc(doc(context.firestore(),'catalog',product.id),{available:true,merchantId:'demo-store',pricePaise:product.pricePaise});
  });
  const users=Array.from({length:4},(_,i)=>{
    const app=initializeApp({projectId,apiKey:'demo-api-key',authDomain:'demo-cartsync.firebaseapp.com'},`team-${run}-${i}`);
    const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
    const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',8080);
    // Firebase's documented Auth-emulator mock identity; never used against production.
    const credential=GoogleAuthProvider.credential(JSON.stringify({sub:`team-${run}-${i}`,email:`team-${run}-${i}@example.test`,email_verified:true,name:`Test member ${i+1}`}));
    return {app,auth,db,credential,uid:'',call:(name:string,data:unknown)=>executeSparkAction(db,auth.currentUser!,name,data)};
  });
  const unsubscribe:(()=>void)[]=[];
  const updates=new Map<string,any[]>();
  const errors:Error[]=[];
  const poolId=`team-${run}`;
  try {
    for(const [index,member] of users.entries()) {
      const result=await signInWithCredential(member.auth,member.credential);
      process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
      const req=createRequire(new URL('../../functions/package.json',import.meta.url));
      const adminApp=req('firebase-admin/app');
      const admin=adminApp.getApps().length?adminApp.getApps()[0]:adminApp.initializeApp({projectId});
      await req('firebase-admin/auth').getAuth(admin).setCustomUserClaims(result.user.uid,{cartsyncTeam:true,cartsyncPickupTag:`owner-${result.user.uid}`});
      await result.user.getIdToken(true);
      member.uid=result.user.uid; assert.equal(result.user.emailVerified,true);
      await member.call('ensureProfile',{});
      for(const product of products) await member.call('changeCart',{productId:product.id,delta:1,requestId:crypto.randomUUID()});
      if(index>0) await member.call('changeCart',{productId:products[0].id,delta:1,requestId:crypto.randomUUID()});
      unsubscribe.push(onSnapshot(query(collection(member.db,'groups'),where('memberIds','array-contains',member.uid)),snapshot=>updates.set(member.uid,snapshot.docs.map(d=>({id:d.id,...d.data()}))),error=>errors.push(error)));
    }
    assert.equal(new Set(users.map(u=>u.uid)).size,4);
    const returning=users[3]; const originalUid=returning.uid;
    unsubscribe[3]();
    await signOut(returning.auth);
    await assertFails(getDocFromServer(doc(returning.db,'carts',returning.uid)));
    assert.equal((await signInWithCredential(returning.auth,returning.credential)).user.uid,originalUid);
    unsubscribe.push(onSnapshot(query(collection(returning.db,'groups'),where('memberIds','array-contains',returning.uid)),snapshot=>updates.set(returning.uid,snapshot.docs.map(d=>({id:d.id,...d.data()}))),error=>errors.push(error)));
    assert.equal((await getDocFromServer(doc(returning.db,'carts',returning.uid))).data()!['items'][products[0].id],2);
    const [host,...guests]=users;
    const pin={pickupPointId:pointId,label:'Four-member map pickup',lat:22.52,lng:75.92};
    await host.call('createPickupPoint',pin);
    await host.call('createPickupPoint',pin);
    const point=(await getDocFromServer(doc(guests[0].db,'pickupPoints',pointId))).data()!;
    assert.equal(point['label'],'Shared pickup area');assert.ok(!('createdBy' in point));assert.ok(!('lat' in point));
    await assertFails(getDocFromServer(doc(guests[0].db,'privatePickupPoints',pointId)));
    await assert.rejects(host.call('createPickupPoint',{...pin,pickupPointId:`invalid-${run}`,lat:91}),/coordinates/i);
    await assertFails(setDoc(doc(guests[0].db,'pickupPoints',pointId),{...point,label:'Overwrite another pickup'}));
    await assertFails(setDoc(doc(guests[0].db,'pickupPoints',`invalid-${run}`),{
      label:'Invalid coordinates',lat:91,lng:75.92,active:true,createdBy:guests[0].uid,createdAt:serverTimestamp(),
    }));
    await assertFails(getDocFromServer(doc(guests[0].db,'carts',host.uid)));
    await host.call('createPool',{pickupPointId:pointId,requestId:poolId});
    await Promise.all(guests.map(member=>member.call('joinPool',{poolId})));
    assert.equal((await getDocFromServer(doc(guests[0].db,'privatePickupPoints',pointId))).data()!['lat'],pin.lat);
    await eventually(()=>users.every(u=>updates.get(u.uid)?.find(g=>g.id===poolId)?.memberIds.length===4),'four real-time member views');
    const group=(await getDocFromServer(doc(host.db,'groups',poolId))).data()!;
    assert.equal(group['subtotalPaise'],4*products.reduce((n,p)=>n+p.pricePaise,0)+3*products[0].pricePaise);
    for(const member of users) {
      assert.equal((await getDocFromServer(doc(member.db,'carts',member.uid))).data()!['activeGroupId'],poolId);
      await assert.rejects(member.call('changeCart',{productId:products[0].id,delta:1,requestId:crypto.randomUUID()}),/pool/i);
    }
    await assert.rejects(guests[0].call('updateOrderStatus',{poolId,state:'ORDERED'}),/host/i);
    await guests[1].call('leavePool',{poolId});
    await assertFails(getDocFromServer(doc(guests[1].db,'privatePickupPoints',pointId)));
    await eventually(()=>updates.get(host.uid)?.find(g=>g.id===poolId)?.memberIds.length===3,'leave broadcast');
    assert.ok(!(await getDocFromServer(doc(guests[1].db,'carts',guests[1].uid))).data()!['activeGroupId']);
    await guests[1].call('joinPool',{poolId});
    await host.call('updateOrderStatus',{poolId,state:'ORDERED'});
    await host.call('updateOrderStatus',{poolId,state:'READY'});
    await assert.rejects(host.call('updateOrderStatus',{poolId,state:'COMPLETED'}),/pickup/i);
    for(const member of users) await host.call('confirmPickup',{poolId,memberId:member.uid});
    await host.call('updateOrderStatus',{poolId,state:'COMPLETED'});
    await eventually(()=>users.every(u=>updates.get(u.uid)?.find(g=>g.id===poolId)?.state==='COMPLETED'),'completion broadcast');
    await assertFails(getDocFromServer(doc(guests[0].db,'privatePickupPoints',pointId)));
    await updateDoc(doc(guests[0].db,'groups',poolId),{[`memberCarts.${guests[0].uid}`]:{items:{},subtotalPaise:0},updatedAt:serverTimestamp()});
    await assertFails(updateDoc(doc(guests[0].db,'groups',poolId),{[`memberCarts.${host.uid}`]:{items:{},subtotalPaise:0},updatedAt:serverTimestamp()}));
    for(const member of users) {
      const cart=(await getDocFromServer(doc(member.db,'carts',member.uid))).data()!;
      assert.deepEqual(cart['items'],{});assert.ok(!cart['activeGroupId']);
      await member.call('changeCart',{productId:products[0].id,delta:1,requestId:crypto.randomUUID()});
    }
    assert.deepEqual(errors,[]);
  } finally {
    unsubscribe.forEach(stop=>stop());
    await Promise.all(users.map(u=>deleteApp(u.app)));
    await env.cleanup();
  }
});

test('verified outsiders cannot read team data or write financial records',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-cartsync',firestore:{host:'127.0.0.1',port:8080,rules:await readFile(new URL('../../firestore.rules',import.meta.url),'utf8')}});
 try{
  const outsider=env.authenticatedContext('outsider',{email_verified:true}).firestore();
  const {doc,getDoc,setDoc}=await import('../../node_modules/firebase/firestore/dist/index.mjs');
  for(const path of ['catalog/milk','lobby/test','pickupPoints/library','users/outsider','carts/outsider'])await assertFails(getDoc(doc(outsider,path)));
  const member=env.authenticatedContext('member',{email_verified:true,cartsyncTeam:true}).firestore();
  for(const path of ['paymentIntents/fake','paymentPools/fake','paymentSecrets/fake','paymentJobs/fake','paymentHosts/member'])await assertFails(setDoc(doc(member,path),{uid:'member',state:'captured',amountPaise:1}));
 }finally{await env.cleanup();}
});
