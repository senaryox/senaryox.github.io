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

  let activeChapterId = 1;
  let readerFontSize = 17.5;
  let selectedPlanId = "complete";
  let selectedMethodId = "card";
  let currentWbTab = "tracker";
  let currentRefMode = "refs";
  const themes = ["paper", "sepia", "dark"];
  let themeIdx = 0;

  // ---------- Utilities ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const eur = (n) => `€${n.toFixed(2).replace(".", ",")}`;
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function showToast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { t.hidden = true; }, 2800);
  }

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  // ---------- Analytics Tracker (feeds /analytics/ dashboard) ----------
  function getUtm() {
    const p = new URLSearchParams(window.location.search);
    const utm = {
      source: p.get("utm_source") || sessionStorage.getItem("sx_utm_source") || (document.referrer.includes("youtube") ? "youtube" : "direct"),
      medium: p.get("utm_medium") || sessionStorage.getItem("sx_utm_medium") || "organic",
      campaign: p.get("utm_campaign") || sessionStorage.getItem("sx_utm_campaign") || "none"
    };
    if (p.get("utm_source")) sessionStorage.setItem("sx_utm_source", utm.source);
    if (p.get("utm_medium")) sessionStorage.setItem("sx_utm_medium", utm.medium);
    if (p.get("utm_campaign")) sessionStorage.setItem("sx_utm_campaign", utm.campaign);
    return utm;
  }

  function getSessionId() {
    let sid = sessionStorage.getItem("sx_sid");
    if (!sid) {
      sid = "s_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem("sx_sid", sid);
    }
    return sid;
  }

  function track(eventName, props = {}) {
    const utm = getUtm();
    const evt = {
      id: "e_" + Math.random().toString(36).slice(2, 9),
      ts: new Date().toISOString(),
      event: eventName,
      sid: getSessionId(),
      page: window.location.pathname,
      utm_source: utm.source,
      utm_medium: utm.medium,
      utm_campaign: utm.campaign,
      device: window.innerWidth < 768 ? "mobile" : "desktop",
      ...props
    };
    const key = CFG.analytics.storageKey;
    const arr = loadJson(key, []);
    arr.push(evt);
    if (arr.length > 2500) arr.splice(0, arr.length - 2500);
    saveJson(key, arr);

    if (CFG.analytics.remoteEndpoint) {
      fetch(CFG.analytics.remoteEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(evt),
        keepalive: true
      }).catch(() => {});
    }
  }

  // ---------- Entitlement ----------
  function getUnlockedPlan() {
    return localStorage.getItem(STORE_UNLOCK) || "";
  }
  function isChapterUnlocked(chId) {
    if (getUnlockedPlan()) return true;
    return CFG.analytics.freePreviewChapters.includes(chId);
  }
  function updateUnlockBadge() {
    const btn = $("#btnUnlockStatus");
    const plan = getUnlockedPlan();
    if (plan) {
      btn.textContent = "✓ Acceso completo";
      btn.style.color = "#86efac";
    } else {
      btn.textContent = "Acceso";
    }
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
      .map((part) => {
        const range =
          part.chapters.length > 0
            ? `Capítulos ${part.chapters[0]}–${part.chapters[part.chapters.length - 1]}`
            : "8 módulos interactivos";
        return `
          <div class="part-card" data-part="${part.id}">
            <span class="part-roman">Parte ${part.roman}</span>
            <h3>${esc(part.title)}</h3>
            <p>${esc(part.summary)}</p>
            <div class="part-meta">${range} →</div>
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
  function renderChapterList(filter = "") {
    const readSet = new Set(loadJson(STORE_READ, []));
    const q = filter.trim().toLowerCase();
    const list = CHAPTERS.filter(
      (c) => !q || c.title.toLowerCase().includes(q) || String(c.id).includes(q)
    );
    $("#chapterList").innerHTML = list
      .map((c) => {
        const unlocked = isChapterUnlocked(c.id);
        const isRead = readSet.has(c.id);
        return `
          <button class="ch-item ${c.id === activeChapterId ? "active" : ""} ${isRead ? "read" : ""}" data-ch="${c.id}" type="button">
            <span class="ch-num">${c.id}</span>
            <span>${esc(c.title)}</span>
            ${unlocked ? "" : '<span class="ch-lock" title="Edición completa">🔒</span>'}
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

  function openChapter(id) {
    activeChapterId = id;
    const ch = CHAPTERS.find((c) => c.id === id);
    if (!ch) return;
    const part = META.parts.find((p) => p.id === ch.part);
    const contentEl = $("#readerContent");
    contentEl.style.fontSize = `${readerFontSize}px`;

    track("chapter_open", { chapter_id: id, chapter_title: ch.title, unlocked: isChapterUnlocked(id) });

    if (!isChapterUnlocked(id)) {
      contentEl.innerHTML = `
        <div class="paywall-box">
          <div class="lock-icon">🔒</div>
          <span class="section-tag">Capítulo ${ch.id} • Parte ${part.roman}</span>
          <h3>${esc(ch.title)}</h3>
          <p>${esc(ch.lead)}</p>
          <p style="font-size:0.88rem;opacity:0.8;">Desbloquea los 30 capítulos, el cuaderno interactivo de 30 días, las 20 fórmulas verbales y las 148 fuentes científicas con acceso inmediato.</p>
          <button class="btn btn-primary btn-lg" data-open-checkout="complete" type="button" style="margin-top:12px;">
            Desbloquear edición completa — €24,90
          </button>
        </div>
      `;
      bindCheckoutTriggers(contentEl);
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

    contentEl.innerHTML = `
      <span class="section-tag">Parte ${part.roman} • Capítulo ${ch.id} de 30</span>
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
      <div class="reader-nav-footer">
        <button class="chip-btn" id="btnPrevCh" type="button" ${id <= 1 ? "disabled" : ""}>← Anterior</button>
        <button class="chip-btn ${isRead ? "active" : ""}" id="btnMarkRead" type="button">
          ${isRead ? "✓ Capítulo completado" : "Marcar como leído"}
        </button>
        <button class="chip-btn" id="btnNextCh" type="button" ${id >= 30 ? "disabled" : ""}>Siguiente →</button>
      </div>
    `;

    contentEl.scrollTop = 0;
    $("#btnPrevCh")?.addEventListener("click", () => openChapter(id - 1));
    $("#btnNextCh")?.addEventListener("click", () => openChapter(id + 1));
    $("#btnMarkRead")?.addEventListener("click", () => {
      const s = new Set(loadJson(STORE_READ, []));
      if (s.has(id)) s.delete(id);
      else {
        s.add(id);
        track("chapter_completed", { chapter_id: id });
      }
      saveJson(STORE_READ, Array.from(s));
      openChapter(id);
    });

    renderChapterList($("#chapterSearch").value);
  }

  function openConclusion() {
    const contentEl = $("#readerContent");
    contentEl.innerHTML = `
      <span class="section-tag">${esc(META.conclusion.eyebrow)}</span>
      <h3 class="ch-title">${esc(META.conclusion.title)}</h3>
      ${META.conclusion.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
      <div class="reader-nav-footer">
        <button class="chip-btn" id="btnBackCh1" type="button">← Volver al Capítulo 1</button>
        <a href="#cuaderno" class="btn btn-primary btn-sm">Abrir Cuaderno 30 días →</a>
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

  function renderWorkbook(tab) {
    currentWbTab = tab;
    $$(".wb-tab").forEach((b) => b.classList.toggle("active", b.dataset.wb === tab));
    const st = getWbState();
    const panel = $("#wbPanel");

    if (tab === "tracker") {
      let totalDone = 0;
      const totalAll = WB.pillars.length * 30;
      const rows = WB.pillars
        .map((p) => {
          const checks = Array.from({ length: 30 }, (_, i) => {
            const key = `${p.id}_${i + 1}`;
            const done = !!st.tracker[key];
            if (done) totalDone++;
            return `<button class="day-box ${done ? "done" : ""}" data-tkey="${key}" type="button" title="Día ${i + 1}">${i + 1}</button>`;
          }).join("");
          return `<div class="tracker-row"><strong>${esc(p.label)}</strong><div class="day-checks">${checks}</div></div>`;
        })
        .join("");

      panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
          <div><strong>Progreso total de 30 días:</strong> ${totalDone} / ${totalAll} (${Math.round((totalDone / totalAll) * 100)}%)</div>
          <small style="color:#666;">Regla Cap. 11: nunca faltes dos días seguidos; usa tu versión de 2 minutos.</small>
        </div>
        ${rows}
      `;
      $$(".day-box", panel).forEach((btn) => {
        btn.addEventListener("click", () => {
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
            <td><button class="copy-btn" style="background:#eee;color:#333;" data-del-smoke="${i}" type="button">×</button></td>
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
        <button class="btn btn-primary btn-sm" id="btnAddSmoke" type="button">Añadir registro</button>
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
                  <td><button class="copy-btn" style="background:#eee;color:#333;" data-del-env="${i}" type="button">×</button></td>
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
      panel.innerHTML = `
        <div style="border-left:4px solid var(--gold);background:rgba(201,151,72,0.08);padding:18px 20px;border-radius:0 10px 10px 0;margin-bottom:18px;">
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
    const q = filter.trim().toLowerCase();
    const list = META.scripts.filter(
      (s) => !q || s.situation.toLowerCase().includes(q) || s.phrase.toLowerCase().includes(q)
    );
    $("#scriptsGrid").innerHTML = list
      .map(
        (s) => `
        <div class="script-card">
          <div class="script-head">
            <span>${s.id}. ${esc(s.situation)}</span>
            <button class="copy-btn" data-copy="${esc(s.phrase)}" type="button">Copiar</button>
          </div>
          <p>«${esc(s.phrase)}»</p>
        </div>
      `
      )
      .join("");

    $$(".copy-btn", $("#scriptsGrid")).forEach((b) => {
      b.addEventListener("click", () => {
        navigator.clipboard?.writeText(b.dataset.copy).catch(() => {});
        showToast("Fórmula copiada al portapapeles.");
        track("script_copy");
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
      .map(
        (p) => `
        <div class="price-card ${p.popular ? "popular" : ""}">
          <span class="price-badge">${esc(p.badge)}</span>
          <h3>${esc(p.name)}</h3>
          <div class="price-val">
            <strong>${eur(p.price)}</strong>
            <del>${eur(p.oldPrice)}</del>
            <small>IVA incl.</small>
          </div>
          <ul class="price-features">${p.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
          <button class="btn ${p.popular ? "btn-primary" : "btn-outline-dark"} btn-lg btn-block" data-open-checkout="${p.id}" type="button">
            Elegir ${esc(p.id === "digital" ? "Digital" : p.id === "complete" ? "Completa" : "Pack Pro")}
          </button>
        </div>
      `
      )
      .join("");
    bindCheckoutTriggers(document);
  }

  function bindCheckoutTriggers(root) {
    $$("[data-open-checkout]", root).forEach((btn) => {
      if (btn._bound) return;
      btn._bound = true;
      btn.addEventListener("click", () => {
        selectedPlanId = btn.dataset.openCheckout || "complete";
        openCheckout(selectedPlanId);
      });
    });
  }

  function openCheckout(planId) {
    const plan = CFG.payments.plans[planId] || CFG.payments.plans.complete;
    const base = plan.price / (1 + CFG.vatRate);
    const vat = plan.price - base;

    $("#checkoutPlanSummary").textContent = `${plan.name} — ${eur(plan.price)} (pago único, IVA incluido)`;
    $("#coSubtotal").textContent = eur(base);
    $("#coVat").textContent = eur(vat);
    $("#coTotal").textContent = eur(plan.price);
    $("#demoNotice").hidden = !CFG.payments.demoMode;

    renderPayMethods();
    $("#checkoutModal").hidden = false;
    track("checkout_open", { plan_id: plan.id, amount: plan.price });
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
    $("#btnConfirmPay").textContent = `Pagar con ${active ? active.name : "Tarjeta"} — ${eur(CFG.payments.plans[selectedPlanId].price)}`;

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
    const email = $("#checkoutEmail").value.trim();
    if (!email || !email.includes("@")) {
      showToast("Introduce un correo electrónico válido para tu recibo.");
      $("#checkoutEmail").focus();
      return;
    }

    if (!CFG.payments.demoMode && plan.checkoutUrl) {
      track("checkout_redirect", { plan_id: plan.id, method: selectedMethodId, amount: plan.price });
      const paramName = CFG.payments.provider === "gumroad" ? "email" : "prefilled_email";
      const sep = plan.checkoutUrl.includes("?") ? "&" : "?";
      window.location.href = `${plan.checkoutUrl}${sep}${paramName}=${encodeURIComponent(email)}`;
      return;
    }

    // Demo unlock for testing before live Stripe Payment Links are pasted
    localStorage.setItem(STORE_UNLOCK, plan.id);
    track("purchase_completed", {
      plan_id: plan.id,
      method: selectedMethodId,
      amount: plan.price,
      email_domain: email.split("@")[1] || "unknown"
    });
    $("#checkoutModal").hidden = true;
    updateUnlockBadge();
    openChapter(activeChapterId);
    showToast(`¡Listo! Acceso completo (${plan.name}) desbloqueado.`);
  }

  // ---------- Init ----------
  function init() {
    renderIntro();
    renderParts();
    renderPricing();
    renderChapterList();
    openChapter(1);
    renderWorkbook("tracker");
    renderScripts();
    renderRefs();
    updateUnlockBadge();

    // Mobile menu
    $("#menuToggle").addEventListener("click", () => $(".nav-links").classList.toggle("open"));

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
    $$(".wb-tab").forEach((b) => b.addEventListener("click", () => renderWorkbook(b.dataset.wb)));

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
      if (getUnlockedPlan()) showToast("Ya tienes acceso completo en este dispositivo.");
      else openCheckout("complete");
    });
    $("#closeCheckout").addEventListener("click", () => { $("#checkoutModal").hidden = true; });
    $("#checkoutModal").addEventListener("click", (e) => { if (e.target.id === "checkoutModal") $("#checkoutModal").hidden = true; });
    $("#btnConfirmPay").addEventListener("click", confirmPayment);

    $("#btnLegalModal").addEventListener("click", () => { $("#legalModal").hidden = false; });
    $("#closeLegal").addEventListener("click", () => { $("#legalModal").hidden = true; });
    $("#legalModal").addEventListener("click", (e) => { if (e.target.id === "legalModal") $("#legalModal").hidden = true; });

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

    // Track initial page view
    track("page_view");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
