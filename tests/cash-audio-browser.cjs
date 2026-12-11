const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const file=process.argv[2]||'index.html',expectFixed=process.argv[3]!=='baseline';
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end(fs.readFileSync(file));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 try{
  const ctx=await browser.newContext();
  await ctx.addInitScript(()=>{
   window.print=()=>{};
   window.testSounds=0;
   window.AudioContext=class{state='suspended';currentTime=0;destination={};resume(){return new Promise(r=>setTimeout(()=>{this.state='running';r();},250));}createOscillator(){return {frequency:{},connect(){},start(){window.testSounds++},stop(){}}}createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}};
  });
  const a=await ctx.newPage();
  await a.goto(url);
  await a.locator('#dock [data-to=kitchen]').click();
  await a.getByRole('button',{name:'Probar sonido',exact:true}).click();
  await a.waitForTimeout(650);
  const sounds=await a.evaluate(()=>window.testSounds);
  console.log('First tap oscillator events:',sounds);
  if(expectFixed)assert.equal(sounds,2);
  else assert.equal(sounds,0);
  await a.evaluate(()=>{
   state.activeShift=true;state.shift={id:'shiftQA',cashier:'Caja ficticia',opening:0,opened:Date.now()};
   state.shifts=[state.shift];state.sales=[];state.orders=[{id:'TEST-ORDER',table:'M1',status:'ready',created:Date.now(),items:[{name:'Ficticio A',qty:1,price:12000},{name:'Ficticio B',qty:1,price:6000}]}];state.selectedTable='M1';state.active='orders';render();
  });
  const b=await ctx.newPage();await b.goto(url);
  const open=page=>page.locator('[data-action=dl-pay-table][data-id=M1]').first().click();
  await open(a);await a.locator('#dl-method').selectOption('Tarjeta');
  assert.match(await a.locator('#dl-pay-total').innerText(),/180[.,]00/);
  await open(b);await b.locator('#dl-method').selectOption('Tarjeta');await b.locator('#dl-pay-mode').selectOption('individual');
  await b.locator('[data-unit="TEST-ORDER:0:0"]').uncheck();
  assert.match(await b.locator('#dl-pay-total').innerText(),/60[.,]00/);
  await b.locator('[data-action=dl-confirm-payment]').click();
  const sold=()=>a.evaluate(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')).sales.map(s=>s.amount));
  await a.waitForFunction(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')).sales.length===1);
  const visibleBefore=await a.locator('#dl-pay-total').innerText();
  await a.locator('[data-action=dl-confirm-payment]').click();
  await a.waitForTimeout(250);
  console.log('Visible before confirming from tab A:',visibleBefore,'Saved amounts after first click:',await sold());
  if(expectFixed){
   assert.deepEqual(await sold(),[6000]);assert.match(await a.locator('#dl-pay-total').innerText(),/120[.,]00/);
   await a.locator('[data-action=dl-confirm-payment]').click();
   await a.waitForFunction(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')).sales.length===2);
   assert.deepEqual(await sold(),[6000,12000]);console.log('PASS: updated quote required a new explicit confirmation.');
   await a.evaluate(()=>{state.sales=[];state.active='orders';render();});
   await b.reload();
   await open(a);await a.locator('#dl-method').selectOption('Tarjeta');
   await open(b);await b.locator('#dl-method').selectOption('Tarjeta');
   await Promise.all([a.locator('[data-action=dl-confirm-payment]').click(),b.locator('[data-action=dl-confirm-payment]').click()]);
   await a.waitForFunction(()=>JSON.parse(localStorage.getItem('dvolada-local-demo-v1')).sales.length===1);
   await a.waitForTimeout(250);
   assert.deepEqual(await sold(),[18000]);console.log('PASS: two competing confirmations record one sale.');
   await a.evaluate(()=>{state.sales=[];state.active='orders';render();});
   await open(a);await a.locator('#dl-method').selectOption('Tarjeta');
   await a.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('Synthetic full storage','QuotaExceededError')};});
   await a.locator('[data-action=dl-confirm-payment]').click();
   await a.getByText('No se guardó el pago. No se imprimió recibo.',{exact:true}).waitFor();
   assert.deepEqual(await sold(),[]);console.log('PASS: storage failure leaves no sale or receipt.');

  }else{
   assert.match(visibleBefore,/180[.,]00/);
   assert.deepEqual(await sold(),[6000,12000]);console.log('REPRODUCED: stale quote, new amount recorded without showing it.');
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
