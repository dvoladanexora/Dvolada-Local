const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const html=fs.readFileSync(process.argv[2]||'index.html');
 const server=http.createServer((_q,res)=>res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 try{
  const context=await browser.newContext();
  await context.addInitScript(()=>{
   window.strikes=[];
   window.AudioContext=class{constructor(){this.state='suspended';this.currentTime=0;this.destination={};}resume(){return new Promise(r=>setTimeout(()=>{this.state='running';r();},120));}createOscillator(){return {frequency:{},connect(){},start(t){window.strikes.push([this.frequency.value,t]);},stop(){}}}createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}};
  });
  const a=await context.newPage();
  const errors=[];a.on('pageerror',e=>errors.push(e.message));
  await a.goto(url);
  await a.locator('#dock [data-to=kitchen]').click();
  const count=p=>p.evaluate(()=>window.strikes.length);
  const expectN=(p,n)=>p.waitForFunction(n=>window.strikes.length===n,n);
  await a.getByRole('button',{name:'Probar campanita',exact:true}).click();
  await expectN(a,5);
  assert.deepEqual(await a.evaluate(()=>window.strikes),[1320,1993,3080,4210,5620].map(hz=>[hz,.008]));
  await a.getByRole('button',{name:'Probar sonido',exact:true}).click();
  await expectN(a,7); // New-order alert still uses its own tone.
  await a.evaluate(()=>{
   state.orders=[{id:'QA-BELL',table:'M1',status:'new',created:Date.now(),items:[{name:'Ficticio',qty:1,price:1000}]}];
   state.alerts=[];render();
  });
  const b=await context.newPage();await b.goto(url);
  await b.locator('#dock [data-to=kitchen]').click();
  await b.getByRole('button',{name:'Probar campanita',exact:true}).click();
  await expectN(b,5);
  const order=page=>page.locator('[data-action=next-order][data-id=QA-BELL]');
  await order(a).click();await b.getByRole('button',{name:'Marcar listo',exact:true}).waitFor();
  assert.equal(await count(a),7); assert.equal(await count(b),5);
  await order(a).click();await expectN(a,12);await expectN(b,10);
  await a.getByRole('button',{name:'Entregar',exact:true}).click();
  await a.waitForTimeout(170);assert.equal(await count(a),12);assert.equal(await count(b),10);
  await b.reload();await b.waitForTimeout(170);assert.equal(await count(b),0); // No playback of old alerts.
  await a.evaluate(()=>{state.audio.enabled=false;state.orders[0].status='preparing';render();});
  await order(a).click(); await a.waitForTimeout(170);assert.equal(await count(a),12);
  assert.deepEqual(errors,[]);
  console.log('PASS: classic single strike, first tap, separate new tone, ready in two tabs, no sound preparing/delivered/reload, mute respected.');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
