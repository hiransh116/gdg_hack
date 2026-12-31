// Local, PIN-only review collector. Never serves credentials or project files.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve(__dirname, '../data/catalog-expanded-136027-snapshot.json');
const origin = 'http://127.0.0.1:8765';
const html = `<!doctype html><meta charset="utf-8"><title>CartSync local catalog review</title>
<h1>Save reviewed public product listings</h1><p>Local only. PIN 136027. No addresses or account data.</p>
<textarea aria-label="Reviewed product JSON" rows="12" cols="80"></textarea>
<button>Save reviewed batch</button><p role="status">Ready</p><script>
document.querySelector('button').onclick=async()=>{try{const data=JSON.parse(document.querySelector('textarea').value);
const response=await fetch('/snapshot',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
document.querySelector('[role=status]').textContent=await response.text();}catch(e){document.querySelector('[role=status]').textContent=e.message;}};
</script>`;
http.createServer((req,res)=>{
  if(req.headers.host !== '127.0.0.1:8765'){res.writeHead(403);res.end();return;}
  if(req.method==='GET' && req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(req.method!=='POST'||req.url!=='/snapshot'||req.headers.origin!==origin){res.writeHead(403);res.end();return;}
  let body='';req.on('data',chunk=>{body+=chunk;if(body.length>4_000_000)req.destroy();});
  req.on('end',()=>{try{
    const rows=JSON.parse(body);
    if(!Array.isArray(rows)||rows.length>500||rows.some(r=>r.pincode!=='136027'||!/^\d+$/.test(r.sourceProductId)||!r.name||!r.pack||!r.imageUrl))throw Error('Invalid batch');
    const previous=fs.existsSync(output)?JSON.parse(fs.readFileSync(output,'utf8')).observations:[];
    const allowed=['sourceProductId','name','pack','pricePaise','mrpPaise','imageUrl','stockStatus','category','subcategory','sourceUrl','pincode','observedAt'];
    const map=new Map(previous.map(r=>[r.sourceProductId+'|'+r.pack,r]));
    for(const row of rows)map.set(row.sourceProductId+'|'+row.pack,Object.fromEntries(allowed.filter(k=>row[k]!==undefined).map(k=>[k,row[k]])));
    fs.writeFileSync(output,JSON.stringify({pincode:'136027',source:'Reviewed visible public Blinkit cards; not a delivery guarantee',observations:[...map.values()]},null,2)+'\n');
    res.end('Saved '+rows.length+' observations; '+map.size+' unique products total.');
  }catch(e){res.writeHead(400);res.end(e.message);}});
}).listen(8765,'127.0.0.1',()=>console.log('Local review collector: '+origin));
