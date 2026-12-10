# Glory Go — Challonge source integration (10 December 2026)

## Architecture

Challonge v2.1 is the only competition engine. Glory Go stores editable pre-publication settings and attendance, the verified source snapshot, Judge directory, Stadium assignments, local call/start state, chat and operation receipts. It does not compute independent Swiss pairings, advancement, rankings or placement brackets.

The unrelated independent-engine experiment is archived outside `battle-room/` and is not part of the feature branch or runtime.

## User flow

1. Open `/glory/`. Use existing GG staff credentials and existing MFA for external API work.
2. Open `Challonge 连接设置`, enter the API key yourself. It remains in this isolated server's memory only. Browser form resets immediately; it is never stored in the database, logs or client configuration.
3. Create a draft; enter game, one/two-stage format, groups, group capacity, advancing slots, Swiss rounds, five points settings, final target and placement rank.
4. Add participant entries and mark attendance. Same-person identification requires a Player ID; names are never used as identity.
5. Publish the settings and checked-in entries to a private Challonge test event. A deterministic `ggtest_` source URL identifies it; notifications and open signup are off. Source ID mapping preserves local Player IDs through participant `misc`.
6. Start through Challonge. Read back the generated matches. MC assigns/calls Stadiums in Battle Room; Judges start only their matches and submit scores. Head Judge may score all Stadiums.
7. Finalize Swiss in Challonge, then start the final stage. Placement matches and final ranks come from Challonge.

## Fixed Judge roster

Owner/Admin adds existing verified GG users, a display name and optional Head Judge designation. A Judge can claim an available Stadium before matches, release it when safe, and cannot claim another Judge's Stadium. Membership without a Stadium confers no scoring rights. Claims use the same room revision/transaction so competing claims cannot both succeed. Busy handovers require privileged explicit action.

The preview's synthetic Admin is isolated from real source-bound room writes. Synthetic directory records cannot authorize a real account to submit external scores. All external operations require fresh server-verified GG account identity and MFA. No new account system is introduced.

## Safety and incomplete acceptance

External writes are journaled before the request, read back, and marked verified only after confirmation. Unknown/timeout outcomes stop blind retry and require review. Local CAS/idempotency, cross-Stadium permissions and source boundaries have automated checks. Provider tests use explicit test doubles; they do not demonstrate an actual live Challonge connection.

Actual GG staff login/MFA, API-key permission, real two-stage settings readback, live Swiss advancement, final bracket and placement acceptance remain to be performed with the owner. Optional Challonge voting/predictions/experimental settings are not implemented. Advanced tie-break settings currently remain in the Challonge settings UI and are not silently approximated in Glory Go. Live ranking fields absent from the API display as unknown and link to the source; no independent ranks are invented.

The server is a temporary, isolated GitHub Actions preview. Memory/database contents and key expire with the runner; Challonge events remain in Challonge. This is not a production rollout, persistent production service, or full 500-user/48-hour acceptance. Official rankings, POS, payments, booking and production website are unchanged.

## Reference docs

- https://challonge.apidog.io/running-a-two-stage-tournament-1726921m0
- https://challonge.apidog.io/create-tournament-23619740e0
- https://challonge.apidog.io/bulk-create-participants-23619754e0
- https://challonge.apidog.io/changelog-1734841m0
