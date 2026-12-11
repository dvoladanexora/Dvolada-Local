import { backupState } from './backup-shape.mjs';

const LIMIT=6*1024*1024,KEEP=15, uidPattern=/^[a-f\d]{32}$/, keyPattern=/^[a-f\d]{64}$/, scopePattern=/^[a-z0-9-]{3,64}$/;
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const toHex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const fromHex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const sha=async b=>toHex(await crypto.subtle.digest('SHA-256',b));
const finish=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{
 'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
 'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"
}});
const reject=(status,error)=>finish({error},status);
const conflict=()=>reject(409,'Ya existe una copia más reciente. No se cambió el respaldo.');
export const hasBackups=e=>!!e.BACKUP_BUCKET&&!!e.BACKUP_LIMIT&&scopePattern.test(e.BACKUP_INSTALLATION||'')&&keyPattern.test(e.BACKUP_KEY_HEX||'');
const manifestValid=m=>m?.v===1&&(m.head===null||uidPattern.test(m.head))&&Array.isArray(m.items)&&m.items.length<=KEEP&&
 m.items.every(i=>uidPattern.test(i.id)&&keyPattern.test(i.sha)&&Number.isFinite(i.created)&&['auto','safety'].includes(i.kind))&&
 (!m.head||m.items.some(i=>i.id===m.head&&i.kind==='auto'));
async function manifest(bucket,prefix){
 const o=await bucket.get(prefix+'manifest');
 if(!o)return {etag:null,data:{v:1,head:null,items:[]}};
 if(o.size>65536)throw Error('manifest');
 const data=await o.json();if(!manifestValid(data))throw Error('manifest');
 return {etag:o.etag,data};
}
async function readSave(r){
 const len=r.headers.get('content-length');
 if(len&&(!/^\d+$/.test(len)||Number(len)>LIMIT))return {error:413};
 if((r.headers.get('content-type')||'').split(';')[0].trim()!=='application/json'||!r.body)return {error:415};
 const reader=r.body.getReader(),parts=[];let size=0;
 for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>LIMIT){await reader.cancel();return {error:413};}parts.push(value);}
 const body=new Uint8Array(size);let pos=0;
 for(const part of parts){body.set(part,pos);pos+=part.length;}
 let d;try{d=JSON.parse(dec.decode(body));if(!backupState(d))return {error:422};}catch{return {error:422};}
 return {body,hash:await sha(body)};
}
const alg=(prefix,id,iv)=>({name:'AES-GCM',iv,additionalData:enc.encode(prefix+id),tagLength:128});
const getKey=e=>crypto.subtle.importKey('raw',fromHex(e.BACKUP_KEY_HEX),'AES-GCM',false,['encrypt','decrypt']);
async function saveVersion(e,prefix,prior,payload,kind){
 const bucket=e.BACKUP_BUCKET,id=toHex(crypto.getRandomValues(new Uint8Array(16))),iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt(alg(prefix,id,iv),await getKey(e),payload.body));
 const object=new Uint8Array(13+cipher.length);object[0]=1;object.set(iv,1);object.set(cipher,13);
 const stored=await bucket.put(prefix+id,object,{onlyIf:{etagDoesNotMatch:'*'}});
 if(!stored)throw Error('identifier');
 const entry={id,sha:payload.hash,created:Date.now(),kind};
 const head=kind==='auto'?id:prior.data.head;
 const versions=[entry,...prior.data.items];
 const items=versions.slice(0,KEEP);
 if(head&&!items.some(i=>i.id===head))items[KEEP-1]=versions.find(i=>i.id===head);
 const next={v:1,head,items};
 // If a write fails ambiguously, leave the encrypted object. Never delete a potential committed version.
 const written=await bucket.put(prefix+'manifest',JSON.stringify(next),{onlyIf:prior.etag?{etagMatches:prior.etag}:{etagDoesNotMatch:'*'}});
 if(!written){try{await bucket.delete(prefix+id);}catch{}return null;}
 const expired=versions.filter(i=>!items.some(j=>j.id===i.id)).map(i=>prefix+i.id);
 if(expired.length)try{await bucket.delete(expired);}catch{}
 return next;
}
async function recover(e,prefix,item){
 const saved=await e.BACKUP_BUCKET.get(prefix+item.id);
 if(!saved||saved.size>LIMIT+29||saved.size<30)throw Error('version unavailable');
 const b=new Uint8Array(await saved.arrayBuffer());
 if(b[0]!==1)throw Error('version format');
 const data=await crypto.subtle.decrypt(alg(prefix,item.id,b.slice(1,13)),await getKey(e),b.slice(13));
 if(await sha(data)!==item.sha)throw Error('version integrity');
 const decoded=JSON.parse(dec.decode(data));if(!backupState(decoded))throw Error('version format');
 return decoded;
}
export async function backupFetch(r,e){
 if(!hasBackups(e))return reject(503,'Respaldos no habilitados en esta instalación.');
 const u=new URL(r.url),path=u.pathname,prefix='local-backups/v1/'+e.BACKUP_INSTALLATION+'/';
 const restore=path.match(/^\/respaldos\/restaurar\/([a-f\d]{32})$/);
 if(r.method==='GET'&&path==='/respaldos'){
  const m=await manifest(e.BACKUP_BUCKET,prefix);
  return finish(m.data);
 }
 if(r.method!=='POST'||(!restore&&path!=='/respaldos'))return reject(405,'Operación no disponible.');
 if(r.headers.get('Origin')!==u.origin)return reject(403,'Origen no permitido.');
 const rate=await e.BACKUP_LIMIT.limit({key:prefix});
 if(!rate.success)return reject(429,'Demasiados intentos. Esperá antes de reintentar.');
 const base=r.headers.get('X-Backup-Base');
 if(base!=='none'&&!uidPattern.test(base||''))return reject(400,'Falta comprobar la versión del respaldo.');
 const payload=await readSave(r);
 if(payload.error)return reject(payload.error,'Los datos no se pueden respaldar con este formato o tamaño.');
 const prior=await manifest(e.BACKUP_BUCKET,prefix);
 const current=prior.data.items.find(i=>i.id===prior.data.head);
 if(!restore&&current?.sha===payload.hash)return finish({head:prior.data.head,created:current.created,unchanged:true});
 if((prior.data.head||'none')!==base)return conflict();
 if(restore){
  const version=prior.data.items.find(i=>i.id===restore[1]);
  if(!version)return reject(404,'Esta versión ya no está disponible.');
  const recovered=await recover(e,prefix,version);
  // An independent, retained safety version protects any local changes being replaced.
  if(payload.hash!==version.sha&&!prior.data.items.some(i=>i.sha===payload.hash&&i.kind==='safety')){
   if(!await saveVersion(e,prefix,prior,payload,'safety'))return conflict();
  }
  return finish({head:prior.data.head,data:recovered,id:version.id});
 }
 const next=await saveVersion(e,prefix,prior,payload,'auto');
 return next?finish({head:next.head,created:next.items[0].created}):conflict();
}
