import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { WalletPageComponent } from './wallet-page.component';
import { DirectUpiService } from '../services/direct-upi.service';
import type { UpiBill, UpiEntry } from '../upi-models';
vi.mock('qrcode', () => ({ toDataURL: async () => 'data:image/png;base64,QRTEST' }));
const bill: UpiBill = {
  id: 'bill-one',
  poolId: 'bill-one',
  hostId: 'host',
  memberIds: ['host', 'payer'],
  upiId: 'host@bank',
  payeeName: 'Host Member',
  totalPaise: 20000,
  memberAmounts: { host: 10000, payer: 10000 },
};
const pending: UpiEntry = {
  billId: bill.id,
  payerId: 'payer',
  hostId: 'host',
  amountPaise: 10000,
  status: 'PENDING',
  paymentReference: '',
  refundReference: '',
  refundUpiId: '',
  refundPayeeName: '',
  refundSent: false,
  refundReason: '',
  reviewNote: '',
  revision: 0,
  lastEventId: '',
  verification: 'MANUAL',
};
function setup(uid = 'payer', entry = pending) {
  const service = {
    account: { user: signal({ uid }), authorizedTeam: signal(true), orders: signal([]) },
    profile: signal(null),
    bills: signal([bill]),
    entries: signal({ [bill.id]: [entry] }),
    error: signal(''),
    loading: signal(false),
    act: vi.fn(async () => {}),
    saveProfile: vi.fn(async () => {}),
    publish: vi.fn(async () => {}),
    history: vi.fn(async () => []),
    receipt: vi.fn(async () => 'data:image/jpeg;base64,TEST'),
  };
  TestBed.configureTestingModule({
    imports: [WalletPageComponent],
    providers: [provideRouter([]), { provide: DirectUpiService, useValue: service }],
  });
  const fixture = TestBed.createComponent(WalletPageComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, service };
}
describe('Direct UPI interface', () => {
  it('opens a locally generated request without claiming a successful payment', async () => {
    const { fixture, component, service } = setup();
    await component.showQr(bill, pending);
    fixture.detectChanges();
    expect(component.qr()?.raw).toContain('upi://pay?');
    expect(component.qr()?.raw).toContain('am=100.00');
    expect(service.act).not.toHaveBeenCalled();
    expect(service.entries()[bill.id][0].status).toBe('PENDING');
    expect(fixture.nativeElement.textContent).toContain('no status changes');
    expect(fixture.nativeElement.querySelector('a[href^="upi://pay?"]')).toBeTruthy();
  });
  it('requires an explicit host attestation before manually approving payment', async () => {
    const entry = {
      ...pending,
      status: 'AWAITING_VERIFICATION' as const,
      paymentReference: '123456789012',
    };
    const { component, service } = setup('host', entry);
    component.open(bill, entry, 'APPROVE_PAYMENT');
    await component.submit();
    expect(service.act).not.toHaveBeenCalled();
    component.attest = true;
    await component.submit();
    expect(service.act).toHaveBeenCalledWith(
      bill.id,
      'payer',
      'APPROVE_PAYMENT',
      expect.anything(),
    );
    expect(component.message()).toContain('not independently verified');
  });
  it('shows member-only actions and warns against paying again after a rejected claim', () => {
    const { fixture } = setup('payer', {
      ...pending,
      status: 'REJECTED',
      paymentReference: '123456789012',
    });
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Check with the host before paying again');
    expect(text).not.toContain('Verify & approve manually');
  });
  it('keeps refunds pending until the original payer confirms receipt', () => {
    const entry = {
      ...pending,
      status: 'REFUND_PENDING' as const,
      refundSent: true,
      refundUpiId: 'payer@bank',
      refundPayeeName: 'Payer Member',
      refundReference: '999999999999',
    };
    const { fixture, service } = setup('payer', entry);
    expect(fixture.nativeElement.textContent).toContain('Confirm refund reached my account');
    expect(service.act).not.toHaveBeenCalled();
  });
  it('shows no payment requests before a receipt has been published', () => {
    const { fixture, service } = setup();
    service.bills.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No receipt-backed payment requests yet');
    expect(service.act).not.toHaveBeenCalled();
  });
});
