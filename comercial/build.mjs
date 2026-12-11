import {readFileSync,writeFileSync} from 'node:fs';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const panel=read('./panel.html').replace('/* %%PURCHASES_STYLE%% */',()=>read('./purchases.css')).replace('/* %%PURCHASES_SCRIPT%% */',()=>read('./purchases-ui.js'));
const source='const makeThermal=(()=>{\n'+read('./thermal.mjs')+'\nreturn thermalPage;})();\n'+read('./worker.mjs')+'\nexport default buildCommercial('+JSON.stringify(panel)+',makeThermal);\n';
writeFileSync(new URL('./worker.generated.mjs',import.meta.url),source);
