// Read-only release verification; never print owner credentials or member records.
const {Client}=require('firebase-tools/lib/apiv2');
const auth=require('firebase-tools/lib/auth');
const {requireAuth}=require('firebase-tools/lib/requireAuth');
const fs=require('node:fs');const path=require('node:path');const {createHash}=require('node:crypto');
async function main(){
 const project='cartsync-hacksync-7f26',account=auth.getGlobalDefaultAccount();
 await requireAuth({project,user:account.user,tokens:account.tokens});
 const billing=new Client({urlPrefix:'https://cloudbilling.googleapis.com',apiVersion:'v1'});
 const rules=new Client({urlPrefix:'https://firebaserules.googleapis.com',apiVersion:'v1'});
 const info=await billing.get(`/projects/${project}/billingInfo`);
 if(process.argv.includes('--billing-only')){console.log(JSON.stringify({billingEnabled:info.body.billingEnabled===true}));if(info.body.billingEnabled)process.exitCode=1;return;}
 const release=await rules.get(`/projects/${project}/releases/cloud.firestore`);
 const deployed=await rules.get('/'+release.body.rulesetName);
 const source=deployed.body.source.files.find(f=>f.name==='firestore.rules');
 const normalize=s=>s.replace(/\r\n/g,'\n').trim();
 const base=`https://${project}.web.app`,response=await fetch(base),html=await response.text();
 const asset=html.match(/main-[A-Za-z0-9_-]+\.js/)?.[0];if(!asset)throw new Error('Hosted application bundle missing');
 const local=fs.readFileSync(path.join(__dirname,'../web/dist/web/browser',asset));
 const remote=Buffer.from(await(await fetch(`${base}/${asset}`)).arrayBuffer());const hash=b=>createHash('sha256').update(b).digest('hex');
 const report={billingEnabled:info.body.billingEnabled===true,activeRulesMatchRepository:normalize(source.content)===normalize(fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8')),hostingStatus:response.status,assetMatchesBuild:hash(local)===hash(remote),frameProtection:response.headers.get('x-frame-options'),contentTypeProtection:response.headers.get('x-content-type-options')};
 console.log(JSON.stringify(report));
 if(report.billingEnabled||!report.activeRulesMatchRepository||!report.assetMatchesBuild||report.hostingStatus!==200)process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
