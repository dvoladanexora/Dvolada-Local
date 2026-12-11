const assert=require('node:assert/strict'), fs=require('node:fs');
const {chromium}=require(process.env.SIAC_QA_PLAYWRIGHT_PATH);
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--single-process']});
 const base='https://dvoladanexora.github.io',dest='https://dvolada-local-demo.dvoladanexora.workers.dev/';
 try{
  const c=await b.newContext(),p=await c.newPage();
  await c.route(base+'/**',route=>route.fulfill({status:200,contentType:'text/html',body:route.request().url().endsWith('/Dvolada-Local/')?fs.readFileSync('index.html','utf8'):'Temp seed page'}));
  await c.route(dest,route=>route.fulfill({status:200,contentType:'text/html',body:'Protected destination'}));
  await p.goto(base+'/test-storage');await p.evaluate(()=>localStorage.setItem('dvolada-local-demo-v1','sentinel storage'));
  await p.goto(base+'/Dvolada-Local/').catch(()=>{});await p.waitForURL(dest);
  await p.goto(base+'/test-storage');assert.equal(await p.evaluate(()=>localStorage.getItem('dvolada-local-demo-v1')),'sentinel storage');
  console.log('PASS Pages routes to protected demo and does not replace its former browser storage.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
