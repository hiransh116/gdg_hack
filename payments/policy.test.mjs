import test from 'node:test';
import assert from 'node:assert/strict';
import {configuration,canonicalPayment,validateQuote,releaseAllowed,paise} from './policy.mjs';
test('payments default disabled; live cannot use test keys or emulators',()=>{
 assert.equal(configuration({}).mode,'disabled');
 const env={PAYMENTS_MODE:'live',FIREBASE_PROJECT_ID:'p',ALLOWED_ORIGIN:'https://example.test',RAZORPAY_KEY_ID:'rzp_test_example',RAZORPAY_KEY_SECRET:'test-only',RAZORPAY_WEBHOOK_SECRET:'test-only'};
 assert.throws(()=>configuration(env));env.RAZORPAY_KEY_ID='rzp_live_example';assert.throws(()=>configuration(env));
 env.LIVE_RELEASE_APPROVED='true';env.REQUIRE_APP_CHECK='true';assert.equal(configuration(env).mode,'live');env.FIRESTORE_EMULATOR_HOST='localhost';assert.throws(()=>configuration(env));
});
test('capture rejects unverified, wrong amount/currency/order payments',()=>{
 const intent={orderId:'order_1',amountPaise:12000},p={order_id:'order_1',amount:12000,currency:'INR',status:'captured'};
 canonicalPayment(intent,p);for(const change of [{amount:1},{currency:'USD'},{order_id:'order_2'},{status:'authorized'}])assert.throws(()=>canonicalPayment(intent,{...p,...change}));
});
test('quotes must match all frozen members and expire within the pool window',()=>{
 const now=Date.now(),group={state:'OPEN',memberIds:['a','b'],expiresAt:{toMillis:()=>now+600000}};
 const quote={evidence:'merchant-ref-verified',validUntil:now+10000,members:[{uid:'a',amountPaise:1100,hostAmountPaise:1000},{uid:'b',amountPaise:1100,hostAmountPaise:1000}]};
 validateQuote(group,quote,now);assert.throws(()=>validateQuote(group,{...quote,members:[quote.members[0]]},now));assert.throws(()=>validateQuote(group,{...quote,validUntil:now-1},now));
 assert.throws(()=>paise(1.1));assert.throws(()=>paise(-100));
});
test('host cannot release own funds; only fully funded and verified orders can release',()=>{
 const p={state:'funded'},g={state:'OPEN',hostId:'host'};releaseAllowed(p,g,'other-admin','verified merchant order reference');
 assert.throws(()=>releaseAllowed(p,g,'host','verified merchant order reference'));assert.throws(()=>releaseAllowed({state:'collecting'},g,'other-admin','verified merchant order reference'));assert.throws(()=>releaseAllowed(p,g,'other-admin',''));
});
