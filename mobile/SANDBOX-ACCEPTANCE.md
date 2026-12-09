# Billplz Sandbox acceptance evidence — 9–10 December 2026 (MYT)

## Verified provider UI behavior

- Sandbox-only organization: GG APP SANDBOX TEST. Dummy bank verified; no real bank or funds used.
- Collection: GG PWA SANDBOX ACCEPTANCE (`3dz697hf`).
- One RM100.00 test bill: `576e7d16473c4418`.
- Failed simulator payment: transaction `355A8493EE9F2F73B29B`, receipt explicitly FAILED at 23:37:35 MYT. Reopening the original bill still offered payment; it was not marked paid.
- Retried the same bill through the simulator, without creating a second bill. Successful transaction `0B888ED71A90284F563E`, receipt explicitly PAID at 23:38:01 MYT.
- Refreshed merchant collection table independently: same bill, RM100.00, status Paid, payment method Billplz.
- Dummy Sandbox service credit changed from RM3.30 to RM2.05. No purchase/reload of credits was performed.

These are provider-side tests, not a GG recharge or booking. No PosPal member balance, real booking, production keys or production database was modified.

## Completed: real Sandbox API, signed callback and return

- API key read-only verification passed in run 48341065410. Read back the original RM100 paid bill, including correct collection, amount, paid amount and paid state. No provider response containing contact details or keys was logged.
- Owner saved both Sandbox-only secrets in GitHub Actions encrypted repository Secrets. No credential value was copied to chat, source or artifacts.
- Signed callback acceptance passed in [run 48343901506](https://github.com/kaedota/gaminggenius/actions/runs/48343901506), source `3dbf917ae4f085b8814fe1b1a9c31d6ce2825937`.
- New API-created RM100 test bill: `d8f53e8e0e7c9610`, same collection. No delivery email was requested.
- Failed simulator transaction `62BA248FC51D75A75B69`: genuine signed failure callback verified; browser returned a signed failed status; fake balance and settlement count remained zero.
- Retried the same bill successfully. Transaction `FCFFC5092C7854C863E7`, receipt PAID at 00:04:52 MYT on 10 December. Genuine signed callback verified; authenticated Get a Bill readback confirmed exact bill, collection, amount and paid amount. Browser return signature verified independently.
- Altered signature rejected with 401. Correctly signed wrong amount rejected with 422. Two concurrent replays of the original paid callback both acknowledged without a second fake settlement.
- Final isolated ledger: settlement count 1; total RM120, gift RM20, accumulated recharge RM100. **This is an ephemeral fake ledger, not a real PosPal customer balance or a production DB concurrency test.**
- Signature routine follows the existing local worker.ts implementation; official public redirect test vector plus tampering/duplicate-parameter tests passed. No production handler was replaced.
- Redacted result artifact: [GG-Sandbox-signed-callback](https://github.com/kaedota/gaminggenius/actions/runs/48343901506/artifacts/16304547407). Temporary callback server and tunnel terminated after acceptance; no persistent test service remains.
- Earlier setup runs 1 and 2 failed before bill creation due temporary tunnel startup/DNS readiness; these are not payment acceptance passes. Run 3 established HTTPS connectivity before creating its bill.

## Still pending before release acceptance

1. Check actual iPhone/Android installed PWA authentication and external payment return. Engine fixtures already passed but do not establish installed-container behavior. Sandbox testing above was controlled in a desktop browser.
2. A standalone cancel/abandon case was not exercised; the failed simulator path was exercised. Real production payment/PosPal integration was deliberately not mutated by this isolated test.

## Configuration and isolation

The existing repository's GitHub Actions encrypted Secrets store `BILLPLZ_SANDBOX_API_KEY` and `BILLPLZ_SANDBOX_X_SIGNATURE`. Callback workflow is restricted to `feature/gg-mobile-app`, triggered by a change to the isolated session runner or manual dispatch. It receives no production secrets. Callback server and fake settlement ledger are ephemeral; only redacted acceptance results are artifacts. API origin is fixed to `https://www.billplz-sandbox.com`. There are no PosPal credentials, production database service key or production settlement code paths.

Owner performed credential entry and storage personally. Production main was independently checked after acceptance and remains `be18627caedf529bcc7c4edf0a84096d9e352dc9`.
