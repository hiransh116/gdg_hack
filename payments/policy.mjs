export function configuration(env) {
  const mode=env.PAYMENTS_MODE||'disabled';
  if(!['disabled','test','live'].includes(mode))throw new Error('Invalid payment mode');
  if(mode==='disabled')return {mode};
  for(const key of ['FIREBASE_PROJECT_ID','ALLOWED_ORIGIN','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'])
    if(!env[key])throw new Error(`Missing ${key}`);
  if(!env.RAZORPAY_KEY_ID.startsWith(`rzp_${mode}_`))throw new Error('Key does not match environment');
  if(mode==='test'&&!env.FIREBASE_PROJECT_ID.startsWith('demo-')&&!env.FIREBASE_PROJECT_ID.endsWith('-test'))throw new Error('Use a dedicated -test Firebase project or demo emulator project for test payments');
  if(mode==='live'&&(env.LIVE_RELEASE_APPROVED!=='true'||env.REQUIRE_APP_CHECK!=='true'||!env.ALLOWED_ORIGIN.startsWith('https://')||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIRESTORE_EMULATOR_HOST))throw new Error('Live release safeguards are incomplete');
  return {mode,projectId:env.FIREBASE_PROJECT_ID,origin:env.ALLOWED_ORIGIN,keyId:env.RAZORPAY_KEY_ID,requireAppCheck:env.REQUIRE_APP_CHECK!=='false'};
}
export function identifier(value) {
  if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(value))throw new Error('Invalid identifier');return value;
}
export function paise(value) {
  if(!Number.isSafeInteger(value)||value<1||value>10000000)throw new Error('Invalid INR amount');return value;
}
export function member(group,uid) {if(!group?.memberIds?.includes(uid))throw new Error('Not a pool member');}
export function validateQuote(group,quote,now=Date.now()) {
  if(group.state!=='OPEN'||group.expiresAt.toMillis()<=now)throw new Error('Pool is not open');
  if(!quote||!Array.isArray(quote.members)||quote.members.length!==group.memberIds.length||new Set(quote.members.map(m=>m.uid)).size!==group.memberIds.length)throw new Error('Quote membership mismatch');
  if(!Number.isSafeInteger(quote.validUntil)||quote.validUntil<=now||quote.validUntil>Math.min(now+15*60e3,group.expiresAt.toMillis()))throw new Error('Quote expired or exceeds pool deadline');
  if(typeof quote.evidence!=='string'||quote.evidence.length<10||quote.evidence.length>500)throw new Error('Verified merchant quote reference required');
  for(const line of quote.members){member(group,line.uid);paise(line.amountPaise);paise(line.hostAmountPaise);if(line.hostAmountPaise>line.amountPaise)throw new Error('Host amount exceeds collection');}
}
export function canonicalPayment(intent,payment) {
  if(!intent||payment.order_id!==intent.orderId||payment.currency!=='INR'||payment.amount!==intent.amountPaise||payment.status!=='captured')throw new Error('Payment is not a matching captured INR payment');
}
export function releaseAllowed(pool,group,actor,proof) {
  if(actor===group.hostId)throw new Error('Host cannot approve own payout');
  if(pool.state!=='funded'||group.state!=='OPEN')throw new Error('Pool is not fully funded');
  if(typeof proof!=='string'||proof.length<10||proof.length>500)throw new Error('Independently verified order evidence required');
}
