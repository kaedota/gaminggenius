# GG Battle Room — independent development preview

Start with [the Phase A report](docs/PHASE-A.md). This is an isolated, explicitly labelled demo with a prepared existing-GG-Auth adapter, dynamic Stadium configuration and moderated chat. It is not a production rollout and does not replace the Tournament engine.

## Local development

From this directory: `node --test tests/*.test.mjs`, then `node server/preview.mjs`. Local preview: `http://127.0.0.1:4187/battle-room/`. The database runtime reuses the existing local PGlite dependency; CI sets `PGLITE_MODULE` to the same version, 0.3.14. Real GG Auth helpers are inherited from main's `/member-test/` paths and were not changed.

The CI workflow publishes an expiring HTTPS preview only after functional, browser and synthetic service-load checks pass. Its synthetic role picker, fixture tournament adapter and source tables are development tools and must never become production authorization or a second real tournament system.

## File map

- `index.html`, `style.css`, `app.mjs`: lobby, compact/collapsible Stadiums, separate personal call, chat, basic emote picker and preview controls.
- `stadiums.mjs`: count-independent configuration and public/personal projection; stable IDs and safe busy-state rules.
- `chat.mjs`: server-side validation, read-only/age protection and public message projection.
- `server/auth.mjs`: existing GG Auth validation; no client-provided staff role.
- `server/service.mjs`: room permissions, paging, moderation, idempotency, CAS and source-outbox delivery.
- `server/source-adapter.mjs`, `fixture.mjs`, `seed.mjs`: explicitly synthetic tournament adapter and fixtures, not production Challonge.
- `server/db.mjs`: isolated PostgreSQL runtime; no production key.
- `server/http.mjs`: exact static allowlist and API boundary. Does not serve DB/source/config files.
- `server/browser-check.mjs`, `load-check.mjs`, `tests/`: independent checks and honest scope labels.
- `server/preview-session.mjs`: free, expiring HTTPS test host; no payment/recharge keys.
- `../supabase/migrations/20261210_battle_room_DRAFT.sql`: DRAFT private schema only, not applied.

Rollback for this delivery is stopping the preview. Production main, existing schema, ranking, payment, booking, Challonge and the separate mobile-app branch are untouched. Advanced emote management, honours, OBS, real production source wiring and physical app/soak tests remain future phases; see the report.
