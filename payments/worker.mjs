import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {configuration} from './policy.mjs';
import {Payments} from './service.mjs';
import {razorpayProvider} from './provider.mjs';
const config=configuration(process.env);
if(config.mode==='disabled')throw new Error('Payment worker disabled');
initializeApp({projectId:config.projectId});
const service=new Payments(getFirestore(),razorpayProvider(process.env),config);
// Invoke every minute with a durable external scheduler. Nonzero exit must trigger an alert.
await service.tick();
