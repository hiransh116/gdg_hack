import { Injectable, NgZone, effect, inject, signal } from '@angular/core';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';
import { AccountService } from '../account.service';
import { publishUpiBill, saveUpiProfile, updateUpiEntry } from '../upi-actions';
import { type UpiProfile, type UpiBill, type UpiEntry, type UpiAction } from '../upi-models';

@Injectable({ providedIn: 'root' })
export class DirectUpiService {
  readonly account = inject(AccountService);
  private readonly zone = inject(NgZone);
  readonly profile = signal<UpiProfile | null>(null);
  readonly bills = signal<UpiBill[]>([]);
  readonly entries = signal<Record<string, UpiEntry[]>>({});
  readonly error = signal('');
  readonly loading = signal(true);
  private version = 0;
  constructor() {
    effect((onCleanup) => {
      const uid = this.account.user()?.uid,
        approved = this.account.authorizedTeam();
      const version = ++this.version;
      let billGeneration = 0;
      this.profile.set(null);
      this.bills.set([]);
      this.entries.set({});
      this.error.set('');
      this.loading.set(!!uid && approved);
      if (!uid || !approved) return;
      const db = this.account.teamDatabase();
      let members: (() => void)[] = [];
      const publish = (fn: () => void) => {
        if (this.version === version) this.zone.run(fn);
      };
      const fail = (_e: Error) =>
        publish(() => {
          this.loading.set(false);
          this.error.set(
            'Could not load payment records. Check your connection and refresh team access.',
          );
        });
      const profileStop = onSnapshot(
        doc(db, 'upiProfiles', uid),
        (s) => publish(() => this.profile.set(s.exists() ? (s.data() as UpiProfile) : null)),
        fail,
      );
      const billStop = onSnapshot(
        query(collection(db, 'upiBills'), where('memberIds', 'array-contains', uid)),
        (snapshot) => {
          if (this.version !== version) return;
          const generation = ++billGeneration;
          members.forEach((stop) => stop());
          members = [];
          const bills = snapshot.docs
            .map((d) => ({ ...d.data(), id: d.id }) as UpiBill)
            .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
          publish(() => {
            this.bills.set(bills);
            this.entries.set({});
            this.loading.set(false);
          });
          for (const b of bills) {
            const receive = (entries: UpiEntry[]) => {
              if (generation === billGeneration)
                publish(() => this.entries.update((all) => ({ ...all, [b.id]: entries })));
            };
            if (b.hostId === uid)
              members.push(
                onSnapshot(
                  collection(db, 'upiEntries', b.id, 'members'),
                  (s) => receive(s.docs.map((d) => d.data() as UpiEntry)),
                  fail,
                ),
              );
            else
              members.push(
                onSnapshot(
                  doc(db, 'upiEntries', b.id, 'members', uid),
                  (s) => receive(s.exists() ? [s.data() as UpiEntry] : []),
                  fail,
                ),
              );
          }
        },
        fail,
      );
      onCleanup(() => {
        profileStop();
        billStop();
        members.forEach((stop) => stop());
      });
    });
  }
  private context() {
    const user = this.account.user();
    if (!user) throw new Error('Sign in first.');
    return { user, db: this.account.teamDatabase() };
  }
  async saveProfile(upiId: string, payeeName: string) {
    await this.account.reauthenticateUpi();
    const { db, user } = this.context();
    await saveUpiProfile(db, user, upiId, payeeName);
  }
  async publish(poolId: string, totalPaise: number, image: string) {
    const { db, user } = this.context();
    await publishUpiBill(db, user, poolId, totalPaise, image);
  }
  async act(
    billId: string,
    payerId: string,
    action: UpiAction,
    input: Record<string, string> = {},
  ) {
    const { db, user } = this.context();
    await updateUpiEntry(db, user, billId, payerId, action, input);
  }
  async receipt(billId: string) {
    const { db } = this.context();
    const result = await getDoc(doc(db, 'upiReceipts', billId));
    if (!result.exists()) throw new Error('Receipt missing.');
    return result.data()['imageData'] as string;
  }
  async history(billId: string, payerId: string) {
    const { db } = this.context();
    return (await getDocs(collection(db, 'upiEntries', billId, 'members', payerId, 'events'))).docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a: any, b: any) => a.revision - b.revision);
  }
}
