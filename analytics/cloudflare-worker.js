/**
 * SenaryoX Analytics — Optional Free-Tier Remote Backend (Cloudflare Worker + KV)
 *
 * When you deploy SenaryoX on GitHub Pages / Cloudflare Pages, localStorage only stores events from
 * the current browser. To collect REAL multi-visitor traffic from all of Spain
 * (YouTube Shorts clicks, quiz completions, Gumroad redirects & sales, etc.) into your key-gated dashboard:
 *
 * 1) Create a free Cloudflare account -> Workers & Pages -> Create Worker.
 * 2) Bind a KV namespace named `SENARYOX_KV`.
 * 3) Add a secret env var `ADMIN_KEY_HASH` = your SHA-256 hash from `analytics/auth-config.js`.
 * 4) Paste this code, deploy, and put your Worker URL in `config.js`:
 *      remoteEndpoint: "https://senaryox-analytics.<tu-subdominio>.workers.dev/event"
 *      remoteReadEndpoint: "https://senaryox-analytics.<tu-subdominio>.workers.dev/stats"
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-SenaryoX-Key-Hash"
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    if (url.pathname === "/event" && request.method === "POST") {
      try {
        const evt = await request.json();
        const day = new Date().toISOString().slice(0, 10);
        const key = `events:${day}`;
        const existing = JSON.parse((await env.SENARYOX_KV.get(key)) || "[]");
        existing.push(evt);
        await env.SENARYOX_KV.put(key, JSON.stringify(existing.slice(-5000)), {
          expirationTtl: 60 * 60 * 24 * 120
        });
        return new Response(JSON.stringify({ ok: true }), {
          headers: { ...cors, "Content-Type": "application/json" }
        });
      } catch (e) {
        return new Response(JSON.stringify({ ok: false, error: "bad_payload" }), {
          status: 400, headers: { ...cors, "Content-Type": "application/json" }
        });
      }
    }

    if (url.pathname === "/stats" && request.method === "GET") {
      const providedHash = request.headers.get("X-SenaryoX-Key-Hash") || "";
      if (!env.ADMIN_KEY_HASH || providedHash !== env.ADMIN_KEY_HASH) {
        return new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401, headers: { ...cors, "Content-Type": "application/json" }
        });
      }
      const rawDays = Number(url.searchParams.get("days") || 14);
      const days = Math.max(1, Math.min(Number.isFinite(rawDays) ? rawDays : 14, 60));
      const out = [];
      for (let i = 0; i < days; i++) {
        const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        const chunk = JSON.parse((await env.SENARYOX_KV.get(`events:${d}`)) || "[]");
        out.push(...chunk);
      }
      return new Response(JSON.stringify({ events: out }), {
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    return new Response("SenaryoX Analytics Worker", { headers: cors });
  }
};
