import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { App } from './app';
import { routes } from './app.routes';
import { AccountService } from './account.service';
import { CartSyncStore } from './services/cartsync-store.service';
import { AssistantPageComponent } from './pages/assistant-page.component';

function createMockAccount() {
  return {
    user: signal(null as any),
    authorizedTeam:signal(true),
    loading: signal(false),
    busy: signal(false),
    error: signal(''),
    savedCart: signal<Record<string, number>>({}),
    activeGroupId: signal<string|null>(null),
    memberships: signal<string[]>([]),
    catalog: signal<any[]>([]),
    lobby: signal<any[]>([]),
    orders: signal<any[]>([]),
    pickupPoints: signal<any[]>([]),
    login: vi.fn(),
    logout: vi.fn(),
    call: vi.fn().mockResolvedValue({ ok: true }),
  };
}

describe('App', () => {
  let mockAccount: ReturnType<typeof createMockAccount>;

  beforeEach(async () => {
    mockAccount = createMockAccount();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: AccountService, useValue: mockAccount },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('renders the active pool link before its group snapshot has loaded', async () => {
    const fixture=TestBed.createComponent(App);const router=TestBed.inject(Router);
    mockAccount.user.set({uid:'test',displayName:'Shopper'});
    mockAccount.catalog.set([{id:'milk',name:'Milk',pack:'500 ml',pricePaise:2800,category:'Dairy'}]);
    mockAccount.savedCart.set({milk:1});mockAccount.activeGroupId.set('pool-loading');
    await router.navigateByUrl('/pools');await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('a[href="/groups/pool-loading"]')?.textContent).toContain('View your active pool');
  });

  it('keeps a sold-out cart item visible and removable while preventing increases',async()=>{
    const fixture=TestBed.createComponent(App);const router=TestBed.inject(Router);
    mockAccount.user.set({uid:'test'});mockAccount.savedCart.set({milk:2});
    mockAccount.catalog.set([{id:'milk',name:'Milk',pack:'500 ml',pricePaise:2800,category:'Dairy',available:false}]);
    await router.navigateByUrl('/cart');await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Unavailable');
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="Increase Milk"]')?.disabled).toBe(true);
    root.querySelector<HTMLButtonElement>('button[aria-label="Decrease Milk"]')!.click();await fixture.whenStable();
    expect(mockAccount.call).toHaveBeenCalledWith('changeCart',expect.objectContaining({productId:'milk',delta:-1}));
  });

  it('shows Google sign-in before accessing a private shopping session', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.auth-card button')?.textContent).toContain('Continue with Google');
  });

  it('shows location-specific sold-out products and permits removal, while a different PIN is unverified', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(CartSyncStore);
    mockAccount.user.set({ uid: 'test' });
    mockAccount.catalog.set([{ id: 'milk', name: 'Milk', pack: '500 ml', pricePaise: 3500, category: 'Dairy',
      regionalStock: { '136027': { status: 'unavailable', observedAt: new Date(Date.now() - 1000).toISOString(), sourceUrl: 'https://blinkit.com' } } }]);
    await TestBed.inject(Router).navigateByUrl('/discover'); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.product-card')?.textContent).toContain('Not available at this location · 136027');
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="Add Milk"]')?.disabled).toBe(true);
    await store.addProduct('milk'); expect(mockAccount.call).not.toHaveBeenCalled();
    const pin = root.querySelector<HTMLInputElement>('#delivery-pin')!;
    pin.value = '110001'; pin.dispatchEvent(new Event('input'));
    root.querySelector<HTMLFormElement>('.delivery-area form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    expect(store.deliveryPincode()).toBe('110001');
    expect(root.querySelector('.product-card')?.textContent).toContain('Availability not verified · 110001');
    expect(root.querySelector<HTMLButtonElement>('button[aria-label="Add Milk"]')?.disabled).toBe(false);
    pin.value = '000000'; pin.dispatchEvent(new Event('input'));
    root.querySelector<HTMLFormElement>('.delivery-area form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable(); expect(store.deliveryPincode()).toBe('110001');
    expect(root.querySelector('.delivery-area [role="alert"]')?.textContent).toContain('six-digit');
    expect(root.querySelector('.catalog-footer a[href="/privacy"]')).toBeTruthy();
    root.querySelector<HTMLAnchorElement>('.footer-categories a')!.click(); await fixture.whenStable();
    expect(root.querySelector('.category-chip.selected')?.textContent).toContain('Dairy');
  });

  it('surfaces multiple departments before repeating products from a large category', async () => {
    const fixture = TestBed.createComponent(App); mockAccount.user.set({ uid: 'test' });
    mockAccount.catalog.set([
      ...Array.from({ length: 30 }, (_, i) => ({ id: `snack-${i}`, name: `A snack ${i}`, pack: '100 g', category: 'Snacks', pricePaise: 1000 })),
      { id: 'soap', name: 'Z soap', pack: '100 g', category: 'Bath & Body', pricePaise: 2000 },
    ]);
    await TestBed.inject(Router).navigateByUrl('/discover'); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.product-card')[1].textContent).toContain('Z soap');
    expect(root.querySelectorAll('.department-grid button').length).toBe(2);
  });

  it('filters subcategories, searches their names, and resets the selection between departments', async () => {
    const fixture = TestBed.createComponent(App); mockAccount.user.set({ uid:'test' });
    mockAccount.catalog.set([
      { id:'a', name:'Everyday Blend', pack:'100 g', category:'Tea', subcategory:'Green Tea', pricePaise:1000 },
      { id:'b', name:'Morning Blend', pack:'100 g', category:'Tea', subcategory:'Black Tea', pricePaise:1000 },
      { id:'c', name:'Notebook', pack:'1 pc', category:'Stationery', subcategory:'Notebooks', pricePaise:1000 },
      { id:'in-old', name:'Old sample', pack:'1 pc', category:'Samples', priceType:'demo', emoji:'☕', pricePaise:1000 },
    ]);
    await TestBed.inject(Router).navigateByUrl('/discover'); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.product-card').length).toBe(3);
    const tea = [...root.querySelectorAll<HTMLButtonElement>('.category-chip')].find(b => b.textContent?.includes('Tea'))!;
    tea.click(); await fixture.whenStable();
    const subcategory = root.querySelector<HTMLSelectElement>('select[aria-label="Product subcategory"]')!;
    subcategory.value = 'Green Tea'; subcategory.dispatchEvent(new Event('change')); await fixture.whenStable();
    expect(root.querySelectorAll('.product-card').length).toBe(1);
    expect(root.querySelector('.product-card')?.textContent).toContain('Everyday Blend');
    [...root.querySelectorAll<HTMLButtonElement>('.category-chip')].find(b => b.textContent?.includes('Stationery'))!.click(); await fixture.whenStable();
    expect(root.querySelector<HTMLSelectElement>('select[aria-label="Product subcategory"]')?.value).toBe('');
    expect(root.querySelector('.product-card')?.textContent).toContain('Notebook');
    TestBed.inject(CartSyncStore).account.savedCart.set({ 'in-old': 1 }); await fixture.whenStable();
    expect(root.querySelector('.category-row')?.textContent).toContain('Samples');
  });

  it('lets a signed-in shopper browse photos, paginate and search by pack', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/discover');
    mockAccount.user.set({ uid: 'test', displayName: 'Shopper' });
    mockAccount.catalog.set(
      Array.from({ length: 25 }, (_, i) => ({
        id: `fixture-${i}`,
        name: `Essential ${String(i).padStart(2, '0')}`,
        pack: i === 24 ? '500 ml' : '1 kg',
        category: 'Groceries',
        pricePaise: 1000 + i,
        imageUrl: 'https://cdn.grofers.com/fixture.jpg',
        priceType: 'reference',
      })),
    );
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.product-card').length).toBe(24);
    expect(root.querySelector('.product-photo')?.getAttribute('alt')).toContain('1 kg');
    const next = Array.from(root.querySelectorAll<HTMLButtonElement>('.catalog-pagination button')).find(
      (b) => b.textContent?.includes('Next'),
    )!;
    next.click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.product-card').length).toBe(1);
    const search = root.querySelector<HTMLInputElement>('input[aria-label="Search products"]')!;
    search.value = '500 ml';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(root.querySelectorAll('.product-card').length).toBe(1);
    expect(root.querySelector('.product-card h3')?.textContent).toContain('Essential 24');
    expect(root.querySelector('.catalog-pagination')).toBeNull();
  });

  it('filters expired pools out of openPools and aggregates host merged shopping list', async () => {
    const store = TestBed.inject(CartSyncStore);
    mockAccount.catalog.set([
      { id: 'milk', name: 'Taaza Milk', pack: '500 ml', category: 'Groceries', pricePaise: 2800 },
      { id: 'bread', name: 'Wheat Bread', pack: '400 g', category: 'Groceries', pricePaise: 4500 },
    ]);
    const future = Date.now() + 20 * 60_000;
    const past = Date.now() - 5 * 60_000;
    mockAccount.lobby.set([
      { id: 'p-open', place: 'Library', pickupPointId: 'library', merchantId: 'demo-store', members: 2, goal: 5, state: 'OPEN', subtotalPaise: 7300, expiresAt: future },
      { id: 'p-expired', place: 'Gate', pickupPointId: 'main-gate', merchantId: 'demo-store', members: 1, goal: 5, state: 'OPEN', subtotalPaise: 2800, expiresAt: past },
    ]);

    expect(store.openPools().map((p) => p.id)).toEqual(['p-open']);

    const merged = store.mergedItemsForOrder({
      id: 'p-open',
      hostId: 'u1',
      memberIds: ['u1', 'u2'],
      memberCarts: {
        u1: { items: { milk: 2, bread: 1 }, subtotalPaise: 10100 },
        u2: { items: { milk: 1 }, subtotalPaise: 2800 },
      },
      merchantId: 'demo-store',
      pickupPointId: 'library',
      capacity: 5,
      state: 'OPEN',
      subtotalPaise: 12900,
    });
    expect(merged.find((m) => m.productId === 'milk')?.totalQty).toBe(3);
    expect(merged.find((m) => m.productId === 'bread')?.totalQty).toBe(1);
  });

  it('validates grounded AI assistant proposals against catalog and isolates unmatched phrases', async () => {
    mockAccount.catalog.set([
      { id: 'milk', name: 'Amul Taaza Milk', pack: '500 ml', category: 'Dairy', pricePaise: 2800 },
      { id: 'bread', name: 'Whole Wheat Bread', pack: '400 g', category: 'Bakery', pricePaise: 4500 },
    ]);
    const fixture = TestBed.createComponent(AssistantPageComponent);
    const comp = fixture.componentInstance;
    comp.prompt.set('2 milk, unicorn dust');
    await comp.proposeCart();
    expect(comp.proposals().length).toBe(1);
    expect(comp.proposals()[0].itemId).toBe('milk');
    expect(comp.proposals()[0].qty).toBe(2);
    expect(comp.unmatched()).toEqual(['unicorn dust']);
  });

  it('handles add-to-cart, radius selection, and view-cart dock navigation', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const store = TestBed.inject(CartSyncStore);
    await router.navigateByUrl('/discover');
    mockAccount.user.set({ uid: 'test', displayName: 'Shopper' });
    mockAccount.catalog.set([
      { id: 'milk', name: 'Amul Milk', pack: '500 ml', category: 'Dairy', pricePaise: 2800 },
    ]);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    const addBtn = root.querySelector<HTMLButtonElement>('button[aria-label="Add Amul Milk"]')!;
    addBtn.click();
    await fixture.whenStable();
    expect(mockAccount.call).toHaveBeenCalledWith('changeCart', expect.objectContaining({ productId: 'milk', delta: 1 }));

    const radiusSelect = root.querySelector<HTMLSelectElement>('select[aria-label="Select walking radius"]')!;
    radiusSelect.value = '750';
    radiusSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(store.maxWalkM()).toBe(750);

    const dock = root.querySelector<HTMLAnchorElement>('.cart-dock')!;
    dock.click();
    await fixture.whenStable();
    expect(router.url).toBe('/cart');
  });

  it('cycles theme mode manually between auto, dark, and light', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    mockAccount.user.set({ uid: 'test', displayName: 'Shopper' });
    await fixture.whenStable();

    expect(app.themeMode()).toBe('auto');
    const toggleBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Toggle color theme"]')!;
    toggleBtn.click();
    expect(app.themeMode()).toBe('dark');
    expect(app.isDarkTheme()).toBe(true);
    toggleBtn.click();
    expect(app.themeMode()).toBe('light');
    expect(app.isDarkTheme()).toBe(false);
    toggleBtn.click();
    expect(app.themeMode()).toBe('auto');
  });

  it('supports pan-India region switching, custom pin area label, and deterministic 4-digit pickup PINs', () => {
    const store = TestBed.inject(CartSyncStore);
    store.selectLandmark('bengaluru');
    expect(store.selectedLandmark().city).toBe('Bengaluru');
    expect(store.areaDisplayLabel()).toContain('Bengaluru');
    store.setCustomCoords(19.076, 72.8777, 'Bandra West, Mumbai');
    expect(store.areaDisplayLabel()).toBe('Bandra West, Mumbai');
    const pin = store.pickupPinFor('pool-123', 'user-abc');
    expect(pin).toMatch(/^\d{4}$/);
    expect(store.pickupPinFor('pool-123', 'user-abc')).toBe(pin);
  });

  it('hosts a pool at the user map-pinned location', async () => {
    const store = TestBed.inject(CartSyncStore);
    mockAccount.savedCart.set({ milk: 2 });
    store.setCustomCoords(19.076, 72.8777, 'Bandra West');
    const poolId = await store.createPoolAtSelectedLocation('Bandra Metro Exit');
    expect(poolId).toBeTruthy();
    expect(mockAccount.call).toHaveBeenCalledWith(
      'createPickupPoint',
      expect.objectContaining({ label: 'Bandra Metro Exit', lat: 19.076, lng: 72.8777 }),
    );
    expect(mockAccount.call).toHaveBeenCalledWith(
      'createPool',
      expect.objectContaining({ requestId: poolId }),
    );
  });

  it('opens profile details popover when clicking the profile avatar', async () => {
    const fixture = TestBed.createComponent(App);
    mockAccount.user.set({ uid: 'u-1', displayName: 'Anagh Sharma', email: 'anagh@example.com' });
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    const avatarBtn = root.querySelector<HTMLButtonElement>('button[aria-label="Profile details"]')!;
    avatarBtn.click();
    await fixture.whenStable();

    const popover = root.querySelector('.profile-popover');
    expect(popover?.textContent).toContain('Anagh Sharma');
    expect(popover?.textContent).toContain('anagh@example.com');
  });
});
