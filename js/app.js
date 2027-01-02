/* =========================================================
   واحة الفكر — Unified Portal Application
   Zero visible admin links | Hidden trigger: 5 logo clicks or Ctrl/Cmd+Shift+A
   ========================================================= */
(function () {
  "use strict";

  const DATA = window.PORTAL_DATA || { portal: {}, ambientTracks: [], series: [] };
  const STORAGE = {
    theme: "portal_theme_v1",
    notes: "portal_notes_v1",
    notesPrivacyAck: "portal_notes_privacy_ack_v1",
    speed: "portal_speed_v1",
    volume: "portal_volume_v2",
    playMode: "portal_play_mode_v2",
    ambient: "portal_ambient_v1",
    ambientVol: "portal_ambient_vol_v1",
    lastTrack: "portal_last_track_v1",
    progress: "portal_progress_v2",
    completed: "portal_completed_v2"
  };

  const PLAY_MODES = [
    { id: "continuous", label: "متواصل", title: "الاستمرار تلقائيًا للحلقة التالية" },
    { id: "repeat-one", label: "تكرار", title: "تكرار الحلقة الحالية" },
    { id: "stop-after", label: "توقف", title: "التوقف بعد نهاية الحلقة الحالية" }
  ];

  function loadJsonStorage(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; } catch (_) { return fallback; }
  }
  function saveJsonStorage(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }
  function epKey(seriesId, epIndex) { return `${seriesId}:${epIndex}`; }
  let sleepTimerId = null;
  let sleepEndOfEpisode = false;
  let playModeIdx = 0;
  let lastVolume = 1;
  let activeTranscript = null;
  let activeTrackMeta = null;
  let speechRec = null;
  const transcriptCache = new Map();
  let lastActiveSegIdx = -1;
  let activeNotesTab = "notes";

  function escHtml(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function loadTranscriptForTrack(seriesId, audioPath, fallbackSegments) {
    if (!seriesId || !audioPath) {
      activeTranscript = fallbackSegments || null;
      renderTranscriptPanel();
      return;
    }
    try {
      let bank = transcriptCache.get(seriesId);
      if (!bank) {
        const res = await fetch(`transcripts/${encodeURIComponent(seriesId)}.json`);
        if (res.ok) {
          bank = await res.json();
          transcriptCache.set(seriesId, bank);
        } else {
          bank = {};
          transcriptCache.set(seriesId, bank);
        }
      }
      const entry = bank[audioPath];
      if (entry && Array.isArray(entry.segments) && entry.segments.length) {
        activeTranscript = entry.segments.map((sg) => ({
          start: typeof sg.startSec === "number" ? sg.startSec : 0,
          end: typeof sg.endSec === "number" ? sg.endSec : 0,
          startLabel: sg.start || formatTime(sg.startSec || 0),
          endLabel: sg.end || formatTime(sg.endSec || 0),
          text: sg.text || ""
        }));
      } else {
        activeTranscript = fallbackSegments || null;
      }
    } catch (_) {
      activeTranscript = fallbackSegments || null;
    }
    lastActiveSegIdx = -1;
    renderTranscriptPanel();
  }

  function renderTranscriptPanel() {
    const wrap = document.getElementById("notes-transcript-wrap");
    if (!wrap) return;
    if (!activeTranscript || !activeTranscript.length) {
      wrap.innerHTML = `<div class="transcript-empty">النص الكامل الموقّت لهذا المقطع غير متوفر بعد.<br />يمكنك استخدام زر <strong>«إملاء صوتي»</strong> داخل تبويب دفتر الخواطر أو إضافة نصك يدويًا مع التوقيت.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="transcript-head-actions">
        <span>${activeTranscript.length} فقرة موقّتة — انقر على أي جملة للانتقال فورًا</span>
        <button type="button" class="transcript-copy-btn" id="transcript-copy-all">نقل الكل للدفتر</button>
      </div>
      ${activeTranscript.map((sg, i) => `
        <div class="transcript-seg" data-seg-idx="${i}">
          <span class="transcript-ts" dir="ltr">${escHtml(sg.startLabel || formatTime(sg.start))}</span>
          <span class="transcript-text">${escHtml(sg.text)}</span>
          <button type="button" class="transcript-copy-btn" data-seg-copy="${i}" title="نقل هذه الجملة إلى دفتر الخواطر">+ نقل</button>
        </div>
      `).join("")}
    `;
    const copyAllBtn = document.getElementById("transcript-copy-all");
    if (copyAllBtn) {
      copyAllBtn.addEventListener("click", () => {
        const btn = document.getElementById("insert-all-btn");
        if (btn) btn.click();
        switchNotesTab("notes");
      });
    }
    wrap.querySelectorAll(".transcript-seg").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-seg-copy]")) return;
        const idx = Number(el.dataset.segIdx);
        const sg = activeTranscript[idx];
        if (!sg) return;
        if (audio.src) {
          audio.currentTime = Math.max(0, sg.start || 0);
          if (audio.paused) {
            audio.play().then(() => { state.isPlaying = true; syncPlayingUI(); maybePlayAmbient(); }).catch(() => {});
          }
          highlightTranscriptSegment(sg.start || 0);
        }
      });
    });
    wrap.querySelectorAll("[data-seg-copy]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sg = activeTranscript[Number(btn.dataset.segCopy)];
        if (!sg) return;
        const ta = document.getElementById("notes-textarea");
        if (ta) {
          const line = `\n[${sg.startLabel || formatTime(sg.start)}] ${sg.text}\n`;
          const pos = ta.selectionStart ?? ta.value.length;
          ta.value = ta.value.slice(0, pos) + line + ta.value.slice(pos);
          ta.dispatchEvent(new Event("input"));
          toast("تم نقل الفقرة إلى دفتر الخواطر.");
        }
      });
    });
    highlightTranscriptSegment(audio.currentTime || 0);
  }

  function highlightTranscriptSegment(currentSec) {
    if (!activeTranscript || !activeTranscript.length) return;
    let idx = activeTranscript.findIndex((sg) => currentSec >= sg.start && currentSec < (sg.end || sg.start + 6));
    if (idx < 0 && currentSec >= activeTranscript[activeTranscript.length - 1].start) {
      idx = activeTranscript.length - 1;
    }
    if (idx === lastActiveSegIdx) return;
    lastActiveSegIdx = idx;
    const wrap = document.getElementById("notes-transcript-wrap");
    if (!wrap) return;
    wrap.querySelectorAll(".transcript-seg").forEach((el) => {
      const isAct = Number(el.dataset.segIdx) === idx;
      el.classList.toggle("active", isAct);
      if (isAct && activeNotesTab === "transcript") {
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  }

  function switchNotesTab(tab) {
    activeNotesTab = tab === "transcript" ? "transcript" : "notes";
    const paper = document.querySelector(".notes-paper-wrap");
    const tr = document.getElementById("notes-transcript-wrap");
    const tb = document.querySelector(".notes-toolbar");
    document.querySelectorAll(".notes-view-tab").forEach((b) => b.classList.toggle("active", b.dataset.notesTab === activeNotesTab));
    if (paper) paper.style.display = activeNotesTab === "notes" ? "flex" : "none";
    if (tb) tb.style.display = activeNotesTab === "notes" ? "flex" : "none";
    if (tr) tr.classList.toggle("open", activeNotesTab === "transcript");
    if (activeNotesTab === "transcript") highlightTranscriptSegment(audio.currentTime || 0);
  }

  const SPEEDS = [1, 1.25, 1.5, 2];

  const ICONS = {
    play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.5v13l10.5-6.5L8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 5h4v14H7V5zm6 0h4v14h-4V5z"/></svg>',
    prev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 6h2v12H6V6zm3.5 6l8.5 6V6l-8.5 6z"/></svg>',
    next: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M16 6h2v12h-2V6zM6 18l8.5-6L6 6v12z"/></svg>',
    note: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
    gift: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
    waves: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    logo: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 16 0"/><rect x="3" y="12" width="4" height="6" rx="1.5"/><rect x="17" y="12" width="4" height="6" rx="1.5"/><path d="M12 8v8"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'
  };

  const state = {
    seriesId: null,
    epIndex: 0,
    isPlaying: false,
    speedIdx: 0,
    giftContext: null
  };

  const audio = new Audio();
  audio.preload = "metadata";

  const ambient = new Audio();
  ambient.loop = true;
  ambient.preload = "none";

  let toastTimer = null;
  function toast(msg) {
    let el = document.getElementById("portal-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "portal-toast";
      el.className = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function getSeries(id) {
    return DATA.series.find((s) => s.id === id);
  }

  /* ---------- Theme ---------- */
  function applyTheme(theme) {
    const valid = ["obsidian", "daylight", "studio"].includes(theme) ? theme : "obsidian";
    document.documentElement.setAttribute("data-theme", valid);
    try { localStorage.setItem(STORAGE.theme, valid); } catch (_) {}
    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === valid);
    });
  }

  function initTheme() {
    let saved = "obsidian";
    try { saved = localStorage.getItem(STORAGE.theme) || "obsidian"; } catch (_) {}
    applyTheme(saved);
  }

  /* ---------- Hidden Admin Trigger ---------- */
  function initHiddenTrigger() {
    let clicks = 0;
    let clickTimer = null;
    let navTimer = null;
    const brand = document.querySelector(".brand-mark");
    if (brand) {
      brand.addEventListener("click", (e) => {
        e.preventDefault();
        clicks += 1;
        clearTimeout(clickTimer);
        clearTimeout(navTimer);

        if (clicks >= 5) {
          clicks = 0;
          window.location.href = "manage/index.html";
          return;
        }

        const isHome = document.body.dataset.page === "home";
        clickTimer = setTimeout(() => { clicks = 0; }, 1800);
        if (!isHome && clicks === 1) {
          navTimer = setTimeout(() => {
            if (clicks === 1) window.location.href = "index.html";
          }, 420);
        }
      });
    }
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        window.location.href = "manage/index.html";
      }
    });
  }

  /* ---------- Shared Chrome (Header, Footer, Player, Drawers) ---------- */
  function renderHeader(activePage) {
    const mount = document.getElementById("site-header");
    if (!mount) return;
    const seriesItems = DATA.series.filter((s) => s.published !== false);
    const nadwaSeries = seriesItems.filter((s) => s.id.startsWith("nadwa"));
    const otherSeries = seriesItems.filter((s) => !s.id.startsWith("nadwa"));
    const customPages = (DATA.pages || []).filter((p) => p.published !== false && p.showInNav);
    const getNadwaMenuLabel = (s) => {
      if (s.menuLabel) return s.menuLabel;
      if (s.id === "nadwa-s1") return "1. مناظرات في الشبهات المعاصرة";
      if (s.id === "nadwa-s2") return "2. معركة العقول";
      if (s.id === "nadwa-s3") return "3. النسوية والمرأة في ميزان الوحي";
      if (s.id === "nadwa-s4") return "4. الرجولة والأنوثة في زمن الأزمة الاقتصادية";
      if (s.id === "nadwa-s5") return "5. الإلحاد الصامت وأزمة المعنى";
      return s.subtitle || s.shortTitle;
    };
    const isSeriesActive = seriesItems.some((s) => s.id === activePage);
    const isCommunityActive = activePage === "community" || activePage === "contribute";
    const isAboutActive = activePage === "contact" || activePage.startsWith("page:");

    mount.innerHTML = `
      <header class="site-header">
        <div class="container header-inner">
          <a href="index.html" class="brand-mark" aria-label="${DATA.portal.title}">
            <span class="brand-emblem">${ICONS.logo}</span>
            <span class="brand-text">
              <span class="brand-title">${DATA.portal.title}</span>
              <span class="brand-sub">حِوارٌ وبرهانٌ وسكينة</span>
            </span>
          </a>

          <nav class="header-nav" aria-label="التنقل الرئيسي">
            <a class="nav-link ${activePage === "home" ? "active" : ""}" href="index.html">الرئيسية</a>

            <div class="nav-dropdown">
              <button type="button" class="nav-link nav-drop-btn ${isSeriesActive ? "active" : ""}" aria-expanded="false">
                <span>السلاسل الصوتية</span>
                <span class="nav-caret">▾</span>
              </button>
              <div class="nav-drop-menu nav-drop-wide">
                <div class="nav-drop-group-title">ندوة الجامعة</div>
                ${nadwaSeries.map((s) => `
                  <a class="nav-drop-item ${activePage === s.id ? "active" : ""}" href="${s.slug || `series.html?id=${encodeURIComponent(s.id)}`}">
                    <span>${getNadwaMenuLabel(s)}</span>
                    <span class="nav-drop-meta">${s.episodes.length}</span>
                  </a>
                `).join("")}
                <div class="nav-drop-sep"></div>
                <div class="nav-drop-group-title">تأملات وحكايات</div>
                ${otherSeries.map((s) => `
                  <a class="nav-drop-item ${activePage === s.id ? "active" : ""}" href="${s.slug || `series.html?id=${encodeURIComponent(s.id)}`}">
                    <span>${s.shortTitle}</span>
                    <span class="nav-drop-meta">${s.episodes.length}</span>
                  </a>
                `).join("")}
              </div>
            </div>

            <a class="nav-link ${activePage === "articles" ? "active" : ""}" href="articles.html">المقالات</a>

            <div class="nav-dropdown">
              <button type="button" class="nav-link nav-drop-btn ${isCommunityActive ? "active" : ""}" aria-expanded="false">
                <span>المجتمع</span>
                <span class="nav-caret">▾</span>
              </button>
              <div class="nav-drop-menu">
                <a class="nav-drop-item ${activePage === "community" ? "active" : ""}" href="community.html">الدورات والمسابقات</a>
                <a class="nav-drop-item ${activePage === "contribute" ? "active" : ""}" href="contribute.html">أرسل مشاركتك</a>
              </div>
            </div>

            <div class="nav-dropdown">
              <button type="button" class="nav-link nav-drop-btn ${isAboutActive ? "active" : ""}" aria-expanded="false">
                <span>عن الواحة</span>
                <span class="nav-caret">▾</span>
              </button>
              <div class="nav-drop-menu">
                <a class="nav-drop-item ${activePage === "page:about" ? "active" : ""}" href="page.html?slug=about">عن واحة الفكر</a>
                ${customPages.filter((p) => p.slug !== "about").map((p) => `
                  <a class="nav-drop-item ${activePage === "page:" + p.slug ? "active" : ""}" href="page.html?slug=${encodeURIComponent(p.slug)}">${p.navLabel || p.title}</a>
                `).join("")}
                <a class="nav-drop-item ${activePage === "contact" ? "active" : ""}" href="contact.html">اتصل بنا</a>
              </div>
            </div>
          </nav>

          <div class="header-actions">
            <div class="theme-switcher" role="group" aria-label="اختيار المظهر">
              <button type="button" class="theme-btn" data-theme="obsidian">ليلي دافئ</button>
              <button type="button" class="theme-btn" data-theme="daylight">نهاري مشرق</button>
              <button type="button" class="theme-btn" data-theme="studio">استوديو عصري</button>
            </div>
            <button type="button" class="icon-pill-btn header-notes-btn" id="open-notes-btn" aria-label="دفتر الخواطر">
              ${ICONS.note}
              <span class="notes-btn-label">دفتر الخواطر</span>
            </button>
            <button type="button" class="mobile-menu-btn" id="btn-mobile-menu" aria-label="القائمة" aria-expanded="false">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            </button>
          </div>
        </div>
        <div class="mobile-nav-drawer" id="mobile-nav-drawer" aria-hidden="true">
          <div class="mobile-nav-section-title">التنقل السريع</div>
          <div class="mobile-nav-grid">
            <a class="mobile-nav-link ${activePage === "home" ? "active" : ""}" href="index.html">الرئيسية</a>
            <a class="mobile-nav-link ${activePage === "articles" ? "active" : ""}" href="articles.html">المقالات</a>
            <a class="mobile-nav-link ${activePage === "community" ? "active" : ""}" href="community.html">الدورات والمسابقات</a>
            <a class="mobile-nav-link ${activePage === "contribute" ? "active" : ""}" href="contribute.html">أرسل مشاركتك</a>
            <a class="mobile-nav-link ${activePage === "page:about" ? "active" : ""}" href="page.html?slug=about">عن واحة الفكر</a>
            <a class="mobile-nav-link ${activePage === "contact" ? "active" : ""}" href="contact.html">اتصل بنا</a>
          </div>
          <div class="mobile-nav-section-title">ندوة الجامعة</div>
          <div class="mobile-nav-list">
            ${nadwaSeries.map((s) => `
              <a class="mobile-nav-series ${activePage === s.id ? "active" : ""}" href="${s.slug || `series.html?id=${encodeURIComponent(s.id)}`}">
                <span>${getNadwaMenuLabel(s)}</span>
                <span class="mobile-nav-meta">${s.episodes.length} حلقة</span>
              </a>
            `).join("")}
          </div>
          <div class="mobile-nav-section-title">تأملات وحكايات</div>
          <div class="mobile-nav-list">
            ${otherSeries.map((s) => `
              <a class="mobile-nav-series ${activePage === s.id ? "active" : ""}" href="${s.slug || `series.html?id=${encodeURIComponent(s.id)}`}">
                <span>${s.shortTitle}</span>
                <span class="mobile-nav-meta">${s.episodes.length} حلقة</span>
              </a>
            `).join("")}
          </div>
          <div class="mobile-nav-section-title">المظهر</div>
          <div class="mobile-theme-row">
            <button type="button" class="theme-btn" data-theme="obsidian">ليلي دافئ</button>
            <button type="button" class="theme-btn" data-theme="daylight">نهاري مشرق</button>
            <button type="button" class="theme-btn" data-theme="studio">استوديو عصري</button>
          </div>
        </div>
      </header>
    `;
    mount.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.theme));
    });
    const notesBtn = document.getElementById("open-notes-btn");
    if (notesBtn) notesBtn.addEventListener("click", openNotes);

    // Desktop dropdown toggle & outside click close
    const closeAllDrops = () => {
      mount.querySelectorAll(".nav-dropdown.open").forEach((d) => {
        d.classList.remove("open");
        const b = d.querySelector(".nav-drop-btn");
        if (b) b.setAttribute("aria-expanded", "false");
      });
    };
    mount.querySelectorAll(".nav-drop-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const wrap = btn.closest(".nav-dropdown");
        const willOpen = !wrap.classList.contains("open");
        closeAllDrops();
        if (willOpen) {
          wrap.classList.add("open");
          btn.setAttribute("aria-expanded", "true");
        }
      });
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".nav-dropdown")) closeAllDrops();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllDrops();
    });

    const menuBtn = document.getElementById("btn-mobile-menu");
    const menuDrawer = document.getElementById("mobile-nav-drawer");
    if (menuBtn && menuDrawer) {
      menuBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = menuDrawer.classList.toggle("open");
        menuBtn.setAttribute("aria-expanded", String(open));
        menuDrawer.setAttribute("aria-hidden", String(!open));
      });
      document.addEventListener("click", (e) => {
        if (!menuDrawer.contains(e.target) && !menuBtn.contains(e.target)) {
          menuDrawer.classList.remove("open");
          menuBtn.setAttribute("aria-expanded", "false");
          menuDrawer.setAttribute("aria-hidden", "true");
        }
      });
    }
  }

  function renderFooter() {
    const mount = document.getElementById("site-footer");
    if (!mount) return;
    mount.innerHTML = `
      <footer class="site-footer">
        <div class="container">
          <p class="footer-verse">${DATA.portal.footerVerse || ""}</p>
          <p>واحة الفكر — مكتبةٌ حِواريّةٌ متاحةٌ للاستماع الهادئ والمشاركة.</p>
        </div>
      </footer>
    `;
  }

  function renderOverlays() {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <!-- Persistent Bottom Audio Player -->
      <div class="player-bar" role="region" aria-label="مشغّل الصوت">
        <div class="container player-inner">
          <div class="player-track">
            <img class="player-thumb" id="player-thumb" src="${DATA.series[0]?.poster || ""}" alt="" />
            <div class="player-titles">
              <div class="player-ep-title" id="player-ep-title">اختر حلقةً لبدء الاستماع</div>
              <div class="player-series-title" id="player-series-title">${DATA.portal.title}</div>
            </div>
          </div>

          <div class="player-center">
            <div class="player-controls">
              <button type="button" class="ctrl-btn" id="btn-prev" title="الحلقة السابقة" aria-label="الحلقة السابقة">${ICONS.prev}</button>
              <button type="button" class="ctrl-btn ctrl-btn-main" id="btn-play" title="تشغيل أو إيقاف" aria-label="تشغيل أو إيقاف">${ICONS.play}</button>
              <button type="button" class="ctrl-btn" id="btn-next" title="الحلقة التالية" aria-label="الحلقة التالية">${ICONS.next}</button>
            </div>
            <div class="player-progress">
              <span class="time-label" id="time-current">0:00</span>
              <input type="range" class="scrubber" id="player-scrubber" min="0" max="100" step="0.1" value="0" aria-label="شريط التقدم" />
              <span class="time-label" id="time-total">0:00</span>
            </div>
          </div>

          <div class="player-extras">
            <div class="volume-control" title="درجة الصوت">
              <button type="button" class="speed-btn" id="btn-mute" aria-label="كتم أو تفعيل الصوت">🔊</button>
              <input type="range" class="vol-slider" id="player-volume" min="0" max="1" step="0.02" value="1" aria-label="مستوى الصوت" />
            </div>
            <button type="button" class="mode-btn" id="btn-play-mode" title="وضع التشغيل">متواصل</button>
            <button type="button" class="speed-btn" id="btn-speed" title="سرعة التشغيل">1x</button>
            <div class="ambient-wrap">
              <button type="button" class="icon-pill-btn" id="btn-ambient-toggle" aria-expanded="false">
                ${ICONS.waves}
                <span>أجواء هادئة</span>
              </button>
              <div class="ambient-popover" id="ambient-popover">
                <h4>أجواء هادئة في الخلفية</h4>
                <select class="ambient-select" id="ambient-select" aria-label="اختيار الصوت الخلفي">
                  ${DATA.ambientTracks.map((t) => `<option value="${t.id}">${t.label}</option>`).join("")}
                </select>
                <div class="ambient-vol-row">
                  <span>100%</span>
                  <input type="range" class="scrubber" id="ambient-vol" min="0" max="1" step="0.01" value="0.18" aria-label="مستوى الصوت الخلفي" />
                  <span id="ambient-vol-label">18%</span>
                </div>
              </div>
            </div>
            <button type="button" class="ep-action-btn" id="player-note-btn" title="تدوين خاطر" aria-label="تدوين خاطر">${ICONS.note}</button>
            <button type="button" class="ep-action-btn" id="player-gift-btn" title="إهداء الحلقة" aria-label="إهداء الحلقة">${ICONS.gift}</button>
          </div>
        </div>
      </div>

      <!-- Fine Writing-Paper Notes Drawer -->
      <div class="drawer-backdrop" id="notes-backdrop" aria-hidden="true">
        <aside class="notes-drawer" role="dialog" aria-label="دفتر الخواطر">
          <div class="notes-letterhead">
            <div>
              <div class="notes-letterhead-title">دفترُ الخواطرِ والتأمّلات</div>
              <div class="notes-letterhead-sub">واحة الفكر</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="paper-btn" id="open-notes-privacy-btn" title="بيان خصوصية وسرية الملاحظات">الخصوصية</button>
              <button type="button" class="notes-close" id="close-notes-btn" aria-label="إغلاق">${ICONS.close}</button>
            </div>
          </div>
          <div class="notes-audio-bar" aria-label="التحكم في الصوت داخل الدفتر">
            <div class="notes-audio-meta">
              <span class="notes-audio-title" id="notes-audio-title">لا يوجد صوت نشط</span>
              <span dir="ltr" id="notes-audio-time">0:00</span>
            </div>
            <div class="notes-audio-controls">
              <button type="button" class="notes-ctrl-btn" id="notes-back-btn" title="تأخير 10 ثوانٍ">-10ث</button>
              <button type="button" class="notes-ctrl-btn" id="notes-play-btn" title="تشغيل أو إيقاف">تشغيل</button>
              <button type="button" class="notes-ctrl-btn" id="notes-fwd-btn" title="تقديم 10 ثوانٍ">+10ث</button>
              <button type="button" class="notes-ctrl-btn" id="notes-speed-btn" title="سرعة التشغيل">1x</button>
            </div>
          </div>
          <div class="notes-view-tabs" role="tablist">
            <button type="button" class="notes-view-tab active" data-notes-tab="notes">دفتر الخواطر</button>
            <button type="button" class="notes-view-tab" data-notes-tab="transcript">النص المتزامن</button>
          </div>
          <div class="notes-toolbar">
            <button type="button" class="paper-btn" id="insert-ts-btn">إدراج التوقيت</button>
            <button type="button" class="paper-btn" id="insert-ep-btn">نقل الحلقة</button>
            <button type="button" class="paper-btn" id="insert-seg-btn">الفقرة الحالية</button>
            <button type="button" class="paper-btn" id="insert-all-btn">كل النص بالتوقيت</button>
            <button type="button" class="paper-btn" id="notes-dictate-btn">إملاء صوتي</button>
            <button type="button" class="paper-btn" id="download-notes-btn">حفظ نصي</button>
            <button type="button" class="paper-btn" id="print-notes-btn">طباعة</button>
            <button type="button" class="paper-btn" id="clear-notes-btn">مسح</button>
          </div>
          <div class="notes-paper-wrap">
            <textarea class="notes-textarea" id="notes-textarea" placeholder="اكتب خواطرك وملاحظاتك هنا... يُحفظ كل ما تكتبه تلقائيًا."></textarea>
          </div>
          <div class="notes-transcript-wrap" id="notes-transcript-wrap"></div>
          <div class="notes-status">
            <span id="notes-save-status">محفوظ تلقائيًا على جهازك</span>
            <span id="notes-char-count">0 حرف</span>
          </div>
        </aside>
      </div>

      <!-- Episode Gifting Modal -->
      <div class="modal-backdrop" id="gift-backdrop" aria-hidden="true">
        <div class="modal-card" role="dialog" aria-label="إهداء حلقة">
          <div class="modal-header">
            <h3>إهداء حلقة لصديق</h3>
            <button type="button" class="ep-action-btn" id="close-gift-btn" aria-label="إغلاق">${ICONS.close}</button>
          </div>
          <div class="field-group">
            <label for="gift-recipient">اسم المُهدى إليه</label>
            <input id="gift-recipient" type="text" placeholder="مثال: أحمد، أو صديقي العزيز" />
          </div>
          <div class="field-group">
            <label for="gift-message">رسالة شخصية (اختيارية)</label>
            <textarea id="gift-message" rows="3" placeholder="أردتُ أن أشاركك هذه الحلقة الهادئة..."></textarea>
          </div>
          <div class="gift-preview" id="gift-preview"></div>
          <div class="modal-actions">
            <a class="btn-primary" id="gift-whatsapp" target="_blank" rel="noopener">إرسال عبر واتساب</a>
            <a class="btn-secondary" id="gift-email">إرسال عبر البريد</a>
            <button type="button" class="btn-secondary" id="gift-copy">نسخ الرسالة</button>
          </div>
        </div>
      </div>

      <!-- Notes Privacy Notice Modal -->
      <div class="modal-backdrop" id="notes-privacy-backdrop" aria-hidden="true">
        <div class="modal-card privacy-modal-card" role="dialog" aria-labelledby="notes-privacy-title">
          <div class="modal-header">
            <h3 id="notes-privacy-title">سرية وخصوصية مذكراتك وملاحظاتك</h3>
            <button type="button" class="ep-action-btn" id="close-notes-privacy-btn" aria-label="إغلاق">${ICONS.close}</button>
          </div>
          <div class="privacy-modal-body">
            <p>نطمئنك أن كل ما تكتبه داخل <strong>دفتر الخواطر والملاحظات</strong> محمي وسري تمامًا:</p>
            <ul>
              <li>تُحفظ جميع ملاحظاتك <strong>محليًا على جهازك ومتصفحك فقط</strong> (عبر <code>localStorage</code>).</li>
              <li><strong>لا تُرسل ولا تُخزّن</strong> أي كلمة تكتبها على خادم الموقع أو لدى أي طرف ثالث.</li>
              <li>لا يطّلع أحد — لا الإدارة ولا غيرها — على مذكراتك أو تأملاتك الخاصة.</li>
              <li>لك كامل التحكم: يمكنك تنزيلها كملف نصي، طباعتها، أو مسحها نهائيًا في أي لحظة.</li>
              <li>يلتزم الموقع بمبادئ وأحكام الخصوصية وحماية البيانات محليًا ودوليًا (مثل معايير <strong>GDPR</strong> ومبدأ الخصوصية حسب التصميم).</li>
            </ul>
            <label class="privacy-ack-row">
              <input type="checkbox" id="notes-privacy-dont-show" />
              <span>عدم إظهار هذه الرسالة تلقائيًا مرة أخرى</span>
            </label>
          </div>
          <div class="modal-actions" style="grid-template-columns:1fr;">
            <button type="button" class="btn-primary" id="accept-notes-privacy-btn">فهمتُ وموافق — ابدأ التدوين</button>
          </div>
        </div>
      </div>

      <!-- Wide Sources Modal (keeps audio playing uninterrupted) -->
      <div class="modal-backdrop" id="sources-backdrop" aria-hidden="true">
        <div class="modal-card sources-modal-card" role="dialog" aria-label="دليل المصادر والمراجع الموثّقة">
          <div class="modal-header sources-modal-header">
            <h3 id="sources-modal-title">دليل المصادر والمراجع الموثّقة</h3>
            <div style="display:flex;align-items:center;gap:8px;">
              <a class="btn-secondary sources-open-ext" id="sources-open-ext" target="_blank" rel="noopener">فتح في تبويب جديد</a>
              <button type="button" class="ep-action-btn" id="close-sources-btn" aria-label="إغلاق">${ICONS.close}</button>
            </div>
          </div>
          <div class="sources-iframe-wrap">
            <iframe id="sources-iframe" src="about:blank" title="دليل المصادر والمراجع الموثّقة"></iframe>
          </div>
        </div>
      </div>

      <!-- Lightbox -->
      <div class="lightbox-backdrop" id="lightbox-backdrop" aria-hidden="true">
        <div class="lightbox-content">
          <button type="button" class="lightbox-close" id="lightbox-close" aria-label="إغلاق">&times;</button>
          <img id="lightbox-img" src="" alt="" />
          <div class="lightbox-caption" id="lightbox-caption"></div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
  }

  /* ---------- Lightbox ---------- */
  function openLightbox(src, caption) {
    const bd = document.getElementById("lightbox-backdrop");
    document.getElementById("lightbox-img").src = src;
    document.getElementById("lightbox-caption").textContent = caption || "";
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeLightbox() {
    const bd = document.getElementById("lightbox-backdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  /* ---------- Notes Drawer ---------- */
  function updateNotesMeta() {
    const ta = document.getElementById("notes-textarea");
    document.getElementById("notes-char-count").textContent = `${ta.value.length} حرف`;
  }

  function openNotesPrivacy() {
    const bd = document.getElementById("notes-privacy-backdrop");
    if (!bd) return;
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeNotesPrivacy() {
    const bd = document.getElementById("notes-privacy-backdrop");
    if (!bd) return;
    const cb = document.getElementById("notes-privacy-dont-show");
    if (cb && cb.checked) {
      try { localStorage.setItem(STORAGE.notesPrivacyAck, "1"); } catch (_) {}
    }
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  function openNotes() {
    const bd = document.getElementById("notes-backdrop");
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
    let ack = false;
    try { ack = localStorage.getItem(STORAGE.notesPrivacyAck) === "1"; } catch (_) {}
    if (!ack) openNotesPrivacy();
  }

  function closeNotes() {
    const bd = document.getElementById("notes-backdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  /* ---------- Gifting Modal ---------- */
  function buildGiftText() {
    const ctx = state.giftContext || {};
    const rec = document.getElementById("gift-recipient").value.trim() || "صديقي العزيز";
    const msg = document.getElementById("gift-message").value.trim();
    const lines = [
      `أهلًا ${rec}،`,
      msg || "أُهديك هذه الحلقة الصوتية لأنني شعرتُ أنها ستلامس عقلك وقلبك.",
      ctx.seriesTitle ? `السلسلة: ${ctx.seriesTitle}` : "",
      ctx.epTitle ? `الحلقة: ${ctx.epTitle}` : "",
      ctx.url ? `الرابط: ${ctx.url}` : ""
    ].filter(Boolean);
    return lines.join("\n");
  }

  function updateGiftPreview() {
    const text = buildGiftText();
    document.getElementById("gift-preview").textContent = text;
    document.getElementById("gift-whatsapp").href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    const subj = encodeURIComponent(`إهداء صوتي: ${(state.giftContext && state.giftContext.epTitle) || DATA.portal.title}`);
    document.getElementById("gift-email").href = `mailto:?subject=${subj}&body=${encodeURIComponent(text)}`;
  }

  function openGift(series, ep) {
    const pageUrl = window.location.href.split("#")[0];
    state.giftContext = {
      seriesTitle: series ? series.shortTitle : DATA.portal.title,
      epTitle: ep ? `${ep.label}: ${ep.title}` : "مكتبة السلاسل الصوتية",
      url: pageUrl
    };
    updateGiftPreview();
    const bd = document.getElementById("gift-backdrop");
    bd.classList.add("open");
    bd.setAttribute("aria-hidden", "false");
  }

  function closeGift() {
    const bd = document.getElementById("gift-backdrop");
    bd.classList.remove("open");
    bd.setAttribute("aria-hidden", "true");
  }

  /* ---------- Audio Player ---------- */
  function syncPlayingUI() {
    const playBtn = document.getElementById("btn-play");
    if (playBtn) playBtn.innerHTML = state.isPlaying ? ICONS.pause : ICONS.play;
    const notesPlayBtn = document.getElementById("notes-play-btn");
    if (notesPlayBtn) notesPlayBtn.textContent = state.isPlaying ? "إيقاف" : "تشغيل";
    const notesTitle = document.getElementById("notes-audio-title");
    if (notesTitle && activeTrackMeta) notesTitle.textContent = activeTrackMeta.title;
    const introBtn = document.getElementById("series-intro-play");
    if (introBtn) {
      const isIntro = state.epIndex === -1 && state.seriesId === introBtn.dataset.series;
      introBtn.innerHTML = isIntro && state.isPlaying ? `${ICONS.pause} <span>إيقاف المقدمة</span>` : `${ICONS.play} <span>استماع للمقدمة</span>`;
    }
    document.querySelectorAll(".episode-row").forEach((row) => {
      const match = row.dataset.series === state.seriesId && Number(row.dataset.index) === state.epIndex;
      row.classList.toggle("playing", match);
      const btn = row.querySelector(".ep-play-btn");
      if (btn) btn.innerHTML = match && state.isPlaying ? ICONS.pause : ICONS.play;
    });
  }

  function loadAndPlay(seriesId, epIndex, autoPlay = true) {
    const series = getSeries(seriesId);
    if (!series || !series.episodes[epIndex]) return;
    const ep = series.episodes[epIndex];
    const targetSrc = encodeURI(ep.audio);
    const sameTrack = state.seriesId === seriesId && state.epIndex === epIndex && audio.getAttribute("src") === targetSrc && !audio.error;

    state.seriesId = seriesId;
    state.epIndex = epIndex;
    loadTranscriptForTrack(seriesId, ep.audio, Array.isArray(ep.transcript) ? ep.transcript : null);
    activeTrackMeta = {
      seriesId,
      seriesTitle: series.shortTitle,
      label: ep.label,
      title: `${ep.label} — ${ep.title}`,
      url: `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, "")}series.html?id=${encodeURIComponent(seriesId)}`
    };

    document.getElementById("player-thumb").src = series.poster;
    document.getElementById("player-ep-title").textContent = `${ep.label} — ${ep.title}`;
    document.getElementById("player-series-title").textContent = series.shortTitle;

    if (!sameTrack) {
      audio.setAttribute("src", targetSrc);
      audio.load();
      audio.playbackRate = SPEEDS[state.speedIdx];
      document.getElementById("player-scrubber").value = 0;
      document.getElementById("time-current").textContent = "0:00";
      document.getElementById("time-total").textContent = ep.duration || "0:00";
    }

    try {
      localStorage.setItem(STORAGE.lastTrack, JSON.stringify({ seriesId, epIndex }));
    } catch (_) {}

    if (autoPlay) {
      audio.play().then(() => {
        state.isPlaying = true;
        syncPlayingUI();
        maybePlayAmbient();
      }).catch(() => {
        state.isPlaying = false;
        syncPlayingUI();
        toast("الملف الصوتي لهذه الحلقة غير مضاف بعد إلى المكتبة.");
      });
    } else {
      syncPlayingUI();
    }
  }

  function togglePlay() {
    if (!audio.src) {
      const defaultSeriesId = document.body.dataset.seriesId || DATA.series[0]?.id;
      const defaultSeries = getSeries(defaultSeriesId);
      if (defaultSeries && defaultSeries.intro && defaultSeries.intro.audio) {
        loadAndPlayIntro(defaultSeriesId, true);
      } else {
        loadAndPlay(defaultSeriesId, 0, true);
      }
      return;
    }
    if (audio.paused) {
      audio.play().then(() => {
        state.isPlaying = true;
        syncPlayingUI();
        maybePlayAmbient();
      }).catch(() => {
        toast("الملف الصوتي لهذه الحلقة غير مضاف بعد إلى المكتبة.");
      });
    } else {
      audio.pause();
      state.isPlaying = false;
      syncPlayingUI();
    }
  }

  function loadAndPlayIntro(seriesId, autoPlay = true) {
    const series = getSeries(seriesId);
    if (!series || !series.intro || !series.intro.audio) return;
    const intro = series.intro;
    const targetSrc = encodeURI(intro.audio);
    const sameTrack = state.seriesId === seriesId && state.epIndex === -1 && audio.getAttribute("src") === targetSrc && !audio.error;

    state.seriesId = seriesId;
    state.epIndex = -1;
    loadTranscriptForTrack(seriesId, intro.audio, Array.isArray(intro.transcript) ? intro.transcript : null);
    activeTrackMeta = {
      seriesId,
      seriesTitle: series.shortTitle,
      label: "المقدمة الصوتية",
      title: intro.title || `مقدمة ${series.shortTitle}`,
      url: `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, "")}series.html?id=${encodeURIComponent(seriesId)}`
    };

    document.getElementById("player-thumb").src = series.poster;
    document.getElementById("player-ep-title").textContent = activeTrackMeta.title;
    document.getElementById("player-series-title").textContent = series.shortTitle;

    if (!sameTrack) {
      audio.setAttribute("src", targetSrc);
      audio.load();
      audio.playbackRate = SPEEDS[state.speedIdx];
      document.getElementById("player-scrubber").value = 0;
      document.getElementById("time-current").textContent = "0:00";
      document.getElementById("time-total").textContent = intro.duration || "0:00";
    }

    if (autoPlay) {
      audio.play().then(() => {
        state.isPlaying = true;
        syncPlayingUI();
        maybePlayAmbient();
      }).catch(() => {
        state.isPlaying = false;
        syncPlayingUI();
        toast("تعذّر تشغيل المقدمة الصوتية.");
      });
    } else {
      syncPlayingUI();
    }
  }

  function stepEpisode(delta) {
    const s = getSeries(state.seriesId || document.body.dataset.seriesId || DATA.series[0]?.id);
    if (!s) return;
    let next = state.epIndex + delta;
    if (next < 0) next = s.episodes.length - 1;
    if (next >= s.episodes.length) next = 0;
    loadAndPlay(s.id, next, true);
  }

  function applyAmbient(trackId, tryPlay = false) {
    const track = DATA.ambientTracks.find((t) => t.id === trackId) || DATA.ambientTracks[0];
    try { localStorage.setItem(STORAGE.ambient, track.id); } catch (_) {}
    if (!track || !track.src) {
      ambient.pause();
      ambient.removeAttribute("src");
      return;
    }
    const targetAmb = encodeURI(track.src);
    if (ambient.getAttribute("src") !== targetAmb || ambient.error) {
      ambient.setAttribute("src", targetAmb);
      ambient.preload = "auto";
      ambient.load();
    }
    if (tryPlay || state.isPlaying) {
      ambient.play().catch(() => {
        toast("تعذّر تشغيل الصوت الخلفي — تأكّد من وجود الملف أو اضغط للتشغيل.");
      });
    }
  }

  function maybePlayAmbient() {
    const sel = document.getElementById("ambient-select");
    if (sel && sel.value !== "none") {
      applyAmbient(sel.value, true);
    }
  }

  function bindOverlays() {
    // Player buttons
    document.getElementById("btn-play").addEventListener("click", togglePlay);
    document.getElementById("btn-prev").addEventListener("click", () => stepEpisode(-1));
    document.getElementById("btn-next").addEventListener("click", () => stepEpisode(1));

    const scrubber = document.getElementById("player-scrubber");
    scrubber.addEventListener("input", () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (scrubber.value / 100) * audio.duration;
      }
    });

    audio.addEventListener("loadedmetadata", () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        document.getElementById("time-total").textContent = formatTime(audio.duration);
      }
    });

    audio.addEventListener("timeupdate", () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        scrubber.value = (audio.currentTime / audio.duration) * 100;
        document.getElementById("time-current").textContent = formatTime(audio.currentTime);
        document.getElementById("time-total").textContent = formatTime(audio.duration);
        const notesTime = document.getElementById("notes-audio-time");
        if (notesTime) notesTime.textContent = formatTime(audio.currentTime);
        highlightTranscriptSegment(audio.currentTime);
        if (state.seriesId && state.epIndex >= 0 && audio.currentTime > 5 && Math.floor(audio.currentTime) % 5 === 0) {
          const prog = loadJsonStorage(STORAGE.progress, {});
          prog[epKey(state.seriesId, state.epIndex)] = Math.floor(audio.currentTime);
          saveJsonStorage(STORAGE.progress, prog);
        }
      }
    });

    audio.addEventListener("ended", () => {
      if (state.seriesId && state.epIndex >= 0) {
        const done = loadJsonStorage(STORAGE.completed, {});
        done[epKey(state.seriesId, state.epIndex)] = true;
        saveJsonStorage(STORAGE.completed, done);
      }
      state.isPlaying = false;
      if (sleepEndOfEpisode) {
        sleepEndOfEpisode = false;
        const sleepBtn = document.getElementById("btn-sleep-toggle");
        if (sleepBtn) { sleepBtn.classList.remove("active"); sleepBtn.textContent = "نوم"; }
        syncPlayingUI();
        toast("توقف التشغيل تلقائيًا بنهاية الحلقة — تصبح على سكينة.");
        return;
      }
      const mode = PLAY_MODES[playModeIdx].id;
      if (mode === "repeat-one") {
        audio.currentTime = 0;
        audio.play().then(() => { state.isPlaying = true; syncPlayingUI(); }).catch(() => {});
        return;
      }
      if (mode === "stop-after") {
        syncPlayingUI();
        toast("انتهت الحلقة وتوقف التشغيل حسب اختيارك.");
        return;
      }
      if (state.epIndex === -1 && state.seriesId) {
        loadAndPlay(state.seriesId, 0, true);
        return;
      }
      stepEpisode(1);
    });

    audio.addEventListener("error", () => {
      if (audio.getAttribute("src")) {
        state.isPlaying = false;
        syncPlayingUI();
      }
    });

    // Volume slider & mute
    const volSlider = document.getElementById("player-volume");
    const muteBtn = document.getElementById("btn-mute");
    const syncMuteIcon = () => {
      if (!muteBtn) return;
      muteBtn.textContent = audio.volume === 0 ? "🔇" : audio.volume < 0.5 ? "🔉" : "🔊";
    };
    try {
      const sv = localStorage.getItem(STORAGE.volume);
      if (sv !== null) {
        const v = Math.max(0, Math.min(1, Number(sv)));
        audio.volume = v;
        if (v > 0) lastVolume = v;
        if (volSlider) volSlider.value = String(v);
      }
    } catch (_) {}
    syncMuteIcon();
    if (volSlider) {
      volSlider.addEventListener("input", () => {
        const v = Math.max(0, Math.min(1, Number(volSlider.value)));
        audio.volume = v;
        if (v > 0) lastVolume = v;
        syncMuteIcon();
        try { localStorage.setItem(STORAGE.volume, String(v)); } catch (_) {}
      });
    }
    if (muteBtn) {
      muteBtn.addEventListener("click", () => {
        if (audio.volume > 0) { lastVolume = audio.volume; audio.volume = 0; }
        else { audio.volume = lastVolume || 1; }
        if (volSlider) volSlider.value = String(audio.volume);
        syncMuteIcon();
        try { localStorage.setItem(STORAGE.volume, String(audio.volume)); } catch (_) {}
      });
    }

    // Playback mode toggle (continuous / repeat-one / stop-after)
    const modeBtn = document.getElementById("btn-play-mode");
    try {
      const savedMode = localStorage.getItem(STORAGE.playMode);
      const foundIdx = PLAY_MODES.findIndex((m) => m.id === savedMode);
      if (foundIdx >= 0) playModeIdx = foundIdx;
    } catch (_) {}
    const syncModeBtn = () => {
      if (!modeBtn) return;
      const m = PLAY_MODES[playModeIdx];
      modeBtn.textContent = m.label;
      modeBtn.title = m.title;
      modeBtn.classList.toggle("active", m.id !== "continuous");
    };
    syncModeBtn();
    if (modeBtn) {
      modeBtn.addEventListener("click", () => {
        playModeIdx = (playModeIdx + 1) % PLAY_MODES.length;
        const m = PLAY_MODES[playModeIdx];
        syncModeBtn();
        try { localStorage.setItem(STORAGE.playMode, m.id); } catch (_) {}
        toast(`وضع التشغيل: ${m.title}`);
      });
    }

    // Speed toggle
    const speedBtn = document.getElementById("btn-speed");
    const syncSpeedAll = (spd) => {
      audio.playbackRate = spd;
      speedBtn.textContent = `${spd}x`;
      const nsb = document.getElementById("notes-speed-btn");
      if (nsb) nsb.textContent = `${spd}x`;
    };
    try {
      const savedSpeed = Number(localStorage.getItem(STORAGE.speed));
      const idx = SPEEDS.indexOf(savedSpeed);
      if (idx >= 0) state.speedIdx = idx;
    } catch (_) {}
    syncSpeedAll(SPEEDS[state.speedIdx]);
    speedBtn.addEventListener("click", () => {
      state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
      const spd = SPEEDS[state.speedIdx];
      syncSpeedAll(spd);
      try { localStorage.setItem(STORAGE.speed, String(spd)); } catch (_) {}
    });

    // Sleep timer popover
    const sleepToggle = document.getElementById("btn-sleep-toggle");
    const sleepPop = document.getElementById("sleep-popover");
    if (sleepToggle && sleepPop) {
      sleepToggle.addEventListener("click", (e) => {
        e.stopPropagation();
        sleepPop.classList.toggle("open");
      });
      document.addEventListener("click", (e) => {
        if (!sleepPop.contains(e.target) && !sleepToggle.contains(e.target)) {
          sleepPop.classList.remove("open");
        }
      });
      sleepPop.querySelectorAll(".sleep-opt").forEach((opt) => {
        opt.addEventListener("click", () => {
          clearTimeout(sleepTimerId);
          sleepEndOfEpisode = false;
          const val = opt.dataset.sleep;
          sleepPop.querySelectorAll(".sleep-opt").forEach((o) => o.classList.toggle("active", o === opt));
          if (val === "0") {
            sleepToggle.classList.remove("active");
            sleepToggle.textContent = "نوم";
            toast("تم إيقاف مؤقت النوم.");
          } else if (val === "end") {
            sleepEndOfEpisode = true;
            sleepToggle.classList.add("active");
            sleepToggle.textContent = "نهاية";
            toast("سيتوقف التشغيل بنهاية الحلقة الحالية.");
          } else {
            const mins = Number(val);
            sleepToggle.classList.add("active");
            sleepToggle.textContent = `${mins}د`;
            sleepTimerId = setTimeout(() => {
              audio.pause();
              ambient.pause();
              state.isPlaying = false;
              sleepToggle.classList.remove("active");
              sleepToggle.textContent = "نوم";
              syncPlayingUI();
              toast("توقف التشغيل تلقائيًا بمؤقت النوم.");
            }, mins * 60 * 1000);
            toast(`سيُوقف الصوت تلقائيًا بعد ${mins} دقيقة.`);
          }
          sleepPop.classList.remove("open");
        });
      });
    }

    // Keyboard playback shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
      if (["input", "textarea", "select"].includes(tag) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space" && tag !== "button" && tag !== "a") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowLeft" && isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + 10);
      } else if (e.code === "ArrowRight" && isFinite(audio.duration)) {
        audio.currentTime = Math.max(0, audio.currentTime - 10);
      }
    });

    // Ambient selector
    const ambToggle = document.getElementById("btn-ambient-toggle");
    const ambPop = document.getElementById("ambient-popover");
    const ambSel = document.getElementById("ambient-select");
    const ambVol = document.getElementById("ambient-vol");
    const ambVolLabel = document.getElementById("ambient-vol-label");

    let initVol = DATA.portal.defaultAmbientVolume ?? 0.18;
    try {
      const sv = localStorage.getItem(STORAGE.ambientVol);
      if (sv !== null) initVol = Number(sv);
      const sa = localStorage.getItem(STORAGE.ambient);
      if (sa) ambSel.value = sa;
    } catch (_) {}
    ambient.volume = initVol;
    ambVol.value = initVol;
    ambVolLabel.textContent = `${Math.round(initVol * 100)}%`;

    ambToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = ambPop.classList.toggle("open");
      ambToggle.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      if (!ambPop.contains(e.target) && !ambToggle.contains(e.target)) {
        ambPop.classList.remove("open");
        ambToggle.setAttribute("aria-expanded", "false");
      }
    });
    ambSel.addEventListener("change", () => applyAmbient(ambSel.value, true));
    ambVol.addEventListener("input", () => {
      const v = Number(ambVol.value);
      ambient.volume = v;
      ambVolLabel.textContent = `${Math.round(v * 100)}%`;
      try { localStorage.setItem(STORAGE.ambientVol, String(v)); } catch (_) {}
    });

    // Player shortcuts to notes & gift
    document.getElementById("player-note-btn").addEventListener("click", openNotes);
    document.getElementById("player-gift-btn").addEventListener("click", () => {
      const s = getSeries(state.seriesId || document.body.dataset.seriesId);
      const ep = s ? s.episodes[state.epIndex] : null;
      openGift(s, ep);
    });

    // Notes drawer
    const notesBd = document.getElementById("notes-backdrop");
    const ta = document.getElementById("notes-textarea");
    try { ta.value = localStorage.getItem(STORAGE.notes) || ""; } catch (_) {}
    updateNotesMeta();

    ta.addEventListener("input", () => {
      try { localStorage.setItem(STORAGE.notes, ta.value); } catch (_) {}
      updateNotesMeta();
      document.getElementById("notes-save-status").textContent = "تم الحفظ تلقائيًا";
    });
    document.querySelectorAll(".notes-view-tab").forEach((b) => {
      b.addEventListener("click", () => switchNotesTab(b.dataset.notesTab));
    });
    renderTranscriptPanel();

    document.getElementById("close-notes-btn").addEventListener("click", closeNotes);
    document.getElementById("open-notes-privacy-btn").addEventListener("click", openNotesPrivacy);
    document.getElementById("close-notes-privacy-btn").addEventListener("click", closeNotesPrivacy);
    document.getElementById("accept-notes-privacy-btn").addEventListener("click", closeNotesPrivacy);
    document.getElementById("notes-privacy-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "notes-privacy-backdrop") closeNotesPrivacy();
    });
    notesBd.addEventListener("click", (e) => { if (e.target === notesBd) closeNotes(); });

    const insertIntoNotes = (text) => {
      const pos = ta.selectionStart ?? ta.value.length;
      ta.value = ta.value.slice(0, pos) + text + ta.value.slice(pos);
      ta.dispatchEvent(new Event("input"));
      ta.focus();
    };

    // In-notes audio controls
    document.getElementById("notes-play-btn").addEventListener("click", togglePlay);
    document.getElementById("notes-back-btn").addEventListener("click", () => {
      if (isFinite(audio.duration)) audio.currentTime = Math.max(0, audio.currentTime - 10);
    });
    document.getElementById("notes-fwd-btn").addEventListener("click", () => {
      if (isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, audio.currentTime + 10);
    });
    document.getElementById("notes-speed-btn").addEventListener("click", () => {
      speedBtn.click();
    });

    document.getElementById("insert-ts-btn").addEventListener("click", () => {
      const meta = activeTrackMeta;
      const stamp = `[${formatTime(audio.currentTime)}]${meta ? ` (${meta.seriesTitle} - ${meta.label})` : ""} `;
      insertIntoNotes(stamp);
    });

    document.getElementById("insert-ep-btn").addEventListener("click", () => {
      if (!activeTrackMeta) { toast("شغّل حلقة أولًا لنقلها إلى الدفتر."); return; }
      const block = `\n— ${activeTrackMeta.title} (${activeTrackMeta.seriesTitle})\n[التوقيت: ${formatTime(audio.currentTime)}]\n${activeTrackMeta.url}\n`;
      insertIntoNotes(block);
      toast("تم نقل بيانات الحلقة إلى دفتر الخواطر.");
    });

    document.getElementById("insert-seg-btn").addEventListener("click", () => {
      const t = audio.currentTime || 0;
      if (activeTranscript && activeTranscript.length) {
        const seg = activeTranscript.find((x) => t >= x.start && t <= x.end) || activeTranscript[0];
        insertIntoNotes(`\n[${formatTime(seg.start)}–${formatTime(seg.end)}] ${seg.text}\n`);
        toast("تم إدراج نص الفقرة الصوتية الحالية.");
      } else {
        insertIntoNotes(`\n[مقطع صوتي عند ${formatTime(t)}] (${activeTrackMeta ? activeTrackMeta.title : "الحلقة الحالية"}): `);
        toast("لا يوجد تفريغ نصي مُرفق لهذه الحلقة بعد — تم إدراج توقيت الفقرة (يمكنك استخدام الإملاء الصوتي).");
      }
    });

    document.getElementById("insert-all-btn").addEventListener("click", () => {
      if (activeTranscript && activeTranscript.length) {
        const header = `\n=== ${activeTrackMeta ? activeTrackMeta.title : "النص الكامل"} ===\n`;
        const body = activeTranscript.map((x) => `[${formatTime(x.start)}] ${x.text}`).join("\n");
        insertIntoNotes(`${header}${body}\n`);
        toast("تم إدراج النص الكامل مع التوقيت.");
      } else {
        toast("التفريغ النصي الكامل غير مُضاف لهذه الحلقة بعد — يتوفر حاليًا لمقدمة «ياما في الجراب يا حاوي».");
      }
    });

    // Live Arabic Speech-to-Text dictation inside Notes Drawer
    const dictateBtn = document.getElementById("notes-dictate-btn");
    const SpeechAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    dictateBtn.addEventListener("click", () => {
      if (!SpeechAPI) {
        toast("متصفحك لا يدعم الإملاء الصوتي المباشر (جرّب Chrome أو Edge).");
        return;
      }
      if (speechRec) {
        speechRec.stop();
        speechRec = null;
        dictateBtn.classList.remove("is-rec");
        dictateBtn.textContent = "إملاء صوتي";
        return;
      }
      speechRec = new SpeechAPI();
      speechRec.lang = "ar-EG";
      speechRec.continuous = true;
      speechRec.interimResults = false;
      speechRec.onresult = (ev) => {
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) {
            insertIntoNotes(`[${formatTime(audio.currentTime)}] ${ev.results[i][0].transcript.trim()}\n`);
          }
        }
      };
      speechRec.onerror = () => {
        dictateBtn.classList.remove("is-rec");
        dictateBtn.textContent = "إملاء صوتي";
        speechRec = null;
      };
      speechRec.onend = () => {
        dictateBtn.classList.remove("is-rec");
        dictateBtn.textContent = "إملاء صوتي";
        speechRec = null;
      };
      speechRec.start();
      dictateBtn.classList.add("is-rec");
      dictateBtn.textContent = "إيقاف الإملاء";
      toast("بدأ الإملاء الصوتي — تحدّث الآن ليُكتب مع التوقيت.");
    });
    document.getElementById("download-notes-btn").addEventListener("click", () => {
      const blob = new Blob([ta.value || "دفتر الخواطر"], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "khawatir-audio-series.txt";
      a.click();
      URL.revokeObjectURL(url);
      toast("تم حفظ الخواطر في ملف نصي.");
    });
    document.getElementById("print-notes-btn").addEventListener("click", () => window.print());
    document.getElementById("clear-notes-btn").addEventListener("click", () => {
      if (!ta.value) return;
      if (confirm("هل تريد مسح جميع الخواطر في هذه الصفحة؟")) {
        ta.value = "";
        ta.dispatchEvent(new Event("input"));
      }
    });

    // Gift modal
    const giftBd = document.getElementById("gift-backdrop");
    document.getElementById("close-gift-btn").addEventListener("click", closeGift);
    giftBd.addEventListener("click", (e) => { if (e.target === giftBd) closeGift(); });
    document.getElementById("gift-recipient").addEventListener("input", updateGiftPreview);
    document.getElementById("gift-message").addEventListener("input", updateGiftPreview);
    document.getElementById("gift-copy").addEventListener("click", () => {
      const text = buildGiftText();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => toast("تم نسخ رسالة الإهداء."));
      } else {
        toast("تعذّر النسخ التلقائي، يمكنك تحديد النص يدويًا.");
      }
    });

    // Lightbox
    const lb = document.getElementById("lightbox-backdrop");
    document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
    lb.addEventListener("click", (e) => { if (e.target === lb) closeLightbox(); });

    const sourcesBd = document.getElementById("sources-backdrop");
    const sourcesIframe = document.getElementById("sources-iframe");
    const sourcesExt = document.getElementById("sources-open-ext");
    const closeSources = () => {
      if (!sourcesBd) return;
      sourcesBd.classList.remove("open");
      sourcesBd.setAttribute("aria-hidden", "true");
    };
    window.__openSourcesModal = (url, title) => {
      if (!sourcesBd || !sourcesIframe) return;
      document.getElementById("sources-modal-title").textContent = title || "دليل المصادر والمراجع الموثّقة";
      if (sourcesExt) sourcesExt.href = url;
      if (sourcesIframe.getAttribute("src") !== url) sourcesIframe.setAttribute("src", url);
      sourcesBd.classList.add("open");
      sourcesBd.setAttribute("aria-hidden", "false");
    };
    document.getElementById("close-sources-btn").addEventListener("click", closeSources);
    sourcesBd.addEventListener("click", (e) => { if (e.target === sourcesBd) closeSources(); });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeSources();
        closeLightbox();
        closeGift();
        closeNotes();
      }
    });

    // Restore last played track metadata without auto-playing
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE.lastTrack) || "null");
      if (saved && getSeries(saved.seriesId)) {
        loadAndPlay(saved.seriesId, saved.epIndex || 0, false);
      }
    } catch (_) {}
  }

  /* ---------- GIF fallback helper ---------- */
  function attachSceneFallbacks() {
    document.querySelectorAll("img[data-fallback]").forEach((img) => {
      const applyFallback = () => {
        const fb = img.getAttribute("data-fallback");
        if (!fb || img.dataset.fallbackApplied) return;
        img.dataset.fallbackApplied = "1";
        img.src = fb;
        img.parentElement.classList.add("is-fallback");
      };
      img.addEventListener("error", applyFallback);
      if (img.complete && img.naturalWidth === 0) applyFallback();
    });
  }

  /* ---------- Home Page Renderer ---------- */
  function renderHome() {
    const main = document.getElementById("page-main");
    if (!main) return;
    const publishedSeries = DATA.series.filter((s) => s.published !== false);
    const featured = publishedSeries[0] || DATA.series[0];
    const totalEpisodes = publishedSeries.reduce((acc, s) => acc + s.episodes.length, 0);
    const lastSaved = loadJsonStorage(STORAGE.lastTrack, null);
    const progressMap = loadJsonStorage(STORAGE.progress, {});
    const resumeSeries = lastSaved ? getSeries(lastSaved.seriesId) : null;
    const resumeEp = resumeSeries ? resumeSeries.episodes[lastSaved.epIndex || 0] : null;
    const resumeSec = resumeSeries ? (progressMap[epKey(resumeSeries.id, lastSaved.epIndex || 0)] || 0) : 0;
    const pubCommunityCount = (DATA.community || []).filter((c) => c.status === "published").length;

    main.innerHTML = `
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <span class="hero-eyebrow">${publishedSeries.length} سلاسل صوتية • ${totalEpisodes} حلقة كاملة</span>
            <h1 class="hero-title">${DATA.portal.title}</h1>
            <p class="hero-hook">${featured.hook}</p>
            <p class="hero-desc">${DATA.portal.description}</p>
            <div class="hero-cta">
              <a href="${featured.slug || `series.html?id=${encodeURIComponent(featured.id)}`}" class="btn-primary">ابدأ الاستماع الآن</a>
              <a href="#series-section" class="btn-secondary">تصفّح السلاسل</a>
            </div>
            <div class="hero-stats">
              <div class="stat-item"><span class="stat-num">${publishedSeries.length}</span><span class="stat-label">سلاسل متكاملة</span></div>
              <div class="stat-item"><span class="stat-num">${totalEpisodes}</span><span class="stat-label">حلقة وجلسة صوتية</span></div>
              <div class="stat-item"><span class="stat-num">3</span><span class="stat-label">أجواء لونية مريحة</span></div>
              <div class="stat-item"><span class="stat-num">هادئ</span><span class="stat-label">استماع بلا موسيقى</span></div>
            </div>
          </div>

          <div class="hero-showcase">
            <div class="hero-poster-card" data-zoom="${featured.poster}" data-caption="${featured.title}">
              <img src="${featured.poster}" alt="${featured.shortTitle}" />
              <div class="hero-poster-caption">
                <span>${featured.shortTitle}</span>
                <span>انقر للتكبير</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      ${resumeSeries && resumeEp && resumeSec > 5 ? `
      <section class="section" style="padding-top:12px;padding-bottom:12px;">
        <div class="container">
          <div class="continue-banner">
            <div class="continue-banner-info">
              <img class="continue-banner-thumb" src="${resumeSeries.poster}" alt="" />
              <div>
                <div class="continue-eyebrow">استكمل الاستماع من حيث توقفت (${formatTime(resumeSec)})</div>
                <div class="continue-title">${resumeEp.label} — ${resumeEp.title}</div>
                <div class="continue-sub">${resumeSeries.shortTitle}</div>
              </div>
            </div>
            <button type="button" class="btn-primary" id="continue-play-btn">استكمال التشغيل</button>
          </div>
        </div>
      </section>` : ""}

      <section class="section" id="series-section">
        <div class="container">
          <div class="section-head" style="flex-wrap:wrap;gap:12px;">
            <div>
              <h2 class="section-title">السلاسل الصوتية الكاملة</h2>
              <p class="section-sub">اختر السلسلة الأقرب إلى مزاجك الآن، من المناظرة الحادّة إلى التأمّل الهادئ.</p>
            </div>
            <div class="filter-tabs" id="home-series-filters" role="tablist" aria-label="تصفية السلاسل">
              <button type="button" class="filter-tab active" data-series-filter="all">الكل</button>
              <button type="button" class="filter-tab" data-series-filter="nadwa">ندوة الجامعة</button>
              <button type="button" class="filter-tab" data-series-filter="stories">تأملات وحكايات</button>
            </div>
          </div>
          <div class="series-grid">
            ${publishedSeries.map((s) => `
              <article class="series-card" data-series-group="${s.id.startsWith("nadwa") ? "nadwa" : "stories"}">
                <div class="series-card-media" data-zoom="${s.poster}" data-caption="${s.title}">
                  <img src="${s.poster}" alt="${s.shortTitle}" loading="lazy" />
                  <span class="series-card-badge">${s.badge}</span>
                </div>
                <div class="series-card-body">
                  <h3 class="series-card-title">${s.title}</h3>
                  <p class="series-card-hook">${s.hook}</p>
                  <p class="series-card-desc">${s.description}</p>
                  <div class="series-card-meta">
                    <span>${s.episodes.length} حلقة</span>
                    <span>المدة الإجمالية: ${s.totalDuration}</span>
                  </div>
                  <div class="series-card-actions">
                    <a class="btn-primary" href="${s.slug || `series.html?id=${encodeURIComponent(s.id)}`}">فتح السلسلة</a>
                    <button type="button" class="btn-secondary quick-play-btn" data-series="${s.id}">استمع الآن</button>
                  </div>
                </div>
              </article>
            `).join("")}
          </div>
        </div>
      </section>

      <section class="section" id="community-section">
        <div class="container">
          <div class="continue-banner" style="padding:26px 28px;">
            <div>
              <div class="continue-eyebrow">جديد واحة الفكر V2</div>
              <h2 class="section-title" style="margin:4px 0 6px;">الدورات والمسابقات والمقالات</h2>
              <p class="section-sub" style="margin:0;">${pubCommunityCount ? `${pubCommunityCount} مساهمة منشورة متاحة الآن.` : "شاركنا بمقال أو دورة أو مسابقة — تُراجع من الإدارة وتُنشر باسمك."}</p>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <a href="articles.html" class="btn-primary">المقالات</a>
              <a href="community.html" class="btn-secondary">تصفّح المجتمع</a>
              <a href="contribute.html" class="btn-secondary">أرسل مشاركتك</a>
              <a href="contact.html" class="btn-secondary">اتصل بنا</a>
            </div>
          </div>
        </div>
      </section>
    `;

    const contBtn = document.getElementById("continue-play-btn");
    if (contBtn && resumeSeries) {
      contBtn.addEventListener("click", () => {
        loadAndPlay(resumeSeries.id, lastSaved.epIndex || 0, true);
        setTimeout(() => { if (isFinite(audio.duration) && resumeSec < audio.duration - 2) audio.currentTime = resumeSec; }, 350);
      });
    }
    const filterWrap = document.getElementById("home-series-filters");
    if (filterWrap) {
      filterWrap.querySelectorAll(".filter-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const val = tab.dataset.seriesFilter;
          filterWrap.querySelectorAll(".filter-tab").forEach((t) => t.classList.toggle("active", t === tab));
          main.querySelectorAll("#series-section .series-card").forEach((card) => {
            card.style.display = (val === "all" || card.dataset.seriesGroup === val) ? "" : "none";
          });
        });
      });
    }

    main.querySelectorAll(".quick-play-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const s = getSeries(btn.dataset.series);
        if (s && s.intro && s.intro.audio) loadAndPlayIntro(s.id, true);
        else loadAndPlay(btn.dataset.series, 0, true);
      });
    });
    main.querySelectorAll("[data-sources-popup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.__openSourcesModal) {
          window.__openSourcesModal(btn.dataset.sourcesPopup, btn.dataset.sourcesTitle);
        }
      });
    });

    main.querySelectorAll("[data-zoom]").forEach((el) => {
      el.addEventListener("click", () => {
        const img = el.querySelector("img");
        const src = (img && img.dataset.fallbackApplied) ? el.dataset.fallbackZoom : el.dataset.zoom;
        openLightbox(src, el.dataset.caption);
      });
    });
    attachSceneFallbacks();
  }

  /* ---------- Standalone Series Page Renderer ---------- */
  function renderSeriesPage(seriesId) {
    const main = document.getElementById("page-main");
    const s = getSeries(seriesId);
    if (!main || !s) return;

    main.innerHTML = `
      <div class="container">
        <nav class="breadcrumb" aria-label="مسار الصفحة">
          <a href="index.html">الرئيسية</a>
          <span>/</span>
          <span>${s.shortTitle}</span>
        </nav>

        <div class="series-page-grid">
          <aside class="companion-column">
            <div class="companion-poster" data-zoom="${s.poster}" data-caption="${s.title}">
              <img src="${s.poster}" alt="${s.shortTitle}" />
            </div>
            <div class="companion-card">
              <div class="meta-row"><span>عدد الحلقات</span><strong>${s.episodes.length} حلقة</strong></div>
              <div class="meta-row"><span>المدة الإجمالية</span><strong>${s.totalDuration}</strong></div>
              <div class="meta-row"><span>الأداء الصوتي</span><strong>${s.voices}</strong></div>
              <div class="companion-actions">
                <button type="button" class="btn-primary" id="series-play-first">${s.intro && s.intro.audio ? "تشغيل المقدمة" : "تشغيل الحلقة الأولى"}</button>
                <button type="button" class="btn-secondary" id="series-gift-btn">${ICONS.gift} <span>إهداء السلسلة</span></button>
              </div>
            </div>
          </aside>

          <section class="series-content-col">
            <div class="series-hero-box">
              <span class="hero-eyebrow">${s.badge}</span>
              <h1>${s.title}</h1>
              ${s.subtitle ? `<p class="series-hero-sub" style="margin:6px 0 8px;font-size:1.05rem;font-weight:600;color:var(--text-soft);">${s.subtitle}</p>` : ""}
              <p class="series-hero-hook">${s.hook}</p>
              <p class="series-hero-desc">${String(s.longDescription || "").replace(/\n\n+/g, "<br><br>")}</p>
              ${s.sourcesPage ? `<div style="margin-top:14px;"><button type="button" class="btn-secondary" data-sources-popup="${s.sourcesPage}" data-sources-title="دليل المصادر والمراجع الموثّقة — ${s.shortTitle}">دليل المصادر والمراجع الموثّقة للتوسّع في البحث</button></div>` : ""}
            </div>

            <article class="scene-card">
              <div class="scene-media" data-zoom="${s.sceneGif}" data-fallback-zoom="${s.poster}" data-caption="${s.sceneCaption}">
                <img src="${s.sceneGif}" data-fallback="${s.poster}" alt="${s.sceneCaption}" />
                <div class="scene-scrim"></div>
                <span class="scene-tag">${s.sceneCaption}</span>
              </div>
            </article>

            <div class="episodes-toolbar">
              <h2 class="section-title">قائمة الحلقات</h2>
              <div class="search-box">
                <input type="search" id="ep-search" placeholder="ابحث في عناوين الحلقات..." aria-label="البحث في الحلقات" />
                ${ICONS.search}
              </div>
            </div>

            <div class="episode-list" id="episode-list"></div>
          </section>
        </div>
      </div>
    `;

    const listEl = document.getElementById("episode-list");
    function renderList(filter = "") {
      const q = filter.trim().toLowerCase();
      const filtered = s.episodes
        .map((ep, index) => ({ ep, index }))
        .filter(({ ep }) => !q || ep.title.toLowerCase().includes(q) || ep.label.toLowerCase().includes(q));

      const showIntro = Boolean(s.intro && s.intro.audio && (!q || "مقدمة".includes(q) || (s.intro.title || "").toLowerCase().includes(q)));
      if (!filtered.length && !showIntro) {
        listEl.innerHTML = `<p style="color:var(--text-muted);padding:16px 0;">لا توجد حلقات مطابقة لبحثك.</p>`;
        return;
      }
      const completedMap = loadJsonStorage(STORAGE.completed, {});
      const introRowHtml = showIntro ? `
        <div class="episode-row" data-series="${s.id}" data-index="-1">
          <button type="button" class="ep-play-btn" aria-label="تشغيل المقدمة">${ICONS.play}</button>
          <div class="ep-info">
            <div class="ep-meta">
              <span>مقدمة السلسلة</span>
              ${s.intro.duration ? `<span>• ${s.intro.duration}</span>` : ""}
            </div>
            <div class="ep-title">${s.intro.title || `مقدمة ${s.shortTitle}`}</div>
          </div>
          <div class="ep-actions">
            <button type="button" class="ep-action-btn ep-note" title="النص المتزامن في الدفتر" aria-label="النص المتزامن في الدفتر">${ICONS.note}</button>
            <button type="button" class="ep-action-btn ep-gift" title="إهداء المقدمة" aria-label="إهداء المقدمة">${ICONS.gift}</button>
          </div>
        </div>
      ` : "";
      listEl.innerHTML = introRowHtml + filtered.map(({ ep, index }) => `
        <div class="episode-row" data-series="${s.id}" data-index="${index}">
          <button type="button" class="ep-play-btn" aria-label="تشغيل ${ep.label}">${ICONS.play}</button>
          <div class="ep-info">
            <div class="ep-meta">
              <span>${ep.label}</span>
              ${ep.duration ? `<span>• ${ep.duration}</span>` : ""}
              ${completedMap[epKey(s.id, index)] ? `<span class="ep-completed-badge">✓ مكتملة</span>` : ""}
            </div>
            <div class="ep-title">${ep.title}</div>
          </div>
          <div class="ep-actions">
            <button type="button" class="ep-action-btn ep-note" title="تدوين خاطر" aria-label="تدوين خاطر">${ICONS.note}</button>
            <button type="button" class="ep-action-btn ep-gift" title="إهداء الحلقة" aria-label="إهداء الحلقة">${ICONS.gift}</button>
          </div>
        </div>
      `).join("");

      listEl.querySelectorAll(".episode-row").forEach((row) => {
        const idx = Number(row.dataset.index);
        const toggleThis = () => {
          if (state.seriesId === s.id && state.epIndex === idx) {
            togglePlay();
          } else if (idx === -1) {
            loadAndPlayIntro(s.id, true);
          } else {
            loadAndPlay(s.id, idx, true);
          }
        };
        row.querySelector(".ep-play-btn").addEventListener("click", toggleThis);
        row.querySelector(".ep-info").addEventListener("click", toggleThis);
        row.querySelector(".ep-note").addEventListener("click", () => {
          if (idx === -1) loadAndPlayIntro(s.id, false);
          else loadAndPlay(s.id, idx, false);
          openNotes();
          switchNotesTab("transcript");
        });
        row.querySelector(".ep-gift").addEventListener("click", () => {
          openGift(s, idx === -1 ? { label: "مقدمة السلسلة", title: s.intro.title || `مقدمة ${s.shortTitle}` } : s.episodes[idx]);
        });
      });
      syncPlayingUI();
    }

    renderList();
    document.getElementById("ep-search").addEventListener("input", (e) => renderList(e.target.value));
    document.getElementById("series-play-first").addEventListener("click", () => {
      if (s.intro && s.intro.audio) loadAndPlayIntro(s.id, true);
      else loadAndPlay(s.id, 0, true);
    });
    document.getElementById("series-gift-btn").addEventListener("click", () => openGift(s, null));
    const introPlayBtn = document.getElementById("series-intro-play");
    if (introPlayBtn) {
      introPlayBtn.addEventListener("click", () => {
        if (state.seriesId === s.id && state.epIndex === -1) togglePlay();
        else loadAndPlayIntro(s.id, true);
      });
    }
    const introNotesBtn = document.getElementById("series-intro-notes");
    if (introNotesBtn) {
      introNotesBtn.addEventListener("click", () => {
        loadAndPlayIntro(s.id, false);
        openNotes();
        switchNotesTab("transcript");
      });
    }

    main.querySelectorAll("[data-sources-popup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (window.__openSourcesModal) {
          window.__openSourcesModal(btn.dataset.sourcesPopup, btn.dataset.sourcesTitle);
        }
      });
    });

    main.querySelectorAll("[data-zoom]").forEach((el) => {
      el.addEventListener("click", () => {
        const img = el.querySelector("img");
        const src = (img && img.dataset.fallbackApplied) ? el.dataset.fallbackZoom : el.dataset.zoom;
        openLightbox(src, el.dataset.caption);
      });
    });
    attachSceneFallbacks();
  }

  /* ---------- Boot ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    const pageType = document.body.dataset.page || "home";
    const params = new URLSearchParams(window.location.search);
    let seriesId = document.body.dataset.seriesId || null;
    if (pageType === "dynamic-series") {
      seriesId = params.get("id") || DATA.series[0]?.id || null;
    }

    initTheme();
    const activeNav = pageType === "series" || pageType === "dynamic-series" ? seriesId
      : pageType === "custom-page" ? `page:${params.get("slug") || ""}`
      : pageType;
    renderHeader(activeNav);
    renderFooter();
    renderOverlays();

    if ((pageType === "series" || pageType === "dynamic-series") && seriesId) {
      renderSeriesPage(seriesId);
    } else if (pageType === "articles") {
      // Static pre-rendered article listing / reader page — preserve DOM as-is.
    } else if (pageType === "custom-page" && window.PORTAL_V2_PAGES) {
      window.PORTAL_V2_PAGES.renderCustomPage();
    } else if (pageType === "portal" && window.PORTAL_V2_PAGES) {
      window.PORTAL_V2_PAGES.renderPortalPage();
    } else if (pageType === "community" && window.PORTAL_V2_PAGES) {
      window.PORTAL_V2_PAGES.renderCommunityPage();
    } else if (pageType === "contribute" && window.PORTAL_V2_PAGES) {
      window.PORTAL_V2_PAGES.renderContributePage();
    } else if (pageType === "contact" && window.PORTAL_V2_PAGES) {
      window.PORTAL_V2_PAGES.renderContactPage();
    } else {
      renderHome();
    }
    bindOverlays();
    initHiddenTrigger();
  });
})();
