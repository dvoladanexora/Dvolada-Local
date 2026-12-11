const purchaseMeasures={unidad:'unidades',kg:'kg',lb:'lb',l:'litros'};
const purchaseQty=(n,unit)=>stockQty(Math.max(0,n))+' '+(purchaseMeasures[unit]||unit);
const purchaseMoney=n=>Number.isSafeInteger(n)?money(n):'Sin precio';
const purchaseEach=(price,content,unit)=>{
 if(!Number.isSafeInteger(price)||!Number.isSafeInteger(content)||content<=0)return '';
 const value=(price*10)/content,m='L '+value.toLocaleString('es-HN',{minimumFractionDigits:2,maximumFractionDigits:4});
 if(value>0&&value<.0001)return 'Menos de L 0.0001 por '+unit;
 return m+' por '+unit;
};
const purchaseDate=n=>Number.isFinite(n)?new Date(n*1000-21600000).toISOString().slice(0,10):'';
const purchaseInput=(lab,input,min,max,step='1')=>{
 input.min=String(min); input.max=String(max); input.step=step;input.required=true;
 return lab;
};
function purchaseTable(plan,printing=false){
 const table=make('table');table.className='purchase-table'+(printing?' purchase-print-table':'');
 const head=make('thead'),headers=make('tr');
 for(const label of ['Ingrediente','Necesario','A comprar','Estimado L']){
  const h=make('th',label);h.scope='col';headers.append(h);
 }
 head.append(headers);const body=make('tbody');table.append(head,body);
 for(const x of plan.items){
  const line=make('tr');
  const label=make('td',x.ingredient);
  const how=make('td',purchaseQty(x.required,x.unit));
  if(plan.subtractStock)how.append(make('small',purchaseQty(x.available,x.unit)+' disponibles'));
  const count=make('td',x.count===0?'No comprar':x.count==null?'Falta presentación':x.count+' × '+x.label);
  if(x.count>0)count.append(make('small',purchaseQty(x.content,x.measure)+' por '+x.label));
  const total=make('td',x.count==null?'—':purchaseMoney(x.total));
  line.append(label,how,count,total);body.append(line);
 }
 return table;
}
function purchaseOutput(target,result,printing=false){
 const {plan,dishes}=result;
 if(printing){
  const heading=make('header');
  heading.append(make('h1','Lista de compras'),make('p',result.restaurant+' · '+result.day),make('p','Dvolada Local'));
  target.append(heading,make('h2','Platos y porciones'));
  const list=make('ul');
  for(const d of dishes)list.append(make('li',d.quantity+' × '+d.label));
  target.append(list);
 }
 target.append(make('p',plan.subtractStock?'Descuenta solo existencias vigentes y no reservadas.':'Calculada sin descontar existencias.'));
 if(plan.missing.length){
  const w=make('div');w.className='purchase-warning';
  w.append(make('strong','Faltan recetas. Estos platos no están incluidos en el cálculo:'));
  const list=make('ul');for(const d of plan.missing)list.append(make('li',d.label));
  w.append(list);target.append(w);
 }
 if(plan.items.length)target.append(purchaseTable(plan,printing));
 else target.append(make('p','No hay ingredientes calculables.'));
 const summary=make('div');summary.className='purchase-summary';
 if(plan.complete&&Number.isSafeInteger(plan.total))summary.append(make('strong','Total estimado: '+money(plan.total)));
 else summary.append(make('strong','Total no disponible: hay datos pendientes.'));
 summary.append(make('p','La lista no hace pedidos, no registra compras y no modifica el inventario.'));
 target.append(summary);
}
function purchasePrint(result){
 if(document.body.classList.contains('purchase-printing'))return;
 const sheet=make('article');sheet.className='purchase-print-sheet';sheet.setAttribute('aria-label','Lista de compras para impresión');
 purchaseOutput(sheet,result,true);
 const cleanup=()=>{document.body.classList.remove('purchase-printing');sheet.remove();};
 document.body.append(sheet);document.body.classList.add('purchase-printing');
 window.addEventListener('afterprint',cleanup,{once:true});
 try{window.print();}catch(error){window.removeEventListener('afterprint',cleanup);cleanup();throw error;}
}
function purchasePlanner(products){
 const box=card('Calculadora de compras'),selector=make('form'),dishes=new Map();
 box.append(make('p','Agregá todos los platos a la lista. El cálculo suma primero los ingredientes compartidos y después redondea a presentaciones completas.'));
 if(!products.length){box.append(make('p','Creá los platos y sus recetas en Menú antes de calcular.'));return box;}
 const productById=new Map(products.map(x=>[x.id,x]));
 const [pl,product]=select('Plato',products.map(x=>[x.id,x.label]));
 const [ql,qty]=field('Cantidad de platos','number','1');
 purchaseInput(ql,qty,1,1000);selector.className='purchase-inline';
 const add=make('button','Agregar a la lista');add.type='submit';selector.append(pl,ql,add);
 const dishList=make('div');dishList.className='purchase-rows';
 const toggleLabel=make('label','Descontar inventario disponible'),toggle=make('input');
 toggle.type='checkbox';toggleLabel.prepend(toggle);toggleLabel.className='purchase-check';
 const resultBox=make('div'),feedback=make('p'),buttons=make('div');
 feedback.setAttribute('role','status');buttons.className='actions';let result=null,revision=0;
 const calculate=button('Calcular compras',async()=>{
  const token=revision,selection=Array.from(dishes,([product_id,quantity])=>({product_id,quantity})),subtractStock=toggle.checked;
  if(!selection.length)return;
  resetResult(false);feedback.textContent='Calculando…';
  try{
   const plan=await req('purchases/plan',{items:selection,subtractStock});
   if(token!==revision||!box.isConnected)return;
   result={plan:{...plan,subtractStock},dishes:selection.map(x=>({quantity:x.quantity,label:productById.get(x.product_id).label})),restaurant:viewer.restaurant,day:hnToday()};
   purchaseOutput(resultBox,result);
   print.disabled=false;feedback.textContent='Lista calculada.';
  }catch(e){if(token===revision)feedback.textContent='No se pudo calcular la lista.';throw e;}
 });
 const print=make('button','Imprimir / Guardar PDF');print.type='button';print.disabled=true;
 print.addEventListener('click',()=>{if(result)purchasePrint(result);});
 buttons.append(calculate,print);box.append(selector,dishList,toggleLabel,buttons,feedback,resultBox);
 function resetResult(bump=true){
  if(bump)revision++;
  result=null;resultBox.replaceChildren();print.disabled=true;
  if(bump){feedback.textContent=dishes.size?'Calculá la lista para ver los ingredientes.':'';calculate.disabled=!dishes.size;}
 }
 function draw(){
  dishList.replaceChildren();
  for(const [id,n] of dishes){
   const row=make('div'),label=productById.get(id).label;row.className='purchase-line';
   row.append(make('span',n+' × '+label),button('Quitar '+label,async()=>{dishes.delete(id);draw();}));
   dishList.append(row);
  }
  if(!dishes.size)dishList.append(make('p','Todavía no agregaste platos.'));
  resetResult();
 }
 toggle.addEventListener('change',()=>resetResult());
 selector.addEventListener('submit',e=>{
  e.preventDefault();const n=Number(qty.value),id=product.value,next=(dishes.get(id)||0)+n;
  if(!productById.has(id)||!Number.isSafeInteger(n)||n<=0||next>1000){feedback.textContent='Ingresá entre 1 y 1,000 platos por producto.';return;}
  if(!dishes.has(id)&&dishes.size>=40){feedback.textContent='Podés agregar hasta 40 platos diferentes.';return;}
  dishes.set(id,next);draw();qty.value='1';
 });
 draw();return box;
}
function purchasePack(pack,onSaved){
 const details=make('details'),form=make('form'),error=make('p');
 error.setAttribute('role','alert');form.className='stack';
 const choices=pack.unit==='kg'?[['kg','Kilogramos (kg)'],['lb','Libras (lb)']]:pack.unit==='l'?[['l','Litros']]:[['unidad','Unidades']];
 const [ml,measure]=select('Medida por presentación',choices);
 const [nl,label]=field('Nombre de la presentación','text',pack.label||'');
 const [cl,content]=field('Contenido de cada presentación','number',pack.content==null?'':String(pack.content/1000));
 const [pl,price]=field('Precio por presentación (L)','number',pack.price==null?'':(pack.price/100).toFixed(2));
 label.required=true;label.maxLength=60;label.placeholder='Bolsa, caja o paquete';
 measure.value=pack.measure||choices[0][0];
 purchaseInput(cl,content,.001,100000,'.001');purchaseInput(pl,price,.01,1000000,'.01');
 const alignMeasure=()=>{content.min=measure.value==='unidad'?'1':measure.value==='lb'?'.003':'.001';content.step=measure.value==='unidad'?'1':'.001';};
 measure.addEventListener('change',alignMeasure);alignMeasure();
 const estimate=make('p');estimate.setAttribute('role','status');estimate.className='purchase-note';
 const refresh=()=>{const x=purchaseEach(cents(price.value),quantityInput(content.value),measure.value);estimate.textContent=x?'Costo de referencia: '+x:'';};
 for(const e of [content,price,measure])e.addEventListener('input',refresh);refresh();
 const save=make('button','Guardar presentación');save.type='submit';
 form.append(nl,ml,cl,pl,estimate,save,error);
 form.addEventListener('submit',e=>{e.preventDefault();void invoke(async()=>{
  error.textContent='';
  try{await req('purchases/packs',{ingredient_id:pack.ingredient_id,revision:pack.revision??0,label:label.value.trim(),measure:measure.value,content:quantityInput(content.value),price:cents(price.value)});}
  catch(e){error.textContent=e.message;throw e;}
  try{await onSaved();}catch(e){error.textContent='Presentación guardada. Volvé a abrir Compras para actualizar.';return;}msg('Presentación guardada.');
 },save);});
 details.append(make('summary',pack.revision?'Editar presentación':'Configurar presentación'),form);return details;
}
function purchaseReceipt(pack,onSaved){
 const details=make('details'),form=make('form'),error=make('p');
 error.setAttribute('role','alert');form.className='stack';
 const [nl,count]=field('Presentaciones compradas','number','1');
 purchaseInput(nl,count,1,10000);
 const [tl,total]=field('Total realmente pagado (L)','number',(pack.price/100).toFixed(2));
 purchaseInput(tl,total,0,1000000,'.01');
 const [dl,expiry]=field('Fecha de vencimiento opcional','date');
 const disclaimer=make('p','Crea un lote y guarda su costo real. No registra un egreso de caja.');
 disclaimer.className='purchase-note';
 const estimate=make('p');estimate.setAttribute('role','status');
 const show=()=>{const n=Number(count.value),cost=n*pack.price;estimate.textContent=Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(cost)?'Referencia al precio configurado: '+money(cost):'';};
 let totalEdited=false;
 total.addEventListener('input',()=>{totalEdited=true;confirm.checked=false;});
 count.addEventListener('input',()=>{const next=Number(count.value)*pack.price;if(!totalEdited&&Number.isSafeInteger(next)&&next>=0)total.value=(next/100).toFixed(2);show();confirm.checked=false;});
 expiry.addEventListener('input',()=>{confirm.checked=false;});
 show();
 const [cf,confirm]=field('Confirmo esta compra y la entrada al inventario','checkbox');
 confirm.required=true;cf.className='purchase-check';cf.prepend(confirm);
 const save=make('button','Registrar compra y lote');save.type='submit';
 form.append(nl,estimate,tl,dl,cf,disclaimer,save,error);
 let attempt;
 form.addEventListener('submit',e=>{e.preventDefault();void invoke(async()=>{
  error.textContent='';
  const payload={ingredient_id:pack.ingredient_id,revision:pack.revision,count:Number(count.value),total:cents(total.value),expiry:expiry.value||null};
  const key=JSON.stringify(payload);if(attempt?.key!==key)attempt={key,op:uuid()};
  try{await req('purchases/receipts',{...payload,op:attempt.op});}
  catch(e){error.textContent=e.message;throw e;}
  save.disabled=true;confirm.checked=false;
  try{await onSaved();}catch(e){error.textContent='Compra registrada y lote agregado. Volvé a abrir Compras para actualizar.';return;}msg('Compra registrada y lote agregado.');
 },save);});
 details.append(make('summary','Registrar compra'),form);return details;
}
async function purchases(target){
 const box=card('Compras'),bar=make('nav'),content=make('div');bar.className='actions purchase-tabs';bar.setAttribute('aria-label','Opciones de compras');
 content.className='purchase-wrap';
 let active='plan',pane,packOffset=0,receiptsOffset=0;const labels=[['plan','Calculadora'],['packs','Presentaciones y compras'],['receipts','Historial de compras']];
 const tabs=new Map();
 async function open(id){
  for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(key===id));
  active=id;
  if(id==='plan'){
   if(!pane)pane=purchasePlanner(await req('catalog'));
   content.replaceChildren(pane);return;
  }
  const beingPacks=id==='packs',offset=beingPacks?packOffset:receiptsOffset;
  const data=await req('purchases/'+id+'?offset='+offset);
  if(active!==id)return;
  const list=card(beingPacks?'Presentaciones y compras':'Historial de compras');
  if(beingPacks){
   const note=make('p','Elegí el ingrediente, configurá la presentación y el precio, o registrá una compra ya realizada. Las cantidades de las recetas se configuran en Menú.');
   note.className='purchase-note';list.append(note);
   if(!data.items.length)list.append(make('p','Creá ingredientes en Inventario para empezar.'));
   for(const pack of data.items){
    const row=card(pack.ingredient);
    row.append(make('p',pack.revision?pack.label+' · '+purchaseQty(pack.content,pack.measure)+' · '+purchaseMoney(pack.price):'Sin presentación configurada.'));
    if(pack.revision)row.append(make('p','Costo de referencia: '+purchaseEach(pack.price,pack.content,pack.measure)));
    row.append(purchasePack(pack,()=>open(id)));
    if(pack.revision)row.append(purchaseReceipt(pack,()=>open(id)));
    list.append(row);
   }
  }else{
   if(!data.items.length)list.append(make('p','No hay compras registradas.'));
   for(const r of data.items){
    const row=make('div');row.className='purchase-line';
    const left=make('div'),date=purchaseDate(r.created);
    left.append(make('strong',r.ingredient+' · '+r.count+' × '+r.label),
     make('p',purchaseQty(r.quantity,r.unit)+' recibidos'+(date?' · '+date:'')+(r.actor?' · '+r.actor:'')));
    const each=purchaseEach(r.total,r.content*r.count,r.measure);if(each)left.append(make('small','Costo real: '+each));
    row.append(left,make('strong',purchaseMoney(r.total)));list.append(row);
   }
  }
  const pager=make('div');pager.className='actions';
  function change(next){if(beingPacks)packOffset=next;else receiptsOffset=next;return open(id);}
  if(offset>0)pager.append(button('Página anterior',()=>change(Math.max(0,offset-30))));
  if(Number.isSafeInteger(data.next)&&data.next>offset)pager.append(button('Página siguiente',()=>change(data.next)));
  list.append(pager);content.replaceChildren(list);
 }
 for(const [id,label] of labels){const b=button(label,()=>open(id));tabs.set(id,b);bar.append(b);}
 box.append(bar,content);target.append(box);await open('plan');
}
