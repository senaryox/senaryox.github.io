/**
 * SenaryoX Real-Time Analytics Ingestion — Cloudflare Pages Function
 * Route: POST /api/event
 *
 * Storage priority:
 *  1) Cloudflare D1 binding `SENARYOX_DB` (Free tier: 100,000 writes/day, 5M reads/day, atomic SQL)
 *  2) Cloudflare KV binding `SENARYOX_KV` (Fallback if KV is bound instead of D1)
 *  3) Ephemeral in-isolate memory buffer (Temporary until D1/KV is bound in Cloudflare Pages Settings)
 *
 * Privacy-first (RGPD / EU compliant): Never stores raw IP addresses or emails.
 * Enriches events with aggregate geo (country/city) from Cloudflare `request.cf` and OS/browser from UA.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function parseUserAgent(ua) {
  const s = String(ua || "");
  let os = "Bilinmiyor";
  if (/iPhone/i.test(s)) os = "iPhone";
  else if (/iPad/i.test(s)) os = "iPad";
  else if (/Android/i.test(s)) os = "Android";
  else if (/Windows/i.test(s)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(s)) os = "Mac";
  else if (/Linux/i.test(s)) os = "Linux";

  let browser = "Tarayıcı";
  if (/Instagram/i.test(s)) browser = "Instagram";
  else if (/FBAN|FBAV/i.test(s)) browser = "Facebook";
  else if (/Bytedance|TikTok/i.test(s)) browser = "TikTok";
  else if (/WhatsApp/i.test(s)) browser = "WhatsApp";
  else if (/Edg\//i.test(s)) browser = "Edge";
  else if (/CriOS|Chrome\//i.test(s)) browser = "Chrome";
  else if (/FxiOS|Firefox\//i.test(s)) browser = "Firefox";
  else if (/Safari\//i.test(s)) browser = "Safari";

  return { os, browser };
}

function sanitizeEvent(raw, meta) {
  if (!raw || typeof raw !== "object") return null;
  const eventName = String(raw.event || "").slice(0, 64).trim();
  if (!eventName) return null;

  const clean = {};
  const allowedKeys = [
    "id", "ts", "event", "sid", "page", "hash", "referrer", "screen", "lang",
    "utm_source", "utm_medium", "utm_campaign", "device",
    "section", "section_label", "depth", "engaged_s", "max_scroll_pct", "last_section", "active_section", "scroll_pct",
    "chapter_id", "chapter_title", "unlocked",
    "plan_id", "method", "amount", "from", "to",
    "primary_leak", "test", "answer", "reaction_s",
    "scenario", "mode", "hours_year", "euro_year",
    "page_idx", "question_idx", "script_id", "source", "module", "tab", "label"
  ];

  for (const k of allowedKeys) {
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== "") {
      const val = raw[k];
      if (typeof val === "number" || typeof val === "boolean") {
        clean[k] = val;
      } else {
        clean[k] = String(val).slice(0, 160);
      }
    }
  }

  clean.id = clean.id || `e_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  clean.ts = clean.ts && /^\d{4}-\d{2}-\d{2}T/.test(clean.ts) ? clean.ts : new Date().toISOString();
  clean.sid = clean.sid || "s_unknown";
  clean.event = eventName;
  clean.utm_source = clean.utm_source || "direct";
  clean.utm_medium = clean.utm_medium || "organic";
  clean.utm_campaign = clean.utm_campaign || "none";
  clean.device = clean.device || (meta.os === "iPhone" || meta.os === "Android" ? "mobile" : "desktop");

  if (meta.country) clean.country = meta.country;
  if (meta.city) clean.city = meta.city;
  if (meta.region) clean.region = meta.region;
  if (meta.os) clean.os = meta.os;
  if (meta.browser) clean.browser = meta.browser;

  return clean;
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

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > 65536) {
      return new Response(JSON.stringify({ ok: false, error: "bad_size" }), {
        status: 400,
        headers: { ...CORS, "Content-Type": "application/json" }
      });
    }

    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed.batch) ? parsed.batch : [parsed];

    const cf = request.cf || {};
    const uaInfo = parseUserAgent(request.headers.get("User-Agent"));
    const meta = {
      country: cf.country || "",
      city: cf.city || "",
      region: cf.region || "",
      os: uaInfo.os,
      browser: uaInfo.browser
    };

    const items = list
      .slice(0, 30)
      .map((item) => sanitizeEvent(item, meta))
      .filter(Boolean);

    if (!items.length) {
      return new Response(JSON.stringify({ ok: false, error: "empty_events" }), {
        status: 400,
        headers: { ...CORS, "Content-Type": "application/json" }
      });
    }

    // 1. Primary: Cloudflare D1 (100,000 writes/day free, zero race conditions)
    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      const stmts = items.map((evt) =>
        env.SENARYOX_DB.prepare(
          `INSERT OR IGNORE INTO events (id, ts, sid, event, payload) VALUES (?, ?, ?, ?, ?)`
        ).bind(evt.id, evt.ts, evt.sid, evt.event, JSON.stringify(evt))
      );
      await env.SENARYOX_DB.batch(stmts);

      // Opportunistic retention cleanup (keep 90 days)
      if (Math.random() < 0.01) {
        const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
        await env.SENARYOX_DB.prepare(`DELETE FROM events WHERE ts < ?`).bind(cutoff).run();
      }

      return new Response(JSON.stringify({ ok: true, storage: "d1", saved: items.length }), {
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
      });
    }

    // 2. Fallback: Cloudflare KV
    if (env && env.SENARYOX_KV) {
      const day = new Date().toISOString().slice(0, 10);
      const key = `events:${day}`;
      const existing = JSON.parse((await env.SENARYOX_KV.get(key)) || "[]");
      existing.push(...items);
      await env.SENARYOX_KV.put(key, JSON.stringify(existing.slice(-5000)), {
        expirationTtl: 60 * 60 * 24 * 120
      });

      return new Response(JSON.stringify({ ok: true, storage: "kv", saved: items.length }), {
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
      });
    }

    // 3. Unbound fallback: ephemeral in-memory buffer (not shared across regions)
    if (!Array.isArray(globalThis.__sxMemEvents)) globalThis.__sxMemEvents = [];
    globalThis.__sxMemEvents.push(...items);
    if (globalThis.__sxMemEvents.length > 800) {
      globalThis.__sxMemEvents.splice(0, globalThis.__sxMemEvents.length - 800);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        storage: "memory_only",
        saved: items.length,
        warning: "Bind Cloudflare D1 database as SENARYOX_DB for permanent global real-time tracking."
      }),
      {
        headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" }
      }
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "bad_payload" }), {
      status: 400,
      headers: { ...CORS, "Content-Type": "application/json" }
    });
  }
}
