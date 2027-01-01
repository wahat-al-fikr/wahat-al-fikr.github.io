/* =========================================================
   واحة الفكر — Admin V2 Engine
   Full CRUD | Multi-Portal | Smart Folder Uploader |
   Moderation Queue | Health Check | GitHub API Publisher
   ========================================================= */
(function () {
  "use strict";

  const DRAFT_KEY = "wahat_admin_v2_draft";
  const GH_TOKEN_KEY = "wahat_admin_gh_token_sess";
  const GH_REPO_KEY = "wahat_admin_gh_repo";

  const baseData = window.PORTAL_DATA || {
    schemaVersion: 2,
    portal: {},
    portals: [],
    pages: [],
    ambientTracks: [],
    series: [],
    community: [],
    submissions: []
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  function slugify(s) {
    return String(s || "").trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\-_]+/gu, "-")
      .replace(/^-+|-+$/g, "") || `item-${Date.now()}`;
  }
  function parseMMSS(str) {
    if (!str || !str.includes(":")) return 0;
    const p = str.trim().split(":").map(Number);
    if (p.some(Number.isNaN)) return 0;
    if (p.length === 2) return p[0] * 60 + p[1];
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    return 0;
  }
  function fmtMMSS(sec) {
    const t = Math.max(0, Math.round(sec));
    const m = Math.floor(t / 60);
    const s = t % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  function downloadFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
  function ensureV2Shape(d) {
    d.schemaVersion = 2;
    d.portal = d.portal || {};
    if (!Array.isArray(d.portal.sections)) {
      d.portal.sections = [
        { id: "hero", label: "الواجهة الرئيسية", enabled: true },
        { id: "continue", label: "استكمل الاستماع", enabled: true },
        { id: "series", label: "السلاسل الصوتية", enabled: true },
        { id: "community", label: "الدورات والمسابقات والمقالات", enabled: true },
        { id: "scenes", label: "أجواء السلاسل", enabled: true }
      ];
    }
    if (!Array.isArray(d.portals)) d.portals = [];
    if (!Array.isArray(d.pages)) d.pages = [];
    if (!Array.isArray(d.ambientTracks)) d.ambientTracks = [];
    if (!Array.isArray(d.series)) d.series = [];
    if (!Array.isArray(d.community)) d.community = [];
    if (!Array.isArray(d.submissions)) d.submissions = [];
    return d;
  }

  let data = loadDraft();
  let activeTab = "settings";
  let activeSeriesId = data.series[0]?.id || "";
  let uploadQueue = [];

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.series)) return ensureV2Shape(parsed);
      }
    } catch (_) {}
    return ensureV2Shape(clone(baseData));
  }

  function markDirty() {
    document.getElementById("draft-badge").hidden = false;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(data)); } catch (_) {}
  }

  function notify(msg, type = "ok") {
    const area = document.getElementById("status-area");
    area.innerHTML = `<div class="alert alert-${type}">${esc(msg)}</div>`;
    clearTimeout(notify._t);
    notify._t = setTimeout(() => { area.innerHTML = ""; }, 5500);
  }

  /* ---------- GitHub API Helpers (Token kept in sessionStorage ONLY) ---------- */
  function getGhConfig() {
    return {
      repo: document.getElementById("gh-repo").value.trim(),
      branch: document.getElementById("gh-branch").value.trim() || "main",
      token: document.getElementById("gh-token").value.trim()
    };
  }
  function setGhBadge(text, cls = "") {
    const b = document.getElementById("gh-status-badge");
    b.textContent = text;
    b.className = `badge ${cls}`;
  }
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    const chunk = 0x8000;
    let bin = "";
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  async function ghRequest(path, options = {}) {
    const { repo, token } = getGhConfig();
    if (!repo || !token) throw new Error("أدخل اسم المستودع وFine-grained Token أولًا.");
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(options.headers || {})
      }
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.message || `GitHub API HTTP ${res.status}`);
    }
    return res.json();
  }
  async function ghPutFile(repoPath, base64Content, message) {
    const { branch } = getGhConfig();
    let sha;
    try {
      const existing = await ghRequest(`/contents/${encodeURI(repoPath)}?ref=${encodeURIComponent(branch)}`);
      sha = existing.sha;
    } catch (_) { /* new file */ }
    return ghRequest(`/contents/${encodeURI(repoPath)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, content: base64Content, branch, ...(sha ? { sha } : {}) })
    });
  }

  /* ---------- Audio Duration Auto-Reader ---------- */
  function readAudioDuration(file) {
    return new Promise((resolve) => {
      if (!file.type.startsWith("audio/") && !/\.(mp3|wav|m4a|ogg)$/i.test(file.name)) {
        resolve("");
        return;
      }
      const url = URL.createObjectURL(file);
      const a = new Audio();
      a.preload = "metadata";
      const finish = (val) => { URL.revokeObjectURL(url); resolve(val); };
      a.addEventListener("loadedmetadata", () => finish(isFinite(a.duration) ? fmtMMSS(a.duration) : ""));
      a.addEventListener("error", () => finish(""));
      a.src = url;
    });
  }

  /* ---------- Tab Renderers ---------- */
  function renderTab() {
    const mount = document.getElementById("tab-panel");
    document.querySelectorAll("#admin-tabs .tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === activeTab));
    if (activeTab === "settings") renderSettings(mount);
    else if (activeTab === "portals") renderPortals(mount);
    else if (activeTab === "series") renderSeries(mount);
    else if (activeTab === "upload") renderUpload(mount);
    else if (activeTab === "pages") renderPages(mount);
    else if (activeTab === "ambient") renderAmbient(mount);
    else if (activeTab === "moderation") renderModeration(mount);
    else if (activeTab === "health") renderHealth(mount);
  }

  function renderSettings(mount) {
    const p = data.portal;
    mount.innerHTML = `
      <div class="card">
        <h2>إعدادات البوابة الرئيسية</h2>
        <div class="grid-2">
          <div><label>اسم البوابة</label><input id="ps-title" type="text" value="${esc(p.title)}" /></div>
          <div><label>حجم الصوت الخلفي الافتراضي (0–1)</label><input id="ps-vol" type="text" dir="ltr" value="${esc(p.defaultAmbientVolume ?? 0.18)}" /></div>
        </div>
        <label>العنوان الفرعي</label><input id="ps-sub" type="text" value="${esc(p.subtitle)}" />
        <label>الوصف</label><textarea id="ps-desc" rows="2">${esc(p.description)}</textarea>
        <label>آية أو عبارة التذييل</label><input id="ps-verse" type="text" value="${esc(p.footerVerse)}" />
      </div>
      <div class="card">
        <h2>إعدادات استقبال الرسائل والمشاركات</h2>
        <div class="grid-2">
          <div><label>البريد الإلكتروني للإشعارات</label><input id="ps-email" type="email" dir="ltr" value="${esc(p.notificationEmail || "")}" placeholder="contact@essam.murad.com" /></div>
          <div><label>رابط Form Endpoint اختياري (Formspree / Web3Forms / Worker)</label><input id="ps-endpoint" type="url" dir="ltr" value="${esc(p.formEndpoint || "")}" placeholder="https://formspree.io/f/..." /></div>
        </div>
        <p class="muted">عند ترك رابط Endpoint فارغًا، تعمل نماذج «اتصل بنا» و«أرسل مشاركتك» فورًا عبر البريد وتنزيل تذكرة JSON جاهزة للاستيراد في صندوق المراجعة.</p>
      </div>
      <div class="card">
        <h2>إدارة أقسام الصفحة الرئيسية (إظهار / إخفاء / ترتيب)</h2>
        ${p.sections.map((sec, i) => `
          <div class="list-item row" style="justify-content:space-between;">
            <label class="check-inline"><input type="checkbox" data-sec-toggle="${i}" ${sec.enabled !== false ? "checked" : ""} /> <strong>${esc(sec.label)}</strong> <span class="muted">(${esc(sec.id)})</span></label>
            <div class="row">
              <button type="button" class="btn btn-ghost btn-sm" data-sec-up="${i}" ${i === 0 ? "disabled" : ""}>▲</button>
              <button type="button" class="btn btn-ghost btn-sm" data-sec-down="${i}" ${i === p.sections.length - 1 ? "disabled" : ""}>▼</button>
            </div>
          </div>
        `).join("")}
      </div>`;

    const bind = (id, key, num = false) => {
      document.getElementById(id).addEventListener("input", (e) => {
        p[key] = num ? (Number(e.target.value) || 0) : e.target.value;
        markDirty();
      });
    };
    bind("ps-title", "title"); bind("ps-sub", "subtitle"); bind("ps-desc", "description");
    bind("ps-verse", "footerVerse"); bind("ps-vol", "defaultAmbientVolume", true);
    bind("ps-email", "notificationEmail"); bind("ps-endpoint", "formEndpoint");

    mount.querySelectorAll("[data-sec-toggle]").forEach((cb) => cb.addEventListener("change", (e) => {
      p.sections[Number(e.target.dataset.secToggle)].enabled = e.target.checked; markDirty();
    }));
    mount.querySelectorAll("[data-sec-up]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.secUp); [p.sections[i - 1], p.sections[i]] = [p.sections[i], p.sections[i - 1]];
      markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-sec-down]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.secDown); [p.sections[i + 1], p.sections[i]] = [p.sections[i], p.sections[i + 1]];
      markDirty(); renderTab();
    }));
  }

  function renderPortals(mount) {
    mount.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:12px;">
          <h2>البوابات المتعددة (${data.portals.length})</h2>
          <button type="button" class="btn btn-sm" id="btn-add-portal">+ إضافة بوابة جديدة</button>
        </div>
        <p class="muted">يمكنك استضافة أكثر من بوابة بنفس المحرك مع تصميم ولون وسلاسل مختلفة عبر الرابط <code>portal.html?p=&lt;id&gt;</code>.</p>
        ${data.portals.map((pt, i) => `
          <div class="list-item">
            <div class="row" style="justify-content:space-between;margin-bottom:8px;">
              <strong>${esc(pt.title || pt.id)}</strong>
              <div class="row">
                <a class="btn btn-ghost btn-sm" href="../portal.html?p=${encodeURIComponent(pt.id)}" target="_blank">معاينة</a>
                <button type="button" class="btn btn-danger btn-sm" data-del-portal="${i}">حذف</button>
              </div>
            </div>
            <div class="grid-3">
              <div><label>المعرّف (ID)</label><input type="text" dir="ltr" data-pi="${i}" data-pk="id" value="${esc(pt.id)}" /></div>
              <div><label>اسم البوابة</label><input type="text" data-pi="${i}" data-pk="title" value="${esc(pt.title)}" /></div>
              <div><label>الثيم</label>
                <select data-pi="${i}" data-pk="theme">
                  <option value="obsidian" ${pt.theme === "obsidian" ? "selected" : ""}>ليلي دافئ (obsidian)</option>
                  <option value="daylight" ${pt.theme === "daylight" ? "selected" : ""}>نهاري مشرق (daylight)</option>
                  <option value="studio" ${pt.theme === "studio" ? "selected" : ""}>استوديو عصري (studio)</option>
                </select>
              </div>
            </div>
            <div class="grid-2">
              <div><label>الوصف المختصر</label><input type="text" data-pi="${i}" data-pk="subtitle" value="${esc(pt.subtitle || "")}" /></div>
              <div><label>لون التمييز (اختياري)</label><input type="color" data-pi="${i}" data-pk="accent" value="${esc(pt.accent || "#d1a95e")}" /></div>
            </div>
            <div style="margin-top:8px;">
              <label>السلاسل المعروضة في هذه البوابة:</label>
              <div class="row">
                ${data.series.map((s) => `
                  <label class="check-inline"><input type="checkbox" data-p-series="${i}" value="${esc(s.id)}" ${(pt.seriesIds || []).includes(s.id) ? "checked" : ""} /> ${esc(s.shortTitle)}</label>
                `).join("")}
              </div>
            </div>
          </div>
        `).join("")}
      </div>`;

    document.getElementById("btn-add-portal").addEventListener("click", () => {
      data.portals.push({
        id: `portal-${data.portals.length + 1}`,
        title: "بوابة جديدة",
        subtitle: "وصف مختصر للبوابة",
        description: "",
        theme: "studio",
        accent: "#5db2c2",
        seriesIds: [],
        active: true
      });
      markDirty(); renderTab();
    });
    mount.querySelectorAll("[data-del-portal]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("حذف هذه البوابة؟")) return;
      data.portals.splice(Number(b.dataset.delPortal), 1); markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-pi]").forEach((el) => el.addEventListener("input", (e) => {
      data.portals[Number(e.target.dataset.pi)][e.target.dataset.pk] = e.target.value; markDirty();
    }));
    mount.querySelectorAll("[data-p-series]").forEach((cb) => cb.addEventListener("change", (e) => {
      const pt = data.portals[Number(e.target.dataset.pSeries)];
      pt.seriesIds = pt.seriesIds || [];
      if (e.target.checked && !pt.seriesIds.includes(e.target.value)) pt.seriesIds.push(e.target.value);
      if (!e.target.checked) pt.seriesIds = pt.seriesIds.filter((x) => x !== e.target.value);
      markDirty();
    }));
  }

  function renderSeries(mount) {
    if (!data.series.find((s) => s.id === activeSeriesId) && data.series[0]) activeSeriesId = data.series[0].id;
    const s = data.series.find((x) => x.id === activeSeriesId);
    mount.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:12px;">
          <div class="row">
            ${data.series.map((item) => `<button type="button" class="tab ${item.id === activeSeriesId ? "active" : ""}" data-pick-series="${esc(item.id)}">${esc(item.shortTitle || item.id)} ${item.published === false ? "(مسودة)" : ""}</button>`).join("")}
          </div>
          <button type="button" class="btn btn-sm" id="btn-add-series">+ سلسلة جديدة</button>
        </div>
        ${!s ? `<p class="muted">لا توجد سلاسل بعد.</p>` : `
          <div class="row" style="justify-content:space-between;margin-bottom:10px;">
            <label class="check-inline"><input type="checkbox" id="s-pub" ${s.published !== false ? "checked" : ""} /> منشورة وتظهر للجمهور</label>
            <div class="row">
              <a class="btn btn-ghost btn-sm" href="../series.html?id=${encodeURIComponent(s.id)}" target="_blank">معاينة ديناميكية</a>
              <button type="button" class="btn btn-danger btn-sm" id="btn-del-series">حذف السلسلة</button>
            </div>
          </div>
          <div class="grid-2">
            <div><label>المعرّف (ID بدون مسافات)</label><input id="s-id" type="text" dir="ltr" value="${esc(s.id)}" /></div>
            <div><label>العنوان المختصر</label><input id="s-short" type="text" value="${esc(s.shortTitle)}" /></div>
          </div>
          <label>العنوان الكامل</label><input id="s-title" type="text" value="${esc(s.title)}" />
          <label>العبارة التشويقية</label><input id="s-hook" type="text" value="${esc(s.hook)}" />
          <label>الوصف المختصر</label><textarea id="s-desc" rows="2">${esc(s.description)}</textarea>
          <label>الوصف التفصيلي</label><textarea id="s-long" rows="3">${esc(s.longDescription)}</textarea>
          <div class="grid-3">
            <div><label>صورة الغلاف (Poster)</label><input id="s-poster" type="text" dir="ltr" value="${esc(s.poster || "")}" /></div>
            <div><label>المشهد المتحرك (GIF)</label><input id="s-scene" type="text" dir="ltr" value="${esc(s.sceneGif || "")}" /></div>
            <div><label>إجمالي المدة</label>
              <div class="row" style="flex-wrap:nowrap;">
                <input id="s-total" type="text" dir="ltr" value="${esc(s.totalDuration || "")}" />
                <button type="button" class="btn btn-ghost btn-sm" id="btn-calc-dur">حساب</button>
              </div>
            </div>
          </div>
          <div class="row" style="justify-content:space-between;margin:20px 0 8px;">
            <h3>الحلقات (${s.episodes.length})</h3>
            <button type="button" class="btn btn-sm" id="btn-add-ep">+ إضافة حلقة</button>
          </div>
          ${s.episodes.map((ep, i) => `
            <div class="ep-grid">
              <input type="text" data-ei="${i}" data-ek="label" value="${esc(ep.label)}" />
              <input type="text" data-ei="${i}" data-ek="title" value="${esc(ep.title)}" />
              <input type="text" dir="ltr" data-ei="${i}" data-ek="duration" value="${esc(ep.duration || "")}" placeholder="MM:SS" />
              <input type="text" dir="ltr" data-ei="${i}" data-ek="audio" value="${esc(ep.audio || "")}" />
              <div class="row" style="flex-wrap:nowrap;">
                <button type="button" class="btn btn-ghost btn-sm" data-ep-up="${i}" ${i === 0 ? "disabled" : ""}>▲</button>
                <button type="button" class="btn btn-danger btn-sm" data-ep-del="${i}">×</button>
              </div>
            </div>
          `).join("")}
        `}
      </div>`;

    mount.querySelectorAll("[data-pick-series]").forEach((b) => b.addEventListener("click", () => {
      activeSeriesId = b.dataset.pickSeries; renderTab();
    }));
    document.getElementById("btn-add-series").addEventListener("click", () => {
      const id = `series-${data.series.length + 1}`;
      data.series.push({
        id, order: data.series.length + 1, slug: `series.html?id=${id}`,
        title: "سلسلة جديدة", shortTitle: "سلسلة جديدة", badge: "سلسلة صوتية جديدة",
        hook: "", description: "", longDescription: "", voices: "",
        episodeCount: 0, totalDuration: "00:00", poster: "posters/nadwa-s1.jpg",
        sceneGif: "assets/scenes/scene_01_ajlis_majlis.gif", sceneCaption: "", published: false, episodes: []
      });
      activeSeriesId = id; markDirty(); renderTab();
    });
    if (!s) return;

    document.getElementById("s-pub").addEventListener("change", (e) => { s.published = e.target.checked; markDirty(); renderTab(); });
    document.getElementById("btn-del-series").addEventListener("click", () => {
      if (!confirm(`حذف سلسلة «${s.shortTitle}»؟`)) return;
      data.series = data.series.filter((x) => x.id !== s.id);
      activeSeriesId = data.series[0]?.id || ""; markDirty(); renderTab();
    });
    const bindS = (id, key) => document.getElementById(id).addEventListener("input", (e) => {
      s[key] = e.target.value;
      if (key === "id") activeSeriesId = s.id;
      markDirty();
    });
    bindS("s-id", "id"); bindS("s-short", "shortTitle"); bindS("s-title", "title");
    bindS("s-hook", "hook"); bindS("s-desc", "description"); bindS("s-long", "longDescription");
    bindS("s-poster", "poster"); bindS("s-scene", "sceneGif"); bindS("s-total", "totalDuration");

    document.getElementById("btn-calc-dur").addEventListener("click", () => {
      const sum = s.episodes.reduce((acc, ep) => acc + parseMMSS(ep.duration), 0);
      s.totalDuration = fmtMMSS(sum); s.episodeCount = s.episodes.length;
      document.getElementById("s-total").value = s.totalDuration;
      markDirty(); notify(`تم حساب المدة الإجمالية: ${s.totalDuration}`);
    });
    document.getElementById("btn-add-ep").addEventListener("click", () => {
      const num = s.episodes.length + 1;
      s.episodes.push({ num, label: `الحلقة ${num}`, title: `حلقة جديدة ${num}`, duration: "", audio: `audio/${s.id}/ep${String(num).padStart(2, "0")}.mp3` });
      s.episodeCount = s.episodes.length; markDirty(); renderTab();
    });
    mount.querySelectorAll("[data-ei]").forEach((el) => el.addEventListener("input", (e) => {
      s.episodes[Number(e.target.dataset.ei)][e.target.dataset.ek] = e.target.value; markDirty();
    }));
    mount.querySelectorAll("[data-ep-up]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.epUp); [s.episodes[i - 1], s.episodes[i]] = [s.episodes[i], s.episodes[i - 1]];
      markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-ep-del]").forEach((b) => b.addEventListener("click", () => {
      s.episodes.splice(Number(b.dataset.epDel), 1); s.episodeCount = s.episodes.length; markDirty(); renderTab();
    }));
  }

  function renderUpload(mount) {
    mount.innerHTML = `
      <div class="card">
        <h2>الرفع الذكي وتوزيع الملفات تلقائيًا</h2>
        <p class="muted">اختر مجلدًا كاملًا أو اسحب مجموعة ملفات صوت وصور. ستقوم المنصة تلقائيًا بترتيبها، قراءة مدة كل ملف MP3، واقتراح التسمية القياسية (<code>ep01.mp3</code>, <code>ep02.mp3</code>...) وتوزيعها على السلسلة المختارة.</p>
        <div class="grid-2" style="margin-bottom:14px;">
          <div>
            <label>السلسلة المستهدفة</label>
            <select id="up-series">
              ${data.series.map((s) => `<option value="${esc(s.id)}" ${s.id === activeSeriesId ? "selected" : ""}>${esc(s.shortTitle)} (${esc(s.id)})</option>`).join("")}
            </select>
          </div>
          <div>
            <label>إضافة ملفات جديدة</label>
            <div class="row">
              <button type="button" class="btn btn-sm" id="btn-pick-folder">اختيار مجلد كامل</button>
              <button type="button" class="btn btn-ghost btn-sm" id="btn-pick-files">اختيار ملفات متعددة</button>
              <input type="file" id="in-folder" webkitdirectory multiple hidden />
              <input type="file" id="in-files" multiple accept="audio/*,image/*" hidden />
            </div>
          </div>
        </div>
        <div class="dropzone" id="up-drop">
          <strong>اسحب مجلد الحلقات أو ملفات MP3 والصور وأفلتها هنا</strong>
          <div class="muted" style="margin-top:6px;">يدعم التسمية التلقائية للعربية والإنجليزية وقراءة المدة الحقيقية لكل حلقة تلقائيًا</div>
        </div>
        <div id="up-queue-area" style="margin-top:16px;"></div>
      </div>`;

    const drawQueue = () => {
      const qa = document.getElementById("up-queue-area");
      if (!uploadQueue.length) { qa.innerHTML = ""; return; }
      qa.innerHTML = `
        <table>
          <thead><tr><th>الملف الأصلي</th><th>النوع</th><th>المدة</th><th>المسار المقترح</th><th>عنوان الحلقة المقترح</th></tr></thead>
          <tbody>
            ${uploadQueue.map((item, i) => `
              <tr>
                <td dir="ltr">${esc(item.file.name)}</td>
                <td>${esc(item.kind)}</td>
                <td dir="ltr">${esc(item.duration || "—")}</td>
                <td><input type="text" dir="ltr" data-uq="${i}" data-uk="targetPath" value="${esc(item.targetPath)}" /></td>
                <td><input type="text" data-uq="${i}" data-uk="title" value="${esc(item.title)}" /></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
        <div class="row" style="margin-top:14px;">
          <button type="button" class="btn" id="btn-apply-queue">تطبيق التوزيع في البيانات المحلية</button>
          <button type="button" class="btn btn-ok" id="btn-upload-gh-queue">رفع الملفات مباشرة إلى GitHub + تحديث البيانات</button>
          <button type="button" class="btn btn-danger btn-sm" id="btn-clear-queue">مسح القائمة</button>
        </div>`;

      qa.querySelectorAll("[data-uq]").forEach((el) => el.addEventListener("input", (e) => {
        uploadQueue[Number(e.target.dataset.uq)][e.target.dataset.uk] = e.target.value;
      }));
      document.getElementById("btn-clear-queue").addEventListener("click", () => { uploadQueue = []; drawQueue(); });
      document.getElementById("btn-apply-queue").addEventListener("click", () => applyQueueToData());
      document.getElementById("btn-upload-gh-queue").addEventListener("click", () => uploadQueueToGitHub());
    };

    const ingestFiles = async (fileList) => {
      const targetSeries = document.getElementById("up-series").value;
      const files = [...fileList].filter((f) => !/^(desktop\.ini|\.ds_store|thumbs\.db)$/i.test(f.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const next = [];
      let audioSeq = 1;
      for (const file of files) {
        const isAudio = file.type.startsWith("audio/") || /\.(mp3|wav|m4a|ogg)$/i.test(file.name);
        const isGif = /\.gif$/i.test(file.name);
        const isImg = file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(file.name);
        if (!isAudio && !isImg) continue;
        const cleanTitle = file.name.replace(/\.[^.]+$/, "").replace(/^(\d+|ep\d+)[\s\-_.]*/i, "").trim() || `الحلقة ${audioSeq}`;
        if (isAudio) {
          const ext = (file.name.match(/\.[^.]+$/) || [".mp3"])[0].toLowerCase();
          const num = String(audioSeq++).padStart(2, "0");
          const dur = await readAudioDuration(file);
          next.push({ file, kind: "صوت", duration: dur, targetPath: `audio/${targetSeries}/ep${num}${ext}`, title: cleanTitle });
        } else if (isGif) {
          next.push({ file, kind: "مشهد GIF", duration: "", targetPath: `assets/scenes/${targetSeries}_scene.gif`, title: "المشهد المتحرك" });
        } else {
          next.push({ file, kind: "غلاف", duration: "", targetPath: `posters/${targetSeries}.jpg`, title: "صورة الغلاف" });
        }
      }
      uploadQueue = next;
      drawQueue();
      notify(`تم تحليل ${next.length} ملفًا وتجهيز التسمية والتوزيع التلقائي.`);
    };

    const applyQueueToData = () => {
      const sid = document.getElementById("up-series").value;
      const s = data.series.find((x) => x.id === sid);
      if (!s) return;
      for (const item of uploadQueue) {
        if (item.kind === "صوت") {
          const existing = s.episodes.find((e) => e.audio === item.targetPath);
          if (existing) { existing.title = item.title; if (item.duration) existing.duration = item.duration; }
          else {
            const num = s.episodes.length + 1;
            s.episodes.push({ num, label: `الحلقة ${num}`, title: item.title, duration: item.duration, audio: item.targetPath });
          }
        } else if (item.kind === "غلاف") { s.poster = item.targetPath; }
        else if (item.kind === "مشهد GIF") { s.sceneGif = item.targetPath; }
      }
      s.episodeCount = s.episodes.length;
      s.totalDuration = fmtMMSS(s.episodes.reduce((acc, ep) => acc + parseMMSS(ep.duration), 0));
      markDirty();
      notify(`تم توزيع الملفات داخل سلسلة «${s.shortTitle}» وتحديث المدة الإجمالية.`);
    };

    const uploadQueueToGitHub = async () => {
      const { token } = getGhConfig();
      if (!token) { notify("أدخل Fine-grained Token في شريط ربط GitHub أولًا.", "err"); return; }
      try {
        for (let i = 0; i < uploadQueue.length; i++) {
          const item = uploadQueue[i];
          if (item.file.size > 24 * 1024 * 1024) {
            notify(`تخطّي ${item.file.name} لأنه أكبر من 24 MB (ارفع الملفات الضخمة عبر Git).`, "err");
            continue;
          }
          notify(`جارٍ رفع ${i + 1}/${uploadQueue.length}: ${item.targetPath}...`, "info");
          const buf = await item.file.arrayBuffer();
          await ghPutFile(item.targetPath, arrayBufferToBase64(buf), `Upload ${item.targetPath} via Admin V2`);
        }
        applyQueueToData();
        await publishDataToGitHub();
      } catch (e) { notify(`تعذّر الرفع: ${e.message}`, "err"); }
    };

    document.getElementById("btn-pick-folder").addEventListener("click", () => document.getElementById("in-folder").click());
    document.getElementById("btn-pick-files").addEventListener("click", () => document.getElementById("in-files").click());
    document.getElementById("in-folder").addEventListener("change", (e) => ingestFiles(e.target.files));
    document.getElementById("in-files").addEventListener("change", (e) => ingestFiles(e.target.files));
    const dz = document.getElementById("up-drop");
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("drag"); ingestFiles(e.dataTransfer.files); });
    drawQueue();
  }

  function renderPages(mount) {
    mount.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:12px;">
          <h2>الصفحات الثابتة المخصّصة (${data.pages.length})</h2>
          <button type="button" class="btn btn-sm" id="btn-add-page">+ إضافة صفحة جديدة</button>
        </div>
        ${data.pages.map((pg, i) => `
          <div class="list-item">
            <div class="row" style="justify-content:space-between;">
              <div class="row">
                <strong>${esc(pg.title)}</strong>
                <a class="btn btn-ghost btn-sm" href="../page.html?slug=${encodeURIComponent(pg.slug)}" target="_blank">معاينة</a>
              </div>
              <div class="row">
                <label class="check-inline"><input type="checkbox" data-pgc="${i}" data-pgk="showInNav" ${pg.showInNav ? "checked" : ""} /> في القائمة العلوية</label>
                <label class="check-inline"><input type="checkbox" data-pgc="${i}" data-pgk="published" ${pg.published !== false ? "checked" : ""} /> منشورة</label>
                <button type="button" class="btn btn-danger btn-sm" data-pg-del="${i}">حذف</button>
              </div>
            </div>
            <div class="grid-3">
              <div><label>الرابط (slug)</label><input type="text" dir="ltr" data-pgi="${i}" data-pgk="slug" value="${esc(pg.slug)}" /></div>
              <div><label>عنوان الصفحة</label><input type="text" data-pgi="${i}" data-pgk="title" value="${esc(pg.title)}" /></div>
              <div><label>اسم الزر في القائمة</label><input type="text" data-pgi="${i}" data-pgk="navLabel" value="${esc(pg.navLabel || "")}" /></div>
            </div>
            <label>الملخص</label><input type="text" data-pgi="${i}" data-pgk="summary" value="${esc(pg.summary || "")}" />
            <label>محتوى الصفحة (افصل الفقرات بسطر فارغ، واستخدم <code>- </code> للقوائم)</label><textarea rows="4" data-pgi="${i}" data-pgk="body">${esc(pg.body || "")}</textarea>
          </div>
        `).join("")}
      </div>`;

    document.getElementById("btn-add-page").addEventListener("click", () => {
      data.pages.push({ slug: `page-${data.pages.length + 1}`, title: "صفحة جديدة", navLabel: "جديد", showInNav: true, published: true, summary: "", body: "" });
      markDirty(); renderTab();
    });
    mount.querySelectorAll("[data-pg-del]").forEach((b) => b.addEventListener("click", () => {
      if (!confirm("حذف هذه الصفحة؟")) return; data.pages.splice(Number(b.dataset.pgDel), 1); markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-pgi]").forEach((el) => el.addEventListener("input", (e) => {
      data.pages[Number(e.target.dataset.pgi)][e.target.dataset.pgk] = e.target.value; markDirty();
    }));
    mount.querySelectorAll("[data-pgc]").forEach((cb) => cb.addEventListener("change", (e) => {
      data.pages[Number(e.target.dataset.pgc)][e.target.dataset.pgk] = e.target.checked; markDirty();
    }));
  }

  function renderAmbient(mount) {
    mount.innerHTML = `
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:12px;">
          <h2>الأصوات الخلفية الهادئة (${data.ambientTracks.length})</h2>
          <button type="button" class="btn btn-sm" id="btn-add-amb">+ إضافة صوت خلفي</button>
        </div>
        ${data.ambientTracks.map((t, i) => `
          <div class="list-item grid-3" style="align-items:end;">
            <div><label>المعرّف</label><input type="text" dir="ltr" data-ai="${i}" data-ak="id" value="${esc(t.id)}" /></div>
            <div><label>الاسم المعروض</label><input type="text" data-ai="${i}" data-ak="label" value="${esc(t.label)}" /></div>
            <div class="row" style="flex-wrap:nowrap;">
              <input type="text" dir="ltr" data-ai="${i}" data-ak="src" value="${esc(t.src || "")}" placeholder="audio/ambient/..." />
              <button type="button" class="btn btn-danger btn-sm" data-a-del="${i}">×</button>
            </div>
          </div>
        `).join("")}
      </div>`;
    document.getElementById("btn-add-amb").addEventListener("click", () => {
      data.ambientTracks.push({ id: `amb-${Date.now()}`, label: "صوت هادئ جديد", src: "audio/ambient/" }); markDirty(); renderTab();
    });
    mount.querySelectorAll("[data-a-del]").forEach((b) => b.addEventListener("click", () => {
      data.ambientTracks.splice(Number(b.dataset.aDel), 1); markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-ai]").forEach((el) => el.addEventListener("input", (e) => {
      data.ambientTracks[Number(e.target.dataset.ai)][e.target.dataset.ak] = e.target.value; markDirty();
    }));
  }

  function renderModeration(mount) {
    mount.innerHTML = `
      <div class="card">
        <h2>استيراد تذكرة مشاركة واردة عبر البريد</h2>
        <p class="muted">الصق نص JSON القادم في بريد <code>${esc(data.portal.notificationEmail || "contact@essam.murad.com")}</code> ليضاف فورًا إلى صندوق المراجعة.</p>
        <textarea id="mod-import-text" rows="3" dir="ltr" placeholder='{"type":"article","title":"...","author":"...","email":"...","phone":"...","summary":"..."}'></textarea>
        <div class="row" style="margin-top:8px;">
          <button type="button" class="btn btn-sm" id="btn-mod-import">إضافة لصندوق المراجعة</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-mod-add-manual">+ إضافة يدوية مباشرة للمجتمع</button>
        </div>
      </div>
      <div class="card">
        <h2>صندوق المراجعة (بانتظار الاعتماد: ${data.submissions.length})</h2>
        ${!data.submissions.length ? `<p class="muted">لا توجد مشاركات معلّقة حاليًا.</p>` : data.submissions.map((sub, i) => `
          <div class="list-item">
            <div class="row" style="justify-content:space-between;">
              <strong>${esc(sub.title)} <span class="badge">${esc(sub.type)}</span></strong>
              <div class="row">
                <button type="button" class="btn btn-ok btn-sm" data-sub-ok="${i}">اعتماد ونشر</button>
                <button type="button" class="btn btn-danger btn-sm" data-sub-no="${i}">رفض</button>
              </div>
            </div>
            <div class="muted">${esc(sub.author)} • ${esc(sub.email)} • ${esc(sub.phone)}</div>
            <p style="margin:6px 0 0;font-size:.9rem;">${esc(sub.summary)}</p>
          </div>
        `).join("")}
      </div>
      <div class="card">
        <h2>عناصر المجتمع المنشورة (${data.community.length})</h2>
        ${!data.community.length ? `<p class="muted">لا توجد دورات أو مسابقات أو مقالات منشورة بعد.</p>` : data.community.map((it, i) => `
          <div class="list-item row" style="justify-content:space-between;">
            <div><strong>${esc(it.title)}</strong> <span class="badge badge-ok">${esc(it.type)}</span> <span class="muted">${esc(it.author || "")}</span></div>
            <button type="button" class="btn btn-danger btn-sm" data-comm-del="${i}">حذف</button>
          </div>
        `).join("")}
      </div>`;

    document.getElementById("btn-mod-import").addEventListener("click", () => {
      try {
        const obj = JSON.parse(document.getElementById("mod-import-text").value.trim());
        if (!obj || !obj.title) throw new Error("missing title");
        data.submissions.push({ ...obj, id: obj.id || `sub-${Date.now()}`, status: "pending" });
        markDirty(); renderTab(); notify("تمت إضافة المشاركة إلى صندوق المراجعة.");
      } catch (_) { notify("صيغة JSON غير صالحة.", "err"); }
    });
    document.getElementById("btn-mod-add-manual").addEventListener("click", () => {
      const title = prompt("عنوان المقال / الدورة / المسابقة:");
      if (!title) return;
      const type = prompt("النوع (article / course / competition):", "article") || "article";
      const summary = prompt("وصف مختصر:") || "";
      data.community.push({ id: `comm-${Date.now()}`, type, title, summary, author: "الإدارة", date: new Date().toISOString().slice(0, 10), status: "published" });
      markDirty(); renderTab();
    });
    mount.querySelectorAll("[data-sub-ok]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.subOk);
      const item = data.submissions.splice(i, 1)[0];
      data.community.push({ ...item, status: "published" });
      markDirty(); renderTab(); notify("تم اعتماد المشاركة ونشرها في صفحة المجتمع.");
    }));
    mount.querySelectorAll("[data-sub-no]").forEach((b) => b.addEventListener("click", () => {
      data.submissions.splice(Number(b.dataset.subNo), 1); markDirty(); renderTab();
    }));
    mount.querySelectorAll("[data-comm-del]").forEach((b) => b.addEventListener("click", () => {
      data.community.splice(Number(b.dataset.commDel), 1); markDirty(); renderTab();
    }));
  }

  function renderHealth(mount) {
    const issues = [];
    const seenIds = new Set();
    for (const s of data.series) {
      if (seenIds.has(s.id)) issues.push(`معرّف سلسلة مكرّر: ${s.id}`);
      seenIds.add(s.id);
      if (!s.poster) issues.push(`السلسلة ${s.id} بدون صورة غلاف`);
      s.episodes.forEach((ep, idx) => {
        if (!ep.audio) issues.push(`${s.id} الحلقة ${idx + 1}: مسار الصوت فارغ`);
        if (!ep.duration) issues.push(`${s.id} الحلقة ${idx + 1}: المدة غير محدّدة`);
      });
    }
    const totalEps = data.series.reduce((a, s) => a + s.episodes.length, 0);
    mount.innerHTML = `
      <div class="card">
        <h2>فحص صحة البيانات والروابط قبل النشر</h2>
        <div class="grid-3" style="margin-bottom:14px;">
          <div class="list-item"><div class="muted">السلاسل</div><strong style="font-size:1.3rem;">${data.series.length}</strong></div>
          <div class="list-item"><div class="muted">إجمالي الحلقات</div><strong style="font-size:1.3rem;">${totalEps}</strong></div>
          <div class="list-item"><div class="muted">الملاحظات المكتشفة</div><strong style="font-size:1.3rem;color:${issues.length ? "#f2a9a9" : "#8ee5b0"};">${issues.length}</strong></div>
        </div>
        ${!issues.length ? `<div class="alert alert-ok">البيانات سليمة 100% وجاهزة للنشر!</div>` : issues.map((x) => `<div class="alert alert-err">${esc(x)}</div>`).join("")}
      </div>
      <div class="card">
        <h2>استعادة نسخة احتياطية (JSON)</h2>
        <input type="file" id="restore-file" accept=".json,application/json" />
      </div>`;
    document.getElementById("restore-file").addEventListener("change", (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const parsed = JSON.parse(String(r.result));
          if (!parsed || !Array.isArray(parsed.series)) throw new Error();
          data = ensureV2Shape(parsed); markDirty(); renderTab(); notify("تمت استعادة النسخة الاحتياطية بنجاح.");
        } catch (_) { notify("ملف النسخة الاحتياطية غير صالح.", "err"); }
      };
      r.readAsText(f, "utf-8");
    });
  }

  async function publishDataToGitHub() {
    const json = JSON.stringify(data, null, 2) + "\n";
    const js = "window.PORTAL_DATA = " + JSON.stringify(data, null, 2) + ";\n";
    notify("جارٍ نشر data.json و js/data.js إلى GitHub...", "info");
    await ghPutFile("data.json", utf8ToBase64(json), "Update data.json via Admin V2");
    await ghPutFile("js/data.js", utf8ToBase64(js), "Update js/data.js via Admin V2");
    localStorage.removeItem(DRAFT_KEY);
    document.getElementById("draft-badge").hidden = true;
    notify("تم النشر بنجاح على GitHub! سيتحدّث الموقع خلال ~30 ثانية.");
  }

  /* ---------- Boot ---------- */
  document.getElementById("gh-repo").value = sessionStorage.getItem(GH_REPO_KEY) || "wahat-al-fikr/wahat-al-fikr.github.io";
  document.getElementById("gh-token").value = sessionStorage.getItem(GH_TOKEN_KEY) || "";
  document.getElementById("gh-token").addEventListener("input", (e) => sessionStorage.setItem(GH_TOKEN_KEY, e.target.value));
  document.getElementById("gh-repo").addEventListener("input", (e) => sessionStorage.setItem(GH_REPO_KEY, e.target.value));
  if (localStorage.getItem(DRAFT_KEY)) document.getElementById("draft-badge").hidden = false;

  document.getElementById("btn-gh-test").addEventListener("click", async () => {
    try {
      const info = await ghRequest("");
      setGhBadge(`متصل: ${info.full_name}`, "badge-ok");
      notify("تم التحقق من الاتصال بالمستودع بنجاح.");
    } catch (e) { setGhBadge("فشل الاتصال", "badge-err"); notify(e.message, "err"); }
  });
  document.getElementById("btn-gh-clear").addEventListener("click", () => {
    sessionStorage.removeItem(GH_TOKEN_KEY); document.getElementById("gh-token").value = ""; setGhBadge("غير متصل");
  });

  document.querySelectorAll("#admin-tabs .tab").forEach((t) => t.addEventListener("click", () => {
    activeTab = t.dataset.tab; renderTab();
  }));

  document.getElementById("btn-publish-gh").addEventListener("click", async () => {
    try { await publishDataToGitHub(); } catch (e) { notify(`تعذّر النشر: ${e.message}`, "err"); }
  });
  document.getElementById("btn-export-json").addEventListener("click", () => {
    downloadFile("data.json", JSON.stringify(data, null, 2) + "\n", "application/json;charset=utf-8");
    notify("تم تنزيل data.json.");
  });
  document.getElementById("btn-export-js").addEventListener("click", () => {
    downloadFile("data.js", "window.PORTAL_DATA = " + JSON.stringify(data, null, 2) + ";\n", "application/javascript;charset=utf-8");
    notify("تم تنزيل data.js (ضعه داخل مجلد js/).");
  });
  document.getElementById("btn-backup").addEventListener("click", () => {
    downloadFile(`wahat-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), "application/json;charset=utf-8");
    notify("تم حفظ نسخة احتياطية كاملة.");
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    if (!confirm("تجاهل جميع المسودات المحلية والعودة للنسخة الأصلية؟")) return;
    localStorage.removeItem(DRAFT_KEY); data = ensureV2Shape(clone(baseData));
    document.getElementById("draft-badge").hidden = true; renderTab(); notify("تمت استعادة النسخة الأصلية.");
  });

  renderTab();
})();
