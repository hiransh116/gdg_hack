import { Injectable, NgZone, inject, signal } from '@angular/core';
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } from 'firebase/app-check';
import {
  GoogleAuthProvider, User, connectAuthEmulator, getAuth, onAuthStateChanged,
  signInWithPopup, signOut, deleteUser, reauthenticateWithPopup,
} from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getFirestore, onSnapshot, query, where, getDocs, getDoc, writeBatch, serverTimestamp, deleteDoc, updateDoc } from 'firebase/firestore';
import { firebaseConfig, firebaseEmulators, appCheckSiteKey } from './firebase.config';
import { executeSparkAction } from './spark-actions';

@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly zone = inject(NgZone);
  readonly configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
  private readonly app = this.configured ? initializeApp(firebaseConfig) : null;
  private readonly appCheck = this.app && appCheckSiteKey && !firebaseEmulators.auth
    ? initializeAppCheck(this.app,{provider:new ReCaptchaEnterpriseProvider(appCheckSiteKey),isTokenAutoRefreshEnabled:true}):null;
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

  async paymentHeaders():Promise<Record<string,string>> {
    const user=this.auth?.currentUser;if(!user||!this.authorizedTeam())throw new Error('Sign in first.');
    return {'Content-Type':'application/json',Authorization:`Bearer ${await user.getIdToken()}`,...(this.appCheck?{'X-Firebase-AppCheck':(await getToken(this.appCheck)).token}:{})};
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
    const db=this.db!;
    const [profile,cart,pins]=await Promise.all([getDoc(doc(db,'users',user.uid)),getDoc(doc(db,'carts',user.uid)),getDocs(query(collection(db,'privatePickupPoints'),where('createdBy','==',user.uid)))]);
    const data={exportedAt:new Date().toISOString(),identity:{uid:user.uid,email:user.email,displayName:user.displayName},profile:profile.data(),cart:cart.data(),pickupPoints:pins.docs.map(d=>({id:d.id,...d.data()})),orders:this.orders().map(g=>({id:g.id,state:g.state,myItems:g.memberCarts?.[user.uid],subtotalPaise:g.subtotalPaise})),payments:this.payments()};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='cartsync-my-data.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async deleteMyAccount(): Promise<void> {
    const user=this.auth?.currentUser;if(!user||!this.authorizedTeam()||this.busy())return;
    this.busy.set(true);this.error.set('');
    try{
      await reauthenticateWithPopup(user,new GoogleAuthProvider());
      const db=this.db!;
      const [cart,groups,pins,receipts,payments]=await Promise.all([
        getDoc(doc(db,'carts',user.uid)),getDocs(query(collection(db,'groups'),where('memberIds','array-contains',user.uid))),
        getDocs(query(collection(db,'privatePickupPoints'),where('createdBy','==',user.uid))),getDocs(collection(db,'users',user.uid,'requests')),
        getDocs(query(collection(db,'paymentIntents'),where('uid','==',user.uid))),
      ]);
      if(cart.data()?.['activeGroupId']||groups.docs.some(g=>!['COMPLETED','CANCELLED'].includes(g.data()['state'])))throw new Error('Leave or complete active pools before deleting your account.');
      if(payments.docs.some(p=>!['refunded','failed','settled','cancelled'].includes(p.data()['state'])))throw new Error('Resolve pending payments or refunds with support before deletion.');
      // Shared order totals and pseudonymous membership remain for other members; erase only this member’s shopping detail.
      for(const group of groups.docs)await updateDoc(group.ref,{[`memberCarts.${user.uid}`]:{items:{},subtotalPaise:0},updatedAt:serverTimestamp()});
      if(cart.exists())await deleteDoc(cart.ref);
      const refs=[...receipts.docs.map(d=>d.ref),...pins.docs.flatMap(d=>[d.ref,doc(db,'pickupPoints',d.id)]),doc(db,'users',user.uid)];
      for(let i=0;i<refs.length;i+=200){const batch=writeBatch(db);refs.slice(i,i+200).forEach(ref=>batch.delete(ref));await batch.commit();}
      await deleteUser(user);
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
