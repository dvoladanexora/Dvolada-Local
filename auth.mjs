import { APP, LOGIN } from './assets.generated.mjs';
import { backupFetch, hasBackups } from './backups.mjs';
const USER='ADMINNEX', NAME='__Host-dvolada-session', AGE=28800, enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16));
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const token=req=>{const a=(req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(NAME+'='));const v=a.length===1?a[0].slice(NAME.length+1):'';return /^[0-9a-f]{64}$/.test(v)?v:null;};
const cookie=(v,age=AGE)=>NAME+'='+v+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict';
const security={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; frame-src 'self'; base-uri 'none'; object-src 'none'"};
const response=(b,s=200,h={})=>new Response(b,{status:s,headers:{...security,...h}});
const page=(r,b,s,h={})=>response(r.method==='HEAD'?null:b,s,{'Content-Type':'text/html; charset=utf-8',...h});
const login=(r,s=200,msg='',h={})=>page(r,LOGIN.replace('%%LOGIN_ERROR%%',msg),s,h);
const unavailable=r=>login(r,503,'El acceso está temporalmente indisponible. Volvé a intentar.');
async function formBody(r){
 if(!(r.headers.get('Content-Type')||'').startsWith('application/x-www-form-urlencoded')||!r.body)return null;
 const read=r.body.getReader(),d=new TextDecoder();let body='',n=0;
 while(true){const x=await read.read();if(x.done)break;n+=x.value.length;if(n>4096){await read.cancel();return null;}body+=d.decode(x.value,{stream:true});}
 return new URLSearchParams(body+d.decode());
}
// This verifier is only for bootstrap credentials generated from 24 random bytes.
async function verify(pass,salt,hash){
 const a=bytes(await digest(salt+':'+pass)),b=bytes(hash);
 let diff=a.length^b.length;for(let i=0;i<a.length;i++)diff|=a[i]^(b[i]??0);return diff===0;
}
export default {async fetch(r,e){
 const u=new URL(r.url),p=u.pathname,backup=p==='/respaldos'||/^\/respaldos\/restaurar\/[a-f\d]{32}$/.test(p);
 if(p==='/favicon.ico'&&['GET','HEAD'].includes(r.method))return response(null,204);
 if(!backup&&!['/','/index.html','/acceso/iniciar','/acceso/salir','/acceso/estado'].includes(p))return response('No encontrado',404);
 const verifier=e.ADMIN_VERIFIER;
 if(typeof verifier!=='string'||!/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(verifier)||!e.DEMO_AUTH||!e.LOGIN_LIMIT)return unavailable(r);
 const [salt,hash]=verifier.split(':'),db=e.DEMO_AUTH,now=Math.floor(Date.now()/1000);
 try{
  if(p==='/acceso/iniciar'||p==='/acceso/salir'){
   if(r.method!=='POST')return response('Método no permitido',405,{'Allow':'POST'});
   if(r.headers.get('Origin')!==u.origin)return response('Origen no permitido',403);
   if(p==='/acceso/salir'){
    const t=token(r);if(t)await db.prepare('DELETE FROM demo_sessions WHERE token_hash=?').bind(await digest(t)).run();
    return response(null,303,{'Location':'/','Set-Cookie':cookie('',0)});
   }
   const rate=await e.LOGIN_LIMIT.limit({key:'dvolada-login:'+ (r.headers.get('CF-Connecting-IP')||'local')});
   if(!rate.success)return login(r,429,'Demasiados intentos. Esperá un minuto.',{'Retry-After':'60'});
   const form=await formBody(r),user=form?.get('usuario'),pass=form?.get('password');
   if(!user||!pass||user.length>64||pass.length>256||form.getAll('usuario').length!==1||form.getAll('password').length!==1)return login(r,400,'Completá el usuario y la contraseña.');
   if(!(await verify(pass,salt,hash))||user.trim().toUpperCase()!==USER)return login(r,401,'Usuario o contraseña incorrectos.');
   const t=hex(crypto.getRandomValues(new Uint8Array(32))),old=token(r);
   const q=[db.prepare('DELETE FROM demo_sessions WHERE expires_at<=?').bind(now)];
   if(old)q.push(db.prepare('DELETE FROM demo_sessions WHERE token_hash=?').bind(await digest(old)));
   q.push(db.prepare('INSERT INTO demo_sessions(token_hash,account,credential_version,expires_at) VALUES(?,?,?,?)').bind(await digest(t),USER,salt,now+AGE));
   await db.batch(q);
   return response(null,303,{'Location':'/','Set-Cookie':cookie(t)});
  }
  if(!backup&&r.method!=='GET'&&r.method!=='HEAD')return response('Método no permitido',405,{'Allow':'GET, HEAD'});
  const t=token(r);
  const session=t&&await db.prepare('SELECT account FROM demo_sessions WHERE token_hash=? AND account=? AND credential_version=? AND expires_at>?').bind(await digest(t),USER,salt,now).first();
  if(backup){
   if(!session)return response(null,401);
   try{return await backupFetch(r,e);}catch{return response(null,503);}
  }
  if(p==='/acceso/estado')return response(null,session?204:401);
  return session?page(r,APP.replace('<!--DVOLADA_BACKUP_ENABLED-->','<meta name="dvolada-backups" content="'+(hasBackups(e)?'on':'off')+'">'),200,{'X-Dvolada-Demo':'acceso-1'}):login(r);
 }catch{return unavailable(r);}
}};
