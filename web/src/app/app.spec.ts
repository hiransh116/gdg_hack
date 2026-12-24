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
});
