const assert=require('node:assert/strict'),fs=require('node:fs'),https=require('node:https'),path=require('node:path'),os=require('node:os');
const {createHash,randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {Miniflare}=require(process.env.MINIFLARE_PATH),{chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const dbs=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',d1Databases:{A:'restaurante-uno',B:'restaurante-dos'}});
 const {A,B}=await dbs.getBindings(),worker=(await import('./worker.generated.mjs')).default;
 const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8').trim().split(/;\n(?=CREATE|PRAGMA|$)/).filter(Boolean);
 const ownerSecret='a3'.repeat(24),ownerHash=createHash('sha256').update(ownerSecret).digest('hex'),idA=randomUUID(),idB=randomUUID(),fixture=[['restaurante-a','Restaurante ficticio A',A,idA],['restaurante-b','Restaurante ficticio B',B,idB]];
 for(const [slug,label,db,owner] of fixture){
  await db.batch(schema.map(s=>db.prepare(s)));
  await db.batch([
   db.prepare('INSERT INTO installation VALUES(1,?,?)').bind(slug,label),
   db.prepare("INSERT INTO employees(id,username,label,role,verifier,pending) VALUES(?,?,?,'admin',?,0)").bind(owner,'adminnex','Administración QA',ownerHash),
   db.prepare('INSERT INTO products(id,label,price) VALUES(?,?,?)').bind('baleada','Baleada ficticia',6000)
  ]);
 }
 const rate={limit:async()=>({success:true})},eA={LOCAL_DB:A,LOCAL_INSTALLATION:'restaurante-a',LOCAL_LOGIN_LIMIT:rate},eB={...eA,LOCAL_INSTALLATION:'restaurante-b',LOCAL_DB:B};
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dl-comercial-'));const key=path.join(tmp,'key.pem'),cert=path.join(tmp,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
 let origin;
 const server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(q,res)=>{try{
  const chunks=[];for await(const c of q)chunks.push(c);
  const r=await worker.fetch(new Request(origin+q.url,{method:q.method,headers:q.headers,body:q.method==='POST'?Buffer.concat(chunks):undefined}),eA);
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='https://127.0.0.1:'+server.address().port;
 const url='https://pilot.test',send=(environment,route,body,session='')=>worker.fetch(new Request(url+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{origin:url,cookie:session,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),environment);
 const base=(route,body,s)=>send(eA,route,body,s);
 const session=r=>{assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];};
 const login=(u,c)=>base('login',{user:u,credential:c});
 const act=async invitation=>{
  const one={user:invitation.username,credential:invitation.activation},r=await base('activate',one);
  assert.equal(r.status,201);assert.equal((await base('activate',one)).status,401);return (await r.json()).credential;
 };
 let b;
 try{
  assert.equal((await base('orders')).status,401);
  assert.equal((await send({...eA,LOCAL_INSTALLATION:'restaurante-b'},'me')).status,503);
  const admin=session(await login('adminnex',ownerSecret));
  assert.equal((await send(eB,'me',undefined,admin)).status,401);
  const adminB=session(await send(eB,'login',{user:'adminnex',credential:ownerSecret}));
  assert.equal((await send(eB,'me',undefined,adminB).then(r=>r.json())).restaurant,'Restaurante ficticio B');
  assert.equal((await base('team',{user:'otra-admin',label:'Escalada',role:'admin'},admin)).status,422);
  const normal=async(user,role)=>await (await base('team',{user,label:user,role},admin)).json();
  const ca=await normal('caja.qa','caja'),co=await normal('cocina.qa','cocina');
  const cash=session(await login(ca.username,await act(ca))),chefCode=await act(co),chef=session(await login(co.username,chefCode));
  assert.equal((await base('team',undefined,cash)).status,403);
  assert.equal((await base('report',undefined,chef)).status,403);
  assert.equal((await base('catalog',undefined,chef)).status,403);
  const shift=randomUUID(),order=randomUUID();
  const opens=await Promise.all([shift,randomUUID()].map(op=>base('shift',{op,opening:10000},cash)));assert.deepEqual(opens.map(x=>x.status).sort(),[201,409]);
  const active=await (await base('shift',undefined,cash)).json();
  assert.equal((await base('orders',{op:order,product:'baleada',qty:2,destination:'Mesa 7'},cash)).status,201);
  const seen=await (await base('orders',undefined,chef)).json();assert.equal(seen[0].qty,2);assert.ok(!Object.hasOwn(seen[0],'unit'));
  assert.deepEqual(await (await send(eB,'orders',undefined,adminB)).json(),[]);
  assert.equal((await base('orders/'+order+'/prepare',{},cash)).status,403);
  assert.equal((await base('orders/'+order+'/prepare',{},chef)).status,200);
  assert.equal((await base('orders/'+order+'/ready',{},chef)).status,200);
  assert.equal((await base('orders/'+order+'/pay',{op:randomUUID(),amount:12000,method:'efectivo'},chef)).status,403);
  assert.equal((await base('orders/'+order+'/pay',{op:randomUUID(),amount:100,method:'efectivo'},cash)).status,409);
  const pays=await Promise.all([randomUUID(),randomUUID()].map(op=>base('orders/'+order+'/pay',{op,amount:12000,method:'efectivo'},cash)));
  assert.deepEqual(pays.map(x=>x.status).sort(),[201,409]);
  assert.equal((await base('shift/close',{shift:active.id,expected:10000,counted:22000},cash)).status,409);
  assert.equal((await base('shift/close',{shift:active.id,expected:22000,counted:22000},cash)).status,200);
  const report=await (await base('report',undefined,admin)).json();assert.equal(report.receipts.length,1);assert.equal(report.shifts[0].expected,22000);
  const emp=(await (await base('team',undefined,admin)).json()).find(x=>x.username===co.username);
  assert.equal((await base('team/'+emp.id+'/disable',{},admin)).status,200);
  assert.equal((await base('orders',undefined,chef)).status,401);
  const reset=await (await base('team/'+emp.id+'/reset',{},admin)).json();
  assert.equal((await login(co.username,chefCode)).status,401);
  assert.equal((await login(co.username,await act(reset))).status,200);
  const audit=(await A.prepare('SELECT kind FROM audit ORDER BY seq').all()).results.map(x=>x.kind);assert.equal(audit.filter(x=>x==='cobro.registrado').length,1);assert.ok(audit.includes('cuenta.bloqueada'));
  b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
  const p=await b.newPage({viewport:{width:390,height:850},ignoreHTTPSErrors:true});p.setDefaultTimeout(6000);
  const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto(origin);
  const form=p.locator('form').first();
  await form.getByLabel('Usuario',{exact:true}).fill('adminnex');await form.getByLabel('Código de acceso').fill(ownerSecret);
  await form.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await p.getByRole('heading',{name:'Restaurante ficticio A'}).waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  await p.getByRole('button',{name:'Personal',exact:true}).click();
  await p.getByRole('heading',{name:'Crear empleado'}).waitFor();
  await p.getByLabel('Usuario nuevo').fill('turno.qa');await p.getByLabel('Nombre del empleado').fill('Turno ficticio');
  await p.getByRole('button',{name:'Crear cuenta',exact:true}).click();
  await p.getByRole('heading',{name:'Activación de turno.qa'}).waitFor();
  const one=await p.getByLabel('Código visible una sola vez').inputValue();assert.match(one,/^[0-9a-f]{48}$/);
  await p.getByRole('button',{name:'Continuar'}).click();
  await p.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await p.getByRole('heading',{name:'Activar cuenta individual'}).waitFor();
  const activate=p.locator('form').last();
  await activate.getByLabel('Usuario',{exact:true}).fill('turno.qa');
  await activate.getByLabel('Código de activación').fill(one);
  await activate.getByRole('button',{name:'Activar cuenta',exact:true}).click();
  await p.getByRole('heading',{name:'Tu nuevo código de acceso'}).waitFor();
  const permanent=await p.getByLabel('Código visible una sola vez').inputValue();
  await p.getByRole('button',{name:'Continuar'}).click();
  await form.getByLabel('Usuario',{exact:true}).fill('turno.qa');await form.getByLabel('Código de acceso').fill(permanent);
  await form.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await p.getByRole('heading',{name:'Caja cerrada'}).waitFor();assert.equal(await p.getByRole('button',{name:'Personal',exact:true}).count(),0);
  assert.deepEqual(errs,[]);
  console.log('PASS 2 D1 and mobile Chromium: accounts, single-use and revocation, separate databases, cashier/kitchen/admin, server prices, no duplicates, cash close, audit.');
 }finally{if(b)await b.close();server.close();await dbs.dispose();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
