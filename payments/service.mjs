import {FieldValue,Timestamp} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {identifier,member,paise,validateQuote,canonicalPayment,releaseAllowed} from './policy.mjs';
const stamp=()=>FieldValue.serverTimestamp();
const digest=s=>createHash('sha256').update(s).digest('hex');

export class Payments {
  constructor(db,provider,config){this.db=db;this.provider=provider;this.config=config;this.mode=config.mode;}
  pool(id){return this.db.doc(`paymentPools/${identifier(id)}`);}
  group(id){return this.db.doc(`groups/${identifier(id)}`);}
  intentId(poolId,uid){return digest(`${this.mode}:${poolId}:${uid}`);}
  intent(poolId,uid){return this.db.doc(`paymentIntents/${this.intentId(poolId,uid)}`);}
  secret(id){return this.db.doc(`paymentSecrets/${id}`);}
  async verifiedHost(uid){
    const host=(await this.db.doc(`paymentHosts/${identifier(uid)}`).get()).data();
    if(host?.mode!==this.mode||host.approved!==true)throw new Error('Host Route onboarding is not approved');
    const [account,product]=await Promise.all([this.provider.account(identifier(host.accountId)),this.provider.routeProduct(identifier(host.accountId),identifier(host.routeProductId))]);
    if(account.id!==host.accountId||product.id!==host.routeProductId||product.product_name!=='route'||product.activation_status!=='activated')throw new Error('Host linked account Route product not activated');
    return host;
  }
  async quote(poolId,actor,input){
    const groupRef=this.group(poolId),poolRef=this.pool(poolId);
    const initial=(await groupRef.get()).data();if(!initial)throw new Error('Pool missing');
    const verified=await this.verifiedHost(initial.hostId);
    await this.db.runTransaction(async tx=>{
      const [g,p,h]=await Promise.all([tx.get(groupRef),tx.get(poolRef),tx.get(this.db.doc(`paymentHosts/${initial.hostId}`))]);const group=g.data();
      if(!group)throw new Error('Pool missing');
      if(group.hostId!==initial.hostId||!h.data()?.approved||h.data()?.accountId!==verified.accountId||h.data()?.routeProductId!==verified.routeProductId)throw new Error('Host approval changed');
      if(actor===group.hostId)throw new Error('An independent admin must verify the quote');
      if(p.exists)throw new Error('A frozen quote already exists');
      validateQuote(group,input);
      tx.create(poolRef,{mode:this.mode,state:'collecting',expiresAt:Timestamp.fromMillis(input.validUntil),memberIds:group.memberIds,hostId:group.hostId,createdAt:stamp()});
      tx.create(this.secret(`quote-${poolId}`),{...input,approvedBy:actor,createdAt:stamp()});
      for(const line of input.members)tx.create(this.intent(poolId,line.uid),{mode:this.mode,poolId,uid:line.uid,amountPaise:paise(line.amountPaise),hostAmountPaise:paise(line.hostAmountPaise),state:'awaiting_payment',createdAt:stamp(),updatedAt:stamp()});
    });
  }
  async checkout(poolId,uid){
    const ref=this.intent(poolId,uid),poolRef=this.pool(poolId);let existing;
    const id=ref.id,secret=this.secret(id);
    await this.db.runTransaction(async tx=>{
      const [p,g,i,s]=await Promise.all([tx.get(poolRef),tx.get(this.group(poolId)),tx.get(ref),tx.get(secret)]);
      const pool=p.data(),intent=i.data();member(g.data(),uid);
      if(pool?.mode!==this.mode||pool.state!=='collecting'||pool.expiresAt.toMillis()<=Date.now()||g.data().state!=='OPEN')throw new Error('Collection unavailable');
      if(!intent||intent.state!=='awaiting_payment')throw new Error('Already paid or awaiting reconciliation');
      if(s.data()?.orderId){existing={...intent,orderId:s.data().orderId};return;}
      if(s.exists)throw new Error('Order creation pending; do not pay again. Contact support.');
      tx.create(secret,{state:'creating',createdAt:stamp()});
    });
    if(existing)return {key:this.config.keyId,mode:this.mode,orderId:existing.orderId,amount:existing.amountPaise,currency:'INR'};
    const intent=(await ref.get()).data();
    // Persist BEFORE the external request. An ambiguous response is never blindly retried.
    const order=await this.provider.createOrder({amount:intent.amountPaise,currency:'INR',receipt:id.slice(0,40),notes:{intentId:id,mode:this.mode}});
    if(order.amount!==intent.amountPaise||order.currency!=='INR')throw new Error('Provider order mismatch; reconcile');
    await this.db.runTransaction(async tx=>{const s=await tx.get(secret);if(s.data()?.orderId&&s.data().orderId!==order.id)throw new Error('Order mismatch');tx.update(secret,{orderId:order.id,state:'created',updatedAt:stamp()});tx.set(this.db.doc(`paymentOrders/${identifier(order.id)}`),{intentId:id,mode:this.mode});});
    return {key:this.config.keyId,mode:this.mode,orderId:order.id,amount:intent.amountPaise,currency:'INR'};
  }
  async verify(poolId,uid,paymentId,signature){
    const ref=this.intent(poolId,uid),s=(await this.secret(ref.id).get()).data();
    if(!s?.orderId||!this.provider.verifyCheckout(s.orderId,identifier(paymentId),signature))throw new Error('Invalid checkout signature');
    await this.capture(paymentId);
    return (await ref.get()).data();
  }
  async capture(paymentId){
    const payment=await this.provider.payment(identifier(paymentId));
    const mapping=(await this.db.doc(`paymentOrders/${identifier(payment.order_id)}`).get()).data();
    if(!mapping||mapping.mode!==this.mode)throw new Error('Unknown payment order');
    const ref=this.db.doc(`paymentIntents/${mapping.intentId}`),secret=this.secret(ref.id);
    await this.db.runTransaction(async tx=>{
      const [i,s]=await Promise.all([tx.get(ref),tx.get(secret)]);const intent=i.data();
      canonicalPayment({...intent,orderId:s.data()?.orderId},payment);
      const [poolSnap,record]=await Promise.all([tx.get(this.pool(intent.poolId)),tx.get(this.db.doc(`paymentReceipts/${payment.id}`))]);
      if(record.exists)return;
      const pool=poolSnap.data();
      const late=pool.mode!==this.mode||pool.state!=='collecting'||pool.expiresAt.toMillis()<=Date.now()||s.data()?.paymentId;
      tx.create(this.db.doc(`paymentReceipts/${payment.id}`),{intentId:ref.id,mode:this.mode,createdAt:stamp()});
      if(late){
        const primary=!s.data()?.paymentId;
        this.queue(tx,payment,intent,'refund',undefined,primary);
        if(primary){tx.update(secret,{paymentId:payment.id});tx.update(ref,{state:'refund_pending',updatedAt:stamp()});}
        return;
      }
      tx.update(secret,{paymentId:payment.id});
      tx.update(ref,{state:'captured',updatedAt:stamp()});
    });
    await this.refreshFunding((await ref.get()).data().poolId);
  }
  queue(tx,payment,intent,type,account,affectsIntent=true){
    const id=digest(`${this.mode}:${type}:${payment.id}`);
    tx.create(this.db.doc(`paymentJobs/${id}`),{type,mode:this.mode,affectsIntent,intentId:this.intentId(intent.poolId,intent.uid),poolId:intent.poolId,paymentId:payment.id,amount:type==='refund'?payment.amount:intent.hostAmountPaise,...(account?{account}:{}),state:'queued',createdAt:stamp()});
  }
  async refreshFunding(poolId){
    await this.db.runTransaction(async tx=>{
      const p=await tx.get(this.pool(poolId));const pool=p.data();if(!pool||pool.state!=='collecting')return;
      const intents=await Promise.all(pool.memberIds.map(uid=>tx.get(this.intent(poolId,uid))));
      if(intents.every(i=>i.data()?.state==='captured'))tx.update(p.ref,{state:'funded',updatedAt:stamp()});
    });
  }
  async approveOrder(poolId,actor,proof){
    const g=(await this.group(poolId).get()).data();
    const host=await this.verifiedHost(g?.hostId);
    const intents=await Promise.all(g.memberIds.map(async uid=>{
      const i=(await this.intent(poolId,uid).get()).data(),s=(await this.secret(this.intentId(poolId,uid)).get()).data();
      const payment=await this.provider.payment(s?.paymentId);canonicalPayment({...i,orderId:s.orderId},payment);
      if(!Number.isSafeInteger(payment.fee)||!Number.isSafeInteger(payment.tax)||i.hostAmountPaise>payment.amount-payment.fee-payment.tax)throw new Error('Insufficient verified funds after fees/tax; review quote and funding');
      return {i,payment};
    }));
    await this.db.runTransaction(async tx=>{
      const [p,group,approvedHost]=await Promise.all([tx.get(this.pool(poolId)),tx.get(this.group(poolId)),tx.get(this.db.doc(`paymentHosts/${g.hostId}`))]);
      releaseAllowed(p.data(),group.data(),actor,proof);
      if(p.data().expiresAt.toMillis()<=Date.now())throw new Error('Quote expired; cancel and refund');
      if(approvedHost.data()?.accountId!==host.accountId||approvedHost.data()?.routeProductId!==host.routeProductId||!approvedHost.data()?.approved)throw new Error('Host approval changed');
      const fresh=await Promise.all(g.memberIds.map(uid=>tx.get(this.intent(poolId,uid))));
      if(!fresh.every(i=>i.data()?.state==='captured'))throw new Error('Payments not available');
      tx.update(p.ref,{state:'release_approved',updatedAt:stamp()});
      tx.set(this.secret(`approval-${poolId}`),{actor,proof,createdAt:stamp()});
      tx.update(group.ref,{state:'ORDERED',updatedAt:stamp()});
      tx.update(this.db.doc(`lobby/${poolId}`),{state:'ORDERED',updatedAt:stamp()});
      for(const {i,payment} of intents){this.queue(tx,payment,i,'transfer',host.accountId);tx.update(this.intent(poolId,i.uid),{state:'settlement_pending',updatedAt:stamp()});}
    });
  }
  async cancel(poolId,uid,admin=false){
    await this.db.runTransaction(async tx=>{
      const [g,p]=await Promise.all([tx.get(this.group(poolId)),tx.get(this.pool(poolId))]);const pool=p.data(),group=g.data();
      if(!pool||pool.mode!==this.mode)throw new Error('Unknown pool');
      if(!admin&&group.hostId!==uid)throw new Error('Only host can cancel');
      if(pool.state==='cancelled')return;
      if(!['collecting','funded'].includes(pool.state)||group.state!=='OPEN')throw new Error('Order already approved; contact support');
      const intents=await Promise.all(group.memberIds.map(memberId=>tx.get(this.intent(poolId,memberId))));
      tx.update(p.ref,{state:'cancelled',updatedAt:stamp()});
      tx.update(g.ref,{state:'CANCELLED',updatedAt:stamp()});tx.update(this.db.doc(`lobby/${poolId}`),{state:'CANCELLED',updatedAt:stamp()});
      for(const memberId of group.memberIds)tx.update(this.db.doc(`carts/${memberId}`),{activeGroupId:FieldValue.delete(),updatedAt:stamp()});
      for(const i of intents)if(i.data()?.state==='awaiting_payment')tx.update(i.ref,{state:'cancelled',updatedAt:stamp()});
    });
    // Reconciliation also scans cancelled pools, so a crash here does not lose refunds.
    await this.refundCancelled(poolId);
  }
  async refundCancelled(poolId){
    const pool=(await this.pool(poolId).get()).data();if(pool?.state!=='cancelled'||pool.mode!==this.mode)return;
    for(const uid of pool.memberIds){
      const ref=this.intent(poolId,uid),s=(await this.secret(ref.id).get()).data();
      if(!s?.paymentId){continue;}
      const payment=await this.provider.payment(s.paymentId);if(payment.status!=='captured')continue;
      const job=this.db.doc(`paymentJobs/${digest(`${this.mode}:refund:${payment.id}`)}`);
      await this.db.runTransaction(async tx=>{const [j,i]=await Promise.all([tx.get(job),tx.get(ref)]);if(j.exists)return;this.queue(tx,payment,i.data(),'refund');tx.update(ref,{state:'refund_pending',updatedAt:stamp()});});
    }
  }
  async processJob(ref){
    const job=await this.db.runTransaction(async tx=>{
      const d=await tx.get(ref);
      if(d.data()?.mode!==this.mode||d.data().state!=='queued')return null;
      tx.update(ref,{state:'sending',updatedAt:stamp()});return d.data();
    });
    if(!job)return;
    try{
      let result;
      if(job.type==='refund')result=await this.provider.refund(job.paymentId,{amount:job.amount,receipt:ref.id.slice(0,40),notes:{jobId:ref.id,mode:this.mode}});
      else{
        const pool=(await this.pool(job.poolId).get()).data();if(pool.state!=='release_approved')throw new Error('Release not approved');
        const host=await this.verifiedHost(pool.hostId);if(host.accountId!==job.account)throw new Error('Host destination changed');
        result=(await this.provider.transfer(job.paymentId,{account:job.account,amount:job.amount,currency:'INR',notes:{jobId:ref.id,mode:this.mode},on_hold:false})).items?.[0];
      }
      if(!result?.id)throw new Error('Provider response missing entity');
      await ref.update({providerId:result.id,state:'submitted',updatedAt:stamp()});
      await this.reconcileJob(ref);
    }catch{
      // Network timeout can mean money moved. Never issue another transfer/refund automatically.
      await ref.update({state:'reconcile_required',updatedAt:stamp()});
    }
  }
  async reconcileJob(ref){
    const job=(await ref.get()).data();if(job.mode!==this.mode)return;
    const data=job.type==='refund'?await this.provider.refunds(job.paymentId):await this.provider.transfers(job.paymentId);
    const matches=(data.items||[]).filter(x=>x.notes?.jobId===ref.id);
    if(matches.length!==1)return;const item=matches[0];
    if(item.amount!==job.amount||(job.type==='transfer'&&item.recipient!==job.account))throw new Error('Reconciliation mismatch');
    const done=item.status==='processed';
    await this.db.runTransaction(async tx=>{
      const current=await tx.get(ref);if(current.data()?.state==='done')return;
      tx.update(ref,{providerId:item.id,state:done?'done':item.status==='failed'?'operator_required':'submitted',updatedAt:stamp()});
      if(done&&job.affectsIntent)tx.update(this.db.doc(`paymentIntents/${job.intentId}`),{state:job.type==='refund'?'refunded':'transferred',updatedAt:stamp()});
    });
  }
  async webhook(raw,signature,eventId){
    if(!this.provider.verifyWebhook(raw,signature))throw new Error('Invalid webhook signature');
    const event=JSON.parse(raw);const eventRef=this.db.doc(`paymentEvents/${this.mode}-${digest(eventId||raw)}`);
    if((await eventRef.get()).data()?.state==='done')return;
    // Mark complete only after processing. Canonical capture and jobs are independently idempotent.
    if(['payment.captured','order.paid'].includes(event.event))await this.capture(event.payload.payment.entity.id);
    if(event.event?.startsWith('refund.')||event.event?.startsWith('transfer.'))await this.tick();
    await eventRef.set({state:'done',mode:this.mode,event:event.event,receivedAt:stamp()});
  }
  async tick(){
    const pools=await this.db.collection('paymentPools').where('mode','==',this.mode).get();
    for(const p of pools.docs){
      const d=p.data();
      // Recover captures even if the browser closes and every webhook is missed.
      for(const uid of d.memberIds){const secret=(await this.secret(this.intentId(p.id,uid)).get()).data();if(secret?.orderId){const payments=await this.provider.orderPayments(secret.orderId);for(const payment of payments.items||[])if(payment.status==='captured')await this.capture(payment.id);}}
      if(['collecting','funded'].includes(d.state)&&d.expiresAt.toMillis()<=Date.now())await this.cancel(p.id,'scheduler',true);if(d.state==='cancelled')await this.refundCancelled(p.id);
    }
    const jobs=await this.db.collection('paymentJobs').where('mode','==',this.mode).get();
    for(const j of jobs.docs){if(j.data().state==='queued')await this.processJob(j.ref);else if(['sending','submitted','reconcile_required'].includes(j.data().state))await this.reconcileJob(j.ref);}
  }
}
