(() => {
  const CFG = window.SENARYOX_CONFIG;
  const META = window.SENARYOX_META;
  const CHAPTERS = (window.SENARYOX_CHAPTERS || []).sort((a, b) => a.id - b.id);
  const WB = window.SENARYOX_WORKBOOK;
  const REFS = window.SENARYOX_REFERENCES || [];

  const STORE_UNLOCK = "senaryox_unlocked_plan_v1";
  const STORE_READ = "senaryox_read_chapters_v1";
  const STORE_WB = "senaryox_workbook_state_v1";
  const STORE_COOKIE = "senaryox_cookie_pref_v1";

  const FREE_SCRIPT_IDS = [1, 3, 5, 7];
  const PART_ICONS = { 1: "🧠", 2: "⚡", 3: "⚙️", 4: "🚀", 5: "🛡️", 6: "🔋", 7: "🧭", 8: "📓" };
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let activeChapterId = 1;
  let readerFontSize = 17.5;
  let selectedPlanId = "complete";
  let baseCheckoutPlanId = "complete";
  let selectedMethodId = "card";
  let currentWbTab = "tracker";
  let currentRefMode = "refs";
  let checkoutOpenedThisSession = false;
  const themes = ["paper", "sepia", "dark"];
  let themeIdx = 0;

  // ---------- Utilities ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const eur = (n) => `€${Number(n).toFixed(2).replace(".", ",")}`;
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function showToast(msg) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { t.hidden = true; }, 3000);
  }

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  // ---------- Analytics Tracker (Instant + Micro-Batched Real-Time) ----------
  const IMMEDIATE_EVENTS = new Set([
    "page_view",
    "checkout_open",
    "checkout_redirect",
    "purchase_completed",
    "illusion_try",
    "quiz_complete",
    "audio_preview_play",
    "audio_preview_complete",
    "checkout_upgrade_bump",
    "paywall_cta_click",
    "exit_modal_open"
  ]);
  const BOT_UA_RE =
    /bot\b|crawler|spider|headless|lighthouse|pagespeed|adsbot|google-inspectiontool|mediapartners|facebookexternalhit|facebot|slurp|bingpreview|bytespider|ahrefs|semrush|petalbot|yandex|baiduspider|duckduckbot|applebot|gptbot|claudebot|oai-searchbot|twitterbot|linkedinbot|telegrambot|discordbot|slackbot|puppeteer|playwright|selenium|phantomjs|^whatsapp\//i;
  const OWN_HOSTS = new Set([
    "senaryox.pages.dev",
    "senaryox.es",
    "www.senaryox.es",
    "senaryox.github.io",
    window.location.hostname
  ]);
  const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
  const UTM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  let remoteQueue = [];
  let flushTimer = null;

  function isLikelyBot() {
    try {
      if (navigator.webdriver) return true;
      const ua = navigator.userAgent || "";
      if (!ua || BOT_UA_RE.test(ua)) return true;
    } catch {}
    return false;
  }

  function isAdminBrowser() {
    try {
      return Boolean(localStorage.getItem("senaryox_admin_session_v1"));
    } catch {
      return false;
    }
  }

  function getExternalReferrerHost() {
    try {
      if (!document.referrer) return "";
      const host = new URL(document.referrer).hostname.replace(/^www\./, "").toLowerCase();
      if (!host || OWN_HOSTS.has(host) || host.endsWith(".senaryox.pages.dev")) return "";
      return host;
    } catch {
      return "";
    }
  }

  function getUtm() {
    const p = new URLSearchParams(window.location.search);
    const refHost = getExternalReferrerHost();
    let refSource = "direct";
    if (refHost) {
      if (refHost.includes("youtube") || refHost.includes("youtu.be")) refSource = "youtube";
      else if (refHost.includes("instagram")) refSource = "instagram";
      else if (refHost.includes("tiktok")) refSource = "tiktok";
      else if (refHost.includes("google")) refSource = "google";
      else if (refHost.includes("whatsapp") || refHost.includes("wa.me")) refSource = "whatsapp";
      else refSource = refHost;
    }

    let lsSource = "";
    let lsMedium = "";
    let lsCampaign = "";
    try {
      const utmTs = Number(localStorage.getItem("sx_utm_ts") || 0);
      if (utmTs && Date.now() - utmTs < UTM_TTL_MS) {
        lsSource = localStorage.getItem("sx_utm_source") || "";
        lsMedium = localStorage.getItem("sx_utm_medium") || "";
        lsCampaign = localStorage.getItem("sx_utm_campaign") || "";
      }
    } catch {}

    const urlSrc = p.get("utm_source");
    const urlMed = p.get("utm_medium");
    const urlCamp = p.get("utm_campaign");

    const utm = {
      source: urlSrc || sessionStorage.getItem("sx_utm_source") || (refSource !== "direct" ? refSource : "") || lsSource || "direct",
      medium: urlMed || sessionStorage.getItem("sx_utm_medium") || (urlSrc ? "cpc" : "") || (refSource !== "direct" ? "referral" : "") || lsMedium || "organic",
      campaign: urlCamp || sessionStorage.getItem("sx_utm_campaign") || lsCampaign || "none"
    };

    if (urlSrc || urlMed || urlCamp || (refSource !== "direct" && !sessionStorage.getItem("sx_utm_source"))) {
      try {
        sessionStorage.setItem("sx_utm_source", utm.source);
        sessionStorage.setItem("sx_utm_medium", utm.medium);
        sessionStorage.setItem("sx_utm_campaign", utm.campaign);
        localStorage.setItem("sx_utm_source", utm.source);
        localStorage.setItem("sx_utm_medium", utm.medium);
        localStorage.setItem("sx_utm_campaign", utm.campaign);
        localStorage.setItem("sx_utm_ts", String(Date.now()));
      } catch {}
    }
    return utm;
  }

  function getSessionId() {
    const now = Date.now();
    let sid = sessionStorage.getItem("sx_sid");
    const lastTs = Number(sessionStorage.getItem("sx_sid_ts") || 0);
    if (!sid || (lastTs && now - lastTs > SESSION_TIMEOUT_MS)) {
      sid = "s_" + Math.random().toString(36).slice(2, 10) + now.toString(36);
      sessionStorage.setItem("sx_sid", sid);
    }
    sessionStorage.setItem("sx_sid_ts", String(now));
    try {
      localStorage.setItem("sx_last_sid", sid);
      localStorage.setItem("sx_last_sid_ts", String(now));
    } catch {}
    return sid;
  }

  function flushRemoteQueue(useBeacon = false) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!CFG.analytics.remoteEndpoint || !remoteQueue.length) return true;
    let allBeaconSent = true;
    let safety = 0;
    while (remoteQueue.length && safety < 5) {
      safety++;
      const batch = remoteQueue.splice(0, 30);
      const body = JSON.stringify(batch.length === 1 ? batch[0] : { batch });
      if (useBeacon && navigator.sendBeacon) {
        try {
          const blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
          if (navigator.sendBeacon(CFG.analytics.remoteEndpoint, blob)) continue;
        } catch {}
        allBeaconSent = false;
      } else {
        allBeaconSent = false;
      }
      fetch(CFG.analytics.remoteEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true
      }).catch(() => {});
      if (!useBeacon) break;
    }
    return allBeaconSent;
  }

  function track(eventName, props = {}) {
    if (isLikelyBot()) return;
    const utm = getUtm();
    const evt = {
      id: "e_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3),
      ts: new Date().toISOString(),
      event: eventName,
      sid: getSessionId(),
      page: window.location.pathname,
      utm_source: utm.source,
      utm_medium: utm.medium,
      utm_campaign: utm.campaign,
      device: window.innerWidth < 768 ? "mobile" : "desktop",
      ...(isAdminBrowser() ? { is_admin: true } : {}),
      ...props
    };
    const key = CFG.analytics.storageKey;
    const arr = loadJson(key, []);
    arr.push(evt);
    if (arr.length > 2500) arr.splice(0, arr.length - 2500);
    saveJson(key, arr);

    if (CFG.analytics.remoteEndpoint) {
      remoteQueue.push(evt);
      if (IMMEDIATE_EVENTS.has(eventName) || remoteQueue.length >= 10) {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => flushRemoteQueue(false), 120);
      } else if (!flushTimer) {
        flushTimer = setTimeout(() => flushRemoteQueue(false), 1200);
      }
    }
  }

  // ---------- Silent Live Behavior Tracker (Sections, Scroll, Heartbeat, Exit) ----------
  function initLiveBehaviorTracker() {
    const SECTIONS = [
      { sel: "#top", id: "hero", label: "Üst Giriş (Hero)" },
      { sel: "#prueba-mente", id: "prueba-mente", label: "10 sn İllüzyon Testi" },
      { sel: ".mirror-section", id: "espejo", label: "23:40 Ağrı Aynası" },
      { sel: ".intro-band", id: "audio-extracto", label: "60 sn Sesli Önizleme" },
      { sel: "#diagnostico", id: "diagnostico", label: "45 sn Beyin Testi" },
      { sel: "#interior", id: "interior", label: "Açık Kitap Önizleme" },
      { sel: "#contenido", id: "contenido", label: "30 Bölüm İçindekiler" },
      { sel: "#transformacion", id: "transformacion", label: "30 Günlük Dönüşüm" },
      { sel: "#lector", id: "lector", label: "Kitap Okuyucu" },
      { sel: "#cuaderno", id: "cuaderno", label: "30 Günlük Çalışma Defteri" },
      { sel: "#formulas", id: "formulas", label: "20 Anti-Manipülasyon Formülü" },
      { sel: "#fuentes", id: "fuentes", label: "148 Bilimsel Kaynak" },
      { sel: "#calculadora", id: "calculadora", label: "Kayıp Maliyet & Bonuslar" },
      { sel: "#precios", id: "precios", label: "Fiyatlar ve Paketler" },
      { sel: "#faq", id: "faq", label: "Sıkça Sorulan Sorular" },
      { sel: ".final-cta-band", id: "final-cta", label: "Kapanış Satış Bölümü" }
    ];

    const trackedEls = SECTIONS.map((s) => ({ ...s, el: $(s.sel) })).filter((s) => s.el);
    let activeSection = { id: "hero", label: "Üst Giriş (Hero)" };
    let maxScrollPct = 0;
    const seenSections = new Set(["hero"]);
    const sectionTimers = new Map();
    const scrollMilestones = new Set();
    let engagedMs = 0;
    let visibleSince = document.hidden ? 0 : Date.now();
    let exitSent = false;
    const hadInitialHash = Boolean(window.location.hash && window.location.hash.length > 1);

    function getEngagedSeconds() {
      const live = !document.hidden && visibleSince ? Date.now() - visibleSince : 0;
      return Math.max(1, Math.round((engagedMs + live) / 1000));
    }

    function computeScrollPct() {
      const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      return Math.min(100, Math.max(0, Math.round((window.scrollY / docH) * 100)));
    }

    // Viewport-overlap section detector (accurate even for 4000px-tall mobile sections where threshold: 0.25 fails!)
    function evaluateVisibleSections() {
      const vh = window.innerHeight || 700;
      // Ignore abnormal virtual bot viewports (> 3000px tall) at scrollY === 0
      if (vh > 3000 && window.scrollY === 0) return;

      let bestSection = null;
      let bestVisiblePx = 0;

      for (const meta of trackedEls) {
        const rect = meta.el.getBoundingClientRect();
        if (rect.height <= 0) continue;
        const visibleTop = Math.max(rect.top, 0);
        const visibleBottom = Math.min(rect.bottom, vh);
        const visiblePx = Math.max(0, visibleBottom - visibleTop);
        const minNeeded = Math.min(160, rect.height * 0.35);
        const isClearlyVisible = visiblePx >= minNeeded;

        if (visiblePx > bestVisiblePx) {
          bestVisiblePx = visiblePx;
          bestSection = meta;
        }

        // Prevent headless no-CSS crawlers from marking all below-the-fold sections at scrollY === 0
        const absTop = rect.top + window.scrollY;
        const allowAtZeroScroll = hadInitialHash || absTop < Math.max(vh, 1100);
        const canMarkSeen = isClearlyVisible && (window.scrollY > 0 || allowAtZeroScroll);

        if (canMarkSeen) {
          if (!seenSections.has(meta.id) && !sectionTimers.has(meta.id)) {
            const t = setTimeout(() => {
              sectionTimers.delete(meta.id);
              seenSections.add(meta.id);
              track("section_view", {
                section: meta.id,
                section_label: meta.label,
                scroll_pct: computeScrollPct()
              });
            }, 650);
            sectionTimers.set(meta.id, t);
          }
        } else if (sectionTimers.has(meta.id)) {
          clearTimeout(sectionTimers.get(meta.id));
          sectionTimers.delete(meta.id);
        }
      }

      if (bestSection) {
        activeSection = { id: bestSection.id, label: bestSection.label };
      }
    }

    let scrollTick = null;
    function scheduleSectionCheck() {
      if (scrollTick) return;
      scrollTick = setTimeout(() => {
        scrollTick = null;
        evaluateVisibleSections();
        const pct = computeScrollPct();
        if (pct > maxScrollPct) maxScrollPct = pct;
        [25, 50, 75, 90].forEach((m) => {
          if (pct >= m && !scrollMilestones.has(m)) {
            scrollMilestones.add(m);
            track("scroll_depth", { depth: m, section: activeSection.id, section_label: activeSection.label });
          }
        });
      }, 200);
    }

    window.addEventListener("scroll", scheduleSectionCheck, { passive: true });
    window.addEventListener("resize", scheduleSectionCheck, { passive: true });
    setTimeout(evaluateVisibleSections, 350);

    // Passive click watcher for navigation links & hero links (excludes elements with dedicated trackers)
    document.addEventListener(
      "click",
      (e) => {
        const link = e.target.closest("a[href^='#'], .nav-links a, .hero-cta a");
        if (!link || link.id === "ribbonCta" || link.hasAttribute("data-open-checkout")) return;
        const label = (link.textContent || "").trim().replace(/\s+/g, " ").slice(0, 48);
        const href = link.getAttribute("href") || "";
        if (label) track("cta_click", { source: href || "hero_btn", label });
      },
      { passive: true }
    );

    // Live presence heartbeat every 25s while tab is visible (up to 15 min)
    let pingCount = 0;
    const pingInterval = setInterval(() => {
      if (document.hidden) return;
      pingCount++;
      if (pingCount > 36) {
        clearInterval(pingInterval);
        return;
      }
      evaluateVisibleSections();
      track("active_ping", {
        active_section: activeSection.id,
        section_label: activeSection.label,
        scroll_pct: computeScrollPct(),
        engaged_s: getEngagedSeconds()
      });
    }, 25000);

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (visibleSince) {
          engagedMs += Date.now() - visibleSince;
          visibleSince = 0;
        }
        flushRemoteQueue(true);
      } else {
        visibleSince = Date.now();
      }
    });

    window.addEventListener("pageshow", (e) => {
      if (e.persisted) {
        exitSent = false;
        visibleSince = document.hidden ? 0 : Date.now();
      }
    });

    window.addEventListener("pagehide", () => {
      if (exitSent) return;
      exitSent = true;
      if (visibleSince) {
        engagedMs += Date.now() - visibleSince;
        visibleSince = 0;
      }
      track("page_exit", {
        engaged_s: getEngagedSeconds(),
        max_scroll_pct: Math.max(maxScrollPct, computeScrollPct()),
        last_section: activeSection.id,
        section_label: activeSection.label
      });
      flushRemoteQueue(true);
    });
  }

  // ---------- Gold Sparkle Celebration FX ----------
  const fxState = { particles: [], raf: null };
  function spawnGoldBurst(originX, originY, count = 42) {
    if (REDUCED_MOTION) return;
    const canvas = $("#fxCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const cx = originX ?? w * 0.5;
    const cy = originY ?? h * 0.42;
    const palette = ["#fff2cc", "#f0d69c", "#cf9c49", "#e05a4b", "#ffffff"];

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 2.4 + Math.random() * 5.8;
      fxState.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.4,
        size: 1.8 + Math.random() * 2.8,
        alpha: 1,
        decay: 0.014 + Math.random() * 0.015,
        color: palette[i % palette.length]
      });
    }

    if (!fxState.raf) {
      function tickFx() {
        ctx.clearRect(0, 0, w, h);
        for (let i = fxState.particles.length - 1; i >= 0; i--) {
          const p = fxState.particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.11;
          p.vx *= 0.985;
          p.alpha -= p.decay;
          if (p.alpha <= 0) {
            fxState.particles.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (fxState.particles.length > 0) {
          fxState.raf = requestAnimationFrame(tickFx);
        } else {
          ctx.clearRect(0, 0, w, h);
          fxState.raf = null;
        }
      }
      fxState.raf = requestAnimationFrame(tickFx);
    }
  }

  // ---------- Entitlement ----------
  function getUnlockedPlan() {
    return localStorage.getItem(STORE_UNLOCK) || "";
  }
  function isUnlocked() {
    return Boolean(getUnlockedPlan());
  }
  function isChapterUnlocked(chId) {
    if (isUnlocked()) return true;
    return CFG.analytics.freePreviewChapters.includes(chId);
  }
  function updateUnlockUI() {
    const unlocked = isUnlocked();
    const btn = $("#btnUnlockStatus");
    if (btn) {
      if (unlocked) {
        btn.textContent = "✓ Acceso completo";
        btn.style.color = "#86efac";
      } else {
        btn.textContent = "Acceso";
        btn.style.color = "";
      }
    }
    const wbPill = $("#wbStatusPill");
    if (wbPill) {
      wbPill.classList.toggle("unlocked", unlocked);
      wbPill.textContent = unlocked
        ? "✓ Cuaderno completo desbloqueado (9/9 módulos)"
        : "Vista previa interactiva • 9 módulos en Edición Completa";
    }
    $$(".wb-tab[data-pro-tab]").forEach((t) => {
      const lockSpan = $(".tab-lock", t);
      if (lockSpan) lockSpan.hidden = unlocked;
    });
    const scriptsBar = $("#scriptsUnlockBar");
    if (scriptsBar) scriptsBar.hidden = unlocked;
    const stickyBar = $("#stickyBar");
    if (stickyBar && unlocked) {
      stickyBar.classList.remove("visible");
      stickyBar.setAttribute("aria-hidden", "true");
    }
  }

  // ---------- Living Synaptic Neural Cosmos (with Firing Electrical Impulses!) ----------
  function initNeuralCanvas() {
    const canvas = $("#neuralCanvas");
    if (!canvas || REDUCED_MOTION) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let nodes = [];
    let pulses = [];
    let rafId = null;
    let inView = true;
    let frame = 0;
    const pointer = { x: -999, y: -999 };

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = width < 768 ? 28 : 58;
      nodes = Array.from({ length: count }, () => {
        const depth = 0.45 + Math.random() * 0.85;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.32 * depth,
          vy: (Math.random() - 0.5) * 0.32 * depth,
          r: (1.2 + Math.random() * 1.7) * depth,
          depth,
          phase: Math.random() * Math.PI * 2
        };
      });
      pulses = [];
    }

    function spawnPulse(fromIdx, toIdx, isCrimson = false) {
      if (pulses.length > 26) return;
      pulses.push({
        a: fromIdx,
        b: toIdx,
        t: 0,
        speed: 0.016 + Math.random() * 0.018,
        crimson: isCrimson
      });
    }

    function draw() {
      if (!inView) {
        rafId = null;
        return;
      }
      frame++;
      ctx.clearRect(0, 0, width, height);

      const linkDist = width < 768 ? 125 : 165;

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        a.x += a.vx;
        a.y += a.vy;
        if (a.x < -10) a.x = width + 10;
        if (a.x > width + 10) a.x = -10;
        if (a.y < -10) a.y = height + 10;
        if (a.y > height + 10) a.y = -10;

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < linkDist) {
            const alpha = (1 - dist / linkDist) * 0.24 * Math.min(a.depth, b.depth);
            ctx.strokeStyle = `rgba(240, 214, 156, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();

            // Randomly fire glowing synaptic action potentials along active axons
            if (frame % 14 === 0 && Math.random() < 0.008) {
              spawnPulse(i, j, Math.random() < 0.25);
            }
          }
        }

        const pDist = Math.hypot(a.x - pointer.x, a.y - pointer.y);
        if (pDist < 190) {
          const alpha = (1 - pDist / 190) * 0.48;
          ctx.strokeStyle = `rgba(240, 214, 156, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.stroke();
        }

        const breathe = 0.72 + Math.sin(frame * 0.025 + a.phase) * 0.28;
        ctx.fillStyle = pDist < 165
          ? `rgba(255, 244, 214, ${(0.95 * breathe).toFixed(2)})`
          : `rgba(240, 214, 156, ${(0.56 * breathe).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw racing electrical synaptic sparks
      for (let k = pulses.length - 1; k >= 0; k--) {
        const p = pulses[k];
        p.t += p.speed;
        if (p.t >= 1) {
          pulses.splice(k, 1);
          continue;
        }
        const na = nodes[p.a];
        const nb = nodes[p.b];
        if (!na || !nb) {
          pulses.splice(k, 1);
          continue;
        }
        const x = na.x + (nb.x - na.x) * p.t;
        const y = na.y + (nb.y - na.y) * p.t;

        const g = ctx.createRadialGradient(x, y, 0.5, x, y, 8);
        if (p.crimson) {
          g.addColorStop(0, "rgba(255, 215, 210, 0.95)");
          g.addColorStop(0.4, "rgba(198, 55, 42, 0.65)");
          g.addColorStop(1, "rgba(198, 55, 42, 0)");
        } else {
          g.addColorStop(0, "rgba(255, 250, 232, 0.98)");
          g.addColorStop(0.4, "rgba(240, 214, 156, 0.65)");
          g.addColorStop(1, "rgba(207, 156, 73, 0)");
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    }

    const hero = $(".hero");
    hero?.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
    });
    hero?.addEventListener("pointerleave", () => {
      pointer.x = -999;
      pointer.y = -999;
    });

    if ("IntersectionObserver" in window && hero) {
      new IntersectionObserver(
        (entries) => {
          inView = entries[0].isIntersecting;
          if (inView && !rafId) draw();
        },
        { threshold: 0.05 }
      ).observe(hero);
    }

    resize();
    window.addEventListener("resize", resize);
    draw();
  }

  // ---------- 3D Flippable Book + Holographic Foil Glare ----------
  function initBook3D() {
    const stage = $("#bookStage");
    const book = $("#book3d");
    const glare = $("#bookGlare");
    const flipBtn = $("#btnFlipBook");
    const flipLabel = $("#flipLabel");
    if (!stage || !book) return;

    let isFlipped = false;

    function toggleFlip() {
      isFlipped = !isFlipped;
      book.classList.remove("tilting");
      book.style.transform = "";
      book.classList.toggle("flipped", isFlipped);
      if (flipLabel) {
        flipLabel.textContent = isFlipped ? "Girar 3D · Volver a portada" : "Girar 3D · Ver contraportada";
      }
      track("cta_click", { source: isFlipped ? "book_3d_flip_back" : "book_3d_flip_front" });
    }

    flipBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFlip();
    });
    book.addEventListener("click", toggleFlip);

    if (REDUCED_MOTION) return;

    stage.addEventListener("pointermove", (e) => {
      if (window.innerWidth < 960) return;
      const rect = stage.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const x = nx - 0.5;
      const y = ny - 0.5;

      const baseY = isFlipped ? 180 : -11;
      const rotY = baseY + x * 28;
      const rotX = 4 - y * 16;

      book.classList.add("tilting");
      book.style.transform = `rotateY(${rotY.toFixed(1)}deg) rotateX(${rotX.toFixed(1)}deg) translateY(-5px)`;

      if (glare) {
        glare.style.setProperty("--gx", `${(nx * 100).toFixed(1)}%`);
        glare.style.setProperty("--gy", `${(ny * 100).toFixed(1)}%`);
      }
    });

    stage.addEventListener("pointerleave", () => {
      book.classList.remove("tilting");
      book.style.transform = "";
    });
  }

  // ---------- Animated Count-Up Hero Stats ----------
  function initCountUps() {
    const els = $$("[data-count]");
    if (!els.length || REDUCED_MOTION) return;
    els.forEach((el) => {
      const target = Number(el.dataset.count) || 0;
      const dur = 1100;
      const start = performance.now() + 350;
      function step(now) {
        if (now < start) return requestAnimationFrame(step);
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = String(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      }
      el.textContent = "0";
      requestAnimationFrame(step);
    });
  }

  // ---------- Global Cursor Spotlight Cards + Magnetic CTA Buttons ----------
  function initCursorEffects() {
    if (REDUCED_MOTION) return;

    document.addEventListener(
      "pointermove",
      (e) => {
        if (window.innerWidth < 900) return;
        const card = e.target.closest?.(".spotlight-card");
        if (card) {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${(e.clientX - r.left).toFixed(1)}px`);
          card.style.setProperty("--my", `${(e.clientY - r.top).toFixed(1)}px`);
        }
      },
      { passive: true }
    );

    $$(".magnetic").forEach((btn) => {
      btn.addEventListener("pointermove", (e) => {
        if (window.innerWidth < 960) return;
        const r = btn.getBoundingClientRect();
        const dx = ((e.clientX - r.left) / r.width - 0.5) * 10;
        const dy = ((e.clientY - r.top) / r.height - 0.5) * 7;
        btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${(dy - 2).toFixed(1)}px, 0)`;
      });
      btn.addEventListener("pointerleave", () => {
        btn.style.transform = "";
      });
    });
  }

  // ---------- Scroll UX: Progress Hairline, Sticky Bar, Bulletproof Reveals ----------
  function initScrollUX() {
    const bar = $("#scrollProgress");
    const nav = $("#navbar");
    const stickyBar = $("#stickyBar");
    const pricingEl = $("#precios");
    let pricingVisible = false;

    if ("IntersectionObserver" in window && pricingEl) {
      new IntersectionObserver(
        (entries) => {
          pricingVisible = entries[0].isIntersecting;
          updateSticky();
        },
        { threshold: 0.12 }
      ).observe(pricingEl);
    }

    function updateSticky() {
      if (!stickyBar) return;
      const shouldShow = !isUnlocked() && window.scrollY > 560 && !pricingVisible;
      stickyBar.classList.toggle("visible", shouldShow);
      stickyBar.setAttribute("aria-hidden", shouldShow ? "false" : "true");
    }

    function onScroll() {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0;
      if (bar) bar.style.width = `${pct.toFixed(1)}%`;
      if (nav) nav.classList.toggle("scrolled", window.scrollY > 24);
      updateSticky();
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    const reveals = $$(".reveal");
    function revealVisible() {
      const vh = window.innerHeight || 900;
      reveals.forEach((el) => {
        if (el.classList.contains("in")) return;
        const r = el.getBoundingClientRect();
        if (r.top < vh + 120) el.classList.add("in");
      });
    }
    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              obs.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.01, rootMargin: "0px 0px 80px 0px" }
      );
      reveals.forEach((el) => obs.observe(el));
      window.addEventListener("hashchange", () => setTimeout(revealVisible, 120));
      setTimeout(revealVisible, 160);
    } else {
      reveals.forEach((el) => el.classList.add("in"));
    }
  }

  // ---------- CRO Hook #1: Live 10-Second Cognitive Illusion (Smart Silent Reaction Tracker + Rich Verdict Card) ----------
  function initCognitiveIllusion() {
    const promptEl = $("#illusionPrompt");
    const resultEl = $("#illusionResult");
    const timerEl = $("#illusionTimer");
    const sectionEl = $("#prueba-mente");
    if (!promptEl || !resultEl) return;

    let stage = 1;
    let enteredAt = null;
    let answered = false;

    function resetReactionClock() {
      answered = false;
      enteredAt = performance.now();
      if (timerEl) {
        timerEl.classList.remove("stopped", "is-right");
        timerEl.textContent = "⚡ Reflejo mental · Listo";
      }
    }

    function renderStage(num, startNow = false) {
      stage = num;
      resultEl.hidden = true;
      resultEl.classList.remove("res-right");
      if (num === 1) {
        promptEl.innerHTML = `
          <div class="illusion-q-badge">Prueba 1 de 2 • Sistema 1 vs. Sistema 2 (Frederick, 2005)</div>
          <p class="illusion-question">
            Un bate y una pelota cuestan <strong>1,10 €</strong> en total. El bate cuesta <strong>1,00 € más</strong> que la pelota. ¿Cuánto cuesta la pelota?
          </p>
          <div class="illusion-options">
            <button class="illusion-opt" data-illusion-ans="0.10" type="button">0,10 €</button>
            <button class="illusion-opt" data-illusion-ans="0.05" type="button">0,05 €</button>
            <button class="illusion-opt" data-illusion-ans="0.15" type="button">0,15 €</button>
          </div>
        `;
      } else {
        promptEl.innerHTML = `
          <div class="illusion-q-badge">Prueba 2 de 2 • Sesgo de confirmación (Wason, 1960)</div>
          <p class="illusion-question">
            La serie <strong>2, 4, 6</strong> cumple una regla oculta. Solo tienes un intento para poner a prueba tu hipótesis antes de adivinarla. ¿Qué trío probarías?
          </p>
          <div class="illusion-options">
            <button class="illusion-opt" data-illusion-ans="8-10-12" type="button">8, 10, 12</button>
            <button class="illusion-opt" data-illusion-ans="1-2-3" type="button">1, 2, 3</button>
            <button class="illusion-opt" data-illusion-ans="14-16-18" type="button">14, 16, 18</button>
          </div>
        `;
      }

      $$(".illusion-opt", promptEl).forEach((btn) => {
        btn.addEventListener("click", (e) => handleAnswer(btn, e));
      });
      if (startNow) resetReactionClock();
    }

    function handleAnswer(btn, evt) {
      answered = true;
      const rawSec = enteredAt ? Math.max(0.5, (performance.now() - enteredAt) / 1000) : 2.4;
      const isLongPause = rawSec > 25;
      const elapsedTxt = isLongPause ? "modo analítico" : `${rawSec.toFixed(1).replace(".", ",")} s`;

      const ans = btn.dataset.illusionAns;
      const opts = $$(".illusion-opt", promptEl);
      opts.forEach((b) => { b.disabled = true; });

      const correct = stage === 1 ? ans === "0.05" : ans === "1-2-3";
      btn.classList.add(correct ? "picked-right" : "picked-trap");
      if (!correct) {
        const rightKey = stage === 1 ? "0.05" : "1-2-3";
        opts.find((b) => b.dataset.illusionAns === rightKey)?.classList.add("picked-right");
      } else {
        spawnGoldBurst(evt.clientX, evt.clientY, 30);
      }

      if (timerEl) {
        timerEl.classList.toggle("is-right", correct);
        timerEl.classList.toggle("stopped", !correct);
        timerEl.textContent = isLongPause
          ? (correct ? "✓ Modo analítico · Sistema 2" : "⚡ Atajo mental · Sistema 1")
          : (correct ? `✓ Sistema 2 en ${elapsedTxt}` : `⚡ Sistema 1 en ${elapsedTxt}`);
      }

      track("illusion_try", { test: stage === 1 ? "bat_ball" : "wason_246", answer: ans, reaction_s: Number(Math.min(rawSec, 30).toFixed(1)) });

      resultEl.classList.toggle("res-right", correct);

      if (stage === 1) {
        resultEl.innerHTML = `
          <div class="ir-head">
            <div class="ir-icon" aria-hidden="true">${correct ? "✓" : "⚡"}</div>
            <div class="ir-head-text">
              <strong>${correct ? "¡Frenaste a tiempo el piloto automático!" : "Tu Sistema 1 secuestró tu certeza al instante"}</strong>
              <span>${isLongPause ? "Procesamiento analítico detectado" : `Tu tiempo de reacción: ${elapsedTxt}`} • Experimento Harvard / MIT / Princeton</span>
            </div>
          </div>

          <div class="ir-compare-grid">
            <div class="ir-box wrong">
              <small>✕ Trampa intuitiva (Sistema 1)</small>
              <strong>0,10 € + 1,10 € = 1,20 €</strong> — llega con sensación de certeza total.
            </div>
            <div class="ir-box right">
              <small>✓ Cálculo real (Sistema 2)</small>
              <strong>0,05 € + 1,05 € = 1,10 €</strong> — la pelota cuesta 5 céntimos.
            </div>
          </div>

          <div class="ir-stat-meter">
            <div class="ir-stat-meta">
              <span>Estudiantes de Harvard, Princeton y MIT que fallan esta pregunta</span>
              <strong>~50%</strong>
            </div>
            <div class="ir-stat-track"><div class="ir-stat-fill" style="width:50%"></div></div>
          </div>

          <p class="ir-bridge">
            «Si una resta de 1,10 € engaña así a tu mente en segundos, imagina lo que hace tu piloto automático cada día con tu ansiedad, tus hábitos y tus límites.»
          </p>

          <div class="illusion-result-actions">
            <button class="btn btn-gold btn-sm" id="btnNextIllusion" type="button">Probar reto #2: Secuencia 2–4–6 →</button>
            <a href="#diagnostico" class="btn btn-outline-light btn-sm">Ir al Escáner Mental (45 s)</a>
          </div>
        `;
        resultEl.hidden = false;
        $("#btnNextIllusion")?.addEventListener("click", () => renderStage(2, true));
      } else {
        resultEl.innerHTML = `
          <div class="ir-head">
            <div class="ir-icon" aria-hidden="true">${correct ? "✓" : "⚡"}</div>
            <div class="ir-head-text">
              <strong>${correct ? "¡Pensamiento científico! Buscaste refutar tu hipótesis." : "Sesgo de confirmación capturado en directo"}</strong>
              <span>${isLongPause ? "Análisis completado" : `Tu tiempo de reacción: ${elapsedTxt}`} • Peter Wason (1960)</span>
            </div>
          </div>

          <div class="ir-compare-grid">
            <div class="ir-box wrong">
              <small>✕ Lo que hace el 80% (confirmar)</small>
              Probar <strong>8, 10, 12</strong> solo confirma tu suposición sin ponerla a prueba.
            </div>
            <div class="ir-box right">
              <small>✓ Regla oculta real</small>
              Era «cualquier 3 números crecientes»: solo <strong>1, 2, 3</strong> la descubre.
            </div>
          </div>

          <div class="ir-stat-meter">
            <div class="ir-stat-meta">
              <span>Personas que buscan pruebas para confirmar lo que ya creen</span>
              <strong>~80%</strong>
            </div>
            <div class="ir-stat-track"><div class="ir-stat-fill" style="width:80%"></div></div>
          </div>

          <p class="ir-bridge">
            «Por este mismo sesgo defendemos malas decisiones durante años. En los Capítulos 3 y 4 aprendes a desactivar el autocompletado mental.»
          </p>

          <div class="illusion-result-actions">
            <a href="#diagnostico" class="btn btn-primary btn-sm">Hacer mi Escáner Mental (45 s) →</a>
            <button class="btn btn-ghost btn-sm" id="btnResetIllusion" type="button">↺ Repetir prueba #1</button>
          </div>
        `;
        resultEl.hidden = false;
        $("#btnResetIllusion")?.addEventListener("click", () => renderStage(1, true));
      }
    }

    renderStage(1, false);

    // Silent viewport-aware reaction clock: starts fresh when viewing, resets cleanly if user scrolls away
    if ("IntersectionObserver" in window && sectionEl) {
      new IntersectionObserver(
        (entries) => {
          if (answered) return;
          if (entries[0].isIntersecting) {
            enteredAt = performance.now();
          } else {
            enteredAt = null;
          }
        },
        { threshold: 0.35 }
      ).observe(sectionEl);
    }
  }

  // ---------- CRO Hook #3: 45-Second Personalized Diagnostic Quiz + Animated 4-Axis SVG Neural Radar ----------
  const QUIZ_QUESTIONS = [
    {
      q: "Recibes 9 comentarios positivos y 1 crítica seca en un mensaje. ¿Qué ocurre en tu cabeza las horas siguientes?",
      opts: [
        { text: "Repaso esa única crítica en bucle incluso al acostarme", scores: { alarm: 3, energy: 1 } },
        { text: "Me bloqueo y pospongo la siguiente tarea importante", scores: { discipline: 3, alarm: 1 } },
        { text: "Dudo si hice algo mal y pido disculpas de más para calmar la tensión", scores: { boundaries: 3, alarm: 1 } },
        { text: "Me agota mentalmente y pierdo la concentración toda la tarde", scores: { energy: 3, alarm: 1 } }
      ]
    },
    {
      q: "Cuando tienes delante una tarea relevante pero incómoda, ¿cuál es tu guion más habitual?",
      opts: [
        { text: "Abro 15 pestañas, reviso el móvil y siento culpa al final del día", scores: { discipline: 3, energy: 1 } },
        { text: "Espero a sentir «motivación» o a que todo esté perfecto para empezar", scores: { discipline: 2, alarm: 2 } },
        { text: "Me interrumpen otros con «urgencias» y acabo haciendo lo suyo primero", scores: { boundaries: 3, discipline: 1 } },
        { text: "Llego sin energía cognitiva por dormir mal o llevar la cabeza saturada", scores: { energy: 3, discipline: 1 } }
      ]
    },
    {
      q: "Alguien te presiona con prisa («dime ahora»), culpa o un comentario pasivo-agresivo («solo era broma»). Tú…",
      opts: [
        { text: "Cedo en el momento y luego me arrepiento y me enfado conmigo", scores: { boundaries: 3 } },
        { text: "Me quedo en blanco por el estrés y tres horas después se me ocurre la respuesta perfecta", scores: { boundaries: 2, alarm: 2 } },
        { text: "Contengo la rabia hasta que otro día estallo por una pequeñez", scores: { alarm: 3, boundaries: 1 } },
        { text: "Me roba la calma y ya no logro rendir en lo mío ese día", scores: { energy: 2, boundaries: 2 } }
      ]
    },
    {
      q: "Son las 23:40 de un día cualquiera. ¿Qué describe mejor tu estado?",
      opts: [
        { text: "Con el móvil en la mano prometiéndome que mañana sí seré constante", scores: { discipline: 3, energy: 2 } },
        { text: "Cansado físicamente, pero con la cabeza acelerada repasando problemas", scores: { alarm: 3, energy: 2 } },
        { text: "Agotado de haber trabajado todo el día con la sensación de no haber avanzado", scores: { energy: 3, discipline: 1 } },
        { text: "Pensando en conversaciones pendientes o límites que no puse a tiempo", scores: { boundaries: 3, alarm: 1 } }
      ]
    },
    {
      q: "Si en los próximos 30 días pudieras instalar UN solo superpoder mental, ¿cuál elegirías primero?",
      opts: [
        { text: "Apagar la ansiedad anticipatoria y mantener la calma bajo presión", scores: { alarm: 3 } },
        { text: "Construir disciplina en piloto automático sin pelear con la fuerza de voluntad", scores: { discipline: 3 } },
        { text: "Poner límites firmes sin culpa y neutralizar manipulaciones al instante", scores: { boundaries: 3 } },
        { text: "Recuperar sueño profundo, foco de 90 minutos y aprendizaje ultrarrápido", scores: { energy: 3 } }
      ]
    }
  ];

  const QUIZ_PROFILES = {
    alarm: {
      badge: "Perfil detectado • Alarma Hiperactiva",
      title: "Tu mayor fuga: «Detector de Humo» sobreactivado",
      desc: "Tu cerebro confunde «tostadas quemadas» con incendios reales y consume tu batería emocional antes del mediodía. Necesitas calibrar tus frenos emocionales antes de exigirte más disciplina.",
      chapters: [1, 2, 5, 6]
    },
    discipline: {
      badge: "Perfil detectado • Contrato de Medianoche",
      title: "Tu mayor fuga: Depender de la fuerza de voluntad",
      desc: "Intentas ganar diez batallas diarias contra un entorno lleno de fricción negativa. Al aplicar la regla de los ±20 segundos, el micropaso de 5 min y la versión de crisis de 2 min, el cambio deja de doler.",
      chapters: [8, 9, 10, 12]
    },
    boundaries: {
      badge: "Perfil detectado • Límites Permeables",
      title: "Tu mayor fuga: Presión externa y desgaste relacional",
      desc: "Otros marcan tu agenda usando falsa urgencia, culpa o ambigüedad. Cuando tienes tus 20 fórmulas verbales y la regla de las 24 horas preparadas de antemano, recuperas horas y paz mental cada semana.",
      chapters: [17, 18, 19, 27]
    },
    energy: {
      badge: "Perfil detectado • Residuo Cognitivo",
      title: "Tu mayor fuga: Cerebro biológicamente saturado",
      desc: "Ninguna técnica mental rinde bien sobre deuda de sueño y cambios de pestaña cada 4 minutos. Ajustar la arquitectura del sueño, el bloque matinal de 60–90 min y el cierre del estrés multiplica tu claridad.",
      chapters: [21, 22, 23, 14]
    }
  };

  function buildRadarSvg(pcts) {
    // 4 axes: Top (alarm), Right (discipline), Bottom (boundaries), Left (energy)
    const cx = 90;
    const cy = 90;
    const maxR = 62;
    const pt = (angleDeg, pct) => {
      const rad = (angleDeg * Math.PI) / 180;
      const r = (pct / 100) * maxR;
      return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
    };
    const pTop = pt(-90, pcts.alarm);
    const pRight = pt(0, pcts.discipline);
    const pBottom = pt(90, pcts.boundaries);
    const pLeft = pt(180, pcts.energy);
    const poly = [pTop, pRight, pBottom, pLeft].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

    const rings = [0.33, 0.66, 1]
      .map((s) => {
        const r = maxR * s;
        return `<polygon points="${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}" fill="none" stroke="rgba(240,214,156,0.18)" stroke-width="1"/>`;
      })
      .join("");

    return `
      <svg class="radar-svg" viewBox="0 0 180 180" role="img" aria-label="Mapa neuronal de 4 ejes">
        ${rings}
        <line x1="${cx}" y1="${cy - maxR}" x2="${cx}" y2="${cy + maxR}" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <line x1="${cx - maxR}" y1="${cy}" x2="${cx + maxR}" y2="${cy}" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <polygon class="radar-poly" points="${poly}"/>
        ${[pTop, pRight, pBottom, pLeft].map((p) => `<circle class="radar-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4"/>`).join("")}
        <text x="90" y="16" text-anchor="middle" fill="#f0d69c" font-size="9.5" font-weight="700">ALARMA</text>
        <text x="174" y="93" text-anchor="end" fill="#f0d69c" font-size="9.5" font-weight="700">HÁBITOS</text>
        <text x="90" y="173" text-anchor="middle" fill="#f0d69c" font-size="9.5" font-weight="700">LÍMITES</text>
        <text x="6" y="93" text-anchor="start" fill="#f0d69c" font-size="9.5" font-weight="700">ENERGÍA</text>
      </svg>
    `;
  }

  function initQuiz() {
    const stage = $("#quizStage");
    if (!stage) return;

    let step = 0;
    let scores = { alarm: 0, discipline: 0, boundaries: 0, energy: 0 };
    const letters = ["A", "B", "C", "D"];

    function renderStep() {
      const item = QUIZ_QUESTIONS[step];
      const pct = Math.round(((step + 1) / QUIZ_QUESTIONS.length) * 100);
      stage.innerHTML = `
        <div class="quiz-progress-meta">
          <span>Pregunta ${step + 1} de ${QUIZ_QUESTIONS.length}</span>
          <span>${pct}% completado</span>
        </div>
        <div class="quiz-bar"><div class="quiz-bar-fill" style="width:${pct}%"></div></div>
        <h3 class="quiz-question">${esc(item.q)}</h3>
        <div class="quiz-options">
          ${item.opts
            .map(
              (o, i) => `
              <button class="quiz-opt" data-qopt="${i}" type="button">
                <span class="quiz-opt-letter">${letters[i]}</span>
                <span>${esc(o.text)}</span>
              </button>
            `
            )
            .join("")}
        </div>
      `;

      $$(".quiz-opt", stage).forEach((btn) => {
        btn.addEventListener("click", (evt) => {
          if (step === 0) track("quiz_start");
          const chosen = item.opts[Number(btn.dataset.qopt)];
          Object.entries(chosen.scores).forEach(([k, v]) => {
            scores[k] = (scores[k] || 0) + v;
          });
          step++;
          if (step < QUIZ_QUESTIONS.length) renderStep();
          else {
            renderResult();
            spawnGoldBurst(evt.clientX, evt.clientY, 46);
          }
        });
      });
    }

    function renderResult() {
      const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
      const topKey = ranked[0][0];
      const profile = QUIZ_PROFILES[topKey];
      const maxPossible = Math.max(8, ranked[0][1]);

      track("quiz_complete", { primary_leak: topKey });

      const pcts = {
        alarm: Math.min(96, Math.max(28, Math.round(((scores.alarm || 0) / maxPossible) * 92))),
        discipline: Math.min(96, Math.max(28, Math.round(((scores.discipline || 0) / maxPossible) * 92))),
        boundaries: Math.min(96, Math.max(28, Math.round(((scores.boundaries || 0) / maxPossible) * 92))),
        energy: Math.min(96, Math.max(28, Math.round(((scores.energy || 0) / maxPossible) * 92)))
      };

      const axisMeta = [
        { key: "alarm", label: "Alarma / Detector de humo" },
        { key: "discipline", label: "Voluntad y entorno" },
        { key: "boundaries", label: "Límites y defensa" },
        { key: "energy", label: "Sueño y foco profundo" }
      ];

      const recChapters = profile.chapters
        .map((cid) => CHAPTERS.find((c) => c.id === cid))
        .filter(Boolean);

      stage.innerHTML = `
        <div class="quiz-result-grid">
          <div>
            <span class="quiz-profile-badge">${esc(profile.badge)}</span>
            <h3 class="quiz-res-title">${esc(profile.title)}</h3>
            <p class="quiz-res-desc">${esc(profile.desc)}</p>

            <div class="radar-wrap">
              ${buildRadarSvg(pcts)}
              <div class="axis-list">
                ${axisMeta
                  .map(
                    (ax) => `
                    <div>
                      <div class="axis-meta">
                        <span>${esc(ax.label)}</span>
                        <strong>${pcts[ax.key]}%</strong>
                      </div>
                      <div class="axis-track"><div class="axis-fill" style="width:${pcts[ax.key]}%"></div></div>
                    </div>
                  `
                  )
                  .join("")}
              </div>
            </div>
            <button class="quiz-reset-btn" id="btnQuizRestart" type="button">↺ Repetir escáner</button>
          </div>

          <div class="quiz-plan-box">
            <h4>Tu hoja de ruta prioritaria en SenaryoX</h4>
            <div class="rec-ch-list">
              ${recChapters
                .map(
                  (c) => `
                  <button class="rec-ch-item" data-jump-ch="${c.id}" type="button">
                    <span class="rec-ch-num">Cap. ${c.id}</span>
                    <div>
                      <strong>${esc(c.title)}</strong>
                      <small>${isChapterUnlocked(c.id) ? "✓ Abierto en muestra gratis — clic para leer" : "🔒 Vista previa disponible — clic para explorar"}</small>
                    </div>
                  </button>
                `
                )
                .join("")}
            </div>
            <div class="quiz-res-actions">
              <button class="btn btn-primary btn-lg btn-block btn-shimmer" data-open-checkout="complete" type="button">
                Desbloquear mi protocolo completo (€24,90) →
              </button>
              <button class="btn btn-outline-light btn-sm btn-block" id="btnQuizReadCh1" type="button">
                Leer primero el Capítulo 1 gratis
              </button>
            </div>
            <div class="quiz-share-box">
              <span class="quiz-share-label">Comparte tu mapa neuronal</span>
              <div class="quiz-share-btns">
                <button class="btn btn-story-png" id="btnDownloadStory" type="button">📸 Guardar Story PNG</button>
                <a class="btn btn-whatsapp" id="btnShareWa" href="#" target="_blank" rel="noopener">📲 Retar en WhatsApp</a>
              </div>
            </div>
          </div>
        </div>
      `;

      bindCheckoutTriggers(stage);
      $("#btnDownloadStory")?.addEventListener("click", (evt) => {
        track("quiz_share_png", { primary_leak: topKey });
        spawnGoldBurst(evt.clientX, evt.clientY, 26);
        downloadProfileCard(profile, pcts);
      });
      const waBtn = $("#btnShareWa");
      if (waBtn) {
        const waText = `Acabo de hacer el Escáner Mental de 45 s de SenaryoX y me salió: «${profile.title}» (Alarma ${pcts.alarm}%, Hábitos ${pcts.discipline}%, Límites ${pcts.boundaries}%, Energía ${pcts.energy}%). Hazlo tú a ver cuál es tu fuga mental: https://senaryox.pages.dev/?utm_source=whatsapp&utm_medium=share&utm_campaign=quiz_viral#diagnostico`;
        waBtn.href = `https://wa.me/?text=${encodeURIComponent(waText)}`;
        waBtn.addEventListener("click", () => track("quiz_share_whatsapp", { primary_leak: topKey }));
      }
      $$("[data-jump-ch]", stage).forEach((b) => {
        b.addEventListener("click", () => {
          openChapter(Number(b.dataset.jumpCh));
          $("#lector")?.scrollIntoView({ behavior: "smooth" });
        });
      });
      $("#btnQuizReadCh1")?.addEventListener("click", () => {
        openChapter(1);
        $("#lector")?.scrollIntoView({ behavior: "smooth" });
      });
      $("#btnQuizRestart")?.addEventListener("click", () => {
        step = 0;
        scores = { alarm: 0, discipline: 0, boundaries: 0, energy: 0 };
        renderStep();
      });
    }

    renderStep();
  }

  // ---------- Ethical Persistent 24h Launch Window Timer ----------
  function initLaunchCountdown() {
    const elTop = $("#launchCountdown");
    const elPrice = $("#pricingCountdown");
    if (!elTop && !elPrice) return;

    const KEY = "senaryox_launch_window_v1";
    let exp = Number(localStorage.getItem(KEY) || 0);
    const now = Date.now();
    if (!exp || exp < now) {
      exp = now + 24 * 60 * 60 * 1000 - 17 * 60 * 1000; // 23h 43m persistent per visitor
      try { localStorage.setItem(KEY, String(exp)); } catch {}
    }

    function tick() {
      const rem = Math.max(0, exp - Date.now());
      if (rem <= 0) {
        if (elTop) elTop.textContent = "✦ Oferta activa hoy";
        if (elPrice) elPrice.textContent = "hoy";
        return;
      }
      const h = String(Math.floor(rem / 3600000)).padStart(2, "0");
      const m = String(Math.floor((rem % 3600000) / 60000)).padStart(2, "0");
      const s = String(Math.floor((rem % 60000) / 1000)).padStart(2, "0");
      const txt = `${h}:${m}:${s}`;
      if (elTop) elTop.textContent = `⏳ ${txt}`;
      if (elPrice) elPrice.textContent = txt;
    }

    tick();
    setInterval(tick, 1000);
  }

  // ---------- CRO Trap #13: Luxury 2-Page Open Book Spread ("Ojea el interior") ----------
  const BOOK_SPREADS = [
    {
      leftHead: "PARTE I · COMPRENDE TU MENTE",
      leftPage: "18",
      leftTitle: "El detector de humo en tu cabeza",
      leftBody:
        "Nueve elogios en una reunión y una sola crítica. De vuelta a casa solo repites la crítica palabra por palabra. Randolph Nesse (2005) llamó a esto el principio del detector de humo: la evolución calibró tu ansiedad para preferir 100 falsas alarmas antes que pasar por alto un único peligro real.",
      calloutTitle: "Fig. 1.1 · Doble vía ante amenazas (LeDoux, 1996)",
      calloutText: "Vía rápida (milisegundos): Mensaje seco → Tálamo → Amígdala → Adrenalina. Vía lenta: Corteza prefrontal → Comprobación de hechos: «Es una tostada, no un incendio».",
      rightHead: "CAPÍTULO 1 · PROTOCOLO PRÁCTICO",
      rightPage: "19",
      rightTitle: "Cómo desactivar falsas alarmas en 30 segundos",
      cards: [
        { k: "Autosabotaje", v: "Pulir detalles meses («aún no es perfecto») para evitar el juicio." },
        { k: "Escenario maduro", v: "Publicar versión mínima viable en fecha y medir hechos reales." }
      ],
      bullets: [
        "Etiqueta cada pico de ansiedad como «Tostada» o «Incendio real».",
        "Tras cualquier crítica, anota los aciertos con el mismo detalle.",
        "Recuerda 3 fracasos pasados y anota cuánto tardaste en superarlos."
      ]
    },
    {
      leftHead: "PARTE III · CONSTRUYE DISCIPLINA",
      leftPage: "112",
      leftTitle: "El mito de la batería de fuerza de voluntad",
      leftBody:
        "Durante décadas creíste que fallabas al anochecer porque tu «fuerza de voluntad se agotaba». Pero cuando 23 laboratorios y 2.141 personas replicaron el estudio clásico (Hagger et al., 2016), el efecto real dio prácticamente cero. Las personas constantes no ganan diez batallas diarias: diseñan su entorno para no librarlas.",
      calloutTitle: "Regla de los ±20 segundos (Shawn Achor)",
      calloutText: "Añadir 20 segundos de fricción a una distracción (móvil en otra habitación) reduce el impulso de forma drástica; quitar 20 segundos a un buen hábito dispara su ejecución automática.",
      rightHead: "CAPÍTULO 9 · INGENIERÍA DE ENTORNO",
      rightPage: "113",
      rightTitle: "Arquitectura sin lucha interna",
      cards: [
        { k: "Barrera (+20 s)", v: "Cargador fuera del dormitorio y redes cerradas en navegador." },
        { k: "Rampa (−20 s)", v: "Libro abierto o documento listo la noche anterior en 1 clic." }
      ],
      bullets: [
        "Sustituye promesas de medianoche por la fórmula «Cuando X → haré Y».",
        "Define tu versión de crisis de 2 minutos para nunca fallar 2 días seguidos.",
        "Usa la tarjeta interactiva de 66 días en el Cuaderno de la Parte VIII."
      ]
    },
    {
      leftHead: "PARTE V · DEFENSA ANTE MANIPULACIONES",
      leftPage: "198",
      leftTitle: "Gaslighting y montaña rusa emocional",
      leftBody:
        "Las manipulaciones más eficaces no usan gritos: usan refuerzo intermitente (calor y frialdad impredecibles), falsa urgencia y reescritura de hechos («estás exagerando, yo nunca dije eso»). Bajo cortisol alto tu corteza prefrontal se frena y dudas de tu propia memoria.",
      calloutTitle: "Antídoto verificado · Diario seco de hechos",
      calloutText: "Cuando alguien distorsiona lo acordado, no debatas emociones: anota fecha, cita textual y acuerdo en 3 líneas. Los hechos escritos desactivan la duda en segundos.",
      rightHead: "CAPÍTULOS 17–19 · BLINDAJE VERBAL",
      rightPage: "199",
      rightTitle: "Límites serenos sin excusas ni culpa",
      cards: [
        { k: "Falsa urgencia", v: "«Si necesitas respuesta ahora es no; hasta mañana lo valoro con calma.»" },
        { k: "Agresividad pasiva", v: "«Explícame exactamente qué querías decir con esa frase, por favor.»" }
      ],
      bullets: [
        "Aplica la Regla de las 24 horas ante cualquier decisión bajo presión.",
        "Usa la técnica del disco rayado sin justificarte de más.",
        "Copia las 20 fórmulas verbales listas de la biblioteca interactiva."
      ]
    },
    {
      leftHead: "PARTE VI · SUEÑO, FOCO Y ENERGÍA",
      leftPage: "274",
      leftTitle: "Limpieza nocturna del sistema glinfático",
      leftBody:
        "Dormir 6 horas durante diez días deteriora tu atención y freno emocional igual que llevar 48 horas sin dormir —y lo peligroso es que subjetivamente crees estar rindiendo bien (Van Dongen et al., 2003; Walker, 2017). Durante el sueño profundo el cerebro limpia desechos metabólicos acumulados.",
      calloutTitle: "Residuo de atención (Sophie Leroy, 2009)",
      calloutText: "Cada vez que miras un mensaje a mitad de una tarea, una fracción de tu memoria operativa queda atrapada 23 minutos. Un bloque limpio de 60–90 min equivale a 4 horas fragmentadas.",
      rightHead: "CAPÍTULOS 21–22 · PROTOCOLO BIOLÓGICO",
      rightPage: "275",
      rightTitle: "Tu protocolo diario de energía cerebral",
      cards: [
        { k: "Mañana", v: "15 min de luz natural real + retrasar el primer café 60 minutos." },
        { k: "Noche", v: "Corte de cafeína 9 h antes + dormitorio fresco (~19 °C) sin móvil." }
      ],
      bullets: [
        "Protege un bloque matinal de 60–90 min con móvil fuera de la vista.",
        "Cierra el ciclo de estrés con 25 min de caminata o suspiros fisiológicos.",
        "Registra tus 4 pilares diarios en el Tracker de 30 días."
      ]
    }
  ];

  function initOpenBookSpread() {
    const box = $("#openBookSpread");
    const tabs = $$(".sp-tab");
    if (!box || !tabs.length) return;

    function render(idx) {
      const sp = BOOK_SPREADS[idx] || BOOK_SPREADS[0];
      tabs.forEach((t, i) => t.classList.toggle("active", i === idx));

      box.style.animation = "none";
      void box.offsetWidth;
      box.style.animation = "";

      box.innerHTML = `
        <div class="spread-page">
          <div>
            <div class="sp-running-head"><span>${esc(sp.leftHead)}</span><span>SENARYOX</span></div>
            <h3>${esc(sp.leftTitle)}</h3>
            <p>${esc(sp.leftBody)}</p>
            <div class="sp-callout">
              <strong>${esc(sp.calloutTitle)}</strong>
              <p>${esc(sp.calloutText)}</p>
            </div>
          </div>
          <div class="sp-page-foot"><span>Trabajar con la Mente</span><span>Pág. ${esc(sp.leftPage)}</span></div>
        </div>
        <div class="spread-page">
          <div>
            <div class="sp-running-head"><span>${esc(sp.rightHead)}</span><span>PROTOCOLO</span></div>
            <h3>${esc(sp.rightTitle)}</h3>
            <div class="sp-mini-grid">
              ${sp.cards.map((c) => `<div class="sp-mini-card"><strong>${esc(c.k)}</strong><div>${esc(c.v)}</div></div>`).join("")}
            </div>
            <ul class="sp-protocol-list">
              ${sp.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}
            </ul>
          </div>
          <div class="sp-page-foot"><span>148 referencias verificadas</span><span>Pág. ${esc(sp.rightPage)}</span></div>
        </div>
      `;
    }

    tabs.forEach((t) => {
      t.addEventListener("click", () => {
        const idx = Number(t.dataset.spread);
        render(idx);
        track("spread_view", { page_idx: idx + 1 });
      });
    });
    render(0);
  }

  // ---------- CRO Trap #12: Live Anti-Manipulation Chat Simulator ----------
  const SIM_SCENARIOS = [
    {
      sender: "Jefe / Cliente • 22:15",
      incoming: "Oye, necesito que dejes cerrado este informe HOY antes de dormir. Sé que es tarde, pero confío en que no nos falles.",
      weakReply: "Uf, vale… ahora mismo enciendo el portátil aunque esté agotado, perdona el retraso.",
      weakOutcome: "✕ Resultado habitual: pierdes tu sueño, aumentas tu cortisol y enseñas al otro que tu horario no tiene límites.",
      senaryoReply: "Anotado. Me pongo con ello mañana a las 10:00 según orden de prioridad.",
      senaryoOutcome: "✓ Fórmula #10 SenaryoX: proteges tu descanso y proyectas calma profesional sin justificarte ni pedir perdón."
    },
    {
      sender: "Colega en reunión • 11:40",
      incoming: "Bueno, al menos esta vez no tardaste una semana entera en entregarlo… jajaja, ¡no te pongas serio, era solo una broma!",
      weakReply: "Jaja ya… es que tuve mucho lío esta semana, lo siento si tardé un poco.",
      weakOutcome: "✕ Resultado habitual: te justificas ante un ataque disfrazado de humor y quedas a la defensiva delante del equipo.",
      senaryoReply: "Explícame exactamente qué querías decir con esa frase, por favor.",
      senaryoOutcome: "✓ Fórmula #3 SenaryoX: la aclaración literal neutraliza la agresividad pasiva al instante y devuelve la incomodidad al emisor."
    },
    {
      sender: "Cliente negociando • 16:05",
      incoming: "Me encanta tu propuesta, pero si me haces un 30% de descuento hoy mismo firmamos ahora; si no, lo cierro con otro.",
      weakReply: "Bueno, si firmamos hoy puedo intentar bajártelo un 25% y mantenemos todo igual…",
      weakOutcome: "✕ Resultado habitual: caes en la falsa urgencia, destruyes tu margen y sientas un precedente imposible de sostener.",
      senaryoReply: "Para bajar el presupuesto un 30% hay que recortar alcance. ¿Qué fases prefieres eliminar?",
      senaryoOutcome: "✓ Fórmula #11 SenaryoX: mantienes tu valor intacto y pasas la decisión racional al otro lado de la mesa."
    }
  ];

  function initChatSimulator() {
    const phone = $("#chatSimPhone");
    const tabs = $$(".sim-tab");
    const btnWeak = $("#btnSimHabitual");
    const btnPro = $("#btnSimSenaryo");
    if (!phone || !tabs.length) return;

    let idx = 0;
    let mode = "senaryo"; // default shows the jaw-dropping SenaryoX formula immediately!

    function render() {
      const sc = SIM_SCENARIOS[idx];
      tabs.forEach((t, i) => t.classList.toggle("active", i === idx));
      const isPro = mode === "senaryo";
      phone.innerHTML = `
        <div class="sim-phone-bar">
          <strong>${esc(sc.sender)}</strong>
          <span>${isPro ? "⚡ Modo SenaryoX" : "⚠ Reacción habitual"}</span>
        </div>
        <div class="sim-bubble incoming">${esc(sc.incoming)}</div>
        <div class="sim-bubble ${isPro ? "reply-senaryo" : "reply-weak"}">
          «${esc(isPro ? sc.senaryoReply : sc.weakReply)}»
        </div>
        <div class="sim-outcome ${isPro ? "good" : "bad"}">
          ${esc(isPro ? sc.senaryoOutcome : sc.weakOutcome)}
        </div>
      `;
    }

    tabs.forEach((t) => {
      t.addEventListener("click", () => {
        idx = Number(t.dataset.sim);
        mode = "senaryo";
        render();
        track("chat_sim_try", { scenario: idx + 1, mode });
      });
    });

    btnWeak?.addEventListener("click", () => {
      mode = "weak";
      render();
      track("chat_sim_try", { scenario: idx + 1, mode: "weak" });
    });

    btnPro?.addEventListener("click", (evt) => {
      mode = "senaryo";
      render();
      spawnGoldBurst(evt.clientX, evt.clientY, 22);
      track("chat_sim_try", { scenario: idx + 1, mode: "senaryo" });
    });

    render();
  }

  // ---------- CRO Trap #11: Interactive Loss-Aversion Calculator ----------
  function initLossCalculator() {
    const rHours = $("#rngHours");
    const rNights = $("#rngNights");
    const rRate = $("#rngRate");
    if (!rHours || !rNights || !rRate) return;

    let trackedCalc = false;

    function fmtInt(n) {
      return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    }

    function update(isUserInput = false) {
      const h = Number(rHours.value);
      const n = Number(rNights.value);
      const rate = Number(rRate.value);

      const hoursYear = h * 52;
      const workDays = Math.round(hoursYear / 8);
      const euroYear = hoursYear * rate;
      const nightsYear = n * 12;
      const pct = Math.max(0.1, (24.9 / Math.max(1, euroYear)) * 100);

      $("#valHours").textContent = `${h} h/sem`;
      $("#valNights").textContent = `${n} noches/mes`;
      $("#valRate").textContent = `€${rate} / h`;

      $("#outHoursYear").textContent = `${fmtInt(hoursYear)} h`;
      $("#outWorkDays").textContent = `${workDays} jornadas`;
      $("#outEuroYear").textContent = `€${fmtInt(euroYear)}`;
      $("#barCostLabel").textContent = `€${fmtInt(euroYear)}`;
      $("#outPctRatio").textContent = `${pct.toFixed(1).replace(".", ",")}%`;
      $("#barBookRatio").style.width = `${Math.min(18, Math.max(2.5, pct * 2.5)).toFixed(1)}%`;
      $("#outNightsYear").textContent = `${nightsYear} noches al año`;

      const cta = $("#btnCalcCta");
      if (cta) cta.textContent = `Recuperar mis ${fmtInt(hoursYear)} h/año por €24,90 →`;

      if (isUserInput && !trackedCalc) {
        trackedCalc = true;
        track("loss_calc_interact", { hours_year: hoursYear, euro_year: euroYear });
      }
    }

    [rHours, rNights, rRate].forEach((el) => el.addEventListener("input", () => update(true)));
    update(false);
  }

  // ---------- 60-Second Neural Spanish Audiobook Preview Player ----------
  function initAudioPreview() {
    const card = $("#audioPreviewCard");
    const wave = $("#audioWave");
    const btnPlay = $("#btnAudioToggle");
    const btnRestart = $("#btnAudioRestart");
    const timeEl = $("#audioTime");
    const fillEl = $("#audioProgressFill");
    const progressTrack = $(".ap-progress", card);
    const capEl = $("#audioCaption");
    if (!card || !wave || !btnPlay) return;

    const AUDIO_CUES = [
      { t: 0.0, text: "Eres capaz de transformar casi todo en tu forma de pensar, sentir y actuar." },
      { t: 5.7, text: "Y la razón por la que aún no lo has hecho tiene muy poco que ver con la fuerza de voluntad." },
      { t: 10.9, text: "Imagina a dos personas que se hacen la misma promesa una misma noche: empezar un proyecto importante, o mantener la calma en una conversación difícil." },
      { t: 20.5, text: "Un mes después, una ya lo ha logrado sin épica diaria." },
      { t: 24.7, text: "La otra sigue despierta a las 23:40, con el brillo del móvil al mínimo, repitiéndose exactamente la misma promesa." },
      { t: 33.1, text: "Llamémoslo el contrato de medianoche: un trato que firmas con tu versión de mañana, justo en el momento en que menos energía tienes para cumplirlo." },
      { t: 42.2, text: "La persona que cumple su palabra casi nunca pelea contra su mente; trabaja junto a ella, porque comprendió cómo funciona el sistema." },
      { t: 50.9, text: "Te entregaron la máquina más compleja que poseerás jamás, pero olvidaron adjuntar el manual de usuario." },
      { t: 57.6, text: "Bienvenido a SenaryoX." }
    ];

    const heights = [28, 46, 70, 52, 86, 62, 95, 48, 76, 88, 42, 68, 92, 58, 80, 44, 72, 96, 60, 82, 50, 74, 88, 56, 40, 32];
    wave.innerHTML = heights
      .map((h, i) => `<span class="wave-bar" style="--h:${h}%;--spd:${(0.65 + (i % 5) * 0.14).toFixed(2)}s"></span>`)
      .join("");
    const bars = $$(".wave-bar", wave);

    const DEFAULT_DUR = 60.4;
    const audio = new Audio("assets/senaryox-preview-es.mp3");
    audio.preload = "metadata";

    let playing = false;
    let rafId = null;
    let lastCueIdx = -1;

    function fmtTime(sec) {
      const s = Math.max(0, Math.floor(sec));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }

    function syncCaption(curSec) {
      if (!capEl) return;
      let idx = 0;
      for (let i = AUDIO_CUES.length - 1; i >= 0; i--) {
        if (curSec >= AUDIO_CUES[i].t) {
          idx = i;
          break;
        }
      }
      if (idx !== lastCueIdx) {
        lastCueIdx = idx;
        capEl.textContent = `«${AUDIO_CUES[idx].text}»`;
      }
    }

    function updateProgress(ratio, curSec, totalSec) {
      const clamped = Math.max(0, Math.min(1, ratio));
      if (fillEl) fillEl.style.width = `${(clamped * 100).toFixed(2)}%`;
      if (timeEl) timeEl.textContent = `${fmtTime(curSec)} / ${fmtTime(totalSec)}`;
      const lit = Math.round(clamped * bars.length);
      bars.forEach((b, i) => b.classList.toggle("played", i < lit));
    }

    function stopRaf() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function tickSmooth() {
      if (!playing) {
        rafId = null;
        return;
      }
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : DEFAULT_DUR;
      const cur = audio.currentTime || 0;
      updateProgress(cur / dur, cur, dur);
      syncCaption(cur);
      rafId = requestAnimationFrame(tickSmooth);
    }

    audio.addEventListener("loadedmetadata", () => {
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : DEFAULT_DUR;
      updateProgress(audio.currentTime / dur, audio.currentTime, dur);
    });

    audio.addEventListener("ended", () => {
      playing = false;
      stopRaf();
      card.classList.remove("playing");
      btnPlay.textContent = "▶";
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : DEFAULT_DUR;
      updateProgress(1, dur, dur);
      if (capEl) capEl.textContent = "Fin del extracto. Continúa leyendo los Capítulos 1 y 2 gratis abajo ↓";
      track("audio_preview_complete", { mode: "neural_mp3_es" });
    });

    function seekToEvent(e, container) {
      const rect = container.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : DEFAULT_DUR;
      audio.currentTime = ratio * dur;
      lastCueIdx = -1;
      updateProgress(ratio, audio.currentTime, dur);
      syncCaption(audio.currentTime);
    }

    progressTrack?.addEventListener("click", (e) => seekToEvent(e, progressTrack));
    wave.addEventListener("click", (e) => seekToEvent(e, wave));

    btnPlay.addEventListener("click", () => {
      if (playing) {
        playing = false;
        stopRaf();
        audio.pause();
        card.classList.remove("playing");
        btnPlay.textContent = "▶";
        return;
      }

      if (audio.ended || (audio.duration && audio.currentTime >= audio.duration - 0.15)) {
        audio.currentTime = 0;
        lastCueIdx = -1;
      }

      audio.play()
        .then(() => {
          playing = true;
          card.classList.add("playing");
          btnPlay.textContent = "❚❚";
          syncCaption(audio.currentTime);
          stopRaf();
          rafId = requestAnimationFrame(tickSmooth);
          track("audio_preview_play", { mode: "neural_mp3_es" });
        })
        .catch(() => {
          showToast("No se pudo reproducir el audio. Intenta pulsar de nuevo.");
        });
    });

    btnRestart?.addEventListener("click", () => {
      audio.currentTime = 0;
      lastCueIdx = -1;
      if (!playing) {
        btnPlay.click();
      } else {
        syncCaption(0);
      }
    });

    window.addEventListener("beforeunload", () => {
      stopRaf();
      audio.pause();
    });
  }

  // ---------- Viral 1080x1920 Story PNG Generator for Quiz Results ----------
  function wrapCanvasText(ctx, text, x, y, maxW, lineH) {
    const words = text.split(" ");
    let line = "";
    let cy = y;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, cy);
        line = words[i];
        cy += lineH;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, cy);
    return cy + lineH;
  }

  function downloadProfileCard(profile, pcts) {
    const c = document.createElement("canvas");
    c.width = 1080;
    c.height = 1920;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    // Deep obsidian editorial background
    const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
    bg.addColorStop(0, "#070b12");
    bg.addColorStop(0.5, "#11192a");
    bg.addColorStop(1, "#06090f");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1080, 1920);

    // Subtle gold & crimson ambient glow
    const g1 = ctx.createRadialGradient(840, 420, 20, 840, 420, 520);
    g1.addColorStop(0, "rgba(207,156,73,0.24)");
    g1.addColorStop(1, "rgba(207,156,73,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, 1080, 1920);

    const g2 = ctx.createRadialGradient(220, 1450, 20, 220, 1450, 480);
    g2.addColorStop(0, "rgba(198,55,42,0.2)");
    g2.addColorStop(1, "rgba(198,55,42,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, 1080, 1920);

    // Luxury double editorial frame
    ctx.strokeStyle = "rgba(240,214,156,0.42)";
    ctx.lineWidth = 2;
    ctx.strokeRect(54, 54, 972, 1812);
    ctx.strokeStyle = "rgba(240,214,156,0.16)";
    ctx.lineWidth = 1;
    ctx.strokeRect(72, 72, 936, 1776);

    // Header brand
    ctx.textAlign = "center";
    ctx.fillStyle = "#f0d69c";
    ctx.font = "700 26px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("SENARYOX  •  ESCÁNER MENTAL 2026", 540, 165);

    // Profile badge pill
    ctx.fillStyle = "rgba(198,55,42,0.24)";
    ctx.strokeStyle = "rgba(248,113,113,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(190, 215, 700, 66, 33);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fecaca";
    ctx.font = "800 24px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText(profile.badge.toUpperCase(), 540, 256);

    // Main title
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 62px Georgia, serif";
    let nextY = wrapCanvasText(ctx, profile.title, 540, 380, 860, 76);

    // Crimson-gold divider
    const barG = ctx.createLinearGradient(420, 0, 660, 0);
    barG.addColorStop(0, "#c6372a");
    barG.addColorStop(1, "#f0d69c");
    ctx.fillStyle = barG;
    ctx.fillRect(420, nextY + 6, 240, 7);

    // 4-Axis Radar Diamond Chart
    const cx = 540;
    const cy = nextY + 340;
    const maxR = 230;
    const pt = (deg, pct) => {
      const rad = (deg * Math.PI) / 180;
      const r = (pct / 100) * maxR;
      return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
    };

    [0.33, 0.66, 1].forEach((s) => {
      const r = maxR * s;
      ctx.strokeStyle = "rgba(240,214,156,0.22)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.stroke();
    });

    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.moveTo(cx, cy - maxR); ctx.lineTo(cx, cy + maxR);
    ctx.moveTo(cx - maxR, cy); ctx.lineTo(cx + maxR, cy);
    ctx.stroke();

    const pTop = pt(-90, pcts.alarm);
    const pRight = pt(0, pcts.discipline);
    const pBottom = pt(90, pcts.boundaries);
    const pLeft = pt(180, pcts.energy);

    ctx.fillStyle = "rgba(207,156,73,0.32)";
    ctx.strokeStyle = "#f0d69c";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(pTop[0], pTop[1]);
    ctx.lineTo(pRight[0], pRight[1]);
    ctx.lineTo(pBottom[0], pBottom[1]);
    ctx.lineTo(pLeft[0], pLeft[1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    [pTop, pRight, pBottom, pLeft].forEach((p) => {
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#c6372a";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(p[0], p[1], 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Axis labels
    ctx.fillStyle = "#f0d69c";
    ctx.font = "800 26px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText(`ALARMA ${pcts.alarm}%`, cx, cy - maxR - 26);
    ctx.fillText(`LÍMITES ${pcts.boundaries}%`, cx, cy + maxR + 46);
    ctx.textAlign = "left";
    ctx.fillText(`HÁBITOS ${pcts.discipline}%`, cx + maxR + 24, cy + 8);
    ctx.textAlign = "right";
    ctx.fillText(`ENERGÍA ${pcts.energy}%`, cx - maxR - 24, cy + 8);

    // Description & Recommended chapters
    ctx.textAlign = "center";
    ctx.fillStyle = "#d5ddea";
    ctx.font = "400 32px Georgia, serif";
    wrapCanvasText(ctx, profile.desc, 540, cy + maxR + 135, 840, 46);

    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.strokeStyle = "rgba(240,214,156,0.34)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(120, 1525, 840, 110, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f0d69c";
    ctx.font = "700 24px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText(`CAPÍTULOS PRIORITARIOS: ${profile.chapters.map((n) => `Cap. ${n}`).join("  ·  ")}`, 540, 1590);

    // Footer viral CTA
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 30px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("¿Cuál es tu fuga mental? Haz el test gratis en 45 s", 540, 1735);
    ctx.fillStyle = "#f0d69c";
    ctx.font = "800 34px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("senaryox.pages.dev", 540, 1795);

    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "SenaryoX-Mi-Perfil-Mental.png";
    a.click();
    showToast("¡Tarjeta PNG (Instagram Story) descargada!");
  }

  // ---------- 30-Day Transformation Timeline ----------
  const TIMELINE_STAGES = [
    {
      beforeTitle: "Hoy (en piloto automático)",
      beforeItems: [
        "Te vas a dormir firmando promesas que sabes que romperás a las 08:00.",
        "Una crítica aislada secuestra tu humor durante toda la tarde.",
        "Intentas «tener más fuerza de voluntad» con el móvil a 20 cm de la mano."
      ],
      afterTitle: "Día 1 — Claridad inmediata",
      afterItems: [
        "Identificas tu mayor fuga energética en el diagnóstico de 8 sistemas.",
        "Aplicas la etiqueta «¿Tostada o incendio?» y el chequeo emocional de 3 segundos.",
        "Dejas de culparte por «falta de carácter» y ves el circuito exacto."
      ]
    },
    {
      beforeTitle: "Sin protocolo (Semana 1 típica)",
      beforeItems: [
        "Empiezas motivado el lunes y el jueves ya abandonaste por agotamiento.",
        "Duermes con pantallas hasta tarde y despiertas con niebla mental.",
        "Saltas de notificación en notificación cada 6 minutos."
      ],
      afterTitle: "Semana 1 — Calma biológica",
      afterItems: [
        "15 min de luz natural + hora fija y corte de cafeína limpian tu energía base (Cap. 21).",
        "El «vaso lleno» deja de desbordarse por pequeñeces al anochecer (Cap. 5).",
        "Conviertes nervios en entusiasmo en vez de reprimir emociones (Cap. 6)."
      ]
    },
    {
      beforeTitle: "Sin protocolo (Semana 2 típica)",
      beforeItems: [
        "Un solo día malo dispara el efecto «¡al diablo todo!» y rompe la racha.",
        "Procrastinas tareas clave durante días por miedo al borrador imperfecto.",
        "Relees notas durante horas y olvidas el 80% a los tres días."
      ],
      afterTitle: "Semana 2 — Disciplina sin fricción",
      afterItems: [
        "Instalas +20 s de barrera a distracciones y −20 s a tu hábito clave (Cap. 9).",
        "Tu versión de crisis de 2 minutos evita fallar dos días seguidos (Cap. 11).",
        "Un bloque matinal protegido de 60–90 min produce más que antes todo el día (Cap. 22)."
      ]
    },
    {
      beforeTitle: "Sin cambiar el sistema",
      beforeItems: [
        "Un mes después sigues en el mismo punto buscando otro vídeo motivacional.",
        "Sigues cediendo ante manipulaciones, prisas artificiales y culpa ajena.",
        "La frustración refuerza la historia mental de «yo nunca soy constante»."
      ],
      afterTitle: "Día 30 — Control y evidencia real",
      afterItems: [
        "Comparas tu Diagnóstico Día 1 vs. Día 30 con mejoras medibles en tu cuaderno.",
        "Usas las 20 fórmulas verbales con serenidad ante presión, gaslighting o descuentos.",
        "Tienes un sistema reutilizable para aprender cualquier habilidad en 7 días (Cap. 14)."
      ]
    }
  ];

  function initTimeline() {
    const tabs = $$(".tl-tab");
    const card = $("#timelineCard");
    if (!card || !tabs.length) return;

    function render(idx) {
      const st = TIMELINE_STAGES[idx] || TIMELINE_STAGES[0];
      tabs.forEach((t, i) => t.classList.toggle("active", i === idx));
      card.innerHTML = `
        <div class="tl-col spotlight-card">
          <span class="tl-badge">Antes • Sin sistema</span>
          <h3>${esc(st.beforeTitle)}</h3>
          <ul>${st.beforeItems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </div>
        <div class="tl-col tl-after spotlight-card">
          <span class="tl-badge">Con SenaryoX</span>
          <h3>${esc(st.afterTitle)}</h3>
          <ul>${st.afterItems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        </div>
      `;
    }

    tabs.forEach((t) => {
      t.addEventListener("click", () => render(Number(t.dataset.stage)));
    });
    render(0);
  }

  // ---------- Render Intro & Parts ----------
  function renderIntro() {
    $("#introTitle").textContent = META.intro.title;
    $("#introBody").innerHTML = META.intro.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("");
    $("#footerDisclaimer").textContent = META.disclaimer;
    $("#workbookIntro").textContent = WB.intro;
  }

  function renderParts() {
    $("#partsGrid").innerHTML = META.parts
      .map((part, idx) => {
        const range =
          part.chapters.length > 0
            ? `Capítulos ${part.chapters[0]}–${part.chapters[part.chapters.length - 1]}`
            : "9 módulos interactivos";
        return `
          <div class="part-card spotlight-card reveal" style="--stagger:${(idx % 4) * 75}ms" data-part="${part.id}">
            <div class="part-top-row">
              <span class="part-roman">Parte ${part.roman}</span>
              <span class="part-icon" aria-hidden="true">${PART_ICONS[part.id] || "✦"}</span>
            </div>
            <h3>${esc(part.title)}</h3>
            <p>${esc(part.summary)}</p>
            <div class="part-meta"><span>${range}</span><span>Explorar →</span></div>
          </div>
        `;
      })
      .join("");

    $$(".part-card").forEach((card) => {
      card.addEventListener("click", () => {
        const pid = Number(card.dataset.part);
        const part = META.parts.find((p) => p.id === pid);
        if (part.chapters.length > 0) {
          openChapter(part.chapters[0]);
          $("#lector").scrollIntoView({ behavior: "smooth" });
        } else {
          $("#cuaderno").scrollIntoView({ behavior: "smooth" });
        }
      });
    });
  }

  // ---------- Reader ----------
  function estimateReadMin(ch) {
    const words = [
      ch.lead || "",
      ...(ch.sections || []).flatMap((s) => s.paragraphs || []),
      ...(ch.takeaways || []),
      ...(ch.practice || [])
    ]
      .join(" ")
      .split(/\s+/).length;
    return Math.max(4, Math.round(words / 185) + 2);
  }

  function renderChapterList(filter = "") {
    const readSet = new Set(loadJson(STORE_READ, []));
    const q = filter.trim().toLowerCase();
    const list = CHAPTERS.filter(
      (c) => !q || c.title.toLowerCase().includes(q) || String(c.id).includes(q)
    );

    let lastPart = null;
    $("#chapterList").innerHTML = list
      .map((c) => {
        const unlocked = isChapterUnlocked(c.id);
        const isRead = readSet.has(c.id);
        const isFreePreview = !isUnlocked() && CFG.analytics.freePreviewChapters.includes(c.id);
        let divider = "";
        if (!q && c.part !== lastPart) {
          lastPart = c.part;
          const pObj = META.parts.find((p) => p.id === c.part);
          if (pObj) {
            divider = `<div class="ch-part-divider">Parte ${pObj.roman} · ${esc(pObj.title)}</div>`;
          }
        }
        return `
          ${divider}
          <button class="ch-item ${c.id === activeChapterId ? "active" : ""} ${isRead ? "read" : ""}" data-ch="${c.id}" type="button">
            <span class="ch-num">${c.id}</span>
            <span>${esc(c.title)}</span>
            ${isFreePreview ? '<span class="ch-free-pill">Gratis</span>' : unlocked ? "" : '<span class="ch-lock" title="Edición completa">🔒</span>'}
          </button>
        `;
      })
      .join("");

    $$(".ch-item").forEach((btn) => {
      btn.addEventListener("click", () => openChapter(Number(btn.dataset.ch)));
    });

    const pct = Math.round((readSet.size / CHAPTERS.length) * 100);
    $("#readProgressText").textContent = `${readSet.size} / ${CHAPTERS.length}`;
    $("#readProgressFill").style.width = `${pct}%`;
  }

  function openChapter(id, silent = false) {
    activeChapterId = id;
    const ch = CHAPTERS.find((c) => c.id === id);
    if (!ch) return;
    const part = META.parts.find((p) => p.id === ch.part);
    const contentEl = $("#readerContent");
    contentEl.style.fontSize = `${readerFontSize}px`;
    const mins = estimateReadMin(ch);

    if (!silent) {
      track("chapter_open", { chapter_id: id, chapter_title: ch.title, unlocked: isChapterUnlocked(id) });
    }

    if (!isChapterUnlocked(id)) {
      const firstSec = ch.sections && ch.sections[0];
      const teaserHeading = firstSec ? firstSec.heading : "";
      const teaserPara = firstSec && firstSec.paragraphs ? firstSec.paragraphs[0] : "";
      const discoveries = [
        ...(ch.sections || []).map((s) => s.heading),
        ch.table ? `Tabla práctica: ${ch.table.caption}` : null,
        `${(ch.practice || []).length} ejercicios accionables para aplicar esta semana`
      ].filter(Boolean);

      contentEl.innerHTML = `
        <div class="reader-fade-in">
          <div class="ch-meta-bar">
            <span class="section-tag">Parte ${part.roman} • Capítulo ${ch.id} de 30</span>
            <span class="ch-read-time">⏱ ~${mins} min de lectura</span>
          </div>
          <h3 class="ch-title">${esc(ch.title)}</h3>
          <p class="reader-lead">${esc(ch.lead)}</p>

          <div class="cliffhanger-teaser">
            <div class="cliffhanger-preview-text">
              ${teaserHeading ? `<h4>${esc(teaserHeading)}</h4>` : ""}
              ${teaserPara ? `<p>${esc(teaserPara)}</p>` : ""}
              <div class="cliffhanger-fade"></div>
            </div>

            <div class="paywall-vault-card">
              <div class="pv-head">
                <div class="pv-lock" aria-hidden="true">🔒</div>
                <div>
                  <small>CONTINÚA LEYENDO EL CAPÍTULO ${ch.id}</small>
                  <h4>Desbloquea el protocolo completo en 30 segundos</h4>
                </div>
              </div>
              <ul class="pv-bullets">
                ${discoveries.map((d) => `<li>${esc(d)}</li>`).join("")}
              </ul>
              <div class="pv-actions">
                <button class="btn btn-primary btn-lg btn-shimmer" data-open-checkout="complete" data-paywall-hit="${ch.id}" type="button">
                  Desbloquear los 30 capítulos + Cuaderno — €24,90 →
                </button>
                <a href="#precios" class="btn btn-outline-light btn-sm">Ver opciones desde €14,90</a>
              </div>
            </div>
          </div>

          <div class="reader-nav-footer">
            <button class="chip-btn" id="btnPrevCh" type="button" ${id <= 1 ? "disabled" : ""}>← Capítulo ${id - 1}</button>
            <button class="chip-btn" id="btnBackFree" type="button">📖 Volver a muestra gratis (Cap. 1)</button>
            <button class="chip-btn" id="btnNextCh" type="button" ${id >= 30 ? "disabled" : ""}>Capítulo ${id + 1} →</button>
          </div>
        </div>
      `;

      contentEl.scrollTop = 0;
      bindCheckoutTriggers(contentEl);
      $$("[data-paywall-hit]", contentEl).forEach((b) => {
        b.addEventListener("click", () => track("paywall_cta_click", { chapter_id: id }));
      });
      $("#btnPrevCh")?.addEventListener("click", () => openChapter(id - 1));
      $("#btnNextCh")?.addEventListener("click", () => openChapter(id + 1));
      $("#btnBackFree")?.addEventListener("click", () => openChapter(1));
      renderChapterList($("#chapterSearch").value);
      return;
    }

    const readSet = new Set(loadJson(STORE_READ, []));
    const isRead = readSet.has(id);

    const sectionsHtml = ch.sections
      .map((sec) => {
        const paras = sec.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("");
        const diag = sec.diagram
          ? `
            <div class="diagram-box">
              <div class="diagram-title">${esc(sec.diagram.title)}</div>
              ${sec.diagram.cols.map((col) => `<div class="diagram-col"><strong>${esc(col.label)}</strong><div>${esc(col.text)}</div></div>`).join("")}
            </div>
          `
          : "";
        return `<h4>${esc(sec.heading)}</h4>${paras}${diag}`;
      })
      .join("");

    const tableHtml = ch.table
      ? `
        <div class="table-wrap">
          <table>
            <caption>${esc(ch.table.caption)}</caption>
            <thead><tr>${ch.table.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
            <tbody>${ch.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
          </table>
        </div>
      `
      : "";

    const sampleBridge =
      !isUnlocked() && id === 2
        ? `
          <div class="sample-bridge-cta">
            <div>
              <strong>Has completado los 2 capítulos gratuitos 🎉</strong>
              <span>El Capítulo 3 desmonta el autocompletado mental y el sesgo de confirmación. Desbloquea hoy los 28 capítulos restantes + Cuaderno de 30 días.</span>
            </div>
            <button class="btn btn-primary btn-sm btn-shimmer" data-open-checkout="complete" type="button">
              Desbloquear ahora (€24,90) →
            </button>
          </div>
        `
        : "";

    contentEl.innerHTML = `
      <div class="reader-fade-in">
        <div class="ch-meta-bar">
          <span class="section-tag">Parte ${part.roman} • Capítulo ${ch.id} de 30</span>
          <span class="ch-read-time">⏱ ~${mins} min de lectura</span>
        </div>
        <h3 class="ch-title">${esc(ch.title)}</h3>
        <p class="reader-lead">${esc(ch.lead)}</p>
        ${sectionsHtml}
        ${tableHtml}
        <div class="takeaway-box">
          <strong>Lo esencial del capítulo ${ch.id}</strong>
          <ul>${ch.takeaways.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
        </div>
        <div class="practice-box">
          <strong>Práctica de la semana</strong>
          <ol>${ch.practice.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>
        </div>
        ${sampleBridge}
        <div class="reader-nav-footer">
          <button class="chip-btn" id="btnPrevCh" type="button" ${id <= 1 ? "disabled" : ""}>← Anterior</button>
          <button class="chip-btn ${isRead ? "active" : ""}" id="btnMarkRead" type="button">
            ${isRead ? "✓ Capítulo completado" : "Marcar como leído"}
          </button>
          <button class="chip-btn" id="btnNextCh" type="button" ${id >= 30 ? "disabled" : ""}>Siguiente →</button>
        </div>
      </div>
    `;

    contentEl.scrollTop = 0;
    bindCheckoutTriggers(contentEl);
    $("#btnPrevCh")?.addEventListener("click", () => openChapter(id - 1));
    $("#btnNextCh")?.addEventListener("click", () => openChapter(id + 1));
    $("#btnMarkRead")?.addEventListener("click", (evt) => {
      const s = new Set(loadJson(STORE_READ, []));
      if (s.has(id)) s.delete(id);
      else {
        s.add(id);
        track("chapter_completed", { chapter_id: id });
        spawnGoldBurst(evt.clientX, evt.clientY, 32);
      }
      saveJson(STORE_READ, Array.from(s));
      openChapter(id, true);
    });

    renderChapterList($("#chapterSearch").value);
  }

  function openConclusion() {
    const contentEl = $("#readerContent");
    contentEl.innerHTML = `
      <div class="reader-fade-in">
        <span class="section-tag">${esc(META.conclusion.eyebrow)}</span>
        <h3 class="ch-title">${esc(META.conclusion.title)}</h3>
        ${META.conclusion.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
        <div class="reader-nav-footer">
          <button class="chip-btn" id="btnBackCh1" type="button">← Volver al Capítulo 1</button>
          <a href="#cuaderno" class="btn btn-primary btn-sm">Abrir Cuaderno 30 días →</a>
        </div>
      </div>
    `;
    $("#btnBackCh1").addEventListener("click", () => openChapter(1));
  }

  // ---------- Interactive 30-Day Workbook ----------
  function getWbState() {
    return loadJson(STORE_WB, {
      tracker: {},
      smokeLogs: [
        {
          trigger: "Un colega respondió de forma seca en el chat",
          thought: "Está enfadado con mi trabajo y quiere sustituirme",
          type: "Tostada",
          facts: "Ayer elogió el informe; hoy está desbordado antes del lanzamiento",
          action: "No rumiar; aclarar detalles mañana por la mañana"
        }
      ],
      boundaries: WB.defaultBoundaries.map((b) => ({ ...b })),
      envAudits: WB.defaultEnvAudits.map((e) => ({ ...e })),
      habit: { action: "", trigger: "", place: "", prep: "", ideal: "", normal: "", crisis: "", date66: "" },
      contract: { name: "", startDate: "", pillar: "", crisis: "", endDate: "", signed: false },
      diag: {}
    });
  }

  function renderWorkbookVaultFooter(title, desc) {
    return `
      <div class="wb-vault-overlay">
        <div>
          <strong>🔒 ${esc(title)}</strong>
          <span>${esc(desc)}</span>
        </div>
        <button class="btn btn-primary btn-sm btn-shimmer" data-open-checkout="complete" data-wb-vault="1" type="button">
          Desbloquear Cuaderno Completo (€24,90) →
        </button>
      </div>
    `;
  }

  function renderWorkbook(tab) {
    currentWbTab = tab;
    $$(".wb-tab").forEach((b) => b.classList.toggle("active", b.dataset.wb === tab));
    const st = getWbState();
    const panel = $("#wbPanel");
    const unlocked = isUnlocked();

    if (tab === "tracker") {
      let totalDone = 0;
      const totalAll = WB.pillars.length * 30;
      const rows = WB.pillars
        .map((p) => {
          const checks = Array.from({ length: 30 }, (_, i) => {
            const dayNum = i + 1;
            const key = `${p.id}_${dayNum}`;
            const lockedDay = !unlocked && dayNum > 7;
            const done = !lockedDay && !!st.tracker[key];
            if (done) totalDone++;
            return `<button class="day-box ${done ? "done" : ""} ${lockedDay ? "day-locked" : ""}" data-tkey="${key}" data-day="${dayNum}" type="button" title="${lockedDay ? `Día ${dayNum} (Edición Completa)` : `Día ${dayNum}`}">${dayNum}</button>`;
          }).join("");
          return `<div class="tracker-row"><strong>${esc(p.label)}</strong><div class="day-checks">${checks}</div></div>`;
        })
        .join("");

      panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
          <div><strong>Progreso de 30 días:</strong> ${totalDone} / ${totalAll} (${Math.round((totalDone / totalAll) * 100)}%)</div>
          <small style="color:#666;">${unlocked ? "Regla Cap. 11: nunca faltes dos días seguidos; usa tu versión de 2 minutos." : "Prueba interactiva abierta para los Días 1–7. Días 8–30 en Edición Completa."}</small>
        </div>
        ${rows}
        ${!unlocked ? renderWorkbookVaultFooter("Continúa tu racha del Día 8 al Día 30", "Tu progreso de la Semana 1 queda guardado en este navegador. Desbloquea los 30 días completos + los 9 módulos interactivos.") : ""}
      `;
      bindCheckoutTriggers(panel);
      $$(".day-box", panel).forEach((btn) => {
        btn.addEventListener("click", () => {
          const day = Number(btn.dataset.day);
          if (!unlocked && day > 7) {
            track("workbook_vault_hit", { module: "tracker_day8plus" });
            showToast("Los días 8–30 se desbloquean en la Edición Completa (€24,90).");
            openCheckout("complete");
            return;
          }
          const k = btn.dataset.tkey;
          st.tracker[k] = !st.tracker[k];
          saveJson(STORE_WB, st);
          track("workbook_interaction", { module: "tracker" });
          renderWorkbook("tracker");
        });
      });
    } else if (tab === "smoke") {
      const tableRows = st.smokeLogs
        .map(
          (l, i) => `
          <tr>
            <td>${esc(l.trigger)}</td>
            <td>${esc(l.thought)}</td>
            <td><strong>${esc(l.type)}</strong></td>
            <td>${esc(l.facts)}</td>
            <td>${esc(l.action)}</td>
            <td><button class="copy-btn" style="background:#eee;color:#333;border:0;" data-del-smoke="${i}" type="button">×</button></td>
          </tr>`
        )
        .join("");

      panel.innerHTML = `
        <div class="wb-form-grid">
          <label class="field"><span>Situación / disparador</span><input id="smTrigger" placeholder="Ej. Mensaje sin saludo" /></label>
          <label class="field"><span>Pensamiento automático</span><input id="smThought" placeholder="Ej. Hice algo mal" /></label>
          <label class="field"><span>¿Tostada o Incendio?</span><select id="smType"><option>Tostada</option><option>Incendio</option></select></label>
          <label class="field"><span>Hechos que lo refutan</span><input id="smFacts" placeholder="Pruebas objetivas" /></label>
        </div>
        <label class="field" style="margin-bottom:14px;"><span>Acción serena</span><input id="smAction" placeholder="Qué harás en los próximos pasos" /></label>
        <button class="btn btn-primary btn-sm" id="btnAddSmoke" type="button">Añadir registro de prueba</button>
        <div class="table-wrap" style="margin-top:20px;">
          <table>
            <thead><tr><th>Situación</th><th>Pensamiento</th><th>Tipo</th><th>Hechos en contra</th><th>Acción</th><th></th></tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      `;
      $("#btnAddSmoke").addEventListener("click", () => {
        const trigger = $("#smTrigger").value.trim();
        if (!trigger) return showToast("Escribe la situación o disparador.");
        st.smokeLogs.unshift({
          trigger,
          thought: $("#smThought").value.trim(),
          type: $("#smType").value,
          facts: $("#smFacts").value.trim(),
          action: $("#smAction").value.trim()
        });
        saveJson(STORE_WB, st);
        track("workbook_interaction", { module: "smoke_diary" });
        renderWorkbook("smoke");
        showToast("Registro guardado en tu navegador.");
      });
      $$("[data-del-smoke]", panel).forEach((b) => {
        b.addEventListener("click", () => {
          st.smokeLogs.splice(Number(b.dataset.delSmoke), 1);
          saveJson(STORE_WB, st);
          renderWorkbook("smoke");
        });
      });
    } else if (tab === "boundaries") {
      const items = st.boundaries || WB.defaultBoundaries.map((b) => ({ ...b }));
      if (!unlocked) {
        panel.innerHTML = `
          <div class="wb-vault-wrap">
            <p style="margin-top:0;color:var(--ink-soft);font-size:0.9rem;">Define de antemano tus fórmulas tranquilas para situaciones de presión, culpa o agresividad pasiva (vista previa de 1 de 4 áreas).</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Área / situación</th><th>Dónde se cruzan mis límites</th><th>Mi fórmula serena de defensa</th></tr></thead>
                <tbody>
                  <tr>
                    <td><strong>${esc(items[0].area)}</strong></td>
                    <td>${esc(items[0].breach)}</td>
                    <td>${esc(items[0].formula)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="wb-blur-tail table-wrap">
              <table>
                <tbody>
                  ${items.slice(1).map((b) => `<tr><td><strong>${esc(b.area)}</strong></td><td>Límite personal y patrón de presión habitual</td><td>Fórmula de respuesta firme sin excusas</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
            ${renderWorkbookVaultFooter("Matriz interactiva de límites (4 áreas editables)", "Incluida en la Edición Completa junto a las 20 fórmulas verbales anti-manipulación.")}
          </div>
        `;
        bindCheckoutTriggers(panel);
        track("workbook_vault_hit", { module: "boundaries" });
        return;
      }
      panel.innerHTML = `
        <p style="margin-top:0;color:var(--ink-soft);font-size:0.9rem;">Define de antemano tus fórmulas tranquilas para las situaciones donde suelen presionarte con prisas, culpa o agresividad pasiva.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Área / situación</th><th>Dónde se cruzan mis límites</th><th>Mi fórmula serena de defensa</th></tr></thead>
            <tbody>
              ${items.map((b, i) => `
                <tr>
                  <td><strong>${esc(b.area)}</strong></td>
                  <td><input data-b-breach="${i}" value="${esc(b.breach)}" placeholder="Describe el límite vulnerado" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--paper);" /></td>
                  <td><input data-b-formula="${i}" value="${esc(b.formula)}" placeholder="Tu frase firme sin excusas" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--paper);" /></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
        <button class="btn btn-primary btn-sm" id="btnSaveBoundaries" type="button">Guardar Matriz de límites</button>
      `;
      $("#btnSaveBoundaries").addEventListener("click", () => {
        st.boundaries = items.map((b, i) => ({
          area: b.area,
          breach: $(`[data-b-breach="${i}"]`, panel).value,
          formula: $(`[data-b-formula="${i}"]`, panel).value
        }));
        saveJson(STORE_WB, st);
        track("workbook_interaction", { module: "boundaries" });
        showToast("Matriz de límites guardada.");
      });
    } else if (tab === "env") {
      const audits = st.envAudits || WB.defaultEnvAudits.map((e) => ({ ...e }));
      if (!unlocked) {
        panel.innerHTML = `
          <div class="wb-vault-wrap">
            <p style="margin-top:0;color:var(--ink-soft);font-size:0.9rem;">Aplica la regla de los ±20 segundos del Capítulo 9: sube la fricción al mal hábito y reduce la fricción a lo útil.</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Impulso</th><th>Barrera (+20 s)</th><th>Reemplazo (−20 s)</th></tr></thead>
                <tbody>
                  <tr>
                    <td>${esc(audits[0].impulse)}</td>
                    <td>${esc(audits[0].barrier)}</td>
                    <td>${esc(audits[0].replacement)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="wb-blur-tail wb-form-grid">
              <div class="field"><span>Tu impulso a rediseñar</span><input disabled value="Abrir redes en horas de trabajo profundo" /></div>
              <div class="field"><span>Tu barrera +20 s</span><input disabled value="Móvil en otra habitación + bloqueador activo" /></div>
            </div>
            ${renderWorkbookVaultFooter("Auditoría personal de entorno (+20/−20 s)", "Crea y guarda tu inventario ilimitado de disparadores y reemplazos en la Edición Completa.")}
          </div>
        `;
        bindCheckoutTriggers(panel);
        track("workbook_vault_hit", { module: "env" });
        return;
      }
      panel.innerHTML = `
        <div class="wb-form-grid">
          <label class="field"><span>Impulso o distracción</span><input id="envImp" placeholder="Ej. Abrir redes nada más despertar" /></label>
          <label class="field"><span>Cómo subo la barrera (+20 s)</span><input id="envBar" placeholder="Ej. Dejar móvil fuera del dormitorio" /></label>
        </div>
        <label class="field" style="margin-bottom:12px;"><span>Reemplazo útil a la vista (−20 s)</span><input id="envRep" placeholder="Ej. Botella de agua y libro en la mesilla" /></label>
        <button class="btn btn-primary btn-sm" id="btnAddEnv" type="button">Añadir auditoría</button>
        <div class="table-wrap" style="margin-top:20px;">
          <table>
            <thead><tr><th>Impulso</th><th>Barrera (+20 s)</th><th>Reemplazo (−20 s)</th><th></th></tr></thead>
            <tbody>
              ${audits.map((a, i) => `
                <tr>
                  <td>${esc(a.impulse)}</td>
                  <td>${esc(a.barrier)}</td>
                  <td>${esc(a.replacement)}</td>
                  <td><button class="copy-btn" style="background:#eee;color:#333;border:0;" data-del-env="${i}" type="button">×</button></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `;
      $("#btnAddEnv").addEventListener("click", () => {
        const impulse = $("#envImp").value.trim();
        if (!impulse) return showToast("Describe el impulso o distracción.");
        audits.unshift({ impulse, barrier: $("#envBar").value.trim(), replacement: $("#envRep").value.trim() });
        st.envAudits = audits;
        saveJson(STORE_WB, st);
        track("workbook_interaction", { module: "env_audit" });
        renderWorkbook("env");
        showToast("Auditoría de entorno guardada.");
      });
      $$("[data-del-env]", panel).forEach((b) => {
        b.addEventListener("click", () => {
          audits.splice(Number(b.dataset.delEnv), 1);
          st.envAudits = audits;
          saveJson(STORE_WB, st);
          renderWorkbook("env");
        });
      });
    } else if (tab === "contract") {
      const c = st.contract || { name: "", startDate: "", pillar: "", crisis: "", endDate: "", signed: false };
      if (!unlocked) {
        panel.innerHTML = `
          <div class="wb-vault-wrap">
            <div style="border-left:4px solid var(--gold);background:rgba(207,156,73,0.08);padding:18px 20px;border-radius:0 10px 10px 0;margin-bottom:18px;">
              <strong style="display:block;margin-bottom:6px;">Contrato personal de 30 días (en lugar del «contrato de medianoche»)</strong>
              <span style="font-size:0.9rem;color:var(--ink-soft);">«No prometo perfección: me comprometo a apoyarme en el entorno, los micropasos y la regla de nunca fallar dos días seguidos.»</span>
            </div>
            <div class="wb-blur-tail wb-form-grid">
              <div class="field"><span>Tu pilar principal este mes</span><input disabled value="Dormir 7,5 h + bloque 60 min matinal" /></div>
              <div class="field"><span>Tu versión de crisis (2 minutos)</span><input disabled value="Leer 1 párrafo o 5 min de foco sin móvil" /></div>
            </div>
            ${renderWorkbookVaultFooter("Contrato firmable de 30 días", "Sustituye el contrato de medianoche por un compromiso con versión de crisis de 2 minutos.")}
          </div>
        `;
        bindCheckoutTriggers(panel);
        track("workbook_vault_hit", { module: "contract" });
        return;
      }
      panel.innerHTML = `
        <div style="border-left:4px solid var(--gold);background:rgba(207,156,73,0.08);padding:18px 20px;border-radius:0 10px 10px 0;margin-bottom:18px;">
          <strong style="display:block;margin-bottom:6px;">Contrato personal de 30 días (en lugar del «contrato de medianoche»)</strong>
          <span style="font-size:0.9rem;color:var(--ink-soft);">«No prometo perfección: me comprometo a apoyarme en el entorno, los micropasos y la regla de nunca fallar dos días seguidos.»</span>
        </div>
        <div class="wb-form-grid">
          <label class="field"><span>Tu nombre</span><input id="ctName" value="${esc(c.name)}" placeholder="Ej. Carlos García" /></label>
          <label class="field"><span>Fecha de inicio</span><input type="date" id="ctStart" value="${esc(c.startDate)}" /></label>
          <label class="field"><span>Mi pilar principal este mes</span><input id="ctPillar" value="${esc(c.pillar)}" placeholder="Ej. Dormir 7,5 h + bloque 60 min" /></label>
          <label class="field"><span>Mi versión de crisis (2 minutos)</span><input id="ctCrisis" value="${esc(c.crisis)}" placeholder="Ej. Leer 1 párrafo o 5 min de foco" /></label>
          <label class="field"><span>Fecha de revisión (+30 días)</span><input type="date" id="ctEnd" value="${esc(c.endDate)}" /></label>
          <label class="field" style="justify-content:center;">
            <span style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input type="checkbox" id="ctSigned" ${c.signed ? "checked" : ""} /> Firmado digitalmente en este navegador
            </span>
          </label>
        </div>
        <button class="btn btn-primary btn-sm" id="btnSaveContract" type="button">Guardar y firmar contrato</button>
      `;
      $("#btnSaveContract").addEventListener("click", () => {
        st.contract = {
          name: $("#ctName").value.trim(),
          startDate: $("#ctStart").value,
          pillar: $("#ctPillar").value.trim(),
          crisis: $("#ctCrisis").value.trim(),
          endDate: $("#ctEnd").value,
          signed: $("#ctSigned").checked
        };
        saveJson(STORE_WB, st);
        track("workbook_interaction", { module: "personal_contract" });
        showToast(st.contract.signed ? "Contrato de 30 días firmado y guardado." : "Borrador del contrato guardado.");
      });
    } else if (tab === "habit") {
      const h = st.habit;
      if (!unlocked) {
        panel.innerHTML = `
          <div class="wb-vault-wrap">
            <p style="margin-top:0;color:var(--ink-soft);font-size:0.9rem;">Diseña un hábito a prueba de días caóticos usando la fórmula «Cuando X → entonces Y» y 3 niveles de ejecución (Cap. 10 y 11).</p>
            <div class="wb-blur-tail wb-form-grid">
              <div class="field"><span>Microacción (≤ 5 min)</span><input disabled value="Leer 3 páginas o escribir 10 líneas" /></div>
              <div class="field"><span>Fórmula «Cuando X → entonces Y»</span><input disabled value="Cuando termine mi primer café..." /></div>
              <div class="field"><span>Día ideal / normal / crisis (2 min)</span><input disabled value="30 min / 10 min / 2 min sin excusas" /></div>
              <div class="field"><span>Fecha de control (+66 días)</span><input disabled value="Automática en tu cuaderno" /></div>
            </div>
            ${renderWorkbookVaultFooter("Constructor de Tarjeta de Hábito (66 días)", "Desbloquea este módulo interactivo con guardado permanente en la Edición Completa.")}
          </div>
        `;
        bindCheckoutTriggers(panel);
        track("workbook_vault_hit", { module: "habit" });
        return;
      }
      panel.innerHTML = `
        <div class="wb-form-grid">
          <label class="field"><span>Microacción (≤ 5 min)</span><input id="hbAction" value="${esc(h.action)}" placeholder="Ej. Leer 3 páginas o 10 flexiones" /></label>
          <label class="field"><span>Fórmula «Cuando X → entonces Y»</span><input id="hbTrigger" value="${esc(h.trigger)}" placeholder="Cuando termine mi café de la mañana…" /></label>
          <label class="field"><span>Lugar y hora fijos</span><input id="hbPlace" value="${esc(h.place)}" placeholder="Sillón del salón, 08:15" /></label>
          <label class="field"><span>Preparación nocturna (−20 s)</span><input id="hbPrep" value="${esc(h.prep)}" placeholder="Libro abierto junto a la taza" /></label>
          <label class="field"><span>Día ideal</span><input id="hbIdeal" value="${esc(h.ideal)}" placeholder="30 páginas" /></label>
          <label class="field"><span>Día normal</span><input id="hbNormal" value="${esc(h.normal)}" placeholder="10 páginas" /></label>
          <label class="field"><span>Día de crisis (2 min)</span><input id="hbCrisis" value="${esc(h.crisis)}" placeholder="1 párrafo" /></label>
          <label class="field"><span>Fecha de control (+66 días)</span><input type="date" id="hbDate66" value="${esc(h.date66)}" /></label>
        </div>
        <button class="btn btn-primary btn-sm" id="btnSaveHabit" type="button">Guardar Tarjeta de Hábito</button>
      `;
      $("#btnSaveHabit").addEventListener("click", () => {
        st.habit = {
          action: $("#hbAction").value,
          trigger: $("#hbTrigger").value,
          place: $("#hbPlace").value,
          prep: $("#hbPrep").value,
          ideal: $("#hbIdeal").value,
          normal: $("#hbNormal").value,
          crisis: $("#hbCrisis").value,
          date66: $("#hbDate66").value
        };
        saveJson(STORE_WB, st);
        track("workbook_interaction", { module: "habit_card" });
        showToast("Tarjeta de Hábito guardada.");
      });
    } else if (tab === "diag") {
      const rows = WB.diagnostics
        .map((label, i) => {
          const d1 = Number(st.diag[`d1_${i}`] || 0);
          const d30 = Number(st.diag[`d30_${i}`] || 0);
          const diff = d1 && d30 ? d30 - d1 : null;
          const diffHtml =
            diff === null
              ? "—"
              : `<span class="${diff >= 0 ? "delta-pos" : "delta-neg"}">${diff >= 0 ? "+" : ""}${diff}</span>`;
          return `
            <div class="diag-row">
              <span>${esc(label)}</span>
              <input type="number" min="1" max="10" placeholder="Día 1" data-diag="d1_${i}" value="${d1 || ""}" style="padding:6px;border:1px solid var(--border);border-radius:6px;" />
              <input type="number" min="1" max="10" placeholder="Día 30" data-diag="d30_${i}" value="${d30 || ""}" style="padding:6px;border:1px solid var(--border);border-radius:6px;" />
              <div style="text-align:center;">${diffHtml}</div>
            </div>
          `;
        })
        .join("");

      panel.innerHTML = `
        <div class="diag-row" style="font-weight:700;font-size:0.8rem;opacity:0.7;">
          <span>Sistema de la mente (1 a 10)</span><span>Día 1</span><span>Día 30</span><span style="text-align:center;">Delta</span>
        </div>
        ${rows}
      `;
      $$("[data-diag]", panel).forEach((inp) => {
        inp.addEventListener("change", () => {
          const v = Math.max(1, Math.min(10, Number(inp.value) || 0));
          st.diag[inp.dataset.diag] = v || "";
          saveJson(STORE_WB, st);
          track("workbook_interaction", { module: "diagnostics" });
          renderWorkbook("diag");
        });
      });
    } else if (tab === "roadmap") {
      panel.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Semana</th><th>Foco</th><th>Checklist de control</th></tr></thead><tbody>${WB.roadmap
        .map(
          (w) =>
            `<tr><td><strong>${esc(w.week)}</strong></td><td>${esc(w.focus)}</td><td>${w.items
              .map((i) => `• ${esc(i)}`)
              .join("<br/>")}</td></tr>`
        )
        .join("")}</tbody></table></div>`;
    } else if (tab === "cheat") {
      if (!unlocked) {
        const previewRows = WB.cheatSheet.slice(0, 3);
        const lockedRows = WB.cheatSheet.slice(3, 9);
        panel.innerHTML = `
          <div class="wb-vault-wrap">
            <p style="margin-top:0;color:var(--ink-soft);font-size:0.9rem;">Resumen ejecutivo de los 30 capítulos en una sola pantalla (mostrando Caps. 1–3 como muestra).</p>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Cap.</th><th>Mecanismo clave</th><th>Herramienta diaria</th></tr></thead>
                <tbody>
                  ${previewRows.map(([n, mech, tool]) => `<tr><td><strong>${n}</strong></td><td>${esc(mech)}</td><td>${esc(tool)}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
            <div class="wb-blur-tail table-wrap">
              <table>
                <tbody>
                  ${lockedRows.map(([n, mech, tool]) => `<tr><td><strong>${n}</strong></td><td>${esc(mech)}</td><td>${esc(tool)}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
            ${renderWorkbookVaultFooter("Chuleta ejecutiva completa (Capítulos 1 al 30)", "Consulta cualquier protocolo de los 30 capítulos en 5 segundos. Incluida en la Edición Completa.")}
          </div>
        `;
        bindCheckoutTriggers(panel);
        track("workbook_vault_hit", { module: "cheat_sheet" });
        return;
      }
      panel.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Cap.</th><th>Mecanismo clave</th><th>Herramienta diaria</th></tr></thead><tbody>${WB.cheatSheet
        .map(
          ([n, mech, tool]) =>
            `<tr><td><strong>${n}</strong></td><td>${esc(mech)}</td><td>${esc(tool)}</td></tr>`
        )
        .join("")}</tbody></table></div>`;
    }
  }

  // ---------- 20 Scripts ----------
  function renderScripts(filter = "") {
    const unlocked = isUnlocked();
    const q = filter.trim().toLowerCase();
    const list = META.scripts.filter(
      (s) => !q || s.situation.toLowerCase().includes(q) || (unlocked && s.phrase.toLowerCase().includes(q))
    );

    $("#scriptsGrid").innerHTML = list
      .map((s) => {
        const open = unlocked || FREE_SCRIPT_IDS.includes(s.id);
        if (open) {
          return `
            <div class="script-card spotlight-card ${!unlocked ? "script-free" : ""}">
              <div class="script-head">
                <span>${s.id}. ${esc(s.situation)} ${!unlocked ? "· Muestra gratis" : ""}</span>
                <button class="copy-btn" data-copy="${esc(s.phrase)}" data-script-id="${s.id}" type="button">Copiar</button>
              </div>
              <p>«${esc(s.phrase)}»</p>
            </div>
          `;
        }
        return `
          <div class="script-card spotlight-card locked">
            <div class="script-head">
              <span>${s.id}. ${esc(s.situation)}</span>
              <button class="copy-btn unlock-mini" data-script-unlock="${s.id}" type="button">🔒 Desbloquear</button>
            </div>
            <p class="blurred-phrase" aria-hidden="true">«Fórmula verbal exacta calibrada para neutralizar esta situación sin perder compostura ni dar excusas.»</p>
            <div class="script-lock-row">
              <span class="script-lock-hint">Incluida en Edición Completa (€24,90)</span>
            </div>
          </div>
        `;
      })
      .join("");

    $$(".copy-btn[data-copy]", $("#scriptsGrid")).forEach((b) => {
      b.addEventListener("click", () => {
        navigator.clipboard?.writeText(b.dataset.copy).catch(() => {});
        showToast("Fórmula copiada al portapapeles.");
        track("script_copy", { script_id: Number(b.dataset.scriptId || 0) || undefined });
      });
    });

    $$("[data-script-unlock]", $("#scriptsGrid")).forEach((b) => {
      b.addEventListener("click", () => {
        track("script_vault_hit", { script_id: Number(b.dataset.scriptUnlock) });
        openCheckout("complete");
      });
    });
  }

  // ---------- References & Glossary ----------
  function renderRefs(filter = "") {
    const q = filter.trim().toLowerCase();
    const box = $("#refsContainer");
    if (currentRefMode === "refs") {
      const matches = REFS.map((r, i) => ({ i: i + 1, text: r })).filter(
        (x) => !q || x.text.toLowerCase().includes(q)
      );
      $("#refCount").textContent = `${matches.length} estudios`;
      box.innerHTML = matches
        .map((m) => `<div class="ref-item"><span class="ref-idx">${m.i}.</span><span>${esc(m.text)}</span></div>`)
        .join("");
    } else {
      const matches = META.glossary.filter(
        (g) => !q || g.term.toLowerCase().includes(q) || g.def.toLowerCase().includes(q)
      );
      $("#refCount").textContent = `${matches.length} términos`;
      box.innerHTML = `<div class="glossary-grid">${matches
        .map((g) => `<div class="gloss-card"><strong>${esc(g.term)}</strong><p>${esc(g.def)}</p></div>`)
        .join("")}</div>`;
    }
  }

  // ---------- Pricing & Spain Checkout ----------
  function renderPricing() {
    const plans = Object.values(CFG.payments.plans);
    $("#pricingGrid").innerHTML = plans
      .map((p) => {
        const savePct = Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100);
        const daily = eur(p.price / 30);
        return `
          <div class="price-card spotlight-card ${p.popular ? "popular" : ""}">
            <div class="price-badges-row">
              <span class="price-badge">${esc(p.badge)}</span>
              <span class="save-chip">−${savePct}% HOY</span>
            </div>
            <h3>${esc(p.name)}</h3>
            <div class="price-val">
              <strong>${eur(p.price)}</strong>
              <del>${eur(p.oldPrice)}</del>
              <small>IVA incl.</small>
            </div>
            <div class="price-daily-note">
              ${p.popular ? `Equivale a solo ${daily}/día durante tu reto de 30 días` : `Pago único • Ahorras ${eur(p.oldPrice - p.price)}`}
            </div>
            <ul class="price-features">${p.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
            <button class="btn ${p.popular ? "btn-primary btn-shimmer magnetic" : "btn-outline-dark"} btn-lg btn-block" data-open-checkout="${p.id}" type="button">
              ${p.popular ? "Desbloquear Edición Completa →" : `Elegir ${p.id === "digital" ? "Digital" : "Pack Pro"}`}
            </button>
          </div>
        `;
      })
      .join("");
    bindCheckoutTriggers(document);
  }

  function bindCheckoutTriggers(root) {
    $$("[data-open-checkout]", root).forEach((btn) => {
      if (btn._bound) return;
      btn._bound = true;
      btn.addEventListener("click", () => {
        openCheckout(btn.dataset.openCheckout || "complete");
      });
    });
  }

  function getEffectiveCheckoutPrice(plan) {
    const appliedCoupon = (sessionStorage.getItem("sx_applied_coupon") || "").trim();
    const cfgCoupon = (CFG.payments.exitCouponCode || "").trim();
    const pct = Number(CFG.payments.exitCouponPct || 0);
    if (appliedCoupon && cfgCoupon && appliedCoupon.toUpperCase() === cfgCoupon.toUpperCase() && pct > 0) {
      return Number((plan.price * (1 - pct / 100)).toFixed(2));
    }
    return plan.price;
  }

  function syncCheckoutTotals() {
    const plan = CFG.payments.plans[selectedPlanId] || CFG.payments.plans.complete;
    const effectivePrice = getEffectiveCheckoutPrice(plan);
    const hasCoupon = effectivePrice < plan.price;
    const base = effectivePrice / (1 + CFG.vatRate);
    const vat = effectivePrice - base;
    const couponCode = (sessionStorage.getItem("sx_applied_coupon") || "").trim();

    $("#checkoutPlanSummary").textContent = hasCoupon
      ? `${plan.name} — ${eur(effectivePrice)} (cupón ${couponCode} −${CFG.payments.exitCouponPct}% aplicado, IVA incl.)`
      : `${plan.name} — ${eur(plan.price)} (pago único, PDF + EPUB + Web, IVA incluido)`;
    $("#coSubtotal").textContent = eur(base);
    $("#coVat").textContent = eur(vat);
    $("#coTotal").textContent = eur(effectivePrice);
    $("#demoNotice").hidden = !CFG.payments.demoMode;
    renderPayMethods();
  }

  function openCheckout(planId) {
    checkoutOpenedThisSession = true;
    baseCheckoutPlanId = planId || "complete";
    selectedPlanId = baseCheckoutPlanId;

    const bumpBox = $("#upgradeBump");
    const bumpChk = $("#chkUpgradeBump");
    if (bumpBox && bumpChk) {
      const showBump = baseCheckoutPlanId === "digital";
      bumpBox.hidden = !showBump;
      bumpBox.classList.remove("active");
      bumpChk.checked = false;
    }

    syncCheckoutTotals();
    $("#checkoutModal").hidden = false;
    track("checkout_open", { plan_id: selectedPlanId, amount: getEffectiveCheckoutPrice(CFG.payments.plans[selectedPlanId]) });
  }

  function renderPayMethods() {
    $("#payMethods").innerHTML = CFG.payments.methods
      .map(
        (m) => `
        <button class="pm-option ${m.id === selectedMethodId ? "selected" : ""}" data-method="${m.id}" type="button">
          <div>
            <strong>${esc(m.name)}</strong>
            <small>${esc(m.desc)}</small>
          </div>
          <span class="pm-badge">${esc(m.badge)}</span>
        </button>
      `
      )
      .join("");
    const active = CFG.payments.methods.find((m) => m.id === selectedMethodId);
    const effectivePrice = getEffectiveCheckoutPrice(CFG.payments.plans[selectedPlanId]);
    $("#btnConfirmPay").textContent = `Ir al pago seguro (${active ? active.name.split(" ")[0] : "Tarjeta"}) — ${eur(effectivePrice)} →`;

    $$(".pm-option", $("#payMethods")).forEach((opt) => {
      opt.addEventListener("click", () => {
        selectedMethodId = opt.dataset.method;
        track("payment_method_select", { method: selectedMethodId, plan_id: selectedPlanId });
        renderPayMethods();
      });
    });
  }

  function confirmPayment() {
    const plan = CFG.payments.plans[selectedPlanId];
    const effectivePrice = getEffectiveCheckoutPrice(plan);
    const emailEl = $("#checkoutEmail");
    const email = emailEl ? emailEl.value.trim() : "";
    if (email && !email.includes("@")) {
      showToast("Si introduces tu correo, asegúrate de que sea válido (o déjalo vacío).");
      emailEl.focus();
      return;
    }

    if (!CFG.payments.demoMode && plan.checkoutUrl) {
      try {
        localStorage.setItem("sx_last_method", selectedMethodId);
        localStorage.setItem("sx_last_method_ts", String(Date.now()));
        localStorage.setItem("sx_last_sid", getSessionId());
        localStorage.setItem("sx_last_sid_ts", String(Date.now()));
      } catch {}
      track("checkout_redirect", { plan_id: plan.id, method: selectedMethodId, amount: effectivePrice });
      const beaconOk = flushRemoteQueue(true);
      const paramName = CFG.payments.provider === "gumroad" ? "email" : "prefilled_email";
      const appliedCoupon = (sessionStorage.getItem("sx_applied_coupon") || "").trim();
      const qs = new URLSearchParams();
      if (email) qs.set(paramName, email);
      if (appliedCoupon) qs.set("offer_code", appliedCoupon);
      const queryStr = qs.toString();
      const sep = plan.checkoutUrl.includes("?") ? "&" : "?";
      const targetUrl = queryStr ? `${plan.checkoutUrl}${sep}${queryStr}` : plan.checkoutUrl;
      if (beaconOk) {
        window.location.href = targetUrl;
      } else {
        setTimeout(() => { window.location.href = targetUrl; }, 90);
      }
      return;
    }

    localStorage.setItem(STORE_UNLOCK, plan.id);
    track("purchase_completed", {
      plan_id: plan.id,
      method: selectedMethodId,
      amount: effectivePrice,
      email_domain: email ? (email.split("@")[1] || "unknown") : "direct"
    });
    $("#checkoutModal").hidden = true;
    updateUnlockUI();
    openChapter(activeChapterId, true);
    renderWorkbook(currentWbTab);
    renderScripts($("#scriptSearch").value);
    spawnGoldBurst(window.innerWidth * 0.5, window.innerHeight * 0.4, 65);
    showToast(`¡Listo! Acceso completo (${plan.name}) desbloqueado.`);
  }

  // ---------- Smooth Grid-Row Animated FAQ Accordion ----------
  const FAQ_ITEMS = [
    {
      q: "¿Es otro libro de autoayuda con frases motivacionales vacías?",
      a: "No. Cada capítulo se apoya en estudios revisados por pares (148 referencias verificables abiertas arriba para que puedas comprobarlas antes de comprar). Incluso desmontamos teorías populares que no superaron la réplica científica, como el mito de la «batería de fuerza de voluntad»."
    },
    {
      q: "¿Es un pago único o una suscripción mensual?",
      a: "100% pago único vía Gumroad con el 21% de IVA para España/UE ya incluido y factura automática. Nunca habrá cobros recurrentes ni renovaciones ocultas."
    },
    {
      q: "¿Cómo recibo el libro y puedo leerlo desde el móvil o Kindle?",
      a: "El acceso es inmediato (en menos de 30 segundos tras pagar). Además de desbloquear el lector web interactivo y el cuaderno de 30 días, recibes al instante por correo tus archivos descargables permanentes en PDF y EPUB para leer para siempre en Kindle, iPhone, Android, tablet u ordenador (sin depender de un solo dispositivo)."
    },
    {
      q: "Tengo muy poco tiempo al día, ¿podré aprovecharlo?",
      a: "Está diseñado precisamente para personas ocupadas: cada capítulo se lee en 6–8 minutos y cierra con «Lo esencial» y una «Práctica de la semana». Además, el cuaderno usa la regla de la versión de crisis de 2 minutos para mantener el impulso incluso en tus peores días."
    },
    {
      q: "¿Qué diferencia hay entre la Edición Digital (€14,90) y la Edición Completa (€24,90)?",
      a: "La Edición Digital incluye el libro entero (30 capítulos, glosario y 148 estudios). Por solo €10 más, la Edición Completa desbloquea todo el sistema interactivo de ejecución: los 9 módulos del Cuaderno de 30 Días (Tracker, Matriz de límites, Auditoría +20/−20 s, Contrato, Tarjeta de Hábito), las 20 fórmulas verbales anti-manipulación y la Chuleta ejecutiva de los 30 capítulos."
    },
    {
      q: "¿Es seguro pagar con Tarjeta, Apple Pay, Google Pay o PayPal?",
      a: "Sí. El cobro lo procesa Gumroad como Merchant of Record global con cifrado 256-bit y autenticación europea 3DS2. SenaryoX nunca ve ni almacena los datos de tu tarjeta."
    },
    {
      q: "¿Hay garantía de devolución si no me convence?",
      a: "Sí: tienes una garantía de satisfacción total de 14 días sin preguntas. Además de poder probar gratis los Capítulos 1 y 2 enteros, el Escáner Mental de 45 s y 4 fórmulas verbales antes de comprar, si tras descargar tu edición no te aporta valor real solo tienes que escribir a hola@senaryox.es y te devolvemos el 100%."
    }
  ];

  function initFaq() {
    const box = $("#faqList");
    if (!box) return;
    box.innerHTML = FAQ_ITEMS.map(
      (item, idx) => `
        <div class="faq-item ${idx === 0 ? "open" : ""}">
          <button class="faq-q" type="button" aria-expanded="${idx === 0 ? "true" : "false"}">
            <span>${esc(item.q)}</span>
            <span class="faq-plus" aria-hidden="true"></span>
          </button>
          <div class="faq-a-wrap">
            <div class="faq-a"><div>${esc(item.a)}</div></div>
          </div>
        </div>
      `
    ).join("");

    $$(".faq-q", box).forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        const parent = btn.closest(".faq-item");
        const willOpen = !parent.classList.contains("open");
        parent.classList.toggle("open", willOpen);
        btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (willOpen) track("faq_open", { question_idx: idx + 1 });
      });
    });
  }

  // ---------- Respectful Once-Per-Session Exit-Intent Modal ----------
  function initExitIntent() {
    const modal = $("#exitModal");
    if (!modal) return;
    const bootTs = Date.now();

    const couponCode = (CFG.payments.exitCouponCode || "").trim();
    const couponBox = $("#exitCouponBox");
    const couponText = $("#exitCouponCode");
    if (couponCode && couponBox && couponText) {
      couponText.textContent = `${couponCode} (−${CFG.payments.exitCouponPct || 15}%)`;
      couponBox.hidden = false;
      const buyBtn = $("#exitBuyBtn");
      if (buyBtn) {
        const discounted = eur(CFG.payments.plans.complete.price * (1 - (CFG.payments.exitCouponPct || 15) / 100));
        buyBtn.textContent = `Aplicar −${CFG.payments.exitCouponPct || 15}% y desbloquear por ${discounted} →`;
      }
      $("#btnCopyExitCoupon")?.addEventListener("click", () => {
        navigator.clipboard?.writeText(couponCode).catch(() => {});
        sessionStorage.setItem("sx_applied_coupon", couponCode);
        showToast(`Código ${couponCode} copiado y aplicado al pedido.`);
      });
    }

    document.addEventListener("mouseout", (e) => {
      if (isUnlocked() || checkoutOpenedThisSession) return;
      if (sessionStorage.getItem("sx_exit_shown") === "1") return;
      if (Date.now() - bootTs < 18000) return;
      if (e.clientY <= 4 && !e.relatedTarget) {
        sessionStorage.setItem("sx_exit_shown", "1");
        if (couponCode) sessionStorage.setItem("sx_applied_coupon", couponCode);
        modal.hidden = false;
        track("exit_modal_open");
      }
    });

    $("#closeExit")?.addEventListener("click", () => { modal.hidden = true; });
    modal.addEventListener("click", (e) => { if (e.target.id === "exitModal") modal.hidden = true; });
    $("#exitBuyBtn")?.addEventListener("click", () => {
      modal.hidden = true;
      track("cta_click", { source: "exit_modal_buy" });
      openCheckout("complete");
    });
    $("#exitQuizBtn")?.addEventListener("click", () => {
      modal.hidden = true;
      track("cta_click", { source: "exit_modal_quiz" });
      $("#diagnostico")?.scrollIntoView({ behavior: "smooth" });
    });
  }

  // ---------- Init ----------
  function init() {
    renderIntro();
    renderParts();
    renderPricing();
    renderChapterList();
    openChapter(1, true);
    renderWorkbook("tracker");
    renderScripts();
    renderRefs();
    initNeuralCanvas();
    initBook3D();
    initCountUps();
    initCognitiveIllusion();
    initQuiz();
    initAudioPreview();
    initOpenBookSpread();
    initChatSimulator();
    initLossCalculator();
    initLaunchCountdown();
    initTimeline();
    initFaq();
    initScrollUX();
    initCursorEffects();
    initExitIntent();
    updateUnlockUI();

    // Launch Ribbon dismiss
    if (sessionStorage.getItem("sx_ribbon_closed") === "1") {
      const r = $("#launchRibbon");
      if (r) r.hidden = true;
    }
    $("#closeRibbon")?.addEventListener("click", () => {
      const r = $("#launchRibbon");
      if (r) r.hidden = true;
      sessionStorage.setItem("sx_ribbon_closed", "1");
    });
    $("#ribbonCta")?.addEventListener("click", () => track("cta_click", { source: "launch_ribbon" }));

    // Sticky Bar CTA
    $("#stickyBuyBtn")?.addEventListener("click", () => {
      track("sticky_cta_click");
      openCheckout("complete");
    });

    // Checkout Order Bump toggle
    $("#chkUpgradeBump")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      $("#upgradeBump")?.classList.toggle("active", checked);
      selectedPlanId = checked ? "complete" : baseCheckoutPlanId;
      if (checked) track("checkout_upgrade_bump", { from: "digital", to: "complete" });
      syncCheckoutTotals();
    });

    // Mobile menu
    $("#menuToggle")?.addEventListener("click", () => $(".nav-links").classList.toggle("open"));
    $$(".nav-links a").forEach((a) => {
      a.addEventListener("click", () => $(".nav-links").classList.remove("open"));
    });

    // Reader controls
    $("#chapterSearch").addEventListener("input", (e) => renderChapterList(e.target.value));
    $("#btnFontInc").addEventListener("click", () => {
      readerFontSize = Math.min(23, readerFontSize + 1.5);
      $("#readerContent").style.fontSize = `${readerFontSize}px`;
    });
    $("#btnFontDec").addEventListener("click", () => {
      readerFontSize = Math.max(14, readerFontSize - 1.5);
      $("#readerContent").style.fontSize = `${readerFontSize}px`;
    });
    $("#btnThemeToggle").addEventListener("click", () => {
      themeIdx = (themeIdx + 1) % themes.length;
      const t = themes[themeIdx];
      $("#readerShell").dataset.theme = t;
      $("#btnThemeToggle").textContent = t === "paper" ? "Modo papel" : t === "sepia" ? "Modo sepia" : "Modo oscuro";
    });
    $("#btnOpenConclusion").addEventListener("click", openConclusion);

    // Workbook tabs
    $$(".wb-tab").forEach((b) =>
      b.addEventListener("click", () => {
        renderWorkbook(b.dataset.wb);
        track("workbook_open", { tab: b.dataset.wb, label: (b.textContent || "").trim().slice(0, 40) });
      })
    );

    // Scripts filter
    $("#scriptSearch").addEventListener("input", (e) => renderScripts(e.target.value));

    // Refs & glossary
    $("#tabRefs").addEventListener("click", () => {
      currentRefMode = "refs";
      $("#tabRefs").classList.add("active");
      $("#tabGlossary").classList.remove("active");
      renderRefs($("#refSearch").value);
    });
    $("#tabGlossary").addEventListener("click", () => {
      currentRefMode = "glossary";
      $("#tabGlossary").classList.add("active");
      $("#tabRefs").classList.remove("active");
      renderRefs($("#refSearch").value);
    });
    $("#refSearch").addEventListener("input", (e) => renderRefs(e.target.value));

    // Checkout & legal modals
    $("#btnUnlockStatus").addEventListener("click", () => {
      if (isUnlocked()) showToast("Ya tienes acceso completo en este dispositivo.");
      else openCheckout("complete");
    });
    $("#closeCheckout").addEventListener("click", () => { $("#checkoutModal").hidden = true; });
    $("#checkoutModal").addEventListener("click", (e) => { if (e.target.id === "checkoutModal") $("#checkoutModal").hidden = true; });
    $("#btnConfirmPay").addEventListener("click", confirmPayment);

    $("#btnLegalModal").addEventListener("click", () => { $("#legalModal").hidden = false; });
    $("#closeLegal").addEventListener("click", () => { $("#legalModal").hidden = true; });
    $("#legalModal").addEventListener("click", (e) => { if (e.target.id === "legalModal") $("#legalModal").hidden = true; });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        $("#checkoutModal").hidden = true;
        $("#legalModal").hidden = true;
        const ex = $("#exitModal");
        if (ex) ex.hidden = true;
      }
    });

    // Cookie bar
    if (!localStorage.getItem(STORE_COOKIE)) $("#cookieBar").hidden = false;
    $("#cookieAccept").addEventListener("click", () => {
      localStorage.setItem(STORE_COOKIE, "all");
      $("#cookieBar").hidden = true;
    });
    $("#cookieClose").addEventListener("click", () => {
      localStorage.setItem(STORE_COOKIE, "essential");
      $("#cookieBar").hidden = true;
    });

    // Track initial page view (instant) + start live behavior observer
    const refHost = getExternalReferrerHost() || "direct";
    track("page_view", {
      referrer: refHost,
      screen: `${window.innerWidth}x${window.innerHeight}`,
      lang: navigator.language || "es-ES",
      hash: window.location.hash || ""
    });
    initLiveBehaviorTracker();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
