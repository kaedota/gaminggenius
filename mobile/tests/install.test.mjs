import test from 'node:test';import assert from 'node:assert/strict';
import {platform,isEmbedded,installMode} from '../../download/install-model.mjs';
test('iPad desktop user agent remains iOS, touch laptops do not',()=>{assert.equal(platform({userAgent:'Mozilla Macintosh',platform:'MacIntel',maxTouchPoints:5}),'ios');assert.equal(platform({userAgent:'Windows NT',platform:'Win32',maxTouchPoints:10}),'desktop');});
test('Android and iPhone get appropriate installation path',()=>{assert.equal(platform({userAgent:'Mozilla Android 16'}),'android');assert.equal(platform({userAgent:'Mozilla iPhone'}),'ios');assert.equal(installMode({device:'ios',promptAvailable:true}),'instructions');assert.equal(installMode({device:'android',promptAvailable:true}),'prompt');});
test('embedded browsers get an honest browser handoff, not a fake install prompt',()=>{assert.ok(isEmbedded('Instagram'));assert.ok(isEmbedded('FBAV/123'));assert.equal(installMode({device:'android',embedded:true,promptAvailable:true}),'embedded');});
test('installed app never receives another install prompt',()=>{assert.equal(installMode({device:'android',standalone:true,promptAvailable:true}),'installed');});
test('Android without native prompt falls back to instructions, desktop shows QR',()=>{assert.equal(installMode({device:'android'}),'instructions');assert.equal(installMode({device:'desktop'}),'qr');});
