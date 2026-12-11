// Narrow, server-rendered paper views; accepts only the already authorized record.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localTime=new Intl.DateTimeFormat('es-HN',{dateStyle:'short',timeStyle:'short',hourCycle:'h23',timeZone:'America/Tegucigalpa'});
const fmt=n=>'L '+(n/100).toFixed(2);
const time=n=>Number.isFinite(n)?localTime.format(new Date(n*1000)):'—';
const row=(title,value)=>`<div class="line"><span>${esc(title)}</span><strong>${esc(value)}</strong></div>`;
const money=(title,value)=>row(title,fmt(value));
const methods={efectivo:'Efectivo',tarjeta:'Tarjeta',transferencia:'Transferencia',mixto:'Mixto'};
const categories={compra:'Compra',pago:'Pago',otro:'Otro'};
function receipt(r){
 if(r.installment)return row('Recibo',r.id)+row('Pedido',r.order_id)+row('Fecha',time(r.created))+row('Atendido por',r.cashier)+row('Destino',r.destination)+
 `<section><h2>${r.balance_after?'Abono recibido':'Pago final recibido'}</h2>${money('Total del pedido',r.order_total)}${money('Saldo antes del pago',r.balance_before)}
 ${r.cash_amount?money('Efectivo',r.cash_amount):''}${r.card_amount?money('Tarjeta',r.card_amount):''}${r.transfer_amount?money('Transferencia',r.transfer_amount):''}
 ${money('Total recibido',r.amount)}${money('Saldo después del pago',r.balance_after)}</section>`;
 return row('Recibo',r.id)+row('Fecha',time(r.created))+row('Atendido por',r.cashier)+row('Destino',r.destination)+
 `<section><h2>Detalle</h2>${r.lines.map(x=>money(x.qty+' × '+x.label,x.qty*x.unit)).join('')}</section>`+
 `<section><h2>Pago registrado · ${esc(methods[r.method]||r.method)}</h2>${r.cash_amount?money('Efectivo',r.cash_amount):''}${r.card_amount?money('Tarjeta',r.card_amount):''}${r.transfer_amount?money('Transferencia',r.transfer_amount):''}${money('Total recibido',r.amount)}</section>`;
}
function closing(s,expenses){
 let bills={};try{bills=JSON.parse(s.count_detail||'{}');}catch{}
 const notes=Object.entries(bills||{}).filter(([p,n])=>['1','2','5','10','20','50','100','200','500'].includes(p)&&Number.isInteger(n)&&n>0);
 const partial=(expenses||[]).reduce((a,x)=>a+x.amount,0)<s.closed_expenses;
 const eg=(expenses||[]).map(x=>money((categories[x.category]||'Egreso')+' · '+x.note,x.amount)).join('');
 return row('Turno',s.id)+row('Apertura',time(s.opened))+row('Cierre',time(s.closed))+row('Responsable',s.cashier)+
 `<section><h2>Movimientos</h2>${money('Fondo inicial',s.opening)}${money('Efectivo cobrado',s.closed_cash)}${money('Tarjeta',s.closed_card)}${money('Transferencia',s.closed_transfer)}${money('Egresos en efectivo',s.closed_expenses)}${eg?`<div class="expenses">${eg}</div>`:''}${partial?'<p>Detalle parcial. El total incluye todos los egresos.</p>':''}</section>`+
 `<section><h2>Arqueo</h2>${money('Efectivo esperado',s.expected)}${money('Efectivo contado',s.counted)}${money('Diferencia',s.counted-s.expected)}${notes.map(([p,n])=>row('Billetes de L'+p,n)).join('')}</section>`;
}
function thermalPage(kind,{restaurant,receipt:r,shift,expenses},paper){
 const width=paper===58?58:80,title=kind==='recibo'?'Recibo de pago':'Cierre de caja';
 const height=kind==='recibo'?125:155;
 const detail=kind==='recibo'?receipt(r):closing(shift,expenses);
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${esc(restaurant)}</title>
<style nonce="%%NONCE%%">
@page{size:${width}mm ${height}mm;margin:2mm}
*{box-sizing:border-box}
body{background:#edf1f5;color:#17171a;margin:0;font:12px Arial,sans-serif;line-height:1.3}
main{background:#fff;width:${width-4}mm;max-width:100%;margin:12px auto;padding:2.4mm}
.center{text-align:center}
h1{font-size:16px;margin:2px 0}h2{font-size:13px;margin:0 0 .45em}
h1,.line span,.line strong{overflow-wrap:anywhere}
p{margin:.55em 0}
section{border-top:1px dashed #454545;margin-top:.55em;padding-top:.5em}
.line{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.4em;padding:.15em 0;break-inside:avoid}
.line strong{max-width:25mm;text-align:right}
footer{border-top:1px dashed #454545;margin-top:.65em;padding-top:.5em;text-align:center;font-size:10px}
.expenses{margin:.45em 0;padding:.32em;border-left:1px solid #777}
.tools{text-align:center;margin:.8em 0}button{padding:8px 16px;font:inherit}
@media print{body,main{background:white;margin:0}main{padding:1mm}.tools{display:none}}
</style></head><body><div class="tools"><button type="button" id="print">Imprimir ${width} mm</button></div>
<main><header class="center"><h1>${esc(restaurant)}</h1><p>${title}</p></header>${detail}<footer>Comprobante interno · no es factura fiscal</footer></main>
<script nonce="%%NONCE%%">
 // Work: size each thermal document from its rendered height, without relying on fixed page length.
 const paperWidth=${width};
 let sizeRule=-1;
 function measurePrintPage(){
  const sheet=document.styleSheets[0],content=document.querySelector('main');
  const height=Math.min(800,Math.max(65,Math.ceil(content.getBoundingClientRect().height*25.4/96)+5));
  if(sizeRule>=0)sheet.deleteRule(sizeRule);
  sizeRule=sheet.insertRule('@page{size:'+paperWidth+'mm '+height+'mm;margin:2mm}',sheet.cssRules.length);
 }
 measurePrintPage();
 document.getElementById('print').addEventListener('click',()=>{measurePrintPage();window.print();});
</script></body></html>`;
}
