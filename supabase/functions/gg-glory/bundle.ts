// backend/supabase/functions/gg-glory/index.ts
import postgres from "npm:postgres@3.4.7";
import webpush from "npm:web-push@3.6.7";

// backend/supabase/functions/gg-glory/postgres-repo.mjs
function postgresRepository(sql2) {
  return { transaction: (fn) => sql2.begin(async (connection) => {
    await connection.unsafe("SET LOCAL search_path TO gg_glory_private, pg_temp; SET LOCAL statement_timeout='15000'");
    const tx = { query: async (text, values = []) => ({ rows: [...await connection.unsafe(text, values)] }) };
    return fn(tx);
  }), close: () => sql2.end({ timeout: 5 }) };
}

// backend/supabase/functions/gg-glory/json-parameter-types.mjs
var gloryJsonType = {
  to: 3802,
  from: [114, 3802],
  serialize(value) {
    if (typeof value === "string") {
      JSON.parse(value);
      return value;
    }
    return JSON.stringify(value);
  },
  parse: JSON.parse
};

// backend/supabase/functions/gg-glory/core/server/judge-login.mjs
function judgeStaff(actor) {
  return actor?.aal === "aal2" || actor?.role === "judge" && ordinaryLogin(actor);
}
function ordinaryLogin(actor) {
  return actor?.preview === false && actor.aal === "aal1" && actor.emailVerified === true && actor.judgeLoginVerified === true;
}
function judgeCompletion(actor, input) {
  return ordinaryLogin(actor) && ["player", "judge"].includes(actor.role) && input?.operation === "api_score" && input.completeBattle === true;
}
async function resolveJudgeLogin(repo2, actor) {
  if (!actor?.id || actor.preview !== false || actor.role !== "player" || actor.emailVerified !== true || !actor.verifiedEmailHash) return actor;
  const verified = await repo2.transaction(async (tx) => {
    const { rows } = await tx.query(
      `SELECT d.account_id,d.profile,
    EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=u.id AND f.status='verified') AS enrolled
   FROM br_judge_directory d JOIN auth.users u ON u.id=$1::uuid
   WHERE u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND encode(sha256(convert_to(lower(btrim(u.email)),'UTF8')),'hex')=$2
    AND (d.account_id=u.id::text OR (d.profile->>'pending'='true' AND d.profile->>'pendingEmailHash'=$2))
    AND d.profile @> '{"active":true,"synthetic":false,"headJudge":false,"ggEmailLogin":true}'::jsonb`,
      [actor.id, actor.verifiedEmailHash]
    );
    if (rows.length !== 1) return false;
    const entry = rows[0];
    if (entry.profile.pending === true) {
      const locked = await tx.query("SELECT account_id,profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE", [entry.account_id]);
      const p = locked.rows[0]?.profile;
      if (!p?.pending || p.pendingEmailHash !== actor.verifiedEmailHash || p.active !== true || p.synthetic !== false || p.headJudge !== false || p.ggEmailLogin !== true) return false;
      if ((await tx.query("SELECT 1 FROM br_judge_directory WHERE account_id=$1", [actor.id])).rows.length) return false;
      const rooms = await tx.query("SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE");
      await tx.query("UPDATE br_judge_directory SET account_id=$1,profile=profile-'pending'-'pendingEmailHash' WHERE account_id=$2", [actor.id, entry.account_id]);
      for (const { id: id2, config } of rooms.rows) {
        let changed = false;
        for (const s of config.stadiums || []) for (const field of ["assignedJudge", "backupJudge"]) {
          if (s[field] === entry.account_id) {
            s[field] = actor.id;
            changed = true;
          }
        }
        if (!changed) continue;
        config.judges = (config.judges || []).map((j) => j.id === entry.account_id ? { id: actor.id, active: true, headJudge: false, displayName: p.displayName } : j);
        await tx.query("UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2", [JSON.stringify(config), id2]);
      }
    }
    return entry.enrolled === false;
  });
  return { ...actor, judgeLoginVerified: verified };
}

// backend/supabase/functions/gg-glory/edge-handler.mjs
import { createHash as createHash12 } from "node:crypto";

// backend/supabase/functions/gg-glory/core/server/auth.mjs
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
var base = "https://fpogdariltzvqzbhrhnl.supabase.co";
var publicKey = "sb_publishable_GVtoTEZ2FvqIm2wHBhUObQ_X6VGkBJe";
async function authenticateGG(header, { fetchImpl = fetch, skipDashboard = false } = {}) {
  if (!header) return null;
  if (!/^Bearer [A-Za-z0-9_.-]+$/.test(header) || header.length > 12e3) throw Error("AUTH_REQUIRED");
  const headers = { Authorization: header, apikey: publicKey };
  const checkRole = async () => {
    try {
      const r = await fetchImpl(base + "/rest/v1/rpc/gg_session", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}", redirect: "error", signal: AbortSignal.timeout(8e3) });
      if (r.ok) return await r.json();
    } catch {
    }
    return null;
  };
  const userRead = fetchImpl(base + "/auth/v1/user", { headers, redirect: "error", signal: AbortSignal.timeout(8e3) });
  const roleRead = skipDashboard ? checkRole() : null;
  const response = await userRead;
  if (!response.ok) throw Error("AUTH_REQUIRED");
  const user = await response.json();
  if (!user.id || !user.email_confirmed_at) throw Error("VERIFIED_ACCOUNT_REQUIRED");
  let aal = "aal1";
  try {
    aal = JSON.parse(Buffer.from(header.slice(7).split(".")[1], "base64url").toString()).aal || "aal1";
  } catch {
  }
  const account = await (roleRead ?? checkRole());
  const role = account?.user_id === user.id && ["owner", "admin"].includes(account.role) ? account.role : "player";
  let players = [], playersVerified = false;
  if (!skipDashboard) try {
    const r = await fetchImpl(base + "/rest/v1/rpc/gg_dashboard", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}", redirect: "error", signal: AbortSignal.timeout(8e3) });
    if (r.ok) {
      const data = await r.json();
      if (Array.isArray(data.players)) {
        players = data.players.slice(0, 128).filter((p) => typeof p?.player_id === "string" && p.player_id.length > 0 && p.player_id.length <= 100 && !/[\u0000-\u001f\u007f]/.test(p.player_id));
        playersVerified = true;
      }
    }
  } catch {
  }
  const playerProfiles = players.map((p) => ({ playerId: p.player_id, displayName: typeof p.display_name === "string" ? p.display_name.slice(0, 100) : "GG Player" }));
  return { id: user.id, role, aal, emailVerified: true, verifiedEmailHash: typeof user.email === "string" ? createHash("sha256").update(user.email.trim().toLowerCase()).digest("hex") : null, displayName: playerProfiles[0]?.displayName || "GG Member", playerIds: playerProfiles.map((p) => p.playerId), playerProfiles, playersVerified, preview: false };
}

// backend/supabase/functions/gg-glory/core/stadium-names.mjs
var STAGE_TITLE = "\u{1F451} STAGE STADIUM\uFF08\u821E\u53F0\uFF09";
function defaultStadiumLabel(position) {
  if (!Number.isSafeInteger(position) || position < 1) throw Error("INVALID_STADIUM_POSITION");
  if (position === 1) return "STAGE";
  let n = position - 1, letters = "";
  while (n > 0) {
    n--;
    letters = String.fromCharCode(65 + n % 26) + letters;
    n = Math.floor(n / 26);
  }
  return letters;
}
function stadiumTitle(stadium, pad = false) {
  if (stadium?.label === "STAGE") return STAGE_TITLE;
  const fallback = String(stadium?.number ?? "\u2014");
  return "STADIUM " + (stadium?.label || (pad ? fallback.padStart(2, "0") : fallback));
}
function stadiumDestination(stadium) {
  return stadium.label === "STAGE" ? STAGE_TITLE : "Stadium " + (stadium.label || stadium.number);
}

// backend/supabase/functions/gg-glory/push-runtime.mjs
import { createHash as createHash7 } from "node:crypto";
import { Buffer as Buffer2 } from "node:buffer";

// backend/supabase/functions/gg-glory/core/server/push-events.mjs
import { createHash as createHash2 } from "node:crypto";
var DEFAULT_CALL_PUSH_TTL_MS = 9e4;
var hash = (value) => createHash2("sha256").update(JSON.stringify(value)).digest("base64url");
var fail = (code) => {
  throw Error(code);
};
var opaque = (value) => typeof value === "string" && /^[A-Za-z0-9_.:-]{1,200}$/.test(value);
var sideEntry = (match, side2) => match[side2];
var arrived = (match, side2) => match.battle?.arrivals?.[side2] === true || match.arrivals?.[side2] === true;
var time = (value) => {
  const n = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(n)) fail("INVALID_PUSH_TIME");
  return n;
};
var iso = (value) => new Date(value).toISOString();
function context(roomId, match, stadium) {
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(roomId)) fail("INVALID_PUSH_ROOM");
  if (!opaque(match?.id) || !opaque(match.a) || !opaque(match.b) || !opaque(stadium?.id) || match.stadiumId !== stadium.id) fail("INVALID_PUSH_MATCH");
  if (!Number.isSafeInteger(match.callSequence) || match.callSequence < 1) fail("INVALID_PUSH_CALL_SEQUENCE");
}
function bindingFor(bindings2, entryId, accountId) {
  return bindings2.some((binding) => binding.entryId === entryId && binding.accountId === accountId && binding.revoked !== true);
}
function planCallPush({ roomId, match, stadium, bindings: bindings2 = [], operation, now = Date.now(), ttlMs = DEFAULT_CALL_PUSH_TTL_MS }) {
  context(roomId, match, stadium);
  now = time(now);
  if (!Number.isInteger(ttlMs) || ttlMs < 5e3 || ttlMs > 3e5) fail("INVALID_PUSH_TTL");
  if (!Array.isArray(bindings2)) fail("INVALID_PUSH_BINDINGS");
  if (!["open_match", "call", "call_player", "transfer"].includes(operation?.type)) fail("INVALID_PUSH_OPERATION");
  if (operation.type === "call_player" && !["a", "b"].includes(operation.side)) fail("INVALID_PUSH_SIDE");
  if (match.status !== "called" || stadium.active === false || stadium.available === false) return [];
  const sides = operation.type === "call_player" ? [operation.side] : ["a", "b"];
  const recipients = /* @__PURE__ */ new Map();
  for (const side2 of sides) {
    if (arrived(match, side2)) continue;
    const entryId = sideEntry(match, side2);
    for (const binding of bindings2) {
      if (binding.entryId !== entryId || binding.revoked === true || !opaque(binding.accountId)) continue;
      if (!recipients.has(binding.accountId)) recipients.set(binding.accountId, /* @__PURE__ */ new Set());
      recipients.get(binding.accountId).add(entryId);
    }
  }
  return [...recipients].map(([accountId, entries]) => ({
    id: hash(["glory-call-v1", roomId, match.id, stadium.id, match.callSequence, accountId]),
    kind: "match_call",
    roomId,
    matchId: match.id,
    stadiumId: stadium.id,
    callSequence: match.callSequence,
    accountId,
    entryIds: [...entries].sort(),
    createdAt: iso(now),
    expiresAt: iso(now + ttlMs)
  }));
}
function prepareCallPush(intent, { roomId, match, stadium, bindings: bindings2 = [], now = Date.now() }) {
  if (!match || !stadium) return null;
  context(roomId, match, stadium);
  now = time(now);
  if (intent?.kind !== "match_call" || !opaque(intent.accountId) || !Array.isArray(intent.entryIds) || !opaque(intent.id)) return null;
  if (intent.roomId !== roomId || intent.matchId !== match.id || intent.stadiumId !== stadium.id || intent.callSequence !== match.callSequence) return null;
  if (now < time(intent.createdAt) || now >= time(intent.expiresAt) || match.status !== "called" || stadium.active === false || stadium.available === false) return null;
  const waiting = intent.entryIds.some((entryId) => ["a", "b"].some((side2) => sideEntry(match, side2) === entryId && !arrived(match, side2)) && bindingFor(bindings2, entryId, intent.accountId));
  if (!waiting) return null;
  const label = String(stadium.label || stadium.number || "").trim();
  if (!label || label.length > 12 || !/^[A-Za-z0-9 -]+$/.test(label)) fail("INVALID_PUSH_STADIUM_LABEL");
  const url = "/glory/?room=" + encodeURIComponent(roomId) + "&match=" + encodeURIComponent(match.id);
  const tag = "glory-call-" + hash([roomId, match.id, intent.accountId]).slice(0, 28);
  return {
    ttlSeconds: Math.max(1, Math.ceil((time(intent.expiresAt) - now) / 1e3)),
    topic: hash([roomId, match.id, intent.accountId]).slice(0, 32),
    payload: {
      version: 1,
      eventId: intent.id,
      type: "match_call",
      title: "Glory Go \xB7 Your match is called",
      body: "Please proceed to " + stadiumDestination({ label }) + ".",
      roomId,
      matchId: match.id,
      stadiumId: stadium.id,
      stadiumLabel: label,
      url,
      tag,
      expiresAt: intent.expiresAt
    }
  };
}
function pushDeliveryKey(intent, deviceId) {
  if (!opaque(intent?.id) || !opaque(deviceId)) fail("INVALID_PUSH_DELIVERY");
  return hash(["glory-push-delivery-v1", intent.id, deviceId]);
}

// backend/supabase/functions/gg-glory/core/glory/group-plan.mjs
function completeSeedOrder(entries, preferred = []) {
  const remaining = new Set(entries.map((entry) => entry.id));
  const ordered = [];
  for (const id2 of preferred) if (remaining.delete(id2)) ordered.push(id2);
  for (const entry of entries) if (remaining.delete(entry.id)) ordered.push(entry.id);
  return ordered;
}
function groupLabels(count) {
  return Array.from({ length: count }, (_, i) => i < 26 ? String.fromCharCode(65 + i) : "G" + (i + 1));
}
function planGroup(t, command) {
  return planGroups(t, { ids: [command.id], group: command.group });
}
function planGroups(t, command) {
  if (t.status !== "draft" || t.sourceSlug) throw Error("GROUP_PLAN_DRAFT_ONLY");
  if (!Array.isArray(command.ids) || !command.ids.length || command.ids.length > 4096 || new Set(command.ids).size !== command.ids.length) throw Error("INVALID_GROUP_SELECTION");
  const ids = new Set(command.ids);
  if (t.entries.filter((e) => ids.has(e.id)).length !== ids.size) throw Error("ENTRY_NOT_FOUND");
  if (command.group !== "" && !groupLabels(t.groupCount).includes(command.group)) throw Error("INVALID_GROUP");
  for (const entry of t.entries) if (ids.has(entry.id)) entry.group = command.group;
  t.manualGroupPlan = t.entries.some((e) => !!e.group);
}
function moveGroupPosition(t, command) {
  if (t.status !== "draft" || t.sourceSlug) throw Error("GROUP_PLAN_DRAFT_ONLY");
  if (![-1, 1].includes(command.direction)) throw Error("INVALID_GROUP_POSITION");
  const ordered = completeSeedOrder(t.entries, t.seedOrder);
  const entry = t.entries.find((e) => e.id === command.id);
  if (!entry) throw Error("ENTRY_NOT_FOUND");
  const peers = ordered.filter((id2) => t.entries.find((e) => e.id === id2)?.group === entry.group);
  const index = peers.indexOf(entry.id), target = peers[index + command.direction];
  if (!target) return;
  const a = ordered.indexOf(entry.id), b = ordered.indexOf(target);
  [ordered[a], ordered[b]] = [ordered[b], ordered[a]];
  t.seedOrder = ordered;
  t.manualGroupPlan = t.entries.some((e) => !!e.group);
}

// backend/supabase/functions/gg-glory/core/glory/organizer-plan.mjs
function organizerDraft(t) {
  const reference = new Map((t.groupPlanReference || []).map((e) => [e.id, e]));
  const stored = new Map((t.organizerPlan || []).map((e) => [e.id, e]));
  const entries = t.entries.map((e) => ({ ...e, group: stored.get(e.id)?.group ?? reference.get(t.remote?.entries.find((p) => p.id === e.id)?.externalId)?.group ?? "", slot: e.slot || "" }));
  return { ...t, sourceSlug: void 0, status: "draft", entries, seedOrder: completeSeedOrder(entries, t.organizerOrder) };
}
function editOrganizerPlan(t, command) {
  if (!t.sourceSlug || t.remote?.state !== "pending" || t.remote.matches.some((m) => m.status === "complete")) throw Error("NATIVE_DRAFT_ONLY");
  const draft = organizerDraft(t);
  if (command.type === "group") planGroup(draft, command);
  else if (command.type === "group_batch") planGroups(draft, command);
  else if (command.type === "group_position") moveGroupPosition(draft, command);
  else throw Error("INVALID_NATIVE_PLAN_COMMAND");
  t.organizerPlan = draft.entries.map((e) => ({ id: e.id, group: e.group }));
  t.organizerOrder = draft.seedOrder;
  delete t.nativePrepared;
}

// backend/supabase/functions/gg-glory/core/glory/judges.mjs
var fail2 = (c) => {
  throw Error(c);
};
async function hydrateJudges(tx, config) {
  const rows = (await tx.query("SELECT account_id,profile FROM br_judge_directory WHERE profile->>'active'='true'")).rows;
  const judges = [...(config.judges || []).filter((j) => j.id.startsWith("demo-")), ...rows.filter((r) => config.previewOnly === true || !r.profile.synthetic).map((r) => ({ id: r.account_id, displayName: r.profile.displayName, active: true, headJudge: r.profile.headJudge === true, ...r.profile.pending === true ? { pending: true } : {}, ...r.profile.ggEmailLogin === true ? { ggEmailLogin: true } : {} }))];
  return { ...config, judges };
}
async function source(tx, id2) {
  const t = await gloryState(tx, id2);
  if (t) return snapshot(t);
  return null;
}
function judgeDirectory(repo2) {
  return async (action, id2, actor, input = {}) => {
    if (!actor?.id || !actor.emailVerified) fail2("AUTH_REQUIRED");
    return repo2.transaction(async (tx) => {
      const admin = ["owner", "admin"].includes(actor.role) && actor.aal === "aal2", entry = (await tx.query("SELECT profile FROM br_judge_directory WHERE account_id=$1", [actor.id])).rows[0]?.profile;
      if (action === "directory") {
        if (admin) {
          return { canManage: true, judges: (await tx.query("SELECT account_id,profile-'pendingEmailHash'-'ggEmailLogin' AS profile FROM br_judge_directory ORDER BY account_id")).rows, candidates: (await tx.query("SELECT DISTINCT ON(account_id) account_id,profile FROM br_members ORDER BY account_id")).rows };
        }
        if (!entry?.active || entry.pending) fail2("JUDGE_NOT_IN_DIRECTORY");
        return { canManage: false, judges: [{ account_id: actor.id, profile: entry }] };
      }
      if (action === "directory_update") {
        if (!admin) fail2("OWNER_REQUIRED");
        const accountId = input.accountId;
        if (!/^[0-9a-f-]{36}$/i.test(accountId || "")) fail2("INVALID_ACCOUNT_ID");
        const existing = (await tx.query("SELECT profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE", [accountId])).rows[0]?.profile;
        if (actor.preview === true && existing && !existing.synthetic) fail2("DEMO_CANNOT_CHANGE_REAL_DIRECTORY");
        let profile = existing;
        if (existing?.pending && !["activate", "deactivate"].includes(input.operation)) fail2("JUDGE_VERIFICATION_REQUIRED");
        if (input.operation === "add") {
          const member = (await tx.query("SELECT profile FROM br_members WHERE account_id=$1 LIMIT 1", [accountId])).rows[0]?.profile;
          if (!member) fail2("ACCOUNT_MUST_LOGIN_FIRST");
          if (typeof input.displayName !== "string" || !input.displayName.trim() || input.displayName.length > 80) fail2("INVALID_DISPLAY_NAME");
          profile = { ...existing?.ggEmailLogin === true ? { ggEmailLogin: true } : {}, displayName: input.displayName.trim(), active: true, headJudge: input.headJudge === true, synthetic: actor.preview === true };
        } else if (["activate", "deactivate", "head", "judge"].includes(input.operation)) {
          if (!profile) fail2("JUDGE_NOT_IN_DIRECTORY");
          profile = { ...profile };
          if (input.operation === "deactivate") {
            for (const r of (await tx.query("SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE")).rows) {
              const snap = await source(tx, r.id);
              if (r.config.stadiums.some((s) => [s.assignedJudge, s.backupJudge].includes(accountId) && snap?.matches.some((m) => m.stadiumId === s.id && !["complete", "cancelled"].includes(m.status)))) fail2("JUDGE_HANDOVER_REQUIRED");
            }
            profile.active = false;
          } else if (input.operation === "activate") profile.active = true;
          else profile.headJudge = input.operation === "head";
        } else fail2("INVALID_DIRECTORY_COMMAND");
        await tx.query("INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile", [accountId, JSON.stringify(profile)]);
        return { ok: true };
      }
      if (action === "claim") {
        if (entry?.pending || actor.aal !== "aal2" || entry?.active !== true || actor.preview !== true && entry.synthetic === true) fail2("JUDGE_DIRECTORY_AND_MFA_REQUIRED");
        if (entry.headJudge === true) fail2("HEAD_JUDGE_CAN_CONTROL_ALL");
        const row = (await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
        if (!row?.config.enabled) fail2("ROOM_DISABLED");
        if (String(row.revision) !== String(input.expected)) fail2("REVISION_CONFLICT");
        if (actor.preview === true && row.config.previewOnly !== true) fail2("DEMO_CANNOT_CHANGE_REAL_ROOM");
        const config = row.config, snap = await source(tx, id2), busy = (s) => snap?.matches.some((m) => m.stadiumId === s.id && !["complete", "cancelled"].includes(m.status));
        const target = input.stadiumId == null ? null : config.stadiums.find((s) => s.id === input.stadiumId);
        if (input.stadiumId != null && (!target?.active || !target.available)) fail2("STADIUM_UNAVAILABLE");
        if (target?.assignedJudge && target.assignedJudge !== actor.id) {
          const current = (await tx.query("SELECT profile FROM br_judge_directory WHERE account_id=$1", [target.assignedJudge])).rows[0]?.profile;
          const active2 = current?.active === true && (row.config.previewOnly === true || current.synthetic !== true) || (config.judges || []).some((j) => j.id === target.assignedJudge && j.id.startsWith("demo-") && j.active && row.config.previewOnly === true);
          if (active2) fail2("STADIUM_JUDGE_ALREADY_CLAIMED");
        }
        const old = config.stadiums.filter((s) => [s.assignedJudge, s.backupJudge].includes(actor.id));
        if (old.length === 1 && old[0] === target && target.assignedJudge === actor.id) return { ok: true };
        if (old.some(busy) || target && busy(target)) fail2("JUDGE_HANDOVER_REQUIRED");
        for (const s of old) {
          if (s.assignedJudge === actor.id) s.assignedJudge = null;
          if (s.backupJudge === actor.id) s.backupJudge = null;
        }
        if (target) target.assignedJudge = actor.id;
        await tx.query("UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2", [JSON.stringify(config), id2]);
        await tx.query("INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)", [id2, actor.id, "judge_self_claim", target?.id || null]);
        return { ok: true };
      }
      fail2("INVALID_JUDGE_ACTION");
    });
  };
}

// backend/supabase/functions/gg-glory/core/stadiums.mjs
var fail3 = (code) => {
  throw Error(code);
};
function positive(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail3("POSITIVE_INTEGER_REQUIRED");
  return value;
}
function stadiumConfig(id2, number2) {
  positive(number2);
  return { id: id2, number: number2, active: true, available: true, assignedJudge: null, backupJudge: null };
}
function matchAt(snapshot2, stadiumId) {
  return snapshot2.matches.find((m) => m.stadiumId === stadiumId && !["complete", "cancelled"].includes(m.status));
}
function configureStadiums(input, command, snapshot2, judges) {
  const config = structuredClone(input), stadiums = config.stadiums, byId = (id2) => stadiums.find((s) => s.id === id2);
  if (command.type === "quantity") {
    positive(command.quantity);
    if (Math.abs(command.quantity - stadiums.length) > 256) fail3("CONFIG_BATCH_TOO_LARGE");
    if (command.quantity < stadiums.length) {
      const removed = stadiums.slice(command.quantity);
      if (removed.some((s) => matchAt(snapshot2, s.id))) fail3("STADIUM_BUSY");
      config.stadiums = stadiums.slice(0, command.quantity);
    } else for (let n = stadiums.length; n < command.quantity; n++) {
      const number2 = Math.max(0, ...config.stadiums.map((s) => s.number)) + 1;
      const stadium = stadiumConfig(crypto.randomUUID(), number2);
      if (config.stadiumNaming === "stage-alpha") {
        const used = new Set(config.stadiums.map((s) => s.label?.trim().toUpperCase()).filter(Boolean));
        let position = n + 1;
        do {
          stadium.label = defaultStadiumLabel(position++);
        } while (used.has(stadium.label));
      }
      config.stadiums.push(stadium);
    }
  } else {
    const s = byId(command.stadiumId);
    if (!s) fail3("STADIUM_NOT_FOUND");
    if (command.type === "stadium_update") {
      if (Object.keys(command.patch || {}).some((k) => !["number", "label", "active", "available", "assignedJudge", "backupJudge"].includes(k))) fail3("INVALID_CONFIG_FIELD");
      const p = command.patch || {};
      if (p.number !== void 0) {
        positive(p.number);
        if (stadiums.some((other) => other.id !== s.id && other.number === p.number)) fail3("DUPLICATE_STADIUM_NUMBER");
      }
      for (const field of ["active", "available"]) if (p[field] !== void 0 && typeof p[field] !== "boolean") fail3("INVALID_BOOLEAN");
      if (p.label !== void 0 && (typeof p.label !== "string" || p.label.length > 12 || p.label && !/^[A-Za-z0-9 -]+$/.test(p.label))) fail3("INVALID_STADIUM_LABEL");
      if (p.label && stadiums.some((other) => other.id !== s.id && other.label?.trim().toUpperCase() === p.label.trim().toUpperCase())) fail3("DUPLICATE_STADIUM_LABEL");
      const match = matchAt(snapshot2, s.id);
      if (match && (p.active === false || p.available === false)) fail3("STADIUM_BUSY");
      if (match?.status === "in_progress" && p.number !== void 0 && p.number !== s.number) fail3("LIVE_STADIUM_RENUMBER_REQUIRED_TRANSFER");
      for (const field of ["assignedJudge", "backupJudge"]) if (p[field] !== void 0 && p[field] !== null && !judges.some((j) => j.id === p[field] && j.active)) fail3("JUDGE_NOT_IN_ROSTER");
      const next = { ...s, ...p };
      if (next.assignedJudge && next.assignedJudge === next.backupJudge) fail3("SAME_PRIMARY_AND_BACKUP");
      if (match?.status === "in_progress" && p.assignedJudge !== void 0 && p.assignedJudge !== s.assignedJudge && !command.handoverConfirmed) fail3("JUDGE_HANDOVER_REQUIRED");
      Object.assign(s, next);
    } else if (command.type === "stadium_remove") {
      if (matchAt(snapshot2, s.id)) fail3("STADIUM_BUSY");
      config.stadiums = stadiums.filter((x) => x.id !== s.id);
      if (!config.stadiums.length) fail3("AT_LEAST_ONE_STADIUM");
    } else fail3("INVALID_STADIUM_COMMAND");
  }
  return config;
}
function projectStadiums(config, snapshot2, myEntryIds = []) {
  const mine = new Set(myEntryIds), names = new Map(snapshot2.entries.map((e) => [e.id, e.displayName]));
  return config.stadiums.map((s) => {
    const m = matchAt(snapshot2, s.id);
    let colour = "grey";
    if (["called", "in_progress"].includes(m?.status)) colour = mine.has(m.a) || mine.has(m.b) ? "gold" : m.status === "called" ? "red" : "blue";
    const judge = config.judges?.find((j) => j.id === s.assignedJudge && j.active);
    return {
      id: s.id,
      number: s.number,
      label: s.label || null,
      judgeName: judge?.displayName || null,
      active: s.active,
      available: s.available,
      colour,
      matchId: m?.id || null,
      playerA: m ? names.get(m.a) || "TBC" : "\u2014",
      playerB: m ? names.get(m.b) || "TBC" : "\u2014"
    };
  });
}
function personalCall(config, snapshot2, myEntryIds) {
  const mine = new Set(myEntryIds), stadiums = new Map(config.stadiums.map((s) => [s.id, s]));
  return snapshot2.matches.filter((m) => ["called", "in_progress"].includes(m.status) && stadiums.has(m.stadiumId) && (mine.has(m.a) || mine.has(m.b))).map((m) => ({ matchId: m.id, status: m.status, stadiumId: m.stadiumId, stadiumNumber: stadiums.get(m.stadiumId).number, stadiumLabel: stadiums.get(m.stadiumId).label || null, callSequence: m.callSequence || 1 }));
}

// backend/supabase/functions/gg-glory/core/server/room-config.mjs
function newTournamentRoom(count) {
  const config = configFixture(count);
  config.stadiumNaming = "stage-alpha";
  config.stadiums.forEach((stadium, index) => {
    stadium.label = defaultStadiumLabel(index + 1);
  });
  return config;
}
function configFixture(count) {
  return { previewOnly: false, enabled: true, archived: false, slowModeSeconds: 3, overlayEnabled: false, overlayPaused: false, strictMode: true, stadiums: Array.from({ length: count }, (_, i) => stadiumConfig("stadium-" + (i + 1), i + 1)), judges: [] };
}

// backend/supabase/functions/gg-glory/core/glory/store.mjs
import { createHash as createHash6 } from "node:crypto";

// backend/supabase/functions/gg-glory/core/glory/settings.mjs
var fail4 = (c) => {
  throw Error(c);
};
var DEFAULT_TIE_BREAKS = Object.freeze(["wins_vs_tied", "median_buchholz", "points_difference", "manual"]);
var fields = {
  wins_vs_tied: ["match wins vs tied", "match_wins_vs_tied"],
  median_buchholz: ["median buchholz", "median_buchholz"],
  points_scored: ["points scored", "points_scored"],
  points_difference: ["points difference", "points_difference"]
};
function validTieBreaks(order) {
  return Array.isArray(order) && order.length === 4 && new Set(order).size === 4 && [0, 1, 2, 3].every((i) => typeof order[i] === "string" && (Object.hasOwn(fields, order[i]) || i === 3 && order[i] === "manual"));
}
function validateTieBreaks(order) {
  if (!validTieBreaks(order)) fail4("INVALID_TIE_BREAKS");
  return [...order];
}
var criteria = (order, field) => validateTieBreaks(order).filter((k) => k !== "manual").map((k) => fields[k][field]);
var swissRankingKeys = (order) => ["custom", ...criteria(order, 1)];
function checkTieBreaks(remote, order) {
  const expected = criteria(order, 0), ranking = swissRankingKeys(order);
  const raw = remote.settings?.tieBreaks;
  if (raw != null && !Array.isArray(raw)) return "mismatch";
  const same2 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (raw?.length && !same2(raw, expected) && !same2(raw, ranking.slice(1))) return "mismatch";
  const table = remote.standings;
  const cols = table?.available && !table.stale ? table.stages?.find((s) => s.stage === "final")?.columns?.map((c) => c.key) : null;
  if (cols?.length) {
    const keys = cols[0] === "match_wins" ? cols.slice(1) : [...cols];
    if (keys.at(-1) === "tie_break_points") keys.pop();
    if (!same2(keys, ranking)) return "mismatch";
    return "verified";
  }
  return raw?.length ? "verified" : "unknown";
}
function draftSettings(input) {
  const c = validateSettings(input);
  const allowed = ["title", "slug", "description", "game", "format", "groupCount", "groupCapacity", "cut", "swissRounds", "targetScore", "finalTargetScore", "placementThrough", "points", "allowDraws", "tieBreaks"];
  return { ...Object.fromEntries(allowed.filter((k) => Object.hasOwn(c, k)).map((k) => [k, c[k]])), engineMode: "api-groups" };
}
function validateSettings(c) {
  if (!c || typeof c.title !== "string" || !c.title.trim() || c.title.length > 120) fail4("\u8D5B\u4E8B\u540D\u79F0\u987B\u4E3A1\u2013120\u5B57");
  if (!["swiss_cut", "swiss", "elimination"].includes(c.format)) fail4("\u65E0\u6548\u8D5B\u5236");
  for (const [key, min, max] of [["groupCount", 1, 128], ["groupCapacity", 2, 4096], ["cut", 1, 4095], ["swissRounds", 1, 20], ["targetScore", 1, 100], ["finalTargetScore", 1, 100], ["placementThrough", 0, 16]]) if (!Number.isInteger(c[key]) || c[key] < min || c[key] > max) fail4(key + " \u8BBE\u7F6E\u4E0D\u5408\u6CD5");
  if (c.format === "swiss_cut" && c.cut >= c.groupCapacity) fail4("\u664B\u7EA7\u4EBA\u6570\u987B\u5C0F\u4E8E\u6BCF\u7EC4\u4EBA\u6570");
  if (c.format === "elimination" && c.groupCount !== 1) fail4("\u5355\u9636\u6BB5\u6DD8\u6C70\u8D5B\u4E0D\u8BBESwiss\u5206\u7EC4");
  if (Object.keys(c.groupCuts || {}).length || Object.keys(c.groupCapacities || {}).length) fail4("Challonge\u7EDF\u4E00\u8BBE\u5B9A\u6BCF\u7EC4\u4EBA\u6570\u548C\u664B\u7EA7\u6570\uFF0C\u4E0D\u652F\u6301\u6BCF\u7EC4\u4E0D\u540C\u8BBE\u7F6E");
  for (const k of ["win", "tie", "gameWin", "gameTie", "bye"]) if (!Number.isFinite(c.points?.[k]) || c.points[k] < 0 || c.points[k] > 1e4) fail4("\u79EF\u5206\u8BBE\u7F6E\u4E0D\u5408\u6CD5");
  if (c.slug && !/^[A-Za-z0-9_-]{1,80}$/.test(c.slug)) fail4("URL\u6807\u8BC6\u53EA\u5141\u8BB8\u82F1\u6587\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u53CA\u77ED\u6A2A\u7EBF");
  const clean = structuredClone(c);
  if (c.format === "elimination") delete clean.tieBreaks;
  else clean.tieBreaks = validateTieBreaks(c.tieBreaks === void 0 ? DEFAULT_TIE_BREAKS : c.tieBreaks);
  return clean;
}
function providerSettings(c, count) {
  c = validateSettings(c);
  const two = c.format === "swiss_cut", size = count ? Math.ceil(count / c.groupCount) : c.groupCapacity;
  if (count && two && (size > c.groupCapacity || Math.floor(count / c.groupCount) <= c.cut || Math.floor(count / c.groupCount) < c.swissRounds + 1)) fail4("\u5B9E\u9645\u7B7E\u5230\u4EBA\u6570\u4E0E\u5206\u7EC4\u3001\u664B\u7EA7\u6570\u6216\u8F6E\u6570\u4E0D\u7B26");
  const p = c.points, points = { pts_for_match_win: p.win, pts_for_match_tie: p.tie, pts_for_game_win: p.gameWin, pts_for_game_tie: p.gameTie, pts_for_bye: p.bye };
  const tieBreaks = c.tieBreaks ? criteria(c.tieBreaks, 0) : null;
  return { name: c.title, url: c.slug, description: c.description || "", game_name: c.game || "Beyblade X", tournament_type: c.format === "swiss" ? "swiss" : "single elimination", private: true, notifications: { upon_matches_open: false, upon_tournament_ends: false }, registration_options: { open_signup: false }, ...c.placementThrough ? { match_options: { consolation_matches_target_rank: c.placementThrough } } : {}, group_stage_enabled: two, ...two ? { group_stage_options: { stage_type: "swiss", group_size: size, participant_count_to_advance_per_group: c.cut, swiss_rounds: c.swissRounds, ...points, tie_breaks: tieBreaks } } : c.format === "swiss" ? { swiss_options: { rounds: c.swissRounds, ...points }, tie_breaks: tieBreaks } : {} };
}

// backend/supabase/functions/gg-glory/core/glory/manual-ties.mjs
import { createHash as createHash3 } from "node:crypto";
var fail5 = (code) => {
  throw Error(code);
};
var id = (value) => typeof value === "string" && value.length > 0 && value.length <= 200;
var object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var number = (value) => typeof value === "number" && Number.isFinite(value);
var finished = /* @__PURE__ */ new Set(["awaiting_review", "complete"]);
var stable = (value) => Array.isArray(value) ? value.map(stable) : object(value) ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== void 0).map((k) => [k, stable(value[k])])) : value;
var encode = (value) => JSON.stringify(stable(value));
var hash2 = (value) => createHash3("sha256").update(encode(value)).digest("hex");
function enabled(t) {
  return ["swiss", "swiss_cut"].includes(t?.format) && validTieBreaks(t.tieBreaks);
}
function sources(t, strict = false) {
  const g = t?.apiGroups;
  if (g?.mode !== "challonge-api-groups" || !Array.isArray(g.sources)) {
    if (strict) fail5("API_GROUPS_NOT_PREPARED");
    return [];
  }
  return g.sources;
}
function currentSource(t, input, strict) {
  const list = sources(t, strict), found = list.filter((s) => s?.slug === input?.slug && s?.kind === "swiss");
  if (found.length !== 1 || input.kind !== "swiss" || input.label !== found[0].label || encode(input.entryIds) !== encode(found[0].entryIds)) fail5("API_SOURCE_ROSTER_MISMATCH");
  return found[0];
}
function available(source2, strict) {
  const r = source2?.remote;
  if (!r || !finished.has(r.state)) {
    if (strict) fail5("CHALLONGE_ROUND_INCOMPLETE");
    return false;
  }
  if (!Array.isArray(r.matches)) fail5("CHALLONGE_INVALID_STANDINGS");
  if (r.matches.some((m) => m?.b != null && m.status !== "complete")) {
    if (strict) fail5("CHALLONGE_ROUND_INCOMPLETE");
    return false;
  }
  const standings = r.standings;
  if (standings?.available !== true || standings.stale !== false || r.standingsPending) {
    if (strict) fail5("CHALLONGE_STANDINGS_REQUIRED");
    return false;
  }
  return true;
}
function inspect(t, input, providedRows, { strict = false } = {}) {
  const source2 = currentSource(t, input, strict);
  if (!available(source2, strict)) return null;
  const r = source2.remote, s = r.standings, local = t.entries;
  if (r.format !== "swiss" || r.slug !== source2.slug || !id(source2.label) || !Array.isArray(source2.entryIds) || source2.entryIds.length < 2 || source2.entryIds.some((x) => !id(x)) || new Set(source2.entryIds).size !== source2.entryIds.length || !Array.isArray(local) || new Set(local.map((e) => e.id)).size !== local.length) fail5("API_SOURCE_ROSTER_MISMATCH");
  const localIDs = new Set(local.map((e) => e.id));
  if (source2.entryIds.some((x) => !localIDs.has(x))) fail5("CHALLONGE_PLAYER_MAPPING_REQUIRED");
  if (!Array.isArray(r.entries) || r.entries.length !== source2.entryIds.length) fail5("API_SOURCE_ROSTER_MISMATCH");
  const mapping = /* @__PURE__ */ new Map(), seenLocal = /* @__PURE__ */ new Set(), seeds = /* @__PURE__ */ new Set();
  for (const e of r.entries) {
    if (!id(e?.id) || !source2.entryIds.includes(e.externalId) || mapping.has(e.id) || seenLocal.has(e.externalId) || !Number.isInteger(e.seed) || e.seed < 1 || seeds.has(e.seed)) fail5("API_SOURCE_ROSTER_MISMATCH");
    mapping.set(e.id, e.externalId);
    seenLocal.add(e.externalId);
    seeds.add(e.seed);
  }
  if (encode([...r.entries].sort((a, b) => a.seed - b.seed).map((e) => e.externalId)) !== encode(source2.entryIds)) fail5("API_SOURCE_SEED_CHANGED");
  if (!r.matches.length) fail5("CHALLONGE_INVALID_STANDINGS");
  const matchIDs = /* @__PURE__ */ new Set();
  for (const m of r.matches) {
    if (!id(m?.id) || matchIDs.has(m.id) || !mapping.has(m.a) || m.b != null && (!mapping.has(m.b) || m.a === m.b) || m.winner != null && !mapping.has(m.winner) || !Number.isInteger(m.round) || m.round < 1) fail5("CHALLONGE_INVALID_STANDINGS");
    matchIDs.add(m.id);
    if (m.b != null) {
      if (m.status !== "complete" || ![m.scoreA, m.scoreB].every((x) => number(x) && x >= 0) || m.winner !== null && m.winner !== m.a && m.winner !== m.b || m.scoreA === m.scoreB && m.winner !== null || m.scoreA > m.scoreB && m.winner !== m.a || m.scoreB > m.scoreA && m.winner !== m.b) fail5("CHALLONGE_INVALID_STANDINGS");
    } else if (!["bye", "complete"].includes(m.status) || m.winner != null && m.winner !== m.a) fail5("CHALLONGE_INVALID_STANDINGS");
  }
  if (!Array.isArray(s.rows) || !Array.isArray(s.stages) || !s.stages.some((stage) => stage?.stage === "final")) fail5("CHALLONGE_INVALID_STANDINGS");
  const rows = s.rows.filter((row) => row?.stage === "final");
  if (rows.length !== source2.entryIds.length || providedRows && encode(providedRows) !== encode(rows)) fail5("CHALLONGE_INVALID_STANDINGS");
  const metrics = swissRankingKeys(t.tieBreaks);
  const rowIDs = /* @__PURE__ */ new Set(), optional = rows.some((row) => object(row.stats) && Object.hasOwn(row.stats, "tie_break_points"));
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!mapping.has(row.participantId) || rowIDs.has(row.participantId) || row.groupId != null || !Number.isInteger(row.rank) || row.rank < 1 || index > 0 && row.rank < rows[index - 1].rank || !object(row.stats) || Object.values(row.stats).some((x) => !number(x)) || metrics.some((key) => !Object.hasOwn(row.stats, key) || !number(row.stats[key])) || optional && (!Object.hasOwn(row.stats, "tie_break_points") || !number(row.stats.tie_break_points))) fail5("CHALLONGE_INVALID_STANDINGS");
    rowIDs.add(row.participantId);
  }
  if (t.format === "swiss_cut" && (!Number.isInteger(t.cut) || t.cut < 1 || t.cut >= rows.length)) fail5("CHALLONGE_INVALID_STANDINGS");
  const context2 = { version: 1, eventId: t.id, group: source2.label, slug: source2.slug, entryIds: source2.entryIds, mapping: [...r.entries].sort((a, b) => a.seed - b.seed).map((e) => ({ id: e.id, externalId: e.externalId, seed: e.seed })), config: { format: t.format, cut: t.format === "swiss_cut" ? t.cut : null, tieBreaks: t.tieBreaks, groupCount: t.groupCount, swissRounds: t.swissRounds, points: t.points, targetScore: t.targetScore, swiss: r.settings?.swiss, tieBreaksReadback: r.settings?.tieBreaks }, results: [...r.matches].sort((a, b) => a.round - b.round || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((m) => ({ id: m.id, a: m.a, b: m.b ?? null, round: m.round, status: m.status, scoreA: m.scoreA ?? null, scoreB: m.scoreB ?? null, winner: m.winner ?? null })), rows: rows.map((row) => ({ participantId: row.participantId, rank: row.rank, stats: row.stats })) };
  const manual = t.tieBreaks[3] === "manual";
  const vector = (row) => manual ? [...metrics.map((key) => row.stats[key]), ...optional ? [row.stats.tie_break_points] : []] : [row.rank, ...metrics.map((key) => row.stats[key])];
  const cases = [];
  for (let start = 0; start < rows.length; ) {
    let end = start + 1;
    while (end < rows.length && encode(vector(rows[start])) === encode(vector(rows[end]))) end++;
    if (end - start > 1) {
      const ids = rows.slice(start, end).map((row) => mapping.get(row.participantId)), key = hash2({ context: context2, start: start + 1, ids }), required = t.format === "swiss" || start < t.cut && end > t.cut, record = t.manualTieOrders?.[key], order = validRecord(record, ids) ? [...record.order] : null;
      cases.push({ group: source2.label, key, start: start + 1, ids, order, required });
    }
    start = end;
  }
  return { rows, mapping, cases };
}
function validOrder(order, ids) {
  return Array.isArray(order) && order.length === ids.length && new Set(order).size === ids.length && order.every((x) => typeof x === "string" && ids.includes(x));
}
function validRecord(record, ids) {
  return object(record) && validOrder(record.order, ids) && id(record.actorId) && typeof record.at === "string" && Number.isFinite(Date.parse(record.at));
}
function tieCases(t) {
  if (!enabled(t)) return [];
  const out = [];
  for (const source2 of sources(t)) if (source2?.kind === "swiss") {
    const data = inspect(t, source2, null);
    if (data) out.push(...data.cases);
  }
  return out;
}
function recordTieOrder(t, input = {}, actorId) {
  const { key, order } = object(input) ? input : {};
  if (!enabled(t)) fail5("API_MANUAL_TIE_NOT_ENABLED");
  if (!id(actorId)) fail5("AUTH_REQUIRED");
  if (t.status !== "live" || t.stage !== "swiss" || t.apiGroups?.status !== "live" || t.apiGroups.finalSource) fail5("API_SWISS_STAGE_REQUIRED");
  if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key)) fail5("API_MANUAL_TIE_CASE_CHANGED");
  const current = tieCases(t).find((c) => c.key === key);
  if (!current) fail5("API_MANUAL_TIE_CASE_CHANGED");
  if (!validOrder(order, current.ids)) fail5("API_INVALID_TIE_ORDER");
  if (t.manualTieOrders != null && !object(t.manualTieOrders)) fail5("API_INVALID_TIE_ORDER");
  const record = { order: [...order], actorId, at: (/* @__PURE__ */ new Date()).toISOString() };
  t.manualTieOrders ||= {};
  t.manualTieOrders[key] = record;
  return structuredClone(record);
}
function orderedRows(t, source2, rows, { requireDecision = false } = {}) {
  if (!Array.isArray(rows)) fail5("CHALLONGE_INVALID_STANDINGS");
  const out = rows.slice();
  if (!enabled(t) || source2?.kind === "elimination") return out;
  if (source2?.kind !== "swiss") {
    if (requireDecision) fail5("CHALLONGE_INVALID_STANDINGS");
    return out;
  }
  const data = inspect(t, source2, rows, { strict: requireDecision });
  if (!data) return out;
  const byLocal = new Map(rows.map((row) => [data.mapping.get(row.participantId), row]));
  for (const c of data.cases) {
    if (requireDecision && c.required && !c.order) fail5("API_QUALIFIER_TIE_REQUIRES_RULING");
    if (c.order) out.splice(c.start - 1, c.ids.length, ...c.order.map((localID) => byLocal.get(localID)));
  }
  return out;
}

// backend/supabase/functions/gg-glory/core/glory/api-groups-engine.mjs
import { createHash as createHash5, randomUUID } from "node:crypto";

// backend/supabase/functions/gg-glory/core/glory/challonge.mjs
import { createHash as createHash4 } from "node:crypto";

// backend/supabase/functions/gg-glory/core/glory/standings.mjs
var fail6 = () => {
  throw Error("CHALLONGE_INVALID_STANDINGS");
};
var stageKey = (stage, groupId) => stage + ":" + (groupId ?? "");
function normalizeStandings(response, entries, { now = () => (/* @__PURE__ */ new Date()).toISOString() } = {}) {
  if (!Array.isArray(response?.data) || response.data.length > 5e4 || !Array.isArray(response.meta?.stages) || response.meta.stages.length > 129 || typeof response.meta.final_stage_ready !== "boolean") fail6();
  const known = new Set(entries.map((e) => String(e.id))), keys = /* @__PURE__ */ new Set();
  const stages = response.meta.stages.map((s) => {
    if (!["group", "final"].includes(s.stage) || s.stage === "group" && !/^\d+$/.test(String(s.group_id)) || s.stage === "final" && s.group_id != null || typeof s.name !== "string" || s.name.length > 160 || !Array.isArray(s.columns) || s.columns.length > 64) fail6();
    const groupId = s.group_id == null ? null : String(s.group_id), key = stageKey(s.stage, groupId), columns = /* @__PURE__ */ new Set();
    if (keys.has(key)) fail6();
    keys.add(key);
    return { stage: s.stage, groupId, name: s.name, columns: s.columns.map((c) => {
      if (typeof c.key !== "string" || !c.key.length || c.key.length > 100 || typeof c.label !== "string" || c.label.length > 160 || columns.has(c.key)) fail6();
      columns.add(c.key);
      return { key: c.key, label: c.label };
    }) };
  });
  const seen = /* @__PURE__ */ new Set();
  const rows = response.data.map((item) => {
    const a = item?.attributes, id2 = String(item?.relationships?.participant?.data?.id ?? "");
    if (item?.type !== "standing" || !a || !known.has(id2) || !["group", "final"].includes(a.stage) || a.stage === "final" && a.group_id != null || a.stage === "group" && !/^\d+$/.test(String(a.group_id)) || a.rank != null && (!Number.isInteger(a.rank) || a.rank < 1) || !a.stats || typeof a.stats !== "object" || Array.isArray(a.stats)) fail6();
    const groupId = a.group_id == null ? null : String(a.group_id), key = stageKey(a.stage, groupId), unique = key + ":" + id2, stage = stages.find((s) => stageKey(s.stage, s.groupId) === key);
    if (!stage || seen.has(unique) || a.stage === "final" && !response.meta.final_stage_ready) fail6();
    seen.add(unique);
    const stats = Object.fromEntries(Object.entries(a.stats).map(([key2, value]) => {
      if (typeof value !== "number" || !Number.isFinite(value)) fail6();
      return [key2, value];
    }));
    if (stage.columns.some((c) => !Object.hasOwn(stats, c.key))) fail6();
    return { participantId: id2, stage: a.stage, groupId, rank: a.rank ?? null, stats };
  });
  return { available: true, source: "challonge-v2.1", fetchedAt: now(), finalStageReady: response.meta.final_stage_ready, stages, rows, stale: false };
}

// backend/supabase/functions/gg-glory/core/glory/challonge.mjs
var fail7 = (c) => {
  throw Error(c);
};
var BASE = "https://api.challonge.com/v2.1/";
function makeChallonge({ key, allowed = [], fetchImpl = fetch }) {
  const allow = new Set(allowed);
  let last = 0, startQueue = Promise.resolve();
  const check = (slug) => {
    if (!key) fail7("CHALLONGE_SERVER_KEY_REQUIRED");
    if (!allow.has(slug) && !/^gg_glory_[a-z0-9_]+$/.test(slug)) fail7("CHALLONGE_EVENT_NOT_ALLOWED");
  };
  async function call(slug, suffix = "", method = "GET", attributes, type) {
    if (slug) check(slug);
    else if (!key) fail7("CHALLONGE_SERVER_KEY_REQUIRED");
    const turn = startQueue.then(async () => {
      const wait = Math.max(0, last + 250 - Date.now());
      if (wait) await new Promise((r2) => setTimeout(r2, wait));
      last = Date.now();
    });
    startQueue = turn.catch(() => {
    });
    await turn;
    let r;
    try {
      r = await fetchImpl(BASE + "tournaments" + (slug ? "/" + encodeURIComponent(slug) : "") + suffix, { method, headers: { Accept: "application/json", "Content-Type": "application/vnd.api+json", "Authorization-Type": "v1", Authorization: key }, ...attributes ? { body: JSON.stringify({ data: { type, attributes } }) } : {}, redirect: "error", signal: AbortSignal.timeout(12e3) });
    } catch {
      fail7("CHALLONGE_NETWORK_UNCERTAIN");
    }
    if (!r.ok) {
      const error = Error(r.status === 429 ? "CHALLONGE_RATE_LIMITED" : r.status === 401 || r.status === 403 ? "CHALLONGE_ACCESS_DENIED" : "CHALLONGE_REQUEST_FAILED");
      error.providerStatus = r.status;
      error.retryAfter = r.headers.get("retry-after")?.slice(0, 80) || null;
      error.rateLimitRemaining = r.headers.get("x-ratelimit-remaining")?.slice(0, 40) || null;
      error.rateLimitReset = r.headers.get("x-ratelimit-reset")?.slice(0, 80) || null;
      try {
        const body = await r.json();
        const parts = Array.isArray(body.errors) ? body.errors.map((e) => typeof e === "string" ? e : e.detail || e.title || e.message || JSON.stringify(e)) : [typeof body.errors === "object" ? JSON.stringify(body.errors) : typeof (body.error_description || body.message || body.error) === "object" ? JSON.stringify(body.error_description || body.message || body.error) : body.error_description || body.message || body.error || JSON.stringify(body)];
        error.providerDetail = JSON.stringify(body).split(key).join("[redacted]").replace(/https?:\/\/\S+/g, "[provider URL]").slice(0, 500);
      } catch {
      }
      throw error;
    }
    const text = await r.text();
    if (text.length > 5e6) fail7("CHALLONGE_RESPONSE_TOO_LARGE");
    if (type === "Match" && method === "PUT" && !text.trim()) return null;
    return JSON.parse(text);
  }
  async function list(slug, path) {
    let rows = [];
    for (let page = 1; page <= 50; page++) {
      const out = await call(slug, path + "?page=" + page + "&per_page=100");
      if (!Array.isArray(out.data)) fail7("CHALLONGE_INVALID_RESPONSE");
      rows.push(...out.data);
      if (rows.length > 4096) fail7("CHALLONGE_RESPONSE_TOO_LARGE");
      if (out.data.length < 100 && !out.links?.next) return rows;
    }
    fail7("CHALLONGE_PAGINATION_INCOMPLETE");
  }
  async function read(slug, prefetched = null, strictRecovery = false) {
    const [t, p, m, s] = await Promise.all([prefetched ? Promise.resolve(prefetched) : call(slug, ".json"), list(slug, "/participants.json"), list(slug, "/matches.json"), call(slug, "/participants/standings.json").then((data) => ({ data }), (error) => {
      if (strictRecovery) throw error;
      return { error: "CHALLONGE_STANDINGS_UNAVAILABLE" };
    })]);
    const remote = normalize(slug, t.data, p, m);
    try {
      remote.standings = s.error ? { available: false, error: s.error } : normalizeStandings(s.data, remote.entries);
    } catch {
      remote.standings = { available: false, error: "CHALLONGE_INVALID_STANDINGS" };
    }
    return remote;
  }
  return {
    configured: !!key,
    allowed: [...allow],
    read,
    readForReview: (slug) => read(slug, null, true),
    async readMatch(slug, id2) {
      if (!/^\d+$/.test(String(id2))) fail7("CHALLONGE_INVALID_MATCH");
      return call(slug, "/matches/" + id2 + ".json");
    },
    async inspectSource(slug) {
      let tournament;
      try {
        tournament = await call(slug, ".json");
      } catch (error) {
        if (error.providerStatus === 404) return { status: "absent", providerStatus: 404, endpoint: "tournament" };
        throw error;
      }
      return { status: "exists", remote: await read(slug, tournament, true) };
    },
    async create(attributes) {
      if (!/^gg_glory_[a-z0-9_]+$/.test(attributes.url || "")) fail7("CHALLONGE_SOURCE_PREFIX_REQUIRED");
      const result = await call(null, ".json", "POST", attributes, "tournament");
      const slug = result.data?.attributes?.url;
      if (slug !== attributes.url) fail7("CHALLONGE_CREATE_NOT_VERIFIED");
      allow.add(slug);
      return slug;
    },
    async participants(slug, entries) {
      return call(slug, "/participants/bulk_add.json", "POST", { participants: entries.map((e, i) => ({ seed: i + 1, name: e.name + (e.slot ? " \xB7 " + e.slot : ""), misc: e.id })) }, "Participants");
    },
    async updateSettings(slug, attributes) {
      return call(slug, ".json", "PUT", attributes, "tournament");
    },
    async score(slug, m, a, b) {
      return call(slug, "/matches/" + m.id + ".json", "PUT", { match: [{ participant_id: m.a, score_set: String(a), rank: a > b ? 1 : a === b ? 1 : 2, advancing: a > b }, { participant_id: m.b, score_set: String(b), rank: b > a ? 1 : a === b ? 1 : 2, advancing: b > a }], tie: a === b }, "Match");
    },
    async control(slug, state2) {
      if (!["start_group_stage", "finalize_group_stage", "start", "finalize"].includes(state2)) fail7("INVALID_CHALLONGE_CONTROL");
      return call(slug, "/change_state.json", "PUT", { state: state2 }, "TournamentState");
    }
  };
}
function normalize(slug, t, p, ms) {
  const a = t?.attributes;
  if (!a || !["swiss", "single elimination"].includes(a.tournament_type) || a.group_stage_enabled && a.group_stage_options?.stage_type !== "swiss") fail7("CHALLONGE_UNSUPPORTED_FORMAT");
  const entries = p.map((e) => {
    if (!/^\d+$/.test(String(e.id)) || typeof e.attributes?.name !== "string") fail7("CHALLONGE_INVALID_PARTICIPANT");
    return { id: String(e.id), displayName: e.attributes.name, seed: e.attributes.seed, externalId: typeof e.attributes.misc === "string" ? e.attributes.misc : null, groupId: e.attributes.group_id ?? null, rank: e.attributes.final_rank || null, statistics: { points: e.attributes.points ?? null, wins: e.attributes.wins ?? null, losses: e.attributes.losses ?? null, ties: e.attributes.ties ?? null } };
  });
  const matches2 = normalizeMatches(a, entries, ms);
  return { id: String(t.id), slug, title: a.name, state: a.state, format: a.group_stage_enabled ? "swiss_cut" : a.tournament_type === "swiss" ? "swiss" : "elimination", settings: { groupStage: a.group_stage_options || null, swiss: a.swiss_options || null, matchOptions: a.match_options || null, tieBreaks: a.tie_breaks || [] }, entries, matches: matches2, syncedAt: (/* @__PURE__ */ new Date()).toISOString() };
}
function singleMatch(remote, response) {
  const row = response?.data, attr = row?.attributes;
  if (!attr || Array.isArray(row) || row.type != null && String(row.type).toLowerCase() !== "match") fail7("CHALLONGE_INVALID_MATCH");
  const tournament = attr.tournament_id ?? attr.relationships?.tournament?.data?.id ?? row.relationships?.tournament?.data?.id;
  if (tournament != null && String(tournament) !== remote.id) fail7("CHALLONGE_STALE_MATCH");
  const [match] = normalizeMatches({ tournament_type: remote.format }, remote.entries, [row]);
  if (!match?.b || !["open", "pending", "complete"].includes(match.sourceStatus)) fail7("CHALLONGE_STALE_MATCH");
  return match;
}
function normalizeMatches(a, entries, ms) {
  const known = new Set(entries.map((e) => e.id));
  if (known.size !== entries.length) fail7("CHALLONGE_DUPLICATE_PARTICIPANT");
  const seen = /* @__PURE__ */ new Set(), matches2 = [];
  for (const raw of ms) {
    const x = raw.attributes;
    if (!x || !/^\d+$/.test(String(raw.id)) || seen.has(String(raw.id))) fail7("CHALLONGE_INVALID_MATCH");
    seen.add(String(raw.id));
    const rel = x.relationships || raw.relationships || {}, points = x.points_by_participant || [];
    let pa = rel.player1?.data?.id ?? points[0]?.participant_id, pb = rel.player2?.data?.id ?? points[1]?.participant_id;
    if (pa == null && pb == null) {
      if (x.state === "complete") fail7("CHALLONGE_MISSING_MATCH_PLAYERS");
      continue;
    }
    if ((pa == null || pb == null) && x.state === "pending") continue;
    pa = String(pa);
    pb = pb == null ? null : String(pb);
    if (!known.has(pa) || pb && !known.has(pb)) fail7("CHALLONGE_PLAYER_MAPPING_REQUIRED");
    const scores = (id2) => {
      const set = points.find((p) => String(p.participant_id) === id2)?.scores;
      if (!set?.length) return null;
      if (set.length !== 1 || !Number.isInteger(set[0])) fail7("CHALLONGE_MULTIPLE_SETS_REVIEW_REQUIRED");
      return set[0];
    };
    let sa = scores(pa), sb = scores(pb);
    if (sa == null && Array.isArray(x.score_in_sets) && x.score_in_sets.length) {
      if (x.score_in_sets.length !== 1) fail7("CHALLONGE_MULTIPLE_SETS_REVIEW_REQUIRED");
      [sa, sb] = x.score_in_sets[0];
    }
    const winner = x.winner_id == null ? null : String(x.winner_id);
    if (winner && ![pa, pb].includes(winner)) fail7("CHALLONGE_INVALID_WINNER");
    if (x.state === "complete" && pb && (sa == null || sb == null)) fail7("CHALLONGE_MISSING_SCORE");
    matches2.push({ id: String(raw.id), a: pa, b: pb, scoreA: sa, scoreB: sb, winner, status: x.state === "complete" ? "complete" : pb ? "pending" : "bye", sourceStatus: x.state, groupId: x.group_id ?? null, round: x.round, stage: a.group_stage_enabled ? x.group_id != null || a.state === "group_stages_underway" ? "swiss" : "elimination" : a.tournament_type === "swiss" ? "swiss" : "elimination" });
  }
  return matches2;
}

// backend/supabase/functions/gg-glory/core/glory/api-groups-engine.mjs
var fail8 = (code) => {
  throw Error(code);
};
var hash3 = (value) => createHash5("sha256").update(JSON.stringify(value)).digest("hex");
var clone = (value) => structuredClone(value);
var active = (t) => t.entries.filter((e) => e.checkedIn && !e.withdrawn);
var display = (e) => e.name + (e.slot ? " \xB7 " + e.slot : "");
function plans(t) {
  if (!["swiss_cut", "swiss", "elimination"].includes(t.format)) fail8("API_GROUPS_FORMAT_REQUIRED");
  const elimination = t.format === "elimination", entries = active(t), labels = t.format === "swiss_cut" ? groupLabels(t.groupCount) : ["A"];
  if (entries.length < 2) fail8("CHECKIN_AT_LEAST_TWO");
  if (!elimination && entries.some((e) => !labels.includes(e.group || (t.format === "swiss" ? "A" : "")))) fail8("GROUP_ASSIGNMENT_REQUIRED");
  const order = completeSeedOrder(entries, t.seedOrder), byID = new Map(entries.map((e) => [e.id, e]));
  return labels.map((label) => {
    const members = order.map((id2) => byID.get(id2)).filter((e) => elimination || (e.group || "A") === label);
    if (members.length > t.groupCapacity) fail8("GROUP_CAPACITY_EXCEEDED");
    if (!elimination && (members.length < t.swissRounds + 1 || t.format === "swiss_cut" && members.length <= t.cut)) fail8("GROUP_TOO_SMALL");
    const kind = elimination ? "elimination" : "swiss";
    return { label, kind, entries: members, fingerprint: hash3({ label, kind, ids: members.map((e) => [e.id, e.name, e.slot]), ...elimination ? { placementThrough: t.placementThrough } : { rounds: t.swissRounds, points: t.points, ...t.tieBreaks ? { tieBreaks: t.tieBreaks } : {} }, game: t.game }) };
  });
}
function apiPlanFingerprint(t) {
  return hash3(plans(t).map((p) => p.fingerprint));
}
function assertSource(source2) {
  const r = source2.remote, expected = new Set(source2.entryIds);
  if (!r || r.slug !== source2.slug || r.entries.length !== expected.size) fail8("API_SOURCE_ROSTER_MISMATCH");
  const remoteIDs = /* @__PURE__ */ new Set(), localIDs = /* @__PURE__ */ new Set();
  for (const e of r.entries) {
    if (!expected.has(e.externalId) || remoteIDs.has(e.id) || localIDs.has(e.externalId)) fail8("API_SOURCE_ROSTER_MISMATCH");
    remoteIDs.add(e.id);
    localIDs.add(e.externalId);
  }
  if (r.entries.some((e) => !Number.isInteger(e.seed) || e.seed < 1) || new Set(r.entries.map((e) => e.seed)).size !== r.entries.length) fail8("API_SOURCE_SEED_UNVERIFIED");
  if (JSON.stringify([...r.entries].sort((a, b) => a.seed - b.seed).map((e) => e.externalId)) !== JSON.stringify(source2.entryIds)) fail8("API_SOURCE_SEED_CHANGED");
  for (const m of r.matches) {
    if (!remoteIDs.has(m.a) || m.b && !remoteIDs.has(m.b) || m.winner && !remoteIDs.has(m.winner)) fail8("CHALLONGE_PLAYER_MAPPING_REQUIRED");
  }
  return new Map(r.entries.map((e) => [e.id, e.externalId]));
}
function scored(source2) {
  return source2.remote.matches.some((m) => m.b && m.status === "complete");
}
var numberValue = (value) => typeof value === "number" || typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
function checkRounds(source2, t) {
  if (source2.kind !== "swiss") return;
  if (numberValue(source2.remote.settings?.swiss?.rounds) !== t.swissRounds) fail8("CHALLONGE_SWISS_ROUNDS_UNVERIFIED");
  for (const m of source2.remote.matches || []) {
    const round = numberValue(m.round);
    if (!Number.isInteger(round) || round < 1) fail8("CHALLONGE_SWISS_ROUNDS_UNVERIFIED");
    if (round > t.swissRounds) fail8("CHALLONGE_SWISS_EXTRA_ROUND");
  }
}
async function readForPreparation(source2, t, provider, phase, { onSource, onWriteAttempt, reuse = false }) {
  const r = await provider.read(source2.slug);
  source2.remote = r;
  assertSource(source2);
  if (source2.kind !== "swiss" || r.format !== "swiss") return;
  const rounds = numberValue(r.settings?.swiss?.rounds);
  if (rounds === t.swissRounds) return;
  if (!Number.isInteger(rounds) || rounds < 0 || r.state !== phase || !provider.updateSettings || !/^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+)$/.test(source2.slug) || source2.providerContext && source2.providerContext !== provider.connectionContext || r.matches.some((m) => numberValue(m.round) !== 1 || m.b && (m.status !== "pending" || m.scoreA != null || m.scoreB != null || m.winner != null || m.sourceStatus === "underway")))
    fail8("CHALLONGE_SWISS_ROUNDS_UNVERIFIED");
  assertSwissPoints(source2, t);
  if (reuse) {
    t.apiGroups.pendingSources ??= [];
    const checkpoint = { ...source2, status: "correcting_rounds" };
    t.apiGroups.pendingSources.push(checkpoint);
    await onSource?.(checkpoint, t);
  }
  onWriteAttempt?.();
  await provider.updateSettings(source2.slug, { swiss_options: { rounds: t.swissRounds } });
  source2.remote = await provider.read(source2.slug);
  assertSource(source2);
  checkRounds(source2, t);
  if (source2.remote.state !== phase) fail8("CHALLONGE_STATE_CONFLICT");
}
function assertSwissPoints(source2, t) {
  const actual = source2.remote.settings?.swiss, expected = { pts_for_match_win: t.points.win, pts_for_match_tie: t.points.tie, pts_for_game_win: t.points.gameWin, pts_for_game_tie: t.points.gameTie };
  if (!actual || Object.entries(expected).some(([key, value]) => numberValue(actual[key]) !== value)) fail8("CHALLONGE_SWISS_SETTINGS_UNVERIFIED");
  if (source2.entryIds.length % 2 && numberValue(actual.pts_for_bye) !== t.points.bye) fail8("CHALLONGE_BYE_SETTING_UNVERIFIED");
}
function assertSourceSettings(source2, t, { draftPreview = false } = {}) {
  const r = source2.remote;
  if (r.format !== (source2.kind === "swiss" ? "swiss" : "elimination")) fail8("CHALLONGE_SOURCE_FORMAT_UNVERIFIED");
  const matchesNumber = (actual, expected) => actual != null && ["number", "string"].includes(typeof actual) && String(actual).trim() !== "" && Number(actual) === expected;
  if (source2.kind === "swiss") {
    checkRounds(source2, t);
    assertSwissPoints(source2, t);
    if (t.tieBreaks && !draftPreview && checkTieBreaks(r, t.tieBreaks) !== "verified") fail8("CHALLONGE_TIE_BREAKS_UNVERIFIED");
  } else if (t.placementThrough && !matchesNumber(r.settings?.matchOptions?.consolation_matches_target_rank, t.placementThrough)) fail8("CHALLONGE_PLACEMENT_SETTING_UNVERIFIED");
}
function requireFreshPreview(source2, t, options) {
  assertSource(source2);
  assertSourceSettings(source2, t, options);
  if (!["underway", "awaiting_review"].includes(source2.remote.state) || scored(source2)) fail8("API_PREVIEW_ALREADY_SCORED");
  const first = source2.remote.matches.filter((m) => m.round === 1), seen = /* @__PURE__ */ new Set();
  for (const m of first) for (const id2 of [m.a, m.b].filter(Boolean)) {
    if (seen.has(id2)) fail8("API_PREVIEW_ROSTER_MISMATCH");
    seen.add(id2);
  }
  if (!first.length || source2.kind === "swiss" && seen.size !== source2.entryIds.length) fail8("API_PREVIEW_NOT_AVAILABLE");
}
function previewFingerprint(sources2) {
  return hash3(sources2.map((s) => ({ slug: s.slug, plan: s.planFingerprint, settings: s.remote.settings, entries: s.remote.entries.map((e) => [e.id, e.externalId, e.seed]), matches: s.remote.matches.map((m) => [m.id, m.round, m.a, m.b, m.scoreA, m.scoreB, m.winner, m.status]) })));
}
function assertNoSelfMatch(t, sources2) {
  const local = new Map(t.entries.map((e) => [e.id, e]));
  for (const source2 of sources2) {
    const map = assertSource(source2);
    for (const m of source2.remote.matches.filter((m2) => m2.round === 1 && m2.b)) {
      const a = local.get(map.get(m.a))?.playerId, b = local.get(map.get(m.b))?.playerId;
      if (a && b && a === b) fail8("SELF_SLOT_RULING_REQUIRED");
    }
  }
}
function state(t) {
  if (t.apiGroups?.mode !== "challonge-api-groups") fail8("API_GROUPS_NOT_PREPARED");
  return t.apiGroups;
}
function sourceSlug(t, token, label) {
  return "gg_glory_" + hash3([t.id, token, label]).slice(0, 32) + "_" + label.toLowerCase();
}
async function newSource(t, provider, { label, kind, entries, fingerprint, token, onSource = async () => {
}, onWriteAttempt = () => {
} }) {
  const source2 = { label, kind, slug: sourceSlug(t, token, label), ...provider.connectionContext ? { providerContext: provider.connectionContext } : {}, entryIds: entries.map((e) => e.id), planFingerprint: fingerprint, status: "creating" };
  t.apiGroups.pendingSources ||= [];
  t.apiGroups.pendingSources.push(source2);
  await onSource(source2, t);
  const suffix = " \xB7 " + (kind === "swiss" ? "Group " + label : t.format === "elimination" ? "Single Elimination" : "Final");
  const config = { ...t, format: kind === "swiss" ? "swiss" : "elimination", groupCount: 1, slug: source2.slug, title: t.title.slice(0, 120 - suffix.length) + suffix, placementThrough: kind === "swiss" ? 0 : t.placementThrough };
  const settings = providerSettings(config, entries.length);
  settings.private = true;
  settings.notifications = { upon_matches_open: false, upon_tournament_ends: false };
  settings.registration_options = { open_signup: false };
  onWriteAttempt();
  const created = await provider.create(settings);
  if (created !== source2.slug) fail8("CHALLONGE_CREATE_NOT_VERIFIED");
  source2.status = "created";
  await onSource(source2, t);
  onWriteAttempt();
  await provider.participants(source2.slug, entries);
  await readForPreparation(source2, t, provider, "pending", { onSource, onWriteAttempt });
  assertSourceSettings(source2, t, { draftPreview: true });
  if (source2.remote.state !== "pending") fail8("CHALLONGE_STATE_CONFLICT");
  onWriteAttempt();
  await provider.control(source2.slug, "start");
  await readForPreparation(source2, t, provider, "underway", { onSource, onWriteAttempt });
  requireFreshPreview(source2, t, { draftPreview: true });
  source2.status = "prepared";
  await onSource(source2, t);
  return source2;
}
function updateProjection(t) {
  const g = state(t), sources2 = g.sources || [], final = g.finalSource, all = [...sources2, ...final ? [final] : []];
  const entries = active(t).map((e) => ({ id: e.id, externalId: e.id, displayName: display(e), groupId: e.group || "A", seed: t.seedOrder?.indexOf(e.id) + 1, statistics: {}, rank: null }));
  const matches2 = [], stages = [], rows = [];
  let standingsAvailable = true, pendingRoundSync = false, oldest = Infinity;
  const decisions = t.tieBreaks && t.manualTieOrders ? tieCases(t).filter((c) => c.order) : [];
  for (const source2 of all) {
    if (!g.dirty) checkRounds(source2, t);
    const map = assertSource(source2), swiss = source2.kind === "swiss", grouped = swiss && t.format === "swiss_cut";
    for (const m of source2.remote.matches) {
      const id2 = source2.slug + ":" + m.id, live = t.liveMatches?.[id2], battle2 = t.battleHistory?.[id2] || live?.battle;
      const resultReviewPending = m.status === "complete" && live?.stadiumId && battle2 && battle2.syncState !== "verified" && !battle2.completedAt;
      matches2.push({ ...clone(m), id: id2, a: map.get(m.a), b: m.b ? map.get(m.b) : null, winner: resultReviewPending ? null : m.winner ? map.get(m.winner) : null, scoreA: resultReviewPending ? null : m.scoreA, scoreB: resultReviewPending ? null : m.scoreB, status: resultReviewPending ? "pending" : m.status, ...resultReviewPending ? { resultReviewPending: true } : {}, groupId: swiss ? source2.label : null, stage: swiss ? "swiss" : "elimination", sourceSlug: source2.slug, sourceMatchId: m.id, sourceA: m.a, sourceB: m.b });
    }
    const standings = source2.remote.standings;
    const waiting = source2.remote.standingsPending === true;
    if (waiting) pendingRoundSync = true;
    if (!standings?.available || standings.stale) {
      standingsAvailable = false;
      continue;
    }
    const stamp = Date.parse(standings.fetchedAt || source2.remote.syncedAt);
    if (Number.isFinite(stamp)) oldest = Math.min(oldest, stamp);
    const sourceStage = standings.stages.find((s) => s.stage === "final");
    if (!sourceStage) {
      standingsAvailable = false;
      continue;
    }
    stages.push({ ...clone(sourceStage), stage: grouped ? "group" : "final", groupId: grouped ? source2.label : null, name: grouped ? "Group " + source2.label : sourceStage.name, pendingRoundSync: waiting });
    const official = standings.rows.filter((r) => r.stage === "final");
    const applied = swiss ? decisions.filter((c) => c.group === source2.label) : [];
    const displayed = applied.length ? orderedRows(t, source2, official) : official;
    for (const [index, row] of displayed.entries()) {
      const localID = map.get(row.participantId);
      if (!localID) fail8("CHALLONGE_PLAYER_MAPPING_REQUIRED");
      const ruled = applied.some((c) => c.ids.includes(localID)), rank = ruled ? index + 1 : row.rank;
      rows.push({ ...clone(row), ...ruled ? { rank, providerRank: row.rank, manualTieBreak: true } : {}, participantId: localID, stage: grouped ? "group" : "final", groupId: grouped ? source2.label : null });
      if (!grouped) {
        const e = entries.find((e2) => e2.id === localID);
        if (e) e.rank = rank;
      }
    }
  }
  const remoteState = { prepared: "pending", live: t.format === "swiss_cut" ? "group_stages_underway" : "underway", final_prepared: "group_stages_finalized", final_live: "underway", complete: "complete" }[g.status];
  t.remote = { id: t.id, slug: null, title: t.title, state: remoteState, format: t.format, settings: { engineMode: "api-groups", ...t.format === "swiss_cut" ? { groupStage: { swiss_rounds: t.swissRounds, participant_count_to_advance_per_group: t.cut } } : {} }, entries, matches: matches2, standings: { available: standingsAvailable, source: "challonge-v2.1", fetchedAt: (/* @__PURE__ */ new Date()).toISOString(), stale: false, finalStageReady: t.format === "elimination" || !!final, stages, rows }, syncedAt: (/* @__PURE__ */ new Date()).toISOString() };
  if (Number.isFinite(oldest)) t.remote.standings.fetchedAt = new Date(oldest).toISOString();
  if (pendingRoundSync) Object.assign(t.remote.standings, { stale: true, pendingRoundSync: true });
  if (t.tieBreaks && t.format !== "elimination") {
    const verified = !g.dirty && sources2.length === (t.format === "swiss_cut" ? t.groupCount : 1) && sources2.every((s) => s.kind === "swiss" && checkTieBreaks(s.remote, t.tieBreaks) === "verified");
    t.remote.settings.swissTieBreaks = { order: [...t.tieBreaks], verified };
  }
  t.status = g.status === "prepared" ? "draft" : g.status === "complete" ? "ended" : "live";
  t.stage = t.format === "elimination" || t.format === "swiss_cut" && ["final_prepared", "final_live", "complete"].includes(g.status) ? "elimination" : "swiss";
  t.rounds = [...new Set(matches2.map((m) => m.stage + ":" + m.round))].map((key) => {
    const [stage, round] = key.split(":");
    return { stage, number: Number(round), matches: matches2.filter((m) => m.stage === stage && m.round === Number(round)) };
  });
  for (const m of matches2) if (["complete", "bye"].includes(m.status) && t.liveMatches) delete t.liveMatches[m.id];
  delete t.sourceSlug;
  return t;
}
async function prepareGroups(t, provider, { generationToken = randomUUID(), onSource, onWriteAttempt } = {}) {
  if (t.apiGroups && t.apiGroups.status !== "prepared") fail8("DRAFT_REQUIRED");
  if (t.apiGroups?.pendingSources?.length) fail8("API_SOURCE_OPERATION_NEEDS_REVIEW");
  const plan = plans(t), old = t.apiGroups;
  if (!old) t.apiGroups = { mode: "challonge-api-groups", status: "prepared", generation: 0, sources: [], retiredSources: [] };
  const g = t.apiGroups, prepared = [];
  for (const p of plan) {
    const existing = g.sources.find((s) => s.kind === p.kind && s.label === p.label && s.planFingerprint === p.fingerprint);
    if (existing) {
      await readForPreparation(existing, t, provider, "underway", { onSource, onWriteAttempt, reuse: true });
      requireFreshPreview(existing, t, { draftPreview: true });
      prepared.push(existing);
    } else prepared.push(await newSource(t, provider, { label: p.label, kind: p.kind, entries: p.entries, fingerprint: p.fingerprint, token: generationToken, onSource, onWriteAttempt }));
  }
  g.retiredSources.push(...g.sources.filter((s) => !prepared.some((p) => p.slug === s.slug)).map((s) => ({ label: s.label, slug: s.slug, kind: s.kind, entryIds: s.entryIds })));
  Object.assign(g, { sources: prepared, generation: g.generation + 1, status: "prepared", dirty: false, planFingerprint: apiPlanFingerprint(t), previewFingerprint: previewFingerprint(prepared), pendingSources: [] });
  return updateProjection(t);
}
async function verifyAndRelease(t, provider, fingerprint) {
  const g = state(t);
  if (g.status !== "prepared" || g.dirty || g.planFingerprint !== apiPlanFingerprint(t)) fail8("API_PREVIEW_CHANGED");
  if (!fingerprint || fingerprint !== g.previewFingerprint) fail8("API_PREVIEW_CHANGED");
  for (const source2 of g.sources) {
    source2.remote = await provider.read(source2.slug);
    requireFreshPreview(source2, t);
  }
  if (previewFingerprint(g.sources) !== fingerprint) fail8("API_PREVIEW_CHANGED");
  assertNoSelfMatch(t, g.sources);
  g.status = "live";
  return updateProjection(t);
}
async function refreshGroups(t, provider) {
  const g = state(t);
  for (const source2 of [...g.sources, ...g.finalSource ? [g.finalSource] : []]) {
    source2.remote = await provider.read(source2.slug);
    assertSource(source2);
    checkRounds(source2, t);
  }
  if (g.status === "prepared" && previewFingerprint(g.sources) !== g.previewFingerprint) g.dirty = true;
  return updateProjection(t);
}
var FULL_SNAPSHOT_MS = 5 * 60 * 1e3;
var samePair = (a, b) => a && b && a.id === b.id && a.a === b.a && a.b === b.b && a.round === b.round && a.stage === b.stage;
function validateScoreSnapshot(source2, t) {
  assertSource(source2);
  assertSourceSettings(source2, t);
  if (source2.remote.slug !== source2.slug) fail8("CHALLONGE_STALE_MATCH");
}
async function verifiedMatchReceipt(provider, source2, original, result) {
  const { data } = result || {}, x = data?.attributes;
  if (data?.id != null && String(data.id) !== original.id) fail8("CHALLONGE_WRITE_NOT_VERIFIED");
  if (x?.state && x.state !== "complete") fail8("CHALLONGE_WRITE_NOT_VERIFIED");
  const complete = data?.id != null && x?.state === "complete" && x.round != null && Object.hasOwn(x, "winner_id") && (x.points_by_participant?.length === 2 || x.score_in_sets?.length);
  const receipt = complete ? result : await provider.readMatch(source2.slug, original.id);
  return singleMatch(source2.remote, receipt);
}
async function reloadScoreSource(source2, t, provider) {
  const prior = source2.remote;
  const snapshot2 = await provider.read(source2.slug);
  if (prior.id != null && snapshot2.id !== prior.id) fail8("CHALLONGE_STALE_MATCH");
  validateScoreSnapshot({ ...source2, remote: snapshot2 }, t);
  source2.remote = snapshot2;
}
async function inspectScoreMatch(source2, t, provider, cached) {
  const r = source2.remote, age = Date.now() - Date.parse(r.syncedAt);
  if (typeof provider.readMatch === "function" && r.state === "underway" && age >= 0 && age < FULL_SNAPSHOT_MS) {
    validateScoreSnapshot(source2, t);
    return singleMatch(r, await provider.readMatch(source2.slug, cached.id));
  }
  await reloadScoreSource(source2, t, provider);
  return source2.remote.matches.find((x) => x.id === cached.id);
}
function hasMoreInRound(source2, match) {
  return source2.kind === "swiss" && source2.remote.matches.some((other) => other.id !== match.id && other.b && other.round === match.round && other.status === "pending");
}
async function scoreGroup(t, provider, id2, a, b, { onWriteAttempt = () => {
} } = {}) {
  const g = state(t);
  if (!["live", "final_live"].includes(g.status) || g.dirty) fail8("API_MATCHES_NOT_RELEASED");
  const m = t.remote?.matches.find((m2) => m2.id === id2), expectedStage = g.status === "final_live" || t.format === "elimination" ? "elimination" : "swiss";
  if (!m?.b || m.status !== "pending" || m.stage !== expectedStage) fail8("MATCH_UNAVAILABLE");
  if (m.stage === "swiss" && numberValue(m.round) > t.swissRounds) fail8("CHALLONGE_SWISS_EXTRA_ROUND");
  const target = m.stage === "swiss" ? t.targetScore || 4 : t.finalTargetScore || 4;
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0 && n <= target + 2) || a === b && !(m.stage === "swiss" && t.allowDraws) || a !== b && (Math.max(a, b) < target || Math.min(a, b) >= target)) fail8("INVALID_SCORE");
  const source2 = [...g.sources, ...g.finalSource ? [g.finalSource] : []].find((s) => s.slug === m.sourceSlug);
  if (!source2) fail8("CHALLONGE_PLAYER_MAPPING_REQUIRED");
  const cached = source2.remote.matches.find((x) => x.id === m.sourceMatchId), matchHash = (x) => hash3([x?.id, x?.a, x?.b, x?.scoreA, x?.scoreB, x?.winner, x?.status]);
  if (!cached?.b || cached.status !== "pending" || cached.round !== m.round || cached.stage !== m.stage) fail8("CHALLONGE_STALE_MATCH");
  const original = await inspectScoreMatch(source2, t, provider, cached);
  if (!samePair(original, cached) || original.status !== "pending" || original.a !== m.sourceA || original.b !== m.sourceB || matchHash(original) !== matchHash(cached)) fail8("CHALLONGE_STALE_MATCH");
  const partial = typeof provider.readMatch === "function" && hasMoreInRound(source2, original);
  onWriteAttempt();
  const result = await provider.score(source2.slug, original, a, b);
  let saved;
  if (partial) {
    saved = await verifiedMatchReceipt(provider, source2, original, result);
  } else {
    await reloadScoreSource(source2, t, provider);
    saved = source2.remote.matches.find((x) => x.id === original.id);
  }
  if (!samePair(saved, original) || saved.status !== "complete" || saved.scoreA !== a || saved.scoreB !== b || saved.winner !== (a === b ? null : a > b ? original.a : original.b)) fail8("CHALLONGE_WRITE_NOT_VERIFIED");
  if (partial) {
    const target2 = source2.remote.matches.find((x) => x.id === original.id);
    Object.assign(target2, saved);
    source2.remote.standingsPending = true;
  }
  return updateProjection(t);
}
function qualifiers(t) {
  const g = state(t), groups = [];
  for (const source2 of g.sources) {
    checkRounds(source2, t);
    if (!["awaiting_review", "complete"].includes(source2.remote.state) || source2.remote.matches.some((m) => m.b && m.status !== "complete")) fail8("CHALLONGE_ROUND_INCOMPLETE");
    const standings = source2.remote.standings;
    if (!standings?.available || standings.stale || source2.remote.standingsPending) fail8("CHALLONGE_STANDINGS_REQUIRED");
    const rows = standings.rows.filter((r) => r.stage === "final"), map = assertSource(source2);
    if (rows.length !== source2.entryIds.length || rows.some((r, index) => !Number.isInteger(r.rank) || !map.has(r.participantId) || index > 0 && r.rank < rows[index - 1].rank) || new Set(rows.map((r) => r.participantId)).size !== rows.length) fail8("CHALLONGE_INVALID_STANDINGS");
    if (t.tieBreaks) assertSourceSettings(source2, t);
    const selected = t.tieBreaks ? orderedRows(t, source2, rows, { requireDecision: true }) : rows;
    if (rows[t.cut] && rows[t.cut - 1]?.rank === rows[t.cut].rank && (!t.tieBreaks || !tieCases(t).some((c) => c.group === source2.label && c.order && c.required))) fail8("API_QUALIFIER_TIE_REQUIRES_RULING");
    groups.push(selected.slice(0, t.cut).map((r) => map.get(r.participantId)));
  }
  return Array.from({ length: t.cut }, (_, i) => groups.map((group) => group[i])).flat();
}
async function prepareFinal(t, provider, { generationToken = randomUUID(), seedOrder, onSource, onWriteAttempt } = {}) {
  const g = state(t);
  if (t.format !== "swiss_cut") fail8("API_TWO_STAGE_REQUIRED");
  if (!["live", "final_prepared"].includes(g.status)) fail8("API_SWISS_STAGE_REQUIRED");
  if (g.pendingSources?.length) fail8("API_SOURCE_OPERATION_NEEDS_REVIEW");
  if (g.status === "final_prepared" && g.finalSource && scored(g.finalSource)) fail8("API_PREVIEW_ALREADY_SCORED");
  for (const source2 of g.sources) {
    source2.remote = await provider.read(source2.slug);
    assertSource(source2);
  }
  const selected = qualifiers(t), order = seedOrder || selected;
  if (order.length !== selected.length || new Set(order).size !== selected.length || order.some((id2) => !selected.includes(id2))) fail8("API_INVALID_FINAL_SEEDS");
  if (order.length < 2) fail8("API_FINAL_AT_LEAST_TWO");
  const byID = new Map(t.entries.map((e) => [e.id, e]));
  const final = await newSource(t, provider, { label: "FINAL", kind: "elimination", entries: order.map((id2) => byID.get(id2)), fingerprint: hash3(order), token: generationToken, onSource, onWriteAttempt });
  if (g.finalSource) g.retiredSources.push({ label: "FINAL", slug: g.finalSource.slug, kind: "elimination", entryIds: g.finalSource.entryIds });
  Object.assign(g, { finalSource: final, status: "final_prepared", finalSeedOrder: order, previewFingerprint: previewFingerprint([final]), pendingSources: [] });
  return updateProjection(t);
}
async function releaseFinal(t, provider, fingerprint) {
  const g = state(t);
  if (g.status !== "final_prepared" || !fingerprint || fingerprint !== g.previewFingerprint) fail8("API_PREVIEW_CHANGED");
  g.finalSource.remote = await provider.read(g.finalSource.slug);
  requireFreshPreview(g.finalSource, t);
  if (previewFingerprint([g.finalSource]) !== fingerprint) fail8("API_PREVIEW_CHANGED");
  assertNoSelfMatch(t, [g.finalSource]);
  g.status = "final_live";
  return updateProjection(t);
}
async function finalizeFinal(t, provider, { onWriteAttempt = () => {
} } = {}) {
  const g = state(t), standalone = t.format !== "swiss_cut";
  if (standalone ? g.status !== "live" || g.sources.length !== 1 || g.finalSource : g.status !== "final_live") fail8("API_FINAL_STAGE_REQUIRED");
  if (g.dirty || g.pendingSources?.length) fail8("API_SOURCE_OPERATION_NEEDS_REVIEW");
  const source2 = standalone ? g.sources[0] : g.finalSource;
  source2.remote = await provider.read(source2.slug);
  assertSource(source2);
  assertSourceSettings(source2, t);
  if (!["awaiting_review", "complete"].includes(source2.remote.state) || source2.remote.matches.some((m) => m.b && m.status !== "complete")) fail8("CHALLONGE_ROUND_INCOMPLETE");
  if (t.format === "swiss" && t.tieBreaks) orderedRows(t, source2, source2.remote.standings?.rows?.filter((r) => r.stage === "final") ?? [], { requireDecision: true });
  if (source2.remote.state !== "complete") {
    onWriteAttempt();
    await provider.control(source2.slug, "finalize");
  }
  source2.remote = await provider.read(source2.slug);
  assertSource(source2);
  if (source2.remote.state !== "complete") fail8("CHALLONGE_WRITE_NOT_VERIFIED");
  g.status = "complete";
  return updateProjection(t);
}

// backend/supabase/functions/gg-glory/core/battle-scoring.mjs
import { randomUUID as randomUUID2 } from "node:crypto";
var FINISH_POINTS = Object.freeze({ spin: 1, over: 2, burst: 2, xtreme: 3, draw: 0 });
var fail9 = (code) => {
  throw Error(code);
};
var side = (value) => value === "a" || value === "b";
var validFinish = (finish, player) => Object.hasOwn(FINISH_POINTS, finish) && (finish === "draw" ? player == null : side(player));
var clone2 = (value) => structuredClone(value);
var safeID = (value) => typeof value === "string" && value.length > 0 && value.length <= 160;
var administrativeTypes = /* @__PURE__ */ new Set(["no_show", "withdrawal", "disqualification"]);
function validAdministrativeResult(value, target) {
  return administrativeTypes.has(value?.rulingType) && side(value.winner) && [value.scoreA, value.scoreB].every((score) => Number.isInteger(score) && score >= 0 && score <= target + 2) && value.scoreA !== value.scoreB && Math.max(value.scoreA, value.scoreB) >= target && Math.min(value.scoreA, value.scoreB) < target && (value.winner === "a" ? value.scoreA > value.scoreB : value.scoreB > value.scoreA);
}
function timestamp(now) {
  const value = new Date(now);
  if (!Number.isFinite(value.getTime())) fail9("INVALID_BATTLE_TIME");
  return value.toISOString();
}
function targetValue(value) {
  if (!Number.isInteger(value) || value < 1 || value > 100) fail9("INVALID_BATTLE_TARGET");
  return value;
}
function battle(live) {
  const b = live?.battle;
  if (!b || b.version !== 1 || !Array.isArray(b.events) || typeof b.arrivals?.a !== "boolean" || typeof b.arrivals?.b !== "boolean") fail9("BATTLE_NOT_OPEN");
  return b;
}
function sideSnapshot(value) {
  if (!value || !safeID(value.leftParticipantId) || !safeID(value.rightParticipantId) || value.leftParticipantId === value.rightParticipantId || !Number.isSafeInteger(value.revision) || value.revision < 0 || value.viewpoint !== "judge_camera" || !["list_order", "judge_swap"].includes(value.basis)) fail9("INVALID_BATTLE_SIDES");
  return { leftParticipantId: value.leftParticipantId, rightParticipantId: value.rightParticipantId, revision: value.revision, viewpoint: "judge_camera", basis: value.basis };
}
var sameSides = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function physicalSides(match, live) {
  if (!safeID(match?.a) || !safeID(match?.b) || match.a === match.b) return null;
  const stored = live?.battle?.sides;
  const value = stored ? sideSnapshot(stored) : { leftParticipantId: match.a, rightParticipantId: match.b, revision: 0, viewpoint: "judge_camera", basis: "list_order" };
  if (![match.a, match.b].includes(value.leftParticipantId) || ![match.a, match.b].includes(value.rightParticipantId)) fail9("INVALID_BATTLE_SIDES");
  return value;
}
function ledger(live) {
  const b = battle(live), ids = /* @__PURE__ */ new Set(), finishes = /* @__PURE__ */ new Map(), voided = /* @__PURE__ */ new Set(), administrative = /* @__PURE__ */ new Map(), voidedAdministrative = /* @__PURE__ */ new Set(), rows = [];
  let finishA = 0, finishB = 0, a = 0, c = 0, currentAdministrative = null, recordedSides = null;
  for (const event of b.events) {
    if (!safeID(event.id) || ids.has(event.id)) fail9("INVALID_BATTLE_HISTORY");
    ids.add(event.id);
    if (event.type === "swap_sides") {
      const before = sideSnapshot(event.beforeSides), after = sideSnapshot(event.sides);
      if (recordedSides && !sameSides(recordedSides, before) || after.revision !== before.revision + 1 || after.basis !== "judge_swap" || after.leftParticipantId !== before.rightParticipantId || after.rightParticipantId !== before.leftParticipantId) fail9("INVALID_BATTLE_HISTORY");
      recordedSides = after;
    } else if (event.sides) {
      const snapshot2 = sideSnapshot(event.sides);
      if (recordedSides && !sameSides(recordedSides, snapshot2)) fail9("INVALID_BATTLE_HISTORY");
      recordedSides = snapshot2;
    }
    if (event.type === "finish") {
      if (!validFinish(event.finish, event.side)) fail9("INVALID_BATTLE_HISTORY");
      const points = FINISH_POINTS[event.finish];
      if (event.side === "a") finishA += points;
      if (event.side === "b") finishB += points;
      finishes.set(event.id, { side: event.side, points });
    } else if (event.type === "void_finish") {
      const previous = finishes.get(event.targetEventId);
      if (!previous || voided.has(event.targetEventId)) fail9("INVALID_BATTLE_HISTORY");
      voided.add(event.targetEventId);
      if (previous.side === "a") finishA -= previous.points;
      if (previous.side === "b") finishB -= previous.points;
    } else if (event.type === "administrative_result") {
      if (!Number.isInteger(event.target) || event.target < 1 || event.target > 100 || !validAdministrativeResult(event, event.target) || currentAdministrative) fail9("INVALID_BATTLE_HISTORY");
      administrative.set(event.id, event);
      currentAdministrative = event;
    } else if (event.type === "void_administrative_result") {
      if (!administrative.has(event.targetEventId) || voidedAdministrative.has(event.targetEventId) || currentAdministrative?.id !== event.targetEventId) fail9("INVALID_BATTLE_HISTORY");
      voidedAdministrative.add(event.targetEventId);
      currentAdministrative = null;
    } else if (!["open_match", "arrival", "call_player", "complete_match", "swap_sides"].includes(event.type)) fail9("INVALID_BATTLE_HISTORY");
    a = currentAdministrative ? currentAdministrative.scoreA : finishA;
    c = currentAdministrative ? currentAdministrative.scoreB : finishB;
    rows.push({ event, scoreAfterA: a, scoreAfterB: c });
  }
  if (b.sides && recordedSides && !sameSides(sideSnapshot(b.sides), recordedSides)) fail9("INVALID_BATTLE_HISTORY");
  return { a, b: c, rows, finishes, voided, administrativeResult: currentAdministrative, voidedAdministrative };
}
function battleScores(live) {
  if (!live?.battle) return { a: 0, b: 0 };
  const value = ledger(live);
  return { a: value.a, b: value.b };
}
function hasAdministrativeResult(live) {
  return !!live?.battle && !!ledger(live).administrativeResult;
}
function completion(live, target) {
  const scores = battleScores(live), targetReached = scores.a >= target || scores.b >= target;
  return { scores, targetReached, winner: targetReached ? scores.a > scores.b ? "a" : scores.b > scores.a ? "b" : null : null };
}
function publicReason(reason) {
  if (typeof reason !== "string") return void 0;
  const clean = reason.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  return /(?:https?:|www\.|\S+@\S+|\+?\d[\d ()-]{6,}\d)/i.test(clean) ? "Correction" : clean;
}
function publicBattle(live, { target = 4, match = null } = {}) {
  if (!live?.battle) return { enabled: false };
  target = targetValue(target);
  const b = battle(live), value = ledger(live), state2 = completion(live, target);
  const completed = live.status === "complete" || b.syncState === "verified" || !!b.completedAt;
  const events = value.rows.map(({ event: e, scoreAfterA, scoreAfterB }) => {
    const out = { id: e.id, type: e.type, scoreAfterA, scoreAfterB, createdAt: e.createdAt };
    for (const key of ["side", "finish", "present", "targetEventId"]) if (e[key] !== void 0) out[key] = e[key];
    if (e.sides) out.sides = sideSnapshot(e.sides);
    if (e.type === "swap_sides") out.beforeSides = sideSnapshot(e.beforeSides);
    if (e.sides && safeID(e.stadiumId)) out.stadiumId = e.stadiumId;
    if (e.type === "finish") {
      out.points = FINISH_POINTS[e.finish];
      out.voided = value.voided.has(e.id);
    }
    if (e.type === "void_finish" || e.type === "void_administrative_result") out.reason = publicReason(e.reason);
    if (e.type === "administrative_result") {
      out.rulingType = e.rulingType;
      out.winner = e.winner;
      out.scoreA = e.scoreA;
      out.scoreB = e.scoreB;
      out.reason = publicReason(e.reason);
      out.voided = value.voidedAdministrative.has(e.id);
    }
    return out;
  });
  const ruling = value.administrativeResult, administrativeResult = ruling ? { id: ruling.id, rulingType: ruling.rulingType, winner: ruling.winner, scoreA: ruling.scoreA, scoreB: ruling.scoreB, reason: publicReason(ruling.reason) } : null;
  return { enabled: true, version: 1, sides: match ? physicalSides(match, live) : b.sides ? sideSnapshot(b.sides) : null, canSwapSides: false, arrivals: clone2(b.arrivals), scores: state2.scores, scoreA: state2.scores.a, scoreB: state2.scores.b, target, targetReached: state2.targetReached, winner: state2.winner, administrativeResult, canComplete: state2.targetReached && (b.arrivals.a && b.arrivals.b || !!ruling) && !completed && !b.completionRequested, completed, syncState: completed ? "verified" : b.syncState || "draft", events };
}
function applyBattleCommand(match, live, command, { actorId, stadiumId, target = 4, now = Date.now(), eventId = randomUUID2(), recallCooldownMs = 15e3, canAdjudicate = false } = {}) {
  target = targetValue(target);
  if (!safeID(actorId)) fail9("BATTLE_ACTOR_REQUIRED");
  if (!safeID(eventId)) fail9("INVALID_BATTLE_EVENT_ID");
  if (!match?.id || !match.a || !match.b || ["complete", "bye", "cancelled"].includes(match.status) || live?.status === "complete") fail9("MATCH_UNAVAILABLE");
  if (!command || typeof command.type !== "string") fail9("INVALID_BATTLE_COMMAND");
  const next = clone2(live || {}), createdAt = timestamp(now);
  let completionRequested = false;
  if (command.type === "open_match") {
    if (!safeID(stadiumId)) fail9("STADIUM_REQUIRED");
    if ([next.stadiumId, match.stadiumId].some((id2) => id2 != null && id2 !== stadiumId)) fail9("MATCH_ALREADY_ASSIGNED");
    if (next.battle) {
      const state2 = completion(next, target);
      return { live: next, scores: state2.scores, canComplete: state2.targetReached && (next.battle.arrivals.a && next.battle.arrivals.b || hasAdministrativeResult(next)) && !next.battle.completionRequested && !next.battle.completedAt, completionRequested: false };
    }
    const called = next.status === "called", lastCall = called && Number.isFinite(Date.parse(next.lastCalledAt)) ? next.lastCalledAt : createdAt;
    next.stadiumId = stadiumId;
    next.status = "called";
    if (!called) next.callSequence = (next.callSequence || 0) + 1;
    next.lastCalledAt = lastCall;
    next.lastCalledSide = null;
    const sides = physicalSides(match, next);
    next.battle = { version: 1, sides, arrivals: { a: false, b: false }, events: [{ id: eventId, type: "open_match", actorId, createdAt, stadiumId, sides: clone2(sides) }], openedBy: actorId, openedAt: createdAt, lastCalls: {}, syncState: "draft" };
  } else {
    const b = battle(next);
    if (b.completedAt || b.completionRequested || ["pending", "syncing", "verified", "needs_review"].includes(b.syncState)) fail9("BATTLE_COMPLETION_PENDING");
    const derived = ledger(next);
    if (derived.rows.some((row) => row.event.id === eventId)) fail9("DUPLICATE_BATTLE_EVENT");
    const add = (event) => b.events.push({ id: eventId, ...event, actorId, createdAt });
    if (derived.administrativeResult && !["complete_match", "void_administrative_result"].includes(command.type)) fail9("ADMINISTRATIVE_RESULT_LOCKED");
    if (command.type === "administrative_result") {
      if (canAdjudicate !== true) fail9("HEAD_JUDGE_REQUIRED");
      if (command.confirmed !== true) fail9("ADMINISTRATIVE_CONFIRMATION_REQUIRED");
      if (!validAdministrativeResult(command, target)) fail9("INVALID_ADMINISTRATIVE_RESULT");
      if (typeof command.reason !== "string" || !command.reason.trim() || command.reason.length > 160) fail9("ADMINISTRATIVE_REASON_REQUIRED");
      add({ type: "administrative_result", rulingType: command.rulingType, winner: command.winner, scoreA: command.scoreA, scoreB: command.scoreB, target, reason: command.reason.trim() });
    } else if (command.type === "void_administrative_result") {
      if (canAdjudicate !== true) fail9("HEAD_JUDGE_REQUIRED");
      if (command.confirmed !== true) fail9("ADMINISTRATIVE_CONFIRMATION_REQUIRED");
      if (!derived.administrativeResult || command.eventId !== derived.administrativeResult.id) fail9("ADMINISTRATIVE_RESULT_NOT_FOUND");
      if (typeof command.reason !== "string" || !command.reason.trim() || command.reason.length > 160) fail9("ADMINISTRATIVE_REASON_REQUIRED");
      add({ type: "void_administrative_result", targetEventId: command.eventId, reason: command.reason.trim() });
    } else if (command.type === "arrival") {
      if (!side(command.side) || typeof command.present !== "boolean") fail9("INVALID_PLAYER_ARRIVAL");
      if (command.present === false && b.events.some((event) => event.type === "finish")) fail9("ARRIVAL_LOCKED");
      if (b.arrivals[command.side] !== command.present) {
        b.arrivals[command.side] = command.present;
        add({ type: "arrival", side: command.side, present: command.present });
      }
      next.status = b.arrivals.a && b.arrivals.b ? "in_progress" : "called";
    } else if (command.type === "call_player") {
      if (!side(command.side)) fail9("INVALID_PLAYER_SIDE");
      if (b.arrivals[command.side]) fail9("PLAYER_ALREADY_PRESENT");
      if (!Number.isFinite(recallCooldownMs) || recallCooldownMs < 0) fail9("INVALID_RECALL_COOLDOWN");
      const previous = b.lastCalls?.[command.side];
      if (previous && Date.parse(createdAt) - Date.parse(previous) < recallCooldownMs) fail9("RECALL_COOLDOWN");
      b.lastCalls ||= {};
      b.lastCalls[command.side] = createdAt;
      next.status = "called";
      next.callSequence = (next.callSequence || 0) + 1;
      next.lastCalledAt = createdAt;
      next.lastCalledSide = command.side;
      add({ type: "call_player", side: command.side });
    } else if (command.type === "swap_sides") {
      if (!safeID(next.stadiumId) || !["called", "in_progress"].includes(next.status)) fail9("BATTLE_NOT_OPEN");
      if (derived.a >= target || derived.b >= target) fail9("TARGET_ALREADY_REACHED");
      const beforeSides = physicalSides(match, next);
      if (!beforeSides) fail9("INVALID_BATTLE_SIDES");
      b.sides = { ...beforeSides, leftParticipantId: beforeSides.rightParticipantId, rightParticipantId: beforeSides.leftParticipantId, revision: beforeSides.revision + 1, basis: "judge_swap" };
      add({ type: "swap_sides", stadiumId: next.stadiumId, beforeSides: clone2(beforeSides), sides: clone2(b.sides) });
    } else if (command.type === "finish") {
      if (!b.arrivals.a || !b.arrivals.b || next.status !== "in_progress") fail9("BOTH_PLAYERS_REQUIRED");
      if (derived.a >= target || derived.b >= target) fail9("TARGET_ALREADY_REACHED");
      if (!validFinish(command.finish, command.side)) fail9("INVALID_FINISH");
      b.sides = physicalSides(match, next);
      add({ type: "finish", side: command.finish === "draw" ? null : command.side, finish: command.finish, points: FINISH_POINTS[command.finish], stadiumId: next.stadiumId, sides: clone2(b.sides) });
    } else if (command.type === "void_finish") {
      if (!safeID(command.eventId) || !derived.finishes.has(command.eventId)) fail9("FINISH_NOT_FOUND");
      if (derived.voided.has(command.eventId)) fail9("FINISH_ALREADY_VOIDED");
      if (typeof command.reason !== "string" || !command.reason.trim() || command.reason.length > 160) fail9("CORRECTION_REASON_REQUIRED");
      add({ type: "void_finish", targetEventId: command.eventId, reason: command.reason.trim() });
    } else if (command.type === "complete_match") {
      if (command.confirmed !== true) fail9("RESULT_CONFIRMATION_REQUIRED");
      if (derived.administrativeResult) {
        if (canAdjudicate !== true) fail9("HEAD_JUDGE_REQUIRED");
      } else if (!b.arrivals.a || !b.arrivals.b || next.status !== "in_progress") fail9("BOTH_PLAYERS_REQUIRED");
      if (derived.a < target && derived.b < target) fail9("TARGET_NOT_REACHED");
      if (derived.a === derived.b) fail9("MATCH_WINNER_REQUIRED");
      b.completionRequested = true;
      b.completionRequestedAt = createdAt;
      b.syncState = "pending";
      completionRequested = true;
      add({ type: "complete_match" });
    } else fail9("INVALID_BATTLE_COMMAND");
  }
  const result = completion(next, target);
  return { live: next, scores: result.scores, canComplete: result.targetReached && (next.battle.arrivals.a && next.battle.arrivals.b || hasAdministrativeResult(next)) && !next.battle.completionRequested, completionRequested };
}

// backend/supabase/functions/gg-glory/core/server/stadium-control.mjs
var fail10 = (code) => {
  throw Error(code);
};
var judgesStadium = (stadium, actor) => [stadium.assignedJudge, stadium.backupJudge].includes(actor.id);
function openStadiumIndex(source2) {
  const entries = new Map(source2.entries.map((e) => [e.id, e.playerId])), stadiums = /* @__PURE__ */ new Map(), players = /* @__PURE__ */ new Map();
  for (const m of source2.matches) if (m.stadiumId && !["complete", "cancelled", "bye"].includes(m.status)) {
    if (!stadiums.has(m.stadiumId)) stadiums.set(m.stadiumId, /* @__PURE__ */ new Set());
    stadiums.get(m.stadiumId).add(m.id);
    for (const entryId of [m.a, m.b]) {
      const person = entries.get(entryId);
      if (person) {
        if (!players.has(person)) players.set(person, /* @__PURE__ */ new Set());
        players.get(person).add(m.id);
      }
    }
  }
  return { entries, stadiums, players };
}
function resolveOpenStadium(source2, config, actor, match, requestedId, index = null) {
  const admin = ["owner", "admin", "head_judge"].includes(actor.role);
  if (!judgeStaff(actor) || !admin && actor.role !== "judge") fail10("JUDGE_NOT_ASSIGNED");
  if (actor.role === "judge" && !config.judges.some((j) => j.id === actor.id && j.active && !j.pending)) fail10("JUDGE_NOT_ASSIGNED");
  const existing = match.stadiumId;
  let stadium;
  if (!admin) {
    const assigned = config.stadiums.filter((s) => judgesStadium(s, actor)), own = assigned.filter((s) => s.active && s.available);
    if (!own.length) fail10(assigned.length ? "STADIUM_UNAVAILABLE" : "JUDGE_NOT_ASSIGNED");
    if (own.length !== 1) fail10("STADIUM_SELECTION_REQUIRED");
    stadium = own[0];
    if (requestedId && requestedId !== stadium.id || existing && existing !== stadium.id) fail10("JUDGE_NOT_ASSIGNED");
  } else {
    if (existing && requestedId && requestedId !== existing) fail10("STADIUM_BUSY");
    stadium = config.stadiums.find((s) => s.id === (requestedId || existing));
  }
  if (!stadium?.active || !stadium.available) fail10(admin && !requestedId && !existing ? "STADIUM_SELECTION_REQUIRED" : "STADIUM_UNAVAILABLE");
  if (!admin && !judgesStadium(stadium, actor)) fail10("JUDGE_NOT_ASSIGNED");
  if (index ? [...index.stadiums.get(stadium.id) || []].some((id2) => id2 !== match.id) : source2.matches.some((other) => other.id !== match.id && other.stadiumId === stadium.id && !["complete", "cancelled", "bye"].includes(other.status))) fail10("STADIUM_BUSY");
  const identities = [match.a, match.b].map((id2) => index ? index.entries.get(id2) : source2.entries.find((e) => e.id === id2)?.playerId).filter(Boolean);
  if (match.a === match.b || identities.length === 2 && identities[0] === identities[1]) fail10("SELF_SLOT_RULING_REQUIRED");
  if (index ? identities.some((person) => [...index.players.get(person) || []].some((id2) => id2 !== match.id)) : source2.matches.some((other) => other.id !== match.id && other.stadiumId && !["complete", "cancelled", "bye"].includes(other.status) && [other.a, other.b].some((id2) => identities.includes(source2.entries.find((e) => e.id === id2)?.playerId)))) fail10("PLAYER_BUSY");
  return stadium;
}
function requireBattleJudge(config, actor, stadiumId) {
  const stadium = config.stadiums.find((s) => s.id === stadiumId);
  if (!stadium?.active || !stadium.available) fail10("STADIUM_UNAVAILABLE");
  if (!judgeStaff(actor) || !["owner", "admin", "head_judge"].includes(actor.role) && !(actor.role === "judge" && config.judges.some((j) => j.id === actor.id && j.active && !j.pending) && judgesStadium(stadium, actor))) fail10("JUDGE_NOT_ASSIGNED");
  return stadium;
}

// backend/supabase/functions/gg-glory/core/server/player-bindings.mjs
var fail11 = (code) => {
  throw Error(code);
};
var uuid = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
var playerId = (value) => typeof value === "string" && value.length > 0 && value.length <= 100 && !/[\u0000-\u001f\u007f]/.test(value);
var cleanName = (value) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 100) : "";
var liveStatuses = /* @__PURE__ */ new Set(["assigned", "called", "in_progress"]);
function canManagePlayerBindings(actor) {
  return !!actor && actor.preview !== true && actor.emailVerified === true && actor.aal === "aal2" && ["owner", "admin", "head_judge"].includes(actor.role);
}
function requireManager(actor) {
  if (!canManagePlayerBindings(actor)) fail11("PLAYER_BINDING_STAFF_REQUIRED");
}
async function observeVerifiedPlayers(tx, id2, actor) {
  if (!actor || actor.preview === true || actor.emailVerified !== true || actor.playersVerified !== true || !uuid(actor.id)) return;
  const values = /* @__PURE__ */ new Map();
  for (const profile of (Array.isArray(actor.playerProfiles) ? actor.playerProfiles : []).slice(0, 128)) if (playerId(profile?.playerId) && actor.playerIds?.includes(profile.playerId)) values.set(profile.playerId, cleanName(profile.displayName) || "GG Player");
  await tx.query(
    `WITH fresh AS (
   SELECT key AS player_id,value AS display_name FROM jsonb_each_text($3::jsonb)
 ), removed AS (
   DELETE FROM br_player_presence p WHERE p.room_id=$1 AND p.account_id=$2
    AND NOT EXISTS (SELECT 1 FROM fresh f WHERE f.player_id=p.player_id)
 )
 INSERT INTO br_player_presence(room_id,account_id,player_id,display_name,account_name)
 SELECT $1,$2,player_id,display_name,$4 FROM fresh ORDER BY player_id
 ON CONFLICT(room_id,account_id,player_id) DO UPDATE SET
 display_name=excluded.display_name,account_name=excluded.account_name,verified_at=excluded.verified_at`,
    [id2, actor.id, JSON.stringify(Object.fromEntries(values)), cleanName(actor.displayName) || "GG Member"]
  );
}
async function loadPlayerBindings(tx, id2) {
  return (await tx.query("SELECT entry_id,account_id,player_id,assigned_by,assigned_at FROM br_entry_bindings WHERE room_id=$1 ORDER BY entry_id", [id2])).rows;
}
function applyPlayerBindings(source2, bindings2 = []) {
  const copy = structuredClone(source2), map = new Map(bindings2.map((binding) => [binding.entry_id, binding]));
  for (const entry of copy.entries || []) {
    const binding = map.get(entry.id);
    if (binding) entry.playerId = binding.player_id;
  }
  return copy;
}
function personalEntryIds(source2, actor, bindings2 = []) {
  if (!actor?.id) return [];
  const map = new Map(bindings2.map((binding) => [binding.entry_id, binding])), owned = new Set(actor.playerIds || []);
  return (source2.entries || []).filter((entry) => {
    const binding = map.get(entry.id);
    return binding ? binding.account_id === actor.id && owned.has(binding.player_id) : !!entry.playerId && owned.has(entry.playerId);
  }).map((entry) => entry.id);
}
function entryBusy(source2, id2) {
  return (source2.matches || []).some((match) => [match.a, match.b].includes(id2) && !!match.stadiumId && liveStatuses.has(match.status));
}
async function listPlayerBindings(tx, id2, source2, actor, config, knownBindings) {
  if (!canManagePlayerBindings(actor)) return null;
  const candidates = (await tx.query("SELECT account_id,player_id,display_name,account_name FROM br_player_presence WHERE room_id=$1 AND verified_at>=now()-interval '30 minutes' ORDER BY display_name,account_id,player_id LIMIT 1000", [id2])).rows;
  const bindings2 = knownBindings ?? await loadPlayerBindings(tx, id2), byEntry = new Map(bindings2.map((binding) => [binding.entry_id, binding]));
  const known = new Map(candidates.map((candidate) => [candidate.account_id + "\0" + candidate.player_id, candidate]));
  return { candidates: candidates.map((candidate) => ({ accountId: candidate.account_id, playerId: candidate.player_id, displayName: candidate.display_name, accountName: candidate.account_name })), entries: (source2.entries || []).map((entry) => {
    const binding = byEntry.get(entry.id), candidate = binding && known.get(binding.account_id + "\0" + binding.player_id);
    return { id: entry.id, displayName: entry.displayName || entry.name || "GG Player", personKey: entry.playerId || entry.id, bound: !!binding, boundName: binding ? candidate?.display_name || "\u5DF2\u7ED1\u5B9A GG \u73A9\u5BB6" : null, locked: entryBusy(source2, entry.id) };
  }) };
}
async function bindPlayerEntries(tx, id2, source2, actor, config, command) {
  requireManager(actor);
  if (command?.type !== "player_binding" || !["bind", "unbind"].includes(command.action) || command.confirmed !== true) fail11("PLAYER_BINDING_CONFIRM_REQUIRED");
  if (!Array.isArray(command.entryIds) || !command.entryIds.length || command.entryIds.length > 128 || new Set(command.entryIds).size !== command.entryIds.length || command.entryIds.some((value) => typeof value !== "string" || value.length > 200)) fail11("INVALID_PLAYER_BINDING_ENTRIES");
  const entries = command.entryIds.map((key) => (source2.entries || []).find((entry) => entry.id === key));
  if (entries.some((entry) => !entry)) fail11("PLAYER_BINDING_ENTRY_NOT_FOUND");
  const previous = await loadPlayerBindings(tx, id2), selected = new Set(command.entryIds), oldById = new Map(previous.map((binding) => [binding.entry_id, binding]));
  let target = null;
  if (command.action === "bind") {
    if (!uuid(command.accountId) || !playerId(command.playerId)) fail11("INVALID_PLAYER_BINDING_TARGET");
    target = (await tx.query("SELECT account_id,player_id FROM br_player_presence WHERE room_id=$1 AND account_id=$2 AND player_id=$3 AND verified_at>=now()-interval '30 minutes'", [id2, command.accountId, command.playerId])).rows[0];
    if (!target) fail11("PLAYER_MUST_LOGIN_THIS_ROOM");
    const people = new Set(entries.map((entry) => entry.playerId).filter(Boolean));
    for (const entry of source2.entries || []) if (!selected.has(entry.id) && entry.playerId && people.has(entry.playerId)) {
      const bound = oldById.get(entry.id);
      if (bound && (bound.account_id !== target.account_id || bound.player_id !== target.player_id)) fail11("PLAYER_SLOTS_BINDING_CONFLICT");
    }
  }
  const same2 = (old) => target ? old?.account_id === target.account_id && old?.player_id === target.player_id : !old;
  const changed = entries.filter((entry) => !same2(oldById.get(entry.id)));
  if (changed.some((entry) => entryBusy(source2, entry.id))) fail11("PLAYER_BINDING_MATCH_ACTIVE");
  if (!changed.length) return { changed: 0 };
  for (const entry of changed) {
    if (target) await tx.query("INSERT INTO br_entry_bindings(room_id,entry_id,account_id,player_id,assigned_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(room_id,entry_id) DO UPDATE SET account_id=excluded.account_id,player_id=excluded.player_id,assigned_by=excluded.assigned_by,assigned_at=now()", [id2, entry.id, target.account_id, target.player_id, actor.id]);
    else await tx.query("DELETE FROM br_entry_bindings WHERE room_id=$1 AND entry_id=$2", [id2, entry.id]);
  }
  await tx.query("INSERT INTO br_player_binding_audit(room_id,actor_id,action,entry_ids,before_bindings,after_binding) VALUES($1,$2,$3,$4,$5,$6)", [id2, actor.id, command.action, JSON.stringify(changed.map((entry) => entry.id)), JSON.stringify(previous.filter((binding) => selected.has(binding.entry_id))), target ? JSON.stringify(target) : null]);
  return { changed: changed.length };
}

// backend/supabase/functions/gg-glory/core/glory/store.mjs
var fail12 = (c) => {
  throw Error(c);
};
async function gloryState(tx, id2) {
  return (await tx.query("SELECT state FROM glory_events WHERE id=$1", [id2])).rows[0]?.state;
}
function matches(t) {
  return t.remote?.matches || [];
}
function tournamentControlReady(t) {
  if (t.status !== "live") return false;
  if (t.apiGroups?.mode !== "challonge-api-groups") return true;
  return ["live", "final_live"].includes(t.apiGroups.status) && !t.apiGroups.dirty && !t.apiGroups.pendingSources?.length;
}
function snapshot(t) {
  const remote = t.remote;
  return { id: t.id, title: remote?.title || t.title, status: t.status, phase: t.apiGroups?.status || t.stage, controlReady: tournamentControlReady(t), round: Math.max(0, ...matches(t).filter((m) => m.stage === "swiss").map((m) => m.round)), rounds: t.swissRounds, revision: t.revision || 1, entries: t.entries.map((e) => ({ id: e.id, playerId: e.playerId, displayName: e.name + (e.slot ? " \xB7 " + e.slot : "") })), matches: matches(t).map((m) => {
    const live = t.liveMatches?.[m.id], battle2 = t.battleHistory?.[m.id] || live?.battle || m.battle;
    const held = m.status === "complete" && live?.stadiumId && battle2 && battle2.syncState !== "verified" && !battle2.completedAt;
    return { ...m, ...live || {}, target: m.stage === "elimination" ? t.finalTargetScore || 4 : t.targetScore || 4, battle: battle2, status: held ? live.status || "in_progress" : ["complete", "bye"].includes(m.status) ? "complete" : live?.status || m.status, ...held ? { resultReviewPending: true, scoreA: null, scoreB: null, winner: null } : {} };
  }) };
}
async function save(tx, t, actor, command, before) {
  t.revision = (t.revision || 0) + 1;
  await tx.query("UPDATE glory_events SET state=$1 WHERE id=$2", [JSON.stringify(t), t.id]);
  await tx.query("INSERT INTO glory_audit(event_id,actor_id,command,before_state) VALUES($1,$2,$3,$4)", [t.id, actor.id, JSON.stringify(command), JSON.stringify(before)]);
}
async function saveLocalBattle(tx, t, actor, op) {
  t.revision = (t.revision || 0) + 1;
  const change = await tx.query(
    `WITH audited AS (
   INSERT INTO glory_audit(event_id,actor_id,command,before_state)
   SELECT id,$2,$3,state FROM glory_events WHERE id=$1 RETURNING event_id
 )
 UPDATE glory_events e SET state=$4 FROM audited WHERE e.id=audited.event_id RETURNING e.id`,
    [t.id, actor.id, JSON.stringify(op), JSON.stringify(t)]
  );
  if (change.rows.length !== 1) fail12("EVENT_NOT_FOUND");
}
async function gloryTournamentCommand(tx, id2, actor, op, config, context2) {
  const before = context2?.before ?? await gloryState(tx, id2);
  if (!before) fail12("SOURCE_NOT_CONFIGURED");
  if (!tournamentControlReady(before)) fail12("TOURNAMENT_NOT_LIVE");
  const syncBusy = context2?.syncBusy ?? (await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows.length;
  if (syncBusy) fail12("CHALLONGE_SYNC_BUSY");
  const t = structuredClone(before);
  t.liveMatches ||= {};
  const m = matches(t).find((m2) => m2.id === op.matchId), admin = ["admin", "owner", "head_judge"].includes(actor.role);
  if (!m?.a || !m.b || m.status !== "pending") fail12("MATCH_UNAVAILABLE");
  if (m.stage === "swiss" && Number(m.round) > t.swissRounds) fail12("CHALLONGE_SWISS_EXTRA_ROUND");
  if (t.apiGroups?.mode === "challonge-api-groups" && m.stage !== (t.apiGroups.status === "final_live" || t.format === "elimination" ? "elimination" : "swiss")) fail12("MATCH_UNAVAILABLE");
  const current = t.liveMatches[m.id], stadium = config.stadiums.find((s) => s.id === (op.stadiumId || current?.stadiumId)), identitySource = context2?.source ?? applyPlayerBindings(snapshot(t), await loadPlayerBindings(tx, id2));
  if (op.type === "assign") {
    if (!admin && actor.role !== "mc") fail12("MC_REQUIRED");
    if (!stadium?.active || !stadium.available) fail12("STADIUM_UNAVAILABLE");
    if (current?.stadiumId || Object.entries(t.liveMatches).some(([key, v]) => key !== m.id && v.stadiumId === stadium.id && matches(t).some((x) => x.id === key && x.status === "pending"))) fail12("STADIUM_BUSY");
    const identities = [m.a, m.b].map((id3) => identitySource.entries.find((e) => e.id === id3)?.playerId).filter(Boolean);
    if (identities.length === 2 && identities[0] === identities[1]) fail12("SELF_SLOT_RULING_REQUIRED");
    if (matches(t).some((x) => x.id !== m.id && x.status === "pending" && t.liveMatches[x.id]?.stadiumId && [x.a, x.b].some((id3) => identities.includes(identitySource.entries.find((e) => e.id === id3)?.playerId)))) fail12("PLAYER_BUSY");
    t.liveMatches[m.id] = { stadiumId: stadium.id, status: "assigned", callSequence: 0 };
  } else if (["open_match", "arrival", "call_player", "finish", "void_finish", "swap_sides", "administrative_result", "void_administrative_result", "complete_match"].includes(op.type)) {
    const projected = identitySource, view = projected.matches.find((x) => x.id === m.id), target = view.target;
    const own = op.type === "open_match" ? resolveOpenStadium(projected, config, actor, view, op.stadiumId) : requireBattleJudge(config, actor, current?.stadiumId);
    const live = current ? { ...current, battle: current.battle || t.battleHistory?.[m.id] } : void 0;
    const result = applyBattleCommand(m, live, op, { actorId: actor.id, stadiumId: own.id, target, canAdjudicate: admin });
    if (op.type === "complete_match") fail12("CHALLONGE_SYNC_REQUIRED");
    t.liveMatches[m.id] = result.live;
    t.battleHistory ||= {};
    t.battleHistory[m.id] = structuredClone(result.live.battle);
  } else {
    if (!current?.stadiumId) fail12("ASSIGN_REQUIRED");
    const own = config.stadiums.find((s) => s.id === current.stadiumId);
    if (!own?.active || !own.available) fail12("STADIUM_UNAVAILABLE");
    if (actor.role === "judge" && ![own?.assignedJudge, own?.backupJudge].includes(actor.id)) fail12("JUDGE_NOT_ASSIGNED");
    if (op.type === "call") {
      if (!admin && !["mc", "judge"].includes(actor.role)) fail12("STAFF_REQUIRED");
      if (!["assigned", "called"].includes(current.status)) fail12("MATCH_NOT_WAITING");
      if (current.lastCalledAt && Date.now() - Date.parse(current.lastCalledAt) < 15e3) fail12("RECALL_COOLDOWN");
      Object.assign(current, { status: "called", callSequence: (current.callSequence || 0) + 1, lastCalledAt: (/* @__PURE__ */ new Date()).toISOString() });
    } else if (op.type === "start") {
      if (current.battle || t.battleHistory?.[m.id]) fail12("INDIVIDUAL_ARRIVALS_REQUIRED");
      if (!admin && actor.role !== "judge") fail12("JUDGE_NOT_ASSIGNED");
      if (current.status !== "called" || op.arrivalConfirmed !== true) fail12("ARRIVAL_CONFIRMATION_REQUIRED");
      current.status = "in_progress";
    } else if (op.type === "confirm_result") {
      if (current.battle || t.battleHistory?.[m.id]) fail12("DERIVED_BATTLE_SCORE_REQUIRED");
      fail12("CHALLONGE_SYNC_REQUIRED");
    } else if (op.type === "transfer") {
      if (!admin || op.confirmed !== true || typeof op.reason !== "string" || !op.reason.trim()) fail12("AUTHORIZED_TRANSFER_REQUIRED");
      if (!stadium?.active || !stadium.available || stadium.id === current.stadiumId || Object.entries(t.liveMatches).some(([key, v]) => key !== m.id && v.stadiumId === stadium.id && matches(t).some((x) => x.id === key && x.status === "pending"))) fail12("TRANSFER_TARGET_UNAVAILABLE");
      current.stadiumId = stadium.id;
    } else fail12("INVALID_SOURCE_COMMAND");
  }
  await saveLocalBattle(tx, t, actor, op);
  const source2 = snapshot(t);
  return { source: source2, match: source2.matches.find((x) => x.id === m.id) };
}
function gloryService(repo2, { sync = null } = {}) {
  return async (action, id2, actor, input) => {
    if (["directory", "directory_update", "claim"].includes(action)) return judgeDirectory(repo2)(action, id2, actor, input);
    if (!actor?.id || !["owner", "admin"].includes(actor.role) || actor.aal !== "aal2") fail12("STAFF_MFA_REQUIRED");
    if (["sync", "remote", "configure", "connection", "native_auth", "restore"].includes(action)) {
      if (!sync) fail12("CHALLONGE_NOT_CONFIGURED");
      return sync(action, id2, actor, input);
    }
    return repo2.transaction(async (tx) => {
      if (action === "list") return { events: (await tx.query("SELECT id,state FROM glory_events ORDER BY id")).rows.map((x) => ({ id: x.id, title: x.state.title, status: x.state.status, entries: x.state.entries.length })) };
      if (!/^[0-9a-f-]{36}$/i.test(id2 || "")) fail12("INVALID_EVENT_ID");
      if (action === "read") {
        const r2 = (await tx.query("SELECT e.state,r.revision FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1", [id2])).rows[0];
        const before2 = r2?.state;
        if (!before2) fail12("EVENT_NOT_FOUND");
        return { manualTies: before2.tieBreaks && before2.status !== "draft" ? tieCases(before2) : [], matchBattles: Object.fromEntries(snapshot(before2).matches.filter((m) => m.battle).map((m) => [m.id, publicBattle({ battle: m.battle, status: m.status }, { target: m.target || 4, match: m })])), state: before2, revision: String(r2.revision), standings: before2.remote?.entries.map((e) => ({ id: e.id, rank: e.rank, group: e.groupId, ...e.statistics })) || [], results: before2.remote?.entries.filter((e) => e.rank).map((e) => ({ id: e.id, rank: e.rank })) || [], groups: [...new Set(before2.entries.map((e) => e.group).filter(Boolean))] };
      }
      const r = (await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0], before = await gloryState(tx, id2);
      if (actor.preview === true && r && r.config.previewOnly !== true) fail12("DEMO_CANNOT_CHANGE_REAL_ROOM");
      if (action !== "command") fail12("INVALID_ACTION");
      if (!/^[0-9a-f-]{36}$/i.test(input.requestId || "")) fail12("INVALID_REQUEST_ID");
      const c = input.command, hash6 = createHash6("sha256").update(JSON.stringify(c)).digest("hex");
      const old = (await tx.query("SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3", [id2, actor.id, input.requestId])).rows[0];
      if (old) {
        if (old.fingerprint !== hash6) fail12("REQUEST_ID_REUSED");
        return old.result;
      }
      if (c?.type === "create") {
        if (before) fail12("EVENT_ALREADY_EXISTS");
        const settings = draftSettings(c.config);
        if (!Number.isInteger(c.stadiumQuantity) || c.stadiumQuantity < 1 || c.stadiumQuantity > 256) fail12("INVALID_STADIUM_QUANTITY");
        const t = { ...settings, id: id2, status: "draft", stage: "registration", entries: [], rounds: [], warnings: [], seedOrder: [], placementRounds: [], liveMatches: {}, engine: "challonge-v2.1" };
        const cfg = newTournamentRoom(c.stadiumQuantity);
        cfg.judges = [];
        cfg.previewOnly = actor.preview === true;
        await tx.query("INSERT INTO glory_events VALUES($1,$2)", [id2, JSON.stringify(t)]);
        await tx.query("INSERT INTO br_rooms(id,config) VALUES($1,$2)", [id2, JSON.stringify(cfg)]);
      } else if (c?.type === "manual_tie") {
        if (!before || !r?.config?.enabled) fail12("EVENT_NOT_FOUND");
        if (actor.preview || actor.emailVerified !== true) fail12("REAL_GG_STAFF_MFA_REQUIRED");
        if (String(r.revision) !== String(input.expected)) fail12("REVISION_CONFLICT");
        if (before.status !== "live" || before.apiGroups?.status !== "live" || !before.tieBreaks || before.apiGroups.finalSource || before.apiGroups.dirty) fail12("API_MANUAL_TIE_NOT_ENABLED");
        if (before.apiGroups.pendingSources?.length || (await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows.length) fail12("CHALLONGE_SYNC_BUSY");
        const t = structuredClone(before);
        for (const source2 of t.apiGroups.sources) assertSourceSettings(source2, t);
        recordTieOrder(t, c, actor.id);
        updateProjection(t);
        await save(tx, t, actor, { type: c.type, key: c.key, order: c.order }, before);
        await tx.query("UPDATE br_rooms SET revision=revision+1 WHERE id=$1", [id2]);
      } else {
        if (!before) fail12("EVENT_NOT_FOUND");
        if (String(r.revision) !== String(input.expected)) fail12("REVISION_CONFLICT");
        if ((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows.length) fail12("CHALLONGE_SYNC_BUSY");
        if (before.sourceSlug && c.type !== "organizer_plan") fail12("CHALLONGE_IS_AUTHORITATIVE");
        if (before.status !== "draft") fail12("DRAFT_REQUIRED");
        let t = structuredClone(before);
        if (c.type === "organizer_plan") {
          if ((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows.length) fail12("CHALLONGE_SYNC_BUSY");
          editOrganizerPlan(t, c.command);
        } else if (c.type === "edit") {
          const settings = draftSettings(c.config);
          if (t.entries.some((e) => e.group && !groupLabels(settings.groupCount).includes(e.group))) fail12("GROUP_STILL_HAS_ENTRIES");
          t = { ...t, ...settings };
          if (t.format === "elimination") delete t.tieBreaks;
        } else if (c.type === "add") {
          if (!Array.isArray(c.entries) || !c.entries.length || t.entries.length + c.entries.length > 4096) fail12("INVALID_ROSTER");
          for (const e of c.entries) {
            if (!/^[a-f0-9-]{36}$/i.test(e.id) || t.entries.some((x) => x.id === e.id) || typeof e.name !== "string" || !e.name.trim() || e.name.length > 80 || String(e.playerId || "").length > 100 || String(e.slot || "").length > 40 || e.group && !/^(?:[A-Z]|G\d+)$/.test(e.group)) fail12("INVALID_ENTRY");
            t.entries.push({ id: e.id, name: e.name.trim(), playerId: e.playerId || null, slot: e.slot || "", group: e.group || "", checkedIn: false, withdrawn: false });
          }
        } else if (c.type === "group") planGroup(t, c);
        else if (c.type === "group_batch") planGroups(t, c);
        else if (c.type === "group_position") moveGroupPosition(t, c);
        else if (c.type === "checkin_all") {
          for (const e of t.entries) e.checkedIn = true;
        } else if (c.type === "checkin") {
          const e = t.entries.find((e2) => e2.id === c.id);
          if (!e) fail12("ENTRY_NOT_FOUND");
          e.checkedIn = c.value === true;
        } else if (c.type === "seeds") {
          if (!Array.isArray(c.ids) || new Set(c.ids).size !== t.entries.length || c.ids.length !== t.entries.length || c.ids.some((id3) => !t.entries.some((e) => e.id === id3))) fail12("INVALID_SEED");
          t.seedOrder = c.ids;
        } else fail12("USE_CHALLONGE_CONTROL");
        if (t.apiGroups?.mode === "challonge-api-groups") {
          t.apiGroups.dirty = true;
          delete t.apiGroups.previewFingerprint;
        }
        await save(tx, t, actor, c, before);
        await tx.query("UPDATE br_rooms SET revision=revision+1 WHERE id=$1", [id2]);
      }
      const result = { ok: true, id: id2 };
      await tx.query("INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)", [id2, actor.id, input.requestId, hash6, JSON.stringify(result)]);
      return result;
    });
  };
}

// backend/supabase/functions/gg-glory/push-runtime.mjs
var fail13 = (code) => {
  throw Error(code);
};
var hash4 = (value) => createHash7("sha256").update(value).digest("hex");
var bindings = (rows) => rows.map((r) => ({ entryId: r.entry_id, accountId: r.account_id }));
var uuid2 = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function validateSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048) fail13("INVALID_PUSH_SUBSCRIPTION");
  let u;
  try {
    u = new URL(subscription.endpoint);
  } catch {
    fail13("INVALID_PUSH_SUBSCRIPTION");
  }
  const host = u.hostname.toLowerCase();
  const safe = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(host) || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com") || host.endsWith(".notify.live.net");
  if (u.protocol !== "https:" || !safe || u.username || u.password || u.hash || u.port && u.port !== "443") fail13("INVALID_PUSH_ENDPOINT");
  const { p256dh, auth } = subscription.keys || {};
  if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[-_A-Za-z0-9]{86,88}={0,2}$/.test(p256dh) || !/^[-_A-Za-z0-9]{22,24}={0,2}$/.test(auth)) fail13("INVALID_PUSH_KEYS");
  const p = Buffer2.from(p256dh, "base64url"), a = Buffer2.from(auth, "base64url");
  if (p.length !== 65 || p[0] !== 4 || a.length !== 16) fail13("INVALID_PUSH_KEYS");
  return { endpoint: u.href, keys: { p256dh, auth } };
}
async function queueCallPush(tx, roomId, source2, match, stadium, operation, knownBindings) {
  if (match?.status !== "called" || !stadium) return;
  const intents = planCallPush({ roomId, match, stadium, operation, bindings: bindings(knownBindings ?? await loadPlayerBindings(tx, roomId)) });
  for (const intent of intents) {
    await tx.query("INSERT INTO br_push_events(id,room_id,intent,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [intent.id, roomId, JSON.stringify(intent), intent.expiresAt]);
    const devices = (await tx.query("SELECT d.endpoint_hash,d.device_id FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND s.account_id=$1 AND s.room_id=$2 AND d.active AND s.enabled", [intent.accountId, roomId])).rows;
    for (const device of devices) await tx.query("INSERT INTO br_push_deliveries(id,event_id,endpoint_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [pushDeliveryKey(intent, String(device.device_id)), intent.id, device.endpoint_hash]);
  }
}
function pushRuntime(repo2, { publicKey: publicKey2 = "", privateKey = "", subject = "", send = null } = {}) {
  const enabled2 = !!(publicKey2 && privateKey && subject && send);
  async function action(name, roomId, actor, input = {}) {
    if (!actor?.id || actor.preview || !actor.emailVerified) fail13("AUTH_REQUIRED");
    if (name === "push_unsubscribe") {
      if (!uuid2(input.deviceId)) fail13("INVALID_PUSH_DEVICE");
      await repo2.transaction(async (tx) => {
        if (input.allRooms === true) await tx.query("UPDATE br_push_room_subscriptions SET enabled=false WHERE account_id=$1 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$1 AND device_id=$2)", [actor.id, input.deviceId]);
        else await tx.query("UPDATE br_push_room_subscriptions SET enabled=false WHERE room_id=$1 AND account_id=$2 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$2 AND device_id=$3)", [roomId, actor.id, input.deviceId]);
      });
      return { ok: true, subscribed: false };
    }
    return repo2.transaction(async (tx) => {
      const state2 = await gloryState(tx, roomId);
      if (!state2) fail13("EVENT_NOT_FOUND");
      const current = await loadPlayerBindings(tx, roomId), known = new Set(state2.entries.map((e) => e.id));
      const mine = current.filter((b) => b.account_id === actor.id && actor.playerIds?.includes(b.player_id) && known.has(b.entry_id)).map((b) => b.entry_id);
      const subscribed = uuid2(input.deviceId) && (await tx.query("SELECT 1 FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND d.device_id=$2 AND d.active AND s.room_id=$3 AND s.account_id=$1 AND s.enabled LIMIT 1", [actor.id, input.deviceId, roomId])).rows.length > 0;
      if (name === "push_config") return { enabled: enabled2 && mine.length > 0, publicKey: enabled2 ? publicKey2 : null, subscribed: !!subscribed, ...!enabled2 ? { reason: "SERVER_PUSH_NOT_CONFIGURED" } : !mine.length ? { reason: "PLAYER_BINDING_REQUIRED" } : {} };
      if (name !== "push_subscribe") fail13("INVALID_PUSH_ACTION");
      if (!enabled2) fail13("SERVER_PUSH_NOT_CONFIGURED");
      if (!mine.length) fail13("PLAYER_BINDING_REQUIRED");
      if (!uuid2(input.deviceId)) fail13("INVALID_PUSH_DEVICE");
      const s = validateSubscription(input.subscription), endpointHash = hash4(s.endpoint);
      const old = (await tx.query("SELECT account_id FROM br_push_devices WHERE endpoint_hash=$1 FOR UPDATE", [endpointHash])).rows[0];
      if (old && old.account_id !== actor.id) await tx.query("UPDATE br_push_room_subscriptions SET enabled=false WHERE endpoint_hash=$1", [endpointHash]);
      await tx.query("INSERT INTO br_push_devices(endpoint_hash,device_id,account_id,endpoint,p256dh,auth) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint_hash) DO UPDATE SET device_id=excluded.device_id,account_id=excluded.account_id,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,active=true,updated_at=now()", [endpointHash, input.deviceId, actor.id, s.endpoint, s.keys.p256dh, s.keys.auth]);
      await tx.query("INSERT INTO br_push_room_subscriptions(room_id,endpoint_hash,account_id) VALUES($1,$2,$3) ON CONFLICT(room_id,endpoint_hash) DO UPDATE SET account_id=excluded.account_id,enabled=true", [roomId, endpointHash, actor.id]);
      return { ok: true, subscribed: true };
    });
  }
  async function flush(limit = 8) {
    if (!enabled2) return { configured: false, attempted: 0 };
    let attempted = 0;
    for (let i = 0; i < limit; i++) {
      const job = await repo2.transaction(async (tx) => {
        await tx.query("UPDATE br_push_deliveries d SET state='expired' FROM br_push_events e WHERE d.event_id=e.id AND e.expires_at<=now() AND d.state IN ('pending','sending')");
        const row = (await tx.query("SELECT d.id,d.endpoint_hash,e.intent,p.endpoint,p.p256dh,p.auth,p.account_id,p.active,s.enabled FROM br_push_deliveries d JOIN br_push_events e ON e.id=d.event_id JOIN br_push_devices p ON p.endpoint_hash=d.endpoint_hash LEFT JOIN br_push_room_subscriptions s ON s.endpoint_hash=p.endpoint_hash AND s.room_id=e.room_id AND s.account_id=p.account_id WHERE d.state IN ('pending','sending') AND d.next_attempt_at<=now() AND (d.lease_until IS NULL OR d.lease_until<now()) AND e.expires_at>now() ORDER BY e.created_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED")).rows[0];
        if (!row) return null;
        const t = await gloryState(tx, row.intent.roomId), config = (await tx.query("SELECT config FROM br_rooms WHERE id=$1", [row.intent.roomId])).rows[0]?.config, source2 = t ? snapshot(t) : null, match = source2?.matches.find((m) => m.id === row.intent.matchId), stadium = config?.stadiums.find((s) => s.id === row.intent.stadiumId);
        const message = row.active && row.enabled && row.account_id === row.intent.accountId ? prepareCallPush(row.intent, { roomId: row.intent.roomId, match, stadium, bindings: bindings(await loadPlayerBindings(tx, row.intent.roomId)) }) : null;
        if (!message) {
          await tx.query("UPDATE br_push_deliveries SET state='cancelled' WHERE id=$1", [row.id]);
          return { cancelled: true };
        }
        await tx.query("UPDATE br_push_deliveries SET state='sending',attempts=attempts+1,lease_until=now()+interval '20 seconds' WHERE id=$1", [row.id]);
        return { ...row, message };
      });
      if (!job) break;
      if (job.cancelled) continue;
      attempted++;
      let status = 0;
      try {
        const result = await send({ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } }, JSON.stringify(job.message.payload), { TTL: job.message.ttlSeconds, topic: job.message.topic, timeout: 8e3, vapidDetails: { subject, publicKey: publicKey2, privateKey } });
        status = result?.statusCode || 201;
      } catch (error) {
        status = Number(error?.statusCode) || 0;
      }
      await repo2.transaction(async (tx) => {
        if ([404, 410].includes(status)) {
          await tx.query("UPDATE br_push_devices SET active=false WHERE endpoint_hash=$1", [job.endpoint_hash]);
          await tx.query("UPDATE br_push_deliveries SET state='expired',provider_status=$1,lease_until=NULL WHERE id=$2", [status, job.id]);
        } else if (status >= 200 && status < 300) await tx.query("UPDATE br_push_deliveries SET state='accepted',provider_status=$1,accepted_at=now(),lease_until=NULL WHERE id=$2", [status, job.id]);
        else if (status === 0 || status === 429 || status >= 500) await tx.query("UPDATE br_push_deliveries SET state='pending',provider_status=$1,next_attempt_at=now()+interval '10 seconds',lease_until=NULL WHERE id=$2", [status, job.id]);
        else await tx.query("UPDATE br_push_deliveries SET state='rejected',provider_status=$1,lease_until=NULL WHERE id=$2", [status, job.id]);
      });
    }
    return { configured: true, attempted };
  }
  return { action, flush, enabled: enabled2 };
}

// backend/supabase/functions/gg-glory/core/server/service.mjs
import { createHash as createHash8 } from "node:crypto";

// backend/supabase/functions/gg-glory/core/chat.mjs
var fail14 = (code) => {
  throw Error(code);
};
var OFFICIAL_EMOTES = Object.freeze([{ id: "gg-fire", name: "On Fire", shortcode: ":ggfire:", category: "GG", glyph: "\u{1F525}", obsSafe: true }, { id: "gg-rip", name: "Let It Rip", shortcode: ":letrip:", category: "Battle", glyph: "\u2694\uFE0F", obsSafe: true }, { id: "gg-wow", name: "Walao", shortcode: ":walao:", category: "GG", glyph: "\u{1F632}", obsSafe: true }]);
function safeText(value) {
  if (typeof value !== "string") fail14("TEXT_REQUIRED");
  const text = value.normalize("NFC").trim(), scan = text.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "");
  if (!text || [...text].length > 500) fail14("MESSAGE_1_TO_500");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) fail14("INVALID_CONTROL_CHARACTER");
  if (/(?:https?:|www\.|[a-z0-9-]+\s*(?:\.|\[dot\])\s*(?:com|net|org|my|io|gg|xyz)\b|(?:mailto|javascript|data):)/i.test(scan)) fail14("EXTERNAL_LINK_BLOCKED");
  if (/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(scan) || /(?:\+?60|0)\d[\d -]{7,12}\d/.test(scan)) fail14("PRIVATE_CONTACT_BLOCKED");
  if (/\b(?:fuck|nigger|porn|casino)\b/i.test(scan)) fail14("MODERATION_REVIEW_REQUIRED");
  return text;
}
function requireChat(actor, member, now) {
  if (!actor?.id) fail14("AUTH_REQUIRED");
  if (!actor.emailVerified) fail14("VERIFIED_ACCOUNT_REQUIRED");
  if (!member?.canChat || !["adult_verified", "guardian_approved"].includes(member.ageApproval)) fail14("CHAT_APPROVAL_REQUIRED");
  if (member.bannedUntil === "permanent" || Date.parse(member.bannedUntil || 0) > now) fail14("USER_BANNED");
  if (Date.parse(member.mutedUntil || 0) > now) fail14("USER_MUTED");
}
function validateMessage(input, emotes = OFFICIAL_EMOTES) {
  if (input.kind === "emote") {
    const e = emotes.find((e2) => e2.id === input.emoteId && e2.disabled !== true);
    if (!e) fail14("EMOTE_UNAVAILABLE");
    return { kind: "emote", emoteId: e.id, text: "" };
  }
  if (input.kind !== "text") fail14("INVALID_MESSAGE_KIND");
  return { kind: "text", text: safeText(input.text), emoteId: null };
}
function publicMessage(row) {
  return {
    id: String(row.id),
    kind: row.kind,
    text: row.deleted ? "[Message removed]" : row.text,
    emoteId: row.deleted ? null : row.emoteId,
    displayName: row.displayName,
    badges: row.badges || [],
    createdAt: row.createdAt,
    replyTo: row.replyTo || null,
    deleted: !!row.deleted,
    systemKey: row.systemKey || null
  };
}

// backend/supabase/functions/gg-glory/core/server/source-adapter.mjs
async function readRawSource(tx, id2) {
  const t = await gloryState(tx, id2);
  if (!t) throw Error("EVENT_NOT_FOUND");
  return snapshot(t);
}
async function readSource(tx, id2) {
  return applyPlayerBindings(await readRawSource(tx, id2), await loadPlayerBindings(tx, id2));
}
async function readCommandChecks(tx, id2, actorId, requestId) {
  const { rows: [checks] } = await tx.query(`SELECT
   (SELECT jsonb_build_object('fingerprint',fingerprint,'result',result)
    FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3) AS receipt,
   EXISTS(SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')) AS sync_busy,
   COALESCE(jsonb_agg(jsonb_build_object('entry_id',entry_id,'account_id',account_id,'player_id',player_id)
     ORDER BY entry_id),'[]'::jsonb) AS bindings
  FROM br_entry_bindings WHERE room_id=$1`, [id2, actorId, requestId]);
  if (!Array.isArray(checks?.bindings) || typeof checks.sync_busy !== "boolean") throw Error("COMMAND_CHECKS_REQUIRED");
  return checks;
}
async function readCommandSource(tx, id2, checks) {
  const before = await gloryState(tx, id2);
  if (!before) throw Error("EVENT_NOT_FOUND");
  const bindings2 = checks?.bindings ?? await loadPlayerBindings(tx, id2), raw = snapshot(before);
  return { before, bindings: bindings2, syncBusy: checks?.sync_busy, source: bindings2.length ? applyPlayerBindings(raw, bindings2) : raw };
}
async function tournamentCommand(tx, id2, actor, command, config, context2) {
  return gloryTournamentCommand(tx, id2, actor, command, config, context2);
}

// backend/supabase/functions/gg-glory/core/server/service.mjs
var fail15 = (code) => {
  throw Error(code);
};
function staff(actor, roles = ["owner", "admin", "mc"]) {
  if (!actor?.id) fail15("AUTH_REQUIRED");
  if (!judgeStaff(actor) || !roles.includes(actor.role)) fail15("STAFF_MFA_REQUIRED");
}
var cleanId = (id2) => typeof id2 === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id2);
function roomActor(actor, config) {
  if (!actor) return null;
  if (["owner", "admin", "mc"].includes(actor.role)) return actor;
  const judge = config.judges.find((j) => j.id === actor.id && j.active && !j.pending);
  return { ...actor, judgeLoginVerified: actor.judgeLoginVerified === true && judge?.ggEmailLogin === true && !judge.headJudge, role: actor.emailVerified && judge ? judge.headJudge ? "head_judge" : "judge" : "player" };
}
function sourcePermission(actor, operation) {
  if (!operation || !["assign", "call", "start", "transfer", "confirm_result", "open_match", "arrival", "call_player", "finish", "void_finish", "swap_sides", "administrative_result", "void_administrative_result", "complete_match"].includes(operation.type)) fail15("INVALID_SOURCE_COMMAND");
  const admin = ["owner", "admin", "head_judge"].includes(actor.role);
  if (operation.type === "assign" && !admin && actor.role !== "mc") fail15("MC_REQUIRED");
  if (operation.type === "transfer" && !admin) fail15("AUTHORIZED_TRANSFER_REQUIRED");
  if (["administrative_result", "void_administrative_result"].includes(operation.type) && !admin) fail15("HEAD_JUDGE_REQUIRED");
  if (["start", "confirm_result", "open_match", "arrival", "call_player", "finish", "void_finish", "swap_sides", "complete_match"].includes(operation.type) && !admin && actor.role !== "judge") fail15("JUDGE_NOT_ASSIGNED");
}
var fastOperations = /* @__PURE__ */ new Set(["open_match", "arrival", "call_player", "finish", "void_finish", "swap_sides"]);
function scoringContext(source2, config, actor) {
  const entries = new Map(source2.entries.map((e) => [e.id, [e.id, e.playerId, e.displayName]]));
  const assignments = config.stadiums.map((s) => [s.id, s.number, s.label, s.active, s.available, s.assignedJudge, s.backupJudge]);
  const prefix = [
    source2.id,
    source2.status,
    source2.phase,
    source2.controlReady,
    source2.rounds,
    actor.id,
    actor.role,
    config.enabled,
    config.archived,
    config.previewOnly,
    assignments
  ];
  return (match) => {
    const value = [prefix, entries.get(match.a), entries.get(match.b), match];
    const canonical = JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
    return createHash8("sha256").update(canonical).digest("hex");
  };
}
function validateScoreWrite(input, r, source2, match, actor) {
  const op = input.command.operation;
  if (!Object.hasOwn(input, "scoreVersion") || !fastOperations.has(op.type)) {
    if (input.expected !== String(r.revision)) fail15("REVISION_CONFLICT");
    return;
  }
  if (input.fastScore !== true || typeof input.expected !== "string" || !/^(0|[1-9]\d{0,29})$/.test(input.expected) || BigInt(input.expected) > BigInt(r.revision) || typeof input.scoreVersion !== "string" || !/^[a-f0-9]{64}$/.test(input.scoreVersion) || !match || !source2.id || !match.a || !match.b || (op.type === "open_match" ? !!match.battle : !match.battle || !match.stadiumId) || scoringContext(source2, r.config, actor)(match) !== input.scoreVersion) fail15("REVISION_CONFLICT");
  if (op.type === "open_match") resolveOpenStadium(source2, r.config, actor, match, op.stadiumId);
  else requireBattleJudge(r.config, actor, match.stadiumId);
}
function matchProjection(r, source2, actor, ready) {
  const names = new Map(source2.entries.map((e) => [e.id, e.displayName]));
  const scoringStaff = judgeStaff(actor) && ["owner", "admin", "head_judge", "judge"].includes(actor.role);
  const playIndex = scoringStaff ? openStadiumIndex(source2) : null;
  const versionFor = scoringStaff && ready ? scoringContext(source2, r.config, actor) : null;
  const privileged = scoringStaff && ["owner", "admin", "head_judge"].includes(actor.role);
  const assigned = r.config.stadiums.filter((s) => [s.assignedJudge, s.backupJudge].includes(actor?.id)), own = assigned.filter((s) => s.active && s.available);
  const playStadium = own.length === 1 ? { id: own[0].id, number: own[0].number, label: own[0].label || null } : null;
  const playBlockedReason = !ready ? "TOURNAMENT_NOT_LIVE" : !scoringStaff ? "JUDGE_NOT_ASSIGNED" : !privileged && !own.length ? assigned.length ? "STADIUM_UNAVAILABLE" : "JUDGE_NOT_ASSIGNED" : !privileged && own.length !== 1 ? "STADIUM_SELECTION_REQUIRED" : privileged && !playStadium ? "STADIUM_SELECTION_REQUIRED" : null;
  function playAccess(match) {
    if (!scoringStaff) return { canPlay: false, playBlockedReason: "JUDGE_NOT_ASSIGNED" };
    if (!ready) return { canPlay: false, playBlockedReason: "TOURNAMENT_NOT_LIVE" };
    if (!match.a || !match.b || ["complete", "cancelled", "bye"].includes(match.status)) return { canPlay: false, playBlockedReason: "MATCH_UNAVAILABLE" };
    const choices = actor.role === "judge" ? [void 0] : match.stadiumId ? [match.stadiumId] : r.config.stadiums.filter((s) => s.active && s.available).map((s) => s.id);
    let error = "STADIUM_UNAVAILABLE";
    for (const stadiumId of choices) {
      try {
        resolveOpenStadium(source2, r.config, actor, match, stadiumId, playIndex);
        return { canPlay: true, playBlockedReason: null };
      } catch (reason) {
        error = /^[A-Z_]+$/.test(reason.message || "") ? reason.message : "MATCH_UNAVAILABLE";
      }
    }
    return { canPlay: false, playBlockedReason: error };
  }
  const matchGroup = (match) => match.stage === "elimination" ? "final" : match.groupId == null ? "A" : String(match.groupId);
  const projectMatch = (match, details = false) => {
    const ledger2 = match.battle, battle2 = ledger2 ? publicBattle({ battle: ledger2, status: match.status }, { target: match.target || 4, match }) : null;
    if (battle2 && ready && scoringStaff && !battle2.completed && !battle2.targetReached && !battle2.administrativeResult && !ledger2.completionRequested && !["pending", "syncing", "verified", "needs_review"].includes(battle2.syncState) && ["called", "in_progress"].includes(match.status)) {
      try {
        requireBattleJudge(r.config, actor, match.stadiumId);
        battle2.canSwapSides = true;
      } catch {
      }
    }
    if (battle2) {
      battle2.historyAvailable = true;
      if (!details) battle2.events = [];
      if (!ready && !battle2.completed) {
        battle2.canComplete = false;
        if (battle2.targetReached) battle2.syncState = "needs_review";
      }
      if (match.status === "complete" && (battle2.scoreA !== match.scoreA || battle2.scoreB !== match.scoreB)) battle2.syncState = "mismatch";
    }
    const access = scoringStaff ? playAccess(match) : {};
    const version = details && access.canPlay && versionFor && !battle2?.completed ? { scoreVersion: versionFor(match) } : {};
    return { id: match.id, a: match.a, b: match.b, playerAId: match.a, playerBId: match.b, sides: battle2?.sides || physicalSides(match), playerA: names.get(match.a) || "TBC", playerB: match.b ? names.get(match.b) || "TBC" : "BYE", groupId: matchGroup(match), round: match.round || 1, stage: match.stage || "swiss", status: match.status, stadiumId: match.stadiumId || null, scoreA: match.status === "complete" ? match.scoreA ?? battle2?.scoreA ?? null : battle2?.scoreA ?? match.scoreA ?? null, scoreB: match.status === "complete" ? match.scoreB ?? battle2?.scoreB ?? null : battle2?.scoreB ?? match.scoreB ?? null, target: match.target || 4, battle: battle2, ...access, ...version };
  };
  return { scoringStaff, privileged, playStadium, playBlockedReason, matchGroup, projectMatch };
}
function roomService(repo2, { allowAuthenticatedPreview = false, synchronizer = null } = {}) {
  async function room(tx, id2, write = true) {
    const { rows } = await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1" + (write ? " FOR UPDATE" : ""), [id2]);
    if (!rows[0]?.config.enabled) fail15("ROOM_DISABLED");
    return rows[0];
  }
  async function member(tx, id2, actor) {
    if (!actor?.id) return null;
    return (await tx.query("SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2", [id2, actor.id])).rows[0]?.profile || null;
  }
  async function system(tx, id2, key, text) {
    const old = await tx.query("SELECT message_id FROM br_system_events WHERE room_id=$1 AND event_id=$2", [id2, key]);
    if (old.rows.length) return;
    const record = { kind: "system", text, displayName: "GG SYSTEM", badges: ["SYSTEM"], createdAt: (/* @__PURE__ */ new Date()).toISOString(), systemKey: key, obsApproved: true };
    const r = await tx.query("INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id", [id2, JSON.stringify(record)]);
    await tx.query("INSERT INTO br_system_events VALUES($1,$2,$3)", [id2, key, r.rows[0].id]);
  }
  async function flushOutbox(id2) {
    return repo2.transaction(async (tx) => {
      const pending = (await tx.query("SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered LIMIT 100 FOR UPDATE SKIP LOCKED", [id2])).rows;
      for (const e of pending) {
        await system(tx, id2, e.event_id, e.text);
        await tx.query("UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2", [id2, e.event_id]);
      }
    });
  }
  async function control(id2, actor, input) {
    if (!cleanId(id2)) fail15("INVALID_ROOM");
    if (!actor?.id) fail15("AUTH_REQUIRED");
    if (actor.preview !== true && !allowAuthenticatedPreview) fail15("SOURCE_MUTATION_NOT_CONFIGURED");
    if (!/^[0-9a-f-]{36}$/i.test(input.requestId || "")) fail15("INVALID_REQUEST_ID");
    if (synchronizer && ["confirm_result", "complete_match"].includes(input.command?.operation?.type)) {
      const remote = await repo2.transaction((tx) => gloryState(tx, id2));
      if (remote?.sourceSlug || remote?.apiGroups?.mode === "challonge-api-groups") {
        const op = input.command.operation;
        let a = op.a, b = op.b;
        if (op.type === "complete_match") {
          if (op.confirmed !== true) fail15("MATCH_COMPLETION_CONFIRM_REQUIRED");
          const match = remote.remote?.matches.find((m) => m.id === op.matchId), live = remote.liveMatches?.[op.matchId], ledger2 = live?.battle || remote.battleHistory?.[op.matchId];
          if (!match || !ledger2) fail15("BATTLE_NOT_OPEN");
          const target = match.stage === "elimination" ? remote.finalTargetScore || 4 : remote.targetScore || 4;
          let canAdjudicate = false;
          if (hasAdministrativeResult({ battle: ledger2 })) {
            canAdjudicate = await repo2.transaction(async (tx) => {
              const current = await room(tx, id2);
              current.config = await hydrateJudges(tx, current.config);
              const resolved = roomActor(actor, current.config);
              if (!["owner", "admin", "head_judge"].includes(resolved?.role)) fail15("HEAD_JUDGE_REQUIRED");
              staff(resolved, ["owner", "admin", "head_judge"]);
              return true;
            });
          }
          const scores = match.status === "complete" ? battleScores({ battle: ledger2 }) : applyBattleCommand(match, { ...live, battle: ledger2 }, op, { actorId: actor.id, stadiumId: live?.stadiumId, target, canAdjudicate }).scores;
          a = scores.a;
          b = scores.b;
        }
        return synchronizer("remote", id2, actor, { operation: remote.apiGroups ? "api_score" : "score", matchId: op.matchId, a, b, completeBattle: op.type === "complete_match" || void 0, expected: input.expected, requestId: input.requestId });
      }
    }
    let acknowledgement = null, flushRequired = false;
    const result = await repo2.transaction(async (tx) => {
      const r = (await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
      if (!r?.config.enabled) fail15("ROOM_DISABLED");
      if (actor.preview === true && r.config.previewOnly !== true) fail15("DEMO_CANNOT_CHANGE_REAL_ROOM");
      r.config = await hydrateJudges(tx, r.config);
      actor = roomActor(actor, r.config);
      staff(actor, ["owner", "admin", "mc", "judge", "head_judge"]);
      const command = input.command;
      sourcePermission(actor, command?.operation);
      const hash6 = createHash8("sha256").update(JSON.stringify(command)).digest("hex");
      const checks = await readCommandChecks(tx, id2, actor.id, input.requestId), receipt = checks.receipt;
      let context2;
      if (actor.role === "judge") {
        context2 = await readCommandSource(tx, id2, checks);
        const permissionSource = context2.source, match2 = permissionSource.matches.find((m) => m.id === command.operation?.matchId), opening = command.operation?.type === "open_match";
        if (command.operation?.type === "complete_match" && hasAdministrativeResult(match2)) fail15("HEAD_JUDGE_REQUIRED");
        if (opening && !match2) fail15("MATCH_UNAVAILABLE");
        const stadium = opening ? resolveOpenStadium(permissionSource, r.config, actor, match2, command.operation.stadiumId) : r.config.stadiums.find((s2) => s2.id === match2?.stadiumId);
        if (!stadium || ![stadium.assignedJudge, stadium.backupJudge].includes(actor.id)) fail15("JUDGE_NOT_ASSIGNED");
      }
      if (receipt) {
        if (receipt.fingerprint !== hash6) fail15("REQUEST_ID_REUSED");
        return receipt.result;
      }
      context2 ??= await readCommandSource(tx, id2, checks);
      const beforeSource = context2.source, beforeMatch = beforeSource.matches.find((m) => m.id === command.operation.matchId);
      validateScoreWrite(input, r, beforeSource, beforeMatch, actor);
      const { source: source2, match } = await tournamentCommand(tx, id2, actor, command.operation, r.config, context2), s = r.config.stadiums.find((s2) => s2.id === (match.stadiumId || beforeMatch?.stadiumId)), names = new Map(source2.entries.map((e) => [e.id, e.displayName]));
      let event;
      const title = stadiumTitle(s), destination = stadiumDestination(s);
      if (["call", "open_match"].includes(command.operation.type)) event = { id: `call:${match.id}:${match.callSequence}`, text: `${names.get(match.a)} & ${names.get(match.b)}, please proceed to ${destination}.` };
      if (command.operation.type === "call_player") event = { id: `call-player:${match.id}:${match.callSequence}`, text: `${names.get(command.operation.side === "a" ? match.a : match.b)}, please proceed to ${destination}.` };
      if (command.operation.type === "arrival" && beforeMatch?.status !== "in_progress" && match.status === "in_progress") event = { id: `start:${match.id}:${source2.revision}`, text: `${title} \u2014 ${names.get(match.a)} VS ${names.get(match.b)} \xB7 \u6BD4\u8D5B\u8FDB\u884C\u4E2D` };
      if (command.operation.type === "start") event = { id: `start:${match.id}:${source2.revision}`, text: `${title} \u2014 ${names.get(match.a)} VS ${names.get(match.b)} \xB7 \u6BD4\u8D5B\u8FDB\u884C\u4E2D` };
      if (command.operation.type === "transfer") event = { id: `transfer:${match.id}:${source2.revision}`, text: `${names.get(match.a)} VS ${names.get(match.b)} \u2014 moved to ${destination}.` };
      if (["confirm_result", "complete_match"].includes(command.operation.type)) event = { id: `result:${match.id}:${match.resultRevision}`, text: `${title} \u2014 ${names.get(match.scoreA > match.scoreB ? match.a : match.b)} WINS ${Math.max(match.scoreA, match.scoreB)}\u2013${Math.min(match.scoreA, match.scoreB)} (PREVIEW).` };
      if (event) await tx.query("INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [id2, event.id, event.text]);
      if (["call", "open_match", "call_player", "transfer"].includes(command.operation.type)) await queueCallPush(tx, id2, source2, match, s, command.operation, context2.bindings);
      const { rows: [updated] } = await tx.query(`UPDATE br_rooms SET revision=revision+1 WHERE id=$1
    RETURNING revision,EXISTS(SELECT 1 FROM br_room_outbox WHERE room_id=$1 AND NOT delivered) AS pending`, [id2]);
      if (updated?.revision == null) fail15("REVISION_CONFLICT");
      const out = { ok: true };
      await tx.query("INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)", [id2, actor.id, input.requestId, hash6, JSON.stringify(out)]);
      flushRequired = updated.pending;
      if (input.fastScore === true && fastOperations.has(command.operation.type) && match.battle) {
        acknowledgement = { r, source: source2, match, bindings: context2.bindings, revision: String(updated.revision) };
      }
      return out;
    });
    if (flushRequired) await flushOutbox(id2).catch(() => {
    });
    if (acknowledgement) {
      try {
        const { r, source: source2, match, bindings: bindings2, revision } = acknowledgement;
        const view = bindings2.length ? applyPlayerBindings(source2, bindings2) : source2;
        const { scoringStaff, projectMatch } = matchProjection(r, view, actor, view.status === "live" && view.controlReady !== false);
        if (scoringStaff) return { ok: true, scoreUpdate: { roomId: id2, requestId: input.requestId, revision, ...input.scoreVersion ? { acknowledgedVersion: input.scoreVersion } : {}, matchDetail: projectMatch(match, true) } };
      } catch {
      }
    }
    return result;
  }
  async function read(id2, actor, input = {}) {
    if (!cleanId(id2)) fail15("INVALID_ROOM");
    for (let retry = 0; ; retry++) {
      try {
        return await repo2.transaction((tx) => readSnapshot(tx, id2, actor, input));
      } catch (error) {
        if (retry >= 2 || !["40001", "40P01"].includes(error.code)) throw error;
      }
    }
  }
  async function readSnapshot(tx, id2, actor, input) {
    await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const r = await room(tx, id2, false), rawSource = await readRawSource(tx, id2), bindings2 = await loadPlayerBindings(tx, id2), source2 = bindings2.length ? applyPlayerBindings(rawSource, bindings2) : rawSource;
    r.config = await hydrateJudges(tx, r.config);
    actor = roomActor(actor, r.config);
    let m = await member(tx, id2, actor);
    await observeVerifiedPlayers(tx, id2, actor);
    if (actor?.id && !m) {
      const entries = actor.preview === true ? source2.entries.filter((e) => actor.playerIds?.includes(e.playerId)).map((e) => e.id) : personalEntryIds(rawSource, actor, bindings2);
      m = { displayName: actor.displayName, synthetic: actor.preview === true, entryIds: entries, canChat: false, ageApproval: "unknown" };
      await tx.query("INSERT INTO br_members VALUES($1,$2,$3) ON CONFLICT(room_id,account_id) DO NOTHING", [id2, actor.id, JSON.stringify(m)]);
    } else if (actor?.id && actor.preview !== true && m) {
      const fresh = personalEntryIds(rawSource, actor, bindings2);
      if (JSON.stringify(fresh) !== JSON.stringify(m.entryIds)) {
        m.entryIds = fresh;
        await tx.query("UPDATE br_members SET profile=jsonb_set(profile,'{entryIds}',$1::jsonb) WHERE room_id=$2 AND account_id=$3", [JSON.stringify(fresh), id2, actor.id]);
      }
    }
    const entryIds = m?.entryIds || [];
    const limit = 60, before = String(input.before || "0"), after = String(input.after || "0");
    if (!/^\d{1,18}$/.test(before) || !/^\d{1,18}$/.test(after)) fail15("INVALID_CURSOR");
    const query = before !== "0" ? "SELECT id,record FROM br_messages WHERE room_id=$1 AND id<$2 ORDER BY id DESC LIMIT $3" : after !== "0" ? "SELECT id,record FROM br_messages WHERE room_id=$1 AND id>$2 ORDER BY id ASC LIMIT $3" : "SELECT id,record FROM br_messages WHERE room_id=$1 ORDER BY id DESC LIMIT $2";
    const args = before !== "0" || after !== "0" ? [id2, before !== "0" ? before : after, limit] : [id2, limit];
    let messages = (await tx.query(query, args)).rows;
    if (before !== "0" || after === "0") messages.reverse();
    const online = Number((await tx.query("SELECT count(*)::int AS n FROM br_presence WHERE room_id=$1 AND seen_at>now()-interval '75 seconds'", [id2])).rows[0].n);
    const ready = source2.status === "live" && source2.controlReady !== false && !(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1", [id2])).rows.length;
    const { scoringStaff, privileged, playStadium, playBlockedReason, matchGroup, projectMatch } = matchProjection(r, source2, actor, ready);
    const groups = [...new Set(source2.matches.map(matchGroup))], selectedGroup = groups.includes(String(input.competitionGroup)) ? String(input.competitionGroup) : source2.phase?.startsWith("final") && groups.includes("final") ? "final" : groups[0] || "A";
    const competitionOffset = Number(input.competitionOffset || 0);
    if (!Number.isSafeInteger(competitionOffset) || competitionOffset < 0) fail15("INVALID_CURSOR");
    const groupMatches = source2.matches.filter((match) => matchGroup(match) === selectedGroup);
    const out = {
      id: id2,
      title: source2.title,
      live: ready,
      archived: r.config.archived === true,
      phase: source2.phase || source2.status,
      round: source2.round,
      rounds: source2.rounds,
      online,
      onlineMetric: "active room identities in last 75 seconds",
      revision: String(r.revision),
      sourceRevision: source2.revision,
      stadiums: projectStadiums(r.config, source2, entryIds),
      myCalls: personalCall(r.config, source2, entryIds),
      messages: messages.map((x) => publicMessage({ id: x.id, ...x.record })),
      emotes: OFFICIAL_EMOTES,
      viewer: actor ? { displayName: actor.displayName, role: actor.role, accountId: actor.id, entryIds: [...entryIds], canChat: !!m?.canChat && ["adult_verified", "guardian_approved"].includes(m.ageApproval) && !(Date.parse(m.mutedUntil || 0) > Date.now()) && m.bannedUntil !== "permanent" && !(Date.parse(m.bannedUntil || 0) > Date.now()), staff: judgeStaff(actor) && ["owner", "admin", "mc", "judge", "head_judge"].includes(actor.role) } : null
    };
    out.competition = { groups, selectedGroup, phase: source2.phase || source2.status, format: source2.format || "swiss", swissRounds: source2.rounds, matches: groupMatches.slice(competitionOffset, competitionOffset + 256).map((match) => projectMatch(match)), totalMatches: groupMatches.length, offset: competitionOffset, hasMore: competitionOffset + 256 < groupMatches.length };
    if (input.includeGroups === true && competitionOffset === 0 && groups.length > 1 && source2.matches.length <= 128) {
      const others = new Map(groups.filter((group) => group !== selectedGroup).map((group) => [group, []]));
      for (const match of source2.matches) {
        const rows = others.get(matchGroup(match));
        if (rows) rows.push(projectMatch(match, false));
      }
      out.competition.otherGroups = Array.from(others, ([group, matches2]) => ({ group, matches: matches2 }));
    }
    if (input.detailMatchId != null) {
      if (typeof input.detailMatchId !== "string" || input.detailMatchId.length > 200) fail15("INVALID_MATCH_ID");
      const match = source2.matches.find((match2) => match2.id === input.detailMatchId);
      out.matchDetail = match ? projectMatch(match, true) : null;
    }
    out.judgeClaim = null;
    out.removedMessageIds = (await tx.query("SELECT id FROM br_messages WHERE room_id=$1 AND record->>'deleted'='true' ORDER BY id DESC LIMIT 200", [id2])).rows.map((r2) => String(r2.id));
    const matchOffset = Number(input.matchOffset || 0), memberOffset = Number(input.memberOffset || 0);
    if (!Number.isSafeInteger(matchOffset) || matchOffset < 0 || !Number.isSafeInteger(memberOffset) || memberOffset < 0) fail15("INVALID_CURSOR");
    if (judgeStaff(actor) && ["owner", "admin", "mc", "judge", "head_judge"].includes(actor.role)) {
      const pending = source2.matches.filter((m2) => m2.a && m2.b && !["complete", "cancelled", "bye"].includes(m2.status) && (actor.role !== "judge" || !m2.stadiumId || r.config.stadiums.some((s) => s.id === m2.stadiumId && [s.assignedJudge, s.backupJudge].includes(actor.id))));
      out.control = { ready, playStadium: scoringStaff ? playStadium : null, playBlockedReason, permissions: { canArrange: ["owner", "admin", "mc", "head_judge"].includes(actor.role), canScoreAll: ["owner", "admin", "head_judge"].includes(actor.role), canChooseStadium: !!privileged }, config: actor.role === "judge" ? { ...r.config, stadiums: r.config.stadiums.filter((s) => [s.assignedJudge, s.backupJudge].includes(actor.id)) } : r.config, matchOffset, totalPending: pending.length, matches: pending.slice(matchOffset, matchOffset + 50).map((m2) => ({ ...projectMatch(m2, true), a: source2.entries.find((e) => e.id === m2.a)?.displayName, b: source2.entries.find((e) => e.id === m2.b)?.displayName })), memberOffset, members: actor.role === "admin" || actor.role === "owner" ? (await tx.query("SELECT account_id,profile FROM br_members WHERE room_id=$1 ORDER BY account_id LIMIT 50 OFFSET $2", [id2, memberOffset])).rows : [] };
    }
    if (out.control) {
      const privateBindings = await listPlayerBindings(tx, id2, rawSource, actor, r.config, bindings2);
      if (privateBindings) out.control.playerBindings = privateBindings;
    }
    return out;
  }
  async function mutate(id2, actor, input) {
    if (input.command?.type === "source") return control(id2, actor, input);
    if (!cleanId(id2) || !actor?.id) fail15("AUTH_REQUIRED");
    return repo2.transaction(async (tx) => {
      const r = await room(tx, id2);
      if (actor.preview === true && r.config.previewOnly !== true) fail15("DEMO_CANNOT_CHANGE_REAL_ROOM");
      r.config = await hydrateJudges(tx, r.config);
      actor = roomActor(actor, r.config);
      const config = r.config, command = input.command || {}, source2 = await readSource(tx, id2), m = await member(tx, id2, actor), now = Date.now();
      if (!/^[0-9a-f-]{36}$/i.test(input.requestId || "")) fail15("INVALID_REQUEST_ID");
      const hash6 = createHash8("sha256").update(JSON.stringify(command)).digest("hex");
      if (command.type === "send") requireChat(actor, m, now);
      else if (command.type === "report") {
        if (!actor.emailVerified) fail15("VERIFIED_ACCOUNT_REQUIRED");
      } else staff(actor, command.type === "player_binding" ? ["owner", "admin", "head_judge"] : command.type === "source" ? ["owner", "admin", "mc", "judge", "head_judge"] : ["owner", "admin", "mc"]);
      if (command.type === "player_binding" && !canManagePlayerBindings(actor)) fail15("PLAYER_BINDING_STAFF_REQUIRED");
      const previous = (await tx.query("SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3", [id2, actor.id, input.requestId])).rows[0];
      if (previous) {
        if (previous.fingerprint !== hash6) fail15("REQUEST_ID_REUSED");
        return previous.result;
      }
      if (command.type === "send") {
        if (config.archived) fail15("ROOM_ARCHIVED");
        const data = validateMessage(command), last = (await tx.query("SELECT record,created_at FROM br_messages WHERE room_id=$1 AND author_id=$2 ORDER BY id DESC LIMIT 1", [id2, actor.id])).rows[0];
        if (last) {
          if (now - Date.parse(last.created_at) < Math.max(1, config.slowModeSeconds) * 1e3) fail15("SLOW_MODE");
          if (now - Date.parse(last.created_at) < 6e4 && last.record.text === data.text && last.record.emoteId === data.emoteId) fail15("DUPLICATE_MESSAGE");
        }
        let replyTo = null;
        if (command.replyTo) {
          if (!/^\d{1,18}$/.test(command.replyTo)) fail15("INVALID_REPLY");
          if (!(await tx.query("SELECT id FROM br_messages WHERE room_id=$1 AND id=$2", [id2, command.replyTo])).rows.length) fail15("REPLY_NOT_FOUND");
          replyTo = command.replyTo;
        }
        const record = { ...data, displayName: m.displayName, badges: m.staffBadge ? [m.staffBadge] : [], createdAt: (/* @__PURE__ */ new Date()).toISOString(), replyTo, obsApproved: data.kind === "emote" && OFFICIAL_EMOTES.find((e) => e.id === data.emoteId)?.obsSafe === true };
        await tx.query("INSERT INTO br_messages(room_id,author_id,client_id,record) VALUES($1,$2,$3,$4)", [id2, actor.id, input.requestId, JSON.stringify(record)]);
      } else if (command.type === "report") {
        if (!/^\d{1,18}$/.test(String(command.messageId))) fail15("INVALID_MESSAGE");
        if (!(await tx.query("SELECT id FROM br_messages WHERE room_id=$1 AND id=$2", [id2, command.messageId])).rows.length) fail15("MESSAGE_NOT_FOUND");
        await tx.query("INSERT INTO br_reports VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING", [id2, actor.id, command.messageId]);
      } else {
        if (input.expected !== String(r.revision)) fail15("REVISION_CONFLICT");
        if (command.type === "player_binding") {
          if ((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1", [id2])).rows.length) fail15("CHALLONGE_SYNC_BUSY");
          await bindPlayerEntries(tx, id2, await readRawSource(tx, id2), actor, config, command);
        } else if (["quantity", "stadium_update", "stadium_remove"].includes(command.type)) {
          staff(actor, ["owner", "admin"]);
          r.config = configureStadiums(config, command, source2, config.judges);
        } else if (command.type === "judge_roster") {
          staff(actor, ["owner", "admin"]);
          if (command.action === "bind_account") {
            if (!/^[0-9a-f-]{36}$/i.test(command.accountId || "")) fail15("INVALID_ACCOUNT_ID");
            const profile = await member(tx, id2, { id: command.accountId });
            if (!profile?.displayName) fail15("ACCOUNT_MUST_LOGIN_FIRST");
            if (config.judges.some((j) => j.id === command.accountId)) fail15("JUDGE_ALREADY_EXISTS");
            config.judges.push({ id: command.accountId, displayName: profile.displayName, active: true });
            await tx.query("INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile", [command.accountId, JSON.stringify({ displayName: profile.displayName, active: true, headJudge: false, synthetic: actor.preview === true })]);
          } else {
            if (command.action === "add" && actor.preview !== true) fail15("JUDGE_DIRECTORY_NOT_CONFIGURED");
            if (!/^demo-judge-[1-9]\d*$/.test(command.judgeId || "") && !/^[0-9a-f-]{36}$/i.test(command.judgeId || "")) fail15("INVALID_JUDGE_ID");
            if (command.action === "add" && !/^demo-judge-[1-9]\d*$/.test(command.judgeId || "")) fail15("INVALID_PREVIEW_JUDGE");
            const judge = config.judges.find((j) => j.id === command.judgeId);
            if (command.action === "add") {
              if (judge) fail15("JUDGE_ALREADY_EXISTS");
              config.judges.push({ id: command.judgeId, displayName: "DEMO JUDGE " + command.judgeId.split("-").at(-1), active: true });
            } else if (command.action === "activate" || command.action === "deactivate") {
              if (!judge) fail15("JUDGE_NOT_IN_ROSTER");
              if (command.action === "deactivate" && source2.matches.some((m2) => m2.status === "in_progress" && config.stadiums.some((s) => s.id === m2.stadiumId && s.assignedJudge === judge.id))) fail15("JUDGE_HANDOVER_REQUIRED");
              judge.active = command.action === "activate";
            } else fail15("INVALID_JUDGE_ACTION");
          }
        } else if (command.type === "moderate") {
          if (!["delete", "approve_obs", "feature", "reject_obs"].includes(command.action)) fail15("INVALID_MODERATION");
          const target = (await tx.query("SELECT record FROM br_messages WHERE room_id=$1 AND id=$2", [id2, String(command.messageId)])).rows[0];
          if (!target) fail15("MESSAGE_NOT_FOUND");
          if (command.action === "delete") {
            target.record.deleted = true;
            target.record.obsApproved = false;
            target.record.featured = false;
          } else if (command.action === "reject_obs") {
            target.record.obsApproved = false;
            target.record.featured = false;
          } else {
            target.record.obsApproved = true;
            target.record.featured = command.action === "feature";
          }
          await tx.query("UPDATE br_messages SET record=$1 WHERE room_id=$2 AND id=$3", [JSON.stringify(target.record), id2, String(command.messageId)]);
        } else if (command.type === "member") {
          staff(actor, ["owner", "admin"]);
          const target = (await tx.query("SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2 FOR UPDATE", [id2, command.accountId])).rows[0];
          if (!target) fail15("MEMBER_NOT_FOUND");
          if (command.action === "approve_chat") {
            if (!["adult_verified", "guardian_approved"].includes(command.ageApproval) || command.confirmed !== true) fail15("AGE_APPROVAL_CONFIRMATION_REQUIRED");
            target.profile.canChat = true;
            target.profile.ageApproval = command.ageApproval;
            target.profile.approvedBy = actor.id;
            target.profile.approvedAt = (/* @__PURE__ */ new Date()).toISOString();
          } else if (command.action === "mute") target.profile.mutedUntil = new Date(now + 10 * 6e4).toISOString();
          else if (command.action === "ban") target.profile.bannedUntil = command.permanent ? "permanent" : new Date(now + 60 * 6e4).toISOString();
          else if (command.action === "unmute") {
            target.profile.mutedUntil = null;
            target.profile.bannedUntil = null;
          } else fail15("INVALID_MEMBER_ACTION");
          await tx.query("UPDATE br_members SET profile=$1 WHERE room_id=$2 AND account_id=$3", [JSON.stringify(target.profile), id2, command.accountId]);
        } else if (command.type === "settings") {
          staff(actor, ["owner", "admin"]);
          if (command.slowModeSeconds !== void 0) {
            if (!Number.isInteger(command.slowModeSeconds) || command.slowModeSeconds < 1 || command.slowModeSeconds > 300) fail15("INVALID_SLOW_MODE");
            config.slowModeSeconds = command.slowModeSeconds;
          }
          for (const key of ["archived", "overlayEnabled", "overlayPaused"]) if (command[key] !== void 0) {
            if (typeof command[key] !== "boolean") fail15("INVALID_BOOLEAN");
            config[key] = command[key];
          }
        } else fail15("INVALID_COMMAND");
        await tx.query("UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2", [JSON.stringify(r.config), id2]);
        await tx.query("INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)", [id2, actor.id, command.type, command.messageId ? String(command.messageId) : command.stadiumId || null]);
      }
      const result = { ok: true };
      await tx.query("INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)", [id2, actor.id, input.requestId, hash6, JSON.stringify(result)]);
      return result;
    });
  }
  async function heartbeat(id2, actor, sessionId) {
    if (!cleanId(id2) || !/^[0-9a-f-]{36}$/i.test(sessionId || "")) fail15("INVALID_SESSION");
    return repo2.transaction(async (tx) => {
      await room(tx, id2, false);
      const identity = actor?.id ? "account:" + actor.id : "guest:" + sessionId;
      await tx.query("INSERT INTO br_presence VALUES($1,$2,now()) ON CONFLICT(room_id,identity) DO UPDATE SET seen_at=now()", [id2, identity]);
      await tx.query("DELETE FROM br_presence WHERE room_id=$1 AND seen_at<now()-interval '75 seconds'", [id2]);
      return { ok: true };
    });
  }
  return { read, mutate, heartbeat, control, flushOutbox };
}

// backend/supabase/functions/gg-glory/core/glory/api-groups-service.mjs
import { createHash as createHash10 } from "node:crypto";

// backend/supabase/functions/gg-glory/core/glory/source-recovery.mjs
import { createHash as createHash9 } from "node:crypto";
var hash5 = (value) => createHash9("sha256").update(JSON.stringify(value)).digest("hex");
var fail16 = (code, text) => {
  throw Error(code + "\uFF1A" + text);
};
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var validContext = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function cleanPreview(source2, t) {
  requireFreshPreview(source2, t);
  if (source2.remote.matches.some((m) => m.b && (m.scoreA != null || m.scoreB != null || m.winner != null))) fail16("API_SOURCE_SCORE_REVIEW_REQUIRED", "\u539F\u6765\u6E90\u5DF2\u6709\u6BD4\u5206\u6216\u80DC\u8005\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF1B\u4E0D\u4F1A\u63A5\u7BA1\u4E3A\u672A\u8BA1\u5206\u9884\u89C8\u3002");
}
function checkContext(source2, row, provider, actor, input) {
  const current = provider.connectionContext, recorded = source2.providerContext || row.result?.providerContext;
  if (!validContext(current)) fail16("API_SOURCE_CONTEXT_UNAVAILABLE", "\u670D\u52A1\u5668\u5C1A\u672A\u63D0\u4F9B\u53EF\u6838\u5BF9\u7684\u539F\u8FDE\u63A5\u6807\u8BC6\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF0C\u8BF7\u8054\u7CFB Owner\u3002");
  if (recorded) {
    if (!validContext(recorded) || recorded !== current || source2.providerContext && row.result?.providerContext && source2.providerContext !== row.result.providerContext) fail16("API_SOURCE_CONTEXT_MISMATCH", "\u5F53\u524D Challonge \u8FDE\u63A5\u4E0E\u539F\u521B\u5EFA\u8BB0\u5F55\u4E0D\u540C\uFF0C\u8BF7\u6062\u590D\u539F\u8FDE\u63A5\uFF1B\u7CFB\u7EDF\u4E0D\u4F1A\u91CD\u5EFA\u6216\u6E05\u9664\u8BB0\u5F55\u3002");
    return { type: "server_context_match", providerContext: current };
  }
  const reason = typeof input.connectionConfirmationReason === "string" ? input.connectionConfirmationReason.trim() : "";
  if (actor.role !== "owner" || input.sameConnectionConfirmed !== true || reason.length < 8 || reason.length > 200 || /[\u0000-\u001f\u007f]/.test(reason)) fail16("API_SOURCE_CONTEXT_CONFIRM_REQUIRED", "\u65E7\u8BB0\u5F55\u6CA1\u6709\u8FDE\u63A5\u6807\u8BC6\u3002\u8BF7 Owner \u6838\u5B9E\u5F53\u524D\u4ECD\u662F\u539F Challonge \u8D26\u53F7\u4E0E\u5E94\u7528\u540E\uFF0C\u660E\u786E\u786E\u8BA4\u518D\u6838\u5BF9\uFF1B\u4E0D\u4F1A\u81EA\u52A8\u91CD\u5EFA\u6216\u6E05\u9664\u8BB0\u5F55\u3002");
  return { type: "owner_attested_legacy", providerContext: current, confirmedBy: actor.id, statement: "Owner confirmed the original Challonge account and application." };
}
async function recoverSourceCreation(value, provider, row, actor, input = {}) {
  if (row.stage !== "needs_review") fail16("API_SOURCE_OPERATION_BUSY", "\u539F\u521B\u5EFA\u8BF7\u6C42\u53EF\u80FD\u4ECD\u5728\u5904\u7406\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u518D\u6838\u5BF9\uFF1B\u672C\u6B21\u4E0D\u4F1A\u4FEE\u6539\u8BB0\u5F55\u3002");
  const t = structuredClone(value), g = t.apiGroups, operation = row.result?.request?.operation;
  const readReview = (slug) => typeof provider.readForReview === "function" ? provider.readForReview(slug) : provider.read(slug);
  if (!["api_prepare", "api_final_prepare"].includes(operation) || !g || g.mode !== "challonge-api-groups") fail16("API_SOURCE_REVIEW_UNSUPPORTED", "\u8BE5\u8BB0\u5F55\u4E0D\u662F\u53EF\u6838\u5BF9\u7684\u521B\u5EFA\u64CD\u4F5C\uFF0C\u8BF7\u4FDD\u7559\u8BB0\u5F55\u8054\u7CFB Owner\u3002");
  if (typeof provider.inspectSource !== "function") fail16("API_SOURCE_INSPECTION_REQUIRED", "\u5F53\u524D\u8FDE\u63A5\u4E0D\u652F\u6301\u5B89\u5168\u6838\u5BF9\u521B\u5EFA\u7ED3\u679C\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
  if (!Array.isArray(g.pendingSources) || !g.pendingSources.length) fail16("API_SOURCE_CHECKPOINT_REQUIRED", "\u539F\u521B\u5EFA\u7F3A\u5C11\u6765\u6E90\u68C0\u67E5\u70B9\uFF0C\u4E0D\u80FD\u636E\u6B64\u8BA4\u5B9A\u6CA1\u6709\u521B\u5EFA\u6210\u529F\u3002");
  if (g.pendingSources.length > 16 || operation === "api_final_prepare" && g.sources.length > 16) fail16("API_SOURCE_REVIEW_BATCH_REQUIRED", "\u5F85\u6838\u5BF9\u6765\u6E90\u8F83\u591A\uFF0C\u9700\u5206\u6279\u6838\u5BF9\uFF1B\u672C\u6B21\u672A\u4FEE\u6539\u8BB0\u5F55\u3002");
  const evidence = [], observed = /* @__PURE__ */ new Map(), seen = /* @__PURE__ */ new Set(), now = (/* @__PURE__ */ new Date()).toISOString();
  const definiteRejection = row.result?.error === "CHALLONGE_RATE_LIMITED" || Number(row.result?.providerStatus) === 429;
  for (const source2 of g.pendingSources) {
    const repair = operation === "api_prepare" && source2?.status === "correcting_rounds" && source2.kind === "swiss" && g.status === "prepared" && g.sources.some((s) => s.kind === "swiss" && s.slug === source2.slug && s.label === source2.label && s.planFingerprint === source2.planFingerprint && s.providerContext === source2.providerContext && same(s.entryIds, source2.entryIds));
    if (!source2 || seen.has(source2.slug) || !repair && source2.slug !== sourceSlug(t, row.request_id, source2.label)) fail16("API_SOURCE_CHECKPOINT_MISMATCH", "\u539F\u6765\u6E90\u68C0\u67E5\u70B9\u4E0D\u5339\u914D\u8BE5\u8D5B\u4E8B\u4E0E\u8BF7\u6C42\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
    seen.add(source2.slug);
    evidence.push({ slug: source2.slug, label: source2.label, context: checkContext(source2, row, provider, actor, input) });
  }
  let expectedPlans;
  if (operation === "api_prepare") expectedPlans = plans(t);
  else {
    if (t.format !== "swiss_cut" || !["live", "final_prepared"].includes(g.status)) fail16("API_SOURCE_STAGE_MISMATCH", "\u51B3\u8D5B\u521B\u5EFA\u8BB0\u5F55\u4E0E\u5F53\u524D\u8D5B\u6BB5\u4E0D\u7B26\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
    for (const source2 of g.sources) {
      source2.remote = await readReview(source2.slug);
      assertSource(source2);
      assertSourceSettings(source2, t);
    }
    const selected = qualifiers(t), order = row.result?.request?.seedOrder || selected;
    if (order.length !== selected.length || new Set(order).size !== selected.length || order.some((id2) => !selected.includes(id2))) fail16("API_SOURCE_QUALIFIER_MISMATCH", "\u539F\u51B3\u8D5B\u540D\u5355\u4E0E\u5B98\u65B9\u664B\u7EA7\u7ED3\u679C\u4E0D\u7B26\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
    expectedPlans = [{ label: "FINAL", kind: "elimination", entries: order.map((id2) => t.entries.find((e) => e.id === id2)), fingerprint: hash5(order) }];
  }
  for (const source2 of g.pendingSources) {
    const plan = expectedPlans.find((p) => p.label === source2.label && p.kind === source2.kind);
    if (!plan || source2.planFingerprint !== plan.fingerprint || !same(source2.entryIds, plan.entries.map((e) => e.id))) fail16("API_SOURCE_PLAN_MISMATCH", "\u539F\u6765\u6E90\u540D\u5355\u3001\u79CD\u5B50\u6216\u8BBE\u7F6E\u4E0E\u5F53\u524D\u8349\u7A3F\u4E0D\u7B26\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
  }
  for (const source2 of g.pendingSources) {
    const inspection = await provider.inspectSource(source2.slug);
    if (inspection?.status === "absent" && inspection.providerStatus === 404 && inspection.endpoint === "tournament") {
      if (!definiteRejection || source2.status !== "creating") fail16("API_SOURCE_ABSENCE_UNCERTAIN", "\u4E0A\u6B21\u521B\u5EFA\u672A\u80FD\u660E\u786E\u8BC1\u660E\u672A\u6267\u884C\uFF0C\u5F53\u524D\u672A\u627E\u5230\u6765\u6E90\u4ECD\u4E0D\u80FD\u6392\u9664\u5EF6\u8FDF\u6216\u540E\u7EED\u53D8\u66F4\uFF1B\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF0C\u4E0D\u4F1A\u91CD\u65B0\u521B\u5EFA\u3002");
      observed.set(source2.slug, { outcome: "absent", providerStatus: 404 });
    } else if (inspection?.status === "exists" && inspection.remote) {
      const checked = { ...structuredClone(source2), remote: inspection.remote };
      try {
        cleanPreview(checked, t);
      } catch (error) {
        fail16("API_SOURCE_EXISTS_NEEDS_ATTENTION", "\u539F\u6765\u6E90\u5DF2\u5B58\u5728\uFF0C\u4F46\u540D\u5355\u3001\u8BBE\u7F6E\u6216\u672A\u8BA1\u5206\u9884\u89C8\u5C1A\u672A\u5B8C\u6574\u6838\u5BF9\u3002\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF0C\u4E0D\u4F1A\u91CD\u590D\u4E0A\u4F20\u6216\u5F00\u8D5B\u3002");
      }
      observed.set(source2.slug, { outcome: "prepared", source: { ...checked, status: "prepared", providerContext: provider.connectionContext } });
    } else fail16("API_SOURCE_INSPECTION_UNCERTAIN", "\u672A\u80FD\u786E\u5B9A\u539F\u6765\u6E90\u7684\u521B\u5EFA\u7ED3\u679C\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF1B\u4E0D\u4F1A\u91CD\u5EFA\u6216\u6E05\u9664\u8BB0\u5F55\u3002");
  }
  const adopted = [], missing = [];
  for (const plan of expectedPlans) {
    const pending = g.pendingSources.find((s) => s.label === plan.label && s.kind === plan.kind), check = pending && observed.get(pending.slug);
    if (check?.outcome === "prepared") {
      adopted.push(check.source);
      continue;
    }
    if (check?.outcome === "absent") {
      missing.push(plan.label);
      continue;
    }
    const previous = operation === "api_prepare" ? g.sources.find((s) => s.label === plan.label && s.kind === plan.kind && s.planFingerprint === plan.fingerprint) : null;
    if (previous) {
      const checked = { ...structuredClone(previous), remote: await readReview(previous.slug) };
      try {
        cleanPreview(checked, t);
      } catch {
        fail16("API_SOURCE_EXISTS_NEEDS_ATTENTION", "\u539F\u6709\u5C0F\u7EC4\u6765\u6E90\u9700\u8981\u8FDB\u4E00\u6B65\u6838\u5BF9\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\u3002");
      }
      adopted.push(checked);
    } else missing.push(plan.label);
  }
  const originalCheckpoints = structuredClone(g.pendingSources), checks = evidence.map((e) => ({ ...e, outcome: observed.get(e.slug).outcome, checkedAt: now }));
  g.recoveryHistory ||= [];
  g.recoveryHistory.push({ operation, requestId: row.request_id, actorId: actor.id, checkedAt: now, originalCheckpoints, checks, missingLabels: missing });
  g.retiredSources ||= [];
  for (const source2 of originalCheckpoints) if (observed.get(source2.slug).outcome === "absent") g.retiredSources.push({ ...source2, status: "confirmed_absent", recoveryRequestId: row.request_id, checkedAt: now });
  if (operation === "api_prepare") {
    for (const old of g.sources) if (!adopted.some((s) => s.slug === old.slug) && !g.retiredSources.some((s) => s.slug === old.slug)) g.retiredSources.push(structuredClone(old));
    g.sources = adopted;
    g.status = "prepared";
    g.dirty = missing.length > 0;
    if (!missing.length) {
      g.planFingerprint = apiPlanFingerprint(t);
      g.previewFingerprint = previewFingerprint(adopted);
    } else {
      delete g.planFingerprint;
      delete g.previewFingerprint;
    }
  } else if (!missing.length) {
    if (g.finalSource && !adopted.some((s) => s.slug === g.finalSource.slug)) g.retiredSources.push(structuredClone(g.finalSource));
    g.finalSource = adopted[0];
    g.finalSeedOrder = adopted[0].entryIds;
    g.status = "final_prepared";
    g.previewFingerprint = previewFingerprint(adopted);
  } else {
    if (g.finalSource) {
      if (!g.retiredSources.some((s) => s.slug === g.finalSource.slug)) g.retiredSources.push(structuredClone(g.finalSource));
      delete g.finalSource;
      delete g.finalSeedOrder;
    }
    g.status = "live";
    delete g.previewFingerprint;
  }
  g.pendingSources = [];
  updateProjection(t);
  const outcome = !missing.length ? "prepared" : adopted.length ? "partially_prepared" : "not_applied";
  const stage = outcome === "prepared" ? "verified" : outcome === "partially_prepared" ? "reviewed_partial" : "reviewed_not_applied";
  return { state: t, stage, recovery: { operation, requestId: row.request_id, outcome, checks, adoptedLabels: adopted.map((s) => s.label), missingLabels: missing, providerWrites: 0, requiresExplicitStart: outcome === "prepared", requiresExplicitPrepare: outcome !== "prepared" }, message: outcome === "prepared" ? "\u5DF2\u53EA\u8BFB\u6838\u5BF9\u539F\u6765\u6E90\u5E76\u6062\u590D\u9884\u89C8\uFF1B\u5C1A\u672A\u5F00\u8D5B\uFF0C\u8BF7\u6838\u5BF9\u540E\u660E\u786E\u70B9\u51FB\u5F00\u59CB\u3002" : outcome === "partially_prepared" ? "\u5DF2\u4FDD\u7559\u6838\u5BF9\u6210\u529F\u7684\u5C0F\u7EC4\uFF0C\u672A\u521B\u5EFA\u7684\u6765\u6E90\u5DF2\u8BB0\u5F55\uFF1B\u53EF\u660E\u786E\u91CD\u65B0\u751F\u6210\u9884\u89C8\uFF0C\u4EC5\u8865\u7F3A\u5C11\u7684\u5C0F\u7EC4\uFF0C\u4E0D\u4F1A\u91CD\u4F20\u5DF2\u6709\u540D\u5355\u3002" : "\u5DF2\u53EA\u8BFB\u786E\u8BA4\u539F\u6765\u6E90\u672A\u521B\u5EFA\uFF0C\u539F\u540D\u5355\u548C\u5206\u7EC4\u5DF2\u4FDD\u7559\uFF1B\u53EF\u660E\u786E\u91CD\u65B0\u751F\u6210\u9884\u89C8\uFF0C\u672C\u6B21\u6CA1\u6709\u521B\u5EFA\u6216\u5F00\u8D5B\u3002" };
}

// backend/supabase/functions/gg-glory/core/glory/provider-errors.mjs
function providerErrorMetadata(error, { secret = "" } = {}) {
  const clean = (value, max = 80) => {
    let text = typeof value === "string" ? value : "";
    if (secret) text = text.split(secret).join("[redacted]");
    return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/https?:\/\/\S+/g, "[provider URL]").replace(/(authorization|api[_ -]?key|client[_ -]?secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]").slice(0, max);
  };
  const status = Number(error?.providerStatus), out = {};
  if (Number.isInteger(status) && status >= 100 && status <= 599) out.providerStatus = status;
  const detail = clean(error?.providerDetail, 500);
  if (detail) out.providerDetail = detail;
  const retry = clean(error?.retryAfter);
  if (retry) out.retryAfter = retry;
  const remaining = clean(error?.rateLimitRemaining, 40);
  if (/^\d{1,12}$/.test(remaining)) out.rateLimitRemaining = remaining;
  const reset = clean(error?.rateLimitReset);
  if (reset) out.rateLimitReset = reset;
  return out;
}

// backend/supabase/functions/gg-glory/core/glory/api-groups-service.mjs
var fail17 = (code) => {
  throw Error(code);
};
var uuid3 = (value) => /^[0-9a-f-]{36}$/i.test(value || "");
var operations = /* @__PURE__ */ new Set(["api_prepare", "api_start", "api_refresh", "api_score", "api_final_prepare", "api_final_start", "api_finalize", "api_review"]);
var metadata = (input) => ({ operation: input.operation, matchId: input.matchId, a: input.a, b: input.b, previewFingerprint: input.previewFingerprint, seedOrder: input.seedOrder, expected: input.expected, completeBattle: input.completeBattle === true ? true : void 0 });
var successful = (id2, message = "\u5DF2\u6838\u5BF9 Challonge \u8FD4\u56DE\u7684\u6BD4\u8D5B\u6570\u636E\u3002") => ({ ok: true, id: id2, message });
function scoreBinding(t, matchId) {
  const m = t.remote?.matches?.find((item) => item.id === matchId);
  if (!m) return null;
  const source2 = [...t.apiGroups?.sources ?? [], t.apiGroups?.finalSource].find((s) => s?.slug === m.sourceSlug);
  return JSON.stringify([m.sourceSlug, source2?.remote?.id, m.sourceMatchId, m.round, m.stage, m.sourceA, m.sourceB, m.a, m.b]);
}
async function queueVerifiedResults(tx, id2, t, before, config) {
  const previous = new Map((before?.remote?.matches || []).map((m) => [m.id, m])), names = new Map(t.entries.map((e) => [e.id, e.name + (e.slot ? " \xB7 " + e.slot : "")]));
  for (const m of t.remote?.matches || []) {
    if (m.status !== "complete" || !m.b || ![m.scoreA, m.scoreB].every(Number.isInteger)) continue;
    const old = previous.get(m.id);
    if (old?.status === "complete" && old.scoreA === m.scoreA && old.scoreB === m.scoreB && old.winner === m.winner) continue;
    const stadium = config.stadiums.find((s) => s.id === before?.liveMatches?.[m.id]?.stadiumId), prefix = stadium ? stadiumTitle(stadium) + " \u2014 " : "";
    const text = m.scoreA === m.scoreB ? prefix + names.get(m.a) + " " + m.scoreA + "\u2013" + m.scoreB + " " + names.get(m.b) + " \xB7 DRAW." : prefix + names.get(m.winner) + " WINS " + Math.max(m.scoreA, m.scoreB) + "\u2013" + Math.min(m.scoreA, m.scoreB) + ".";
    const key = "api-result:" + m.id + ":" + createHash10("sha256").update(JSON.stringify([m.scoreA, m.scoreB, m.winner])).digest("hex");
    await tx.query("INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [id2, key, text]);
  }
}
function makeAPIGroupsService(repo2, { getProvider, authorize }) {
  const inFlight = /* @__PURE__ */ new Set();
  return async function apiGroupsService(id2, actor, input = {}) {
    if (!actor?.id || actor.preview || actor.emailVerified !== true || actor.aal !== "aal2" && !judgeCompletion(actor, input)) fail17("REAL_GG_STAFF_MFA_REQUIRED");
    if (!uuid3(id2)) fail17("INVALID_EVENT_ID");
    const op = input.operation;
    if (!operations.has(op)) fail17("INVALID_CHALLONGE_OPERATION");
    const authorized = await authorize(id2, actor, { ...input, expected: null }, { judge: op === "api_score", allowReplay: true });
    const rawProvider = getProvider();
    if (!rawProvider?.configured) fail17("CHALLONGE_SERVER_KEY_REQUIRED");
    if (inFlight.has(id2)) fail17("CHALLONGE_SYNC_BUSY");
    inFlight.add(id2);
    let t, expected, ticket = false, writeStarted = false, opMeta, reviewRow = null;
    const authorization = op === "api_score" ? { matchId: input.matchId, stadiumId: authorized.liveMatches?.[input.matchId]?.stadiumId || null } : null;
    const provider = { ...rawProvider };
    for (const method of ["create", "participants", "control", "score", "updateSettings"]) if (typeof rawProvider[method] === "function") provider[method] = async (...args) => {
      await authorize(id2, actor, { ...input, expected }, { judge: op === "api_score" });
      writeStarted = true;
      return rawProvider[method](...args);
    };
    const flushResults = async () => repo2.transaction(async (tx) => {
      const pending = (await tx.query("SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered AND event_id LIKE 'api-result:%' LIMIT 100 FOR UPDATE", [id2])).rows;
      for (const e of pending) {
        if (!(await tx.query("SELECT 1 FROM br_system_events WHERE room_id=$1 AND event_id=$2", [id2, e.event_id])).rows.length) {
          const record = { kind: "system", text: e.text, displayName: "GG SYSTEM", badges: ["SYSTEM"], createdAt: (/* @__PURE__ */ new Date()).toISOString(), systemKey: e.event_id, obsApproved: true };
          const row = await tx.query("INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id", [id2, JSON.stringify(record)]);
          await tx.query("INSERT INTO br_system_events VALUES($1,$2,$3)", [id2, e.event_id, row.rows[0].id]);
        }
        await tx.query("UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2", [id2, e.event_id]);
      }
    });
    const commit = async (command) => {
      await repo2.transaction(async (tx) => {
        const room = (await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
        if (!room || String(room.revision) !== String(expected)) fail17("REVISION_CONFLICT");
        const before = await gloryState(tx, id2);
        await save(tx, t, actor, command, before);
        await queueVerifiedResults(tx, id2, t, before, room.config);
        if (t.apiGroups?.sources?.some((source2) => source2.remote)) {
          room.config.previewOnly = false;
          await tx.query("UPDATE br_rooms SET config=$1 WHERE id=$2", [JSON.stringify(room.config), id2]);
        }
        await tx.query("UPDATE br_rooms SET revision=revision+1 WHERE id=$1", [id2]);
      });
      await flushResults().catch(() => {
      });
    };
    try {
      const initial = await repo2.transaction(async (tx) => {
        const room = (await tx.query("SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0], value = await gloryState(tx, id2);
        if (!room || !value) fail17("EVENT_NOT_FOUND");
        if (op === "api_refresh" || op === "api_review") {
          if (input.expected != null && String(input.expected) !== String(room.revision)) fail17("REVISION_CONFLICT");
          return { t: value, expected: String(room.revision) };
        }
        if (!uuid3(input.requestId)) fail17("INVALID_REQUEST_ID");
        const fingerprint = createHash10("sha256").update(JSON.stringify(metadata(input))).digest("hex");
        const old = (await tx.query("SELECT * FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2", [id2, input.requestId])).rows[0];
        if (old) {
          if (old.actor_id !== actor.id || old.fingerprint !== fingerprint) fail17("REQUEST_ID_REUSED");
          if (["verified", "reviewed_not_applied", "reviewed_partial"].includes(old.stage)) return { replay: old.result };
          fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
        }
        if (input.expected == null || String(input.expected) !== String(room.revision)) fail17("REVISION_CONFLICT");
        if ((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows.length) fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
        if (op === "api_score") {
          authorization.pairing = scoreBinding(value, input.matchId);
          if (!authorization.pairing) fail17("MATCH_UNAVAILABLE");
        }
        const info = { request: metadata(input), authorization, ...rawProvider.connectionContext ? { providerContext: rawProvider.connectionContext } : {} };
        await tx.query("INSERT INTO glory_sync_ops VALUES($1,$2,$3,$4,$5,$6)", [id2, input.requestId, actor.id, fingerprint, "pending", JSON.stringify(info)]);
        return { t: value, expected: String(room.revision), ticket: true };
      });
      if (initial.replay) return initial.replay.response || initial.replay;
      ({ t, expected, ticket } = initial);
      if (op === "api_refresh") {
        if (!t.apiGroups) fail17("API_GROUPS_NOT_PREPARED");
        await refreshGroups(t, provider);
        await commit({ type: "api_refresh_readback" });
        return successful(id2, "\u5DF2\u56DE\u8BFB Challonge API \u7684\u5B9E\u9645\u6BD4\u8D5B\u72B6\u6001\uFF1B\u6CA1\u6709\u91CD\u53D1\u5199\u5165\u6216\u89E3\u9664\u5F85\u6838\u5BF9\u64CD\u4F5C\u3002");
      }
      if (op === "api_review") {
        if (input.confirmed !== true) fail17("API_REVIEW_CONFIRM_REQUIRED");
        if (!t.apiGroups) fail17("API_GROUPS_NOT_PREPARED");
        const pending = await repo2.transaction(async (tx) => (await tx.query("SELECT * FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')", [id2])).rows);
        if (t.apiGroups.pendingSources?.length || pending.some((row) => ["api_prepare", "api_final_prepare"].includes(row.result?.request?.operation))) {
          if (!["owner", "admin"].includes(actor.role)) fail17("OWNER_REQUIRED");
          if (pending.length !== 1 || !["api_prepare", "api_final_prepare"].includes(pending[0].result?.request?.operation)) fail17("API_SOURCE_REVIEW_JOURNAL_MISMATCH\uFF1A\u521B\u5EFA\u6838\u5BF9\u8BB0\u5F55\u4E0D\u552F\u4E00\u6216\u4E0D\u5339\u914D\uFF0C\u8BB0\u5F55\u5DF2\u4FDD\u7559\uFF0C\u8BF7\u8054\u7CFB Owner\u3002");
          reviewRow = pending[0];
          if (reviewRow.stage !== "needs_review") fail17("API_SOURCE_OPERATION_BUSY\uFF1A\u539F\u521B\u5EFA\u8BF7\u6C42\u53EF\u80FD\u4ECD\u5728\u5904\u7406\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u518D\u6838\u5BF9\uFF1B\u672C\u6B21\u4E0D\u4F1A\u4FEE\u6539\u8BB0\u5F55\u3002");
          const recovered = await recoverSourceCreation(t, rawProvider, reviewRow, actor, input);
          const response = { ok: true, id: id2, message: recovered.message, recovery: recovered.recovery };
          await authorize(id2, actor, { ...input, expected }, { judge: false });
          await repo2.transaction(async (tx) => {
            const room = (await tx.query("SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
            if (!room || String(room.revision) !== String(expected)) fail17("REVISION_CONFLICT");
            const journal = (await tx.query("SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE", [id2, reviewRow.request_id])).rows[0];
            if (!journal || journal.stage !== "needs_review") fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
            const before = await gloryState(tx, id2);
            await save(tx, recovered.state, actor, { type: "api_source_creation_readonly_review", recovery: recovered.recovery }, before);
            const result2 = { ...journal.result, response, recovery: recovered.recovery };
            await tx.query("UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4", [recovered.stage, JSON.stringify(result2), id2, reviewRow.request_id]);
            await tx.query("UPDATE br_rooms SET revision=revision+1 WHERE id=$1", [id2]);
          });
          return response;
        }
        await refreshGroups(t, provider);
        for (const row of pending) {
          const request = row.result?.request;
          if (request?.operation === "api_score") {
            const pairing = row.result?.authorization?.pairing;
            if (pairing && pairing !== scoreBinding(t, request.matchId)) fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
            const m = t.remote?.matches.find((m2) => m2.id === request.matchId), source2 = [...t.apiGroups?.sources || [], ...t.apiGroups?.finalSource ? [t.apiGroups.finalSource] : []].find((source3) => source3.slug === m?.sourceSlug), actual = source2?.remote?.matches.find((match) => match.id === m.sourceMatchId);
            if (!m || !actual || actual.status !== "complete" || actual.scoreA !== request.a || actual.scoreB !== request.b || actual.winner !== (request.a === request.b ? null : request.a > request.b ? m.sourceA : m.sourceB)) fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
            assertSourceSettings(source2, t);
            if (request.completeBattle) {
              const ledger2 = t.battleHistory?.[request.matchId];
              if (!ledger2) fail17("BATTLE_NOT_OPEN");
              const scores = battleScores({ battle: ledger2 });
              if (scores.a !== request.a || scores.b !== request.b) fail17("DERIVED_BATTLE_SCORE_REQUIRED");
              ledger2.syncState = "verified";
              ledger2.completedAt = (/* @__PURE__ */ new Date()).toISOString();
              ledger2.completionRequested = true;
            }
          } else if (request?.operation === "api_finalize") {
            const sources2 = t.format === "swiss_cut" ? [t.apiGroups.finalSource] : t.apiGroups.sources;
            if (sources2.length !== 1 || sources2.some((source2) => source2?.remote?.state !== "complete")) fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
            t.apiGroups.status = "complete";
          } else fail17("CHALLONGE_OPERATION_NEEDS_REVIEW");
        }
        updateProjection(t);
        await commit({ type: "api_readonly_review" });
        await repo2.transaction(async (tx) => {
          for (const row of pending) await tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3", [JSON.stringify({ response: successful(id2, "\u5DF2\u56DE\u8BFB\u786E\u8BA4\u4E0A\u6B21\u64CD\u4F5C\u6210\u529F\uFF0C\u6CA1\u6709\u91CD\u590D\u63D0\u4EA4\u3002"), authorization: row.result?.authorization || null }), id2, row.request_id]);
        });
        return successful(id2, "\u5DF2\u53EA\u8BFB\u6838\u5BF9\u5B9E\u9645\u7ED3\u679C\uFF1B\u6CA1\u6709\u91CD\u53D1\u4EFB\u4F55\u6BD4\u5206\u6216\u5F00\u8D5B\u8BF7\u6C42\u3002");
      }
      opMeta = metadata(input);
      const onSource = async (source2, value) => {
        t = value;
        await repo2.transaction(async (tx) => {
          const room = (await tx.query("SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
          if (String(room.revision) !== String(expected)) fail17("REVISION_CONFLICT");
          await tx.query("UPDATE glory_events SET state=$1 WHERE id=$2", [JSON.stringify(t), id2]);
        });
      };
      const onWriteAttempt = () => {
      };
      if (op === "api_prepare") {
        if (t.sourceSlug) fail17("API_EXISTING_SOURCE_REQUIRES_REVIEW");
        t.engineMode = "api-groups";
        await prepareGroups(t, provider, { generationToken: input.requestId, onSource, onWriteAttempt });
      } else if (op === "api_start") await verifyAndRelease(t, provider, input.previewFingerprint);
      else if (op === "api_score") {
        const live = t.liveMatches?.[input.matchId], ledger2 = live?.battle || t.battleHistory?.[input.matchId];
        let completedBattle;
        if (ledger2) {
          if (input.completeBattle !== true) fail17("DERIVED_BATTLE_SCORE_REQUIRED");
          const match = t.remote?.matches.find((match2) => match2.id === input.matchId), target = match?.stage === "elimination" ? t.finalTargetScore || 4 : t.targetScore || 4;
          completedBattle = applyBattleCommand(match, { ...live, battle: ledger2 }, { type: "complete_match", confirmed: true }, { actorId: actor.id, stadiumId: live?.stadiumId, target, canAdjudicate: true }).live.battle;
          const scores = battleScores({ battle: ledger2 });
          if (scores.a !== input.a || scores.b !== input.b) fail17("DERIVED_BATTLE_SCORE_REQUIRED");
        } else if (input.completeBattle) fail17("BATTLE_NOT_OPEN");
        await scoreGroup(t, provider, input.matchId, input.a, input.b, { onWriteAttempt });
        if (completedBattle) {
          completedBattle.syncState = "verified";
          completedBattle.completedAt = (/* @__PURE__ */ new Date()).toISOString();
          t.battleHistory ||= {};
          t.battleHistory[input.matchId] = completedBattle;
          updateProjection(t);
        }
      } else if (op === "api_final_prepare") await prepareFinal(t, provider, { generationToken: input.requestId, seedOrder: input.seedOrder, onSource, onWriteAttempt });
      else if (op === "api_final_start") await releaseFinal(t, provider, input.previewFingerprint);
      else if (op === "api_finalize") await finalizeFinal(t, provider, { onWriteAttempt });
      await commit({ type: op, matchId: input.matchId });
      const message = op === "api_prepare" ? t.format === "elimination" ? "\u6DD8\u6C70\u8D5B\u771F\u5B9E\u7B7E\u4F4D\u5DF2\u7531 Challonge API \u751F\u6210\u3002Glory Go \u5C1A\u672A\u5F00\u8D5B\uFF0C\u5F55\u5206\u4ECD\u9501\u5B9A\u3002" : "\u5404\u7EC4\u771F\u5B9E\u5BF9\u624B\u5DF2\u7531 Challonge API \u751F\u6210\u3002Glory Go \u5C1A\u672A\u5F00\u8D5B\uFF0C\u5F55\u5206\u4ECD\u9501\u5B9A\u3002" : op === "api_start" ? "Glory Go \u5DF2\u5F00\u8D5B\uFF1B\u5F53\u524D\u5BF9\u624B\u5DF2\u4E0E Challonge API \u518D\u6B21\u6838\u5BF9\u3002" : op === "api_final_prepare" ? "\u664B\u7EA7\u9009\u624B\u5DF2\u6309 Challonge \u6392\u540D\u4EA7\u751F\uFF0C\u51B3\u8D5B\u771F\u5B9E\u5BF9\u9635\u5DF2\u751F\u6210\uFF1B\u8BF7\u6838\u5BF9\u7B7E\u4F4D\u540E\u786E\u8BA4\u51B3\u8D5B\u5F00\u8D5B\u3002" : void 0;
      const result = successful(id2, message);
      if (op === "api_prepare" && t.remote?.settings?.swissTieBreaks?.verified === false) result.message = "\u5BF9\u624B\u9884\u89C8\u5DF2\u4FDD\u5B58\u3002Swiss \u540C\u5206\u89C4\u5219\u8FD8\u672A\u6838\u5BF9\u901A\u8FC7\uFF0C\u6682\u4E0D\u80FD\u5F00\u8D5B\u3002\u8BF7\u5237\u65B0\u6BD4\u8D5B\u53CA\u6392\u540D\u5E76\u68C0\u67E5\u8D5B\u4E8B\u8BBE\u7F6E\u3002";
      if (op === "api_final_prepare" && t.manualTieOrders) result.message = "\u5DF2\u6309 Challonge \u6392\u540D\u53CA\u672C\u573A\u540C\u5206\u88C1\u5B9A\u751F\u6210\u6DD8\u6C70\u8D5B\u9884\u89C8\uFF0C\u8BF7\u6838\u5BF9\u7B7E\u4F4D\u3002";
      await repo2.transaction((tx) => tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3", [JSON.stringify({ response: result, authorization }), id2, input.requestId]));
      return result;
    } catch (error) {
      const providerMeta = typeof rawProvider.errorMetadata === "function" ? rawProvider.errorMetadata(error) : providerErrorMetadata(error);
      if (op === "api_review" && reviewRow) {
        await repo2.transaction(async (tx) => {
          const room = (await tx.query("SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0];
          if (!room || String(room.revision) !== String(expected)) return;
          const row = (await tx.query("SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE", [id2, reviewRow.request_id])).rows[0];
          if (!row || row.stage !== "needs_review") return;
          const code = String(error.message || "REQUEST_FAILED").split("\uFF1A")[0];
          const lastReview = { at: (/* @__PURE__ */ new Date()).toISOString(), actorId: actor.id, error: /^[A-Z0-9_]+$/.test(code) ? code : "REQUEST_FAILED", ...providerMeta, providerWrites: 0 };
          await tx.query("UPDATE glory_sync_ops SET result=$1 WHERE event_id=$2 AND request_id=$3", [JSON.stringify({ ...row.result, lastReview }), id2, reviewRow.request_id]);
        });
      }
      if (ticket) {
        const code = Number(error.providerStatus ?? error.status), pending = t?.apiGroups?.pendingSources || [];
        const knownNoSource = code >= 400 && code < 500 && code !== 429 && !t?.apiGroups?.sources?.length && pending.every((source2) => source2.status === "creating");
        if ((knownNoSource || !writeStarted) && t?.apiGroups) t.apiGroups.pendingSources = (t.apiGroups.pendingSources || []).filter((source2) => source2.status !== "creating");
        const uncertain = writeStarted && !knownNoSource;
        await repo2.transaction(async (tx) => {
          const current = await gloryState(tx, id2);
          if (current && t) {
            if (writeStarted) {
              current.apiGroups = t.apiGroups;
              current.engineMode = t.engineMode;
            } else if (current.apiGroups?.pendingSources) current.apiGroups.pendingSources = current.apiGroups.pendingSources.filter((source2) => source2.status !== "creating");
            await tx.query("UPDATE glory_events SET state=$1 WHERE id=$2", [JSON.stringify(current), id2]);
          }
          await tx.query("UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4", [uncertain ? "needs_review" : "rejected", JSON.stringify({ request: opMeta || metadata(input), authorization, error: error.message, ...providerMeta, ...rawProvider.connectionContext ? { providerContext: rawProvider.connectionContext } : {} }), id2, input.requestId]);
        });
      }
      throw error;
    } finally {
      inFlight.delete(id2);
    }
  };
}

// backend/supabase/functions/gg-glory/core/glory/sync.mjs
var fail18 = (code) => {
  throw Error(code);
};
function makeSynchronizer(repo2, { key = "", allowed = [], providerFactory = (options) => makeChallonge(options), nativeOrganizerFactory = null, nativeAuth = null, apiGroupsEnabled = false } = {}) {
  let provider = providerFactory({ key, allowed });
  const inFlight = /* @__PURE__ */ new Set();
  function realStaff(actor, input) {
    if (!actor?.id || actor.preview === true || actor.emailVerified !== true || actor.aal !== "aal2" && !judgeCompletion(actor, input)) fail18("REAL_GG_STAFF_MFA_REQUIRED");
  }
  async function inspect2(id2, actor, input, { judge = false, allowReplay = false } = {}) {
    return repo2.transaction(async (tx) => {
      const r = (await tx.query("SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE", [id2])).rows[0], t = await gloryState(tx, id2);
      if (!r?.config.enabled || !t) fail18("EVENT_NOT_FOUND");
      const directory = (await tx.query("SELECT profile FROM br_judge_directory WHERE account_id=$1", [actor.id])).rows[0]?.profile;
      const admin = ["owner", "admin"].includes(actor.role) || directory?.active === true && directory.synthetic !== true && directory.headJudge === true, assigned = directory?.active === true && directory.synthetic !== true;
      if (directory?.pending === true || actor.aal !== "aal2" && (!judge || admin || !assigned || directory.ggEmailLogin !== true || !judgeCompletion(actor, input))) fail18("JUDGE_NOT_ASSIGNED");
      if (!admin && !(judge && assigned)) fail18("JUDGE_NOT_ASSIGNED");
      if (judge && !admin && hasAdministrativeResult({ battle: t.liveMatches?.[input.matchId]?.battle || t.battleHistory?.[input.matchId] })) fail18("HEAD_JUDGE_REQUIRED");
      if (input.expected != null && String(input.expected) !== String(r.revision)) fail18("REVISION_CONFLICT");
      if (!admin) {
        const live = t.liveMatches?.[input.matchId];
        let stadiumId = live?.status === "in_progress" ? live.stadiumId : null;
        if (!stadiumId && allowReplay && /^[0-9a-f-]{36}$/i.test(input.requestId || "")) {
          const receipt = (await tx.query("SELECT actor_id,stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2", [id2, input.requestId])).rows[0], authorization = receipt?.result?.authorization;
          if (receipt?.actor_id === actor.id && receipt.stage === "verified" && authorization?.matchId === input.matchId) stadiumId = authorization.stadiumId;
        }
        const s = r.config.stadiums.find((s2) => s2.id === stadiumId);
        if (!s?.active || !s.available || ![s.assignedJudge, s.backupJudge].includes(actor.id)) fail18("JUDGE_NOT_ASSIGNED");
      }
      return t;
    });
  }
  const apiGroups = makeAPIGroupsService(repo2, { getProvider: () => provider, authorize: inspect2 });
  return async function sync(action, id2, actor, input = {}) {
    realStaff(actor, action === "remote" ? input : null);
    if (action === "connection") return { configured: provider.configured, engine: "Challonge v2.1", engineMode: "api-groups", testOnly: false, nativeOrganizerAvailable: false, serverKeyPersistent: true, canConfirmSourceContext: actor.role === "owner" && actor.aal === "aal2" };
    if (["score", "refresh"].includes(input.operation)) input = { ...input, operation: input.operation === "score" ? "api_score" : "api_refresh" };
    if (action !== "remote" || !apiGroupsEnabled || !/^api_/.test(input.operation || "")) fail18("INVALID_CHALLONGE_OPERATION");
    if (!/^[0-9a-f-]{36}$/i.test(id2 || "")) fail18("INVALID_EVENT_ID");
    if (!provider.configured) fail18("CHALLONGE_SERVER_KEY_REQUIRED");
    return apiGroups(id2, actor, input);
  };
}

// backend/supabase/functions/gg-glory/provider.mjs
import { createHash as createHash11 } from "node:crypto";
var fail19 = (code) => {
  throw Error(code);
};
var validSlug = (value) => typeof value === "string" && /^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+|final)$/.test(value);
function eventSources(state2) {
  const groups = state2?.apiGroups;
  return [...groups?.sources || [], ...groups?.pendingSources || [], ...groups?.retiredSources || [], ...groups?.finalSource ? [groups.finalSource] : []].map((s) => s?.slug).filter(validSlug);
}
function productionProvider(repo2, eventId, { key = "", fetchImpl = fetch, deadline = Date.now() + 105e3 } = {}) {
  const boundedFetch = async (url, options) => {
    const remaining = deadline - Date.now();
    if (remaining < 1500) fail19("CHALLONGE_OPERATION_DEADLINE");
    return fetchImpl(url, { ...options, signal: AbortSignal.any([options.signal, AbortSignal.timeout(Math.min(12e3, remaining))].filter(Boolean)) });
  };
  const base2 = makeChallonge({ key, allowed: [], fetchImpl: boundedFetch });
  async function owned(slug) {
    if (!validSlug(slug)) fail19("CHALLONGE_SOURCE_NOT_OWNED");
    const state2 = await repo2.transaction(async (tx) => (await tx.query("SELECT state FROM glory_events WHERE id=$1", [eventId])).rows[0]?.state);
    if (!state2 || !eventSources(state2).includes(slug)) fail19("CHALLONGE_SOURCE_NOT_OWNED");
    if (deadline - Date.now() < 1500) fail19("CHALLONGE_OPERATION_DEADLINE");
  }
  return {
    configured: base2.configured,
    allowed: [],
    connectionContext: key ? createHash11("sha256").update("gg-glory-provider-context-v1\0" + key).digest("hex") : null,
    errorMetadata: (error) => providerErrorMetadata(error, { secret: key }),
    inspectSource: async (slug) => {
      await owned(slug);
      return base2.inspectSource(slug);
    },
    readForReview: async (slug) => {
      await owned(slug);
      return base2.readForReview(slug);
    },
    read: async (slug) => {
      await owned(slug);
      return base2.read(slug);
    },
    readMatch: async (slug, id2) => {
      await owned(slug);
      return base2.readMatch(slug, id2);
    },
    create: async (attributes) => {
      await owned(attributes?.url);
      return base2.create(attributes);
    },
    participants: async (slug, ...args) => {
      await owned(slug);
      return base2.participants(slug, ...args);
    },
    updateSettings: async (slug, ...args) => {
      await owned(slug);
      return base2.updateSettings(slug, ...args);
    },
    score: async (slug, ...args) => {
      await owned(slug);
      return base2.score(slug, ...args);
    },
    control: async (slug, ...args) => {
      await owned(slug);
      return base2.control(slug, ...args);
    }
  };
}

// backend/supabase/functions/gg-glory/edge-handler.mjs
var ORIGIN = "https://gaminggenius.my";
var remoteOperations = /* @__PURE__ */ new Set(["api_prepare", "api_start", "api_refresh", "api_score", "api_final_prepare", "api_final_start", "api_finalize", "api_review"]);
var gloryActions = /* @__PURE__ */ new Set(["public_list", "read", "list", "command", "remote", "connection", "directory", "directory_update", "claim"]);
var roomActions = /* @__PURE__ */ new Set(["state", "heartbeat", "command", "identity", "judge_claim", "push_config", "push_subscribe", "push_unsubscribe"]);
var uuid4 = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
var fail20 = (code) => {
  throw Error(code);
};
async function boundedBody(request, max = 262144) {
  const size = Number(request.headers.get("content-length"));
  if (Number.isFinite(size) && size > max) fail20("REQUEST_TOO_LARGE");
  if (!request.body) return "";
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = "";
  try {
    for (; ; ) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        fail20("REQUEST_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
function safeError(error) {
  const raw = String(error?.message || "REQUEST_FAILED"), message = /^[A-Z0-9_]+$/.test(raw) || /[\u3400-\u9fff]/.test(raw) && raw.length < 180 ? raw : "REQUEST_FAILED";
  const recoveryMessage = /^(API_SOURCE_[A-Z_]+)：([\s\S]+)$/.exec(message);
  const status = message === "REQUEST_TOO_LARGE" ? 413 : message === "AUTH_REQUIRED" ? 401 : /REQUIRED|NOT_ASSIGNED|NOT_ALLOWED|NOT_OWNED|APPROVAL|MUTED|BANNED/.test(message) ? 403 : /CONFLICT|BUSY|REUSED|NEEDS_REVIEW/.test(message) ? 409 : /RATE_LIMITED|SLOW_MODE/.test(message) ? 429 : 400;
  return { status, body: { error: recoveryMessage ? recoveryMessage[1] : message, ...recoveryMessage ? { message: recoveryMessage[2] } : {}, ...Number.isInteger(error?.providerStatus) ? { providerStatus: error.providerStatus, providerDetail: String(error.providerDetail || "").slice(0, 500), retryAfter: error.retryAfter || null, rateLimitRemaining: error.rateLimitRemaining || null, rateLimitReset: error.rateLimitReset || null } : {} } };
}
function authReader(authenticate = authenticateGG, { now = Date.now, ttl = 15e3, max = 128 } = {}) {
  const cache = /* @__PURE__ */ new Map();
  return async (header, cacheable, sourceWrite = false) => {
    if (!header) return null;
    const hash6 = createHash12("sha256").update(header).digest("hex"), entry = cache.get(hash6);
    if (!sourceWrite && cacheable && entry && entry.until > now()) return entry.actor;
    const actor = await authenticate(header, { skipDashboard: sourceWrite });
    if (!sourceWrite && cacheable && actor) {
      if (cache.size >= max) cache.delete(cache.keys().next().value);
      cache.set(hash6, { actor, until: now() + ttl });
    } else cache.delete(hash6);
    return actor;
  };
}
function createHandler(repo2, { key = "", authenticate = authenticateGG, push = {}, waitUntil = (promise) => promise.catch(() => {
}), fetchImpl = fetch } = {}) {
  const auth = authReader(authenticate), notifications = pushRuntime(repo2, push), publicSnapshots = /* @__PURE__ */ new Map();
  return async function handler(request) {
    const origin = request.headers.get("origin"), headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Origin", ...origin === ORIGIN ? { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "600" } : {} };
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (origin && origin !== ORIGIN) return json(403, { error: "ORIGIN_NOT_ALLOWED" });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json(405, { error: "POST_REQUIRED" });
    try {
      if (!request.headers.get("content-type")?.startsWith("application/json")) return json(415, { error: "JSON_REQUIRED" });
      const raw = await boundedBody(request);
      let input;
      try {
        input = JSON.parse(raw);
      } catch {
        fail20("INVALID_JSON");
      }
      if (!input || Array.isArray(input) || typeof input !== "object") fail20("INVALID_INPUT");
      const { scope, action } = input;
      if (scope !== "glory" && scope !== "room") fail20("INVALID_SCOPE");
      if (!(scope === "glory" ? gloryActions : roomActions).has(action)) return json(404, { error: "NOT_FOUND" });
      if (scope === "room" && action === "judge_claim" || scope === "glory" && action === "claim") return json(403, { error: "JUDGE_SELF_ASSIGNMENT_DISABLED", message: "Stadium \u7531 Owner\uFF0FAdmin \u8D5B\u524D\u5206\u914D\uFF1B\u8BF7\u8054\u7CFB\u5DE5\u4F5C\u4EBA\u5458\u8BBE\u7F6E\u672C\u4EBA\u573A\u5730\u3002" });
      if (action === "public_list") {
        const events = await repo2.transaction(async (tx) => (await tx.query("SELECT e.id,e.state->>'title' AS title,e.state->>'status' AS status FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.state->>'status' IN ('live','ended') AND r.config->>'enabled'='true' AND r.config->>'previewOnly'='false' ORDER BY e.id DESC LIMIT 100")).rows);
        return json(200, { events });
      }
      if (scope === "glory" && action === "remote" && !remoteOperations.has(input.operation)) fail20("INVALID_CHALLONGE_OPERATION");
      if (scope === "room" && action === "command" && input.command?.type === "judge_roster") fail20("USE_FIXED_JUDGE_DIRECTORY");
      const id2 = scope === "glory" ? input.id : input.roomId;
      if (!["connection", "list", "directory", "directory_update", "identity"].includes(action) && !(action === "push_unsubscribe" && input.allRooms === true) && !uuid4(id2)) fail20("INVALID_EVENT_ID");
      const cacheable = scope === "room" && ["state", "identity", "heartbeat", "push_config"].includes(action);
      const sourceWrite = scope === "room" && action === "command" && input.command?.type === "source";
      let actor = await auth(request.headers.get("authorization"), cacheable, sourceWrite);
      if (actor?.preview === true) fail20("REAL_ACCOUNT_REQUIRED");
      if (scope === "room" && (action === "state" || action === "command" && input.command?.type === "source")) actor = await resolveJudgeLogin(repo2, actor);
      const reply = (value) => {
        if (scope !== "room" || action !== "state" || typeof input.ifRoomDigest !== "string") return json(200, value);
        const roomDigest = createHash12("sha256").update(JSON.stringify(value)).digest("hex");
        return json(200, input.ifRoomDigest === roomDigest ? { id: id2, roomDigest, unchanged: true } : { ...value, roomDigest });
      };
      let publicCacheKey;
      if (scope === "room" && ["state", "heartbeat"].includes(action) && !actor) {
        if (action === "state") {
          publicCacheKey = id2 + ":" + createHash12("sha256").update(JSON.stringify({ ...input, ifRoomDigest: void 0 })).digest("hex");
          const cached = publicSnapshots.get(publicCacheKey);
          if (cached && cached.until > Date.now()) return reply(cached.value);
        }
        const published = await repo2.transaction(async (tx) => (await tx.query("SELECT 1 FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1 AND e.state->>'status' IN ('live','ended') AND r.config->>'enabled'='true' AND r.config->>'previewOnly'='false'", [id2])).rows.length > 0);
        if (!published) fail20("PUBLIC_EVENT_REQUIRED");
      }
      const sync = makeSynchronizer(repo2, { key, apiGroupsEnabled: true, providerFactory: (options) => productionProvider(repo2, id2, { ...options, fetchImpl, deadline: Date.now() + 105e3 }) });
      const glory = gloryService(repo2, { sync }), room = roomService(repo2, { allowAuthenticatedPreview: true, synchronizer: sync });
      let result;
      if (scope === "glory") result = await glory(action, id2, actor, input);
      else if (action === "identity") result = { viewer: actor ? { displayName: actor.displayName, role: actor.role, preview: false } : null };
      else if (action === "state") result = await room.read(id2, actor, input);
      else if (action === "heartbeat") result = await room.heartbeat(id2, actor, input.sessionId);
      else if (action === "command") result = await room.mutate(id2, actor, input);
      else if (action === "judge_claim") result = await glory("claim", id2, actor, input);
      else if (action.startsWith("push_")) result = await notifications.action(action, id2, actor, input);
      else fail20("INVALID_ACTION");
      if (publicCacheKey) {
        if (publicSnapshots.size >= 16) publicSnapshots.delete(publicSnapshots.keys().next().value);
        publicSnapshots.set(publicCacheKey, { value: result, until: Date.now() + 1500 });
      } else if (scope === "room" && ["command", "judge_claim"].includes(action) || scope === "glory" && ["command", "remote", "directory_update", "claim"].includes(action)) {
        for (const cacheKey of publicSnapshots.keys()) if (!id2 || cacheKey.startsWith(id2 + ":")) publicSnapshots.delete(cacheKey);
      }
      const pointOnly = sourceWrite && ["finish", "void_finish"].includes(input.command.operation?.type);
      if (notifications.enabled && !pointOnly) waitUntil(notifications.flush(3));
      return reply(result);
    } catch (error) {
      const safe = safeError(error);
      return json(safe.status, safe.body);
    }
  };
}

// backend/supabase/functions/gg-glory/index.ts
var dbUrl = Deno.env.get("SUPABASE_DB_URL");
if (!dbUrl) throw Error("SUPABASE_DB_URL_REQUIRED");
var sql = postgres(dbUrl, { prepare: false, max: 1, idle_timeout: 5, connect_timeout: 8, ssl: { rejectUnauthorized: true }, types: { gloryJson: gloryJsonType } });
var repo = postgresRepository(sql);
Deno.serve(createHandler(repo, {
  key: Deno.env.get("GG_GLORY_CHALLONGE_API_KEY") || "",
  push: { publicKey: Deno.env.get("GG_GLORY_VAPID_PUBLIC_KEY") || "", privateKey: Deno.env.get("GG_GLORY_VAPID_PRIVATE_KEY") || "", subject: Deno.env.get("GG_GLORY_VAPID_SUBJECT") || "", send: webpush.sendNotification.bind(webpush) },
  waitUntil: (promise) => EdgeRuntime.waitUntil(promise.catch(() => {
  }))
}));
