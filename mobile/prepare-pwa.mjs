import fs from 'node:fs/promises';
import path from 'node:path';
const base=path.resolve(new URL('../',import.meta.url).pathname.replace(/^\/(\w:)/,'$1'));
async function visit(dir){for(const item of await fs.readdir(dir,{withFileTypes:true})){if(item.name.startsWith('.')||['node_modules','dist','android','source-assets','assets','tests','supabase'].includes(item.name))continue;const file=path.join(dir,item.name);if(item.isDirectory()){await visit(file);continue;}if(!file.endsWith('.html'))continue;let text=await fs.readFile(file,'utf8');if(!text.includes('</head>'))continue;const rel=path.relative(path.dirname(file),base).replaceAll('\\','/')||'.';
text=text.replace(/name="viewport" content="([^"]*)"/g,(_,v)=>`name="viewport" content="${v.includes('viewport-fit=')?v:v+',viewport-fit=cover'}"`);
if(!text.includes('data-gg-pwa'))text=text.replace('</head>',`<link data-gg-pwa rel="manifest" href="${rel}/manifest.webmanifest"><link rel="apple-touch-icon" href="${rel}/mobile/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Gaming Genius"><meta name="theme-color" content="#090a0d"><link rel="stylesheet" href="${rel}/mobile/pwa.css"><script type="module" src="${rel}/mobile/pwa.mjs"></script></head>`);
await fs.writeFile(file,text);}}
await visit(base);console.log('PWA metadata added without changing business modules.');
