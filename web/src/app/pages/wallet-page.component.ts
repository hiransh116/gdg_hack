import { Component, computed, inject, signal } from '@angular/core';
import { CartSyncStore } from '../services/cartsync-store.service';
import { DEMO_ESTIMATED_FEE_PAISE, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-wallet-page',
  template: `
    <section class="subpage">
      <div class="subpage-intro">
        <p class="eyebrow">SIMULATED TRUST & IMPACT</p>
        <h1>Demo wallet & savings <span>✳</span></h1>
        <p>Simulated demo credits only — no real payments, real escrow, or bank transfers.</p>
      </div>

      <div class="wallet-grid">
        <article class="wallet-card">
          <small>SIMULATED BALANCE</small>
          <div class="wallet-amount">{{ formatMoney(store.walletBalancePaise()) }}</div>
          <p class="muted-note">Holds are reserved when you join/create a pool and released if you leave before ordering.</p>
          <button class="hero-button compact-btn" (click)="store.topUpDemoWallet(20000)">
            + Add ₹200 demo credit
          </button>
        </article>

        <article class="wallet-card">
          <small>ESTIMATED POOL SAVINGS</small>
          <div class="wallet-amount text-green">{{ formatMoney(store.totalSavingsPaise()) }}</div>
          <p class="muted-note">
            Calculated from completed multi-member pools against an assumed {{ formatMoney(demoFeePaise) }} solo checkout fee.
          </p>
        </article>
      </div>

      <div class="cart-grid" style="margin-top: 24px;">
        <section class="cart-panel">
          <h2>Simulated Ledger</h2>
          <ul class="ledger-list">
            @for (entry of store.ledger(); track entry.id) {
              <li>
                <div>
                  <strong>{{ entry.label }}</strong>
                  <small>{{ entry.type }}</small>
                </div>
                <span [class.text-green]="entry.amountPaise > 0" [class.text-warn]="entry.amountPaise < 0">
                  {{ entry.amountPaise >= 0 ? '+' : '−' }}{{ formatMoney(abs(entry.amountPaise)) }}
                </span>
              </li>
            }
          </ul>
        </section>

        <section class="cart-summary-panel">
          <h2>Savings Calculator (Assumptions)</h2>
          <p class="muted-note">Adjust assumed solo fee and group size to estimate per-student savings.</p>
          <div class="pref-controls">
            <label>
              <span>Assumed solo checkout fee: <b>{{ formatMoney(calcFeePaise()) }}</b></span>
              <input
                type="range"
                min="1000"
                max="6000"
                step="500"
                [value]="calcFeePaise()"
                (input)="calcFeePaise.set(+$any($event.target).value)"
              />
            </label>
            <label>
              <span>Pool members: <b>{{ calcMembers() }} students</b></span>
              <input
                type="range"
                min="2"
                max="5"
                step="1"
                [value]="calcMembers()"
                (input)="calcMembers.set(+$any($event.target).value)"
              />
            </label>
          </div>
          <div class="quote-row">
            <span>Pooled fee per member</span>
            <strong>{{ formatMoney(pooledPerMemberPaise()) }}</strong>
          </div>
          <div class="quote-row">
            <span>Estimated savings per order</span>
            <strong class="text-green">{{ formatMoney(savingsPerOrderPaise()) }}</strong>
          </div>
        </section>
      </div>
    </section>
  `,
})
export class WalletPageComponent {
  readonly store = inject(CartSyncStore);
  readonly demoFeePaise = DEMO_ESTIMATED_FEE_PAISE;

  readonly calcFeePaise = signal(DEMO_ESTIMATED_FEE_PAISE);
  readonly calcMembers = signal(4);

  readonly pooledPerMemberPaise = computed(() =>
    Math.round(this.calcFeePaise() / Math.max(1, this.calcMembers())),
  );
  readonly savingsPerOrderPaise = computed(() =>
    Math.max(0, this.calcFeePaise() - this.pooledPerMemberPaise()),
  );

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  abs(n: number): number {
    return Math.abs(n);
  }
}
