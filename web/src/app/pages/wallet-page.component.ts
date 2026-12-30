import {
  Component,
  computed,
  effect,
  inject,
  signal,
  HostListener,
  DestroyRef,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DomSanitizer, type SafeUrl } from '@angular/platform-browser';
import { DirectUpiService } from '../services/direct-upi.service';
import {
  UPI_LABELS,
  allocateReceipt,
  rupeesToPaise,
  upiLink,
  type UpiBill,
  type UpiEntry,
  type UpiAction,
} from '../upi-models';
import { formatRupees } from '../models/cartsync.models';
import { receiptImage } from '../receipt-image';

@Component({
  selector: 'app-wallet-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './wallet-page.component.html',
  styleUrl: './wallet-page.component.scss',
})
export class WalletPageComponent {
  readonly upi = inject(DirectUpiService);
  readonly account = this.upi.account;
  private readonly sanitizer = inject(DomSanitizer);
  readonly uid = computed(() => this.account.user()?.uid ?? '');
  readonly money = formatRupees;
  readonly labels: Record<string, string> = UPI_LABELS;
  readonly busy = signal(false);
  readonly message = signal('');
  readonly upload = signal('');
  readonly receipt = signal('');
  readonly receiptTitle = signal('');
  readonly available = computed(() =>
    this.account
      .orders()
      .filter(
        (g) =>
          g.hostId === this.uid() &&
          ['ORDERED', 'READY', 'COMPLETED'].includes(g.state) &&
          !this.upi.bills().some((b) => b.id === g.id),
      ),
  );
  upiId = '';
  payeeName = '';
  poolId = '';
  total = '';
  private lastUid = '';
  readonly qr = signal<{
    image: string;
    href: SafeUrl;
    raw: string;
    name: string;
    upiId: string;
    amount: number;
    refund: boolean;
    billId: string;
    payerId: string;
    revision: number;
  } | null>(null);
  readonly modal = signal<{
    bill: UpiBill;
    entry: UpiEntry;
    action: UpiAction;
    title: string;
  } | null>(null);
  reference = '';
  note = '';
  refundUpiId = '';
  refundName = '';
  attest = false;
  receiptConfirmed = false;
  private previousFocus: HTMLElement | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  readonly history = signal<any[] | null>(null);
  readonly historyTitle = signal('');
  readonly modalTitle: Record<UpiAction, string> = {
    SUBMIT_PAYMENT: 'Submit payment for verification',
    APPROVE_PAYMENT: 'Confirm bank credit manually',
    REJECT_PAYMENT: 'Reject payment reference',
    REQUEST_REFUND: 'Request a full refund',
    SET_REFUND_DESTINATION: 'Set your refund UPI ID',
    CANCEL_REFUND: 'Cancel an unsent refund',
    SEND_REFUND: 'Record the refund you sent',
    CONFIRM_REFUND: 'Confirm refund received',
  };
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.focusTimer) clearTimeout(this.focusTimer);
      this.previousFocus?.focus();
    });
    effect(() => {
      const uid = this.uid();
      if (uid !== this.lastUid) {
        this.lastUid = uid;
        this.qr.set(null);
        this.modal.set(null);
        this.history.set(null);
        this.receipt.set('');
        this.upload.set('');
        this.upiId = '';
        this.payeeName = '';
        this.poolId = '';
        this.total = '';
      }
      const p = this.upi.profile();
      if (p) {
        this.upiId = p.upiId;
        this.payeeName = p.payeeName;
      }
    });
    effect(() => {
      const opened = !!(this.qr() || this.modal() || this.history() || this.receipt());
      if (this.focusTimer) clearTimeout(this.focusTimer);
      if (opened) {
        if (!this.previousFocus) this.previousFocus = document.activeElement as HTMLElement;
        this.focusTimer = setTimeout(
          () =>
            document
              .querySelector<HTMLElement>('.upi-dialog button,.upi-dialog input,.upi-dialog a')
              ?.focus(),
          0,
        );
      } else {
        this.previousFocus?.focus();
        this.previousFocus = null;
      }
    });
  }
  @HostListener('document:keydown', ['$event']) trapDialog(event: KeyboardEvent) {
    if (!this.qr() && !this.modal() && !this.history() && !this.receipt()) return;
    if (event.key === 'Escape' && !this.busy()) {
      this.qr.set(null);
      this.modal.set(null);
      this.history.set(null);
      this.receipt.set('');
      event.preventDefault();
      return;
    }
    if (event.key !== 'Tab') return;
    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.upi-dialog button:not([disabled]),.upi-dialog a[href],.upi-dialog input:not([disabled]),.upi-dialog textarea:not([disabled])',
      ),
    );
    const first = nodes[0],
      last = nodes.at(-1);
    if (!first) return;
    if (
      event.shiftKey &&
      (document.activeElement === first || !nodes.includes(document.activeElement as HTMLElement))
    ) {
      last?.focus();
      event.preventDefault();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || !nodes.includes(document.activeElement as HTMLElement))
    ) {
      first.focus();
      event.preventDefault();
    }
  }
  private readonly closeStaleQr = effect(() => {
    const q = this.qr();
    if (!q) return;
    const current = (this.upi.entries()[q.billId] ?? []).find((e) => e.payerId === q.payerId);
    if (!current || current.revision !== q.revision) this.qr.set(null);
  });
  async run(task: () => Promise<void>, success: string) {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    try {
      await task();
      this.message.set(success);
    } catch (e: any) {
      const messages: Record<string, string> = {
        'permission-denied':
          'Not saved: the reference may already be used, your permissions may have changed, or another action won the update. Refresh and check history before retrying.',
        'resource-exhausted':
          'The free Firebase quota is temporarily exhausted. No billing was enabled. Try again after the quota resets.',
        unavailable: 'Could not reach Firebase. Check history and your bank before retrying.',
        'auth/popup-closed-by-user':
          'Google verification was cancelled. Your UPI profile was not saved.',
      };
      this.message.set(
        messages[e?.code] ??
          (e instanceof Error ? e.message : 'Could not save. Check history before retrying.'),
      );
    } finally {
      this.busy.set(false);
    }
  }
  async saveProfile() {
    await this.run(
      () => this.upi.saveProfile(this.upiId, this.payeeName),
      'UPI details saved privately. Published receipts keep their original payee details.',
    );
  }
  async chooseReceipt(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.run(async () => {
      this.upload.set(await receiptImage(file));
    }, 'Receipt prepared locally. Check legibility and privacy before publishing.');
  }
  preview(): { id: string; amount: number }[] {
    try {
      const group = this.available().find((g) => g.id === this.poolId);
      if (!group || !this.total) return [];
      return Object.entries(allocateReceipt(group, rupeesToPaise(this.total))).map(
        ([id, amount]) => ({ id, amount }),
      );
    } catch {
      return [];
    }
  }
  async publish() {
    await this.run(async () => {
      if (!this.poolId || !this.upload())
        throw new Error('Select an ordered pool and upload its receipt.');
      if (!this.receiptConfirmed)
        throw new Error('Confirm that this receipt and total describe the purchase you paid for.');
      await this.upi.publish(this.poolId, rupeesToPaise(this.total), this.upload());
      this.poolId = '';
      this.total = '';
      this.upload.set('');
      this.receiptConfirmed = false;
    }, 'Receipt published. Amounts and this payee are now frozen; members can reimburse the host.');
  }
  memberName(b: UpiBill, uid: string) {
    return uid === this.uid()
      ? 'You'
      : uid === b.hostId
        ? 'Host'
        : `Member ${b.memberIds.indexOf(uid) + 1}`;
  }
  entries(b: UpiBill) {
    return (this.upi.entries()[b.id] ?? [])
      .slice()
      .sort((a, c) => b.memberIds.indexOf(a.payerId) - b.memberIds.indexOf(c.payerId));
  }
  async showReceipt(b: UpiBill) {
    await this.run(async () => {
      this.receipt.set(await this.upi.receipt(b.id));
      this.receiptTitle.set(`Receipt · ${b.id}`);
    }, '');
  }
  async showQr(b: UpiBill, e: UpiEntry, refund = false) {
    await this.run(async () => {
      if (
        refund
          ? this.uid() !== e.hostId || e.status !== 'REFUND_PENDING' || e.refundSent
          : !['PENDING', 'REJECTED'].includes(e.status) || this.uid() !== e.payerId
      )
        throw new Error('Refresh payment status before proceeding.');
      const p = refund
        ? { upiId: e.refundUpiId, payeeName: e.refundPayeeName }
        : { upiId: b.upiId, payeeName: b.payeeName };
      const raw = upiLink(
        p,
        e.amountPaise,
        `CS${b.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)}${e.payerId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}${refund ? 'R' : 'P'}`,
        refund ? 'CartSync reimbursement return' : 'CartSync shared purchase',
      );
      const { toDataURL } = await import('qrcode');
      const image = await toDataURL(raw, {
        errorCorrectionLevel: 'M',
        width: 320,
        margin: 4,
        color: { dark: '#10271d', light: '#ffffff' },
      });
      this.qr.set({
        image,
        href: this.sanitizer.bypassSecurityTrustUrl(raw),
        raw,
        name: p.payeeName,
        upiId: p.upiId,
        amount: e.amountPaise,
        refund,
        billId: b.id,
        payerId: e.payerId,
        revision: e.revision,
      });
    }, 'Opening a UPI app does not change payment status. Check recipient and amount in your bank/UPI app.');
  }
  async copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.message.set('Copied. Verify the recipient name and amount in your UPI app.');
    } catch {
      this.message.set('Copy is unavailable. Select and copy the displayed UPI ID manually.');
    }
  }
  open(bill: UpiBill, entry: UpiEntry, action: UpiAction) {
    this.reference = '';
    this.note = '';
    this.attest = false;
    this.refundUpiId = this.upi.profile()?.upiId ?? '';
    this.refundName = this.upi.profile()?.payeeName ?? '';
    this.modal.set({ bill, entry, action, title: this.modalTitle[action] });
  }
  needsReference() {
    return ['SUBMIT_PAYMENT', 'SEND_REFUND'].includes(this.modal()?.action ?? '');
  }
  needsDestination() {
    return (
      this.modal()?.action === 'SET_REFUND_DESTINATION' ||
      (this.modal()?.action === 'REQUEST_REFUND' && this.modal()?.entry.payerId === this.uid())
    );
  }
  needsNote() {
    return ['REJECT_PAYMENT', 'REQUEST_REFUND', 'CANCEL_REFUND'].includes(
      this.modal()?.action ?? '',
    );
  }
  needsAttest() {
    return (
      [
        'SUBMIT_PAYMENT',
        'APPROVE_PAYMENT',
        'SEND_REFUND',
        'CONFIRM_REFUND',
        'SET_REFUND_DESTINATION',
      ].includes(this.modal()?.action ?? '') || this.needsDestination()
    );
  }
  async submit() {
    const m = this.modal();
    if (!m) return;
    if (this.needsAttest() && !this.attest) {
      this.message.set('Confirm that you checked the bank details and transaction first.');
      return;
    }
    await this.run(async () => {
      await this.upi.act(m.bill.id, m.entry.payerId, m.action, {
        reference: this.reference,
        note: this.note,
        upiId: this.refundUpiId,
        payeeName: this.refundName,
      });
      this.modal.set(null);
      this.qr.set(null);
    }, 'Record saved. Confirmation is manual, not independently verified by a bank.');
  }
  async showHistory(b: UpiBill, e: UpiEntry) {
    await this.run(async () => {
      this.history.set(await this.upi.history(b.id, e.payerId));
      this.historyTitle.set(`${this.memberName(b, e.payerId)} · ${this.money(e.amountPaise)}`);
    }, '');
  }
  date(value: any) {
    return value?.toDate?.().toLocaleString() ?? 'Saving…';
  }
}
