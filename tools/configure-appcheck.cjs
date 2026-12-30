// No billing changes. Registers only the public web App Check provider, initially in monitoring mode.
const {Client}=require('firebase-tools/lib/apiv2');
const auth=require('firebase-tools/lib/auth');
const {requireAuth}=require('firebase-tools/lib/requireAuth');
async function main(){
 const project='cartsync-hacksync-7f26',number='359680588096',app='1:359680588096:web:8e502f4798d66bdd9822a5';
 const account=auth.getGlobalDefaultAccount();await requireAuth({project,user:account.user,tokens:account.tokens});
 const billing=new Client({urlPrefix:'https://cloudbilling.googleapis.com',apiVersion:'v1'});
 if((await billing.get(`/projects/${project}/billingInfo`)).body.billingEnabled)throw new Error('Expected billing to remain disabled');
 const usage=new Client({urlPrefix:'https://serviceusage.googleapis.com',apiVersion:'v1'});
 for(const api of ['recaptchaenterprise.googleapis.com','firebaseappcheck.googleapis.com'])await usage.post(`/projects/${number}/services/${api}:enable`);
 const recaptcha=new Client({urlPrefix:'https://recaptchaenterprise.googleapis.com',apiVersion:'v1'});
 const list=await recaptcha.get(`/projects/${project}/keys`);
 let key=list.body.keys?.find(k=>k.displayName==='CartSync Firebase App Check');
 if(!key)key=(await recaptcha.post(`/projects/${project}/keys`,{displayName:'CartSync Firebase App Check',webSettings:{allowedDomains:[`${project}.web.app`,`${project}.firebaseapp.com`],integrationType:'SCORE',allowAllDomains:false}})).body;
 const siteKey=key.name.split('/').pop();
 const check=new Client({urlPrefix:'https://firebaseappcheck.googleapis.com',apiVersion:'v1'});
 const name=`projects/${number}/apps/${app}/recaptchaEnterpriseConfig`;
 await check.patch(`/${name}`,{name,siteKey,tokenTtl:'3600s'},{queryParams:{updateMask:'siteKey,tokenTtl'}});
 console.log(JSON.stringify({siteKey,enforcement:'monitoring',billingEnabled:false}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
