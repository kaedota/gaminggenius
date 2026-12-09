// Read-only probe. Never creates a bill, calls PosPal, or touches a GG database.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const key=process.env.BILLPLZ_SANDBOX_API_KEY?.trim();
const output='sandbox-checks/api-readback.json';
await fs.mkdir('sandbox-checks',{recursive:true});
try {
  assert(key,'Missing BILLPLZ_SANDBOX_API_KEY');
  const response=await fetch('https://www.billplz-sandbox.com/api/v3/bills/576e7d16473c4418',{
    headers:{Authorization:'Basic '+Buffer.from(key+':').toString('base64'),Accept:'application/json'},
    redirect:'error',signal:AbortSignal.timeout(30000)
  });
  // Never log a provider response: it can contain payer or credential information.
  assert.equal(response.status,200,'Sandbox API HTTP status '+response.status);
  const bill=await response.json();
  assert.equal(bill.id,'576e7d16473c4418','Unexpected bill');
  assert.equal(bill.collection_id,'3dz697hf','Wrong Sandbox organization or collection');
  assert.equal(bill.amount,10000,'Incorrect principal amount');
  assert.equal(bill.paid_amount,10000,'Incorrect paid amount');
  assert.equal(bill.paid,true,'Provider does not confirm payment');
  assert.equal(bill.state,'paid','Provider state is not paid');
  assert.equal(bill.url,'https://www.billplz-sandbox.com/bills/'+bill.id,'Unexpected payment origin');
  const result={checkedAt:new Date().toISOString(),sandboxOnly:true,readOnly:true,passed:true,
    billId:bill.id,collectionId:bill.collection_id,amountCents:bill.amount,paidAmountCents:bill.paid_amount,
    state:bill.state,callbackSignatureConfigured:Boolean(process.env.BILLPLZ_SANDBOX_X_SIGNATURE?.trim()),
    realMemberCreditApplied:false,realBookingCreated:false,
    scope:'Provider API authentication and paid bill readback only; GG callback integration and real phones remain pending.'};
  await fs.writeFile(output,JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
  if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
    '## Sandbox read-only API verification\n\nPASS: API authentication; expected collection; RM100 amount; provider-confirmed paid state. No real balance or booking modified. Callback integration remains pending.\n');
} catch(error) {
  // Print a bounded, known diagnostic, never arbitrary network errors with request details.
  const message=error?.code==='ERR_ASSERTION' ? String(error.message).split('\n')[0].slice(0,180) : 'Sandbox API connection failed';
  await fs.writeFile(output,JSON.stringify({passed:false,sandboxOnly:true,readOnly:true,error:message},null,2));
  console.error(message);process.exitCode=1;
}
