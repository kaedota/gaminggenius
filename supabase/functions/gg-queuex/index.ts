import { createBoard } from './board.mjs';

// Public, read-only projection. No database or member credentials are needed.
Deno.serve(createBoard({
  key: Deno.env.get('GG_QUEUEX_API_KEY') ?? '',
  eventId: Deno.env.get('GG_QUEUEX_EVENT_ID') ?? '',
}));
