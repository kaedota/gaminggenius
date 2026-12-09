import test from 'node:test';import assert from 'node:assert/strict';
import {signature,validSignature} from '../sandbox-signature.mjs';
test('Billplz official redirect signature vector',()=>{
  const p=new URLSearchParams({'billplz[id]':'zq0tm2wc','billplz[paid]':'true','billplz[paid_at]':'2018-09-27 15:15:09 +0800'});
  // Official public example key, not an account credential.
  assert.equal(signature(p,'S-s7b4yWpp9h7rrkNM1i3Z_g'),'4aab095fe5a39b1d534500988f9a0cb085cd1b6d5bbb55dd4e02ea6fa102b47b');
});
test('valid signatures pass; tampered, missing and duplicate parameters fail',()=>{
 const p=new URLSearchParams({id:'dummy',paid:'true',amount:'10000'});p.set('x_signature',signature(p,'unit-test-only'));
 assert.equal(validSignature(p,'unit-test-only'),true);p.set('amount','1');assert.equal(validSignature(p,'unit-test-only'),false);
 p.set('x_signature',signature(p,'unit-test-only'));p.append('paid','false');assert.equal(validSignature(p,'unit-test-only'),false);
 assert.equal(validSignature(new URLSearchParams(),'unit-test-only'),false);
});
