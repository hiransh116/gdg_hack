import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { signal } from '@angular/core';
import { AccountService } from './account.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: AccountService, useValue: {
        user: signal(null), loading: signal(false), busy: signal(false), error: signal(''),
        savedCart: signal({}), memberships: signal([]), catalog: signal([]), lobby: signal([]),
        orders: signal([]), pickupPoints: signal([]),
      } }],
    })
      .compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('shows Google sign-in before accessing a private shopping session', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.auth-card button')?.textContent).toContain('Continue with Google');
  });

  it('lets a signed-in shopper browse photos, paginate and search by pack', async () => {
    const fixture = TestBed.createComponent(App);
    const account = TestBed.inject(AccountService);
    account.user.set({ uid: 'test', displayName: 'Shopper' } as any);
    account.catalog.set(Array.from({ length: 25 }, (_, i) => ({
      id: `fixture-${i}`, name: `Essential ${String(i).padStart(2,'0')}`,
      pack: i === 24 ? '500 ml' : '1 kg', category: 'Groceries',
      pricePaise: 1000 + i, imageUrl: 'https://cdn.grofers.com/fixture.jpg', priceType: 'reference',
    })));
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.product-card').length).toBe(24);
    expect(root.querySelector('.product-photo')?.getAttribute('alt')).toContain('1 kg');
    const next = Array.from(root.querySelectorAll<HTMLButtonElement>('.catalog-pagination button')).find(b => b.textContent?.includes('Next'))!;
    next.click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.product-card').length).toBe(1);
    const search = root.querySelector<HTMLInputElement>('input[aria-label="Search products"]')!;
    search.value = '500 ml'; search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(root.querySelectorAll('.product-card').length).toBe(1);
    expect(root.querySelector('.product-card h3')?.textContent).toContain('Essential 24');
    expect(root.querySelector('.catalog-pagination')).toBeNull();
  });
});
