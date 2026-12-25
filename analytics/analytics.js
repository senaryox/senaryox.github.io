(() => {
  const AUTH = window.SENARYOX_AUTH;
  const CFG = window.SENARYOX_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let dataMode = "live"; // 'live' | 'sample'
  let remoteEventsCache = null;
  let remoteSyncState = "idle"; // 'idle' | 'syncing' | 'ok' | 'error'

  async function syncRemoteEvents() {
    if (!CFG.analytics.remoteReadEndpoint) {
      remoteSyncState = "idle";
      return;
    }
    remoteSyncState = "syncing";
    try {
      const res = await fetch(`${CFG.analytics.remoteReadEndpoint}?days=14`, {
        headers: { "X-SenaryoX-Key-Hash": AUTH.keyHashSha256 }
      });
      if (!res.ok) {
        remoteSyncState = "error";
        if (dataMode === "live") renderDashboard();
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.events)) {
        remoteEventsCache = data.events;
        remoteSyncState = "ok";
        if (dataMode === "live") renderDashboard();
      }
    } catch {
      remoteSyncState = "error";
      if (dataMode === "live") renderDashboard();
    }
  }

  async function sha256Hex(str) {
    const buf = new TextEncoder().encode(str.trim());
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(AUTH.sessionStorageKey);
      if (!raw) return null;
      const sess = JSON.parse(raw);
      if (sess.hash === AUTH.keyHashSha256 && Date.now() < sess.expiresAt) return sess;
      return null;
    } catch {
      return null;
    }
  }

  function hasValidSession() {
    return !!getSession();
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
    const methods = ["card", "card", "card", "wallet", "wallet", "paypal"];
    const leaks = ["ansiedad", "voluntad", "foco", "limites"];
    const campaigns = [
      { source: "youtube", medium: "shorts", campaign: "es_contrato_medianoche" },
      { source: "youtube", medium: "shorts", campaign: "es_detector_humo" },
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
        const dev = i % 3 === 0 ? "desktop" : "mobile";
        const ts = new Date(baseTs + i * 720000).toISOString();
        events.push({ ts, event: "page_view", sid, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        if (i % 2 === 0) {
          events.push({ ts, event: "illusion_try", sid, test: "bat_ball", answer: "0.10", reaction_s: 4.2, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
          events.push({ ts, event: "chapter_open", sid, chapter_id: 1 + ((i + d) % 8), utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 3 === 0) {
          const lk = leaks[(i + d) % leaks.length];
          events.push({ ts, event: "quiz_complete", sid, primary_leak: lk, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 4 === 0) {
          events.push({ ts, event: "audio_preview_play", sid, mode: "neural_mp3_es", utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 6 === 0) {
          events.push({ ts, event: "chat_sim_try", sid, scenario: 1 + (i % 3), mode: "senaryo", utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 5 === 0) {
          events.push({ ts, event: "checkout_open", sid, plan_id: "complete", amount: 24.9, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 9 === 0) {
          const m = methods[(i + d) % methods.length];
          const amt = i % 27 === 0 ? 49 : i % 4 === 0 ? 14.9 : 24.9;
          events.push({ ts, event: "checkout_redirect", sid, method: m, plan_id: amt === 49 ? "pro" : amt === 14.9 ? "digital" : "complete", amount: amt, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
        if (i % 14 === 0) {
          const m = methods[(i + d) % methods.length];
          const amt = i % 28 === 0 ? 49 : i % 3 === 0 ? 14.9 : 24.9;
          events.push({ ts, event: "purchase_completed", sid, method: m, plan_id: amt === 49 ? "pro" : amt === 14.9 ? "digital" : "complete", amount: amt, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev });
        }
      }
    }
    return events;
  }

  function loadLiveEvents() {
    try {
      const local = JSON.parse(localStorage.getItem(CFG.analytics.storageKey) || "[]");
      let merged = local;
      if (remoteEventsCache && remoteEventsCache.length) {
        const seen = new Set(remoteEventsCache.map((e) => e.id).filter(Boolean));
        merged = remoteEventsCache.concat(local.filter((e) => !e.id || !seen.has(e.id)));
      }
      return merged.slice().sort((a, b) => String(a.ts || "").localeCompare(String(b.ts || "")));
    } catch {
      return [];
    }
  }

  function getActiveEvents() {
    if (dataMode === "sample") return buildSampleEvents();
    return loadLiveEvents();
  }

  const EVENT_LABELS = {
    page_view: "Sayfa ziyareti",
    chapter_open: "Bölüm açma",
    chapter_completed: "Bölüm tamamlama",
    checkout_open: "Ödeme ekranı",
    payment_method_select: "Ödeme yöntemi seçimi",
    checkout_redirect: "Gumroad yönlendirme",
    checkout_upgrade_bump: "Paket yükseltme (Order Bump)",
    purchase_completed: "Satın alma",
    workbook_open: "Çalışma defteri",
    workbook_interaction: "Defter etkileşimi",
    workbook_vault_hit: "Kilitli defter ilgisi",
    script_copy: "Formül kopyalama",
    script_vault_hit: "Kilitli formül ilgisi",
    illusion_try: "10 sn illüzyon testi",
    quiz_start: "45 sn beyin testi başlangıç",
    quiz_complete: "45 sn beyin testi sonuç",
    paywall_cta_click: "Kilitli bölüm satış tıklama",
    sticky_cta_click: "Alt bar satış tıklama",
    exit_modal_open: "Çıkış penceresi gösterimi",
    spread_view: "Açık kitap önizleme",
    chat_sim_try: "Manipülasyon simülatörü",
    loss_calc_interact: "Kayıp maliyet hesaplayıcı",
    audio_preview_play: "Sesli önizleme dinleme",
    quiz_share_png: "Story PNG kart indirme",
    quiz_share_whatsapp: "WhatsApp paylaşım",
    faq_open: "SSS açma",
    cta_click: "Buton tıklama"
  };
  const SOURCE_LABELS = {
    direct: "Doğrudan",
    organic: "Organik",
    youtube: "YouTube",
    shorts: "Shorts",
    in_stream: "In-Stream",
    video_desc: "Açıklama",
    pinned_comment: "Sabit Yorum",
    none: "—"
  };
  const DEVICE_LABELS = { desktop: "Masaüstü", mobile: "Mobil" };
  const PLAN_LABELS = {
    digital: "Dijital",
    complete: "Tam Paket",
    pro: "Pro",
    bizum: "Bizum (eski)",
    card: "Visa / Mastercard",
    wallet: "Apple / Google Pay",
    paypal: "PayPal"
  };
  const trEvent = (e) => EVENT_LABELS[e] || e;
  const trSrc = (s) => SOURCE_LABELS[s] || s;
  const trDev = (d) => DEVICE_LABELS[d] || d || "—";

  function fmtEur(n) {
    return `€${Number(n || 0).toFixed(2).replace(".", ",")}`;
  }

  function csvCell(v) {
    const s = String(v ?? "");
    const needsQuote = s.includes('"') || s.includes(",") || s.includes("\n") || s.includes("\r");
    return needsQuote ? `"${s.replaceAll('"', '""')}"` : s;
  }

  function exportFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function formatEventDetail(e) {
    if (e.amount) {
      const mLabel = PLAN_LABELS[e.method] || PLAN_LABELS[e.plan_id] || e.method || e.plan_id || "";
      return `${fmtEur(e.amount)}${mLabel ? ` (${mLabel})` : ""}`;
    }
    if (e.event === "payment_method_select") {
      return `${PLAN_LABELS[e.method] || e.method || "—"} · ${PLAN_LABELS[e.plan_id] || e.plan_id || ""}`;
    }
    if (e.chapter_id) return `Böl. ${e.chapter_id}`;
    if (e.primary_leak) return `Profil: ${e.primary_leak}`;
    if (e.test) return `${e.test}: ${e.answer || ""}${e.reaction_s ? ` (${e.reaction_s} sn)` : ""}`;
    if (e.event === "loss_calc_interact") return `${e.hours_year || 0} sa/yıl · ${fmtEur(e.euro_year || 0)}`;
    if (e.event === "chat_sim_try") return `Senaryo #${e.scenario || 1} (${e.mode || ""})`;
    if (e.event === "spread_view") return `Sayfa #${e.page_idx || 1}`;
    if (e.event === "faq_open") return `Soru #${e.question_idx || 1}`;
    if (e.event === "audio_preview_play") return "İspanyolca sesli özet (60 sn)";
    if (e.script_id) return `Formül #${e.script_id}`;
    if (e.from && e.to) return `${PLAN_LABELS[e.from] || e.from} → ${PLAN_LABELS[e.to] || e.to}`;
    return e.source || e.module || e.page || "—";
  }

  function countUniqueSessions(list) {
    return new Set(list.map((e) => e.sid).filter(Boolean)).size;
  }

  function renderDashboard() {
    $("#gateScreen").hidden = true;
    const root = $("#dashboardRoot");
    root.hidden = false;

    const sess = getSession();
    const hasRemote = !!(CFG.analytics.remoteEndpoint && CFG.analytics.remoteReadEndpoint);
    const events = getActiveEvents();
    const views = events.filter((e) => e.event === "page_view");
    const uniqueSids = countUniqueSessions(views) || countUniqueSessions(events);
    const chOpens = events.filter((e) => e.event === "chapter_open");
    const checkouts = events.filter((e) => e.event === "checkout_open");
    const redirects = events.filter((e) => e.event === "checkout_redirect");
    const purchases = events.filter((e) => e.event === "purchase_completed");
    const revenue = purchases.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const viewSessions = countUniqueSessions(views);
    const baseSessions = viewSessions || uniqueSids;
    const chSessions = countUniqueSessions(chOpens);
    const coSessions = countUniqueSessions(checkouts);
    const redirSessions = countUniqueSessions(redirects);
    const buySessions = countUniqueSessions(purchases);

    const convRate = baseSessions ? ((buySessions / baseSessions) * 100).toFixed(1) : "0.0";
    const aov = purchases.length ? revenue / purchases.length : 0;

    // Daily buckets (last 14 days, UTC)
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

    // Payment method share (confirmed purchases; fallback to Gumroad redirects if 0 confirmed sales yet)
    const paySource = purchases.length ? purchases : redirects;
    const paySourceIsIntent = !purchases.length && redirects.length > 0;
    const payCount = { card: 0, wallet: 0, paypal: 0, bizum: 0 };
    paySource.forEach((p) => { if (p.method in payCount) payCount[p.method]++; });
    const payTotal = Math.max(1, paySource.length);
    const payRows = [
      ["Visa / Mastercard (Gumroad)", payCount.card, "#d4a353"],
      ["Apple Pay / Google Pay", payCount.wallet, "#22c58b"],
      ["PayPal", payCount.paypal, "#5ea0ff"]
    ];
    if (payCount.bizum > 0) payRows.push(["Bizum (eski kayıt)", payCount.bizum, "#00cfd4"]);

    // YouTube & UTM Attribution
    const campMap = {};
    events.forEach((e) => {
      const k = `${e.utm_source || "direct"} | ${e.utm_medium || "organic"} | ${e.utm_campaign || "none"}`;
      if (!campMap[k]) {
        campMap[k] = {
          src: e.utm_source || "direct",
          med: e.utm_medium || "organic",
          camp: e.utm_campaign || "none",
          views: 0,
          redir: 0,
          buys: 0,
          rev: 0
        };
      }
      if (e.event === "page_view") campMap[k].views++;
      if (e.event === "checkout_redirect") campMap[k].redir++;
      if (e.event === "purchase_completed") {
        campMap[k].buys++;
        campMap[k].rev += Number(e.amount || 0);
      }
    });
    const campRows = Object.values(campMap).sort((a, b) => b.rev - a.rev || b.redir - a.redir || b.views - a.views);

    // CRO Marketing Hooks Summary
    const cnt = (name) => events.filter((e) => e.event === name).length;
    const croMetrics = [
      { label: "10 sn İllüzyon Testi", val: cnt("illusion_try"), sub: "Kanca etkileşimi" },
      { label: "45 sn Beyin Testi", val: cnt("quiz_complete"), sub: `${cnt("quiz_start")} başlangıç` },
      { label: "60 sn Sesli Önizleme", val: cnt("audio_preview_play"), sub: "İspanyolca ses" },
      { label: "Manipülasyon Simülatörü", val: cnt("chat_sim_try"), sub: "Canlı diyalog" },
      { label: "Açık Kitap & Kayıp Hesap", val: cnt("spread_view") + cnt("loss_calc_interact"), sub: `${cnt("spread_view")} sayfa · ${cnt("loss_calc_interact")} hesap` },
      { label: "Viral Paylaşım (Story/WA)", val: cnt("quiz_share_png") + cnt("quiz_share_whatsapp"), sub: `${cnt("quiz_share_png")} PNG · ${cnt("quiz_share_whatsapp")} WA` },
      { label: "Kilitli İçerik Tıklama", val: cnt("paywall_cta_click") + cnt("workbook_vault_hit") + cnt("script_vault_hit"), sub: "Yüksek satın alma niyeti" },
      { label: "Order Bump & Çıkış Penc.", val: cnt("checkout_upgrade_bump"), sub: `${cnt("exit_modal_open")} çıkış penceresi` }
    ];

    // Top chapters
    const chMap = {};
    chOpens.forEach((e) => {
      const id = e.chapter_id || 1;
      chMap[id] = (chMap[id] || 0) + 1;
    });
    const topCh = Object.entries(chMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxCh = Math.max(1, ...topCh.map((x) => x[1]));

    const recent = [...events].reverse().slice(0, 25);
    const liveCount = loadLiveEvents().length;

    const funnelPct = (n) => (baseSessions ? Math.min(100, Math.round((n / baseSessions) * 100)) : 0);

    const modeBannerClass = dataMode === "live" && !hasRemote ? "mode-banner is-local-warn" : "mode-banner";
    const liveBannerHtml = hasRemote
      ? `<strong>CANLI SUNUCU BAĞLI (CLOUDFLARE WORKER):</strong> Tüm İspanya ziyaretçilerinden toplanan gerçek veriler gösteriliyor (${liveCount} olay${remoteSyncState === "error" ? " — son eşitleme hatası, yerel önbellek gösteriliyor" : ""}).`
      : `<strong>YALNIZCA BU TARAYICI (YEREL MOD — SUNUCU BAĞLI DEĞİL):</strong> Şu an sadece bu cihazda açılan test olayları (${liveCount} olay) görünüyor. <code>config.js</code> içindeki <code>remoteEndpoint</code> boş olduğu için İspanya'daki diğer telefon/PC ziyaretçileri henüz buraya düşmüyor; tüm trafiği toplamak için <code>analytics/cloudflare-worker.js</code> dosyasını ücretsiz Cloudflare Workers'a kurun.`;

    root.innerHTML = `
      <header class="topbar">
        <div class="wrap top-inner">
          <div class="top-logo">
            <span class="mark">S</span>
            <span>SENARYO<b>X</b> <small>ANALİTİK</small></span>
          </div>
          <div class="top-actions">
            <span class="status-chip ${hasRemote ? "" : "warn"}">${hasRemote ? "● Canlı sunucu aktif" : "⚠ Yalnızca yerel tarayıcı"}</span>
            <span class="status-chip">${sess && sess.trustedPc ? "✓ Güvenilir PC aktif" : "Geçici oturum (8 sa)"}</span>
            <button class="btn-sec ${dataMode === "live" ? "active" : ""}" id="btnModeLive" type="button">Gerçek veriler (${liveCount})</button>
            <button class="btn-sec ${dataMode === "sample" ? "active" : ""}" id="btnModeSample" type="button">İspanya Simülasyonu</button>
            <button class="btn-sec" id="btnRefresh" type="button">↻ Yenile</button>
            <button class="btn-sec" id="btnExportCsv" type="button">CSV Dışa Aktar</button>
            <button class="btn-sec" id="btnOpenSite" type="button">Siteye git ↗</button>
            <button class="btn-danger" id="btnLock" type="button">Kilitle</button>
          </div>
        </div>
      </header>

      <main class="wrap dash-body">
        <div class="${modeBannerClass}">
          <div>
            ${dataMode === "live"
              ? liveBannerHtml
              : "<strong>SİMÜLASYON MODU (DEMO):</strong> Grafikleri, Gumroad yöntemlerini ve YouTube Shorts hunisini test etmek için İspanya pazarına ait örnek veri seti gösteriliyor."}
          </div>
          <div class="banner-actions">
            <button class="btn-sec" id="btnClearLive" type="button">Yerel verileri sıfırla</button>
          </div>
        </div>

        <section class="kpi-grid">
          <div class="kpi"><span>Toplam ziyaret</span><strong>${views.length}</strong><small>Son 14 gün</small></div>
          <div class="kpi"><span>Tekil oturum</span><strong>${uniqueSids}</strong><small>Web + mobil</small></div>
          <div class="kpi"><span>Gumroad'a geçiş</span><strong>${redirects.length}</strong><small>${redirSessions} tekil alıcı adayı</small></div>
          <div class="kpi"><span>Dönüşüm oranı</span><strong>${convRate}%</strong><small>Oturum → satın alma</small></div>
          <div class="kpi"><span>Gelir (KDV dahil)</span><strong>${fmtEur(revenue)}</strong><small>${purchases.length} onaylı sipariş</small></div>
          <div class="kpi"><span>Ortalama sepet</span><strong>${fmtEur(aov)}</strong><small>${chOpens.length} bölüm okuma</small></div>
        </section>

        <section class="grid-2">
          <div class="card">
            <h2>Günlük trafik (son 14 gün)</h2>
            <p class="card-sub">UTC tarihine göre kaydedilen sayfa ziyaretleri.</p>
            <div class="bar-chart">
              ${dayKeys.map((k) => {
                const v = dayMap[k];
                const h = v > 0 ? Math.max(8, Math.round((v / maxDay) * 100)) : 2;
                const labelDate = `${k.slice(8)}.${k.slice(5, 7)}`;
                return `<div class="bar-col" title="${k}: ${v} ziyaret">
                  <div class="bar-val">${v > 0 ? v : ""}</div>
                  <div class="bar ${v === 0 ? "bar-empty" : ""}" style="height:${h}%"></div>
                  <span>${labelDate}</span>
                </div>`;
              }).join("")}
            </div>
          </div>

          <div class="card">
            <h2>Dönüşüm hunisi (tekil oturum)</h2>
            <p class="card-sub">Tekrarlı tıklamalarla şişmeden gerçek adım bazlı dönüşüm.</p>
            ${[
              ["1. SenaryoX ziyareti", baseSessions, `${views.length} görüntüleme`, baseSessions ? 100 : 0],
              ["2. Bölüm okuma", chSessions, `${chOpens.length} açılış`, funnelPct(chSessions)],
              ["3. Ödeme penceresini açma", coSessions, `${checkouts.length} açılış`, funnelPct(coSessions)],
              ["4. Gumroad ödeme sayfasına geçiş", redirSessions, `${redirects.length} tıklama`, funnelPct(redirSessions)],
              ["5. Onaylanan satış", buySessions, `${purchases.length} sipariş`, funnelPct(buySessions)]
            ].map(([lbl, sessCnt, subTxt, pct]) => `
              <div class="funnel-row">
                <div class="funnel-meta"><span>${lbl}</span><strong>${sessCnt} oturum (${pct}%) · <span style="color:var(--muted);font-weight:500;">${subTxt}</span></strong></div>
                <div class="funnel-track"><div class="funnel-fill" style="width:${pct}%"></div></div>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="card" style="margin-bottom:18px;">
          <h2>Pazarlama Tuzakları ve Etkileşim (CRO)</h2>
          <p class="card-sub">Sitedeki interaktif psikolojik kancaların kullanıcı ilgisi.</p>
          <div class="cro-grid">
            ${croMetrics.map((m) => `
              <div class="cro-item">
                <span>${esc(m.label)}</span>
                <strong>${m.val}</strong>
                <small>${esc(m.sub)}</small>
              </div>
            `).join("")}
          </div>
        </section>

        <section class="grid-eq">
          <div class="card">
            <h2>YouTube Reklamları ve UTM Atıfı</h2>
            <p class="card-sub">Kaynak, format (Shorts / Video) ve kampanyaya göre performans.</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Kaynak</th><th>Ortam</th><th>Kampanya</th><th>Ziyaret</th><th>Gumroad Tık.</th><th>Satış</th><th>Gelir</th></tr></thead>
                <tbody>
                  ${campRows.length ? campRows.map((c) => `
                    <tr>
                      <td><strong>${esc(trSrc(c.src))}</strong></td>
                      <td>${esc(trSrc(c.med))}</td>
                      <td>${esc(c.camp === "none" ? "—" : c.camp)}</td>
                      <td>${c.views}</td>
                      <td>${c.redir}</td>
                      <td>${c.buys}</td>
                      <td><strong>${fmtEur(c.rev)}</strong></td>
                    </tr>
                  `).join("") : `<tr><td colspan="7" style="color:var(--muted);">Henüz UTM'li ziyaret yok. Aşağıdaki oluşturucuyu kullanın.</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <h2>Tercih edilen ödeme yöntemleri (Gumroad / İspanya)</h2>
            <p class="card-sub">${paySourceIsIntent ? "Henüz tamamlanan sipariş yok — Gumroad'a giden ödeme niyeti gösteriliyor." : "Seçilen ödeme yöntemine göre sipariş dağılımı."}</p>
            ${payRows.map(([name, val, col]) => {
              const pct = paySource.length ? Math.round((val / payTotal) * 100) : 0;
              return `
                <div class="funnel-row">
                  <div class="funnel-meta"><span>${name}</span><strong>${val} ${paySourceIsIntent ? "tıklama" : "sipariş"} (${pct}%)</strong></div>
                  <div class="funnel-track"><div class="funnel-fill" style="width:${pct}%;background:${col};"></div></div>
                </div>
              `;
            }).join("")}

            <h2 style="margin-top:24px;">En çok okunan bölümler</h2>
            <p class="card-sub">Okuyucu bağlılığı ve içerik ilgisi.</p>
            ${topCh.length ? topCh.map(([id, cntVal]) => `
              <div class="funnel-row">
                <div class="funnel-meta"><span>Bölüm ${esc(id)}</span><strong>${cntVal}</strong></div>
                <div class="funnel-track"><div class="funnel-fill" style="width:${Math.round((cntVal / maxCh) * 100)}%"></div></div>
              </div>
            `).join("") : `<p style="color:var(--muted);font-size:0.84rem;">Gerçek istatistikleri görmek için ana sitede bölümleri açın.</p>`}
          </div>
        </section>

        <section class="grid-eq">
          <div class="card">
            <h2>UTM Bağlantı Oluşturucu (YouTube Shorts ve Videolar)</h2>
            <p class="card-sub">İspanya reklamlarınız için otomatik takipli bağlantılar oluşturun.</p>
            <div class="utm-grid">
              <div class="utm-field">
                <label for="utmMedium">Format (utm_medium)</label>
                <select id="utmMedium">
                  <option value="shorts">YouTube Shorts</option>
                  <option value="in_stream">Video reklamı (In-Stream)</option>
                  <option value="video_desc">Video açıklaması</option>
                  <option value="pinned_comment">Sabitlenen yorum</option>
                </select>
              </div>
              <div class="utm-field">
                <label for="utmAnchor">Açılış bölümü (hedef)</label>
                <select id="utmAnchor">
                  <option value="#prueba-mente">10 sn İllüzyon (Önerilen)</option>
                  <option value="#diagnostico">45 sn Beyin Testi</option>
                  <option value="#interior">Açık Kitap Önizleme</option>
                  <option value="#precios">Fiyatlar (Sıcak trafik)</option>
                </select>
              </div>
              <div class="utm-field">
                <label for="utmCampaign">Kampanya adı (utm_campaign)</label>
                <input id="utmCampaign" value="es_contrato_medianoche" placeholder="kampanya_adi" />
              </div>
              <div class="utm-field">
                <label for="utmBase">Site adresi</label>
                <input id="utmBase" value="${esc(CFG.siteUrl)}/" placeholder="https://senaryox.pages.dev/" />
              </div>
            </div>
            <div class="utm-out">
              <input id="utmResult" class="out-input" readonly />
              <button class="btn-sec" id="btnCopyUtm" type="button">Kopyala</button>
            </div>
          </div>

          <div class="card">
            <h2>Ana anahtar güvenliği</h2>
            <p class="card-sub">Bu panel, anahtarı GitHub'da göstermeden SHA-256 doğrulaması kullanır.</p>
            <button class="btn-sec" id="btnGenNewKey" type="button">Yeni anahtar ve SHA-256 özeti oluştur</button>
            <div class="sec-box" id="keyRotBox" hidden></div>
          </div>
        </section>

        <section class="card">
          <h2>Son olay kayıtları</h2>
          <p class="card-sub">Kaydedilen son 25 etkileşim (en yeni üstte).</p>
          <div class="table-wrap event-log">
            <table>
              <thead><tr><th>Tarih (UTC)</th><th>Olay</th><th>Kaynak</th><th>Detay</th><th>Cihaz</th></tr></thead>
              <tbody>
                ${recent.length ? recent.map((e) => {
                  const cls = e.event === "purchase_completed"
                    ? "buy"
                    : (e.event === "checkout_open" || e.event === "checkout_redirect" || e.event === "checkout_upgrade_bump")
                      ? "co"
                      : "";
                  return `<tr>
                    <td>${esc((e.ts || "").replace("T", " ").slice(0, 19))}</td>
                    <td><span class="ev-badge ${cls}">${esc(trEvent(e.event))}</span></td>
                    <td>${esc(trSrc(e.utm_source || "direct"))} / ${esc(trSrc(e.utm_medium || "organic"))}</td>
                    <td>${esc(formatEventDetail(e))}</td>
                    <td>${esc(trDev(e.device))}</td>
                  </tr>`;
                }).join("") : `<tr><td colspan="5" style="color:var(--muted);">Henüz gerçek olay yok. Canlı veri üretmek için ana siteyi ziyaret edin.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    `;

    // Bind actions
    $("#btnModeLive").addEventListener("click", () => { dataMode = "live"; renderDashboard(); });
    $("#btnModeSample").addEventListener("click", () => { dataMode = "sample"; renderDashboard(); });
    $("#btnRefresh").addEventListener("click", () => {
      renderDashboard();
      syncRemoteEvents();
    });
    $("#btnOpenSite").addEventListener("click", () => { window.location.href = "../"; });
    $("#btnLock").addEventListener("click", () => {
      localStorage.removeItem(AUTH.sessionStorageKey);
      location.reload();
    });
    $("#btnClearLive").addEventListener("click", () => {
      if (confirm("Bu tarayıcıda saklanan yerel olayları silmek istediğinize emin misiniz?")) {
        localStorage.removeItem(CFG.analytics.storageKey);
        renderDashboard();
      }
    });
    $("#btnExportCsv").addEventListener("click", () => {
      const header = "ts,event,sid,utm_source,utm_medium,utm_campaign,device,chapter_id,plan_id,method,amount,primary_leak\n";
      const rows = events.map((e) =>
        [e.ts, e.event, e.sid, e.utm_source, e.utm_medium, e.utm_campaign, e.device || "", e.chapter_id || "", e.plan_id || "", e.method || "", e.amount || "", e.primary_leak || ""]
          .map(csvCell)
          .join(",")
      );
      exportFile(header + rows.join("\n"), `senaryox-analytics-${dataMode}.csv`, "text/csv;charset=utf-8");
    });

    // UTM builder
    function updateUtm() {
      const rawBase = ($("#utmBase").value || `${CFG.siteUrl}/`).trim().split("#")[0];
      const base = rawBase || `${CFG.siteUrl}/`;
      const sep = base.includes("?") ? "&" : "?";
      const med = $("#utmMedium").value;
      const anchor = $("#utmAnchor")?.value || "#prueba-mente";
      const camp = encodeURIComponent($("#utmCampaign").value.trim() || "es_contrato_medianoche");
      $("#utmResult").value = `${base}${sep}utm_source=youtube&utm_medium=${med}&utm_campaign=${camp}${anchor}`;
    }
    $("#utmMedium").addEventListener("change", updateUtm);
    $("#utmAnchor")?.addEventListener("change", updateUtm);
    $("#utmCampaign").addEventListener("input", updateUtm);
    $("#utmBase").addEventListener("input", updateUtm);
    $("#btnCopyUtm").addEventListener("click", () => {
      navigator.clipboard?.writeText($("#utmResult").value).catch(() => {});
      $("#btnCopyUtm").textContent = "Kopyalandı!";
      setTimeout(() => { $("#btnCopyUtm").textContent = "Kopyala"; }, 1800);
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
        <strong>Yeni özel anahtar (YALNIZCA kendi bilgisayarınızda saklayın):</strong>
        <code>${newKey}</code>
        <strong style="display:block;margin-top:10px;">Yeni SHA-256 özeti (analytics/auth-config.js içine yapıştırın):</strong>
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
