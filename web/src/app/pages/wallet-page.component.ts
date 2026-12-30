import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountService } from '../account.service';
import { formatRupees } from '../models/cartsync.models';
import { CartSyncStore } from '../services/cartsync-store.service';
import { PaymentsClient } from '../services/payments-client.service';
@Component({selector:'app-wallet-page',imports:[RouterLink],template:`
  <section class="subpage">
    <div class="subpage-intro"><p class="eyebrow">PAYMENTS</p><h1>Payments & refunds</h1>
    <p>{{client.configured?'Only a verified pool quote can be paid. Check the amount and mode shown by Razorpay.':'Live payments are not activated. Joining a pool currently reserves your cart only; no money is collected.'}}</p></div>
    <article class="cart-panel"><h2>{{client.configured?'Secure pool checkout':'Razorpay activation pending'}}</h2>
      <p>Merchant verification, approved host accounts and a secure payment server are required before UPI checkout can open.</p>
      <p>Catalog prices are reference prices. A verified current quote will be required before payment.</p>
      <p>Refunds and host settlements will show provider-confirmed status here. No simulated balance or credits are used.</p>
      <a routerLink="/privacy">Privacy & account controls →</a>
      @if(client.configured && store.activeOrder(); as order){
        <button class="hero-button" [disabled]="busy()" (click)="pay(order.id)">Pay verified contribution with UPI</button>
        @if(order.hostId===account.user()?.uid && order.state==='OPEN'){
          <button class="secondary-button" [disabled]="busy()" (click)="cancel(order.id)">Cancel paid pool & request refunds</button>
        }
      }
      @if(message()){<p role="status">{{message()}}</p>}
    </article>
    <section class="cart-panel"><h2>Your transaction history</h2>
    @for (payment of account.payments(); track payment.id) {
      <article><strong>{{ formatMoney(payment.amountPaise) }} · {{ payment.state }}</strong>
      <p>Pool {{ payment.poolId }} · {{ payment.mode }}</p></article>
    } @empty { <p>No payment records. No money has been collected through this app.</p> }
    </section>
  </section>`})
export class WalletPageComponent {
 readonly account=inject(AccountService);readonly store=inject(CartSyncStore);readonly client=inject(PaymentsClient);readonly formatMoney=formatRupees;
 readonly busy=signal(false);readonly message=signal('');
 async pay(id:string){if(this.busy())return;this.busy.set(true);try{const state=await this.client.pay(id);this.message.set(`Provider verification: ${state}. Transaction history updates from the server.`);}catch(e){this.message.set(e instanceof Error?e.message:'Check payment history before retrying.');}finally{this.busy.set(false);}}
 async cancel(poolId:string){this.busy.set(true);try{await this.client.request('/cancel',{poolId});this.message.set('Pool cancelled. Captured payments are queued for refund; completion depends on provider confirmation.');}catch(e){this.message.set(e instanceof Error?e.message:'Cancellation failed.');}finally{this.busy.set(false);}}
}
