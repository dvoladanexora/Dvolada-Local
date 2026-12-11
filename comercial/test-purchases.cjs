const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {Miniflare}=require(process.env.MINIFLARE_PATH);
(async()=>{
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',d1Databases:{A:'restaurante-a',B:'restaurante-b'}});
 try{
  const worker=(await import('./worker.generated.mjs')).default,{A,B}=await mf.getBindings();
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8').trim().split(/;\n(?=CREATE|PRAGMA|$)/).filter(Boolean);
  const migration=fs.readFileSync(path.join(__dirname,'migrations/007-purchases.sql'),'utf8').trim().split(/;\n(?=CREATE|PRAGMA|$)/).filter(Boolean);
  const secret='b1'.repeat(24),digest=createHash('sha256').update(secret).digest('hex');
  const adminId=randomUUID(),cajaId=randomUUID(),pan=randomUUID(),carne=randomUUID(),bebida=randomUUID(),now=Math.floor(Date.now()/1000);
  const prepare=(db,sql,...bind)=>db.prepare(sql).bind(...bind);
  await A.batch(schema.slice(0,-migration.length).map(s=>A.prepare(s)));
  await A.batch(migration.map(s=>A.prepare(s)));
  await A.batch(migration.map(s=>A.prepare(s)));
  await B.batch(schema.map(s=>B.prepare(s)));
  for(const [db,slug] of [[A,'resto-a'],[B,'resto-b']]){
   const ins=(s,...v)=>prepare(db,s,...v);
   await db.batch([
    ins('INSERT INTO installation(singleton,slug,label) VALUES(1,?,?)',slug,slug),
    ...[[adminId,'adminnex','admin'],[cajaId,'caja.pruebas','caja']].map(([i,u,r])=>ins("INSERT INTO employees(id,username,label,role,verifier,pending) VALUES(?,?,?, ?,?,0)",i,u,u,r,digest)),
    ...[['hamburguesa','Hamburguesa',6000],['sandwich','Sándwich',3500],['solo-carne','Carne sin pan',4000],['sin-receta','Bebida sin receta',1500]].map(x=>ins('INSERT INTO products(id,label,price) VALUES(?,?,?)',...x)),
    ...[[pan,'Pan','unidad'],[carne,'Carne','kg'],[bebida,'Bebida','l']].map(x=>ins('INSERT INTO ingredients(id,label,unit,minimum) VALUES(?,?,?,0)',...x)),
    ...[['hamburguesa',pan,2000],['sandwich',pan,1000],['solo-carne',carne,454]].map(x=>ins('INSERT INTO recipes(product_id,ingredient_id,quantity) VALUES(?,?,?)',...x))
   ]);
  }
  const env=(db,slug)=>({LOCAL_DB:db,LOCAL_INSTALLATION:slug,LOCAL_LOGIN_LIMIT:{limit:async()=>({success:true})}});
  const ea=env(A,'resto-a'),eb=env(B,'resto-b'),origin='https://purchases.test';
  const req=(api,payload,session='',e=ea)=>worker.fetch(new Request(origin+'/api/'+api,{method:payload===undefined?'GET':'POST',headers:{cookie:session,...(payload===undefined?{}:{origin,'content-type':'application/json'})},body:payload===undefined?undefined:JSON.stringify(payload)}),e);
  const login=async(user,e)=>{const res=await req('login',{user,credential:secret},'',e);assert.equal(res.status,200);return res.headers.get('set-cookie').split(';',1)[0];};
  const sa=await login('adminnex',ea),sb=await login('adminnex',eb),sc=await login('caja.pruebas',ea);
  const api=(kind,d)=>req('purchases/'+kind,d,sa);
  const get=(kind,d)=>api(kind,d).then(async r=>{const obj=await r.json();assert.ok(r.ok,JSON.stringify(obj));return obj;});
  const select=(product_id,quantity)=>({product_id,quantity});
  const plan=(items,subtractStock=false)=>get('plan',{items,subtractStock});
  assert.equal((await req('purchases/packs')).status,401);
  assert.equal((await req('purchases/packs',undefined,sc)).status,403);
  assert.equal((await req('purchases/plan',{items:[select('hamburguesa',24)],subtractStock:false},sc)).status,403);
  assert.equal((await req('purchases/receipts',{},sc)).status,403);
  assert.equal((await req('purchases/packs',undefined,sa,eb)).status,401);
  assert.equal((await api('packs?offset=abc')).status,422);
  assert.deepEqual((await get('packs')).items.map(x=>x.revision),[null,null,null]);
  let quote=await plan([select('hamburguesa',24),select('sin-receta',1)]);
  assert.equal(quote.complete,false);assert.equal(quote.total,null);
  assert.deepEqual(quote.missing,[{product_id:'sin-receta',label:'Bebida sin receta'}]);
  assert.equal(quote.items[0].price,null);
  const bag={ingredient_id:pan,label:'Bolsa',measure:'unidad',revision:0,content:24000,price:12000};
  assert.equal((await api('packs',{...bag,measure:'kg'})).status,409);
  assert.equal((await api('packs',{...bag,content:24125})).status,422);
  assert.equal((await api('packs',bag)).status,201);
  assert.equal((await api('packs',bag)).status,409);
  const revise=await Promise.all([12000,12500].map(price=>api('packs',{...bag,price,revision:1})));
  assert.deepEqual(revise.map(x=>x.status).sort(),[200,409]);
  assert.equal((await api('packs',{...bag,revision:2})).status,200);
  quote=await plan([select('hamburguesa',10),select('sandwich',4)]);
  assert.deepEqual([quote.items[0].required,quote.items[0].count,quote.total],[24000,1,12000]);
  quote=await plan([select('hamburguesa',24)]);
  assert.deepEqual([quote.items[0].required,quote.items[0].count,quote.total],[48000,2,24000]);
  quote=await plan([select('hamburguesa',6),select('hamburguesa',4),select('sandwich',5)]);
  assert.deepEqual([quote.items[0].required,quote.items[0].count,quote.total],[25000,2,24000]);
  assert.equal((await req('purchases/plan',{items:[select('hamburguesa',24)],subtractStock:false},sb,eb).then(r=>r.json())).total,null);
  if(process.env.CHROMIUM_PATH&&process.env.SIAC_QA_PLAYWRIGHT_PATH)await require('./purchase-live-flow.cjs').run({worker,env:ea,originDB:A,secret,pan});
  const purchase={op:randomUUID(),ingredient_id:pan,revision:3,count:1,total:11750,expiry:null};
  const buys=await Promise.all([api('receipts',purchase),api('receipts',purchase)]);
  assert.deepEqual(buys.map(r=>r.status).sort(),[200,201]);
  assert.equal((await api('receipts',{...purchase,total:12000})).status,409);
  assert.equal((await api('receipts',{...purchase,op:randomUUID(),expiry:'2028-02-30'})).status,422);
  const [stockEntry,costAudits,cartCash]=await A.batch([
   prepare(A,'SELECT quantity,remaining,cost,received_by FROM inventory_lots WHERE id=?',purchase.op),
   prepare(A,"SELECT COUNT(*) AS n FROM audit WHERE subject=? AND kind='compra.registrada'",purchase.op),
   A.prepare('SELECT COUNT(*) AS n FROM shift_expenses')
  ]);
  assert.deepEqual(stockEntry.results[0],{quantity:24000,remaining:24000,cost:11750,received_by:adminId});
  assert.equal(costAudits.results[0].n,1);assert.equal(cartCash.results[0].n,0);
  const history=(await get('receipts')).items[0];
  assert.deepEqual([history.id,history.unit,history.measure,history.content,history.count,history.total,history.quantity,history.actor,history.expiry],[purchase.op,'unidad','unidad',24000,1,11750,24000,'adminnex',null]);
  assert.equal((await api('packs',{...bag,revision:3,price:12345})).status,200);
  assert.equal((await api('receipts',{...purchase,op:randomUUID()})).status,409);
  assert.equal((await api('receipts',purchase)).status,200);
  assert.equal((await get('receipts')).items[0].price,12000);
  const shift=randomUUID(),order=randomUUID(),expiry=now-1;
  assert.equal((await req('shift',{op:shift,opening:0},sa)).status,201);
  assert.equal((await req('orders',{op:order,lines:[{product:'hamburguesa',qty:4}],expected:24000,destination:'Mesa ficticia'},sa)).status,201);
  await prepare(A,'INSERT INTO inventory_lots(id,ingredient_id,quantity,remaining,expires,received,received_by,cost) VALUES(?,?,30000,30000,?,?,?,100)',randomUUID(),pan,expiry,now,adminId).run();
  const before=await prepare(A,'SELECT SUM(remaining) AS n FROM inventory_lots WHERE ingredient_id=?',pan).first();
  quote=await plan([select('hamburguesa',10),select('sandwich',4)],true);
  assert.deepEqual([quote.items[0].available,quote.items[0].needed,quote.items[0].count,quote.total],[16000,8000,1,12345]);
  assert.deepEqual(await prepare(A,'SELECT SUM(remaining) AS n FROM inventory_lots WHERE ingredient_id=?',pan).first(),before);
  const lbs={ingredient_id:carne,label:'Bolsa de una libra',measure:'lb',revision:0,content:1000,price:10000};
  assert.equal((await api('packs',lbs)).status,201);
  quote=await plan([select('solo-carne',1)]);
  assert.deepEqual([quote.items[0].required,quote.items[0].count,quote.items[0].purchase],[454,2,907]);
  const byWeight={op:randomUUID(),ingredient_id:carne,revision:1,count:100,total:50000,expiry:null};
  assert.equal((await api('receipts',byWeight)).status,201);
  assert.equal((await prepare(A,'SELECT quantity FROM inventory_lots WHERE id=?',byWeight.op).first()).quantity,45359);
  console.log('PASS: purchase packs CAS, all-dish consolidated rounding, exact lb pack selection and conservative lot conversion, stock minus expired/reserved, read-only planning, tenant/actor access, atomic lot/receipt and idempotency, no double-posting.');
 }finally{await mf.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
