# Gaming Genius App — Internal Beta 0.1.0

Branch: `feature/gg-mobile-app`. Production is unchanged. No database, permission, backend, payment, account or inventory migration is included.

## What this beta is

- PWA: additive manifest, official-logo icons, safe-area styles, install guide, network-only service worker and explicit offline notice. Run `python mobile/generate-icons.py`, then `node mobile/prepare-pwa.mjs`, then `node mobile/serve.mjs`. Open `http://127.0.0.1:4173/download/` on this computer.
- Android: small native **browser-backed container**, not a Capacitor WebView. Opens the existing HTTPS site using Android Custom Tabs. Its browser toolbar can remain visible. It does not promise a completely native/toolbar-free experience. The normal trusted browser handles Google OAuth, bank redirects, back navigation, uploads, external apps and cookies. Original GG authentication uses sessionStorage; persistence across closing/reopening tabs must be tested, not assumed from shared cookies.
- Same existing Supabase/Postgres backend and business logic. Android does not hold copies of member balances or payment credentials. No new account or app database.
- Internal debug signing only. No Play Store, Apple Developer account, paid hosting, release publishing or production deployment.

## Local environment findings

Node and Git are available. Java, Android Studio, Android SDK, adb and Gradle were not found in PATH or standard install locations. Terminal DNS cannot resolve github.com, so a conventional local clone/tool installation cannot complete in this execution environment. The existing public repository's GitHub Actions branch build is used to compile with free hosted tools; no billing change is made. Local Python is available through the bundled runtime, not Windows' nonfunctional Python alias.

## Installation

Android APK: copy the verified `Gaming-Genius-0.1.0-internal-debug.apk` to an Android 8+ device, allow that source to install apps, install, then turn the source permission off. Open GG and select OPEN GAMING GENIUS. A compatible browser must be installed. Version is 0.1.0 / versionCode 1 / applicationId my.gaminggenius.app.

Android PWA: open the **approved HTTPS preview** in Chrome and use Install / Add to Home screen. Desktop localhost preview is secure-context capable, but localhost on a phone points to that phone, not this PC. For USB Android testing, a configured adb can forward port 4173; adb is currently absent.

iPhone / iPad PWA: Safari → Share → Add to Home Screen → Add. Installation and authentication on real iOS hardware remain pending. Splash rendering is OS-dependent; manifest colors and Apple touch icon are provided, not a claim of a custom native iOS splash implementation.

No externally accessible HTTPS preview has been deployed. The /download page and QR are not exposed on production. A phone-install QR should be generated only after the internal HTTPS hostname is approved; do not print a localhost QR.

## Source inspection and compatibility inventory

| Area | Existing entry points / dependencies | Inspection / acceptance |
|---|---|---|
| Public home, events, calendars, rankings, results, records | index.html, app.js, ranking.js, data/*.json, calendar.html, public-calendar.js | Existing modules preserved. Read-only browser smoke passed for 18 route/viewport combinations; full workflows remain pending. |
| Account, Google/email login, registration, profile, claims, recovery/logout | member-test/index.html, app.js, api.js, google-auth.js, auth-callback.js, auth-storage.js | Supabase PKCE and original sessionStorage retained. Google OAuth stays in trusted browser. Full real-account tests pending. |
| Shop, cart, checkout, inventory, order history | shop.html, shop-cart.mjs, shop-checkout.mjs, gg-shop | Frontend preserved. No sandbox credentials/config identified; no payment initiated. |
| PS5, Switch, simulator, rooms, history/capacity | member-test/booking*.mjs, gg-official-floor.mjs, gg-shop, RPCs | Business logic unchanged. Payment/concurrency tests pending isolated test backend. |
| PosPal registration, TAC, balance, recharge, transactions | member-test/join.*, wallet.*, gg-member*, gg-pospal | Same API/phone rules. No SMS/recharge test sent. |
| GTA pass purchase and voucher redemption | member-test/gg-play-pass/*, gg-passes | Purchase and TAC redemption preserved. Pending sandbox/physical device tests. |
| Camp parent/child photos, check-in/out, email | weekend-camp.*, member-test/camp-*, gg-camp | Existing private access, parent email mapping, RLS migrations and staff checks retained. No child data viewed/changed. |
| Admin / staff / equipment / reports | member-test/admin*, simulator*, gg-station-controls.mjs | Existing server authorization/MFA retained. No physical device control attempted. |
| Live streaming / external community / Maps | live.html, live.mjs, site-shell.mjs, data/links.json | Original URLs retained; native app/browser handoffs require device tests. |
| Existing tournament tooling | tournament-preview.html, judge.*, gg-source | Retained without extension. No new Challonge/queue/scoring engine. |

Backend discovery: frontend references gg-camp, gg-passes, gg-pospal, gg-shop, gg-source and gg-tac-pilot plus database RPCs. Current repository includes the gg-camp function and six camp migrations, **not the full source/export of every deployed service/schema**. Inspecting these files is not a full live database/API audit. No production schema, secrets or permissions were changed.

Hosting: existing GitHub Pages repository main/root and gaminggenius.my CNAME retained. Supabase project fpogdariltzvqzbhrhnl remains the configured backend. Source config comment calls it a local test runtime, but these are existing public site endpoints; do not assume the comment means a sandbox.

## Tests and limitations

- Six new focused tests cover cache allowlist, bypass of mutations/APIs/payments, 503 offline fallback, network navigation, manifest and no WebView/unnecessary permissions. Passed locally.
- Existing suite: 43 tests including the six new tests, 33 passed / 10 failed in the initial text-only snapshot. A separate unmodified-source baseline has exactly the same 10 failures (27/37 passed). Some failures depend on missing binary media; others hard-code old Halloween/Elmina events and old season totals. No new failure in this comparison; do not report the old failures as passing.
- Browser smoke script visits public/login/booking/pass/join/camp/live pages at 390×844 and 1440×900, measures overflow, records runtime errors, and verifies offline fallback. It never submits forms or initiates payments. These checks are not full transaction acceptance.
- Desktop/mobile Chromium automated smoke: 18 route/viewport combinations passed, no horizontal overflow or pageerror observed. This is not a manual visual review; physical device testing remains pending. Android APK, Android PWA and iOS PWA: **Pending Physical Device Testing** for every login, logout, account/profile, member balance, ranking, tournament registration/history, shop/inventory/orders, booking, FPX redirect/callback/status/failure, TAC, uploads/photos, keyboard, rotation, external link, back navigation, admin/staff/MFA and child access flow.
- Payment sandbox/Test Mode is not configured in supplied sources. Sandbox credentials/backend and bank-return testing must be arranged before marking payment tests passed. Never use a live RM1 transaction as an unauthorized substitute.
- Download APK version, size and SHA256 remain unavailable on the page until an actual verified build exists. The launcher displays its native version; automatic native APK replacement is not implemented.
- Installed-state detection applies to browser standalone mode; a website cannot reliably detect a separate APK installation without additional verified association. No misleading claim is made.
- No automatic web update reload during payment; user must explicitly activate an available update. Offline functionality is a notice, not cached transactions or offline bookings.

## Rollback

Nothing was deployed to production. Stop the local server and uninstall the debug APK to end this beta. For the preview browser only, remove the service worker and caches whose names start `gg-app-static-`; do not clear unrelated account storage as a blanket fix. Delete the added mobile/android/download/manifest/sw files or discard this feature branch. PWA changes are generated by prepare-pwa.mjs only in the internal preview, so existing production HTML, backend, data and account rules do not need rollback. Never merge this branch to main or change Pages source without Owner approval.
