/**
 * SenaryoX Real-Time Analytics Read API — Cloudflare Pages Function
 * Route: GET /api/stats (?days=14 | ?after_rowid=N | ?since=ISO_TIMESTAMP)
 *        DELETE /api/stats (?scope=bots | full clear) (authenticated)
 */

const DEFAULT_KEY_HASH = "b862520c017bc863bb4dc5005e610b461993d01b4b529f72d77630c1e8586b9d";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-SenaryoX-Key-Hash"
};

const JSON_HEADERS = {
  ...CORS,
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

const DATACENTER_CITIES = new Set([
  "US|Boardman",
  "US|Ashburn",
  "US|Lynchburg",
  "US|Council Bluffs",
  "US|Boydton",
  "DE|Falkenstein"
]);

const HUMAN_INTERACTIONS = new Set([
  "illusion_try",
  "quiz_start",
  "quiz_complete",
  "audio_preview_play",
  "audio_preview_complete",
  "chapter_open",
  "chapter_completed",
  "workbook_open",
  "workbook_interaction",
  "workbook_vault_hit",
  "chat_sim_try",
  "spread_view",
  "loss_calc_interact",
  "script_copy",
  "script_vault_hit",
  "checkout_open",
  "payment_method_select",
  "checkout_redirect",
  "checkout_upgrade_bump",
  "purchase_completed",
  "faq_open",
  "cta_click",
  "scroll_depth"
]);

function isAuthorized(request, env) {
  const expected = (env && env.ADMIN_KEY_HASH) || DEFAULT_KEY_HASH;
  const provided = request.headers.get("X-SenaryoX-Key-Hash") || "";
  return !!provided && provided === expected;
}

async function ensureD1Schema(db) {
  if (globalThis.__sxD1Ready) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        ts TEXT NOT NULL,
        sid TEXT NOT NULL,
        event TEXT NOT NULL,
        payload TEXT NOT NULL
      )`
    )
    .run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts)`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_events_sid ON events(sid)`).run();
  globalThis.__sxD1Ready = true;
}

/**
 * Compact redundant older `active_ping` events (>10 min old) while ALWAYS preserving
 * the latest `active_ping` per session so `engaged_s`, `maxScroll`, and live status remain 100% accurate.
 */
function compactOldPings(events, nowMs) {
  const keepRecentCutoff = nowMs - 10 * 60 * 1000;
  const latestPingIdxBySid = new Map();
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.event === "active_ping" && e.sid) {
      latestPingIdxBySid.set(e.sid, i);
    }
  }
  const out = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.event === "active_ping") {
      const tsMs = Date.parse(e.ts || "");
      const isRecent = Number.isFinite(tsMs) && tsMs >= keepRecentCutoff;
      const isLatestForSid = e.sid && latestPingIdxBySid.get(e.sid) === i;
      if (!isRecent && !isLatestForSid) continue;
    }
    out.push(e);
  }
  return out;
}

function isBotSessionEvents(list) {
  const hasRealInteraction = list.some((e) => HUMAN_INTERACTIONS.has(e.event));
  const zeroScrollSecs = new Set(
    list
      .filter((e) => e.event === "section_view" && !Number(e.scroll_pct || 0))
      .map((e) => e.section)
      .filter(Boolean)
  );
  if (zeroScrollSecs.size >= 5) return true;
  if (hasRealInteraction) return false;
  if (list.some((e) => e.is_bot === true)) return true;

  const first = list[0] || {};
  const pv = list.find((e) => e.event === "page_view") || {};
  const locKey = `${first.country || ""}|${first.city || ""}`;
  if (DATACENTER_CITIES.has(locKey)) return true;
  if (
    first.os === "Linux" &&
    pv.lang === "en-US" &&
    (pv.screen === "1600x1200" || pv.screen === "1024x1024" || pv.screen === "1920x1080" || pv.screen === "800x600")
  ) {
    return true;
  }
  return false;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!isAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: JSON_HEADERS
    });
  }

  const url = new URL(request.url);
  const afterRowIdRaw = url.searchParams.get("after_rowid");
  const hasRowIdCursor = afterRowIdRaw !== null && /^\d+$/.test(afterRowIdRaw);
  const afterRowId = hasRowIdCursor ? Number(afterRowIdRaw) : 0;
  const since = url.searchParams.get("since") || "";
  const rawDays = Number(url.searchParams.get("days") || 14);
  const days = Math.max(1, Math.min(Number.isFinite(rawDays) ? rawDays : 14, 90));
  const nowMs = Date.now();

  try {
    // 1. Primary: Cloudflare D1
    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      let rows = [];
      let totalInRange = 0;
      let truncated = false;
      let lastRowId = afterRowId;

      if (hasRowIdCursor) {
        const res = await env.SENARYOX_DB.prepare(
          `SELECT rowid, payload FROM events WHERE rowid > ? ORDER BY rowid ASC LIMIT 500`
        )
          .bind(afterRowId)
          .all();
        rows = res.results || [];
        if (rows.length) {
          lastRowId = Number(rows[rows.length - 1].rowid) || afterRowId;
        }
        totalInRange = rows.length;
        truncated = rows.length >= 500;
      } else if (since && /^\d{4}-\d{2}-\d{2}T/.test(since)) {
        // Backwards-compatible timestamp cursor with 5s safety overlap so batched/same-ms events are never skipped
        const sinceMs = Date.parse(since);
        const safeSince = Number.isFinite(sinceMs)
          ? new Date(sinceMs - 5000).toISOString()
          : since;
        const res = await env.SENARYOX_DB.prepare(
          `SELECT rowid, payload FROM events WHERE ts >= ? ORDER BY rowid ASC LIMIT 500`
        )
          .bind(safeSince)
          .all();
        rows = res.results || [];
        if (rows.length) {
          lastRowId = Number(rows[rows.length - 1].rowid) || 0;
        }
        totalInRange = rows.length;
        truncated = rows.length >= 500;
      } else {
        // Fetch days + 1 full days so local-timezone calendar days at the start of the range are never half-cut
        const cutoff = new Date(nowMs - (days + 1) * 86400000).toISOString();
        const [countRes, maxRes, dataRes] = await env.SENARYOX_DB.batch([
          env.SENARYOX_DB.prepare(`SELECT COUNT(*) AS total FROM events WHERE ts >= ?`).bind(cutoff),
          env.SENARYOX_DB.prepare(`SELECT COALESCE(MAX(rowid), 0) AS max_id FROM events`),
          env.SENARYOX_DB.prepare(
            `SELECT rowid, payload FROM events WHERE ts >= ? ORDER BY rowid DESC LIMIT 12000`
          ).bind(cutoff)
        ]);
        totalInRange = Number((countRes.results && countRes.results[0] && countRes.results[0].total) || 0);
        lastRowId = Number((maxRes.results && maxRes.results[0] && maxRes.results[0].max_id) || 0);
        rows = (dataRes.results || []).reverse();
        truncated = totalInRange > rows.length;
      }

      const rawEvents = [];
      for (const r of rows) {
        try {
          rawEvents.push(JSON.parse(r.payload));
        } catch {}
      }

      const events = hasRowIdCursor || since ? rawEvents : compactOldPings(rawEvents, nowMs);

      return new Response(
        JSON.stringify({
          ok: true,
          storage: "d1",
          serverTime: new Date(nowMs).toISOString(),
          lastRowId,
          totalInRange,
          truncated,
          events
        }),
        { headers: JSON_HEADERS }
      );
    }

    // 2. Fallback: Cloudflare KV
    if (env && env.SENARYOX_KV) {
      const out = [];
      const loopDays = since ? 2 : days + 1;
      for (let i = loopDays - 1; i >= 0; i--) {
        const d = new Date(nowMs - i * 86400000).toISOString().slice(0, 10);
        const chunk = JSON.parse((await env.SENARYOX_KV.get(`events:${d}`)) || "[]");
        for (const e of chunk) {
          if (!since || (e.ts && e.ts >= since)) out.push(e);
        }
      }
      return new Response(
        JSON.stringify({
          ok: true,
          storage: "kv",
          serverTime: new Date(nowMs).toISOString(),
          totalInRange: out.length,
          truncated: out.length > 10000,
          events: out.slice(-10000)
        }),
        { headers: JSON_HEADERS }
      );
    }

    // 3. Unbound fallback
    const mem = Array.isArray(globalThis.__sxMemEvents) ? globalThis.__sxMemEvents : [];
    const filtered = since ? mem.filter((e) => e.ts && e.ts >= since) : mem;
    return new Response(
      JSON.stringify({
        ok: true,
        storage: "memory_only",
        serverTime: new Date(nowMs).toISOString(),
        totalInRange: filtered.length,
        truncated: false,
        events: filtered
      }),
      { headers: JSON_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: "storage_error", detail: String(err && err.message ? err.message : err) }),
      { status: 500, headers: JSON_HEADERS }
    );
  }
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  if (!isAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: JSON_HEADERS
    });
  }

  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") || "all";

  try {
    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      if (scope === "bots") {
        const res = await env.SENARYOX_DB.prepare(`SELECT sid, payload FROM events`).all();
        const bySid = new Map();
        for (const r of res.results || []) {
          try {
            const evt = JSON.parse(r.payload);
            const sid = r.sid || evt.sid || "s_unknown";
            if (!bySid.has(sid)) bySid.set(sid, []);
            bySid.get(sid).push(evt);
          } catch {}
        }
        const botSids = [];
        for (const [sid, list] of bySid.entries()) {
          if (isBotSessionEvents(list)) botSids.push(sid);
        }
        for (let i = 0; i < botSids.length; i += 40) {
          const chunk = botSids.slice(i, i + 40);
          await env.SENARYOX_DB.batch(
            chunk.map((sid) => env.SENARYOX_DB.prepare(`DELETE FROM events WHERE sid = ?`).bind(sid))
          );
        }
        return new Response(JSON.stringify({ ok: true, scope: "bots", deletedSessions: botSids.length }), {
          headers: JSON_HEADERS
        });
      }
      await env.SENARYOX_DB.prepare(`DELETE FROM events`).run();
    } else if (env && env.SENARYOX_KV) {
      for (let i = 0; i < 60; i++) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        await env.SENARYOX_KV.delete(`events:${d}`);
      }
    } else {
      globalThis.__sxMemEvents = [];
    }
    return new Response(JSON.stringify({ ok: true, scope }), { headers: JSON_HEADERS });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "delete_failed" }), {
      status: 500,
      headers: JSON_HEADERS
    });
  }
}
