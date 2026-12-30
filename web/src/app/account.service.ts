import { Injectable, NgZone, inject, signal } from '@angular/core';
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, User, connectAuthEmulator, getAuth, onAuthStateChanged,
  signInWithPopup, signOut, reauthenticateWithPopup,
} from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getFirestore, onSnapshot, query, where } from 'firebase/firestore';
import { firebaseConfig, firebaseEmulators } from './firebase.config';
import { executeSparkAction } from './spark-actions';

@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly zone = inject(NgZone);
  readonly configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
  private readonly app = this.configured ? initializeApp(firebaseConfig) : null;
  private readonly auth = this.app ? getAuth(this.app) : null;
  private readonly db = this.app ? getFirestore(this.app) : null;
  private functionsConnected=false;
  readonly user = signal<User | null>(null);
  readonly authorizedTeam = signal(false);
  readonly pickupOwnerTag = signal<string|null>(null);
  readonly privatePickupPoints = signal<any[]>([]);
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
  readonly payments = signal<any[]>([]);
  private subscriptions: (() => void)[] = [];
  private sessionVersion = 0;
  private privatePointSubscription: (()=>void)|null = null;
  private privatePointId: string|null = null;

  constructor() {
    if (!this.auth || !this.db) return;
    if (firebaseEmulators.auth) connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    if (firebaseEmulators.firestore) connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
    onAuthStateChanged(this.auth, (user) => this.acceptSession(user));
  }

  private async acceptSession(user: User|null): Promise<void> {
    const version = this.zone.run(() => {
      this.sessionVersion++;
      this.subscriptions.forEach((unsubscribe) => unsubscribe());
      this.subscriptions = [];
      this.privatePointSubscription?.();this.privatePointSubscription=null;this.privatePointId=null;
      this.privatePickupPoints.set([]);this.authorizedTeam.set(false);this.pickupOwnerTag.set(null);
      this.savedCart.set({});
      this.activeGroupId.set(null);
      this.memberships.set([]);
      this.orders.set([]);
      this.pickupPoints.set([]);
      this.catalog.set([]);
      this.lobby.set([]);
      this.payments.set([]);
      this.error.set('');
      this.user.set(user);
      this.loading.set(!!user);
      return this.sessionVersion;
    });
    if (!user) return;
    try {
      const token = await user.getIdTokenResult(true);
      if (version !== this.sessionVersion || this.auth?.currentUser?.uid !== user.uid) return;
      this.zone.run(()=>{
        const approved = token.claims['cartsyncTeam'] === true && user.emailVerified === true;
        this.authorizedTeam.set(approved);
        this.pickupOwnerTag.set(typeof token.claims['cartsyncPickupTag']==='string'?token.claims['cartsyncPickupTag']:null);
        if (approved) this.subscribe(user.uid);
        else this.error.set('This Google account is not approved for the private CartSync team.');
        this.loading.set(false);
      });
    } catch {
      if (version === this.sessionVersion) this.zone.run(()=>{this.loading.set(false);this.error.set('Could not verify team access. Please retry.');});
    }
  }

  async refreshAccess(): Promise<void> { await this.acceptSession(this.auth?.currentUser??null); }

  teamDatabase(){if(!this.db||!this.authorizedTeam())throw new Error('Sign in with an approved account.');return this.db;}

  async reauthenticateUpi():Promise<void>{
    const user=this.auth?.currentUser;if(!user||!this.authorizedTeam())throw new Error('Sign in first.');
    // Start the popup within the click gesture, before any lazy module/network wait.
    await reauthenticateWithPopup(user,new GoogleAuthProvider());await user.getIdToken(true);
  }

  private syncPrivatePickup(uid:string,version:number):void {
    const group=this.orders().find(g=>g.id===this.activeGroupId());
    const pointId=group?.pickupPointId;
    const id=pointId && this.pickupPoints().some(p=>p.id===pointId&&p.kind==='shared-area')?pointId:null;
    if(id===this.privatePointId)return;
    this.privatePointSubscription?.();this.privatePointSubscription=null;this.privatePointId=id;this.privatePickupPoints.set([]);
    if(!id)return;
    this.privatePointSubscription=onSnapshot(doc(this.db!,'privatePickupPoints',id),snapshot=>{
      if(version===this.sessionVersion&&this.auth?.currentUser?.uid===uid&&this.privatePointId===id)
        this.zone.run(()=>this.privatePickupPoints.set(snapshot.exists()?[{...snapshot.data(),id}]:[]));
    },()=>{if(version===this.sessionVersion&&this.privatePointId===id)this.zone.run(()=>this.privatePickupPoints.set([]));});
  }

  private subscribe(uid: string): void {
    const database = this.db!;
    const version = this.sessionVersion;
    const publish = (update: () => void) => {
      if (version === this.sessionVersion && this.auth?.currentUser?.uid === uid) this.zone.run(update);
    };
    const fail = (error: Error) => publish(() => this.error.set(error.message));
    this.subscriptions.push(
      onSnapshot(doc(database, 'carts', uid), (snapshot) => publish(() => {
        this.savedCart.set(snapshot.data()?.['items'] ?? {});
        this.activeGroupId.set(snapshot.data()?.['activeGroupId'] ?? null);
        this.syncPrivatePickup(uid,version);
      }), fail),
      onSnapshot(collection(database, 'catalog'), (snapshot) => publish(() => {
        // Keep unavailable product metadata so existing cart lines can still be removed.
        this.catalog.set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
      onSnapshot(collection(database, 'lobby'), (snapshot) => publish(() => {
        this.lobby.set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
      }), fail),
      onSnapshot(query(collection(database, 'groups'), where('memberIds', 'array-contains', uid)), (snapshot) => publish(() => {
        this.memberships.set(snapshot.docs.map((item) => item.id));
        this.orders.set(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
        this.syncPrivatePickup(uid,version);
      }), fail),
      onSnapshot(collection(database, 'pickupPoints'), (snapshot) => publish(() => {
        this.pickupPoints.set(snapshot.docs.filter((item) => item.data()['active']).map((item) => ({ ...item.data(), id: item.id })));
        this.syncPrivatePickup(uid,version);
      }), fail),
      onSnapshot(query(collection(database,'paymentIntents'),where('uid','==',uid)),snapshot=>publish(()=>this.payments.set(snapshot.docs.map(d=>({...d.data(),id:d.id})))),fail),
    );
  }

  async login(): Promise<void> {
    if (this.busy()) return;
    if (!this.auth) { this.error.set('Firebase connection is awaiting project configuration.'); return; }
    this.busy.set(true);
    this.error.set('');
    try {
      await signInWithPopup(this.auth, new GoogleAuthProvider());
      await this.refreshAccess();
      if (this.authorizedTeam()) await this.call('ensureProfile', {});
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed. Please retry.');
    } finally { this.busy.set(false); }
  }

  async logout(): Promise<void> {
    try { if (this.auth) await signOut(this.auth); }
    catch { this.error.set('Could not sign out. Please retry.'); }
  }

  async exportMyData(): Promise<void> {
    const user=this.auth?.currentUser;if(!user||!this.authorizedTeam())throw new Error('Sign in first.');
    await(await import('./account-data-actions')).exportAccount(this.db!,user,this.orders(),this.payments());
  }

  async deleteMyAccount(): Promise<void> {
    const user=this.auth?.currentUser;if(!user||!this.authorizedTeam()||this.busy())return;
    this.busy.set(true);this.error.set('');
    try{
      await this.reauthenticateUpi();
      await(await import('./account-data-actions')).deleteAccount(this.db!,user);
    }catch(e){this.error.set(e instanceof Error?e.message:'Deletion failed; retry or contact the project owner.');}
    finally{this.busy.set(false);}
  }

  async call(name: string, data: unknown): Promise<unknown> {
    // Firebase updates currentUser before Angular's auth-state listener necessarily runs.
    const user = this.auth?.currentUser;
    if (!this.app || !user || !this.authorizedTeam()) throw new Error('Sign in with an approved team account to continue.');
    if (!firebaseEmulators.functions) return executeSparkAction(this.db!, user, name, data);
    const {getFunctions,connectFunctionsEmulator,httpsCallable}=await import('firebase/functions');
    const functions=getFunctions(this.app,'asia-south1');
    if(!this.functionsConnected){connectFunctionsEmulator(functions,'127.0.0.1',firebaseEmulators.functionsPort);this.functionsConnected=true;}
    return (await httpsCallable(functions, name)(data)).data;
  }
}
