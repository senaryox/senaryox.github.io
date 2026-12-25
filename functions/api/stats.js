/**
 * SenaryoX Real-Time Analytics Read API — Cloudflare Pages Function
 * Route: GET /api/stats (?days=14 or ?since=ISO_TIMESTAMP)
 *        DELETE /api/stats (authenticated clear)
 */

const DEFAULT_KEY_HASH = "b862520c017bc863bb4dc5005e610b461993d01b4b529f72d77630c1e8586b9d";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-SenaryoX-Key-Hash"
};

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

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!isAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  }

  const url = new URL(request.url);
  const since = url.searchParams.get("since") || "";
  const rawDays = Number(url.searchParams.get("days") || 14);
  const days = Math.max(1, Math.min(Number.isFinite(rawDays) ? rawDays : 14, 60));

  try {
    // 1. Primary: Cloudflare D1
    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      let rows = [];
      if (since && /^\d{4}-\d{2}-\d{2}T/.test(since)) {
        const res = await env.SENARYOX_DB.prepare(
          `SELECT payload FROM events WHERE ts > ? ORDER BY ts ASC LIMIT 500`
        )
          .bind(since)
          .all();
        rows = res.results || [];
      } else {
        const cutoff = new Date(Date.now() - days * 86400000).toISOString();
        const res = await env.SENARYOX_DB.prepare(
          `SELECT payload FROM events WHERE ts >= ? ORDER BY ts DESC LIMIT 4000`
        )
          .bind(cutoff)
          .all();
        rows = (res.results || []).reverse();
      }

      const events = [];
      for (const r of rows) {
        try {
          events.push(JSON.parse(r.payload));
        } catch {}
      }

      return new Response(
        JSON.stringify({
          ok: true,
          storage: "d1",
          serverTime: new Date().toISOString(),
          events
        }),
        {
          headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
        }
      );
    }

    // 2. Fallback: Cloudflare KV
    if (env && env.SENARYOX_KV) {
      const out = [];
      const loopDays = since ? 2 : days;
      for (let i = loopDays - 1; i >= 0; i--) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        const chunk = JSON.parse((await env.SENARYOX_KV.get(`events:${d}`)) || "[]");
        for (const e of chunk) {
          if (!since || (e.ts && e.ts > since)) out.push(e);
        }
      }
      return new Response(
        JSON.stringify({
          ok: true,
          storage: "kv",
          serverTime: new Date().toISOString(),
          events: out.slice(-4000)
        }),
        {
          headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
        }
      );
    }

    // 3. Unbound fallback
    const mem = Array.isArray(globalThis.__sxMemEvents) ? globalThis.__sxMemEvents : [];
    const filtered = since ? mem.filter((e) => e.ts && e.ts > since) : mem;
    return new Response(
      JSON.stringify({
        ok: true,
        storage: "memory_only",
        serverTime: new Date().toISOString(),
        events: filtered
      }),
      {
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: "storage_error", detail: String(err && err.message ? err.message : err) }),
      {
        status: 500,
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
      }
    );
  }
}

export async function onRequestDelete(context) {
  const { request, env } = context;
  if (!isAuthorized(request, env)) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: { ...CORS, "Content-Type": "application/json" }
    });
  }

  try {
    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      await env.SENARYOX_DB.prepare(`DELETE FROM events`).run();
    } else if (env && env.SENARYOX_KV) {
      for (let i = 0; i < 30; i++) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        await env.SENARYOX_KV.delete(`events:${d}`);
      }
    } else {
      globalThis.__sxMemEvents = [];
    }
    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "delete_failed" }), {
      status: 500,
      headers: { ...CORS, "Content-Type": "application/json" }
    });
  }
}
