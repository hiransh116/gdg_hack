// Trusted administration only. Keep the approved-email input file outside Git.
const fs=require('node:fs');const path=require('node:path');const {randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const req=require('node:module').createRequire(path.join(root,'functions/package.json'));
async function main(){
  const input=process.argv[2];if(!input||!process.argv.includes('--apply'))throw new Error('Usage: node tools/secure-team.cjs <private team JSON> --apply');
  const team=JSON.parse(fs.readFileSync(input,'utf8'));const emails=new Set(team.emails.map(e=>e.trim().toLowerCase()));
  if(emails.size!==4||!emails.has(team.adminEmail))throw new Error('Specify four unique approved emails and the owner admin.');
  const {getGlobalDefaultAccount}=require('firebase-tools/lib/auth');
  const {getCredentialPathAsync}=require('firebase-tools/lib/defaultCredentials');
  process.env.GOOGLE_APPLICATION_CREDENTIALS=await getCredentialPathAsync(getGlobalDefaultAccount());
  delete process.env.FIRESTORE_EMULATOR_HOST;delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  req('firebase-admin/app').initializeApp({projectId:'cartsync-hacksync-7f26'});
  const auth=req('firebase-admin/auth').getAuth(), db=req('firebase-admin/firestore').getFirestore();
  const users=[];let next;
  do{const page=await auth.listUsers(1000,next);users.push(...page.users);next=page.pageToken;}while(next);
  for(const email of emails)if(!users.some(u=>u.email?.toLowerCase()===email))users.push(await auth.createUser({email,emailVerified:false}));
  const tags=new Map();let approved=0,revoked=0;
  for(const user of users){
    const claims={...user.customClaims};const allow=emails.has(user.email?.toLowerCase());
    if(!allow&&!claims.cartsyncTeam)continue;
    claims.cartsyncTeam=allow;claims.cartsyncAdmin=allow&&user.email.toLowerCase()===team.adminEmail;
    claims.cartsyncPickupTag ||= randomUUID();tags.set(user.uid,claims.cartsyncPickupTag);
    await auth.setCustomUserClaims(user.uid,claims);
    if(allow)approved++;else{await auth.revokeRefreshTokens(user.uid);revoked++;}
  }
  const points=await db.collection('pickupPoints').get();let migrated=0;
  for(const point of points.docs){
    const p=point.data();if(!p.createdBy||!Number.isFinite(p.lat)||!Number.isFinite(p.lng))continue;
    let ownerTag=tags.get(p.createdBy);
    if(!ownerTag){try{const u=await auth.getUser(p.createdBy);ownerTag=u.customClaims?.cartsyncPickupTag||randomUUID();await auth.setCustomUserClaims(u.uid,{...u.customClaims,cartsyncPickupTag:ownerTag});}catch{ownerTag=randomUUID();}}
    const batch=db.batch();
    batch.set(db.doc(`privatePickupPoints/${point.id}`),{label:String(p.label).slice(0,100),lat:p.lat,lng:p.lng,createdBy:p.createdBy,createdAt:p.createdAt||new Date()},{merge:true});
    batch.set(point.ref,{label:'Shared pickup area',kind:'shared-area',areaLatE2:Math.round(p.lat*100),areaLngE2:Math.round(p.lng*100),ownerTag,active:p.active===true,createdAt:p.createdAt||new Date()});
    await batch.commit();
    const lobby=await db.collection('lobby').where('pickupPointId','==',point.id).get();
    for(const row of lobby.docs)await row.ref.update({place:'Shared pickup area'});
    migrated++;
  }
  console.log(JSON.stringify({approvedAccounts:approved,revokedAccounts:revoked,privatePinsMigrated:migrated,emailsStoredInRepository:false}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
