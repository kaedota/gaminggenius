import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
await fs.mkdir('mobile-artifacts',{recursive:true});
const apk=await fs.readFile('android/app/build/outputs/apk/debug/app-debug.apk');
await fs.writeFile('mobile-artifacts/Gaming-Genius-0.1.0-internal-debug.apk',apk);
await fs.writeFile('mobile-artifacts/build-receipt.json',JSON.stringify({version:'0.1.0',channel:'internal-beta',bytes:apk.length,sha256:createHash('sha256').update(apk).digest('hex'),sourceCommit:process.env.GITHUB_SHA},null,2));
await fs.cp('android/app/build/reports/lint-results-debug.html','mobile-artifacts/android-lint.html');
console.log('Internal artifact only. No Pages deploy, release, website upload or paid service.');
