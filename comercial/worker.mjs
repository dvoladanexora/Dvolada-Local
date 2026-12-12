// A dedicated Worker + dedicated D1 installation. No authorization based on the UI.
const C='__Host-dl-equipo', life=28800, enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const hash=async x=>hex(await crypto.subtle.digest('SHA-256',enc.encode(x)));
const code=/^[0-9a-f]{48}$/, id=/^[0-9a-f-]{36}$/, handle=/^[a-z0-9][a-z0-9._-]{2,31}$/, clinic=/^[a-z][a-z0-9-]{2,63}$/, tag=/^[a-z0-9-]{1,36}$/;
const allow=(s,...roles)=>roles.includes(s.role);
const parse=(x,max)=>typeof x==='string'?x.trim().slice(0,max+1):'';
const safe=(x,max)=>typeof x==='string'&&x.length>=1&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e9;
const methods=['efectivo','tarjeta','transferencia'], denominations=[1,2,5,10,20,50,100,200,500];
const fieldByMethod={efectivo:'cash',tarjeta:'card',transferencia:'transfer'};
function payment(d){
 if(!d||!cents(d.amount)||d.amount===0)return null;
 if(methods.includes(d.method))return methods.map(m=>m===d.method?d.amount:0);
 if(d.method!=='mixto'||!d.parts||Object.keys(d.parts).length!==3)return null;
 const values=methods.map(m=>d.parts[fieldByMethod[m]]);
 return values.every(cents)&&values.filter(v=>v>0).length>=2&&values.reduce((a,v)=>a+v,0)===d.amount?values:null;
}
function countBills(d){
 if(!d||!cents(d.counted))return null;
 if(d.bills===undefined)return {total:d.counted,detail:null};
 if(!d.bills||typeof d.bills!=='object'||Object.keys(d.bills).length!==denominations.length)return null;
 let total=0;const clean={};
 for(const v of denominations){
  const n=d.bills[v];if(!Number.isInteger(n)||n<0||n>10000)return null;
  clean[v]=n;total+=v*n*100;
 }
 return cents(total)&&total===d.counted?{total,detail:JSON.stringify(clean)}:null;
}
const aggregate=`WITH cash_moves AS (
 SELECT COUNT(*) AS rc,COALESCE(SUM(cash_amount),0) AS cash,COALESCE(SUM(card_amount),0) AS card,COALESCE(SUM(transfer_amount),0) AS transfer
 FROM all_order_receipts WHERE shift_id=(SELECT id FROM shifts WHERE closed IS NULL)
 ), expense_moves AS (
 SELECT COUNT(*) AS ec,COALESCE(SUM(amount),0) AS expenses FROM shift_expenses WHERE shift_id=(SELECT id FROM shifts WHERE closed IS NULL)
 ), till AS (
 SELECT s.id,s.opening,s.opened,c.cash,c.card,c.transfer,e.expenses,c.rc+e.ec AS revision,s.opening+c.cash-e.expenses AS expected
 FROM shifts s CROSS JOIN cash_moves c CROSS JOIN expense_moves e WHERE s.closed IS NULL
 ) `;
const cookie=(v,n=life)=>C+'='+v+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+n;
const raw=r=>{const a=(r.headers.get('Cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(C+'='));return a.length===1&&/^[0-9a-f]{64}$/.test(a[0].slice(C.length+1))?a[0].slice(C.length+1):null;};
const common={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'};
const data=(obj,status=200,more={})=>new Response(JSON.stringify(obj),{status,headers:{...common,...more,'Content-Type':'application/json; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"}});
const bad=(status,error)=>data({error},status);
const unauthorized=()=>bad(401,'Iniciá sesión para continuar.');
const blocked=()=>bad(403,'Tu cuenta no tiene permiso para esta acción.');
const collide=()=>bad(409,'La operación cambió o ya fue registrada. Actualizá antes de continuar.');
const invalid=()=>bad(422,'Revisá los datos ingresados.');
async function body(r,limit=4096){
 if(r.headers.get('Content-Type')!=='application/json'||!r.body)return null;
 const len=r.headers.get('content-length');if(len&&Number(len)>limit)return null;
 const stream=r.body.getReader(),read=new TextDecoder();let n=0,s='';
 for(;;){const x=await stream.read();if(x.done)break;n+=x.value.length;if(n>limit){await stream.cancel();return null;}s+=read.decode(x.value,{stream:true});}
 try{const x=JSON.parse(s+read.decode());return x&&typeof x==='object'&&!Array.isArray(x)?x:null;}catch{return null;}
}
const validPlanPng=(png)=>{
 if(typeof png!=='string'||png.length>160000||png.length<48||png.length%4||!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(png))return false;
 try{
  const bytes=atob(png.slice(0,32));
  if(bytes.slice(8,16)!=='\x00\x00\x00\x0dIHDR')return false;
  const uint=offset=>{let n=0;for(let i=offset;i<offset+4;i++)n=n*256+bytes.charCodeAt(i);return n;};
  const w=uint(16),h=uint(20);return w>=1&&h>=1&&w<=1800&&h<=1200;
 }catch{return false;}
};
const changes=x=>x.meta.changes;
const invalidCode=(supplied,stored)=>{let d=supplied.length^stored.length;for(let i=0;i<supplied.length;i++)d|=supplied.charCodeAt(i)^(stored.charCodeAt(i)||0);return d!==0;};
const passwordRule='Usá una contraseña de 14 a 128 caracteres, distinta a tu usuario.';
const passwordAccepted=(value,user)=>typeof value==='string'&&value.length>=14&&value.length<=128&&value.trim().length>=14&&!/[\x00-\x1f\x7f]/.test(value)&&value.toLowerCase()!==user;
const pepperAccepted=pepper=>typeof pepper==='string'&&/^[a-f0-9]{64}$/.test(pepper);
const passwordVerifier=/^pbkdf2-hmac-sha256\$100000\$([a-f0-9]{32})\$[a-f0-9]{64}$/;
const octets=value=>Uint8Array.from(value.match(/../g),x=>parseInt(x,16));
// A per-installation secret protects the database hashes separately. Never ship this secret in assets.
async function makeVerifier(password,pepper,salt=random(16)){
 const hmac=await crypto.subtle.importKey('raw',octets(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const input=await crypto.subtle.sign('HMAC',hmac,enc.encode(password));
 const key=await crypto.subtle.importKey('raw',input,'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:octets(salt),iterations:100000},key,256);
 return 'pbkdf2-hmac-sha256$100000$'+salt+'$'+hex(bits);
}
const stamp=()=>Math.floor(Date.now()/1000);
const requested=(d)=>typeof d?.op==='string'&&id.test(d.op);
function cartLines(value){
 if(!Array.isArray(value)||!value.length||value.length>20)return null;
 const seen=new Set(),lines=[];
 for(const x of value){
  if(!x||typeof x.product!=='string'||!tag.test(x.product)||!Number.isInteger(x.qty)||x.qty<1||x.qty>99||seen.has(x.product))return null;
  lines.push({product:x.product,qty:x.qty});seen.add(x.product);
 }
 return lines;
}
const pricedCart=`WITH basket AS (
 SELECT CAST(k.key AS INTEGER) AS position,p.id,p.label,p.price,CAST(json_extract(k.value,'$.qty') AS INTEGER) AS qty
 FROM json_each(?) k JOIN products p ON p.id=json_extract(k.value,'$.product') AND p.active=1
 ) `;
function page(html){
 const nonce=random(18);
 return new Response(html.replaceAll('%%NONCE%%',nonce),{headers:{...common,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; img-src 'self' data:`}});
}
// Honduras uses UTC-06:00. Periods include both selected calendar dates.
const accountingDay=value=>{
 if(!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(value||''))return null;
 const utc=Date.parse(value+'T00:00:00.000Z');
 return Number.isFinite(utc)&&new Date(utc).toISOString().slice(0,10)===value?utc/1000+21600:null;
};
const accountingCap=10000;
const accountingCatalog=`WITH menu AS MATERIALIZED (
 SELECT id,label,price FROM products WHERE active=1 AND id>? ORDER BY id LIMIT 21
 ), components AS MATERIALIZED (
 SELECT r.product_id,r.quantity,
   (SELECT l.id FROM inventory_lots l
    WHERE l.ingredient_id=r.ingredient_id AND l.remaining>0 AND l.expires>=?
    ORDER BY l.expires,l.received,l.id LIMIT 1) AS lot
 FROM menu m JOIN recipes r ON r.product_id=m.id
 ), estimates AS (
 SELECT c.product_id,COUNT(*) AS components,
  SUM(CASE WHEN l.cost>0 AND l.remaining>=c.quantity THEN 1 ELSE 0 END) AS known,
  ROUND(SUM(CASE WHEN l.cost>0 AND l.remaining>=c.quantity THEN (1.0*l.cost*c.quantity)/l.quantity ELSE 0 END)) AS cost
 FROM components c LEFT JOIN inventory_lots l ON l.id=c.lot GROUP BY c.product_id
 )
 SELECT m.id,m.label,m.price,COALESCE(e.components,0) AS components,
  COALESCE(e.known,0) AS known,CASE WHEN e.components=e.known THEN CAST(e.cost AS INTEGER) END AS cost
 FROM menu m LEFT JOIN estimates e ON e.product_id=m.id ORDER BY m.id`;
// Physical quantities in D1 are milliunits. Convert a full purchase at once,
// retaining the exact pound ratio when planning and never crediting fractions of a gram as stock.
const poundScale=100000000n,poundRatio=45359237n;
const purchaseExpiryNone=9999999999;
const packAmount=(content,measure,count)=>{
 const q=BigInt(content)*BigInt(count);
 return Number(measure==='lb'?q*poundRatio/poundScale:q);
};
const packCount=(need,content,measure)=>{
 const n=BigInt(need)*(measure==='lb'?poundScale:1n), q=BigInt(content)*(measure==='lb'?poundRatio:1n);
 return Number((n+q-1n)/q);
};
const purchaseOffset=(q,limit)=>{
 const raw=q.get('offset')??'0';
 if([...q.keys()].some(k=>k!=='offset')||q.getAll('offset').length>1||!/^\d{1,4}$/.test(raw))return null;
 const n=Number(raw);return n<limit&&n%30===0?n:null;
};
const purchasePackFields='p.revision,p.label,p.measure,p.content,p.price';
const purchasePackRead=`SELECT i.id AS ingredient_id,i.label AS ingredient,i.unit,${purchasePackFields}
 FROM ingredients i LEFT JOIN ingredient_packs p ON p.ingredient_id=i.id`;
const purchaseReceiptRead=`SELECT p.id,p.ingredient_id,i.label AS ingredient,i.unit,${purchasePackFields},
 p.count,p.total,p.quantity,CASE WHEN p.expires=${purchaseExpiryNone} THEN NULL
 ELSE strftime('%Y-%m-%d',p.expires-21600,'unixepoch') END AS expiry,p.created,e.label AS actor
 FROM purchase_receipts p JOIN ingredients i ON i.id=p.ingredient_id JOIN employees e ON e.id=p.employee`;
const purchaseItems=value=>{
 if(!Array.isArray(value)||!value.length||value.length>40)return null;
 const counts=new Map();
 for(const row of value){
  if(typeof row?.product_id!=='string'||!tag.test(row.product_id)||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>1000)return null;
  const quantity=(counts.get(row.product_id)??0)+row.quantity;
  if(quantity>1000)return null;
  counts.set(row.product_id,quantity);
 }
 return JSON.stringify(Array.from(counts,([product_id,quantity])=>({product_id,quantity})));
};
const purchaseBasket=`WITH basket AS MATERIALIZED (
 SELECT json_extract(value,'$.product_id') AS product_id,
 CAST(json_extract(value,'$.quantity') AS INTEGER) AS quantity FROM json_each(?)
 ) `;

export function buildCommercial(html,renderThermal=null){
 return {async fetch(r,e){
 const now=stamp(),u=new URL(r.url),p=u.pathname,db=e.LOCAL_DB,partialEnabled=e.LOCAL_PARTIAL_PAYMENTS==='1';
 if(!db||!e.LOCAL_LOGIN_LIMIT||!clinic.test(e.LOCAL_INSTALLATION||''))return bad(503,'Instalación no configurada.');
 if(r.method!=='GET'&&r.method!=='POST')return bad(405,'Método no disponible.');
 if(r.method==='POST'&&r.headers.get('Origin')!==u.origin)return blocked();
 const sql=(s,...args)=>db.prepare(s).bind(...args);
 try{
  const configured=await sql('SELECT label FROM installation WHERE singleton=1 AND slug=? AND schema_version=3',e.LOCAL_INSTALLATION).first();
  if(!configured)return bad(503,'El almacenamiento no corresponde a este negocio.');
  if(p==='/'&&r.method==='GET')return page(html);
  if(!p.startsWith('/api/')&&!p.startsWith('/impresion/'))return bad(404,'Ruta no disponible.');
  const login=p==='/api/login',activate=p==='/api/activate';
  if((login||activate)&&r.method==='POST'){
   const allowed=await e.LOCAL_LOGIN_LIMIT.limit({key:e.LOCAL_INSTALLATION+':'+(r.headers.get('CF-Connecting-IP')||'local')});
   if(!allowed.success)return bad(429,'Esperá un minuto antes de intentar otra vez.');
   const d=await body(r),user=parse(d?.user,32).toLowerCase(),credential=d?.credential;
   if(!handle.test(user)||typeof credential!=='string'||credential.length>128)return unauthorized();
   const a=await sql('SELECT id,verifier,role,pending,expires FROM employees WHERE username=? AND active=1',user).first();
   const derived=a&&passwordVerifier.exec(a.verifier);
   if(!a||!!a.pending!==activate||(activate&&a.expires<=now))return unauthorized();
   if(derived?(!passwordAccepted(credential,user)||activate||!pepperAccepted(e.LOCAL_PASSWORD_PEPPER)):(!code.test(credential)||!/^[a-f0-9]{64}$/.test(a.verifier)))return unauthorized();
   const verified=derived?await makeVerifier(credential,e.LOCAL_PASSWORD_PEPPER,derived[1]):await hash(credential);
   if(invalidCode(verified,a.verifier))return unauthorized();
   if(activate){
    // The permanent secret is also generated randomly (192 bits), never user-chosen.
    const secret=random(24);
    const next=await sql('UPDATE employees SET verifier=?,pending=0,expires=NULL WHERE id=? AND verifier=? AND pending=1 AND active=1 AND expires>?',await hash(secret),a.id,verified,now).run();
    if(!changes(next))return collide();
    return data({credential:secret},201);
   }
   const t=random(32);
   const old=raw(r);
   const ops=[sql('DELETE FROM sessions WHERE expires<=?',now)];
   if(old)ops.push(sql('DELETE FROM sessions WHERE digest=?',await hash(old)));
   ops.push(sql('INSERT INTO sessions(digest,employee,expires) SELECT ?,id,? FROM employees WHERE id=? AND verifier=? AND pending=0 AND active=1',await hash(t),now+life,a.id,verified));
   const out=await db.batch(ops);
   if(!changes(out.at(-1)))return unauthorized();
   return data({ok:true},200,{'Set-Cookie':cookie(t)});
  }
  const token=raw(r);if(!token)return unauthorized();
  const digest=await hash(token);
  const actor=await sql('SELECT e.id,e.role,e.label FROM sessions s JOIN employees e ON e.id=s.employee WHERE s.digest=? AND s.expires>? AND e.active=1 AND e.pending=0',digest,now).first();
  if(!actor)return unauthorized();
  if(p==='/api/logout'&&r.method==='POST'){
   await sql('DELETE FROM sessions WHERE digest=?',digest).run();
   return data({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  const printable=p.match(/^\/impresion\/(recibo|cierre)\/([0-9a-f-]{36})$/);
  if(printable&&r.method==='GET'){
   if(!allow(actor,'admin','caja'))return blocked();
   const [,kind,docId]=printable,paper=u.searchParams.get('papel')||'80';
   if(paper!=='58'&&paper!=='80')return invalid();
   if(!renderThermal)return bad(503,'Impresión no habilitada.');
   if(kind==='recibo'){
    const receipt=await sql(`SELECT r.id,r.order_id,r.shift_id,r.created,r.amount,r.method,r.cash_amount,r.card_amount,r.transfer_amount,
      e.label AS cashier,o.destination,o.total AS order_total,r.balance_before,r.balance_after FROM all_order_receipts r JOIN employees e ON e.id=r.cashier JOIN orders o ON o.id=r.order_id WHERE r.id=? AND (?='admin' OR r.cashier=?)`,docId,actor.role,actor.id).first();
    if(!receipt)return bad(404,'Comprobante no disponible.');
    const lines=(await sql('SELECT label,unit,qty FROM order_items WHERE order_id=? ORDER BY position',receipt.order_id).all()).results;
    if(!lines.length||lines.reduce((a,x)=>a+x.unit*x.qty,0)!==receipt.order_total||receipt.balance_before>receipt.order_total||receipt.balance_before-receipt.amount!==receipt.balance_after)return bad(503,'No se pudo verificar el detalle del recibo.');
    return page(renderThermal(kind,{restaurant:configured.label,receipt:{...receipt,lines,installment:receipt.balance_before!==receipt.order_total||receipt.balance_after>0}},Number(paper)));
   }
   const shift=await sql(`SELECT s.id,s.opened,s.opening,s.closed,s.counted,s.expected,s.closed_cash,s.closed_card,s.closed_transfer,s.closed_expenses,s.count_detail,
     e.label AS cashier FROM shifts s JOIN employees e ON e.id=s.closed_by WHERE s.id=? AND s.closed IS NOT NULL AND (?='admin' OR s.closed_by=?)`,docId,actor.role,actor.id).first();
   if(!shift)return bad(404,'Cierre no disponible.');
   const expenses=(await sql(`SELECT x.amount,x.category,x.note FROM shift_expenses x WHERE x.shift_id=? ORDER BY x.created,x.id LIMIT 100`,docId).all()).results;
   return page(renderThermal(kind,{restaurant:configured.label,shift,expenses},Number(paper)));
  }
  if(p==='/api/accounting'||p==='/api/accounting/catalog'){
   if(!allow(actor,'admin'))return blocked();
   if(r.method!=='GET')return bad(405,'Método no disponible.');
   const q=u.searchParams;
   if(p.endsWith('/catalog')){
    const after=q.get('after')??'';
    if([...q.keys()].some(k=>k!=='after')||q.getAll('after').length>1||(after&&!tag.test(after)))return invalid();
    const rows=(await sql(accountingCatalog,after,now).all()).results;
    const items=rows.slice(0,20);
    return data({items,next:rows.length>20?items.at(-1).id:null});
   }
   const from=q.get('from'),to=q.get('to'),start=accountingDay(from),last=accountingDay(to);
   if([...q.keys()].some(k=>k!=='from'&&k!=='to')||q.getAll('from').length!==1||q.getAll('to').length!==1||
    start===null||last===null||start>last||last-start>=31*86400||last>Math.floor((now-21600)/86400)*86400+21600)
    return bad(422,'Elegí fechas válidas de hasta 31 días, sin incluir días futuros.');
   const bounds=[start,last+86400,accountingCap+1];
   // Aggregate the receipt/settlement ledger directly; never join lines (would duplicate payments).
   const [payments,expenses,usage,waste]=(await db.batch([
    sql(`WITH scoped AS MATERIALIZED (
     SELECT amount,cash_amount,card_amount,transfer_amount FROM all_order_receipts WHERE created>=? AND created<? LIMIT ?
    ) SELECT COUNT(*) AS count,COALESCE(SUM(amount),0) AS total,COALESCE(SUM(cash_amount),0) AS cash,
       COALESCE(SUM(card_amount),0) AS card,COALESCE(SUM(transfer_amount),0) AS transfer FROM scoped`,...bounds),
    sql(`WITH scoped AS MATERIALIZED (
     SELECT amount,category FROM shift_expenses WHERE created>=? AND created<? LIMIT ?
    ) SELECT COUNT(*) AS count,COALESCE(SUM(amount),0) AS total,
       COALESCE(SUM(CASE WHEN category='compra' THEN amount ELSE 0 END),0) AS purchase,
       COALESCE(SUM(CASE WHEN category='pago' THEN amount ELSE 0 END),0) AS payment,
       COALESCE(SUM(CASE WHEN category='otro' THEN amount ELSE 0 END),0) AS other FROM scoped`,...bounds),
    sql(`WITH scoped AS MATERIALIZED (
     SELECT cost FROM inventory_consumption WHERE used>=? AND used<? LIMIT ?
    ) SELECT COUNT(*) AS count,CAST(ROUND(COALESCE(SUM(cost),0)) AS INTEGER) AS cost FROM scoped`,...bounds),
    sql(`WITH scoped AS MATERIALIZED (
     SELECT cost FROM inventory_waste WHERE created>=? AND created<? LIMIT ?
    ) SELECT COUNT(*) AS count,CAST(ROUND(COALESCE(SUM(cost),0)) AS INTEGER) AS cost FROM scoped`,...bounds)
   ])).map(v=>v.results[0]);
   const sections=[payments,expenses,usage,waste];
   if(sections.some(x=>x.count>accountingCap))return bad(422,'Hay demasiados movimientos en este período. Elegí un rango más corto.');
   if(sections.some(x=>Object.values(x).some(v=>!Number.isSafeInteger(v)||v<0))||
    payments.total!==payments.cash+payments.card+payments.transfer||expenses.total!==expenses.purchase+expenses.payment+expenses.other)
    return bad(503,'No se pudieron verificar los importes de este período.');
   return data({from,to,zone:'America/Tegucigalpa',payments,expenses,usage,waste});
  }
  if(p==='/api/me'&&r.method==='GET')return data({label:actor.label,role:actor.role,restaurant:configured.label,partialPayments:allow(actor,'admin','caja')&&partialEnabled});
  if(p==='/api/team'){
   if(!allow(actor,'admin'))return blocked();
   if(r.method==='GET')return data((await sql('SELECT id,username,label,role,active,pending,expires FROM employees ORDER BY username LIMIT 250').all()).results);
   const d=await body(r),user=parse(d?.user,32).toLowerCase(),label=parse(d?.label,80),role=d?.role;
   if(!handle.test(user)||!safe(label,80)||!['caja','cocina'].includes(role))return invalid();
   if(!passwordAccepted(d.password,user))return bad(422,passwordRule);
   if(!pepperAccepted(e.LOCAL_PASSWORD_PEPPER))return bad(503,'Contraseñas no configuradas para esta instalación.');
   if(!(await e.LOCAL_LOGIN_LIMIT.limit({key:e.LOCAL_INSTALLATION+':team:'+actor.id})).success)return bad(429,'Esperá un minuto antes de volver a intentar.');
   const emp=crypto.randomUUID(),verifier=await makeVerifier(d.password,e.LOCAL_PASSWORD_PEPPER);
   const ops=await db.batch([
    sql('INSERT OR IGNORE INTO employees(id,username,label,role,verifier,pending,expires) SELECT ?,?,?,?,?,0,NULL WHERE (SELECT COUNT(*) FROM employees)<250',emp,user,label,role,verifier),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'cuenta.creada',id FROM employees WHERE id=?",now,actor.id,emp)
   ]);
   if(!changes(ops[0]))return collide();
   return data({username:user},201);
  }
  const account=p.match(/^\/api\/team\/([0-9a-f-]{36})\/(disable|reset)$/);
  if(account&&r.method==='POST'){
   if(!allow(actor,'admin'))return blocked();
   const [,emp,action]=account,person=await sql("SELECT username FROM employees WHERE id=? AND role IN ('caja','cocina')",emp).first();
   if(!person)return bad(404,'Cuenta no disponible.');
   if(action==='disable'){
    await db.batch([
     sql('UPDATE employees SET active=0 WHERE id=?',emp),
     sql('DELETE FROM sessions WHERE employee=?',emp),
     sql("INSERT INTO audit(at,actor,kind,subject) VALUES(?,?,'cuenta.bloqueada',?)",now,actor.id,emp)
    ]);return data({ok:true});
   }
   const d=await body(r);
   if(!passwordAccepted(d?.password,person.username))return bad(422,passwordRule);
   if(!pepperAccepted(e.LOCAL_PASSWORD_PEPPER))return bad(503,'Contraseñas no configuradas para esta instalación.');
   if(!(await e.LOCAL_LOGIN_LIMIT.limit({key:e.LOCAL_INSTALLATION+':team:'+actor.id})).success)return bad(429,'Esperá un minuto antes de volver a intentar.');
   const verifier=await makeVerifier(d.password,e.LOCAL_PASSWORD_PEPPER);
   await db.batch([
    sql('UPDATE employees SET active=1,pending=0,verifier=?,expires=NULL WHERE id=?',verifier,emp),
    sql('DELETE FROM sessions WHERE employee=?',emp),
    sql("INSERT INTO audit(at,actor,kind,subject) VALUES(?,?,'cuenta.contrasena_reemplazada',?)",now,actor.id,emp)
   ]);return data({username:person.username});
  }
  if(p==='/api/tables'){
   if(!allow(actor,'admin','caja'))return blocked();
   if(r.method==='GET'){
    const live=(await db.batch([
     sql('SELECT id,label,salon,seats,active FROM restaurant_tables WHERE active=1 OR ?=1 ORDER BY salon,label LIMIT 100',actor.role==='admin'?1:0),
     sql(`SELECT t.table_id, COUNT(*) AS occupied FROM orders o JOIN order_tables t ON t.order_id=o.id
      WHERE o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status IN ('pendiente','preparando','listo') GROUP BY t.table_id`),
     sql("SELECT table_id FROM table_reservations WHERE state='pending' AND starts>? AND starts<=? AND ends>?",now-28800,now,now)
    ]));
    const count=new Map(live[1].results.map(x=>[x.table_id,x.occupied]));
    const reserved=new Set(live[2].results.map(x=>x.table_id));
    return data(live[0].results.map(x=>({...x,occupied:count.get(x.id)||0,reserved:reserved.has(x.id)})));
   }
   if(!allow(actor,'admin')||r.method!=='POST')return blocked();
   const d=await body(r),label=parse(d?.label,35),salon=parse(d?.salon,20);
   if(!requested(d)||!safe(label,35)||!safe(salon,20)||!Number.isInteger(d.seats)||d.seats<1||d.seats>16||typeof d.active!=='boolean')return invalid();
   const results=await db.batch([
    sql(`INSERT OR IGNORE INTO restaurant_tables(id,label,salon,seats,active)
     SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM restaurant_tables)<100 OR EXISTS(SELECT 1 FROM restaurant_tables WHERE id=?)
     ON CONFLICT(id) DO UPDATE SET label=excluded.label,salon=excluded.salon,seats=excluded.seats,active=excluded.active
     WHERE NOT EXISTS(SELECT 1 FROM orders o JOIN order_tables t ON t.order_id=o.id
       WHERE t.table_id=excluded.id AND o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status IN ('pendiente','preparando','listo'))
     AND NOT EXISTS(SELECT 1 FROM table_reservations WHERE table_id=excluded.id AND state='pending' AND starts>? AND ends>?)`,
     d.op,label,salon,d.seats,d.active?1:0,d.op,now-28800,now),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'mesa.guardada',? WHERE changes()>0",now,actor.id,d.op)
   ]);
   return changes(results[0])?data({ok:true}):bad(409,'El nombre ya existe en el salón, la mesa tiene pedidos abiertos o reservas vigentes, o llegaste al máximo de 100.');
  }
  const tableSchedule=p.match(/^\/api\/tables\/([0-9a-f-]{36})\/reservations$/);
  if(tableSchedule){
   if(!allow(actor,'admin','caja'))return blocked();
   const tid=tableSchedule[1],transition=r.method==='POST'?(await body(r)):null;
   if(r.method==='GET'){
    const start=now-28800;
    return data((await sql(`SELECT id,label,starts,ends,people FROM table_reservations
     WHERE table_id=? AND state='pending' AND starts>? AND ends>?
     ORDER BY starts LIMIT 250`,tid,start,now).all()).results);
   }
   if(!requested(transition))return invalid();
   const {op,action,starts,ends,people}=transition,label=parse(transition.label,60);
   if(action==='cancelled'||action==='attended'){
    const result=await db.batch([
     sql("UPDATE table_reservations SET state=?,closed_by=?,closed=? WHERE id=? AND table_id=? AND state='pending' AND ends>? AND (?='cancelled' OR starts<=?)",action,actor.id,now,op,tid,now,action,now),
     sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,?,? WHERE changes()>0",now,actor.id,'mesa.reserva.'+action,op)
    ]);
    return changes(result[0])?data({ok:true}):collide();
   }
   if(action!=='book'||!safe(label,60)||!Number.isSafeInteger(starts)||!Number.isSafeInteger(ends)||starts<now-60||starts>now+7776000||
    ends-starts<900||ends-starts>28800||!Number.isInteger(people)||people<1||people>16)return invalid();
   const result=await db.batch([
    sql(`INSERT OR IGNORE INTO table_reservations(id,table_id,label,starts,ends,people,created_by,created)
     SELECT ?,t.id,?,?,?,?,?,? FROM restaurant_tables t WHERE t.id=? AND t.active=1 AND seats>=?
     AND NOT EXISTS(SELECT 1 FROM table_reservations WHERE table_id=t.id AND state='pending' AND starts>? AND starts<? AND ends>?)
     AND (SELECT COUNT(*) FROM table_reservations WHERE table_id=t.id AND state='pending' AND starts>? AND ends>?)<250
     AND (?>? OR NOT EXISTS(SELECT 1 FROM orders o JOIN order_tables link ON link.order_id=o.id
      WHERE link.table_id=t.id AND o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status IN ('pendiente','preparando','listo')))`,
     op,label,starts,ends,people,actor.id,now,tid,people,starts-28800,ends,starts,now-28800,now,starts,now),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'mesa.reserva.creada',? WHERE changes()>0",now,actor.id,op)
   ]);
   if(changes(result[0]))return data({id:op},201);
   const replay=await sql("SELECT id FROM table_reservations WHERE id=? AND table_id=? AND label=? AND starts=? AND ends=? AND people=? AND created_by=? AND state='pending'",op,tid,label,starts,ends,people,actor.id).first();
   return replay?data({id:op}):bad(409,'No se pudo reservar: revisá el horario, la capacidad o si otra persona ya reservó esa mesa.');
  }
  if(p==='/api/table-layout'){
   if(!allow(actor,'admin','caja'))return blocked();
   if(r.method==='GET'){
    const salon=parse(u.searchParams.get('salon'),20);
    if(!safe(salon,20))return invalid();
    const [plan,spots]=await db.batch([
     sql('SELECT png,version FROM restaurant_salon_layout WHERE salon=?',salon),
     sql(`SELECT t.id,p.x,p.y,p.version FROM restaurant_tables t JOIN restaurant_table_positions p ON p.table_id=t.id
      WHERE t.salon=? AND (t.active=1 OR ?=1) ORDER BY t.label LIMIT 100`,salon,actor.role==='admin'?1:0)
    ]);
    return data({plan:plan.results[0]??null,spots:spots.results});
   }
   if(!allow(actor,'admin')||r.method!=='POST')return blocked();
   const d=await body(r,166000),salon=parse(d?.salon,20),version=d?.version;
   if(!safe(salon,20)||!Number.isSafeInteger(version)||version<0)return invalid();
   if(d?.action==='background'){
    const png=d?.png;if(png!==null&&!validPlanPng(png))return invalid();
    const results=await db.batch([
     sql(`INSERT INTO restaurant_salon_layout(salon,png,version)
      SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM restaurant_tables WHERE salon=?)
      AND (?=0 OR EXISTS(SELECT 1 FROM restaurant_salon_layout WHERE salon=?))
      AND ((SELECT COUNT(*) FROM restaurant_salon_layout)<60 OR EXISTS(SELECT 1 FROM restaurant_salon_layout WHERE salon=?))
      AND ((SELECT COUNT(*) FROM restaurant_salon_layout WHERE png IS NOT NULL)<12 OR ? IS NULL OR EXISTS(SELECT 1 FROM restaurant_salon_layout WHERE salon=? AND png IS NOT NULL))
      ON CONFLICT(salon) DO UPDATE SET png=excluded.png,version=restaurant_salon_layout.version+1 WHERE restaurant_salon_layout.version=?`,
      salon,png,salon,version,salon,salon,png===null?null:1,salon,version),
     sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'mesa.croquis.guardado',? WHERE changes()>0",now,actor.id,salon)
    ]);
    return changes(results[0])?data({ok:true}):collide();
   }
   if(d?.action==='position'){
    const {table,x,y}=d;
    if(typeof table!=='string'||!id.test(table)||![x,y].every(n=>Number.isInteger(n)&&n>=8&&n<=92))return invalid();
    const results=await db.batch([
     sql(`INSERT INTO restaurant_table_positions(table_id,x,y,version)
      SELECT id,?,?,1 FROM restaurant_tables WHERE id=? AND salon=? AND (?=0 OR EXISTS(SELECT 1 FROM restaurant_table_positions WHERE table_id=?))
      AND NOT EXISTS(SELECT 1 FROM restaurant_table_positions p JOIN restaurant_tables t ON t.id=p.table_id
       WHERE t.salon=? AND t.id<>? AND abs(p.x-?)<8 AND abs(p.y-?)<8)
      ON CONFLICT(table_id) DO UPDATE SET x=excluded.x,y=excluded.y,version=restaurant_table_positions.version+1 WHERE restaurant_table_positions.version=?`,
      x,y,table,salon,version,table,salon,table,x,y,version),
     sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'mesa.ubicacion.guardada',? WHERE changes()>0",now,actor.id,table)
    ]);
    return changes(results[0])?data({ok:true}):collide();
   }
   return invalid();
  }
  if(p==='/api/purchases/packs'||p==='/api/purchases/receipts'||p==='/api/purchases/plan'){
   if(!allow(actor,'admin'))return blocked();
   const isPack=p.endsWith('/packs'), isPlan=p.endsWith('/plan');
   if(r.method==='GET'){
    if(isPlan)return bad(405,'Método no disponible.');
    const offset=purchaseOffset(u.searchParams,isPack?120:3000);if(offset===null)return invalid();
    const order=isPack?'i.label COLLATE NOCASE,i.id':'p.created DESC,p.id DESC';
    const rows=(await sql((isPack?purchasePackRead:purchaseReceiptRead)+' ORDER BY '+order+' LIMIT 31 OFFSET ?',offset).all()).results;
    return data({items:rows.slice(0,30),next:rows.length>30&&(offset+30)<(isPack?120:3000)?offset+30:null});
   }
   if(u.searchParams.size)return invalid();
   const d=await body(r);
   if(isPlan){
    const basket=purchaseItems(d?.items);
    if(basket===null||typeof d.subtractStock!=='boolean')return invalid();
    const [notDefined,demand]=await db.batch([
     sql(purchaseBasket+`SELECT b.product_id,COALESCE(p.label,b.product_id) AS label
      FROM basket b LEFT JOIN products p ON p.id=b.product_id
      WHERE p.id IS NULL OR p.active<>1 OR NOT EXISTS(SELECT 1 FROM recipes r WHERE r.product_id=p.id)
      ORDER BY label COLLATE NOCASE,b.product_id`,basket),
     sql(purchaseBasket+`, needs AS MATERIALIZED (
      SELECT r.ingredient_id,SUM(r.quantity*b.quantity) AS required
      FROM basket b JOIN products m ON m.id=b.product_id AND m.active=1
      JOIN recipes r ON r.product_id=m.id GROUP BY r.ingredient_id
     ) SELECT i.id AS ingredient_id,i.label AS ingredient,i.unit,n.required,
      MAX(0,COALESCE((SELECT SUM(l.remaining) FROM inventory_lots l
       WHERE l.ingredient_id=i.id AND l.remaining>0 AND l.expires>=?),0)
       -COALESCE((SELECT SUM(x.quantity) FROM orders o JOIN inventory_reserved x ON x.order_id=o.id
       WHERE x.ingredient_id=i.id AND o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status='pendiente'),0)) AS available,
      p.label,p.measure,p.content,p.price
      FROM needs n JOIN ingredients i ON i.id=n.ingredient_id LEFT JOIN ingredient_packs p ON p.ingredient_id=i.id
      ORDER BY i.label COLLATE NOCASE,i.id`,basket,now),
    ]);
    const missing=notDefined.results, items=[];
    let complete=missing.length===0,sum=0;
    for(const row of demand.results){
     if(!Number.isSafeInteger(row.required)||row.required<1||!Number.isSafeInteger(row.available)||row.available<0)
      return bad(503,'No se pudo verificar el inventario de la lista.');
     const needed=Math.max(0,row.required-(d.subtractStock?row.available:0));
     const item={...row,needed,count:null,purchase:null,total:null};
     if(row.price!==null){
      const count=packCount(needed,row.content,row.measure),total=count*row.price;
      item.count=count;item.purchase=packAmount(row.content,row.measure,count);item.total=total;sum+=total;
      if(!Number.isSafeInteger(sum))return bad(422,'El cálculo excede el límite. Reducí las cantidades.');
     }else if(!needed){item.count=0;item.purchase=0;item.total=0;}
     else complete=false;
     items.push(item);
    }
    return data({items,missing,total:complete?sum:null,complete});
   }
   const ingredient=d?.ingredient_id,revision=d?.revision;
   if(typeof ingredient!=='string'||!id.test(ingredient)||!Number.isSafeInteger(revision)||revision<0||revision>=2147483647)return invalid();
   if(isPack){
    const label=parse(d.label,60),measure=d.measure,content=d.content,price=d.price;
    if(!safe(label,60)||!['unidad','kg','lb','l'].includes(measure)||!Number.isSafeInteger(content)||content<1||content>1e8||
       (measure==='unidad'&&content%1000!==0)||packAmount(content,measure,1)<1||!cents(price)||price<1||price>1e8)return invalid();
    const edits=await db.batch([
     sql(`INSERT INTO ingredient_packs(ingredient_id,label,measure,content,price,revision)
      SELECT i.id,?,?,?,?,?+1 FROM ingredients i
      WHERE i.id=? AND (i.unit=? OR (i.unit='kg' AND ?='lb'))
      AND (?=0 OR EXISTS(SELECT 1 FROM ingredient_packs q WHERE q.ingredient_id=i.id AND q.revision=?))
      ON CONFLICT(ingredient_id) DO UPDATE SET label=excluded.label,measure=excluded.measure,content=excluded.content,
      price=excluded.price,revision=excluded.revision WHERE ingredient_packs.revision=?`,
      label,measure,content,price,revision,ingredient,measure,measure,revision,revision,revision),
     sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'compra.presentacion',? WHERE changes()>0",now,actor.id,ingredient)
    ]);
    return changes(edits[0])?data({revision:revision+1},revision===0?201:200):
     bad(409,'El ingrediente o la unidad no coincide, o la presentación cambió. Actualizá y volvé a revisar.');
   }
   const count=d.count,total=d.total;
   if(!requested(d)||revision===0||!Number.isInteger(count)||count<1||count>10000||!cents(total)||total>1e8)return invalid();
   const expiry=d.expiry;
   const day=expiry==null||expiry===''?null:accountingDay(expiry);
   if(expiry!=null&&expiry!==''&&day===null)return invalid();
   const expires=day===null?purchaseExpiryNone:day+86399;
   const prior=async()=>sql(`SELECT id FROM purchase_receipts
    WHERE id=? AND ingredient_id=? AND revision=? AND count=? AND total=? AND expires=? AND employee=?`,
    d.op,ingredient,revision,count,total,expires,actor.id).first();
   if(await prior())return data({id:d.op,replayed:true});
   if(day!==null&&(expires<now||expires>now+315360000))return invalid();
   const pack=await sql('SELECT content,measure FROM ingredient_packs WHERE ingredient_id=? AND revision=?',ingredient,revision).first();
   if(!pack)return bad(409,'La presentación cambió. Actualizá y revisá la compra antes de guardarla.');
   const quantity=packAmount(pack.content,pack.measure,count);
   if(quantity<1||quantity>1e8)return bad(422,'Dividí la compra en entradas más pequeñas.');
   const result=await sql(`INSERT INTO purchase_receipts(id,ingredient_id,label,measure,content,price,revision,count,total,quantity,expires,created,employee)
    SELECT ?,p.ingredient_id,p.label,p.measure,p.content,p.price,p.revision,?,?,?,?,?,?
    FROM ingredient_packs p WHERE p.ingredient_id=? AND p.revision=?
    AND NOT EXISTS(SELECT 1 FROM inventory_lots WHERE id=?)
    AND (SELECT COUNT(*) FROM inventory_lots WHERE ingredient_id=p.ingredient_id AND remaining>0 AND expires>=?)<40
    AND (SELECT COUNT(*) FROM inventory_lots WHERE ingredient_id=p.ingredient_id AND remaining>0)<200
    ON CONFLICT(id) DO NOTHING`,d.op,count,total,quantity,expires,now,actor.id,ingredient,revision,d.op,now).run();
   if(changes(result))return data({id:d.op},201);
   if(await prior())return data({id:d.op,replayed:true});
   return bad(409,'La entrada o presentación cambió, o el inventario alcanzó el límite de lotes.');
  }

  if(p==='/api/inventory'){
   if(!allow(actor,'admin'))return blocked();
   if(r.method==='GET'){
    const offset=Number(u.searchParams.get('offset')||'0');if(!Number.isInteger(offset)||offset<0||offset>=120)return invalid();
    const rows=(await sql(`SELECT i.id,i.label,i.unit,i.minimum,
     COALESCE((SELECT SUM(l.remaining) FROM inventory_lots l WHERE l.ingredient_id=i.id AND l.remaining>0 AND l.expires>=?),0) AS total,
     COALESCE((SELECT SUM(l.remaining) FROM inventory_lots l WHERE l.ingredient_id=i.id AND l.remaining>0 AND l.expires<?),0) AS expired,
     COALESCE((SELECT SUM(r.quantity) FROM orders o JOIN inventory_reserved r ON r.order_id=o.id AND r.ingredient_id=i.id
       WHERE o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status='pendiente'),0) AS reserved
     FROM ingredients i ORDER BY i.label LIMIT 31 OFFSET ?`,now,now,offset).all()).results;
    return data({items:rows.slice(0,30),next:rows.length>30?offset+30:null});
   }
   const d=await body(r),label=parse(d?.label,60),minimum=d?.minimum;
   if(!requested(d)||!safe(label,60)||!['kg','l','unidad'].includes(d.unit)||!Number.isInteger(minimum)||minimum<0||minimum>1e8)return invalid();
   const results=await db.batch([
    sql(`INSERT OR IGNORE INTO ingredients(id,label,unit,minimum)
     SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM ingredients)<120 OR EXISTS(SELECT 1 FROM ingredients WHERE id=?)
     ON CONFLICT(id) DO UPDATE SET label=excluded.label,minimum=excluded.minimum WHERE ingredients.unit=excluded.unit`,d.op,label,d.unit,minimum,d.op),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'inventario.ingrediente',? WHERE changes()>0",now,actor.id,d.op)
   ]);
   return changes(results[0])?data({ok:true}):bad(409,'Nombre repetido, unidad no modificable o límite de 120 ingredientes.');
  }
  const ingredientLots=p.match(/^\/api\/inventory\/([0-9a-f-]{36})\/lots$/);
  if(ingredientLots){
   if(!allow(actor,'admin'))return blocked();
   const ingredient=ingredientLots[1];
   if(r.method==='GET'){
    const found=await db.batch([
     sql('SELECT id,label,unit FROM ingredients WHERE id=?',ingredient),
     sql('SELECT id,quantity,remaining,expires,received,cost FROM inventory_lots WHERE ingredient_id=? ORDER BY received DESC,id DESC LIMIT 40',ingredient)
    ]);
    return found[0].results.length?data({ingredient:found[0].results[0],lots:found[1].results}):bad(404,'Ingrediente no disponible.');
   }
   const d=await body(r),qty=d?.quantity,cost=d?.cost;
   let expires=9999999999;
   if(d?.expiry!=null&&d.expiry!==''){
    if(typeof d.expiry!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d.expiry))return invalid();
    expires=Date.parse(d.expiry+'T23:59:59-06:00')/1000;
    if(!Number.isSafeInteger(expires)||expires<now||expires>now+315360000||new Date((expires-21600)*1000).toISOString().slice(0,10)!==d.expiry)return invalid();
   }
   if(!requested(d)||!Number.isInteger(qty)||qty<1||qty>1e8||!cents(cost)||cost>1e8)return invalid();
   const results=await db.batch([
    sql(`INSERT OR IGNORE INTO inventory_lots(id,ingredient_id,quantity,remaining,expires,received,received_by,cost)
      SELECT ?,id,?,?,?,?,?,? FROM ingredients WHERE id=?
      AND (SELECT COUNT(*) FROM inventory_lots WHERE ingredient_id=? AND remaining>0 AND expires>=?)<40
      AND (SELECT COUNT(*) FROM inventory_lots WHERE ingredient_id=? AND remaining>0)<200`,
     d.op,qty,qty,expires,now,actor.id,cost,ingredient,ingredient,now,ingredient),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'inventario.entrada',? WHERE changes()>0",now,actor.id,d.op)
   ]);
   if(changes(results[0]))return data({id:d.op},201);
   const replay=await sql('SELECT id FROM inventory_lots WHERE id=? AND ingredient_id=? AND quantity=? AND expires=? AND cost=? AND received_by=?',d.op,ingredient,qty,expires,cost,actor.id).first();
   return replay?data({id:d.op}):bad(409,'El ingrediente no existe, tiene 40 lotes vigentes o requiere registrar la merma de lotes viejos.');
  }
  const lotWaste=p.match(/^\/api\/inventory\/lots\/([0-9a-f-]{36})\/waste$/);
  if(lotWaste){
   if(!allow(actor,'admin'))return blocked();
   const lot=lotWaste[1];
   if(r.method==='GET')return data((await sql(`SELECT w.id,w.quantity,w.cost,w.reason,w.note,w.created,e.label AS employee
    FROM inventory_waste w JOIN employees e ON e.id=w.created_by WHERE w.lot_id=? ORDER BY w.created DESC,w.id DESC LIMIT 25`,lot).all()).results);
   const d=await body(r),qty=d?.quantity,reason=d?.reason,note=parse(d?.note,160);
   if(!requested(d)||!Number.isInteger(qty)||qty<1||qty>1e8||!['vencido','danado','derrame','otro'].includes(reason)||!safe(note,160)||note.length<5)return invalid();
   const result=await sql(`INSERT OR IGNORE INTO inventory_waste(id,lot_id,quantity,cost,reason,note,created,created_by)
    SELECT ?,l.id,?,(l.cost*(l.quantity-l.remaining+CAST(? AS INTEGER)))/l.quantity-(l.cost*(l.quantity-l.remaining))/l.quantity,?,?,?,?
    FROM inventory_lots l WHERE l.id=? AND l.remaining>=?
    AND (?<>'vencido' OR l.expires<?)
    AND (l.expires<? OR ?<=COALESCE((
     SELECT SUM(other.remaining) FROM inventory_lots other WHERE other.ingredient_id=l.ingredient_id AND other.remaining>0 AND other.expires>=?
    ),0)-COALESCE((
     SELECT SUM(r.quantity) FROM orders o JOIN inventory_reserved r ON r.order_id=o.id AND r.ingredient_id=l.ingredient_id
     WHERE o.shift=(SELECT id FROM shifts WHERE closed IS NULL) AND o.status='pendiente'
    ),0))`,d.op,qty,qty,reason,note,now,actor.id,lot,qty,reason,now,now,qty,now).run();
   if(changes(result))return data({id:d.op},201);
   const replay=await sql('SELECT id FROM inventory_waste WHERE id=? AND lot_id=? AND quantity=? AND reason=? AND note=? AND created_by=?',
    d.op,lot,qty,reason,note,actor.id).first();
   return replay?data({id:d.op}):bad(409,'Revisá la cantidad y el motivo. La merma no puede descontar insumos reservados a pedidos.');
  }
  const productRecipe=p.match(/^\/api\/recipes\/([a-z0-9-]{1,36})$/);
  if(productRecipe){
   if(!allow(actor,'admin'))return blocked();
   const product=productRecipe[1],readRecipe=()=>sql('SELECT ingredient_id,quantity FROM recipes WHERE product_id=? ORDER BY ingredient_id',product).all();
   if(r.method==='GET'){
    const [ingredients,recipe]=await db.batch([sql('SELECT id,label,unit FROM ingredients ORDER BY label LIMIT 120'),sql('SELECT ingredient_id,quantity FROM recipes WHERE product_id=? ORDER BY ingredient_id',product)]);
    const rows=recipe.results;return data({ingredients:ingredients.results,recipe:rows,revision:JSON.stringify(rows)});
   }
   const d=await body(r),rows=d?.recipe;
   if(!Array.isArray(rows)||rows.length>16||typeof d.revision!=='string'||d.revision.length>1500)return invalid();
   const seen=new Set(),entries=[];
   for(const line of rows){
    if(typeof line?.ingredient_id!=='string'||!id.test(line.ingredient_id)||seen.has(line.ingredient_id)||
     !Number.isInteger(line.quantity)||line.quantity<1||line.quantity>1e6)return invalid();
    seen.add(line.ingredient_id);entries.push({ingredient_id:line.ingredient_id,quantity:line.quantity});
   }
   // Compare and update recipe with one guarded statement; the trigger replaces the component set atomically.
   const full=JSON.stringify(entries.sort((a,b)=>a.ingredient_id.localeCompare(b.ingredient_id)));
   const current=JSON.stringify((await readRecipe()).results);
   if(current!==d.revision)return collide();
   const results=await db.batch([
    sql(`INSERT INTO recipe_edits(product_id,expected,next,editor,edited)
     SELECT id,?,?,?,? FROM products WHERE id=? AND active=1`,current,full,actor.id,now,product)
   ]);
   return changes(results[0])?data({ok:true}):collide();
  }
  if(p==='/api/catalog'){
   if(!allow(actor,'admin','caja'))return blocked();
   if(r.method==='GET')return data((await sql('SELECT id,label,price,active FROM products WHERE active=1 ORDER BY label LIMIT 250').all()).results);
   if(!allow(actor,'admin'))return blocked();
   const d=await body(r),key=d?.id,label=parse(d?.label,90),price=d?.price;
   if(typeof key!=='string'||!tag.test(key)||!safe(label,90)||!cents(price)||price<1||price>100000000)return invalid();
   const result=await db.batch([
    sql('INSERT INTO products(id,label,price) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM products)<250 OR EXISTS(SELECT 1 FROM products WHERE id=?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,price=excluded.price',key,label,price,key),
    sql("INSERT INTO audit(at,actor,kind,subject) SELECT ?,?,'producto.guardado',id FROM products WHERE id=?",now,actor.id,key)
   ]);
   return changes(result[0])?data({ok:true}):collide();
  }
  if(p==='/api/shift'){
   if(!allow(actor,'admin','caja'))return blocked();
   if(r.method==='GET')return data(await sql(aggregate+'SELECT * FROM till').first());
   const d=await body(r);if(!requested(d)||!cents(d.opening))return invalid();
   const v=await sql('INSERT OR IGNORE INTO shifts(id,opened,opened_by,opening) VALUES(?,?,?,?)',d.op,now,actor.id,d.opening).run();
   return changes(v)?data({id:d.op},201):collide();
  }
  if(p==='/api/shift/expenses'){
   if(!allow(actor,'admin','caja'))return blocked();
   if(r.method==='GET')return data((await sql(`SELECT e.id,e.amount,e.category,e.note,e.created,u.label AS employee
    FROM shift_expenses e JOIN employees u ON u.id=e.employee WHERE e.shift_id=(SELECT id FROM shifts WHERE closed IS NULL) ORDER BY e.created DESC,e.id LIMIT 100`).all()).results);
   const d=await body(r),note=parse(d?.note,160);
   if(!requested(d)||typeof d.shift!=='string'||!id.test(d.shift)||!cents(d.amount)||d.amount<1||!['compra','pago','otro'].includes(d.category)||!safe(note,160))return invalid();
   const result=await sql(aggregate+`INSERT OR IGNORE INTO shift_expenses(id,shift_id,employee,created,amount,category,note)
    SELECT ?,id,?,?,?,?,? FROM till WHERE id=? AND expected>=?`,d.op,actor.id,now,d.amount,d.category,note,d.shift,d.amount).run();
   return changes(result)?data({id:d.op},201):collide();
  }
  if(p==='/api/shift/close'&&r.method==='POST'){
   if(!allow(actor,'admin','caja'))return blocked();
   const d=await body(r),count=countBills(d);
   if(typeof d?.shift!=='string'||!id.test(d.shift)||!count||!cents(d.expected)||!Number.isSafeInteger(d.revision)||d.revision<0)return invalid();
   const result=await sql(aggregate+`UPDATE shifts SET closed=?,closed_by=?,counted=?,expected=?,
    closed_cash=(SELECT cash FROM till),closed_card=(SELECT card FROM till),
    closed_transfer=(SELECT transfer FROM till),closed_expenses=(SELECT expenses FROM till),count_detail=?
    WHERE id=(SELECT id FROM till WHERE id=? AND expected=? AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM orders WHERE shift=shifts.id AND status NOT IN ('cobrado','cancelado'))`,now,actor.id,count.total,d.expected,count.detail,d.shift,d.expected,d.revision).run();
   return changes(result)?data({ok:true,id:d.shift},200):collide();
  }
  // Kitchen history never reads costs, payment methods, or customer details.
  // Reuse the shift/status/date index and fetch each finished status separately
  // so LIMIT can stop the scans before combining the two short result sets.
  const historyShifts='SELECT id,opened,closed FROM shifts ORDER BY rowid DESC LIMIT 7';
  if(p==='/api/kitchen/history'&&r.method==='GET'){
   if(!allow(actor,'admin','cocina'))return blocked();
   const selected=u.searchParams.get('shift'),after=u.searchParams.get('after');
   const cursor=after?.match(/^([0-9]{1,12}):([0-9]{1,15})$/);
   if((selected!==null&&!id.test(selected))||(after!==null&&(!selected||!cursor)))return invalid();
   const shifts=(await sql(historyShifts).all()).results;
   const shift=selected?shifts.find(s=>s.id===selected):shifts[0];
   if(selected&&!shift)return bad(404,'Ese turno ya no aparece en el historial reciente.');
   if(!shift)return data({shifts,shift:null,orders:[],next:null});
   const found=await db.batch(['cobrado','cancelado'].map(status=>sql(
    'SELECT rowid,id,destination,status,created FROM orders WHERE shift=? AND status=?'+
    (cursor?' AND created<=? AND (created<? OR (created=? AND rowid>?))':'')+
    ' ORDER BY created DESC,rowid ASC LIMIT 21',shift.id,status,...(cursor?[Number(cursor[1]),Number(cursor[1]),Number(cursor[1]),Number(cursor[2])]:[]))));
   const rows=found.flatMap(x=>x.results).sort((a,b)=>b.created-a.created||a.rowid-b.rowid);
   const orders=rows.slice(0,20),last=orders.at(-1);
   return data({shifts,shift:shift.id,orders:orders.map(({rowid,...rest})=>rest),next:rows.length>20?last.created+':'+last.rowid:null});
  }
  const historyOrder=p.match(/^\/api\/kitchen\/history\/([0-9a-f-]{36})$/);
  if(historyOrder&&r.method==='GET'){
   if(!allow(actor,'admin','cocina'))return blocked();
   const rows=(await sql(`SELECT o.id,o.destination,o.status,o.created,o.changed,i.label,i.qty
    FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=?
    AND o.shift IN (SELECT id FROM (${historyShifts})) AND o.status IN ('cobrado','cancelado')
    ORDER BY i.position`,historyOrder[1]).all()).results;
   if(!rows.length)return bad(404,'Pedido no encontrado en el historial reciente.');
   const {id:orderId,destination,status,created,changed}=rows[0];
   return data({id:orderId,destination,status,created,changed,lines:rows.map(({label,qty})=>({label,qty}))});
  }
  if(p==='/api/orders'){
   if(r.method==='GET'){
    // Return one bounded list and one batched line join; no price fields in kitchen responses.
    const kitchen=actor.role==='cocina';
    const headerFields=kitchen?'id,destination,status,created,changed':
     'id,destination,status,created,total,total-COALESCE((SELECT SUM(p.amount) FROM order_payments p WHERE p.order_id=orders.id),0) AS remaining';
    const lineFields=kitchen?'i.order_id,i.label,i.qty':'i.order_id,i.label,i.qty,i.unit';
    const live=`SELECT ${headerFields} FROM orders WHERE shift=(SELECT id FROM shifts WHERE closed IS NULL)
     AND status IN ('pendiente','preparando','listo') ORDER BY created DESC,id LIMIT 150`;
    const [headers,lines]=await db.batch([sql(live),
      sql('SELECT '+lineFields+' FROM order_items i JOIN ('+live+') o ON i.order_id=o.id ORDER BY i.order_id,i.position')]);
    const groups=new Map();
    for(const {order_id,...item} of lines.results){if(!groups.has(order_id))groups.set(order_id,[]);groups.get(order_id).push(item);}
    return data(headers.results.map(o=>({...o,lines:groups.get(o.id)||[]})));
   }
   if(!allow(actor,'admin','caja'))return blocked();
   const d=await body(r),table=d?.table??null,confirmed=d?.acceptReserved===true,dest=parse(d?.destination,60),lines=cartLines(d?.lines);
   if(!requested(d)||!lines||!(table===null?safe(dest,60):typeof table==='string'&&id.test(table)&&!dest)||!cents(d.expected)||d.expected<=0)return invalid();
   const payload=JSON.stringify(lines),request=await hash(JSON.stringify([table===null?dest:(confirmed?['mesa',table,true]:['mesa',table]),d.expected,lines])),nonce=crypto.randomUUID();
   const [entry,details,link]=await db.batch([
    sql(pricedCart+`INSERT OR IGNORE INTO orders(id,shift,created,created_by,total,request_hash,write_nonce,destination,status,changed_by,changed)
     SELECT ?,s.id,?,?,?, ?,?,${table?"(SELECT label||' · '||salon FROM restaurant_tables WHERE id=? AND active=1)":'?'},'pendiente',?,? FROM shifts s
     WHERE s.closed IS NULL ${table?'AND EXISTS(SELECT 1 FROM restaurant_tables WHERE id=? AND active=1)':''} AND (SELECT COUNT(*) FROM basket)=?
      AND (SELECT SUM(price*qty) FROM basket)=?
      ${table&&!confirmed?"AND NOT EXISTS (SELECT 1 FROM table_reservations WHERE table_id=? AND state='pending' AND starts>? AND starts<=? AND ends>?)":''}
      AND (SELECT COUNT(*) FROM orders WHERE shift=s.id AND status IN ('pendiente','preparando','listo'))<150`,
     payload,d.op,now,actor.id,d.expected,request,nonce,table||dest,actor.id,now,...(table?[table]:[]),lines.length,d.expected,...(table&&!confirmed?[table,now-28800,now,now]:[])),
    sql(pricedCart+`INSERT INTO order_items(order_id,position,product_id,label,unit,qty)
     SELECT o.id,b.position,b.id,b.label,b.price,b.qty FROM basket b JOIN orders o ON o.id=? AND o.write_nonce=? RETURNING position`,payload,d.op,nonce),
    ...(table?[sql('INSERT INTO order_tables(order_id,table_id) SELECT id,? FROM orders WHERE id=? AND write_nonce=?',table,d.op,nonce)]:[])
   ]);
   if(changes(entry)){
    if(details.results.length!==lines.length||(table&&changes(link)!==1))throw Error('order detail invariant');
    return data({id:d.op},201);
   }
   const replay=await sql('SELECT id FROM orders WHERE id=? AND created_by=? AND request_hash=?',d.op,actor.id,request).first();
   if(replay)return data({id:d.op,replayed:true});
   return bad(409,'Cambió el menú, el precio, la mesa o el turno. Revisá el pedido y si la mesa quedó reservada.');
  }
  const action=p.match(/^\/api\/orders\/([0-9a-f-]{36})\/(prepare|ready|pay|cancel)$/);
  if(action&&r.method==='POST'){
   const [,order,step]=action;
   if(step==='pay'){
    if(!allow(actor,'admin','caja'))return blocked();
    const d=await body(r),parts=payment(d);if(!requested(d)||!parts)return invalid();
    const quoted=d.balance!==undefined;
    if(quoted&&(!cents(d.balance)||d.balance<d.amount))return invalid();
    let result;
    if(quoted&&partialEnabled){
     const limitParts=d.balance===d.amount?100:99;
     result=await sql(`INSERT OR IGNORE INTO order_payments(id,order_id,shift_id,cashier,created,amount,method,cash_amount,card_amount,transfer_amount,balance_before,balance_after)
      SELECT ?,o.id,o.shift,?,?,?,?,?,?,?,?,? FROM orders o JOIN shifts s ON s.id=o.shift
      WHERE o.id=? AND o.status='listo' AND s.closed IS NULL AND NOT EXISTS(SELECT 1 FROM receipts WHERE id=? OR order_id=o.id)
      AND ?=o.total-COALESCE((SELECT SUM(p.amount) FROM order_payments p WHERE p.order_id=o.id),0)
      AND (SELECT COUNT(*) FROM order_payments p WHERE p.order_id=o.id)<?`,
      d.op,actor.id,now,d.amount,d.method,...parts,d.balance,d.balance-d.amount,order,d.op,d.balance,limitParts).run();
    }else if(!quoted){
     // Compatibility: existing full-payment clients may not finalize a partial ledger.
     result=await sql(`INSERT OR IGNORE INTO receipts(id,order_id,shift_id,cashier,created,amount,method,cash_amount,card_amount,transfer_amount)
      SELECT ?,o.id,o.shift,?,?,o.total,?,?,?,? FROM orders o JOIN shifts s ON s.id=o.shift
      WHERE o.id=? AND o.status='listo' AND o.total=? AND s.closed IS NULL AND NOT EXISTS(SELECT 1 FROM order_payments WHERE id=? OR order_id=o.id)`,
      d.op,actor.id,now,d.method,...parts,order,d.amount,d.op).run();
    }
    if(result&&changes(result))return data({receipt:d.op,remaining:quoted?d.balance-d.amount:0},201);
    const hit=await sql(`SELECT id,${quoted?'balance_after':'0 AS balance_after'} FROM ${quoted?'order_payments':'receipts'}
     WHERE id=? AND order_id=? AND cashier=? AND amount=? AND method=? AND cash_amount=? AND card_amount=? AND transfer_amount=?
     ${quoted?'AND balance_before=?':''}`,
     d.op,order,actor.id,d.amount,d.method,...parts,...(quoted?[d.balance]:[])).first();
    if(hit)return data({receipt:hit.id,remaining:hit.balance_after,replayed:true});
    if(quoted&&!partialEnabled)return bad(503,'Los pagos por partes están pausados. Revisá el saldo y los comprobantes; no vuelvas a cobrar este pago.');
    return bad(409,'Cambió el saldo o el turno. Actualizá el pedido y revisá los comprobantes antes de volver a registrar el pago.');
   }
   if(step==='cancel'){
    if(!allow(actor,'admin','caja'))return blocked();
    const result=await sql("UPDATE orders SET status='cancelado',changed_by=?,changed=? WHERE id=? AND status='pendiente' AND shift=(SELECT id FROM shifts WHERE closed IS NULL)",actor.id,now,order).run();
    return changes(result)?data({ok:true}):collide();
   }
   if(!allow(actor,'admin','cocina'))return blocked();
   const before=step==='prepare'?'pendiente':'preparando',after=step==='prepare'?'preparando':'listo';
   const result=await sql('UPDATE orders SET status=?,changed_by=?,changed=? WHERE id=? AND status=? AND shift=(SELECT id FROM shifts WHERE closed IS NULL)',after,actor.id,now,order,before).run();
   return changes(result)?data({ok:true}):collide();
  }
  if((p==='/api/report'||p==='/api/shift/history')&&r.method==='GET'){
   if(p==='/api/report'?!allow(actor,'admin'):!allow(actor,'admin','caja'))return blocked();
   const shifts=(await sql("SELECT id,opened,opening,closed,counted,expected,closed_cash,closed_card,closed_transfer,closed_expenses,count_detail FROM shifts WHERE (?='admin' OR closed_by=?) ORDER BY opened DESC LIMIT 30",actor.role,actor.id).all()).results;
   const admin=actor.role==='admin',fields='id,order_id,amount,method,created,cash_amount,card_amount,transfer_amount';
   const receiptQuery=(table,balance)=>'SELECT '+fields+','+balance+' FROM '+table+(admin?'':' WHERE cashier=?')+' ORDER BY created DESC,id DESC LIMIT 60';
   const receipts=(await sql(`SELECT * FROM (${receiptQuery('receipts','0 AS balance_after')}) UNION ALL
    SELECT * FROM (${receiptQuery('order_payments','balance_after')}) ORDER BY created DESC,id DESC LIMIT 60`,...(admin?[]:[actor.id,actor.id])).all()).results;
   return data({shifts,receipts});
  }
  return bad(404,'Operación no disponible.');
 }catch(error){
  const detail=String(error?.message||'');
  if(detail.includes('DL_STOCK_RESERVA'))return bad(409,'No hay insumos vigentes suficientes para reservar el pedido.');
  if(detail.includes('DL_STOCK_VENCIDO'))return bad(409,'No hay insumos vigentes suficientes para preparar. Pedí a Administración revisar el inventario.');
  if(detail.includes('DL_RECIPE_REVISION'))return collide();
  if(detail.includes('DL_RECIPE_INGREDIENT'))return bad(422,'Uno de los ingredientes de la receta ya no está disponible.');
  return bad(503,'Servicio no disponible. No vuelvas a cobrar sin revisar el estado del pedido.');
 }
 }};
}
