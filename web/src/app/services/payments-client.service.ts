import { Injectable, inject } from '@angular/core';
import { AccountService } from '../account.service';
import { paymentsApiUrl } from '../firebase.config';

@Injectable({providedIn:'root'})
export class PaymentsClient {
 readonly account=inject(AccountService);
 readonly configured=Boolean(paymentsApiUrl);
 private sdk:Promise<void>|null=null;
 async request(path:string,payload:unknown):Promise<any>{
   if(!/^https:\/\//.test(paymentsApiUrl))throw new Error('Secure payments are not activated.');
   const response=await fetch(`${paymentsApiUrl.replace(/\/$/,'')}${path}`,{method:'POST',headers:await this.account.paymentHeaders(),body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'Payment request failed. Refresh status before retrying.');return data;
 }
 private loadSdk():Promise<void>{
   if((window as any).Razorpay)return Promise.resolve();
   return this.sdk??=new Promise<void>((resolve,reject)=>{
     const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.async=true;
     const timeout=setTimeout(()=>reject(new Error('Razorpay checkout did not load.')),15000);
     script.onload=()=>{clearTimeout(timeout);resolve();};script.onerror=()=>{clearTimeout(timeout);this.sdk=null;reject(new Error('Razorpay checkout unavailable.'));};document.head.append(script);
   });
 }
 async pay(poolId:string):Promise<string>{
   const order=await this.request('/checkout',{poolId});await this.loadSdk();
   return new Promise<string>((resolve,reject)=>{
     const checkout=new (window as any).Razorpay({key:order.key,order_id:order.orderId,amount:order.amount,currency:order.currency,
       name:order.mode==='live'?'CartSync':'CartSync · TEST (no real money)',description:'Verified pool contribution',
       config:{display:{blocks:{upi:{name:'Pay with UPI',instruments:[{method:'upi'}]}},sequence:['block.upi'],preferences:{show_default_blocks:false}}},
       modal:{ondismiss:()=>reject(new Error('Checkout closed. Check transaction history before retrying.'))},
       handler:async(result:any)=>{try{const verified=await this.request('/verify',{poolId,paymentId:result.razorpay_payment_id,signature:result.razorpay_signature});resolve(verified.state);}catch{reject(new Error('Payment verification is pending. Check history; do not pay again.'));}},
     });
     checkout.on('payment.failed',()=>reject(new Error('Razorpay reported a failed attempt. Check history before retrying.')));checkout.open();
   });
 }
}
