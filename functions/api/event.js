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
 * Filters explicit crawlers/bots and normalizes drifted client clocks to server UTC time.
 */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const JSON_HEADERS = {
  ...CORS,
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

const BOT_UA_RE =
  /bot\b|crawler|spider|headless|lighthouse|pagespeed|adsbot|google-inspectiontool|mediapartners|facebookexternalhit|facebot|slurp|bingpreview|bytespider|ahrefs|semrush|petalbot|yandex|baiduspider|duckduckbot|applebot|gptbot|claudebot|oai-searchbot|twitterbot|linkedinbot|telegrambot|discordbot|slackbot|puppeteer|playwright|selenium|phantomjs|curl\/|wget\/|python-urllib|python-requests|go-http-client|^whatsapp\//i;

const DATACENTER_ASN_RE =
  /amazon|aws|hetzner|digitalocean|google llc|google cloud|microsoft corporation|ovh|linode|akamai connected cloud|oracle corporation|alibaba|huawei cloud|vultr|contabo|scaleway|leaseweb|choopa|m247|datacamp|cloudflare|fastly/i;

function isExplicitBotUA(ua) {
  const s = String(ua || "").trim();
  if (!s) return true;
  return BOT_UA_RE.test(s);
}

function parseUserAgent(ua) {
  const s = String(ua || "");
  let os = "Bilinmiyor";
  if (/iPhone/i.test(s)) os = "iPhone";
  else if (/iPad/i.test(s)) os = "iPad";
  else if (/Android/i.test(s)) os = "Android";
  else if (/Windows/i.test(s)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(s)) os = "Mac";
  else if (/CrOS/i.test(s)) os = "ChromeOS";
  else if (/Linux/i.test(s)) os = "Linux";

  let browser = "Tarayıcı";
  if (/Instagram/i.test(s)) browser = "Instagram";
  else if (/FBAN|FBAV/i.test(s)) browser = "Facebook";
  else if (/Bytedance|TikTok|musical_ly/i.test(s)) browser = "TikTok";
  else if (/WhatsApp/i.test(s)) browser = "WhatsApp";
  else if (/YouTube|com\.google\.ios\.youtube/i.test(s)) browser = "YouTube";
  else if (/Telegram/i.test(s)) browser = "Telegram";
  else if (/GSA\//i.test(s)) browser = "Google App";
  else if (/SamsungBrowser/i.test(s)) browser = "Samsung";
  else if (/Edg\/|EdgiOS|EdgA/i.test(s)) browser = "Edge";
  else if (/OPR\/|OPiOS|Opera/i.test(s)) browser = "Opera";
  else if (/DuckDuckGo/i.test(s)) browser = "DuckDuckGo";
  else if (/CriOS|Chrome\//i.test(s)) browser = "Chrome";
  else if (/FxiOS|Firefox\//i.test(s)) browser = "Firefox";
  else if (/Safari\//i.test(s)) browser = "Safari";
  else if ((os === "iPhone" || os === "iPad") && /AppleWebKit/i.test(s)) browser = "In-App (iOS)";

  return { os, browser };
}

function normalizeTimestamp(rawTs, serverNowMs, offsetMs) {
  if (typeof rawTs === "string" && /^\d{4}-\d{2}-\d{2}T/.test(rawTs)) {
    const parsed = Date.parse(rawTs);
    // Trust client timestamp only if within ±15s of server UTC (prevents skewed clocks breaking live radar & incremental sync)
    if (Number.isFinite(parsed) && Math.abs(parsed - serverNowMs) <= 15000) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date(serverNowMs + offsetMs).toISOString();
}

function sanitizeEvent(raw, meta, serverNowMs, idx) {
  if (!raw || typeof raw !== "object") return null;
  const eventName = String(raw.event || "").slice(0, 64).trim();
  if (!eventName) return null;

  const clean = {};
  const allowedKeys = [
    "id", "ts", "event", "sid", "page", "hash", "referrer", "screen", "lang",
    "utm_source", "utm_medium", "utm_campaign", "device",
    "section", "section_label", "depth", "engaged_s", "max_scroll_pct", "last_section", "active_section", "scroll_pct",
    "chapter_id", "chapter_title", "unlocked",
    "plan_id", "method", "amount", "from", "to", "sale_id",
    "primary_leak", "test", "answer", "reaction_s",
    "scenario", "mode", "hours_year", "euro_year",
    "page_idx", "question_idx", "script_id", "source", "module", "tab", "label",
    "is_admin"
  ];

  for (const k of allowedKeys) {
    if (raw[k] !== undefined && raw[k] !== null && raw[k] !== "") {
      const val = raw[k];
      if (typeof val === "number") {
        if (Number.isFinite(val)) clean[k] = val;
      } else if (typeof val === "boolean") {
        clean[k] = val;
      } else {
        clean[k] = String(val).slice(0, 160);
      }
    }
  }

  clean.id = clean.id || `e_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  clean.ts = normalizeTimestamp(clean.ts, serverNowMs, idx);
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
  if (meta.asnOrg) clean.asn_org = meta.asnOrg;

  // Flag datacenter / bot-like batches (real checkout/purchase events are never downgraded)
  const isConversionEvent =
    eventName === "purchase_completed" || eventName === "checkout_redirect" || eventName === "checkout_open";
  if ((meta.isDatacenter || meta.isBatchFlood) && !isConversionEvent) {
    clean.is_bot = true;
  }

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
    const ua = request.headers.get("User-Agent") || "";
    if (isExplicitBotUA(ua)) {
      return new Response(JSON.stringify({ ok: true, ignored: "bot_ua", saved: 0 }), {
        headers: JSON_HEADERS
      });
    }

    const rawText = await request.text();
    if (!rawText || rawText.length > 65536) {
      return new Response(JSON.stringify({ ok: false, error: "bad_size" }), {
        status: 400,
        headers: JSON_HEADERS
      });
    }

    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed.batch) ? parsed.batch : [parsed];

    // Detect impossible headless zero-scroll section floods inside a single batch
    const zeroScrollSections = new Set(
      list
        .filter((it) => it && it.event === "section_view" && !Number(it.scroll_pct || 0))
        .map((it) => it.section)
        .filter(Boolean)
    );
    const isBatchFlood = zeroScrollSections.size >= 5;

    const cf = request.cf || {};
    const uaInfo = parseUserAgent(ua);
    const asnOrg = String(cf.asOrganization || "").slice(0, 80);
    const isDatacenter = Boolean(asnOrg && DATACENTER_ASN_RE.test(asnOrg));

    const meta = {
      country: cf.country || "",
      city: cf.city || "",
      region: cf.region || "",
      os: uaInfo.os,
      browser: uaInfo.browser,
      asnOrg,
      isDatacenter,
      isBatchFlood
    };

    const serverNowMs = Date.now();
    const items = list
      .slice(0, 30)
      .map((item, idx) => sanitizeEvent(item, meta, serverNowMs, idx))
      .filter(Boolean);

    if (!items.length) {
      return new Response(JSON.stringify({ ok: false, error: "empty_events" }), {
        status: 400,
        headers: JSON_HEADERS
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
        headers: JSON_HEADERS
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
        headers: JSON_HEADERS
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
      { headers: JSON_HEADERS }
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "bad_payload" }), {
      status: 400,
      headers: JSON_HEADERS
    });
  }
}
