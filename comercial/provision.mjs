// Generates setup files only. Never opens a database or calls Cloudflare.
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.umask(0o077);
const [slug,label,user]=process.argv.slice(2);
if(!/^[a-z][a-z0-9-]{2,63}$/.test(slug||'')||typeof label!=='string'||!label.trim()||label.length>100||
 /[\x00-\x1f\x7f]/.test(label)||!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(user||'')){
 console.error('Uso: node comercial/provision.mjs negocio-id "Nombre negocio" usuarioadmin');
 process.exit(2);
}
const activation=randomBytes(24).toString('hex'),id=randomUUID(),hash=createHash('sha256').update(activation).digest('hex');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const out=mkdtempSync(join(tmpdir(),'dvolada-provision-'));
const expiry=Math.floor(Date.now()/1000)+86400;
const initial="INSERT INTO installation(singleton,slug,label) VALUES(1,"+quote(slug)+","+quote(label.trim())+");\n"+
 "INSERT INTO employees(id,username,label,role,verifier,pending,expires) SELECT "+
 [id,user,'Administración','admin',hash].map(quote).join(',')+",1,"+expiry+" FROM installation WHERE singleton=1 AND slug="+quote(slug)+" AND NOT EXISTS(SELECT 1 FROM employees);\n";
writeFileSync(join(out,'initial.sql'),initial,{mode:0o600,flag:'wx'});
writeFileSync(join(out,'activation.txt'),"Usuario: "+user+"\nActivación: "+activation+"\nExpira: "+new Date(expiry*1000).toISOString()+"\n",{mode:0o600,flag:'wx'});
console.log('Archivos locales protegidos: '+out+' (no se realizó ningún despliegue).');
