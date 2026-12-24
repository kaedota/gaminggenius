# GG Live, Glory Go and QueueX

Share **[gaminggenius.my/glorygo](https://gaminggenius.my/glorygo)** for every tournament. Staff publish an event under Gaming Genius Station on QueueX and handle sign-ups, stadiums, calls, scoring and results there. The Glory Go spectator page opens the only live room automatically or lists simultaneous sessions, upcoming events and the latest four completed events. Use **All events** in a room to return to the list. Spectators need no GG account to watch. GG login and existing chat permissions still apply to posting. The stadium display and chat notices reflect observed QueueX calls. No second score entry, per-event setup, duplicate registration, Challonge access or paid-entry handling is required in Glory Go. GG season rankings remain separate.

## One-time deployment for automatic discovery

1. In the GG environment with the existing Glory Go schema, apply `supabase/migrations/202612240001_queuex_cache.sql` and then `supabase/migrations/202612240002_queuex_rooms.sql`. Both create private tables. Preserve the existing Auth, database, VAPID and other GG settings.
2. In Supabase Edge Function secrets set `GG_QUEUEX_AUTO_HOST=gaminggenius` and `GG_QUEUEX_API_KEY` to a fresh live **host** key for Gaming Genius Station with only `events:read` and `matches:read`. Keep secrets off GitHub and out of the browser. No pinned event or room ID, roster job, webhook or additional anonymous function is needed. The `gg-glory` server verifies the host slug and live mode before scanning the event list.
3. Deploy `gg-glory` with its existing gateway configuration and the imported `gg-queuex` modules. From the approved site origin verify an anonymous POST of `{"scope":"glory","action":"queuex_events"}` with the GG public API header. Expect 200 and an event list, possibly empty. A 503 indicates the source is unavailable or disabled. Publish the static `glorygo/`, `battle-room/` and related `glory/qx-*` assets together after verifying the backend. Check that the bare path `/glorygo` resolves to `/glorygo/index.html` including via directory redirect. Keep `/mega`, native GG rooms, payments and rankings unchanged.
4. Only public upcoming, live and recently completed events from the approved host are visible. The first request after expiry checks QueueX, at most once a minute per host in normal operation. No browser must stay open between events. With no viewers there is no background traffic. The upstream list can lag by several minutes. Test mode, private events, cancelled events, drafts and code-only events are excluded. The chat room is keyed by stable QueueX event ID, independent of names and changing slugs. A complete refresh withdraws rooms that fall out of the list without deleting chat. A failed or incomplete scan cannot retire rooms. The public list fails closed when no fresh data is available.
5. Verify two simultaneous public sessions, a return to the list, the actual share sheet, a stadium call, live points, correction and final results from a guest phone. Check a private or cancelled fixture against both the hub and its old link after the next successful scan. Run synthetic events on an isolated test project only. For rollback restore the prior static release and function and remove the auto host setting. Keep private data intact. Judge and MC workflows remain in QueueX.

## Offline evaluation

From the repository root, use Node 22 or newer and a loopback HTTP server.

```sh
node --test tests/queuex*.test.js tests/qx-roster.test.js
python3 -m http.server 8000 --bind 127.0.0.1
```

* Open [Glory Go](http://127.0.0.1:8000/glory/qx-preview.html). Switch between a spectator and a linked player. Try moving the match, starting, finishing, looking at standings and resetting. The simulated controls and local chat exist only on this page. It shares projection and floor rendering code with the actual integration.
* Open [GG Live](http://127.0.0.1:8000/live.html?queuex=demo#queuex-board) and scroll below the stream. Switch between live, upcoming, completed and offline. The existing stream may load. Both demos use fictional players and make no QueueX requests.

## Optional isolated, manually pinned test room

1. Follow the [QueueX quick start](https://developers.queuex.co/docs/quick-start). Use a separate TEST event in an isolated preview with fictional players, including a guest, a second slot and two identical display names. Use the event ID from the host API, not a URL slug. Set GG_QUEUEX_API_KEY and GG_QUEUEX_EVENT_ID in a trusted operator environment. Keep every key, signing secret and database credential outside web files, Git, screenshots and chat. Use events:read and matches:read for the board and add players:read for the server roster job and private roster tools.
2. Run `node tools/qx-roster-check.mjs` privately. Use `--b4` only for a verified official B4 event. Verify unlinked primary entries in QueueX and repeat once attendance is final. The estimate is based on registered and checked-in rows grouped by main entry. It cannot verify who attended, provider eligibility or player history. Check the [profile rules](https://docs.queuex.co/players/profile-and-following/) and the official event result before promising points. GG identity binding only changes GG alerts.
3. Once per event, even with zero signups, run `node tools/qx-prepare-room.mjs /absolute/private/new-room.sql` in the same environment. It prints a fresh room UUID, creates a private SQL file outside the repository and runs no SQL. The SQL contains reversible aliases and entry IDs. Protect the file, review it and apply only to an isolated staging database with existing GG Glory migrations. Dispose of it securely after import. Use fresh rooms for each event and environment. Keep this same room for all further roster changes. Do not schedule the provisioning script.
4. For the spectator-only path, apply `supabase/migrations/202612240001_queuex_cache.sql` after the existing Glory Go migrations. Provision GG_QUEUEX_API_KEY, GG_QUEUEX_EVENT_ID and GG_QUEUEX_ROOM_ID on staging. Deploy gg-glory with the imported gg-queuex modules. Preserve existing access checks. No public gg-queuex endpoint, JWT change, signing secret or scheduler is needed to display calls and scores. The server reads only the configured public event via QueueX GET requests. Missing configuration, a room mismatch or an unavailable shared cache disables the board without disabling the chat.
5. Use an isolated preview configured for staging with the correct allowed origin and project. Open `/battle-room/?tournament=ROOM_UUID`. Test rooms require a verified owner or admin with MFA. In a public live room, guests can watch without a GG account. Chat posting still requires GG permission. If personal highlights are needed, refresh entries and verify account bindings individually by entry ID. Never match by name. QX rooms disable GG scoring, pairing, upstream sync and duplicate call push.
6. In QueueX call a match, change stadium, start play, score, undo and complete. Compare both the floor and chat notices, scores and results with the judge screen. Repeat after losing connectivity and on multiple stadiums before relying on it for an event. A call notice reflects a call actually observed while the room was open. It does not write a second chat message. Regular GG rooms must remain unaffected. If evaluating optional signed deliveries in isolation, consult [Webhooks](https://developers.queuex.co/docs/webhooks) and provision the dedicated webhook secret. Keep unverified delivery paths disabled.
7. Before live use, confirm commercial terms, live access and capacity with QueueX. Verify real primary account credit and the official ranking outcome in a small approved live event before relying on it at scale. Separate approval is needed to deploy to the live site. To roll back, stop the roster schedule, disable webhook delivery, archive the GG room, turn off the spectator section, remove the integration secrets and restore the prior GG revision. The tournament remains operable on QueueX.

## Optional one-way registration sync

This separate workflow is unnecessary for general spectators. Only enable it in an isolated environment with the optional gg-queuex function and matching gateway authorization. The following scheduler example assumes an independently protected endpoint that accepts the scheduler secret.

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

The automatic directory and the optional pinned test adapter both read one event per room. Staff use QueueX for the authoritative call and score. The foreground room checks for changes about every 3.5 seconds and can wake earlier near a board refresh. Workers share one private database cache per mode, room and event. It holds projected board fields, request deadlines and rate-limit backoff. Private room state, provider headers, credentials and raw responses stay out of this cache. A short lease avoids holding a room transaction while waiting for QueueX. Clean up the matching cache row after archiving the event.

Upcoming event details, live queues and standings have 15-second refresh intervals. Live event details, idle stadiums and final standings can remain cached for 60 seconds. For 2–32 players, a single-page matches feed is checked after an initial five-second offset and at ten-second intervals thereafter. The server validates match, round, stadium and player identity before merging a newer update. Larger or paginated events use the queue and a bounded completed-results lookup. The queue covers up to 25 waiting matches. A late read may miss brief calls or intermediate scores. A missed call is never inferred from a match that has already started.

A single-stadium rehearsal with four fictional players and the standalone preview adapter displayed four calls on both the floor and the chat panel. Observed judge-click to display times ranged from 6.4 to 16.9 seconds. All four final scores matched. Eight of twelve individual score changes were visible. QueueX delivery was not confirmed, so these were polling results. The shared room transport added afterward was tested with simulated provider responses. These measurements do not establish latency for the shared transport or multi-stadium use.

See the [API reference](https://developers.queuex.co/docs/reference), [limits](https://developers.queuex.co/docs/errors-and-limits) and [display rules](https://developers.queuex.co/docs/rules).
