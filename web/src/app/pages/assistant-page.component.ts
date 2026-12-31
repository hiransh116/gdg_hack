import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CartSyncStore } from '../services/cartsync-store.service';
import { AssistantProposalLine, MAX_CART_LINES, formatRupees } from '../models/cartsync.models';

@Component({
  selector: 'app-assistant-page',
  imports: [RouterLink],
  template: `
    <section class="subpage">
      <div class="subpage-intro subpage-hero-card assistant-hero">
        <div class="eyebrow-pill">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>
          GEMINI AI · CATALOGUE-GROUNDED ASSISTANT
        </div>
        <h1>Smart cart builder</h1>
        <p>Describe what you need in English or Hinglish, or upload a handwritten list / cart screenshot. Every item is matched to CartSync's reference catalogue.</p>
      </div>

      <div class="cart-grid">
        <section class="cart-panel assistant-main-panel">
          <label class="assistant-label">
            <span class="assistant-label-row">
              <span>What are you shopping for today?</span>
              <small>{{ prompt().length }}/1000</small>
            </span>
            <textarea
              class="assistant-textarea"
              rows="4"
              maxlength="1000"
              aria-label="Shopping request"
              placeholder="e.g., 2 milk, 1 whole wheat bread, coffee and bananas under ₹350"
              [value]="prompt()"
              (input)="prompt.set($any($event.target).value)"
            ></textarea>
          </label>

          <div class="assistant-presets">
            <button type="button" class="category-chip" (click)="usePreset('2 milk, 1 bread and bananas')">
              🍳 Breakfast essentials
            </button>
            <button type="button" class="category-chip" (click)="usePreset('coffee and chips for late night study')">
              ☕ Late-night study
            </button>
            <button type="button" class="category-chip" (click)="usePreset('2 doodh, 1 chai or coffee, face wash')">
              🇮🇳 Hinglish list
            </button>
          </div>

          <div class="assistant-actions-grid">
            <button
              class="hero-button compact-btn assistant-submit-btn"
              [disabled]="!prompt().trim() || aiBusy()"
              (click)="proposeCart()"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>
              {{ aiBusy() ? 'Thinking…' : 'Build grounded proposal' }}
            </button>
            <label class="upload-drop-card">
              <span class="upload-icon-badge">📷</span>
              <span>
                <strong>Upload list or screenshot</strong>
                <small>JPG, PNG or WebP · up to 4 MB</small>
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                (change)="onImageSelected($event)"
              />
            </label>
          </div>

          @if (aiSourceLabel()) {
            <p class="ai-source-note">{{ aiSourceLabel() }}</p>
          }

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

  <div class="proposal-image">
    @if (line.imageUrl) {
      <img
        [src]="line.imageUrl"
        [alt]="line.name"
        loading="lazy"
      />
    } @else {
      <span>{{ line.emoji || '🛍️' }}</span>
    }
  </div>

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

        <aside class="cart-summary-panel assistant-side-card">
          <div class="eyebrow-pill"><span>🛡</span> SAFETY &amp; GROUNDING</div>
          <h2>Grounded in your catalogue</h2>
          <ul class="safety-checklist">
            <li><span>✓</span><div><strong>Valid catalog IDs only</strong><small>Never invents missing SKUs.</small></div></li>
            <li><span>✓</span><div><strong>Reference prices</strong><small>Read from the catalogue, never AI text. Confirm final prices with the retailer.</small></div></li>
            <li><span>✓</span><div><strong>Explicit confirmation</strong><small>Nothing enters your cart unapproved.</small></div></li>
            <li><span>✓</span><div><strong>Up to {{ maxLines }} lines per cart</strong><small>Matches shared pool security rules.</small></div></li>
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
  readonly aiBusy = signal(false);
  readonly aiSourceLabel = signal('');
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

  async proposeCart(): Promise<void> {
    const raw = this.prompt().trim();
    if (!raw) return;
    this.hasRun.set(true);
    this.aiBusy.set(true);
    this.aiSourceLabel.set('');

    try {
      const remote = await this.store.callAiCallable<{
        answer?: string;
        lines?: { itemId: string; name: string; pack: string; pricePaise: number; qty: number }[];
        unmatched?: string[];
      }>('suggestCart', { query: raw });

      if (remote && Array.isArray(remote.lines)) {
        const productMap = this.store.productMap();
        const mapped = remote.lines
          .filter((l) => productMap.has(l.itemId))
          .slice(0, MAX_CART_LINES)
          .map((l) => {
            const p = productMap.get(l.itemId)!;
            return {
              itemId: p.id,
              name: p.name,
              pack: p.pack,
              pricePaise: p.pricePaise,
              imageUrl: p.imageUrl,
              emoji: p.emoji,
              qty: Math.min(20, Math.max(1, l.qty)),
              selected: true,
            };
          });
        this.proposals.set(mapped);
        this.unmatched.set(remote.unmatched ?? []);
        this.aiSourceLabel.set('Powered by Gemini API (grounded to Firestore catalog)');
        return;
      }
    } finally {
      this.aiBusy.set(false);
    }

    this.aiSourceLabel.set('Local grounded catalog matcher (enable Cloud Functions for live Gemini)');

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
  imageUrl: best.imageUrl,
  emoji: best.emoji,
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

  async onImageSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      this.store.showToast('Please choose an image under 4 MB.');
      return;
    }

    this.hasRun.set(true);
    this.aiBusy.set(true);
    this.aiSourceLabel.set('');

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });

      const remote = await this.store.callAiCallable<{
        lines?: { itemId: string; qty: number }[];
        unresolved?: string[];
      }>('readCartImage', { imageBase64: base64, mimeType: file.type });

      if (remote && Array.isArray(remote.lines)) {
        const productMap = this.store.productMap();
        this.proposals.set(
          remote.lines
            .filter((l) => productMap.has(l.itemId))
            .slice(0, MAX_CART_LINES)
            .map((l) => {
              const p = productMap.get(l.itemId)!;
              return {
                itemId: p.id,
                name: p.name,
                pack: p.pack,
                pricePaise: p.pricePaise,
                imageUrl: p.imageUrl,
                emoji: p.emoji,
                qty: Math.min(20, Math.max(1, l.qty)),
                selected: true,
              };
            }),
        );
        this.unmatched.set(remote.unresolved ?? []);
        this.aiSourceLabel.set('Extracted via Gemini Vision (grounded to Firestore catalog)');
      } else {
        this.proposals.set([]);
        this.unmatched.set([`${file.name} (Gemini Vision requires Cloud Functions + GEMINI_API_KEY)`]);
        this.aiSourceLabel.set('Image extraction requires Cloud Functions with GEMINI_API_KEY.');
      }
    } catch {
      this.store.showToast('Could not process image. Try typing your items instead.');
    } finally {
      this.aiBusy.set(false);
    }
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
