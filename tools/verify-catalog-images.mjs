import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const regionalOnly = process.argv.includes('--regional');
const catalog = JSON.parse(await readFile(resolve(root,'data/catalog-reference.json'),'utf8'))
  .filter(p => !regionalOnly || p.regionalStock?.['136027']);
let cursor = 0;
const failed = [];
async function check(product) {
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const response = await fetch(product.imageUrl,{method:'HEAD',signal:AbortSignal.timeout(15000)});
      if(response.ok && response.headers.get('content-type')?.startsWith('image/')) return;
      if(attempt === 0 && (response.status === 429 || response.status >= 500)) {
        const wait = Number(response.headers.get('retry-after')) || 2;
        await new Promise(done=>setTimeout(done,Math.min(60,Math.max(2,wait))*1000));
        continue;
      }
      failed.push({id:product.id,status:response.status}); return;
    } catch {
      if(attempt === 1) { failed.push({id:product.id,status:'unreachable'}); return; }
    }
  }
}
await Promise.all(Array.from({length:4},async()=>{
  while(cursor < catalog.length) { const item=catalog[cursor++]; await check(item); }
}));
const report={checkedAt:new Date().toISOString(),checked:catalog.length,passed:catalog.length-failed.length,failed};
await writeFile(resolve(root,regionalOnly ? 'data/catalog-regional-image-report.json' : 'data/catalog-image-report.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
if(failed.length)process.exitCode=1;
