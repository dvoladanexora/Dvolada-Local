import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL(f,import.meta.url),'utf8');
const app=read('./index.html');
const mark=app.match(/<img src="(data:image\/webp;base64,[^"]+)"[^>]*class="official-dvolada-logo"/);
if(!mark)throw new Error('No se encontró el logo oficial');
const login=read('./login.html').replace('%%LOGO%%',mark[1]);
const source=read('./auth.mjs').replace("import { APP, LOGIN } from './assets.generated.mjs';",`const APP=${JSON.stringify(app)};\nconst LOGIN=${JSON.stringify(login)};`);
fs.writeFileSync(new URL('./worker.generated.mjs',import.meta.url),source);
