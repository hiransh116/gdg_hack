import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartSyncStore } from '../services/cartsync-store.service';
import { AssistantProposalLine, MAX_CART_LINES, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-assistant-page',
  imports: [RouterLink],
  template: `
    <section class="subpage">
      <div class="subpage-intro">
        <p class="eyebrow">CATALOGUE-GROUNDED AI ASSISTANT</p>
        <h1>Smart cart builder <span>✳</span></h1>
        <p>Describe what you need (English, Hinglish, or a pasted shopping list). Every proposed item is validated against the live catalog before you confirm.</p>
      </div>

      <div class="cart-grid">
        <section class="cart-panel">
          <label class="assistant-label">
            <span>What are you shopping for?</span>
            <textarea
              rows="4"
              aria-label="Shopping request"
              placeholder="e.g., 2 milk, 1 whole wheat bread, coffee and bananas under ₹350"
              [value]="prompt()"
              (input)="prompt.set($any($event.target).value)"
            ></textarea>
          </label>

          <div class="assistant-presets">
            <button type="button" class="category-chip" (click)="usePreset('2 milk, 1 bread and bananas')">
              Breakfast essentials
            </button>
            <button type="button" class="category-chip" (click)="usePreset('coffee and chips for late night study')">
              Late-night study
            </button>
            <button type="button" class="category-chip" (click)="usePreset('2 doodh, 1 chai or coffee, face wash')">
              Hinglish list
            </button>
          </div>

          <div class="assistant-actions">
            <button class="hero-button compact-btn" [disabled]="!prompt().trim()" (click)="proposeCart()">
              Build grounded proposal
            </button>
          </div>

          @if (hasRun()) {
            <div class="proposal-box">
              <h3>Proposed cart (review before adding)</h3>
              @if (proposals().length === 0) {
                <p class="muted-note">No matching catalog items found. Try simpler item keywords or browse the catalog.</p>
              } @else {
                <ul class="proposal-list">
                  @for (line of proposals(); track line.itemId) {
                    <li>
                      <label class="proposal-item">
                        <input
                          type="checkbox"
                          [checked]="line.selected"
                          (change)="toggleLine(line.itemId)"
                        />
                        <span>
                          <strong>{{ line.name }}</strong>
                          <small>{{ line.pack }} · {{ formatMoney(line.pricePaise) }} × {{ line.qty }}</small>
                        </span>
                      </label>
                      <span class="proposal-total">{{ formatMoney(line.pricePaise * line.qty) }}</span>
                    </li>
                  }
                </ul>
                <div class="quote-row">
                  <span>Selected proposal total</span>
                  <strong>{{ formatMoney(selectedTotalPaise()) }}</strong>
                </div>
                <button
                  class="hero-button full-width"
                  [disabled]="store.account.busy() || store.cartLocked() || selectedCount() === 0"
                  (click)="applySelectedToCart()"
                >
                  Confirm & add {{ selectedCount() }} item(s) to cart
                </button>
              }

              @if (unmatched().length > 0) {
                <div class="unmatched-box">
                  <small>Unmatched phrases (not invented — review manually):</small>
                  <p>{{ unmatched().join(', ') }}</p>
                </div>
              }
            </div>
          }
        </section>

        <aside class="cart-summary-panel">
          <h2>Safety & Grounding Rules</h2>
          <ul class="safety-list">
            <li>Only valid catalog IDs from the active store can be added.</li>
            <li>Prices always come from Firestore reference catalog, never from AI text.</li>
            <li>Nothing is added to your cart until you explicitly confirm.</li>
            <li>Shared demo carts support up to {{ maxLines }} distinct products.</li>
          </ul>
          <a class="secondary-button full-width" routerLink="/cart">Go to your cart →</a>
        </aside>
      </div>
    </section>
  `,
})
export class AssistantPageComponent {
  readonly store = inject(CartSyncStore);
  readonly maxLines = MAX_CART_LINES;

  readonly prompt = signal('');
  readonly hasRun = signal(false);
  readonly proposals = signal<AssistantProposalLine[]>([]);
  readonly unmatched = signal<string[]>([]);

  readonly selectedCount = computed(() =>
    this.proposals().filter((p) => p.selected).length,
  );
  readonly selectedTotalPaise = computed(() =>
    this.proposals()
      .filter((p) => p.selected)
      .reduce((sum, p) => sum + p.pricePaise * p.qty, 0),
  );

  formatMoney(paise: number): string {
    return formatRupees(paise);
  }

  usePreset(text: string): void {
    this.prompt.set(text);
    this.proposeCart();
  }

  proposeCart(): void {
    const raw = this.prompt().trim();
    if (!raw) return;
    this.hasRun.set(true);

    const synonymMap: Record<string, string> = {
      doodh: 'milk',
      chai: 'tea',
      kela: 'banana',
      namkeen: 'chips',
      sabun: 'soap',
    };

    const clauses = raw
      .split(/[,;\n]+|\band\b/i)
      .map((s) => s.trim())
      .filter(Boolean);

    const catalog = this.store.products();
    const matched = new Map<string, AssistantProposalLine>();
    const missing: string[] = [];

    for (const clause of clauses) {
      const qtyMatch = clause.match(/^(\d+)\s*[x×]?\s+/i);
      const qty = qtyMatch ? Math.min(10, Math.max(1, Number(qtyMatch[1]))) : 1;
      const cleaned = clause
        .replace(/^(\d+)\s*[x×]?\s+/i, '')
        .replace(/\bunder\s*₹?\d+/gi, '')
        .trim()
        .toLowerCase();
      if (!cleaned) continue;

      const tokens = cleaned
        .split(/\s+/)
        .map((t) => synonymMap[t] ?? t)
        .filter((t) => t.length >= 2 && !['for', 'the', 'with', 'some', 'need'].includes(t));

      if (!tokens.length) continue;

      let best = null as (typeof catalog)[number] | null;
      let bestScore = 0;
      for (const item of catalog) {
        const hay = `${item.name} ${item.brand} ${item.category} ${item.pack}`.toLowerCase();
        const score = tokens.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
        if (score > bestScore) {
          bestScore = score;
          best = item;
        }
      }

      if (best && bestScore > 0) {
        const existing = matched.get(best.id);
        if (existing) {
          existing.qty = Math.min(10, existing.qty + qty);
        } else {
          matched.set(best.id, {
            itemId: best.id,
            name: best.name,
            pack: best.pack,
            pricePaise: best.pricePaise,
            qty,
            selected: true,
          });
        }
      } else {
        missing.push(clause);
      }
    }

    this.proposals.set(Array.from(matched.values()).slice(0, MAX_CART_LINES));
    this.unmatched.set(missing);
  }

  toggleLine(itemId: string): void {
    this.proposals.update((lines) =>
      lines.map((line) => (line.itemId === itemId ? { ...line, selected: !line.selected } : line)),
    );
  }

  async applySelectedToCart(): Promise<void> {
    const selected = this.proposals().filter((p) => p.selected);
    const catalogIds = new Set(this.store.products().map((p) => p.id));
    for (const line of selected) {
      if (!catalogIds.has(line.itemId)) continue;
      for (let i = 0; i < line.qty; i++) {
        await this.store.addProduct(line.itemId);
      }
    }
    this.store.showToast(`Added ${selected.length} grounded item(s) to cart`);
  }
}
