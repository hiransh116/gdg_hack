import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AccountService } from '../account.service';
@Component({selector:'app-privacy-page',imports:[FormsModule],template:`
<section class="subpage">
 <div class="subpage-intro"><p class="eyebrow">YOUR DATA</p><h1>Privacy & account</h1>
 <p>This private workspace is limited to four approved Google accounts.</p></div>
 <article class="cart-panel"><h2>What is shared</h2>
 <p>Your cart and profile are private to your account. Pool members can see each other's pooled shopping lists and pseudonymous user IDs.</p>
 <p>Custom pickup points appear as approximate areas to the team (coordinates rounded to two decimal places). Exact coordinates and labels are available to the creator and active pool members. Public landmarks keep their public coordinates.</p>
 <p>GPS stays in memory unless you publish a pickup point. Location searches send your search text to OpenStreetMap Nominatim; map tiles and product images contact their external providers.</p>
 <h2>Storage & access</h2><p>Google Firebase Authentication stores your sign-in identity. Firestore stores carts, pools, profiles and pickup points in the project's existing US multi-region database. Project administrators can access cloud data; it is not end-to-end encrypted.</p>
 <p>Google sign-in sessions persist on this browser. Sign out on shared computers. Removed team permissions can take up to an hour to reach an existing session.</p>
 <p>Direct UPI transfers involve real money between members. Host and refund UPI IDs, receipt images, shares, bank reference numbers and manual confirmations are stored privately in Firestore. Profiles are owner-only; receipt/payee details are shared with the relevant pool, and individual references/history with the payer and host only. QR codes are generated locally.</p>
 <p>No card numbers, UPI PINs, OTPs or bank credentials are collected. Payment and refund confirmations are manual attestations, never independent bank verification. Opening a UPI link does not confirm or execute a transfer inside CartSync.</p>
 <button class="secondary-button" (click)="exportData()" [disabled]="account.busy()">Download my data</button></article>
 <article class="cart-panel"><h2>Delete my account</h2>
 <p>First leave or complete active pools and resolve outstanding payments. Deletion removes your Google login from CartSync, profile, cart, cart request receipts and custom pickup points. Your Google account itself is unaffected.</p>
 <p>Your shopping items are erased from completed pools, and your private UPI profile is removed. Shared totals and pseudonymous membership remain for other members. Shared receipts, frozen payment addresses, references and payment/refund audit history are retained for reconciliation; they are not deleted with your account. Resolve outstanding reimbursements first. Cloud backups may persist under provider retention policies.</p>
 <p>Google will ask you to sign in again. Type DELETE to confirm this irreversible action.</p>
 <label>Confirmation <input aria-label="Type DELETE to confirm account deletion" [(ngModel)]="confirmation" autocomplete="off" /></label>
 <button class="secondary-button" [disabled]="confirmation!=='DELETE'||account.busy()" (click)="account.deleteMyAccount()">Delete my CartSync account</button>
 @if (notice()) { <p role="status">{{notice()}}</p> }</article>
</section>`})
export class PrivacyPageComponent {
 readonly account=inject(AccountService);confirmation='';readonly notice=signal('');
 async exportData(){try{await this.account.exportMyData();this.notice.set('Your download contains personal data. Store it privately.');}catch(e){this.notice.set(e instanceof Error?e.message:'Export failed.');}}
}
