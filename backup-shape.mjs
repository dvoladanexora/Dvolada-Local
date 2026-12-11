// Only this format is accepted. Unknown versions must use a new migration, not fallbacks.
export function backupState(d){
 const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 const arr=(v,p)=>Array.isArray(v)&&v.every(p);
 const row=v=>obj(v)&&typeof v.id==='string'&&!!v.id;
 const money=v=>Number.isSafeInteger(v)&&v>=0;
 const qty=v=>Number.isFinite(v)&&v>=0;
 const item=v=>obj(v)&&typeof v.name==='string'&&Number.isInteger(v.qty)&&v.qty>=1&&v.qty<=10000&&money(v.price);
 const shift=v=>row(v)&&money(v.opening)&&typeof v.cashier==='string'&&Number.isFinite(v.opened)&&
   (v.expenses==null||arr(v.expenses,e=>row(e)&&money(e.amount)&&typeof e.reason==='string'));
 const order=v=>row(v)&&['new','preparing','ready','delivered','cancelled'].includes(v.status)&&arr(v.items,item)&&
   (v.recipeReserved==null||arr(v.recipeReserved,r=>row(r)&&qty(r.qty)));
 return obj(d)&&d.localV2===1&&obj(d.profile)&&typeof d.profile.name==='string'&&
  obj(d.audio)&&obj(d.dockPrefs)&&arr(d.dockPrefs.ids,x=>typeof x==='string')&&
  typeof d.activeShift==='boolean'&&(d.activeShift?shift(d.shift)&&d.shifts?.some?.(x=>x.id===d.shift.id):d.shift==null)&&
  arr(d.orders,order)&&arr(d.sales,s=>row(s)&&money(s.amount)&&Number.isFinite(s.date)&&
    arr(s.methods,m=>obj(m)&&typeof m.name==='string'&&money(m.amount))&&
    arr(s.allocations,a=>obj(a)&&typeof a.key==='string'&&money(a.amount)))&&
  arr(d.shifts,shift)&&arr(d.tables,t=>row(t)&&['occupied','free','reserved'].includes(t.status))&&
  arr(d.products,v=>row(v)&&money(v.price)&&(v.recipe==null||arr(v.recipe,r=>row(r)&&qty(r.qty))))&&
  arr(d.ingredients,i=>row(i)&&arr(i.lots,l=>row(l)&&qty(l.qty)))&&arr(d.alerts,row)&&arr(d.staff,row)&&
  arr(d.movements,obj)&&arr(d.cart,item)&&(d.financeEntries==null||arr(d.financeEntries,row))&&
  (d.financeClass==null||obj(d.financeClass));
}
