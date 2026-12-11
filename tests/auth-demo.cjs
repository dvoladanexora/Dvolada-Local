const assert=require('node:assert/strict'),fs=require('node:fs'),{createHash}=require('node:crypto'),https=require('node:https'),{execFileSync}=require('node:child_process'),{tmpdir}=require('node:os'),path=require('node:path');
const {Miniflare}=require(process.env.MINIFLARE_PATH);
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const salt='a'.repeat(32), password='solo-prueba-local-NO-PROD', hash=createHash('sha256').update(salt+':'+password).digest('hex');
 const mf=new Miniflare({modules:true,scriptPath:'worker.generated.mjs',compatibilityDate:'2026-05-15',bindings:{ADMIN_VERIFIER:salt+':'+hash,LOGIN_LIMIT:{success:true}},d1Databases:{DEMO_AUTH:'auth-qa'}});
 const bindings=await mf.getBindings(), db=bindings.DEMO_AUTH;
 await db.batch(fs.readFileSync('migrations/0001_demo_sessions.sql','utf8').split(';').filter(v=>v.trim()).map(s=>db.prepare(s)));
 // The local harness supplies a rate-limit service stub; deployed Worker uses the real binding.
 const worker=(await import('../worker.generated.mjs')).default;
 let rate=true;
 const e={DEMO_AUTH:db,ADMIN_VERIFIER:salt+':'+hash,LOGIN_LIMIT:{limit:async()=>({success:rate})}};
 const base='https://demo.example.test';
 const get=(p='/',headers={})=>worker.fetch(new Request(base+p,{headers}),e);
 const post=(p,b={},headers={})=>worker.fetch(new Request(base+p,{method:'POST',headers:{origin:base,'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(b)}),e);
 const protectedHeader='x-dvolada-demo';
 const unauthed=await get('/index.html');assert.equal(unauthed.status,200);assert.match(await unauthed.text(),/Todo listo/);assert.equal(unauthed.headers.get(protectedHeader),null);
 assert.equal((await get('/acceso/estado')).status,401);
 assert.equal((await post('/acceso/iniciar',{usuario:'ADMINNEX',password:'incorrecta'})).status,401);
 rate=false;assert.equal((await post('/acceso/iniciar',{usuario:'ADMINNEX',password})).status,429);rate=true;
 const success=await post('/acceso/iniciar',{usuario:'ADMINNEX',password});assert.equal(success.status,303);
 const raw=success.headers.get('Set-Cookie');assert.match(raw,/HttpOnly; Secure; SameSite=Strict/);
 const cookie=raw.split(';')[0];const sigs=await db.prepare('SELECT token_hash FROM demo_sessions').all();assert.notEqual(sigs.results[0].token_hash,cookie.split('=')[1]);
 assert.equal((await get('/acceso/estado',{cookie})).status,204);
 const app=await get('/index.html',{cookie});assert.equal(app.headers.get(protectedHeader),'acceso-1');assert.match(app.headers.get('cache-control'),/no-store/);assert.match(await app.text(),/Contabilidad/);
 const exited=await post('/acceso/salir',{},{cookie});assert.equal(exited.status,303);assert.equal((await get('/acceso/estado',{cookie})).status,401);
 // Use actual browser forms against the built Worker with ephemeral local bindings.
 let origin;
 const temp=fs.mkdtempSync(path.join(tmpdir(),'dvolada-auth-'));const key=path.join(temp,'key.pem'),cert=path.join(temp,'cert.pem');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
 const server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(q,res)=>{try{const chunks=[];for await(const c of q)chunks.push(c);const h={...q.headers};delete h.host;const rr=await worker.fetch(new Request(origin+q.url,{method:q.method,headers:h,body:['GET','HEAD'].includes(q.method)?undefined:Buffer.concat(chunks)}),e);res.writeHead(rr.status,Object.fromEntries(rr.headers));res.end(Buffer.from(await rr.arrayBuffer()));}catch{res.writeHead(500);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='https://127.0.0.1:'+server.address().port;
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 try{
  const p=await b.newPage({viewport:{width:390,height:790},ignoreHTTPSErrors:true});p.setDefaultTimeout(6000);await p.goto(origin);
  assert.equal(await p.locator('#dock').count(),0);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  await p.getByLabel('Usuario',{exact:true}).fill('ADMINNEX');await p.getByLabel('Contraseña',{exact:true}).fill(password);
  await p.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await p.locator('#dock').waitFor();await p.locator('#dock [data-action=dl-more]').click();
  await p.locator('#dock [data-to=finance]').click();await p.getByText('Costos y márgenes por plato',{exact:true}).waitFor();
  let checks=0;
  p.on('request',r=>{if(new URL(r.url()).pathname==='/acceso/estado')checks++;});
  await Promise.all([p.waitForResponse(r=>r.url().endsWith('/acceso/estado')&&r.status()===204),p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))]);
  await p.evaluate(()=>{for(let i=0;i<5;i++)document.dispatchEvent(new Event('visibilitychange'));});
  await p.waitForTimeout(250);
  assert.equal(checks,1);
  await Promise.all([p.waitForResponse(r=>r.url().endsWith('/acceso/estado')&&r.status()===204),p.evaluate(()=>window.dispatchEvent(new Event('online')))]);
  assert.equal(checks,2);
  await p.getByRole('button',{name:'Cerrar sesión',exact:true}).click();await p.getByRole('button',{name:'Iniciar sesión',exact:true}).waitFor();assert.equal(await p.locator('#dock').count(),0);
 }finally{await b.close();server.close();await mf.dispose();fs.rmSync(temp,{recursive:true,force:true});}
 console.log('PASS credential, no app without session, rate check, cookie, hashed sessions, server logout, mobile login and Contabilidad.');
})().catch(e=>{console.error(e);process.exitCode=1});
