const assert=require('node:assert/strict'),fs=require('node:fs'),https=require('node:https'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
exports.run=async({worker,env,originDB,secret,pan})=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dl-compras-integrado-')),key=path.join(tmp,'key.pem'),cert=path.join(tmp,'cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
 let url;const reqErrors=[];
 const srv=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},async(q,res)=>{try{
 const chunks=[];for await(const c of q)chunks.push(c);
 const r=await worker.fetch(new Request(url+q.url,{method:q.method,headers:q.headers,body:q.method==='POST'?Buffer.concat(chunks):undefined}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){reqErrors.push(String(e));res.writeHead(500).end();}});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));url='https://127.0.0.1:'+srv.address().port;
 let b;
 try{
 b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 const p=await b.newPage({viewport:{width:390,height:844},ignoreHTTPSErrors:true});
 p.on('pageerror',e=>reqErrors.push(String(e)));await p.addInitScript(()=>window.print=()=>{});
 await p.goto(url);
 await p.getByLabel('Usuario',{exact:true}).first().fill('adminnex');
 await p.getByLabel('Contraseña',{exact:true}).fill(secret);
 await p.locator('form button[type="submit"]').first().click();
 await p.getByRole('button',{name:'Compras',exact:true}).click();
 const add=p.getByRole('button',{name:'Agregar a la lista',exact:true}),qty=p.getByLabel('Cantidad de platos',{exact:true}),dish=p.getByLabel('Plato',{exact:true});
 await dish.selectOption('hamburguesa');await qty.fill('10');await add.click();
 await dish.selectOption('sandwich');await qty.fill('4');await add.click();
 await p.getByRole('button',{name:'Calcular compras',exact:true}).click();
 await p.getByText('Total estimado: L 120.00',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Imprimir / Guardar PDF',exact:true}).click();
 const pdf=path.join(tmp,'real.pdf');await p.pdf({path:pdf,preferCSSPageSize:true});
 const txt=execFileSync('pdftotext',[pdf,'-'],{encoding:'utf8'});
 assert.match(txt,/Lista de compras/);assert.match(txt,/24 unidades/);assert.match(txt,/1 × Bolsa/);assert.match(txt,/L 120.00/);
 const lots=await originDB.prepare('SELECT COALESCE(SUM(remaining),0) AS amount FROM inventory_lots WHERE ingredient_id=?').bind(pan).first();
 assert.equal(lots.amount,0);assert.equal((await originDB.prepare('SELECT COUNT(*) AS n FROM shift_expenses').first()).n,0);
 assert.deepEqual(reqErrors,[]);
 console.log('PASS: navegador autenticado usando Worker + D1 reales de prueba: dos platos comparten una bolsa, PDF carta, inventario y Caja sin cambios.');
 }finally{if(b)await b.close();await new Promise(r=>srv.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
};
