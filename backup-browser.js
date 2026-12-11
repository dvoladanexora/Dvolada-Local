(()=>{
 'use strict';
 if(document.querySelector('meta[name="dvolada-backups"]')?.content!=='on')return;
 const STORE='dvolada-local-demo-v1',CURSOR='dvolada-backup-cursor-v1',RESTORED='dvolada-backup-restored-v1';
 const ids=/^[a-f\d]{32}$/, encoder=new TextEncoder(), dateFormat=new Intl.DateTimeFormat('es-HN',{dateStyle:'short',timeStyle:'short',timeZone:'America/Tegucigalpa'});
 let busy=false,blocked=false,failed=false,lastTry=0,manifest=null,rawSeen=null,hashSeen='',dirtyAt=0;
 const btn=document.createElement('button');btn.type='button';btn.className='btn btn-subtle';btn.textContent='💾';btn.setAttribute('aria-label','Respaldos');
 document.querySelector('.top-actions')?.prepend(btn);
 const header=document.querySelector('.topbar');
 header?.classList.add('dl-backup-header');
 const style=document.createElement('style');
 style.textContent='@media(max-width:600px){.topbar.dl-backup-header{display:grid;grid-template-columns:max-content minmax(0,1fr);height:auto;min-height:72px;padding-block:8px}.dl-backup-header .top-actions{grid-column:1/-1;justify-content:flex-end;flex-wrap:wrap}}';
 document.head.append(style);
 const dlg=document.createElement('dialog');
 dlg.style.cssText='background:#131e32;color:#fff;border:1px solid #667690;border-radius:16px;max-width:min(92vw,550px);max-height:80vh;overflow:auto;padding:20px';
 dlg.innerHTML='<h2 id="backup-title">Respaldos del negocio</h2><p>Las copias protegen los datos guardados; no sincronizan caja entre equipos. No cierres la app hasta confirmar el respaldo.</p><p role="status" aria-live="polite" data-backup-status></p><div class="stack"><button type="button" class="btn btn-primary" data-backup-now>Crear copia y activar respaldo automático</button><label>Versiones disponibles<select class="input" data-backup-list></select></label><button type="button" class="btn btn-subtle" data-backup-restore>Restaurar versión seleccionada</button><button type="button" class="btn btn-subtle" data-backup-close>Cerrar</button></div>';
 dlg.setAttribute('aria-labelledby','backup-title');document.body.append(dlg);
 const status=dlg.querySelector('[data-backup-status]'), list=dlg.querySelector('[data-backup-list]'), restoreBtn=dlg.querySelector('[data-backup-restore]'), saveBtn=dlg.querySelector('[data-backup-now]');
 const note=s=>{status.textContent=s;};
 const date=n=>dateFormat.format(new Date(n));
 const cursor=()=>{try{return JSON.parse(localStorage.getItem(CURSOR)||'null');}catch{return null;}};
 const hash=async raw=>{
  if(raw===rawSeen&&hashSeen)return hashSeen;
  const h=await crypto.subtle.digest('SHA-256',encoder.encode(raw));
  hashSeen=Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('');rawSeen=raw;return hashSeen;
 };
 function redraw(){
  const current=cursor();
  saveBtn.textContent=current?'Crear copia ahora':'Crear copia y activar respaldo automático';
  saveBtn.disabled=busy;
  const sel=list.value;
  list.replaceChildren(...(manifest?.items||[]).map(i=>{
   const o=document.createElement('option');o.value=i.id;
   o.textContent=date(i.created)+(i.kind==='safety'?' · Antes de restaurar':i.id===manifest.head?' · Más reciente':'');return o;
  }));
  if([...list.options].some(o=>o.value===sel))list.value=sel;
  restoreBtn.disabled=busy||!list.value;
  if(failed)btn.setAttribute('aria-label','Respaldos · revisar');
  btn.title=current?.created?'Última copia principal: '+date(current.created):'Configurar respaldos del negocio';
 }
 const request=async(path,raw,base)=>{
  const signal=AbortSignal.timeout(22000);
  const r=await fetch(path,{signal,cache:'no-store',credentials:'same-origin',...(raw===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Backup-Base':base||'none'},body:raw})});
  if(r.status===401){blocked=true;throw Error('Tu sesión terminó. Ingresá de nuevo para continuar.');}
  if(r.status===409){blocked=true;throw Error('Otro equipo guardó una copia más reciente. No se reemplazó. Revisá las versiones antes de continuar.');}
  if(r.status===413)throw Error('Los datos superan el tamaño máximo del respaldo.');
  if(!r.ok)throw Error('No se completó el respaldo. Los datos guardados en este equipo siguen disponibles.');
  return r.json();
 };
 async function refresh(){
  const value=await request('/respaldos');
  if(value?.v!==1||!Array.isArray(value.items))throw Error('No se pudieron leer las versiones.');
  manifest=value;redraw();
 }
 async function exclusive(action){
  if(busy)return;
  if(!navigator.locks?.request){note('Usá un navegador compatible con bloqueo de operaciones.');return;}
  busy=true;redraw();
  try{await navigator.locks.request(STORE+':backup',action);}
  catch(e){failed=true;note(e.message||'No se pudo completar la operación.');}
  finally{busy=false;redraw();}
 }
 async function save(manual){
  if(busy||navigator.onLine===false){if(manual)note('Sin conexión. Intentá cuando vuelva internet.');return;}
  const raw=localStorage.getItem(STORE);
  if(!raw){if(manual)note('No hay datos guardados en este navegador.');return;}
  if(!manual&&(blocked||!cursor()||lastTry&&Date.now()-lastTry<60000))return;
  if(!manual&&raw!==rawSeen){dirtyAt ||= Date.now();if(Date.now()-dirtyAt<60000)return;}
  await exclusive(async()=>{
   const raw=localStorage.getItem(STORE);if(!raw)return;
   const base=cursor(),digest=await hash(raw);
   if(!manual&&(!base||base.digest===digest)){dirtyAt=0;return;}
   lastTry=Date.now();
   const result=await request('/respaldos',raw,base?.head);
   if(!ids.test(result.head||'')||!Number.isFinite(result.created))throw Error('No se confirmó la copia.');
   localStorage.setItem(CURSOR,JSON.stringify({head:result.head,created:result.created,digest}));
   dirtyAt=0;blocked=false;failed=false;btn.setAttribute('aria-label','Respaldos');note('Respaldo confirmado: '+date(result.created)+'.');
   if(dlg.open)try{await refresh();}catch{}
  });
 }
 btn.addEventListener('click',()=>{
  if(!dlg.open)dlg.showModal();
  note(cursor()?'Respaldo automático activo mientras la app está abierta.':'Activá el respaldo en el equipo de caja o restaurá una versión existente.');
  void exclusive(refresh);
 });
 dlg.querySelector('[data-backup-close]').addEventListener('click',()=>dlg.close());
 saveBtn.addEventListener('click',()=>void save(true).catch(()=>note('No se pudo leer el almacenamiento de este equipo.')));
 restoreBtn.addEventListener('click',()=>{
  const selected=list.value,base=manifest?.head;
  if(!ids.test(selected)||!ids.test(base||'')||
   !confirm('Se reemplazarán los datos de este navegador. Antes se guardará una copia cifrada de los datos actuales. Cerrá otras pestañas de caja antes de continuar. ¿Restaurar?'))return;
  void exclusive(async()=>{
   const raw=localStorage.getItem(STORE);
   if(!raw)throw Error('El navegador no tiene un estado guardado que se pueda proteger.');
   const result=await request('/respaldos/restaurar/'+selected,raw,base);
   if(result.id!==selected||!ids.test(result.head||'')||!backupState(result.data))throw Error('La versión recuperada no es compatible.');
   const restored=JSON.stringify(result.data),digest=await hash(restored);
   await navigator.locks.request(STORE+':payment',()=>{
    if(localStorage.getItem(STORE)!==raw)throw Error('Los datos cambiaron durante la restauración. No se reemplazaron. Volvé a intentarlo.');
    const previous=localStorage.getItem(CURSOR);
    localStorage.removeItem(CURSOR);
    try{localStorage.setItem(STORE,restored);}
    catch(e){if(previous)try{localStorage.setItem(CURSOR,previous);}catch{}throw Error('No se pudo guardar la restauración en este navegador.');}
    try{localStorage.setItem(CURSOR,JSON.stringify({head:result.head,digest,created:manifest.items.find(i=>i.id===selected)?.created}));}catch{}
    try{sessionStorage.setItem(RESTORED,'done');localStorage.setItem(RESTORED,crypto.randomUUID());}catch{}
   });
   location.reload();
  });
 });
 window.addEventListener('storage',e=>{if(e.key===RESTORED&&e.newValue)location.reload();if(e.key===CURSOR)redraw();});
 const auto=()=>void save(false).catch(()=>note('No se pudo consultar el respaldo.'));
 window.addEventListener('online',()=>{if(cursor()){dirtyAt=Date.now()-60000;lastTry=0;auto();}});
 setInterval(auto,30000);
 try{if(sessionStorage.getItem(RESTORED)){sessionStorage.removeItem(RESTORED);btn.setAttribute('aria-label','Respaldos · restaurado');}}catch{}
 redraw();
})();
