import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {Payments} from './service.mjs';

// Fake provider is injected ONLY by tests. Production always imports the Razorpay adapter.
process.env.FIRESTORE_EMULATOR_HOST='127.0.0.1:8080';
async function fixture(){
 const app=initializeApp({projectId:`demo-pay-${crypto.randomUUID().slice(0,8)}`},crypto.randomUUID()),db=getFirestore(app),poolId=`pay-${crypto.randomUUID()}`,host=`host-${crypto.randomUUID()}`,guest=`guest-${crypto.randomUUID()}`;
 const captured=new Map(),orders=new Map(),refunds=new Map(),transfers=new Map();let seq=0;
 const calls={orders:0,refunds:0,transfers:0};
 const provider={
  createOrder:async data=>{calls.orders++;const order={...data,id:`order_${++seq}`};orders.set(order.id,order);return order;},
  payment:async id=>{assert.ok(captured.has(id));return captured.get(id);},
  account:async id=>({id}),routeProduct:async(_account,id)=>({id,product_name:'route',activation_status:'activated'}),
  orderPayments:async orderId=>({items:[...captured.values()].filter(p=>p.order_id===orderId)}),
  verifyCheckout:(_o,_p,s)=>s==='valid-test-signature',verifyWebhook:(_raw,s)=>s==='valid-test-signature',
  refund:async(paymentId,data)=>{calls.refunds++;const r={...data,id:`rfnd_${++seq}`,status:'processed'};refunds.set(paymentId,[...(refunds.get(paymentId)||[]),r]);return r;},
  refunds:async id=>({items:refunds.get(id)||[]}),
  transfer:async(paymentId,data)=>{calls.transfers++;const t={...data,recipient:data.account,id:`trf_${++seq}`,status:'processed'};transfers.set(paymentId,[...(transfers.get(paymentId)||[]),t]);return {items:[t]};},
  transfers:async id=>({items:transfers.get(id)||[]}),
 };
 const service=new Payments(db,provider,{mode:'test',keyId:'rzp_test_fixture'});
 const deadline=Date.now()+600000;
 await db.doc(`groups/${poolId}`).set({hostId:host,memberIds:[host,guest],state:'OPEN',expiresAt:Timestamp.fromMillis(deadline)});
 await db.doc(`lobby/${poolId}`).set({state:'OPEN'});
 for(const uid of [host,guest])await db.doc(`carts/${uid}`).set({activeGroupId:poolId,items:{milk:1}});
 const quote={validUntil:deadline-1000,evidence:'verified-test-merchant-quote',members:[host,guest].map(uid=>({uid,amountPaise:12000,hostAmountPaise:10000}))};
 await db.doc(`paymentHosts/${host}`).set({mode:'test',approved:true,accountId:'acc_test',routeProductId:'accpr_test'});
 await service.quote(poolId,'independent-admin',quote);
 async function pay(uid,id=`pay_${crypto.randomUUID()}`){
  const order=await service.checkout(poolId,uid);
  captured.set(id,{id,order_id:order.orderId,amount:order.amount,currency:'INR',status:'captured',fee:200,tax:36});await service.capture(id);return id;
 }
 return {app,db,service,provider,calls,captured,poolId,host,guest,pay,close:()=>deleteApp(app)};
}
test('concurrent checkout issues one order; invalid signatures and mismatched captures never mark paid',async()=>{
 const f=await fixture();try{
  const results=await Promise.allSettled([f.service.checkout(f.poolId,f.host),f.service.checkout(f.poolId,f.host)]);
  assert.ok(results.some(r=>r.status==='fulfilled'));assert.equal(f.calls.orders,1);
  assert.equal(new Set(results.filter(r=>r.status==='fulfilled').map(r=>r.value.orderId)).size,1);
  const order=await f.service.checkout(f.poolId,f.host);assert.equal(f.calls.orders,1);
  await assert.rejects(f.service.checkout(f.poolId,'outsider'));
  await assert.rejects(f.service.verify(f.poolId,f.host,'pay_bad','wrong'));
  f.captured.set('pay_bad',{id:'pay_bad',order_id:order.orderId,currency:'INR',amount:1,status:'captured'});
  await assert.rejects(f.service.capture('pay_bad'));
  assert.equal((await f.service.intent(f.poolId,f.host).get()).data().state,'awaiting_payment');
 }finally{await f.close();}
});
test('duplicate and missed webhooks reconcile once; cancellation refunds every captured member once',async()=>{
 const f=await fixture();try{
  const id=await f.pay(f.host);await f.pay(f.guest);
  const raw=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{id}}}});
  await assert.rejects(f.service.webhook(raw,'bad','bad-event'));
  await f.service.webhook(raw,'valid-test-signature','event-1');await f.service.webhook(raw,'valid-test-signature','event-1');
  assert.equal((await f.service.pool(f.poolId).get()).data().state,'funded');
  await f.service.cancel(f.poolId,f.host);await f.service.cancel(f.poolId,f.host);await f.service.tick();await f.service.tick();
  assert.equal(f.calls.refunds,2);
  for(const uid of [f.host,f.guest])assert.equal((await f.service.intent(f.poolId,uid).get()).data().state,'refunded');
 }finally{await f.close();}
});
test('late capture after cancellation is automatically refunded and duplicate capture preserves the primary payment',async()=>{
 const f=await fixture();try{
  const order=await f.service.checkout(f.poolId,f.host);await f.service.cancel(f.poolId,f.host);
  f.captured.set('pay_late',{id:'pay_late',order_id:order.orderId,currency:'INR',amount:12000,status:'captured'});
  await f.service.tick();await f.service.tick();assert.equal(f.calls.refunds,1);
  assert.equal((await f.service.intent(f.poolId,f.host).get()).data().state,'refunded');
 }finally{await f.close();}
 const g=await fixture();try{
  const first=await g.pay(g.host);const original=g.captured.get(first);
  g.captured.set('pay_secondary',{...original,id:'pay_secondary'});await g.service.capture('pay_secondary');
  const jobs=await g.db.collection('paymentJobs').where('poolId','==',g.poolId).get();for(const j of jobs.docs)await g.service.processJob(j.ref);
  assert.equal(g.calls.refunds,1);assert.equal((await g.service.intent(g.poolId,g.host).get()).data().state,'captured');
 }finally{await g.close();}
});
test('only independent approval releases funds; ambiguous transfers reconcile without sending twice',async()=>{
 const f=await fixture();try{
  await f.pay(f.host);await f.pay(f.guest);
  await f.db.doc(`paymentHosts/${f.host}`).set({mode:'test',approved:true,accountId:'acc_test',routeProductId:'accpr_test'});
  await assert.rejects(f.service.approveOrder(f.poolId,f.host,'verified-order-reference'));
  await assert.rejects(f.service.approveOrder(f.poolId,'independent-admin',''));
  await f.service.approveOrder(f.poolId,'independent-admin','verified-order-reference');
  await assert.rejects(f.service.approveOrder(f.poolId,'independent-admin','verified-order-reference'));
  await assert.rejects(f.service.cancel(f.poolId,f.host));
  const original=f.provider.transfer;
  f.provider.transfer=async(...args)=>{await original(...args);throw new Error('Simulated test-only lost response');};
  const jobs=await f.db.collection('paymentJobs').where('poolId','==',f.poolId).get();
  for(const j of jobs.docs){await Promise.all([f.service.processJob(j.ref),f.service.processJob(j.ref)]);await f.service.reconcileJob(j.ref);await f.service.processJob(j.ref);}
  assert.equal(f.calls.transfers,2);
  for(const uid of [f.host,f.guest])assert.equal((await f.service.intent(f.poolId,uid).get()).data().state,'transferred');
 }finally{await f.close();}
});
