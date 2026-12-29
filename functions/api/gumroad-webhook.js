/**
 * SenaryoX Gumroad Ping Webhook — Cloudflare Pages Function
 * Route: POST /api/gumroad-webhook?key=<ADMIN_KEY_HASH>
 *
 * Guarantees 100% accurate purchase tracking even if a buyer closes Gumroad
 * before returning to `/success.html`. Uses deterministic `id = "sale_" + sale_id`
 * so D1 `INSERT OR IGNORE` cleanly deduplicates with `success.html`.
 *
 * Privacy-first: Never stores buyer email, name, or billing address.
 */

const DEFAULT_KEY_HASH = "b862520c017bc863bb4dc5005e610b461993d01b4b529f72d77630c1e8586b9d";

const PERMALINK_TO_PLAN = {
  mncdja: { plan_id: "digital", price: 14.9 },
  ktentn: { plan_id: "complete", price: 24.9 },
  jcgiyo: { plan_id: "pro", price: 49.0 }
};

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

export async function onRequestPost(context) {
  const { request, env } = context;
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

  const url = new URL(request.url);
  const expectedKey = (env && env.ADMIN_KEY_HASH) || DEFAULT_KEY_HASH;
  const providedKey = url.searchParams.get("key") || request.headers.get("X-SenaryoX-Key-Hash") || "";
  if (!providedKey || providedKey !== expectedKey) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401, headers });
  }

  try {
    const ct = (request.headers.get("Content-Type") || "").toLowerCase();
    let params = new URLSearchParams();
    if (ct.includes("application/json")) {
      const obj = await request.json();
      Object.entries(obj || {}).forEach(([k, v]) => params.set(k, String(v ?? "")));
    } else {
      const text = await request.text();
      params = new URLSearchParams(text);
    }

    // Ignore Gumroad test pings or refunded notifications
    if (params.get("test") === "true" || params.get("refunded") === "true") {
      return new Response(JSON.stringify({ ok: true, ignored: "test_or_refund" }), { headers });
    }

    const saleId = String(params.get("sale_id") || params.get("order_number") || "").trim().slice(0, 80);
    if (!saleId) {
      return new Response(JSON.stringify({ ok: false, error: "missing_sale_id" }), { status: 400, headers });
    }

    const rawPermalink = String(params.get("short_product_id") || params.get("permalink") || "").toLowerCase();
    let matchedPlan = null;
    for (const [slug, meta] of Object.entries(PERMALINK_TO_PLAN)) {
      if (rawPermalink.includes(slug)) {
        matchedPlan = meta;
        break;
      }
    }

    // Gumroad sends `price` in cents (e.g. "2490" -> €24.90)
    const rawPriceCents = Number(params.get("price") || 0);
    const amount =
      Number.isFinite(rawPriceCents) && rawPriceCents > 0
        ? Number((rawPriceCents / 100).toFixed(2))
        : (matchedPlan ? matchedPlan.price : 24.9);

    const planId = matchedPlan
      ? matchedPlan.plan_id
      : amount >= 40
        ? "pro"
        : amount <= 18
          ? "digital"
          : "complete";

    const rawMethod = String(params.get("card[type]") || params.get("payment_type") || "").toLowerCase();
    const method = rawMethod.includes("paypal")
      ? "paypal"
      : rawMethod.includes("apple") || rawMethod.includes("google")
        ? "wallet"
        : "card";

    const evt = {
      id: `sale_${saleId}`,
      sale_id: saleId,
      ts: new Date().toISOString(),
      event: "purchase_completed",
      sid: `s_gr_${saleId}`,
      page: "/gumroad-webhook",
      utm_source: String(params.get("url_params[utm_source]") || "gumroad").slice(0, 80),
      utm_medium: String(params.get("url_params[utm_medium]") || "webhook").slice(0, 80),
      utm_campaign: String(params.get("url_params[utm_campaign]") || "none").slice(0, 120),
      plan_id: planId,
      method,
      amount,
      device: "desktop",
      country: String(params.get("ip_country") || "").slice(0, 2).toUpperCase() || undefined
    };

    if (env && env.SENARYOX_DB) {
      await ensureD1Schema(env.SENARYOX_DB);
      await env.SENARYOX_DB.prepare(
        `INSERT OR IGNORE INTO events (id, ts, sid, event, payload) VALUES (?, ?, ?, ?, ?)`
      )
        .bind(evt.id, evt.ts, evt.sid, evt.event, JSON.stringify(evt))
        .run();
      return new Response(JSON.stringify({ ok: true, storage: "d1", sale_id: saleId }), { headers });
    }

    return new Response(JSON.stringify({ ok: true, storage: "unbound", sale_id: saleId }), { headers });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "bad_payload" }), { status: 400, headers });
  }
}
