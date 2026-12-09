import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
await fs.mkdir('mobile-artifacts',{recursive:true});
const apk=await fs.readFile('android/app/build/outputs/apk/debug/app-debug.apk');
await fs.writeFile('mobile-artifacts/Gaming-Genius-0.1.0-internal-debug.apk',apk);
await fs.writeFile('mobile-artifacts/build-receipt.json',JSON.stringify({version:'0.1.0',channel:'internal-beta',bytes:apk.length,sha256:createHash('sha256').update(apk).digest('hex'),sourceCommit:process.env.GITHUB_SHA},null,2));
console.log('GG_BUILD_RECEIPT '+await fs.readFile('mobile-artifacts/build-receipt.json','utf8'));
await fs.cp('android/app/build/reports/lint-results-debug.html','mobile-artifacts/android-lint.html');
await fs.mkdir('mobile/builds',{recursive:true});
await fs.writeFile('mobile/builds/Gaming-Genius-0.1.0-internal-debug.apk',apk);
await fs.writeFile('mobile/app-version.json',JSON.stringify({version:'0.1.0',build:1,channel:'internal-beta',apk:'/mobile/builds/Gaming-Genius-0.1.0-internal-debug.apk',bytes:apk.length,sha256:createHash('sha256').update(apk).digest('hex')},null,2));
// Preserve the whole existing static site in the internal preview bundle.
const preview='mobile-artifacts/pwa-preview';
await fs.mkdir(preview,{recursive:true});
for(const entry of await fs.readdir('.',{withFileTypes:true})){
 if(entry.name.startsWith('.')||['android','mobile-artifacts','source-assets','supabase','tests','node_modules'].includes(entry.name))continue;
 await fs.cp(entry.name,path.join(preview,entry.name),{recursive:true});
}
console.log('Internal artifact only. No Pages deploy, release, website upload or paid service.');
