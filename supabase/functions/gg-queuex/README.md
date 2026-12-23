# GG Live and QueueX

This preview adds a spectator board below the existing player in `live.html`. It is off by default. The board shows a single public event, its venue queue and event standings. It does not register players, collect payments, notify players, record scores or award GG season points.

## Preview locally

From the repository root, run the following commands.

```sh
node --test tests/queuex.test.js
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local preview](http://127.0.0.1:8000/live.html?queuex=demo#queuex-board) and scroll below the stream. Switch between live, upcoming, completed and offline. The local demo uses fictional players, makes no QueueX or Supabase requests, and is restricted to loopback addresses. The existing YouTube player may still load. Opening the ordinary page without the demo flag leaves the board hidden.

## Provider test before release

1. Use a separate test host or test event per the [QueueX quick start](https://developers.queuex.co/docs/quick-start). Create a test host key with only `events:read` and `matches:read`. In a trusted server environment, identify the test event's ID using the host's `GET /v1/events` response. Do not use its public URL slug.
2. Set `GG_QUEUEX_API_KEY` and `GG_QUEUEX_EVENT_ID` in a staging Supabase project's Edge Function secrets. Keep credentials out of web files, chat, screenshots and Git. Use synthetic data and public visibility for this test. The endpoint is designed for anonymous viewers.
3. Deploy only `gg-queuex` as a [public Edge Function](https://supabase.com/docs/guides/functions/auth) with JWT verification off for this function only. No member tokens, database grants, schema changes or other function changes are needed. Verify its JSON directly in staging. A missing key returns 503. An unlisted or private event yields a null event.
4. In a separate staging copy, point the board at staging through the existing public configuration, allow the specific staging origin in the function and switch the section's `data-queuex` from `off` to `on`. Use the regular page without the demo flag. Confirm that the test event is marked, names and scores match, the attribution links to the right event and failed requests remove stale calls. Check both languages and a two-entry player. No live host approval or deployment is implied by this preview.
5. Before a real tournament, confirm commercial terms, obtain QueueX live approval, test with the expected number of viewers and select the correct public event for each broadcast. Verify that no other host data is shown. Turn the section off again to roll back. Remove the function secrets or disable the function separately to stop upstream access.

## Timing and limits

The server caches the selected event for 60 seconds and the live queue and standings for 15 seconds per warm worker. It coalesces concurrent requests within that worker. Multiple workers do not share the cache. Check aggregate request volume and use a shared cache if necessary for larger events. Event visibility changes can take up to one minute to reach the worker. The browser polls every 15 seconds during play and every minute otherwise. The provider can also delay updates. Follow the judges for official calls. The QueueX queue returns at most 25 waiting matches.

See the [API reference](https://developers.queuex.co/docs/reference), [limits](https://developers.queuex.co/docs/errors-and-limits) and [display rules](https://developers.queuex.co/docs/rules).
