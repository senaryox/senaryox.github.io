(() => {
  const AUTH = window.SENARYOX_AUTH;
  const CFG = window.SENARYOX_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let dataMode = "live"; // 'live' | 'sample'
  let remoteEventsCache = null;

  async function syncRemoteEvents() {
    if (!CFG.analytics.remoteReadEndpoint) return;
    try {
      const res = await fetch(`${CFG.analytics.remoteReadEndpoint}?days=14`, {
        headers: { "X-SenaryoX-Key-Hash": AUTH.keyHashSha256 }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.events)) {
        remoteEventsCache = data.events;
        if (dataMode === "live") renderDashboard();
      }
    } catch {}
  }

  async function sha256Hex(str) {
    const buf = new TextEncoder().encode(str.trim());
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function hasValidSession() {
    try {
      const raw = localStorage.getItem(AUTH.sessionStorageKey);
      if (!raw) return false;
      const sess = JSON.parse(raw);
      return sess.hash === AUTH.keyHashSha256 && Date.now() < sess.expiresAt;
    } catch {
      return false;
    }
  }

  function persistSession(remember) {
    const payload = JSON.stringify({
      hash: AUTH.keyHashSha256,
      verifiedAt: Date.now(),
      expiresAt: Date.now() + (remember ? AUTH.sessionTtlMs : 8 * 60 * 60 * 1000),
      trustedPc: !!remember
    });
    localStorage.setItem(AUTH.sessionStorageKey, payload);
  }

  async function tryAutoKeyFromFragment() {
    const hash = window.location.hash || "";
    const match = hash.match(/autokey=([^&]+)/);
    if (!match) return false;
    const candidate = decodeURIComponent(match[1]);
    // Immediately strip secret from URL bar
    history.replaceState(null, "", window.location.pathname + window.location.search);
    const digest = await sha256Hex(candidate);
    if (digest === AUTH.keyHashSha256) {
      persistSession(true);
      return true;
    }
    return false;
  }

  // ---------- Sample Spain + YouTube Dataset (clearly labeled when toggled) ----------
  function buildSampleEvents() {
    const now = Date.now();
    const days = 14;
    const methods = ["bizum", "bizum", "bizum", "card", "card", "wallet", "paypal"];
    const campaigns = [
      { source: "youtube", medium: "shorts", campaign: "es_detector_humo" },
      { source: "youtube", medium: "shorts", campaign: "es_contrato_medianoche" },
      { source: "youtube", medium: "shorts", campaign: "es_mito_voluntad" },
      { source: "youtube", medium: "in_stream", campaign: "es_libro_completo_v1" },
      { source: "direct", medium: "organic", campaign: "none" }
    ];
    const events = [];
    for (let d = days - 1; d >= 0; d--) {
      const baseTs = now - d * 86400000;
      const visits = 28 + Math.round(Math.sin(d * 0.7) * 10) + (days - d) * 2;
      for (let i = 0; i < visits; i++) {
        const c = campaigns[(i + d) % campaigns.length];
        const sid = `demo_${d}_${i}`;
        const ts = new Date(baseTs + i * 720000).toISOString();
        events.push({ ts, event: "page_view", sid, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: i % 3 === 0 ? "desktop" : "mobile" });
        if (i % 2 === 0) events.push({ ts, event: "chapter_open", sid, chapter_id: 1 + ((i + d) % 12), utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign });
        if (i % 5 === 0) events.push({ ts, event: "checkout_open", sid, plan_id: "complete", amount: 24.9, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign });
        if (i % 14 === 0) {
          const m = methods[(i + d) % methods.length];
          const amt = i % 28 === 0 ? 49 : i % 3 === 0 ? 14.9 : 24.9;
          events.push({ ts, event: "purchase_completed", sid, method: m, plan_id: amt === 49 ? "pro" : amt === 14.9 ? "digital" : "complete", amount: amt, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign });
        }
      }
    }
    return events;
  }

  function loadLiveEvents() {
    try {
      const local = JSON.parse(localStorage.getItem(CFG.analytics.storageKey) || "[]");
      if (remoteEventsCache && remoteEventsCache.length) {
        const seen = new Set(remoteEventsCache.map((e) => e.id).filter(Boolean));
        return remoteEventsCache.concat(local.filter((e) => !e.id || !seen.has(e.id)));
      }
      return local;
    } catch {
      return [];
    }
  }

  function getActiveEvents() {
    if (dataMode === "sample") return buildSampleEvents();
    return loadLiveEvents();
  }

  function fmtEur(n) {
    return `€${Number(n || 0).toFixed(2).replace(".", ",")}`;
  }

  function exportFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function renderDashboard() {
    $("#gateScreen").hidden = true;
    const root = $("#dashboardRoot");
    root.hidden = false;

    const events = getActiveEvents();
    const views = events.filter((e) => e.event === "page_view");
    const uniqueSids = new Set(views.map((e) => e.sid)).size || new Set(events.map((e) => e.sid)).size;
    const chOpens = events.filter((e) => e.event === "chapter_open");
    const checkouts = events.filter((e) => e.event === "checkout_open");
    const purchases = events.filter((e) => e.event === "purchase_completed");
    const revenue = purchases.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const convRate = views.length ? ((purchases.length / views.length) * 100).toFixed(1) : "0.0";
    const aov = purchases.length ? revenue / purchases.length : 0;

    // Daily buckets (last 14 days)
    const dayMap = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const k = d.toISOString().slice(0, 10);
      dayMap[k] = 0;
    }
    views.forEach((v) => {
      const k = (v.ts || "").slice(0, 10);
      if (k in dayMap) dayMap[k]++;
    });
    const dayKeys = Object.keys(dayMap);
    const maxDay = Math.max(1, ...Object.values(dayMap));

    // Payment method share
    const payCount = { bizum: 0, card: 0, wallet: 0, paypal: 0 };
    purchases.forEach((p) => { if (p.method in payCount) payCount[p.method]++; });
    const payTotal = Math.max(1, purchases.length);

    // YouTube & UTM Attribution
    const campMap = {};
    events.forEach((e) => {
      const k = `${e.utm_source || "direct"} | ${e.utm_medium || "organic"} | ${e.utm_campaign || "none"}`;
      if (!campMap[k]) campMap[k] = { src: e.utm_source || "direct", med: e.utm_medium || "organic", camp: e.utm_campaign || "none", views: 0, co: 0, buys: 0, rev: 0 };
      if (e.event === "page_view") campMap[k].views++;
      if (e.event === "checkout_open") campMap[k].co++;
      if (e.event === "purchase_completed") {
        campMap[k].buys++;
        campMap[k].rev += Number(e.amount || 0);
      }
    });
    const campRows = Object.values(campMap).sort((a, b) => b.rev - a.rev || b.views - a.views);

    // Top chapters
    const chMap = {};
    chOpens.forEach((e) => {
      const id = e.chapter_id || 1;
      chMap[id] = (chMap[id] || 0) + 1;
    });
    const topCh = Object.entries(chMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxCh = Math.max(1, ...topCh.map((x) => x[1]));

    const recent = [...events].reverse().slice(0, 20);
    const liveCount = loadLiveEvents().length;

    root.innerHTML = `
      <header class="topbar">
        <div class="wrap top-inner">
          <div class="top-logo">
            <span class="mark">S</span>
            <span>SENARYO<b>X</b> <small>ANALYTICS</small></span>
          </div>
          <div class="top-actions">
            <span class="status-chip">✓ PC de confianza activo (sin clave)</span>
            <button class="btn-sec ${dataMode === "live" ? "active" : ""}" id="btnModeLive" type="button">Datos reales (${liveCount})</button>
            <button class="btn-sec ${dataMode === "sample" ? "active" : ""}" id="btnModeSample" type="button">Simulación España</button>
            <button class="btn-sec" id="btnExportCsv" type="button">Exportar CSV</button>
            <button class="btn-sec" id="btnOpenSite" type="button">Ir al sitio ↗</button>
            <button class="btn-danger" id="btnLock" type="button">Bloquear</button>
          </div>
        </div>
      </header>

      <main class="wrap dash-body">
        <div class="mode-banner">
          <div>
            <strong>${dataMode === "live" ? "MODO DATOS REALES (LOCAL + WEBHOOK):" : "MODO SIMULACIÓN (DEMOSTRACIÓN):"}</strong>
            ${dataMode === "live"
              ? `Mostrando eventos reales capturados en este navegador (${liveCount} eventos). Para capturar tráfico global de todos los visitantes de GitHub Pages, pega tu endpoint de Cloudflare Worker o Supabase en <code>config.js</code>.`
              : "Mostrando un conjunto de muestra realista del mercado español y campañas de YouTube Shorts para validar gráficos y embudos."}
          </div>
          <button class="btn-sec" id="btnClearLive" type="button">Reiniciar datos reales</button>
        </div>

        <section class="kpi-grid">
          <div class="kpi"><span>Visitas totales</span><strong>${views.length}</strong><small>Últimos 14 días</small></div>
          <div class="kpi"><span>Sesiones únicas</span><strong>${uniqueSids}</strong><small>Web + móvil</small></div>
          <div class="kpi"><span>Conversión</span><strong>${convRate}%</strong><small>Visita → compra</small></div>
          <div class="kpi"><span>Ingresos (IVA incl.)</span><strong>${fmtEur(revenue)}</strong><small>${purchases.length} pedidos</small></div>
          <div class="kpi"><span>Ticket medio</span><strong>${fmtEur(aov)}</strong><small>Mercado España</small></div>
          <div class="kpi"><span>Lecturas de capítulo</span><strong>${chOpens.length}</strong><small>Interés real</small></div>
        </section>

        <section class="grid-2">
          <div class="card">
            <h2>Tráfico diario (últimos 14 días)</h2>
            <p class="card-sub">Visitas registradas por fecha UTC.</p>
            <div class="bar-chart">
              ${dayKeys.map((k) => {
                const v = dayMap[k];
                const h = Math.max(3, Math.round((v / maxDay) * 100));
                return `<div class="bar-col" title="${k}: ${v} visitas"><div class="bar" style="height:${h}%"></div><span>${k.slice(8)}</span></div>`;
              }).join("")}
            </div>
          </div>

          <div class="card">
            <h2>Embudo de conversión</h2>
            <p class="card-sub">Desde la visita hasta el pago confirmado.</p>
            ${[
              ["1. Visita a SenaryoX", views.length, 100],
              ["2. Lectura de capítulo", chOpens.length, views.length ? Math.min(100, Math.round((chOpens.length / views.length) * 100)) : 0],
              ["3. Apertura de checkout", checkouts.length, views.length ? Math.min(100, Math.round((checkouts.length / views.length) * 100)) : 0],
              ["4. Compra completada", purchases.length, views.length ? Math.min(100, Math.round((purchases.length / views.length) * 100)) : 0]
            ].map(([lbl, val, pct]) => `
              <div class="funnel-row">
                <div class="funnel-meta"><span>${lbl}</span><strong>${val} (${pct}%)</strong></div>
                <div class="funnel-track"><div class="funnel-fill" style="width:${pct}%"></div></div>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="grid-eq">
          <div class="card">
            <h2>Atribución YouTube Ads y UTM</h2>
            <p class="card-sub">Rendimiento por fuente, formato (Shorts / Video) y campaña.</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Fuente</th><th>Medio</th><th>Campaña</th><th>Visitas</th><th>Ventas</th><th>Ingresos</th></tr></thead>
                <tbody>
                  ${campRows.length ? campRows.map((c) => `
                    <tr>
                      <td><strong>${esc(c.src)}</strong></td>
                      <td>${esc(c.med)}</td>
                      <td>${esc(c.camp)}</td>
                      <td>${c.views}</td>
                      <td>${c.buys}</td>
                      <td><strong>${fmtEur(c.rev)}</strong></td>
                    </tr>
                  `).join("") : `<tr><td colspan="6" style="color:var(--muted);">Aún no hay visitas con UTM. Usa el generador de abajo.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <h2>Métodos de pago preferidos (España)</h2>
            <p class="card-sub">Desglose de pedidos por pasarela seleccionada.</p>
            ${[
              ["Bizum", payCount.bizum, "#00cfd4"],
              ["Visa / Mastercard", payCount.card, "#d4a353"],
              ["Apple Pay / Google Pay", payCount.wallet, "#22c58b"],
              ["PayPal", payCount.paypal, "#5ea0ff"]
            ].map(([name, val, col]) => {
              const pct = Math.round((val / payTotal) * 100);
              return `
                <div class="funnel-row">
                  <div class="funnel-meta"><span>${name}</span><strong>${val} pedidos (${pct}%)</strong></div>
                  <div class="funnel-track"><div class="funnel-fill" style="width:${pct}%;background:${col};"></div></div>
                </div>
              `;
            }).join("")}

            <h2 style="margin-top:24px;">Capítulos más leídos</h2>
            <p class="card-sub">Retención e interés editorial.</p>
            ${topCh.length ? topCh.map(([id, cnt]) => `
              <div class="funnel-row">
                <div class="funnel-meta"><span>Capítulo ${esc(id)}</span><strong>${cnt}</strong></div>
                <div class="funnel-track"><div class="funnel-fill" style="width:${Math.round((cnt / maxCh) * 100)}%"></div></div>
              </div>
            `).join("") : `<p style="color:var(--muted);font-size:0.84rem;">Abre capítulos en el sitio principal para ver estadísticas reales.</p>`}
          </div>
        </section>

        <section class="grid-eq">
          <div class="card">
            <h2>Generador de enlaces UTM (YouTube Shorts y Videos)</h2>
            <p class="card-sub">Crea enlaces con seguimiento automático para tus anuncios en España.</p>
            <div class="utm-grid">
              <select id="utmMedium">
                <option value="shorts">shorts (YouTube Shorts)</option>
                <option value="in_stream">in_stream (Anuncio vídeo)</option>
                <option value="video_desc">video_desc (Descripción)</option>
                <option value="pinned_comment">pinned_comment (Comentario fijado)</option>
              </select>
              <input id="utmCampaign" value="es_detector_humo" placeholder="nombre_campana" />
              <input id="utmBase" value="${esc(CFG.siteUrl)}/" placeholder="https://senaryox.github.io/" />
            </div>
            <div class="utm-out">
              <input id="utmResult" class="out-input" readonly />
              <button class="btn-sec" id="btnCopyUtm" type="button">Copiar</button>
            </div>
          </div>

          <div class="card">
            <h2>Seguridad de clave maestra</h2>
            <p class="card-sub">Este panel usa verificación SHA-256 sin exponer la clave en GitHub.</p>
            <button class="btn-sec" id="btnGenNewKey" type="button">Generar nueva clave y hash SHA-256</button>
            <div class="sec-box" id="keyRotBox" hidden></div>
          </div>
        </section>

        <section class="card">
          <h2>Registro de eventos recientes</h2>
          <p class="card-sub">Últimas 20 interacciones registradas.</p>
          <div class="table-wrap event-log">
            <table>
              <thead><tr><th>Fecha</th><th>Evento</th><th>Fuente</th><th>Detalle</th><th>Dispositivo</th></tr></thead>
              <tbody>
                ${recent.length ? recent.map((e) => {
                  const cls = e.event === "purchase_completed" ? "buy" : e.event === "checkout_open" ? "co" : "";
                  const detail = e.amount ? `${fmtEur(e.amount)} (${e.method || e.plan_id || ""})` : e.chapter_id ? `Cap. ${e.chapter_id}` : e.module || e.page || "—";
                  return `<tr>
                    <td>${esc((e.ts || "").replace("T", " ").slice(0, 19))}</td>
                    <td><span class="ev-badge ${cls}">${esc(e.event)}</span></td>
                    <td>${esc(e.utm_source || "direct")} / ${esc(e.utm_medium || "organic")}</td>
                    <td>${esc(detail)}</td>
                    <td>${esc(e.device || "—")}</td>
                  </tr>`;
                }).join("") : `<tr><td colspan="5" style="color:var(--muted);">No hay eventos reales todavía. Visita el sitio principal para generar datos en vivo.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    `;

    // Bind actions
    $("#btnModeLive").addEventListener("click", () => { dataMode = "live"; renderDashboard(); });
    $("#btnModeSample").addEventListener("click", () => { dataMode = "sample"; renderDashboard(); });
    $("#btnOpenSite").addEventListener("click", () => { window.location.href = "../"; });
    $("#btnLock").addEventListener("click", () => {
      localStorage.removeItem(AUTH.sessionStorageKey);
      location.reload();
    });
    $("#btnClearLive").addEventListener("click", () => {
      if (confirm("¿Seguro que deseas borrar los eventos reales almacenados en este navegador?")) {
        localStorage.removeItem(CFG.analytics.storageKey);
        renderDashboard();
      }
    });
    $("#btnExportCsv").addEventListener("click", () => {
      const header = "ts,event,sid,utm_source,utm_medium,utm_campaign,chapter_id,plan_id,method,amount\n";
      const rows = events.map((e) =>
        [e.ts, e.event, e.sid, e.utm_source, e.utm_medium, e.utm_campaign, e.chapter_id || "", e.plan_id || "", e.method || "", e.amount || ""].join(",")
      );
      exportFile(header + rows.join("\n"), `senaryox-analytics-${dataMode}.csv`, "text/csv;charset=utf-8");
    });

    // UTM builder
    function updateUtm() {
      const base = ($("#utmBase").value || `${CFG.siteUrl}/`).trim();
      const sep = base.includes("?") ? "&" : "?";
      const med = $("#utmMedium").value;
      const camp = encodeURIComponent($("#utmCampaign").value.trim() || "es_launch");
      $("#utmResult").value = `${base}${sep}utm_source=youtube&utm_medium=${med}&utm_campaign=${camp}#precios`;
    }
    $("#utmMedium").addEventListener("change", updateUtm);
    $("#utmCampaign").addEventListener("input", updateUtm);
    $("#utmBase").addEventListener("input", updateUtm);
    $("#btnCopyUtm").addEventListener("click", () => {
      navigator.clipboard?.writeText($("#utmResult").value).catch(() => {});
      $("#btnCopyUtm").textContent = "¡Copiado!";
      setTimeout(() => { $("#btnCopyUtm").textContent = "Copiar"; }, 1800);
    });
    updateUtm();

    // Key rotation helper
    $("#btnGenNewKey").addEventListener("click", async () => {
      const arr = new Uint8Array(12);
      crypto.getRandomValues(arr);
      const hex = Array.from(arr).map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");
      const newKey = `SX-${hex.slice(0, 8)}-${hex.slice(8, 16)}-${hex.slice(16, 24)}`;
      const newHash = await sha256Hex(newKey);
      const box = $("#keyRotBox");
      box.hidden = false;
      box.innerHTML = `
        <strong>Nueva clave privada (guárdala SOLO en tu PC):</strong>
        <code>${newKey}</code>
        <strong style="display:block;margin-top:10px;">Nuevo hash SHA-256 (pegar en analytics/auth-config.js):</strong>
        <code>${newHash}</code>
      `;
    });
  }

  async function boot() {
    const autoUnlocked = await tryAutoKeyFromFragment();
    if (autoUnlocked || hasValidSession()) {
      renderDashboard();
      syncRemoteEvents();
      return;
    }
    $("#unlockForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = $("#keyInput").value;
      const digest = await sha256Hex(val);
      if (digest === AUTH.keyHashSha256) {
        persistSession($("#rememberPc").checked);
        renderDashboard();
        syncRemoteEvents();
      } else {
        $("#gateError").hidden = false;
      }
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
