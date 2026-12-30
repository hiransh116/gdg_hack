import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  auth: { currentUser:null as any },
  authChanged:null as any,
  listeners:[] as {ref:any,next:any,error:any,stop:ReturnType<typeof vi.fn>}[],
  action:vi.fn(),
  reauth:vi.fn(async(..._args:any[])=>{}),
}));
vi.mock('firebase/app',()=>({initializeApp:()=>({})}));
vi.mock('firebase/app-check',()=>({initializeAppCheck:()=>null,ReCaptchaEnterpriseProvider:class {},getToken:vi.fn()}));
vi.mock('firebase/auth',()=>({
  getAuth:()=>sdk.auth,GoogleAuthProvider:class {},connectAuthEmulator:vi.fn(),
  onAuthStateChanged:(_auth:any,callback:any)=>{sdk.authChanged=callback;return ()=>{};},
  signInWithPopup:async()=>({user:sdk.auth.currentUser}),signOut:async()=>{sdk.auth.currentUser=null;sdk.authChanged(null);},
  reauthenticateWithPopup:(...args:any[])=>sdk.reauth(...args),
}));
vi.mock('firebase/firestore',()=>({
  getFirestore:()=>({}),connectFirestoreEmulator:vi.fn(),
  arrayRemove:vi.fn(),arrayUnion:vi.fn(),deleteField:vi.fn(),increment:vi.fn(),serverTimestamp:vi.fn(),Timestamp:{fromMillis:vi.fn()},
  runTransaction:(...args:any[])=>sdk.action(...args),
  collection:(_db:any,path:string)=>({path}),doc:(_db:any,path:string,id:string)=>({path:`${path}/${id}`}),
  query:(target:any)=>target,where:()=>({}),
  onSnapshot:(ref:any,next:any,error:any)=>{const stop=vi.fn();sdk.listeners.push({ref,next,error,stop});return stop;},
}));
vi.mock('firebase/functions',()=>({getFunctions:()=>({}),connectFunctionsEmulator:vi.fn(),httpsCallable:vi.fn()}));
import { AccountService } from './account.service';
const approved=(uid:string)=>({uid,emailVerified:true,getIdToken:async()=>'test-token',getIdTokenResult:async()=>({claims:{cartsyncTeam:true,cartsyncPickupTag:`owner-${uid}`}})});

describe('Account session boundaries',()=>{
  beforeEach(()=>{
    sdk.auth.currentUser=null;sdk.authChanged=null;sdk.listeners=[];
    sdk.reauth.mockClear();
    sdk.action.mockReset().mockImplementation((_db:any,update:any)=>update({get:async()=>({exists:()=>true}),set:vi.fn()}));
    TestBed.configureTestingModule({providers:[AccountService]});
  });
  it('finishes popup login even when Angular has not received the auth-state notification yet',async()=>{
    const service=TestBed.inject(AccountService);
    const user={...approved('member-a'),displayName:'Member A'};sdk.auth.currentUser=user;
    expect(service.user()).toBeNull();
    await service.login();
    expect(sdk.action).toHaveBeenCalledTimes(1);
    expect(await service.call('ensureProfile',{})).toEqual({uid:'member-a'});
    expect(service.error()).toBe('');expect(service.busy()).toBe(false);
  });
  it('opens UPI profile verification within the click gesture before awaiting lazy code',async()=>{
    const service=TestBed.inject(AccountService),user=approved('member-a');sdk.auth.currentUser=user;await sdk.authChanged(user);
    const promise=service.reauthenticateUpi();expect(sdk.reauth).toHaveBeenCalledTimes(1);await promise;
  });
  it('ignores previous-account cart updates and errors after sign-out and account switching',async()=>{
    const service=TestBed.inject(AccountService);
    const first=approved('member-a');sdk.auth.currentUser=first;await sdk.authChanged(first);
    const old=sdk.listeners[0];old.next({data:()=>({items:{milk:2},activeGroupId:'pool-a'})});
    expect(service.savedCart()).toEqual({milk:2});
    sdk.auth.currentUser=null;await sdk.authChanged(null);
    expect(old.stop).toHaveBeenCalled();expect(service.savedCart()).toEqual({});expect(service.activeGroupId()).toBeNull();
    const next=approved('member-b');sdk.auth.currentUser=next;await sdk.authChanged(next);
    sdk.listeners[6].next({data:()=>({items:{bread:1}})});
    old.next({data:()=>({items:{milk:99},activeGroupId:'pool-a'})});old.error(new Error('Old session error'));
    expect(service.savedCart()).toEqual({bread:1});expect(service.activeGroupId()).toBeNull();expect(service.error()).toBe('');
  });
  it('keeps unavailable catalog metadata for existing carts and rejects calls after Firebase signs out',async()=>{
    const service=TestBed.inject(AccountService);const user=approved('member-a');sdk.auth.currentUser=user;await sdk.authChanged(user);
    sdk.listeners[1].next({docs:[{id:'milk',data:()=>({name:'Milk',available:false})}]});
    expect(service.catalog()[0].available).toBe(false);
    sdk.auth.currentUser=null;
    await expect(service.call('changeCart',{})).rejects.toThrow('Sign in');
    expect(sdk.action).not.toHaveBeenCalled();
  });
});
