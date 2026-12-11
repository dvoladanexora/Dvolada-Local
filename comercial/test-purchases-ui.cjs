const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const fs=require('node:fs');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
const workerURL='./worker.generated.mjs';
const base={ingredient_id:'pan',ingredient:'Pan de hamburguesa',unit:'unidad',revision:null,label:null,measure:null,content:null,price:null};
const ingredients=[base],history=[],requests=[];
let denied=false, expanded=false,failOnce=true,role='admin';
(async()=>{
 const {default:worker}=await import(workerURL);
 const server=createServer(async(q,res)=>{
  const url=new URL(q.url,'http://127.0.0.1');
  if(!url.pathname.startsWith('/api/')){
   const r=await worker.fetch(new Request('https://dvolada.test/'),{LOCAL_DB:{prepare:()=>({bind:()=>({first:async()=>({label:'Comedor ficticio QA'})})})},LOCAL_LOGIN_LIMIT:{},LOCAL_INSTALLATION:'restaurante-a'});res.writeHead(r.status,Object.fromEntries(r.headers));res.end(await r.text());return;
  }
  const path=url.pathname;const p=[];for await(const c of q)p.push(c);const req=p.length?JSON.parse(Buffer.concat(p)):undefined;
  requests.push({path,req});let code=200,a;
  if(path==='/api/me')a={restaurant:'Comedor ficticio QA',label:'Gerardo QA',role};
  else if(path==='/api/catalog')a=[{id:'burg',label:'Hamburguesa'},{id:'extra',label:'Pan extra'}];
  else if(path==='/api/shift')a=null;
  else if(path==='/api/shift/expenses'||path==='/api/orders')a=[];
  else if(path==='/api/purchases/packs'&&!req)a={items:ingredients,next:null};
  else if(path==='/api/purchases/packs'&&req){
   assert.deepEqual(req,{ingredient_id:'pan',revision:0,label:'Bolsa',measure:'unidad',content:24000,price:12000});
   ingredients[0]={...base,...req,revision:1};a={ok:true};
  }
  else if(path==='/api/purchases/receipts'&&!req)a={items:history,next:null};
  else if(path==='/api/purchases/receipts'&&req){
   assert.deepEqual({...req,op:0},{ingredient_id:'pan',revision:1,count:2,total:22000,expiry:'2026-12-31',op:0});
   if(failOnce){failOnce=false;history.push({...ingredients[0],...req,quantity:48000,created:1797020000,actor:'Gerardo QA'});a={error:'Tiempo de espera simulado'};code=503;}
   else{assert.equal(history[0].op,req.op);a={ok:true};}
  }
  else if(path==='/api/purchases/plan'){
   const required=req.items.reduce((sum,i)=>sum+i.quantity*(i.product_id==='burg'?2000:1000),0),available=12000;
   const needed=Math.max(0,required-(req.subtractStock?available:0)),count=Math.ceil(needed/24000);
   const it={...ingredients[0],required,available,needed,count,purchase:count*24000,total:count*12000};
   a={items:[it],missing:[],complete:true,total:it.total};
   if(expanded)a={...a,items:[it,...Array.from({length:100},(_,i)=>({...it,ingredient:'Ingrediente adicional '+String(i+1).padStart(3,'0')}))],total:it.total*101};
   if(denied)a={...a,items:[{...it,count:null,total:null}],missing:[{product_id:'extra',label:'Pan extra'}],complete:false,total:null};
  }else {code=404;a={error:path};}
  res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(a));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 const dir=fs.mkdtempSync(join(tmpdir(),'dvolada-buy-'));const file=join(dir,'compras.pdf'),long=join(dir,'compras-larga.pdf');
 try{
  const p=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>window.print=()=>{});
  await p.goto(url);
  await p.getByRole('button',{name:'Compras',exact:true}).click();
  const flow=p.getByRole('heading',{name:'Calculadora de compras'});
  await flow.waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  await p.getByRole('button',{name:'Presentaciones y compras',exact:true}).click();
  await p.getByText('Configurar presentación',{exact:true}).click();
  await p.getByLabel('Nombre de la presentación',{exact:true}).fill('Bolsa');
  await p.getByLabel('Contenido de cada presentación',{exact:true}).fill('24');
  await p.getByLabel('Precio por presentación (L)',{exact:true}).fill('120');
  await p.getByRole('button',{name:'Guardar presentación',exact:true}).click();
  await p.getByText('Presentación guardada.',{exact:true}).waitFor();
  await p.getByText('Registrar compra',{exact:true}).click();
  await p.getByLabel('Presentaciones compradas',{exact:true}).fill('2');
  await p.getByLabel('Total realmente pagado (L)',{exact:true}).fill('220');
  await p.getByLabel('Fecha de vencimiento opcional',{exact:true}).fill('2026-12-31');
  await p.getByLabel('Confirmo esta compra y la entrada al inventario',{exact:true}).check();
  const register=p.getByRole('button',{name:'Registrar compra y lote',exact:true});
  await register.click();await p.getByText('Tiempo de espera simulado',{exact:true}).first().waitFor();
  await register.click();
  await p.getByText('Compra registrada y lote agregado.',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Historial de compras',exact:true}).click();
  await p.getByText('L 220.00',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Calculadora',exact:true}).click();
  const add=p.getByRole('button',{name:'Agregar a la lista',exact:true}),calc=p.getByRole('button',{name:'Calcular compras',exact:true});
  const print=p.getByRole('button',{name:'Imprimir / Guardar PDF',exact:true});
  await p.getByLabel('Cantidad de platos',{exact:true}).fill('24');
  await add.click();assert.equal(await print.isDisabled(),true);assert.equal(requests.filter(x=>x.path==='/api/purchases/plan').length,0);
  await calc.click();await p.getByText('Total estimado: L 240.00',{exact:true}).waitFor();
  await p.getByText('2 × Bolsa',{exact:false}).waitFor();
  await print.click();await p.pdf({path:file,preferCSSPageSize:true});await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  const pdf=execFileSync('pdftotext',[file,'-'],{encoding:'utf8'});
  assert.match(pdf,/Lista de compras/);assert.match(pdf,/24 × Hamburguesa/);assert.match(pdf,/48 unidades/);assert.match(pdf,/2 × Bolsa/);assert.match(pdf,/L 240.00/);assert.doesNotMatch(pdf,/Cerrar sesión|Presentaciones y compras/);
  assert.match(execFileSync('pdfinfo',[file],{encoding:'utf8'}),/612 x 792/);
  await p.getByLabel('Plato',{exact:true}).selectOption('extra');await add.click();assert.equal(await print.isDisabled(),true);
  await calc.click();await p.getByText('Total estimado: L 360.00',{exact:true}).waitFor();assert.equal(await p.getByText('49 unidades',{exact:true}).count(),1);
  await p.getByLabel('Descontar inventario disponible',{exact:true}).check();await calc.click();
  await p.getByText('Total estimado: L 240.00',{exact:true}).waitFor();
  assert.equal(requests.filter(x=>x.path==='/api/purchases/receipts'&&x.req).length,2);
  expanded=true;await calc.click();await p.getByText('Ingrediente adicional 100',{exact:true}).waitFor();
  await print.click();await p.pdf({path:long,preferCSSPageSize:true});await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  const pages=Number(execFileSync('pdfinfo',[long],{encoding:'utf8'}).match(/Pages:\s+(\d+)/)[1]);assert.ok(pages>2);
  const extracted=execFileSync('pdftotext',[long,'-'],{encoding:'utf8'});assert.match(extracted,/Ingrediente adicional 100/);assert.ok((extracted.match(/A comprar/g)||[]).length>1);
  await p.setViewportSize({width:1366,height:850});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),1366);
  denied=true;expanded=false;await calc.click();await p.getByText('Total no disponible: hay datos pendientes.',{exact:true}).waitFor();
  await p.getByText('Faltan recetas. Estos platos no están incluidos en el cálculo:',{exact:true}).waitFor();
  role='caja';await p.reload();await p.getByText('Gerardo QA · caja',{exact:true}).waitFor();
  assert.equal(await p.getByRole('button',{name:'Compras',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  if(process.env.DL_PURCHASE_PDF_DIR){fs.copyFileSync(file,join(process.env.DL_PURCHASE_PDF_DIR,'compras.pdf'));fs.copyFileSync(long,join(process.env.DL_PURCHASE_PDF_DIR,'compras-larga.pdf'));}
  console.log('PASS: admin Compras, pack 24×L120, real-cost receipt retries without duplicate, burger 48/2/L240, shared 49/3/L360, stock optional, missing cost, Letter '+pages+' pages with repeated headers, 390px/1366px.');
 }finally{await browser.close();await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
