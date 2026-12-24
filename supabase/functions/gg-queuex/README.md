# GG Live, Glory Go and QueueX

For the selected event, share the QueueX link directly or use the same link from GG Live and Glory Go. Players register once on QueueX. Staff manage withdrawals and waitlists there too. Only an upcoming event marked open and below capacity offers the signup action. Test controls do not submit registrations. This preview keeps QueueX in charge of the event, player accounts, calling, judging, standings and profile history. GG never submits results to QueueX. The optional spectator board on live.html stays off by default. A separately provisioned Glory Go room adds GG chat, emotes, moderation, selected tournament entry highlights and a read-only floor. Existing native tournaments, registration, payments and GG season rankings are independent.

## Offline evaluation

From the repository root, use Node 22 or newer and a loopback HTTP server.

```sh
node --test tests/queuex*.test.js tests/qx-roster.test.js
python3 -m http.server 8000 --bind 127.0.0.1
```

* Open [Glory Go](http://127.0.0.1:8000/glory/qx-preview.html). Switch between a spectator and a linked player. Try moving the match, starting, finishing, looking at standings and resetting. The simulated controls and local chat exist only on this page. It shares projection and floor rendering code with the actual integration.
* Open [GG Live](http://127.0.0.1:8000/live.html?queuex=demo#queuex-board) and scroll below the stream. Switch between live, upcoming, completed and offline. The existing stream may load. Both demos use fictional players and make no QueueX requests.

## Staging with the host

1. Follow the [QueueX quick start](https://developers.queuex.co/docs/quick-start). Use a separate TEST event in an isolated preview with fictional players, including a guest, a second slot and two identical display names. Use the event ID from the host API, not a URL slug. Set GG_QUEUEX_API_KEY and GG_QUEUEX_EVENT_ID in a trusted operator environment. Keep every key, signing secret and database credential outside web files, Git, screenshots and chat. Use events:read and matches:read for the board and add players:read for the server roster job and private roster tools.
2. Run `node tools/qx-roster-check.mjs` privately. Use `--b4` only for a verified official B4 event. Verify unlinked primary entries in QueueX and repeat once attendance is final. The estimate is based on registered and checked-in rows grouped by main entry. It cannot verify who attended, provider eligibility or player history. Check the [profile rules](https://docs.queuex.co/players/profile-and-following/) and the official event result before promising points. GG identity binding only changes GG alerts.
3. Once per event, even with zero signups, run `node tools/qx-prepare-room.mjs /absolute/private/new-room.sql` in the same environment. It prints a fresh room UUID, creates a private SQL file outside the repository and runs no SQL. The SQL contains reversible aliases and entry IDs. Protect the file, review it and apply only to an isolated staging database with existing GG Glory migrations. Dispose of it securely after import. Use fresh rooms for each event and environment. Keep this same room for all further roster changes. Do not schedule the provisioning script.
4. Configure the staging Edge Function secrets GG_QUEUEX_API_KEY, GG_QUEUEX_EVENT_ID, GG_QUEUEX_ROOM_ID (new UUID) and GG_QUEUEX_WEBHOOK_SECRET. Configure the roster scheduler below before accepting signups. Use the staging project's own SUPABASE_DB_URL. Deploy the preview gg-glory and gg-queuex functions together on staging. Keep existing gg-glory authentication and access controls. Only gg-queuex requires public access with JWT verification disabled for anonymous GET and provider POST. GET discloses only the selected public event board. Signed POST uses the pinned event, mode and room, with no caller-selected database target. Register the HTTPS URL ending in /functions/v1/gg-queuex according to [Webhooks](https://developers.queuex.co/docs/webhooks). Subscribe to match.called, match.started, match.completed, event.started, event.completed, event.cancelled and standings.final.
5. In a separate staging site configure the existing client for staging and allow its specific origin in board.mjs. Use /battle-room/?tournament=ROOM_UUID. Test rooms require a verified owner or admin with MFA. Check chat, moderation and manual entry binding. Verify both slots by ID before associating a GG account. Never match by name. Browser alerts appear in the open room only. QX rooms disable GG scoring, pairing, upstream sync and duplicate call push.
6. In QueueX call a match, change stadium, start play, score once and complete. Compare the queue, chat, player highlights, scores and final standings directly against the provider. Replay deliveries and test network loss. Verify that other GG rooms work normally. If testing GG Live, set the section's data-queuex to on only on staging. Confirm that the test label, event link and attribution are correct. Test data cannot establish real profile credit.
7. Before live use, confirm commercial terms, live access, webhook availability and capacity with QueueX. Verify real primary account credit and the official ranking outcome in a small approved live event before relying on it at scale. Separate approval is needed to deploy to the live site. To roll back, stop the roster schedule, disable webhook delivery, archive the GG room, turn off the spectator section, remove the integration secrets and restore the prior GG revision. The tournament remains operable on QueueX.

## One-way registration sync

On staging, set GG_QUEUEX_ROSTER_SECRET to an independent random token of at least 32 bytes encoded as hex. Keep it separate from the webhook secret and provider keys. Use a trusted scheduler to POST to `/functions/v1/gg-queuex/roster-sync` every minute with that value in the `x-gg-roster-secret` header. The function ignores request parameters and uses its configured event ID and room. No browser session or open tab is necessary. No scheduler is active just from publishing this branch.

One option is [Supabase Cron and pg_net](https://supabase.com/docs/guides/functions/schedule-functions). In an isolated project with restricted access to the HTTP request queue, store the staging project URL without a trailing slash as `gg_qx_project_url` and the dedicated scheduler token as `gg_qx_roster_token` in Vault. Never use the provider key or a database administrator credential in this job. Install once during staging setup.

```sql
select cron.schedule('gg-qx-roster', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='gg_qx_project_url')
           || '/functions/v1/gg-queuex/roster-sync',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-gg-roster-secret',(select decrypted_secret from vault.decrypted_secrets where name='gg_qx_roster_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 45000
  );
$job$);
```

Check the HTTP response, since a successful cron dispatch alone does not confirm a roster update. A 200 response reports only `changed` and the active entry count `entries`. A 403 indicates an invalid scheduler token. On 503 check server settings, provider permissions, event visibility, rate limits and the room state. Stop the job when the event ends or before changing the pinned event with `select cron.unschedule('gg-qx-roster');` and confirm outstanding requests have finished.

During rehearsal add a player, an extra slot and a waitlisted player on QueueX. Check the GG staff binding list after a successful poll. Rename a player, withdraw one slot and promote the waitlisted player on QueueX. Verify that the same GG room, chat, other bindings and calls are retained. Every registered or checked-in slot has its own entry ID. Check-in itself remains in QueueX. Fully removed entries require a matching active count when no explicit withdrawal is returned. Failed or incomplete reads leave the previous roster intact. A removed slot loses its room-local alert binding and the change is audited. A new or returning slot needs explicit identity verification for GG alerts. This job never creates GG accounts or imports payments, rankings or personal profile history.

## Test and ranking checks

The read-only host test returned a 200 response for the event list, event details, matches, standings and queue. An unstarted event had zero entries, two open stadiums and no matches or standings. The preview shows the entry count and unoccupied stadiums before play. The public feed suppresses pairings until both the event and the queue are live. During kickoff the authenticated Glory Go room can already show fresh signed call and start notices on known idle stadiums. While displaying those notices it hides the cached signup link and standings. A rehearsal with empty results does not verify match delivery, leaderboard points or profile history.

A test event can report `visibility=public` and `counts_for_rankings=true` before it starts. Keep the test label determined by key mode. Do not use either field to announce credit, expose an unlisted test link on the live site or infer player history. QueueX excludes test matches from win/loss records and test events from leaderboard points.

For real events, count each player once for participation thresholds. The [1.3.0 release notes](https://docs.queuex.co/start/whats-new/) and [profile rules](https://docs.queuex.co/players/profile-and-following/) specify that all eligible slots contribute to a profile. Only the best slot per event contributes to the leaderboard. This supersedes the conflicting first-slot guidance in the payments guide. Verify [event eligibility](https://docs.queuex.co/players/rankings-and-leaderboards/) after completion.

## Operational limits

The integration is configured for one public event at a time. Test chat access is restricted, but the public board can show the test roster in pairings, so only use fictional test data. No polling of personal profiles or automatic import of past GG results is included. Signed changes can bridge up to 30 seconds of queue lag. Official calls stay with the judge. The floor polls roughly every 15 seconds in the foreground and the native room checks for chat updates roughly every 3.5 seconds. The queue includes at most 25 waiting matches. A foreground Glory Go room schedules its next read using the remaining cache time from the board response. During a webhook outage a short call can be missed. The board displays score snapshots and can skip intermediate scores. The chat can accept one delayed final result for a known unfinished match timestamped in the last minute before event completion without reopening a stadium.

Each warm worker caches upcoming event details (including signup counts), the live queue and live standings for 15 seconds. The idle stadium list, live or completed event details and final standings are cached for 60 seconds. GG Live checks upcoming and live events about every 15 seconds in the foreground. This interval does not guarantee end-to-end latency. Visibility changes may take up to a minute to propagate. Workers do not share a cache. Check aggregate request volume before a large event. Webhook receipts and room updates are transactional. A missing signature, invalid mode, stale call, wrong event, private event or mismatched room cannot be used to issue a new call.

See the [API reference](https://developers.queuex.co/docs/reference), [limits](https://developers.queuex.co/docs/errors-and-limits) and [display rules](https://developers.queuex.co/docs/rules).
