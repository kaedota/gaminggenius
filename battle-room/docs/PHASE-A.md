# GG Battle Room — Phase A delivery record

Date: 10 December 2026, Malaysia. Branch: `feature/gg-battle-room`.

## Baseline and isolation

Inspected production `main` at `be18627caedf529bcc7c4edf0a84096d9e352dc9`, PWA branch at `29604c616b2b8b2a6a422d135fee9cc49d52ea25`, current GG Auth helpers, Judge/Challonge UI, ranking entry points, and the existing local tournament/call-up work. The separate feature branch starts at production main and adds only Battle Room files, its isolated test workflow, and a DRAFT migration. No existing website, ranking rules, PWA/APK files, payment, booking or POS integration is replaced.

## Implemented in the isolated version

- A compact Battle Room lobby with public spectator reading, chat as the main area, fixed composer, reply support, latest-message indicator, bounded history paging and bounded DOM.
- Existing GG Supabase client and tab-scoped auth storage reused for email/password login. Server validates the bearer token with existing GG Auth and reads `gg_session`/`gg_dashboard`; browser-provided role, nickname and age flags are not authoritative. No independent account credentials or user account system is created.
- Room participation permissions are separate from account identity. Unknown age/permission defaults to read-only; only verified staff with MFA can record adult verification or guardian approval. Demo identities are explicitly synthetic and only available in the preview server.
- Stadium quantity 1–12 in the current Admin UI. Stable Stadium IDs, editable positive numbers, active/available state, primary Judge, backup Judge and a separate Judge roster. The underlying config/model has no fixed 12/16/20 ceiling; 16, 20 and 40 have been exercised. The per-command work bound is 256 additions/removals, not a total tournament limit.
- Stadium cards contain only number, Player A, VS and Player B. Grey assigned/idle, red called, personal gold based on trusted entry mapping, blue started. Completed matches immediately project as an empty grey Stadium. Gold is never stored as a database status.
- Collapsible grid; personal Stadium call remains outside the collapsed element. No background or lock-screen push is claimed.
- Manual assignment only. Occupied Stadiums cannot be disabled, removed or made unavailable; authorized, explicitly confirmed transfer preserves the match. Live primary-Judge changes require handover confirmation. Judge roster size is independent of Stadium quantity.
- Isolated event-scoped text and basic ID-based GG/Battle emoji catalog, recent emotes, multilingual plain text, retry-safe request IDs, slow mode, duplicate protection, external-link/contact blocking, basic profanity screening, reports, delete, mute, temporary/permanent ban backend, moderation audit and archive.
- Real heartbeat-derived active room identities, deduplicated across devices for a logged-in account. TTL 75 seconds. Room identities are not slots, unique registered players or stream viewers. No fake conversations or online numbers are seeded.
- Preview tournament adapter owns all match transitions. Chat reads its projection. Actual production tournament writes are deliberately rejected until the existing Tournament Control adapter is connected. Demo score buttons are labelled PREVIEW and do not write Challonge.
- Preview tournament events enter a source-side outbox. A simulated chat-table outage does not roll back a call; after recovery the system message is delivered once. This validates the isolated integration boundary, not the live Challonge deployment.

## Checks completed locally

16 tests passed: quantities 1–12/16/20/40, personal colours, blue and reset, busy Stadium protection, renumber/handover, permission/MFA, authenticated and age-protected chat, retries and stale config conflicts, message moderation, heartbeat identity counting, source/chat failure isolation, cross-tournament separation, independent 14-Judge roster, bounded paging and archive.

Synthetic service benchmark uses the existing isolated PGlite PostgreSQL runtime and 500 explicitly synthetic slots. It is NOT production HTTP/Supabase, real phones, 500 real people or a two-day soak test. Latest local results:

| Synthetic users | Heartbeat + state pair P95 | Text/emote burst P95 | Peak process RSS |
|---:|---:|---:|---:|
| 50 | 256 ms | 168 ms | 314 MiB |
| 100 | 446 ms | 314 ms | 329 MiB |
| 200 | 860 ms | 614 ms | 372 MiB |
| 500 | 2163 ms | 1530 ms | 383 MiB |

Latest-message page remains at 60 records, DOM at 120. Current polling is approximately 2.5 seconds while the page is active. Background browsers may throttle it. Production capacity must be measured on the eventual authenticated backend; these measurements cannot establish that Supabase Free can host 500 concurrent users. Prefer event subscriptions, shared projections and larger backoff for idle spectators if measured production capacity requires it; do not buy infrastructure without approval.

## Browser evidence and preview

Initial workflow browser checks passed in Android Chromium and iPhone WebKit engine profiles: Admin quantity 12, text delivery, baseline emote delivery, spectator red versus participant gold, collapsed grid retaining Stadium 05 personal call, blue start, grey completion/result message, and 320/390/768/1440 widths without horizontal overflow. These are automated engines, not physical APK/PWA devices. The final amended commit's browser results and preview URL are recorded separately after its workflow completes.

Final tested source: `833705386314c6b0f8de1425ef5b5247b1719d2f`. [Workflow run 48360292110](https://github.com/kaedota/gaminggenius/actions/runs/48360292110) completed its functional/browser/load verification step successfully and then continued hosting the preview. [Download verification screenshots and JSON reports](https://github.com/kaedota/gaminggenius/actions/runs/48360292110/artifacts/16312343422).

Actual HTTPS preview: https://documentary-spatial-giants-mill.trycloudflare.com/battle-room/?tournament=weekly-preview

Approximate expiry: **10 December 2026, 02:55 MYT**. This is not a permanent production URL. Page was opened and visually inspected through CUA; it connected, Admin changed quantity from 6 to 12, all 12 Stadiums appeared, and an explicitly labelled TEST ONLY message was sent successfully. The page was restored to spectator mode for handoff. No real account credentials were entered by the agent and no real-account login was marked Passed.

Preview uses an ephemeral free HTTPS tunnel on a GitHub Actions runner. It serves an explicit file allowlist and no server source/DB/config secrets. Synthetic identity switching is for this isolated environment only, never production authorization. Actual GG login is a separate option; real accounts remain read-only until staff approval and are not automatically matched to demo names.

## Not completed / not marked Passed

- Manual real-account login, existing Google login, existing staff MFA UX and physical iOS/Android installed-app acceptance.
- Production backend/RPC, final source Tournament Control/Challonge read/write adapter, live staff directory, or a production database deployment. Source fixture storage is explicitly separate and never deployed as a second tournament engine.
- Full 500-user network/HTTP load, database-host load, disconnect storm, 48-hour Mall-event soak, actual APK/PWA and OBS stability.
- Dynamic PNG/WebP Emote Manager/upload validation, player-photo consent workflows, reactions, original player artwork, Champion image composition/unlocks, Top 8 badges/unlocks and result corrections. Baseline emoji emotes do not mean Phase B is complete.
- OBS overlay and broadcast moderation UI. No fake OBS URL or unreviewed chat broadcast is provided.
- Advanced analytics, emote usage reports and unique remote-participant attribution.
- Full moderation policies for every language; basic filters supplement staff moderation rather than replacing it. Serious abuse still needs human review.

## Database and rollback

`supabase/migrations/20261210_battle_room_DRAFT.sql` is a private-schema DRAFT ONLY; it has not been applied or production-validated. All tables have RLS enabled, no anonymous/authenticated table grants or write policies, no new user accounts, and rooms disabled by default. Production adapter/RPC mapping and source event queue integration are prerequisites before applying it. Preview DB has `br_` tables plus clearly marked fixture-source tables and is not a production migration.

No production rollback is necessary because no deployment occurred. Stop the preview workflow or let it expire to close the temporary service. Delete neither existing production data nor the earlier tournament project. The branch can be retained for the next phase. Future formal rollout must use the room feature flag, disable room writes independently, and preserve the core tournament, ranking, payment and booking services.

## Chat-first compact revision — 10 December

Source `3108cb292bf62df68cffd80a2426b06bde66434f` changes only the lobby HTML/CSS/JS and its browser acceptance script. Stadiums now default to collapsed; the user can expand/collapse and the choice is remembered. When the authenticated participant is called, the entire summary bar becomes gold with the exact Stadium number. It remains gold while collapsed, without a second large banner taking chat space. Once the Judge starts the match, the personal gold summary clears and the expanded Stadium projects blue.

[Run 48371161130](https://github.com/kaedota/gaminggenius/actions/runs/48371161130) completed functional/load/browser verification successfully. Chromium and WebKit each verified default collapse, chat occupying over 60% of a 390×844 viewport, gold Stadium 05 summary, expand/collapse, preference surviving reload, live text/emote delivery, blue start and completion reset. These remain browser-engine checks, not real phones. [Screenshots and JSON evidence](https://github.com/kaedota/gaminggenius/actions/runs/48371161130/artifacts/16317262352).

Earlier preview URLs in this report are historical and were replaced when the isolated runner restarted. Production was not deployed.

Latest compact-layout preview: https://laughing-coupons-kick-bought.trycloudflare.com/battle-room/?tournament=weekly-preview

Expires approximately **10 December 2026, 03:52 MYT**. Opened and visually checked through CUA: the Stadium section starts collapsed as a single compact bar and chat uses the main screen space. Provider startup was delayed by rate limiting; bounded retries observed the waiting intervals, and the preview subsequently became reachable. This is still the isolated test site, not production.
