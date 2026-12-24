import { Injectable, NgZone, inject, signal } from '@angular/core';
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, User, connectAuthEmulator, getAuth, onAuthStateChanged,
  signInWithPopup, signOut,
} from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getFirestore, onSnapshot, query, where } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { firebaseConfig, firebaseEmulators } from './firebase.config';
import { executeSparkAction } from './spark-actions';

@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly zone = inject(NgZone);
  readonly configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
  private readonly app = this.configured ? initializeApp(firebaseConfig) : null;
  private readonly auth = this.app ? getAuth(this.app) : null;
  private readonly db = this.app ? getFirestore(this.app) : null;
  private readonly functions = this.app ? getFunctions(this.app, 'asia-south1') : null;
  readonly user = signal<User | null>(null);
  readonly loading = signal(this.configured);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly savedCart = signal<Record<string, number>>({});
  readonly activeGroupId = signal<string | null>(null);
  readonly memberships = signal<string[]>([]);
  readonly catalog = signal<any[]>([]);
  readonly lobby = signal<any[]>([]);
  readonly orders = signal<any[]>([]);
  readonly pickupPoints = signal<any[]>([]);
  private subscriptions: (() => void)[] = [];

  constructor() {
    if (!this.auth || !this.db || !this.functions) return;
    if (firebaseEmulators.auth) connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    if (firebaseEmulators.firestore) connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
    if (firebaseEmulators.functions) connectFunctionsEmulator(this.functions, '127.0.0.1', firebaseEmulators.functionsPort);
    onAuthStateChanged(this.auth, (user) => this.zone.run(() => {
      this.subscriptions.forEach((unsubscribe) => unsubscribe());
      this.subscriptions = [];
      this.savedCart.set({});
      this.activeGroupId.set(null);
      this.memberships.set([]);
      this.orders.set([]);
      this.pickupPoints.set([]);
      this.catalog.set([]);
      this.lobby.set([]);
      this.user.set(user);
      this.loading.set(false);
      if (user) this.subscribe(user.uid);
    }));
  }

  private subscribe(uid: string): void {
    const database = this.db!;
    const fail = (error: Error) => this.zone.run(() => this.error.set(error.message));
    this.subscriptions.push(
      onSnapshot(doc(database, 'carts', uid), (snapshot) => this.zone.run(() => {
        this.savedCart.set(snapshot.data()?.['items'] ?? {});
        this.activeGroupId.set(snapshot.data()?.['activeGroupId'] ?? null);
      }), fail),
      onSnapshot(collection(database, 'catalog'), (snapshot) => this.zone.run(() => {
        this.catalog.set(snapshot.docs.filter((item) => item.data()['available'] === true).map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
      onSnapshot(collection(database, 'lobby'), (snapshot) => this.zone.run(() => {
        this.lobby.set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
      onSnapshot(query(collection(database, 'groups'), where('memberIds', 'array-contains', uid)), (snapshot) => this.zone.run(() => {
        this.memberships.set(snapshot.docs.map((item) => item.id));
        this.orders.set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
      onSnapshot(collection(database, 'pickupPoints'), (snapshot) => this.zone.run(() => {
        this.pickupPoints.set(snapshot.docs.filter((item) => item.data()['active']).map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
    );
  }

  async login(): Promise<void> {
    if (!this.auth) { this.error.set('Firebase connection is awaiting project configuration.'); return; }
    this.busy.set(true);
    this.error.set('');
    try {
      await signInWithPopup(this.auth, new GoogleAuthProvider());
      await this.call('ensureProfile', {});
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed. Please retry.');
    } finally { this.busy.set(false); }
  }

  async logout(): Promise<void> {
    try { if (this.auth) await signOut(this.auth); }
    catch { this.error.set('Could not sign out. Please retry.'); }
  }

  async call(name: string, data: unknown): Promise<unknown> {
    if (!this.functions || !this.user()) throw new Error('Sign in to continue.');
    if (!firebaseEmulators.functions) return executeSparkAction(this.db!, this.user()!, name, data);
    return (await httpsCallable(this.functions, name)(data)).data;
  }
}
