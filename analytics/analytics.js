(() => {
  const AUTH = window.SENARYOX_AUTH;
  const CFG = window.SENARYOX_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let dataMode = "live"; // 'live' | 'sample'
  let rangeDays = 14; // 1 (Bugün) | 7 | 14 | 30
  let hideBots = true;
  let hideAdmin = false;
  let livePollingOn = true;
  let soundAlertsOn = false;
  let pollTimer = null;
  let selectedSid = null;
  let utmDraft = { medium: "shorts", anchor: "#prueba-mente", campaign: "es_contrato_medianoche", base: `${CFG.siteUrl}/` };

  let remoteEventsCache = [];
  let remoteStorage = "unknown"; // 'd1' | 'kv' | 'memory_only' | 'offline' | 'unknown'
  let remoteTotalInRange = 0;
  let remoteTruncated = false;
  let lastRowId = 0;
  let lastSyncTs = "";
  let lastServerTime = "";
  let serverOffsetMs = 0;
  let knownSessionIds = new Set();
  let knownHotIds = new Set();
  let initialRemoteLoaded = false;
  let lastOnlineSig = "";
  let lastRenderWallMs = 0;
  let generatedKeyHtml = "";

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

  const SECTION_ORDER = [
    "prueba-mente",
    "espejo",
    "audio-extracto",
    "diagnostico",
    "interior",
    "contenido",
    "transformacion",
    "lector",
    "cuaderno",
    "formulas",
    "fuentes",
    "calculadora",
    "precios",
    "faq",
    "final-cta"
  ];

  function serverNowMs() {
    return Date.now() + serverOffsetMs;
  }

  function toLocalDayKey(msOrIso) {
    const d = typeof msOrIso === "number" ? new Date(msOrIso) : new Date(msOrIso || 0);
    if (!Number.isFinite(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getLocalRangeStartMs(days) {
    const now = new Date(serverNowMs());
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1), 0, 0, 0, 0);
    return start.getTime();
  }

  function isEditingUtmControl() {
    const id = document.activeElement && document.activeElement.id;
    return id === "utmCampaign" || id === "utmBase" || id === "utmMedium" || id === "utmAnchor";
  }

  function eventSortPriority(name) {
    if (name === "page_view") return 0;
    if (name === "page_exit") return 2;
    return 1;
  }

  function sortEventsChrono(list) {
    return list.slice().sort((a, b) => {
      const cmp = String(a.ts || "").localeCompare(String(b.ts || ""));
      if (cmp !== 0) return cmp;
      return eventSortPriority(a.event) - eventSortPriority(b.event);
    });
  }

  // ---------- Pleasant Chime (Web Audio, zero external files) ----------
  function playChime(type = "visit") {
    if (!soundAlertsOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const notes = type === "hot" ? [587.33, 880, 1174.66] : [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + idx * 0.1;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.3);
      });
      setTimeout(() => ctx.close().catch(() => {}), 800);
    } catch {}
  }

  // ---------- Remote Real-Time Sync (Full + Lossless RowID Incremental) ----------
  async function syncRemoteEvents(incremental = false) {
    if (!CFG.analytics.remoteReadEndpoint) {
      remoteStorage = "offline";
      return;
    }
    try {
      const sep = CFG.analytics.remoteReadEndpoint.includes("?") ? "&" : "?";
      let query = `${sep}days=${encodeURIComponent(String(Math.max(14, rangeDays)))}`;
      if (incremental) {
        if (remoteStorage === "d1" && lastRowId > 0) {
          query = `${sep}after_rowid=${encodeURIComponent(String(lastRowId))}`;
        } else if (lastSyncTs) {
          query = `${sep}since=${encodeURIComponent(lastSyncTs)}`;
        }
      }
      const res = await fetch(`${CFG.analytics.remoteReadEndpoint}${query}`, {
        headers: { "X-SenaryoX-Key-Hash": AUTH.keyHashSha256 }
      });
      if (!res.ok) {
        remoteStorage = "offline";
        if (dataMode === "live") renderDashboard();
        return;
      }
      const data = await res.json();
      remoteStorage = data.storage || "d1";
      if (data.serverTime) {
        lastServerTime = data.serverTime;
        const srvMs = Date.parse(data.serverTime);
        if (Number.isFinite(srvMs)) {
          serverOffsetMs = srvMs - Date.now();
        }
      } else {
        lastServerTime = new Date().toISOString();
      }
      if (typeof data.lastRowId === "number" && data.lastRowId >= 0) {
        lastRowId = Math.max(lastRowId, data.lastRowId);
      }

      if (Array.isArray(data.events)) {
        let changed = false;
        let hasNewVisitor = false;
        let hasHotAction = false;

        if (!incremental) {
          remoteEventsCache = data.events;
          remoteTotalInRange = Number(data.totalInRange || data.events.length);
          remoteTruncated = Boolean(data.truncated);
          changed = true;
          if (!initialRemoteLoaded) {
            initialRemoteLoaded = true;
            data.events.forEach((e) => {
              if (e.sid) knownSessionIds.add(e.sid);
              if (e.id && (e.event === "checkout_redirect" || e.event === "purchase_completed")) knownHotIds.add(e.id);
            });
          }
        } else if (data.events.length) {
          const seen = new Set(remoteEventsCache.map((e) => e.id).filter(Boolean));
          for (const e of data.events) {
            if (e.id && seen.has(e.id)) continue;
            if (e.id) seen.add(e.id);
            remoteEventsCache.push(e);
            changed = true;
            if (e.sid && !knownSessionIds.has(e.sid)) {
              knownSessionIds.add(e.sid);
              if (!e.is_bot) hasNewVisitor = true;
            }
            if ((e.event === "checkout_redirect" || e.event === "purchase_completed") && e.id && !knownHotIds.has(e.id)) {
              knownHotIds.add(e.id);
              hasHotAction = true;
            }
          }
          if (remoteEventsCache.length > 12500) {
            remoteEventsCache.splice(0, remoteEventsCache.length - 12500);
          }
        }

        if (remoteEventsCache.length) {
          const sortedTmp = sortEventsChrono(remoteEventsCache);
          lastSyncTs = sortedTmp[sortedTmp.length - 1].ts || lastSyncTs;
        }
        if (hasHotAction) playChime("hot");
        else if (hasNewVisitor) playChime("visit");

        if (dataMode === "live") {
          const currentOnlineSig = computeLiveOnlineSig();
          const onlineChanged = currentOnlineSig !== lastOnlineSig;
          const staleClockRefresh = lastOnlineSig.length > 0 && Date.now() - lastRenderWallMs >= 12000;
          if ((changed || !incremental || onlineChanged || staleClockRefresh) && (!incremental || !isEditingUtmControl())) {
            renderDashboard();
          } else {
            const tsEl = $("#lastSyncClock");
            if (tsEl) tsEl.textContent = fmtClock(lastServerTime || new Date().toISOString());
          }
        }
      }
    } catch {
      remoteStorage = "offline";
      if (!incremental && dataMode === "live") renderDashboard();
    }
  }

  function computeLiveOnlineSig() {
    const raw = loadLiveEvents();
    const allSessions = buildVisitorSessions(raw);
    const vis = allSessions.filter((s) => (!hideBots || !s.isBot) && (!hideAdmin || !s.isAdmin));
    return vis
      .filter((s) => s.isOnline)
      .map((s) => s.sid)
      .sort()
      .join(",");
  }

  function startLivePolling() {
    stopLivePolling();
    const interval = Math.max(2500, Number(CFG.analytics.livePollMs) || 4000);
    pollTimer = setInterval(() => {
      if (!livePollingOn || document.hidden || dataMode !== "live") return;
      const canIncremental = initialRemoteLoaded && ((remoteStorage === "d1" && lastRowId > 0) || !!lastSyncTs);
      syncRemoteEvents(canIncremental);
    }, interval);
  }

  function stopLivePolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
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
    history.replaceState(null, "", window.location.pathname + window.location.search);
    const digest = await sha256Hex(candidate);
    if (digest === AUTH.keyHashSha256) {
      persistSession(true);
      return true;
    }
    return false;
  }

  // ---------- Sample Spain + YouTube Live Dataset (for Demo toggle) ----------
  function buildSampleEvents() {
    const now = serverNowMs();
    const days = Math.max(14, rangeDays);
    const methods = ["card", "card", "card", "wallet", "wallet", "paypal"];
    const leaks = ["alarm", "discipline", "boundaries", "energy"];
    const cities = [
      { country: "ES", city: "Madrid" },
      { country: "ES", city: "Barcelona" },
      { country: "ES", city: "Valencia" },
      { country: "ES", city: "Sevilla" },
      { country: "ES", city: "Bilbao" },
      { country: "ES", city: "Málaga" }
    ];
    const campaigns = [
      { source: "youtube", medium: "shorts", campaign: "es_contrato_medianoche" },
      { source: "youtube", medium: "shorts", campaign: "es_detector_humo" },
      { source: "youtube", medium: "shorts", campaign: "es_mito_voluntad" },
      { source: "youtube", medium: "in_stream", campaign: "es_libro_completo_v1" },
      { source: "direct", medium: "organic", campaign: "none" }
    ];
    const events = [];

    for (let d = days - 1; d >= 0; d--) {
      const dayRef = new Date(now - d * 86400000);
      const dayStart = new Date(dayRef.getFullYear(), dayRef.getMonth(), dayRef.getDate(), 0, 5, 0, 0).getTime();
      const maxTimeForDay = d === 0 ? now - 180000 : dayStart + 23.5 * 3600000;
      const spanMs = Math.max(60000, maxTimeForDay - dayStart);
      const visits = 20 + Math.round(Math.sin(d * 0.7) * 6) + Math.min(20, (days - d));
      for (let i = 0; i < visits; i++) {
        const c = campaigns[(i + d) % campaigns.length];
        const loc = cities[(i + d) % cities.length];
        const sid = `demo_${d}_${i}`;
        const dev = i % 3 === 0 ? "desktop" : "mobile";
        const os = dev === "desktop" ? (i % 2 === 0 ? "Windows" : "Mac") : (i % 2 === 0 ? "iPhone" : "Android");
        const browser = os === "iPhone" ? "Safari" : "Chrome";
        const t0 = dayStart + Math.floor((i / Math.max(1, visits)) * spanMs);
        if (t0 > now - 160000) continue;
        const base = { sid, utm_source: c.source, utm_medium: c.medium, utm_campaign: c.campaign, device: dev, os, browser, country: loc.country, city: loc.city };
        events.push({ ...base, ts: new Date(t0).toISOString(), event: "page_view", referrer: c.source === "youtube" ? "youtube.com" : "direct" });
        events.push({ ...base, ts: new Date(t0 + 9000).toISOString(), event: "section_view", section: "prueba-mente", section_label: "10 sn İllüzyon Testi", scroll_pct: 14 });
        let lastEngaged = 18;
        let maxSc = 18;
        let lastSec = "prueba-mente";
        if (i % 2 === 0) {
          events.push({ ...base, ts: new Date(t0 + 18000).toISOString(), event: "illusion_try", test: "bat_ball", answer: "0.10", reaction_s: 4.2 });
          events.push({ ...base, ts: new Date(t0 + 35000).toISOString(), event: "section_view", section: "interior", section_label: "Açık Kitap Önizleme", scroll_pct: 38 });
          events.push({ ...base, ts: new Date(t0 + 48000).toISOString(), event: "scroll_depth", depth: 50, section: "lector" });
          events.push({ ...base, ts: new Date(t0 + 55000).toISOString(), event: "chapter_open", chapter_id: 1 + ((i + d) % 8) });
          lastEngaged = 64;
          maxSc = 54;
          lastSec = "lector";
        }
        if (i % 3 === 0) {
          const lk = leaks[(i + d) % leaks.length];
          events.push({ ...base, ts: new Date(t0 + 28000).toISOString(), event: "section_view", section: "diagnostico", section_label: "45 sn Beyin Testi", scroll_pct: 28 });
          events.push({ ...base, ts: new Date(t0 + 62000).toISOString(), event: "quiz_complete", primary_leak: lk });
          lastEngaged = Math.max(lastEngaged, 72);
        }
        if (i % 4 === 0) {
          events.push({ ...base, ts: new Date(t0 + 25000).toISOString(), event: "audio_preview_play", mode: "neural_mp3_es" });
        }
        if (i % 5 === 0) {
          events.push({ ...base, ts: new Date(t0 + 82000).toISOString(), event: "section_view", section: "precios", section_label: "Fiyatlar ve Paketler", scroll_pct: 84 });
          events.push({ ...base, ts: new Date(t0 + 90000).toISOString(), event: "checkout_open", plan_id: "complete", amount: 24.9 });
          lastEngaged = 96;
          maxSc = 84;
          lastSec = "precios";
        }
        if (i % 9 === 0) {
          const m = methods[(i + d) % methods.length];
          const amt = i % 27 === 0 ? 49 : i % 4 === 0 ? 14.9 : 24.9;
          events.push({ ...base, ts: new Date(t0 + 104000).toISOString(), event: "checkout_redirect", method: m, plan_id: amt === 49 ? "pro" : amt === 14.9 ? "digital" : "complete", amount: amt });
          lastEngaged = 112;
        }
        if (i % 14 === 0) {
          const m = methods[(i + d) % methods.length];
          const amt = i % 28 === 0 ? 49 : i % 3 === 0 ? 14.9 : 24.9;
          events.push({ ...base, ts: new Date(t0 + 145000).toISOString(), event: "purchase_completed", method: m, plan_id: amt === 49 ? "pro" : amt === 14.9 ? "digital" : "complete", amount: amt });
          lastEngaged = 148;
        }
        events.push({ ...base, ts: new Date(t0 + lastEngaged * 1000).toISOString(), event: "page_exit", engaged_s: lastEngaged, max_scroll_pct: maxSc, last_section: lastSec });
      }
    }

    // Add 2 simulated LIVE RIGHT NOW visitors so user can see Live Radar in action in demo mode
    const liveA = { sid: "demo_live_madrid", utm_source: "youtube", utm_medium: "shorts", utm_campaign: "es_contrato_medianoche", device: "mobile", os: "iPhone", browser: "Safari", country: "ES", city: "Madrid" };
    events.push(
      { ...liveA, ts: new Date(now - 68000).toISOString(), event: "page_view", referrer: "youtube.com", hash: "#prueba-mente" },
      { ...liveA, ts: new Date(now - 59000).toISOString(), event: "section_view", section: "prueba-mente", section_label: "10 sn İllüzyon Testi", scroll_pct: 16 },
      { ...liveA, ts: new Date(now - 50000).toISOString(), event: "illusion_try", test: "bat_ball", answer: "0.10", reaction_s: 3.8 },
      { ...liveA, ts: new Date(now - 34000).toISOString(), event: "audio_preview_play", mode: "neural_mp3_es" },
      { ...liveA, ts: new Date(now - 18000).toISOString(), event: "section_view", section: "precios", section_label: "Fiyatlar ve Paketler", scroll_pct: 82 },
      { ...liveA, ts: new Date(now - 7000).toISOString(), event: "checkout_open", plan_id: "complete", amount: 24.9 }
    );

    const liveB = { sid: "demo_live_bcn", utm_source: "youtube", utm_medium: "shorts", utm_campaign: "es_detector_humo", device: "mobile", os: "Android", browser: "Chrome", country: "ES", city: "Barcelona" };
    events.push(
      { ...liveB, ts: new Date(now - 42000).toISOString(), event: "page_view", referrer: "youtube.com", hash: "#diagnostico" },
      { ...liveB, ts: new Date(now - 30000).toISOString(), event: "section_view", section: "diagnostico", section_label: "45 sn Beyin Testi", scroll_pct: 31 },
      { ...liveB, ts: new Date(now - 12000).toISOString(), event: "quiz_complete", primary_leak: "alarm" }
    );

    return sortEventsChrono(events);
  }

  /**
   * Single source of truth:
   * - When Cloudflare D1 or KV is connected, ONLY show remote DB events (never mix localhost/stale localStorage!)
   * - Fall back to localStorage ONLY when remote server is offline/unreachable.
   */
  function loadLiveEvents() {
    try {
      if (remoteStorage === "d1" || remoteStorage === "kv") {
        return sortEventsChrono(remoteEventsCache || []);
      }
      const local = JSON.parse(localStorage.getItem(CFG.analytics.storageKey) || "[]");
      if (remoteStorage === "memory_only" && remoteEventsCache && remoteEventsCache.length) {
        const seen = new Set(remoteEventsCache.map((e) => e.id).filter(Boolean));
        return sortEventsChrono(remoteEventsCache.concat(local.filter((e) => !e.id || !seen.has(e.id))));
      }
      return sortEventsChrono(local);
    } catch {
      return [];
    }
  }

  function getActiveEvents() {
    if (dataMode === "sample") return buildSampleEvents();
    return loadLiveEvents();
  }

  const EVENT_LABELS = {
    page_view: "Sayfaya girdi",
    section_view: "Bölüme baktı",
    scroll_depth: "Sayfa kaydırma",
    active_ping: "Sitede aktif",
    page_exit: "Sayfadan ayrıldı",
    chapter_open: "Bölüm açtı",
    chapter_completed: "Bölüm tamamladı",
    checkout_open: "Ödeme ekranını açtı",
    payment_method_select: "Ödeme yöntemi seçti",
    checkout_redirect: "Gumroad'a geçti",
    checkout_upgrade_bump: "Paket yükseltti (Order Bump)",
    purchase_completed: "Satın aldı",
    workbook_open: "Çalışma defteri sekmesi",
    workbook_interaction: "Defter etkileşimi",
    workbook_vault_hit: "Kilitli deftere tıkladı",
    script_copy: "Formül kopyaladı",
    script_vault_hit: "Kilitli formüle tıkladı",
    illusion_try: "10 sn illüzyon testi",
    quiz_start: "45 sn beyin testine başladı",
    quiz_complete: "45 sn beyin testini bitirdi",
    paywall_cta_click: "Kilitli bölüm satış tıklama",
    sticky_cta_click: "Alt bar satış tıklama",
    exit_modal_open: "Çıkış penceresi gördü",
    spread_view: "Açık kitap önizleme",
    chat_sim_try: "Manipülasyon simülatörü",
    loss_calc_interact: "Kayıp maliyet hesaplayıcı",
    audio_preview_play: "60 sn sesi başlattı",
    audio_preview_complete: "60 sn sesi sonuna kadar dinledi",
    quiz_share_png: "Story PNG kart indirdi",
    quiz_share_whatsapp: "WhatsApp paylaşım tıkladı",
    faq_open: "SSS sorusu açtı",
    cta_click: "Buton / link tıkladı"
  };

  const SECTION_LABELS = {
    hero: "Üst Giriş (Hero)",
    "prueba-mente": "10 sn İllüzyon Testi",
    espejo: "23:40 Ağrı Aynası",
    "audio-extracto": "60 sn Sesli Önizleme",
    diagnostico: "45 sn Beyin Testi",
    interior: "Açık Kitap Önizleme",
    contenido: "30 Bölüm İçindekiler",
    transformacion: "30 Günlük Dönüşüm",
    lector: "Kitap Okuyucu",
    cuaderno: "30 Günlük Çalışma Defteri",
    formulas: "20 Anti-Manipülasyon Formülü",
    fuentes: "148 Bilimsel Kaynak",
    calculadora: "Kayıp Maliyet & Bonuslar",
    precios: "Fiyatlar ve Paketler",
    faq: "Sıkça Sorulan Sorular",
    "final-cta": "Kapanış Satış Bölümü"
  };

  const SOURCE_LABELS = {
    direct: "Doğrudan",
    organic: "Organik",
    referral: "Yönlendirme",
    cpc: "Reklam (CPC)",
    share: "Paylaşım",
    webhook: "Gumroad Webhook",
    gumroad: "Gumroad",
    youtube: "YouTube",
    shorts: "Shorts",
    in_stream: "In-Stream",
    video_desc: "Açıklama",
    pinned_comment: "Sabit Yorum",
    instagram: "Instagram",
    tiktok: "TikTok",
    whatsapp: "WhatsApp",
    google: "Google",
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
  const LEAK_LABELS = {
    alarm: "Hiperaktif Alarm (Anksiyete)",
    discipline: "Gece Yarısı Sözleşmesi (İrade)",
    boundaries: "Geçirgen Sınırlar",
    energy: "Bilişsel Yorgunluk / Enerji",
    ansiedad: "Anksiyete / Alarm",
    voluntad: "İrade / Alışkanlık",
    foco: "Odak / Enerji",
    limites: "Sınırlar"
  };
  const MODULE_LABELS = {
    tracker: "30 Günlük Tracker",
    tracker_day8plus: "Tracker (8–30. Gün Kilitli)",
    smoke_diary: "Duman Dedektörü Günlüğü",
    boundaries: "Sınırlar Matrisi",
    env: "+20/−20 sn Çevre Denetimi",
    env_audit: "+20/−20 sn Çevre Denetimi",
    contract: "Kişisel Sözleşme",
    personal_contract: "Kişisel Sözleşme",
    habit: "Alışkanlık Kartı",
    habit_card: "Alışkanlık Kartı",
    diagnostics: "8 Sistem Teşhisi",
    cheat_sheet: "30 Bölüm Özet Kartı"
  };

  const trEvent = (e) => EVENT_LABELS[e] || e;
  const trSrc = (s) => SOURCE_LABELS[s] || s;
  const trDev = (d) => DEVICE_LABELS[d] || d || "—";
  const trSec = (id, fallback) => SECTION_LABELS[id] || fallback || id || "Üst Giriş (Hero)";

  function countryFlag(code) {
    const c = String(code || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) return "🌐";
    return String.fromCodePoint(...[...c].map((ch) => 127397 + ch.charCodeAt(0)));
  }

  function fmtEur(n) {
    return `€${Number(n || 0).toFixed(2).replace(".", ",")}`;
  }

  function fmtClock(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {
      return String(iso).slice(11, 19);
    }
  }

  function fmtRelative(iso) {
    if (!iso) return "—";
    const diff = Math.max(0, Math.round((serverNowMs() - new Date(iso).getTime()) / 1000));
    if (diff < 8) return "şimdi";
    if (diff < 60) return `${diff} sn önce`;
    if (diff < 3600) return `${Math.floor(diff / 60)} dk önce`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} sa önce`;
    return `${Math.floor(diff / 86400)} gün önce`;
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    if (s < 60) return `${s} sn`;
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m < 60) return `${m} dk ${r} sn`;
    const h = Math.floor(m / 60);
    return `${h} sa ${m % 60} dk`;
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
    if (e.event === "page_view") {
      const bits = [];
      if (e.referrer && e.referrer !== "direct") bits.push(`Ref: ${e.referrer}`);
      if (e.hash) bits.push(e.hash);
      if (e.screen) bits.push(e.screen);
      return bits.join(" · ") || "Ana sayfa";
    }
    if (e.event === "section_view") {
      return `${trSec(e.section, e.section_label)}${e.scroll_pct ? ` (%${e.scroll_pct})` : ""}`;
    }
    if (e.event === "scroll_depth") {
      return `Sayfanın %${e.depth || 0}'ine indi (${trSec(e.section, e.section_label)})`;
    }
    if (e.event === "active_ping") {
      return `${trSec(e.active_section, e.section_label)} · %${e.scroll_pct || 0} · ${fmtDuration(e.engaged_s)}`;
    }
    if (e.event === "page_exit") {
      return `Toplam ${fmtDuration(e.engaged_s)} · maks %${e.max_scroll_pct || 0} · son: ${trSec(e.last_section, e.section_label)}`;
    }
    if (e.amount) {
      const parts = [];
      if (e.plan_id) parts.push(PLAN_LABELS[e.plan_id] || e.plan_id);
      parts.push(fmtEur(e.amount));
      if (e.method) parts.push(PLAN_LABELS[e.method] || e.method);
      return parts.join(" · ");
    }
    if (e.event === "payment_method_select") {
      return `${PLAN_LABELS[e.method] || e.method || "—"} · ${PLAN_LABELS[e.plan_id] || e.plan_id || ""}`;
    }
    if (e.chapter_id) return `Bölüm ${e.chapter_id}${e.chapter_title ? ` — ${e.chapter_title}` : ""}`;
    if (e.primary_leak) return `Profil: ${LEAK_LABELS[e.primary_leak] || e.primary_leak}`;
    if (e.test) return `${e.test === "bat_ball" ? "Sopa & Top" : "2-4-6 Dizisi"}: ${e.answer || ""}${e.reaction_s ? ` (${e.reaction_s} sn)` : ""}`;
    if (e.event === "loss_calc_interact") return `${e.hours_year || 0} sa/yıl · ${fmtEur(e.euro_year || 0)}`;
    if (e.event === "chat_sim_try") return `Senaryo #${e.scenario || 1} (${e.mode === "senaryo" ? "SenaryoX" : e.mode === "weak" ? "Alışılmış tepki" : e.mode || ""})`;
    if (e.event === "spread_view") return `Sayfa #${e.page_idx || 1}`;
    if (e.event === "faq_open") return `Soru #${e.question_idx || 1}`;
    if (e.event === "audio_preview_play") return "60 sn İspanyolca ses";
    if (e.event === "audio_preview_complete") return "Tamamını dinledi!";
    if (e.event === "workbook_open") return e.label || MODULE_LABELS[e.tab] || e.tab || "Defter";
    if (e.event === "workbook_vault_hit" || e.event === "workbook_interaction") return MODULE_LABELS[e.module] || e.module || "Defter";
    if (e.event === "cta_click") return e.label ? `${e.label} (${e.source || ""})` : (e.source || "Buton");
    if (e.script_id) return `Formül #${e.script_id}`;
    if (e.from && e.to) return `${PLAN_LABELS[e.from] || e.from} → ${PLAN_LABELS[e.to] || e.to}`;
    return e.source || MODULE_LABELS[e.module] || e.module || e.page || "—";
  }

  function countUniqueSessions(list) {
    return new Set(list.map((e) => e.sid).filter(Boolean)).size;
  }

  /**
   * Computes true engaged duration for a session by segmenting multi-visit tabs
   * (splitting on `page_view` or >5 min inactivity gaps) so an open background tab
   * never inflates a 65-second visit into 2,200 minutes.
   */
  function computeEngagedDurationSec(sortedEvents) {
    if (!sortedEvents.length) return 0;
    const segments = [];
    let cur = [];
    let prevMs = 0;

    for (const e of sortedEvents) {
      const ms = Date.parse(e.ts || "");
      const validMs = Number.isFinite(ms) ? ms : prevMs;
      const isNewSegment =
        cur.length > 0 &&
        (e.event === "page_view" || (prevMs && validMs - prevMs > 5 * 60 * 1000));
      if (isNewSegment) {
        segments.push(cur);
        cur = [];
      }
      cur.push({ evt: e, ms: validMs });
      if (validMs) prevMs = validMs;
    }
    if (cur.length) segments.push(cur);

    let totalSec = 0;
    for (const seg of segments) {
      let maxEng = 0;
      for (const item of seg) {
        const eng = Number(item.evt.engaged_s || 0);
        if (eng > maxEng) maxEng = eng;
      }
      if (maxEng > 0) {
        totalSec += maxEng;
      } else if (seg.length >= 2 && seg[0].ms && seg[seg.length - 1].ms) {
        const span = Math.max(0, Math.round((seg[seg.length - 1].ms - seg[0].ms) / 1000));
        totalSec += Math.min(span, 300);
      }
    }
    return totalSec;
  }

  function classifyBotSession(s) {
    const zeroScrollSecs = new Set(
      s.events
        .filter((e) => e.event === "section_view" && !Number(e.scroll_pct || 0))
        .map((e) => e.section)
        .filter(Boolean)
    );
    if (zeroScrollSecs.size >= 5) return true;

    const hasRealInteraction = s.events.some((e) => HUMAN_INTERACTIONS.has(e.event));
    if (hasRealInteraction) return false;

    if (s.events.some((e) => e.is_bot === true)) return true;

    const locKey = `${s.country || ""}|${s.city || ""}`;
    if (DATACENTER_CITIES.has(locKey)) return true;

    const pv = s.events.find((e) => e.event === "page_view") || {};
    if (
      s.os === "Linux" &&
      pv.lang === "en-US" &&
      (pv.screen === "1600x1200" || pv.screen === "1024x1024" || pv.screen === "1920x1080" || pv.screen === "800x600")
    ) {
      return true;
    }
    return false;
  }

  function buildVisitorSessions(events) {
    const sortedAll = sortEventsChrono(events);
    const map = new Map();
    const nowMs = serverNowMs();

    for (const e of sortedAll) {
      const sid = e.sid || "s_unknown";
      if (!map.has(sid)) {
        map.set(sid, {
          sid,
          firstTs: e.ts,
          lastTs: e.ts,
          country: e.country || "",
          city: e.city || "",
          os: e.os || "",
          browser: e.browser || "",
          device: e.device || "desktop",
          src: e.utm_source || "direct",
          med: e.utm_medium || "organic",
          camp: e.utm_campaign || "none",
          currentSection: "Üst Giriş (Hero)",
          maxScroll: 0,
          exited: false,
          isAdmin: false,
          isBot: false,
          bought: false,
          redirected: false,
          openedCheckout: false,
          didQuiz: false,
          readChapter: false,
          events: []
        });
      }
      const s = map.get(sid);
      s.events.push(e);
      if (e.ts && (!s.firstTs || e.ts < s.firstTs)) s.firstTs = e.ts;
      if (e.ts && (!s.lastTs || e.ts >= s.lastTs)) s.lastTs = e.ts;
      if (e.country && !s.country) s.country = e.country;
      if (e.city && !s.city) s.city = e.city;
      if (e.os && !s.os) s.os = e.os;
      if (e.browser && !s.browser) s.browser = e.browser;
      if (e.device) s.device = e.device;
      if (e.utm_source && e.utm_source !== "direct") s.src = e.utm_source;
      if (e.utm_medium && e.utm_medium !== "organic") s.med = e.utm_medium;
      if (e.utm_campaign && e.utm_campaign !== "none") s.camp = e.utm_campaign;
      if (e.is_admin) s.isAdmin = true;

      if (e.event === "page_view") {
        const hashKey = String(e.hash || "").replace(/^#/, "");
        s.currentSection = hashKey && SECTION_LABELS[hashKey] ? SECTION_LABELS[hashKey] : "Üst Giriş (Hero)";
      } else if (e.section || e.active_section || e.last_section) {
        s.currentSection = trSec(e.active_section || e.section || e.last_section, e.section_label);
      }
      const sc = Number(e.max_scroll_pct || e.scroll_pct || e.depth || 0);
      if (sc > s.maxScroll) s.maxScroll = sc;

      if (e.event === "page_exit") s.exited = true;
      else s.exited = false;

      if (e.event === "purchase_completed") s.bought = true;
      if (e.event === "checkout_redirect") s.redirected = true;
      if (e.event === "checkout_open") s.openedCheckout = true;
      if (e.event === "quiz_complete" || e.event === "illusion_try") s.didQuiz = true;
      if (e.event === "chapter_open" || e.event === "spread_view") s.readChapter = true;
    }

    const sessions = Array.from(map.values()).map((s) => {
      const lastMs = Date.parse(s.lastTs || "") || 0;
      const ageSec = Math.max(0, Math.round((nowMs - lastMs) / 1000));
      s.durationS = computeEngagedDurationSec(s.events);
      s.isOnline = !s.exited && ageSec <= 95;
      s.ageSec = ageSec;
      s.isBot = classifyBotSession(s);
      return s;
    });

    sessions.sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return String(b.lastTs || "").localeCompare(String(a.lastTs || ""));
    });
    return sessions;
  }

  function renderDashboard() {
    $("#gateScreen").hidden = true;
    const root = $("#dashboardRoot");
    root.hidden = false;
    lastRenderWallMs = Date.now();

    // Preserve inner scroll positions across 4s real-time refreshes
    const prevScrolls = {
      vList: root.querySelector(".visitor-list")?.scrollTop || 0,
      jTime: root.querySelector(".journey-timeline")?.scrollTop || 0,
      eLog: root.querySelector(".event-log")?.scrollTop || 0
    };

    const sess = getSession();
    const rawEventsAll = getActiveEvents();
    const rangeStartMs = getLocalRangeStartMs(rangeDays);
    const rangeEvents = rawEventsAll.filter((e) => {
      const ms = Date.parse(e.ts || "");
      return Number.isFinite(ms) && ms >= rangeStartMs;
    });

    const allSessionsInRange = buildVisitorSessions(rangeEvents);
    const botSessionCount = allSessionsInRange.filter((s) => s.isBot).length;
    const adminSessionCount = allSessionsInRange.filter((s) => !s.isBot && s.isAdmin).length;

    const sessions = allSessionsInRange.filter((s) => {
      if (hideBots && s.isBot) return false;
      if (hideAdmin && s.isAdmin) return false;
      return true;
    });
    const allowedSids = new Set(sessions.map((s) => s.sid));
    const events = rangeEvents.filter((e) => allowedSids.has(e.sid || "s_unknown"));

    const liveVisitors = sessions.filter((s) => s.isOnline);
    lastOnlineSig = liveVisitors.map((s) => s.sid).sort().join(",");
    const recentSessions = sessions.slice(0, 40);

    if (!selectedSid || !sessions.some((s) => s.sid === selectedSid)) {
      selectedSid = recentSessions.length ? recentSessions[0].sid : null;
    }
    const activeVisitor = sessions.find((s) => s.sid === selectedSid) || null;

    // Session map for canonical attribution lookup
    const sessionBySid = new Map(sessions.map((s) => [s.sid, s]));

    const views = events.filter((e) => e.event === "page_view");
    const totalSessions = sessions.length;
    const viewSessions = countUniqueSessions(views);
    const baseSessions = Math.max(viewSessions, totalSessions);

    const chOpens = events.filter((e) => e.event === "chapter_open");
    const checkouts = events.filter((e) => e.event === "checkout_open");
    const redirects = events.filter((e) => e.event === "checkout_redirect");
    const purchases = events.filter((e) => e.event === "purchase_completed");
    const revenue = purchases.reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const chSessions = countUniqueSessions(chOpens);
    const coSessions = countUniqueSessions(checkouts);
    const redirSessions = countUniqueSessions(redirects);
    const buySessions = countUniqueSessions(purchases);

    const convRate = baseSessions ? Math.min(100, (buySessions / baseSessions) * 100).toFixed(1) : "0.0";
    const aov = purchases.length ? revenue / purchases.length : 0;

    // Traffic chart (Hourly for "Bugün", Local Calendar Days for 7/14/30 days)
    const isHourlyChart = rangeDays === 1;
    const chartBuckets = [];
    if (isHourlyChart) {
      const hourCounts = new Array(24).fill(0);
      views.forEach((v) => {
        const d = new Date(v.ts || 0);
        if (Number.isFinite(d.getTime())) hourCounts[d.getHours()]++;
      });
      for (let h = 0; h < 24; h++) {
        const hh = String(h).padStart(2, "0");
        chartBuckets.push({ title: `${hh}:00 – ${hh}:59`, label: h % 2 === 0 ? hh : "", val: hourCounts[h] });
      }
    } else {
      const dayMap = {};
      const nowLocal = new Date(serverNowMs());
      for (let i = rangeDays - 1; i >= 0; i--) {
        const d = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate() - i);
        const k = toLocalDayKey(d.getTime());
        dayMap[k] = 0;
      }
      views.forEach((v) => {
        const k = toLocalDayKey(v.ts);
        if (k in dayMap) dayMap[k]++;
      });
      const keys = Object.keys(dayMap);
      keys.forEach((k, idx) => {
        const showLbl = rangeDays <= 14 || idx % 3 === 0 || idx === keys.length - 1;
        chartBuckets.push({
          title: `${k}: ${dayMap[k]} ziyaret`,
          label: showLbl ? `${k.slice(8)}.${k.slice(5, 7)}` : "",
          val: dayMap[k]
        });
      });
    }
    const maxBar = Math.max(1, ...chartBuckets.map((b) => b.val));

    // Section Attention Heatmap (ALL sections in real page scroll order, never truncated at 8!)
    const secSessionsMap = {};
    events
      .filter((e) => e.event === "section_view" && e.section)
      .forEach((e) => {
        if (!secSessionsMap[e.section]) secSessionsMap[e.section] = new Set();
        secSessionsMap[e.section].add(e.sid);
      });
    const secRows = SECTION_ORDER.map((secId) => ({
      id: secId,
      label: trSec(secId),
      count: secSessionsMap[secId] ? secSessionsMap[secId].size : 0
    })).filter((r) => r.count > 0);
    const maxSec = Math.max(1, baseSessions, ...secRows.map((r) => r.count));

    // Payment method share (handles any method cleanly without breaking 100% sum)
    const paySource = purchases.length ? purchases : redirects;
    const paySourceIsIntent = !purchases.length && redirects.length > 0;
    const payCount = { card: 0, wallet: 0, paypal: 0, bizum: 0, other: 0 };
    paySource.forEach((p) => {
      if (p.method in payCount) payCount[p.method]++;
      else payCount.other++;
    });
    const payTotal = Math.max(1, paySource.length);
    const payRows = [
      ["Visa / Mastercard (Gumroad)", payCount.card, "#d4a353"],
      ["Apple Pay / Google Pay", payCount.wallet, "#22c58b"],
      ["PayPal", payCount.paypal, "#5ea0ff"]
    ];
    if (payCount.bizum > 0) payRows.push(["Bizum (eski kayıt)", payCount.bizum, "#00cfd4"]);
    if (payCount.other > 0) payRows.push(["Diğer yöntem", payCount.other, "#94a3b8"]);

    // YouTube & UTM Attribution (inherits session UTM if purchase lacked UTM, omits 0-row noise)
    const campMap = {};
    events.forEach((e) => {
      if (e.event !== "page_view" && e.event !== "checkout_redirect" && e.event !== "purchase_completed") return;
      const sObj = sessionBySid.get(e.sid);
      const src = (e.utm_source && e.utm_source !== "direct") ? e.utm_source : (sObj ? sObj.src : "direct");
      const med = (e.utm_medium && e.utm_medium !== "organic") ? e.utm_medium : (sObj ? sObj.med : "organic");
      const camp = (e.utm_campaign && e.utm_campaign !== "none") ? e.utm_campaign : (sObj ? sObj.camp : "none");
      const k = `${src} | ${med} | ${camp}`;
      if (!campMap[k]) {
        campMap[k] = { src, med, camp, sids: new Set(), views: 0, redir: 0, buys: 0, rev: 0 };
      }
      if (e.sid) campMap[k].sids.add(e.sid);
      if (e.event === "page_view") campMap[k].views++;
      if (e.event === "checkout_redirect") campMap[k].redir++;
      if (e.event === "purchase_completed") {
        campMap[k].buys++;
        campMap[k].rev += Number(e.amount || 0);
      }
    });
    const campRows = Object.values(campMap)
      .map((c) => ({ ...c, uniqueSessions: c.sids.size }))
      .sort((a, b) => b.rev - a.rev || b.redir - a.redir || b.uniqueSessions - a.uniqueSessions || b.views - a.views);

    // CRO Marketing Hooks Summary (shows both unique people & total interactions!)
    const evList = (name) => events.filter((e) => e.event === name);
    const evListMulti = (names) => events.filter((e) => names.includes(e.event));
    const croStat = (list) => ({ total: list.length, people: countUniqueSessions(list) });

    const ill = croStat(evList("illusion_try"));
    const qStart = croStat(evList("quiz_start"));
    const qDone = croStat(evList("quiz_complete"));
    const audPlay = croStat(evList("audio_preview_play"));
    const audDone = croStat(evList("audio_preview_complete"));
    const sim = croStat(evList("chat_sim_try"));
    const spr = croStat(evList("spread_view"));
    const calc = croStat(evList("loss_calc_interact"));
    const sprCalcPeople = countUniqueSessions(evListMulti(["spread_view", "loss_calc_interact"]));
    const shPng = croStat(evList("quiz_share_png"));
    const shWa = croStat(evList("quiz_share_whatsapp"));
    const vault = croStat(evListMulti(["paywall_cta_click", "workbook_vault_hit", "script_vault_hit"]));
    const bump = croStat(evList("checkout_upgrade_bump"));
    const exitMod = croStat(evList("exit_modal_open"));

    const croMetrics = [
      { label: "10 sn İllüzyon Testi", val: `${ill.people} kişi`, sub: `${ill.total} deneme` },
      { label: "45 sn Beyin Testi", val: `${qDone.people} bitirdi`, sub: `${qStart.people} kişi başladı` },
      { label: "60 sn Sesli Önizleme", val: `${audPlay.people} dinledi`, sub: `${audDone.people} kişi sonuna kadar` },
      { label: "Manipülasyon Simülatörü", val: `${sim.people} kişi`, sub: `${sim.total} senaryo tıklaması` },
      { label: "Açık Kitap & Kayıp Hesap", val: `${sprCalcPeople} kişi`, sub: `${spr.total} sayfa · ${calc.total} hesap` },
      { label: "Viral Paylaşım (Story/WA)", val: `${shPng.total + shWa.total}`, sub: `${shPng.total} PNG · ${shWa.total} WA` },
      { label: "Kilitli İçerik Tıklama", val: `${vault.people} kişi`, sub: `${vault.total} yüksek niyet tıklaması` },
      { label: "Order Bump & Çıkış Penc.", val: `${bump.people} yükseltme`, sub: `${exitMod.people} kişi çıkış gördü` }
    ];

    // Top chapters (unique readers + total opens)
    const chMap = {};
    chOpens.forEach((e) => {
      const id = e.chapter_id || 1;
      if (!chMap[id]) chMap[id] = { count: 0, sids: new Set(), title: e.chapter_title || "" };
      chMap[id].count++;
      if (e.sid) chMap[id].sids.add(e.sid);
      if (e.chapter_title && !chMap[id].title) chMap[id].title = e.chapter_title;
    });
    const topCh = Object.entries(chMap)
      .map(([id, info]) => ({ id, count: info.count, readers: info.sids.size, title: info.title }))
      .sort((a, b) => b.readers - a.readers || b.count - a.count)
      .slice(0, 6);
    const maxCh = Math.max(1, ...topCh.map((x) => x.count));

    const recent = [...events].filter((e) => e.event !== "active_ping").reverse().slice(0, 40);
    const funnelPct = (n) => (baseSessions ? Math.min(100, Math.round((n / baseSessions) * 100)) : 0);

    // Storage badge & banner
    const isPersistent = remoteStorage === "d1" || remoteStorage === "kv";
    const storageChipText =
      remoteStorage === "d1"
        ? "● D1 Canlı DB aktif"
        : remoteStorage === "kv"
          ? "● KV Canlı DB aktif"
          : remoteStorage === "memory_only"
            ? "⚠ D1 bağlantısı bekleniyor"
            : remoteStorage === "offline"
              ? "⚠ Sunucu erişilemiyor (yerel)"
              : "● Canlı sunucuya bağlanıyor...";

    const modeBannerClass = dataMode === "live" && (!isPersistent || remoteTruncated) ? "mode-banner is-local-warn" : "mode-banner";
    const truncNote = remoteTruncated
      ? ` <strong style="color:#ff9c92;">⚠ Not: Son aralıkta ${remoteTotalInRange} olay var (gösterilen sınır: 12.000). Daha dar tarih aralığı seçin.</strong>`
      : "";
    const liveBannerHtml =
      remoteStorage === "d1" || remoteStorage === "kv"
        ? `<strong>CANLI REAL-TIME TAKİP AKTİF (${remoteStorage.toUpperCase()}):</strong> Yalnızca canlı sunucu verisi gösteriliyor (yerel testlerle karışmaz). Yeni hareketler ${Math.round((CFG.analytics.livePollMs || 4000) / 1000)} sn'de bir kayıpsız düşer. Son kontrol: <span id="lastSyncClock">${fmtClock(lastServerTime || new Date().toISOString())}</span>.${truncNote}`
        : remoteStorage === "memory_only"
          ? `<strong>CANLI API AÇIK — KALICI VERİTABANI (D1) BAĞLANTISI GEREKLİ:</strong> <code>/api/event</code> ve <code>/api/stats</code> canlı çalışıyor, ancak tüm ziyaretçilerin kalıcı görünmesi için Cloudflare Pages → <em>Settings → Bindings → Add → D1 Database</em> kısmında <code>SENARYOX_DB</code> bağlayın.`
          : `<strong>YEREL VERİ MODU:</strong> Sunucuya ulaşılamadığı için bu tarayıcıdaki yerel olaylar gösteriliyor (${rawEventsAll.length} olay).`;

    const rangeLabel = rangeDays === 1 ? "Bugün (yerel saat)" : `Son ${rangeDays} gün (yerel tarih)`;

    root.innerHTML = `
      <header class="topbar">
        <div class="wrap top-inner">
          <div class="top-logo">
            <span class="mark">S</span>
            <span>SENARYO<b>X</b> <small>ANALİTİK</small></span>
          </div>
          <div class="top-actions">
            <span class="status-chip live-now"><i class="pulse-dot ${liveVisitors.length ? "" : "idle"}"></i> Şu an sitede: ${liveVisitors.length}</span>
            <span class="status-chip ${isPersistent ? "" : "warn"}">${storageChipText}</span>
            <span class="status-chip">${sess && sess.trustedPc ? "✓ Güvenilir PC" : "Geçici oturum"}</span>
            <button class="btn-sec ${dataMode === "live" ? "active" : ""}" id="btnModeLive" type="button">Gerçek veriler (${sessions.length} oturum)</button>
            <button class="btn-sec ${dataMode === "sample" ? "active" : ""}" id="btnModeSample" type="button">İspanya Simülasyonu</button>
            <button class="btn-sec" id="btnRefresh" type="button">↻ Yenile</button>
            <button class="btn-sec" id="btnExportCsv" type="button">CSV</button>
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
              : "<strong>SİMÜLASYON MODU (DEMO):</strong> Canlı Radar, ziyaretçi yolculuğu ve İspanya / YouTube Shorts hunisini test etmek için örnek canlı veri seti gösteriliyor."}
          </div>
          <div class="banner-actions">
            ${dataMode === "live" && remoteStorage === "d1" && botSessionCount > 0 ? `<button class="btn-sec" id="btnPurgeBots" type="button">🤖 Botları DB'den temizle (${botSessionCount})</button>` : ""}
            <button class="btn-sec" id="btnClearLive" type="button">Verileri sıfırla</button>
          </div>
        </div>

        <div class="filter-bar">
          <div class="filter-group">
            <span class="filter-label">Tarih aralığı:</span>
            ${[
              [1, "Bugün"],
              [7, "7 gün"],
              [14, "14 gün"],
              [30, "30 gün"]
            ].map(([d, lbl]) => `<button class="btn-pill ${rangeDays === d ? "active" : ""}" data-range="${d}" type="button">${lbl}</button>`).join("")}
          </div>
          <div class="filter-group">
            <button class="btn-pill ${hideBots ? "active-green" : ""}" id="btnToggleBots" type="button">
              ${hideBots ? `🤖 Botlar gizli (${botSessionCount})` : `🤖 Botlar dahil (${botSessionCount})`}
            </button>
            <button class="btn-pill ${hideAdmin ? "active" : ""}" id="btnToggleAdmin" type="button">
              ${hideAdmin ? `👤 Kendi testlerim gizli (${adminSessionCount})` : `👤 Kendi testlerim görünür (${adminSessionCount})`}
            </button>
          </div>
        </div>

        <section class="kpi-grid">
          <div class="kpi"><span>Şu an sitede</span><strong style="color:var(--green);">${liveVisitors.length}</strong><small>Son 95 sn aktif</small></div>
          <div class="kpi"><span>Toplam ziyaret</span><strong>${views.length}</strong><small>${totalSessions} tekil oturum</small></div>
          <div class="kpi"><span>Gumroad'a geçiş</span><strong>${redirects.length}</strong><small>${redirSessions} tekil alıcı adayı</small></div>
          <div class="kpi"><span>Dönüşüm oranı</span><strong>${convRate}%</strong><small>Oturum → satın alma</small></div>
          <div class="kpi"><span>Gelir (KDV dahil)</span><strong>${fmtEur(revenue)}</strong><small>${purchases.length} onaylı sipariş</small></div>
          <div class="kpi"><span>Ortalama sepet</span><strong>${fmtEur(aov)}</strong><small>${chOpens.length} bölüm açılışı</small></div>
        </section>

        <!-- LIVE RADAR: Real-Time Active Visitors & Step-by-Step Journey -->
        <section class="card radar-card">
          <div class="radar-head">
            <div>
              <h2>Canlı Ziyaretçi Radarı & Anlık Yolculuk</h2>
              <p class="card-sub" style="margin-bottom:0;">Siteye giren herkesin konumunu, şu an hangi bölüme baktığını, gerçek aktif süresini ve saniye saniye tıklamalarını görün.</p>
            </div>
            <div class="radar-controls">
              <button class="btn-sec ${livePollingOn ? "active" : ""}" id="btnToggleLive" type="button">${livePollingOn ? "● CANLI OTOMATİK (4 sn)" : "○ Canlı Duraklatıldı"}</button>
              <button class="btn-sec ${soundAlertsOn ? "active" : ""}" id="btnToggleSound" type="button">${soundAlertsOn ? "🔔 Sesli Uyarı Açık" : "🔕 Sesli Uyarı"}</button>
            </div>
          </div>

          <div class="radar-grid">
            <div class="visitor-list">
              ${recentSessions.length ? recentSessions.map((v) => {
                const flag = countryFlag(v.country);
                const locText = v.city ? `${v.city}${v.country ? `, ${v.country}` : ""}` : (v.country || "Konum bilinmiyor");
                const devText = v.os ? `${v.os}${v.browser ? ` · ${v.browser}` : ""}` : trDev(v.device);
                const badges = `${v.isAdmin ? `<span class="tag-mini adm">👤 Sen</span>` : ""}${v.isBot ? `<span class="tag-mini bot">🤖 Bot</span>` : ""}`;
                const intent = v.bought
                  ? `<span class="intent-tag won">✓ Satın aldı!</span>`
                  : v.redirected
                    ? `<span class="intent-tag hot">🔥 Gumroad'a tıkladı</span>`
                    : v.openedCheckout
                      ? `<span class="intent-tag hot">💳 Ödeme açtı</span>`
                      : v.didQuiz
                        ? `<span class="intent-tag">🧠 Test çözdü</span>`
                        : v.readChapter
                          ? `<span class="intent-tag">📖 Kitap okuyor</span>`
                          : `<span class="intent-tag">👀 İnceliyor</span>`;
                return `
                  <button type="button" class="visitor-row ${v.isOnline ? "is-online" : ""} ${v.sid === selectedSid ? "selected" : ""}" data-sid="${esc(v.sid)}">
                    <div class="vr-top">
                      <span class="vr-loc">
                        <i class="pulse-dot ${v.isOnline ? "" : "idle"}"></i>
                        <span>${flag} ${esc(locText)}${badges}</span>
                      </span>
                      <span class="vr-age">${v.isOnline ? "CANLI · " : ""}${fmtRelative(v.lastTs)}</span>
                    </div>
                    <div class="vr-mid">
                      <span>👀 <strong>${esc(v.currentSection)}</strong></span>
                      <span>%${v.maxScroll} · ${fmtDuration(v.durationS)}</span>
                    </div>
                    <div class="vr-bot">
                      <span>${esc(devText)} · ${esc(trSrc(v.src))}${v.camp && v.camp !== "none" ? ` (${esc(v.camp)})` : ""}</span>
                      ${intent}
                    </div>
                  </button>
                `;
              }).join("") : `<p style="color:var(--muted);font-size:0.86rem;padding:12px;">Seçili aralıkta gerçek ziyaretçi kaydı yok${botSessionCount > 0 && hideBots ? ` (${botSessionCount} otomatik bot filtrelendi)` : ""}. Ana siteye girildiğinde saniyeler içinde burada belirecektir.</p>`}
            </div>

            <div class="journey-panel">
              ${activeVisitor ? `
                <div class="journey-header">
                  <h3>${countryFlag(activeVisitor.country)} ${esc(activeVisitor.city ? `${activeVisitor.city}, ${activeVisitor.country}` : (activeVisitor.country || "Ziyaretçi"))} — Canlı Yolculuk (${activeVisitor.events.length} adım)</h3>
                  <div class="journey-meta">
                    <span>Cihaz: <strong>${esc(activeVisitor.os ? `${activeVisitor.os} (${activeVisitor.browser})` : trDev(activeVisitor.device))}</strong></span>
                    <span>Kaynak: <strong>${esc(trSrc(activeVisitor.src))} / ${esc(trSrc(activeVisitor.med))}</strong></span>
                    <span>Aktif süre: <strong>${fmtDuration(activeVisitor.durationS)}</strong></span>
                    <span>Kaydırma: <strong>%${activeVisitor.maxScroll}</strong></span>
                  </div>
                </div>
                <div class="journey-timeline">
                  ${[...activeVisitor.events].reverse().map((ev) => {
                    const dotCls =
                      ev.event === "purchase_completed"
                        ? "buy"
                        : (ev.event === "checkout_open" || ev.event === "checkout_redirect" || ev.event === "checkout_upgrade_bump")
                          ? "co"
                          : (ev.event === "section_view" || ev.event === "scroll_depth" || ev.event === "active_ping")
                            ? "sec"
                            : "";
                    return `
                      <div class="jt-step">
                        <div class="jt-time">${fmtClock(ev.ts)}</div>
                        <div><div class="jt-dot ${dotCls}"></div></div>
                        <div class="jt-body">
                          <strong>${esc(trEvent(ev.event))}</strong>
                          <span>${esc(formatEventDetail(ev))}</span>
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>
              ` : `<p style="color:var(--muted);font-size:0.86rem;margin:auto;text-align:center;">Soldan bir ziyaretçiye tıklayın — siteye girdiği andan itibaren baktığı her bölümü ve yaptığı her tıklamayı saniye saniye burada görün.</p>`}
            </div>
          </div>
        </section>

        <section class="grid-2">
          <div class="card">
            <h2>${isHourlyChart ? "Saatlik trafik (bugün)" : `Günlük trafik (son ${rangeDays} gün)`}</h2>
            <p class="card-sub">${rangeLabel} bazında kaydedilen gerçek sayfa ziyaretleri.</p>
            <div class="bar-chart ${isHourlyChart ? "is-hourly" : ""}">
              ${chartBuckets.map((b) => {
                const h = b.val > 0 ? Math.max(8, Math.round((b.val / maxBar) * 100)) : 2;
                return `<div class="bar-col" title="${esc(b.title)}">
                  <div class="bar-val">${b.val > 0 ? b.val : ""}</div>
                  <div class="bar ${b.val === 0 ? "bar-empty" : ""}" style="height:${h}%"></div>
                  <span>${esc(b.label)}</span>
                </div>`;
              }).join("")}
            </div>
          </div>

          <div class="card">
            <h2>Dönüşüm hunisi (tekil oturum)</h2>
            <p class="card-sub">Tekrarlı tıklamalarla şişmeden gerçek adım bazlı dönüşüm.</p>
            ${[
              ["1. SenaryoX ziyareti", baseSessions, `${views.length} görüntüleme`, baseSessions ? 100 : 0],
              ["2. Bölüm okuma / önizleme", chSessions, `${chOpens.length} açılış`, funnelPct(chSessions)],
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

        <section class="grid-eq">
          <div class="card">
            <h2>Pazarlama Tuzakları ve Etkileşim (CRO)</h2>
            <p class="card-sub">Sitedeki interaktif psikolojik kancaların gerçek kişi bazlı ilgisi.</p>
            <div class="cro-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));">
              ${croMetrics.map((m) => `
                <div class="cro-item">
                  <span>${esc(m.label)}</span>
                  <strong>${esc(m.val)}</strong>
                  <small>${esc(m.sub)}</small>
                </div>
              `).join("")}
            </div>
          </div>

          <div class="card">
            <h2>Sayfa İlgi Haritası (Yukarıdan Aşağıya)</h2>
            <p class="card-sub">Ziyaretçilerin sayfa sırasıyla hangi bölümlere kadar ulaştığını gösterir (Fiyatlar ve Kapanış dahil).</p>
            <div class="heatmap-scroll">
              ${secRows.length ? secRows.map((r) => {
                const pct = Math.min(100, Math.round((r.count / maxSec) * 100));
                return `
                  <div class="funnel-row">
                    <div class="funnel-meta"><span>${esc(r.label)}</span><strong>${r.count} kişi (${pct}%)</strong></div>
                    <div class="funnel-track"><div class="funnel-fill" style="width:${pct}%;background:linear-gradient(90deg,var(--blue),var(--gold));"></div></div>
                  </div>
                `;
              }).join("") : `<p style="color:var(--muted);font-size:0.84rem;">Ziyaretçiler sayfada aşağı indikçe hangi bölümlere baktıkları burada otomatik listelenecektir.</p>`}
            </div>
          </div>
        </section>

        <section class="grid-eq">
          <div class="card">
            <h2>YouTube Reklamları ve UTM Atıfı</h2>
            <p class="card-sub">Kaynak, format (Shorts / Video) ve kampanyaya göre gerçek performans.</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Kaynak</th><th>Ortam</th><th>Kampanya</th><th>Oturum</th><th>Ziyaret</th><th>Gumroad</th><th>Satış</th><th>Gelir</th></tr></thead>
                <tbody>
                  ${campRows.length ? campRows.map((c) => `
                    <tr>
                      <td><strong>${esc(trSrc(c.src))}</strong></td>
                      <td>${esc(trSrc(c.med))}</td>
                      <td>${esc(c.camp === "none" ? "—" : c.camp)}</td>
                      <td>${c.uniqueSessions}</td>
                      <td>${c.views}</td>
                      <td>${c.redir}</td>
                      <td>${c.buys}</td>
                      <td><strong>${fmtEur(c.rev)}</strong></td>
                    </tr>
                  `).join("") : `<tr><td colspan="8" style="color:var(--muted);">Seçili aralıkta UTM'li ziyaret yok. Aşağıdaki oluşturucuyu kullanın.</td></tr>`}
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
            ${topCh.length ? topCh.map((ch) => `
              <div class="funnel-row">
                <div class="funnel-meta"><span>Bölüm ${esc(ch.id)}${ch.title ? ` — ${esc(ch.title.slice(0, 32))}` : ""}</span><strong>${ch.readers} kişi · ${ch.count} açılış</strong></div>
                <div class="funnel-track"><div class="funnel-fill" style="width:${Math.round((ch.count / maxCh) * 100)}%"></div></div>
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
                  <option value="shorts" ${utmDraft.medium === "shorts" ? "selected" : ""}>YouTube Shorts</option>
                  <option value="in_stream" ${utmDraft.medium === "in_stream" ? "selected" : ""}>Video reklamı (In-Stream)</option>
                  <option value="video_desc" ${utmDraft.medium === "video_desc" ? "selected" : ""}>Video açıklaması</option>
                  <option value="pinned_comment" ${utmDraft.medium === "pinned_comment" ? "selected" : ""}>Sabitlenen yorum</option>
                </select>
              </div>
              <div class="utm-field">
                <label for="utmAnchor">Açılış bölümü (hedef)</label>
                <select id="utmAnchor">
                  <option value="#prueba-mente" ${utmDraft.anchor === "#prueba-mente" ? "selected" : ""}>10 sn İllüzyon (Önerilen)</option>
                  <option value="#diagnostico" ${utmDraft.anchor === "#diagnostico" ? "selected" : ""}>45 sn Beyin Testi</option>
                  <option value="#interior" ${utmDraft.anchor === "#interior" ? "selected" : ""}>Açık Kitap Önizleme</option>
                  <option value="#precios" ${utmDraft.anchor === "#precios" ? "selected" : ""}>Fiyatlar (Sıcak trafik)</option>
                </select>
              </div>
              <div class="utm-field">
                <label for="utmCampaign">Kampanya adı (utm_campaign)</label>
                <input id="utmCampaign" value="${esc(utmDraft.campaign)}" placeholder="kampanya_adi" />
              </div>
              <div class="utm-field">
                <label for="utmBase">Site adresi</label>
                <input id="utmBase" value="${esc(utmDraft.base)}" placeholder="https://senaryox.pages.dev/" />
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
            <div class="sec-box" id="keyRotBox" ${generatedKeyHtml ? "" : "hidden"}>${generatedKeyHtml}</div>
          </div>
        </section>

        <section class="card">
          <h2>Canlı Olay Akışı (Son 40 Hareket)</h2>
          <p class="card-sub">Tüm filtrelenmiş ziyaretçilerin en yeni hareketleri yerel saatinize göre sıralanır.</p>
          <div class="table-wrap event-log">
            <table>
              <thead><tr><th>Saat</th><th>Konum</th><th>Olay</th><th>Kaynak</th><th>Detay</th><th>Cihaz</th></tr></thead>
              <tbody>
                ${recent.length ? recent.map((e) => {
                  const cls = e.event === "purchase_completed"
                    ? "buy"
                    : (e.event === "checkout_open" || e.event === "checkout_redirect" || e.event === "checkout_upgrade_bump")
                      ? "co"
                      : "";
                  const loc = e.city ? `${countryFlag(e.country)} ${e.city}` : (e.country ? `${countryFlag(e.country)} ${e.country}` : "—");
                  return `<tr>
                    <td>${esc(fmtClock(e.ts))}</td>
                    <td>${esc(loc)}</td>
                    <td><span class="ev-badge ${cls}">${esc(trEvent(e.event))}</span></td>
                    <td>${esc(trSrc(e.utm_source || "direct"))} / ${esc(trSrc(e.utm_medium || "organic"))}</td>
                    <td>${esc(formatEventDetail(e))}</td>
                    <td>${esc(e.os ? `${e.os}${e.browser ? ` · ${e.browser}` : ""}` : trDev(e.device))}</td>
                  </tr>`;
                }).join("") : `<tr><td colspan="6" style="color:var(--muted);">Seçili aralıkta gerçek olay yok. Canlı veri üretmek için ana siteyi ziyaret edin.</td></tr>`}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    `;

    // Restore preserved inner scroll positions
    const vListEl = root.querySelector(".visitor-list");
    const jTimeEl = root.querySelector(".journey-timeline");
    const eLogEl = root.querySelector(".event-log");
    if (vListEl) vListEl.scrollTop = prevScrolls.vList;
    if (jTimeEl) jTimeEl.scrollTop = prevScrolls.jTime;
    if (eLogEl) eLogEl.scrollTop = prevScrolls.eLog;

    // Visitor row click selection
    root.querySelectorAll(".visitor-row[data-sid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedSid = btn.dataset.sid;
        renderDashboard();
      });
    });

    // Range & Filter toggles
    root.querySelectorAll("[data-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextDays = Number(btn.dataset.range) || 14;
        const needLargerFetch = nextDays > 14 && rangeDays <= 14 && dataMode === "live";
        rangeDays = nextDays;
        selectedSid = null;
        renderDashboard();
        if (needLargerFetch) syncRemoteEvents(false);
      });
    });
    $("#btnToggleBots")?.addEventListener("click", () => {
      hideBots = !hideBots;
      selectedSid = null;
      renderDashboard();
    });
    $("#btnToggleAdmin")?.addEventListener("click", () => {
      hideAdmin = !hideAdmin;
      selectedSid = null;
      renderDashboard();
    });

    // Topbar actions
    $("#btnModeLive").addEventListener("click", () => {
      dataMode = "live";
      selectedSid = null;
      renderDashboard();
      syncRemoteEvents(false);
    });
    $("#btnModeSample").addEventListener("click", () => {
      dataMode = "sample";
      selectedSid = null;
      renderDashboard();
    });
    $("#btnToggleLive").addEventListener("click", () => {
      livePollingOn = !livePollingOn;
      if (livePollingOn) {
        startLivePolling();
        const canInc = initialRemoteLoaded && ((remoteStorage === "d1" && lastRowId > 0) || !!lastSyncTs);
        syncRemoteEvents(canInc);
      } else {
        stopLivePolling();
      }
      renderDashboard();
    });
    $("#btnToggleSound").addEventListener("click", () => {
      soundAlertsOn = !soundAlertsOn;
      if (soundAlertsOn) playChime("visit");
      renderDashboard();
    });
    $("#btnRefresh").addEventListener("click", () => {
      syncRemoteEvents(false);
    });
    $("#btnOpenSite").addEventListener("click", () => { window.location.href = "../"; });
    $("#btnLock").addEventListener("click", () => {
      stopLivePolling();
      localStorage.removeItem(AUTH.sessionStorageKey);
      location.reload();
    });

    $("#btnPurgeBots")?.addEventListener("click", async () => {
      if (!confirm(`Veritabanındaki ${botSessionCount} otomatik bot oturumu kalıcı olarak silinsin mi? (Gerçek ziyaretçilere dokunulmaz)`)) return;
      try {
        const sep = CFG.analytics.remoteReadEndpoint.includes("?") ? "&" : "?";
        const r = await fetch(`${CFG.analytics.remoteReadEndpoint}${sep}scope=bots`, {
          method: "DELETE",
          headers: { "X-SenaryoX-Key-Hash": AUTH.keyHashSha256 }
        });
        if (r.ok) {
          lastRowId = 0;
          lastSyncTs = "";
          await syncRemoteEvents(false);
        }
      } catch {}
    });

    $("#btnClearLive").addEventListener("click", async () => {
      if (!confirm("Yerel test olayları silinsin mi?")) return;
      localStorage.removeItem(CFG.analytics.storageKey);
      if (CFG.analytics.remoteReadEndpoint && (remoteStorage === "d1" || remoteStorage === "kv" || remoteStorage === "memory_only")) {
        if (confirm("Canlı sunucudaki (Cloudflare) TÜM kayıtlı veriler de temizlensin mi?")) {
          try {
            await fetch(CFG.analytics.remoteReadEndpoint, {
              method: "DELETE",
              headers: { "X-SenaryoX-Key-Hash": AUTH.keyHashSha256 }
            });
            remoteEventsCache = [];
            lastRowId = 0;
            lastSyncTs = "";
            knownSessionIds.clear();
            knownHotIds.clear();
          } catch {}
        }
      }
      selectedSid = null;
      renderDashboard();
    });

    $("#btnExportCsv").addEventListener("click", () => {
      const header = "ts,event,sid,country,city,os,browser,utm_source,utm_medium,utm_campaign,section,chapter_id,plan_id,method,amount,primary_leak,is_bot,is_admin\n";
      const rows = events.map((e) => {
        const sObj = sessionBySid.get(e.sid);
        return [
          e.ts, e.event, e.sid, e.country || "", e.city || "", e.os || "", e.browser || "",
          e.utm_source, e.utm_medium, e.utm_campaign, e.section || e.active_section || "",
          e.chapter_id || "", e.plan_id || "", e.method || "", e.amount || "", e.primary_leak || "",
          sObj && sObj.isBot ? "true" : "false", sObj && sObj.isAdmin ? "true" : "false"
        ]
          .map(csvCell)
          .join(",");
      });
      exportFile(header + rows.join("\n"), `senaryox-analytics-${dataMode}-${rangeDays}d.csv`, "text/csv;charset=utf-8");
    });

    // UTM builder
    function updateUtm() {
      utmDraft.medium = $("#utmMedium").value;
      utmDraft.anchor = $("#utmAnchor")?.value || "#prueba-mente";
      utmDraft.campaign = $("#utmCampaign").value;
      utmDraft.base = $("#utmBase").value;
      const rawBase = (utmDraft.base || `${CFG.siteUrl}/`).trim().split("#")[0];
      const base = rawBase || `${CFG.siteUrl}/`;
      const sep = base.includes("?") ? "&" : "?";
      const med = utmDraft.medium;
      const anchor = utmDraft.anchor;
      const camp = encodeURIComponent(utmDraft.campaign.trim() || "es_contrato_medianoche");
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
      generatedKeyHtml = `
        <strong>Yeni özel anahtar (YALNIZCA kendi bilgisayarınızda saklayın):</strong>
        <code>${newKey}</code>
        <strong style="display:block;margin-top:10px;">Yeni SHA-256 özeti (analytics/auth-config.js ve Cloudflare ADMIN_KEY_HASH içine yapıştırın):</strong>
        <code>${newHash}</code>
      `;
      const box = $("#keyRotBox");
      box.hidden = false;
      box.innerHTML = generatedKeyHtml;
    });
  }

  async function boot() {
    const autoUnlocked = await tryAutoKeyFromFragment();
    if (autoUnlocked || hasValidSession()) {
      renderDashboard();
      await syncRemoteEvents(false);
      startLivePolling();
      return;
    }
    $("#unlockForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = $("#keyInput").value;
      const digest = await sha256Hex(val);
      if (digest === AUTH.keyHashSha256) {
        persistSession($("#rememberPc").checked);
        renderDashboard();
        await syncRemoteEvents(false);
        startLivePolling();
      } else {
        $("#gateError").hidden = false;
      }
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
