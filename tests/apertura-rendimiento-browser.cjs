const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const srv=http.createServer((_r,res)=>res.writeHead(200,{'Content-Type':'text/html'}).end(fs.readFileSync('index.html')));
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 try{
  for(const width of [390,1366]){
   const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
   try{
   const c=await b.newContext({viewport:{width,height:850}});
   const a=await c.newPage(),p=await c.newPage(),url='http://127.0.0.1:'+srv.address().port,errors=[];
   for(const tab of [a,p])tab.on('pageerror',e=>errors.push(e.message));
   const press=(tab,name)=>tab.getByRole('button',{name,exact:true}).click();
   const get=tab=>tab.evaluate(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')));
   await a.goto(url);await p.goto(url);
   await a.evaluate(()=>{window.writes=0;window.savedSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='dvolada-local-demo-v1')window.writes++;return window.savedSet.call(this,k,v);};});
   await a.locator('#dock [data-to=kitchen]').click();
   await a.getByRole('button',{name:'Notificaciones',exact:true}).click();
   await a.locator('#dock [data-to=pos]').click();
   assert.equal(await a.evaluate(()=>window.writes),0);
   await p.locator('#dock [data-to=pos]').click();
   await press(a,'Abrir caja');await press(p,'Abrir caja');
   await a.locator('#dl-opening').fill('350');
   await p.locator('#dl-opening').fill('900');
   await a.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('test','QuotaExceededError')};});
   await press(a,'Confirmar apertura');
   await a.getByText('No se pudieron guardar los cambios. La caja quedó como estaba.',{exact:true}).waitFor();
   assert.equal((await get(a)).activeShift,false);
   assert.equal(await a.getByRole('dialog').count(),1);
   await a.evaluate(()=>{Storage.prototype.setItem=window.savedSet;});
   await press(a,'Confirmar apertura');await a.getByRole('dialog').waitFor({state:'detached'});
   await press(p,'Confirmar apertura');
   await p.getByText('La caja ya fue abierta. No se creó otro turno.',{exact:true}).waitFor();
   const data=await get(p);assert.equal(data.shifts.length,1);assert.equal(data.shift.opening,35000);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
   // A paid table clears, an unpaid one stays open, and a reserved one remains reserved.
   const result=await a.evaluate(()=>{
    const sample=(id,table,status)=>({id,table,status,created:Date.now(),items:[{qty:2,name:'Prueba',price:1000}]});
    state.tables.forEach(t=>t.status='free');
    state.tables[0].status='occupied';state.tables[2].status='reserved';
    state.orders=[sample('paid','M1','ready'),sample('due','M2','delivered')];
    state.sales=[{allocations:[{key:'paid:0:0',amount:1000},{key:'paid:0:1',amount:1000},{key:'due:0:0',amount:800}]}];
    render();return state.tables.slice(0,3).map(t=>t.status);
   });
   assert.deepEqual(result,['free','occupied','reserved']);
   assert.deepEqual(errors,[]);
   }finally{await b.close();}
  }
  console.log('PASS 390/1366: navigation without writes, duplicate opening, write failure, paid/pending/reserved tables.');
 }finally{srv.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
