# Billplz Sandbox acceptance evidence — 9 December 2026

## Verified provider UI behavior

- Sandbox-only organization: GG APP SANDBOX TEST. Dummy bank verified; no real bank or funds used.
- Collection: GG PWA SANDBOX ACCEPTANCE (`3dz697hf`).
- One RM100.00 test bill: `576e7d16473c4418`.
- Failed simulator payment: transaction `355A8493EE9F2F73B29B`, receipt explicitly FAILED at 23:37:35 MYT. Reopening the original bill still offered payment; it was not marked paid.
- Retried the same bill through the simulator, without creating a second bill. Successful transaction `0B888ED71A90284F563E`, receipt explicitly PAID at 23:38:01 MYT.
- Refreshed merchant collection table independently: same bill, RM100.00, status Paid, payment method Billplz.
- Dummy Sandbox service credit changed from RM3.30 to RM2.05. No purchase/reload of credits was performed.

These are provider-side tests, not a GG recharge or booking. No PosPal member balance, real booking, production keys or production database was modified.

## Still pending before release acceptance

1. Securely configure Sandbox-only API key and X Signature in an isolated server-side test runner. Never commit either key, put it in a URL/frontend, or log it.
2. Create test bills through the API with an isolated callback and return endpoint. Verify the callback signature and read back amount/collection/paid state from Billplz.
3. Verify duplicate callbacks, malformed signatures and wrong amounts against the isolated settlement adapter. Never call the real PosPal recharge adapter or allocate live stations.
4. Check actual iPhone/Android installed PWA authentication and external payment return. Engine fixtures already passed but do not establish this real-device behavior.

## Minimal proposed next configuration

Use the existing repository's GitHub Actions encrypted Secrets for `BILLPLZ_SANDBOX_API_KEY` and `BILLPLZ_SANDBOX_X_SIGNATURE`, scoped to a manual-only Sandbox workflow on the feature branch. Do not use production secrets. Keep the test callback server and fake settlement ledger ephemeral, and publish only redacted acceptance results. The sandbox runner must refuse any API origin except `https://www.billplz-sandbox.com`, and must have no PosPal credentials, production database service key or production settlement code path.

This storage destination needs explicit user approval before credentials are transmitted. No secrets have been read, copied or configured for this step yet. Production main remains unchanged.
