const assert=require('node:assert/strict'),fs=require('node:fs'),{createHash}=require('node:crypto'),https=require('node:https'),{execFileSync}=require('node:child_process'),{tmpdir}=require('node:os'),path=require('node:path');
const {Miniflare}=require(process.env.MINIFLARE_PATH);
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',d1Databases:{DEMO_AUTH:'backup-auth-test'},r2Buckets:{BACKUP_BUCKET:'backup-test'}});
 const ts=await mf.getBindings(),{DEMO_AUTH:db,BACKUP_BUCKET:bucket}=ts;
 const password='fixture-only-2026',salt='f'.repeat(32);
 const rate={limit:async()=>({success:true})};
 const env={...ts,ADMIN_VERIFIER:salt+':'+createHash('sha256').update(salt+':'+password).digest('hex'),LOGIN_LIMIT:rate,BACKUP_LIMIT:rate,BACKUP_KEY_HEX:'5e'.repeat(32),BACKUP_INSTALLATION:'restaurante-falso'};
 await db.batch(fs.readFileSync('migrations/0001_demo_sessions.sql','utf8').split(';').filter(v=>v.trim()).map(s=>db.prepare(s)));
 const worker=(await import('../worker.generated.mjs')).default;
 let origin;const dir=fs.mkdtempSync(path.join(tmpdir(),'dvolada-backup-')),key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
 const srv=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(q,res)=>{try{
  const chunks=[];for await(const c of q)chunks.push(c);
  const r=await worker.fetch(new Request(origin+q.url,{method:q.method,headers:q.headers,body:q.method==='POST'?Buffer.concat(chunks):undefined}),env);
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500);res.end();}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));origin='https://127.0.0.1:'+srv.address().port;
 const start=()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 const login=async(b,width)=>{
  const ctx=await b.newContext({ignoreHTTPSErrors:true,viewport:{width,height:840}});
  const p=await ctx.newPage();p.setDefaultTimeout(6000);
  p.on('pageerror',e=>console.error('browser:',e.message));
  p.on('dialog',d=>d.accept());await p.goto(origin);
  await p.getByLabel('Usuario',{exact:true}).fill('ADMINNEX');await p.getByLabel('Contraseña',{exact:true}).fill(password);
  await p.getByRole('button',{name:'Iniciar sesión',exact:true}).click();try{await p.getByRole('button',{name:'Respaldos',exact:true}).waitFor();}catch(e){console.error('state',await p.locator('meta[name=dvolada-backups]').getAttribute('content',{timeout:1000}).catch(()=>null),await p.locator('body').innerText().then(t=>t.slice(0,350)));throw e;}
  return {ctx,p};
 };
 const stored=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')));
 const fixture=async(p,name)=>p.evaluate(name=>{
  state.profile.name=name;
  if(!state.sales.length){
   state.shifts.push({id:'ficticio',cashier:'Demo',opening:10000,opened:Date.now(),closed:Date.now(),expected:14000,counted:14000,expenses:[]});
   state.sales.push({id:'recibo-falso',shift:'ficticio',amount:4000,date:Date.now(),allocations:[],methods:[{name:'Efectivo',amount:4000}]});
  }
  render();
 },name);
 const open=p=>p.getByRole('button',{name:/^Respaldos/}).click();
 const meta=async(p)=>p.evaluate(async()=>await (await fetch('/respaldos')).json());
 let a,b;
 try{
  a=await start();const {ctx:ac,p}=await login(a,1366);
  await fixture(p,'Comedor ficticio uno');
  await open(p);await p.getByRole('button',{name:'Crear copia y activar respaldo automático'}).click();
  await p.getByText('Respaldo confirmado:',{exact:false}).waitFor();
  const first=(await meta(p)).head;assert.match(first,/^[a-f\d]{32}$/);
  await p.getByRole('button',{name:'Cerrar',exact:true}).click();
  await fixture(p,'Comedor ficticio actualizado');
  const [auto]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/respaldos')&&r.request().method()==='POST'),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  assert.equal(auto.status(),200);
  const latest=await meta(p);assert.notEqual(latest.head,first);assert.equal(latest.items.length,2);
  const bytes=Buffer.from(await (await bucket.get('local-backups/v1/restaurante-falso/'+latest.head)).arrayBuffer());
  assert.equal(bytes.includes('Comedor ficticio actualizado'),false);
  const cookie=(await ac.cookies()).map(x=>x.name+'='+x.value).join('; ');
  const run=(method,route,body,base='none',e=env)=>worker.fetch(new Request(origin+route,{method,headers:{Cookie:cookie,Origin:origin,...(body?{'Content-Type':'application/json','X-Backup-Base':base}:{})},body}),e);
  const body=JSON.stringify(await stored(p));
  assert.equal((await worker.fetch(new Request(origin+'/respaldos'),env)).status,401);
  assert.equal((await run('POST','/respaldos','{"localV2":1}',latest.head)).status,422);
  assert.equal((await run('GET','/respaldos',undefined,'none',{...env,BACKUP_INSTALLATION:'otra-instancia'})).status,200);
  assert.deepEqual(await (await run('GET','/respaldos',undefined,'none',{...env,BACKUP_INSTALLATION:'otra-instancia'})).json(),{v:1,head:null,items:[]});
  const identical=await run('POST','/respaldos',body,latest.head);assert.equal((await identical.json()).unchanged,true);
  const stale=JSON.stringify({...JSON.parse(body),profile:{name:'No sustituir'}});
  assert.equal((await run('POST','/respaldos',stale,first)).status,409);
  const broken={...env,BACKUP_KEY_HEX:'8d'.repeat(32)};
  assert.equal((await run('POST','/respaldos/restaurar/'+first,body,latest.head,broken)).status,503);
  b=await start();const {p:q}=await login(b,390);
  await fixture(q,'Datos locales a conservar');
  await open(q);await q.locator('[data-backup-list] option').first().waitFor({state:'attached'});
  await q.locator('[data-backup-list]').selectOption(first);
  await Promise.all([q.waitForNavigation(),q.getByRole('button',{name:'Restaurar versión seleccionada'}).click()]);
  await q.getByRole('button',{name:'Respaldos · restaurado'}).waitFor();
  const layout=await q.evaluate(()=>({width:document.documentElement.scrollWidth,over:[...document.querySelectorAll("body *")].map(e=>[e.className,Math.round(e.getBoundingClientRect().right),e.textContent.slice(0,48),e.parentElement.className]).filter(x=>x[1]>390).slice(0,15)}));assert.equal(layout.width,390,JSON.stringify(layout));
  const restored=await stored(q);assert.equal(restored.profile.name,'Comedor ficticio uno');assert.equal(restored.sales[0].amount,4000);assert.equal(restored.shifts[0].counted,14000);
  const versions=await meta(q);assert.equal(versions.head,latest.head);assert.equal(versions.items.filter(i=>i.kind==='safety').length,1);
  const safety=versions.items.find(i=>i.kind==='safety');
  const preimage=await run('POST','/respaldos/restaurar/'+safety.id,body,versions.head);
  assert.equal(preimage.status,200);assert.equal((await preimage.json()).data.profile.name,'Datos locales a conservar');
  const drafts=['Copia A','Copia B'].map(name=>JSON.stringify({...restored,profile:{...restored.profile,name}}));
  const race=await Promise.all(drafts.map(x=>run('POST','/respaldos',x,versions.head)));
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  console.log('PASS 1366/390: activación, auto tras reconectar, cifrado, permisos, aislamiento, versiones, recuperación con copia de seguridad y escrituras simultáneas.');
 }finally{
  if(b)await b.close();if(a)await a.close();srv.close();await mf.dispose();fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(e=>{console.error(e);process.exitCode=1});
