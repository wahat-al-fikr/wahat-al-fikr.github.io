/* =========================================================
   واحة الفكر V2 — Dynamic Pages, Multi-Portal, Community,
   Submissions & Smart Contact Form
   ========================================================= */
(function () {
  "use strict";

  const DATA = window.PORTAL_DATA || { portal: {}, portals: [], pages: [], series: [], community: [], submissions: [] };

  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim());
  }

  function normalizePhone(phone) {
    return String(phone || "").replace(/[\s\-().]/g, "");
  }

  function isValidPhone(phone) {
    const cleaned = normalizePhone(phone);
    return /^\+?[0-9]{8,15}$/.test(cleaned);
  }

  function typeLabel(t) {
    if (t === "course") return "دورة";
    if (t === "competition") return "مسابقة";
    return "مقال";
  }

  function getFormEndpoint() {
    return (DATA.portal && DATA.portal.formEndpoint) || "";
  }

  function downloadTicket(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function submitToEndpoint(payload) {
    const ep = getFormEndpoint();
    if (!ep) return { sent: false, reason: "no_endpoint" };
    try {
      const res = await fetch(ep, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload)
      });
      return { sent: res.ok, status: res.status };
    } catch (_) {
      return { sent: false, reason: "network" };
    }
  }

  function renderCustomPage() {
    const main = document.getElementById("page-main");
    if (!main) return;
    const params = new URLSearchParams(window.location.search);
    const slug = params.get("slug") || "";
    const pages = Array.isArray(DATA.pages) ? DATA.pages : [];
    const page = pages.find((p) => p.slug === slug && p.published !== false);

    if (!page) {
      main.innerHTML = `
        <div class="container">
          <div class="page-article-card" style="text-align:center;">
            <h1>الصفحة غير موجودة</h1>
            <p class="page-article-summary">تعذّر العثور على الصفحة المطلوبة أو أنها ما زالت قيد الإعداد.</p>
            <a href="index.html" class="btn-primary">العودة للرئيسية</a>
          </div>
        </div>`;
      return;
    }

    document.title = `${page.title} — ${DATA.portal.title || "واحة الفكر"}`;
    const blocks = String(page.body || "").split(/\n\n+/).map((block) => {
      const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.every((l) => l.startsWith("- ") || l.startsWith("• "))) {
        return `<ul>${lines.map((l) => `<li>${esc(l.replace(/^[-•]\s+/, ""))}</li>`).join("")}</ul>`;
      }
      return `<p>${lines.map(esc).join("<br />")}</p>`;
    }).join("");

    main.innerHTML = `
      <div class="container">
        <nav class="breadcrumb" aria-label="مسار الصفحة">
          <a href="index.html">الرئيسية</a><span>/</span><span>${esc(page.title)}</span>
        </nav>
        <article class="page-article-card">
          <h1>${esc(page.title)}</h1>
          ${page.summary ? `<p class="page-article-summary">${esc(page.summary)}</p>` : ""}
          <div class="page-article-body">${blocks}</div>
          <div style="margin-top:26px;display:flex;gap:10px;flex-wrap:wrap;">
            <a href="index.html" class="btn-primary">استعراض السلاسل</a>
            <a href="contact.html" class="btn-secondary">تواصل معنا</a>
          </div>
        </article>
      </div>`;
  }

  function renderPortalPage() {
    const main = document.getElementById("page-main");
    if (!main) return;
    const params = new URLSearchParams(window.location.search);
    const portals = (Array.isArray(DATA.portals) ? DATA.portals : []).filter((p) => p.active !== false);
    const portalId = params.get("p") || (portals[0] && portals[0].id) || "";
    const portal = portals.find((p) => p.id === portalId) || portals[0];

    if (!portal) {
      main.innerHTML = `<div class="container"><div class="page-article-card"><h1>لا توجد بوابات مفعّلة بعد</h1><a href="index.html" class="btn-primary">العودة للرئيسية</a></div></div>`;
      return;
    }

    if (portal.theme && ["obsidian", "daylight", "studio"].includes(portal.theme)) {
      document.documentElement.setAttribute("data-theme", portal.theme);
    }
    if (portal.accent && /^#[0-9a-fA-F]{3,8}$/.test(portal.accent)) {
      document.documentElement.style.setProperty("--accent", portal.accent);
    }
    document.title = `${portal.title} — بوابات واحة الفكر`;

    const allowedIds = new Set(Array.isArray(portal.seriesIds) ? portal.seriesIds : []);
    const list = (DATA.series || []).filter((s) => s.published !== false && (!allowedIds.size || allowedIds.has(s.id)));

    main.innerHTML = `
      <section class="hero">
        <div class="container">
          ${portals.length > 1 ? `
            <div class="portal-pills" aria-label="البوابات المتاحة">
              ${portals.map((p) => `<a class="portal-pill ${p.id === portal.id ? "active" : ""}" href="portal.html?p=${encodeURIComponent(p.id)}">${esc(p.title)}</a>`).join("")}
            </div>` : ""}
          <span class="hero-eyebrow">بوابة متخصصة • ${list.length} سلسلة</span>
          <h1 class="hero-title">${esc(portal.title)}</h1>
          <p class="hero-hook">${esc(portal.subtitle || "")}</p>
          <p class="hero-desc">${esc(portal.description || "")}</p>
        </div>
      </section>
      <section class="section">
        <div class="container">
          <div class="series-grid">
            ${list.map((s) => `
              <article class="series-card">
                <div class="series-card-media">
                  <img src="${esc(s.poster)}" alt="${esc(s.shortTitle)}" loading="lazy" />
                  <span class="series-card-badge">${esc(s.badge)}</span>
                </div>
                <div class="series-card-body">
                  <h3 class="series-card-title">${esc(s.title)}</h3>
                  <p class="series-card-hook">${esc(s.hook)}</p>
                  <p class="series-card-desc">${esc(s.description)}</p>
                  <div class="series-card-actions">
                    <a class="btn-primary" href="series.html?id=${encodeURIComponent(s.id)}">فتح السلسلة</a>
                  </div>
                </div>
              </article>
            `).join("")}
          </div>
        </div>
      </section>`;
  }

  function renderCommunityPage() {
    const main = document.getElementById("page-main");
    if (!main) return;
    const allItems = (Array.isArray(DATA.community) ? DATA.community : []).filter((it) => it.status === "published");
    let activeFilter = "all";

    main.innerHTML = `
      <div class="container">
        <section class="hero" style="padding-bottom:24px;">
          <span class="hero-eyebrow">مشاركات الجمهور بعد المراجعة</span>
          <h1 class="hero-title">الدورات والمسابقات والمقالات</h1>
          <p class="hero-desc">مساحة تفاعلية لعرض الدورات التعليمية، والمسابقات الفكرية، والمقالات المتميزة التي يشاركها مجتمع واحة الفكر بعد مراجعة الإدارة واعتمادها.</p>
          <div class="hero-cta">
            <a href="contribute.html" class="btn-primary">أرسل مشاركتك للمراجعة</a>
            <a href="contact.html" class="btn-secondary">تواصل مع الإدارة</a>
          </div>
        </section>

        <div class="section-head">
          <div class="filter-tabs" role="tablist">
            <button type="button" class="filter-tab active" data-filter="all">الكل (${allItems.length})</button>
            <button type="button" class="filter-tab" data-filter="course">الدورات (${allItems.filter((i) => i.type === "course").length})</button>
            <button type="button" class="filter-tab" data-filter="competition">المسابقات (${allItems.filter((i) => i.type === "competition").length})</button>
            <button type="button" class="filter-tab" data-filter="article">المقالات (${allItems.filter((i) => i.type === "article").length})</button>
          </div>
        </div>

        <div id="community-mount"></div>
      </div>`;

    const mount = document.getElementById("community-mount");
    function draw() {
      const filtered = activeFilter === "all" ? allItems : allItems.filter((i) => i.type === activeFilter);
      if (!filtered.length) {
        mount.innerHTML = `
          <div class="community-empty">
            <h3>لا توجد عناصر منشورة في هذا القسم حاليًا</h3>
            <p>كن أول من يساهم بمقال أو فكرة دورة أو مسابقة — تُراجع المشاركات من الإدارة ثم تُنشر هنا.</p>
            <a href="contribute.html" class="btn-primary" style="margin-top:8px;">أرسل أول مشاركة</a>
          </div>`;
        return;
      }
      mount.innerHTML = `
        <div class="community-grid">
          ${filtered.map((item) => `
            <article class="community-card">
              <span class="community-type-badge">${esc(typeLabel(item.type))}</span>
              <h3>${esc(item.title)}</h3>
              <p style="color:var(--text-soft);font-size:.92rem;margin:0;">${esc(item.summary || "")}</p>
              <div style="color:var(--text-muted);font-size:.8rem;margin-top:auto;">
                ${item.author ? `بواسطة: ${esc(item.author)}` : ""}
                ${item.date ? ` • ${esc(item.date)}` : ""}
              </div>
              ${item.url ? `<a href="${esc(item.url)}" target="_blank" rel="noopener" class="btn-secondary" style="margin-top:8px;">فتح التفاصيل</a>` : ""}
            </article>
          `).join("")}
        </div>`;
    }

    main.querySelectorAll(".filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.dataset.filter;
        main.querySelectorAll(".filter-tab").forEach((b) => b.classList.toggle("active", b === btn));
        draw();
      });
    });
    draw();
  }

  function renderContributePage() {
    const main = document.getElementById("page-main");
    if (!main) return;

    const TEMPLATES = {
      article: [
        { label: "اختر قالبًا جاهزًا (اختياري)...", title: "", body: "" },
        { label: "مقال تفكيك شبهة معاصرة", title: "تفكيك شبهة: ", body: "الفكرة الأساسية:\nأوجه الإشكال في الطرح:\nالرد البرهاني والهادئ:\nالخلاصة:" },
        { label: "تأمل فكري أو روحي", title: "تأمل في: ", body: "مدخل التأمل:\nالفكرة المحورية:\nرسالة ختامية للقارئ:" },
        { label: "قراءة أو مراجعة كتاب", title: "قراءة في كتاب: ", body: "اسم الكتاب والمؤلف:\nأهم الأفكار التي لفتت نظري:\nلماذا أنصح بقراءته:" }
      ],
      course: [
        { label: "اختر قالبًا جاهزًا (اختياري)...", title: "", body: "" },
        { label: "دورة تأسيسية متعددة الدروس", title: "دورة: ", body: "الفئة المستهدفة:\nعدد الدروس المقترحة:\nأهم المحاور:\n1. \n2. \n3. \nالنتيجة المتوقعة للمشارك:" },
        { label: "ورشة تطبيقية قصيرة", title: "ورشة: ", body: "هدف الورشة:\nالمدة الزمنية:\nالمحاور الرئيسية:\nالمتطلبات:" }
      ],
      competition: [
        { label: "اختر قالبًا جاهزًا (اختياري)...", title: "", body: "" },
        { label: "مسابقة معرفية أو بحثية", title: "مسابقة: ", body: "فكرة المسابقة:\nشروط المشاركة:\nآلية التقييم:\nالجائزة أو التقدير المقترح:\nالموعد المقترح:" },
        { label: "تحدي تلخيص حلقات", title: "تحدي تلخيص: ", body: "السلسلة المستهدفة:\nالمطلوب من المشارك:\nمعايير اختيار الفائزين:" }
      ]
    };

    main.innerHTML = `
      <div class="container" style="padding-top:20px;">
        <div class="smart-form-shell">
          <span class="hero-eyebrow">مساهمة مجتمعية • تُراجع قبل النشر</span>
          <h1 style="margin-top:8px;">شاركنا بصوتك وفكرك</h1>
          <p style="color:var(--text-soft);margin:8px 0 18px;line-height:1.8;">الكلمة الصادقة تبقى أثرًا يمتد، والفكرة الهادئة قد تفتح لغيرك باب يقين لم يطرقه من قبل. نرحّب بمشاركاتكم من المقالات والدورات والمسابقات — وكل مساهمة تُراجع بعناية ثم تُنشر باسم صاحبها.</p>

          <form id="contribute-form" novalidate>
            <label style="display:block;font-size:.86rem;color:var(--text-soft);margin-bottom:6px;">نوع المشاركة</label>
            <div class="topic-grid" id="contrib-types">
              <button type="button" class="topic-card active" data-type="article"><strong>مقال فكري</strong><span>نص أو دراسة هادئة</span></button>
              <button type="button" class="topic-card" data-type="course"><strong>دورة تعليمية</strong><span>منهج أو سلسلة دروس</span></button>
              <button type="button" class="topic-card" data-type="competition"><strong>مسابقة تفاعلية</strong><span>تحدٍّ معرفي أو ثقافي</span></button>
            </div>
            <input type="hidden" id="c-type" value="article" />

            <div class="field-group">
              <label for="c-template">قالب جاهز للتعبئة (يمكنك تعديله بحرية)</label>
              <select id="c-template" class="form-select"></select>
            </div>

            <div class="field-group">
              <label for="c-title">عنوان المشاركة *</label>
              <input id="c-title" type="text" placeholder="عنوان واضح وموجز" required />
              <div class="field-error" id="err-c-title"></div>
            </div>

            <div class="form-grid-2">
              <div class="field-group">
                <label for="c-author">الاسم الكامل *</label>
                <input id="c-author" type="text" placeholder="اسم الكاتب أو المحاضر" required />
                <div class="field-error" id="err-c-author"></div>
              </div>
              <div class="field-group">
                <label for="c-url">رابط خارجي اختياري (PDF / فيديو / موقع)</label>
                <input id="c-url" type="url" dir="ltr" placeholder="https://..." />
                <div class="field-error" id="err-c-url"></div>
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field-group">
                <label for="c-email">البريد الإلكتروني الصحيح *</label>
                <input id="c-email" type="email" dir="ltr" placeholder="name@example.com" required />
                <div class="field-error" id="err-c-email"></div>
              </div>
              <div class="field-group">
                <label for="c-phone">رقم الهاتف / واتساب *</label>
                <input id="c-phone" type="tel" dir="ltr" placeholder="+201000000000" required />
                <div class="field-error" id="err-c-phone"></div>
              </div>
            </div>

            <div class="field-group">
              <label for="c-summary">ملخص أو محتوى المشاركة *</label>
              <textarea id="c-summary" rows="5" placeholder="اكتب تفاصيل المشاركة هنا..." required></textarea>
              <div class="field-error" id="err-c-summary"></div>
            </div>

            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">
              <button type="submit" class="btn-primary">إرسال المشاركة للمراجعة</button>
              <button type="button" class="btn-secondary" id="c-download-btn">تنزيل كتذكرة JSON للإدارة</button>
            </div>
            <div id="contrib-status"></div>
          </form>
        </div>
      </div>`;

    const typeInput = document.getElementById("c-type");
    const tplSelect = document.getElementById("c-template");
    function populateTemplates() {
      const list = TEMPLATES[typeInput.value] || TEMPLATES.article;
      tplSelect.innerHTML = list.map((t, i) => `<option value="${i}">${esc(t.label)}</option>`).join("");
    }
    populateTemplates();
    tplSelect.addEventListener("change", () => {
      const list = TEMPLATES[typeInput.value] || TEMPLATES.article;
      const tpl = list[Number(tplSelect.value)];
      if (tpl && tpl.body) {
        const titleEl = document.getElementById("c-title");
        const sumEl = document.getElementById("c-summary");
        if (!titleEl.value.trim()) titleEl.value = tpl.title;
        sumEl.value = tpl.body;
        sumEl.focus();
      }
    });
    main.querySelectorAll("#contrib-types .topic-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        typeInput.value = btn.dataset.type;
        main.querySelectorAll("#contrib-types .topic-card").forEach((b) => b.classList.toggle("active", b === btn));
        populateTemplates();
      });
    });

    function collectAndValidate() {
      const fields = [
        ["c-title", (v) => v.length >= 4, "يرجى كتابة عنوان واضح (4 أحرف على الأقل)."],
        ["c-author", (v) => v.length >= 2, "يرجى إدخال الاسم الكامل."],
        ["c-email", isValidEmail, "يرجى إدخال بريد إلكتروني صحيح (مثال: name@domain.com)."],
        ["c-phone", isValidPhone, "يرجى إدخال رقم هاتف صحيح (8 إلى 15 رقمًا مع رمز الدولة إن أمكن)."],
        ["c-summary", (v) => v.length >= 20, "يرجى كتابة وصف واضح (20 حرفًا على الأقل)."]
      ];
      let ok = true;
      for (const [id, fn, msg] of fields) {
        const el = document.getElementById(id);
        const err = document.getElementById(`err-${id}`);
        const valid = fn(el.value.trim());
        el.classList.toggle("input-invalid", !valid);
        err.textContent = valid ? "" : msg;
        if (!valid) ok = false;
      }
      if (!ok) return null;
      return {
        id: `sub-${Date.now()}`,
        type: typeInput.value,
        title: document.getElementById("c-title").value.trim(),
        author: document.getElementById("c-author").value.trim(),
        email: document.getElementById("c-email").value.trim(),
        phone: normalizePhone(document.getElementById("c-phone").value.trim()),
        url: document.getElementById("c-url").value.trim(),
        summary: document.getElementById("c-summary").value.trim(),
        date: new Date().toISOString().slice(0, 10),
        status: "pending"
      };
    }

    document.getElementById("c-download-btn").addEventListener("click", () => {
      const ticket = collectAndValidate();
      if (!ticket) return;
      downloadTicket(`submission-${ticket.type}-${ticket.date}.json`, ticket);
    });

    document.getElementById("contribute-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const ticket = collectAndValidate();
      const box = document.getElementById("contrib-status");
      if (!ticket) {
        box.innerHTML = `<div class="form-status err">يرجى تصحيح الحقول المحدّدة باللون الأحمر أولًا.</div>`;
        return;
      }

      const result = await submitToEndpoint({ kind: "community_submission", ...ticket });
      const bodyText = [
        `طلب إضافة ${typeLabel(ticket.type)} — واحة الفكر`,
        `العنوان: ${ticket.title}`,
        `المرسل: ${ticket.author}`,
        `البريد: ${ticket.email}`,
        `الهاتف: ${ticket.phone}`,
        ticket.url ? `الرابط: ${ticket.url}` : "",
        `التفاصيل:\n${ticket.summary}`,
        `\n--- JSON لصندوق المراجعة ---\n${JSON.stringify(ticket)}`
      ].filter(Boolean).join("\n");

      if (result.sent) {
        box.innerHTML = `<div class="form-status ok">تم استلام مشاركتك وإرسالها إلى إدارة البوابة بنجاح. ستُراجع وتُنشر بعد الاعتماد.</div>`;
        e.target.reset();
      } else {
        box.innerHTML = `
          <div class="form-status ok">
            <strong>تم حفظ تذكرة مشاركتك محليًا بنجاح!</strong>
            <div style="margin-top:6px;font-size:.86rem;">ملاحظة للإدارة: لإرسال المشاركات تلقائيًا إلى البريد السري، أضف رابط <code>Form Endpoint</code> (Formspree / Web3Forms) من لوحة التحكم.</div>
            <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-primary" id="ticket-dl-now">تنزيل تذكرة JSON</button>
              <button type="button" class="btn-secondary" id="ticket-copy-now">نسخ التذكرة</button>
            </div>
          </div>`;
        document.getElementById("ticket-dl-now").addEventListener("click", () => downloadTicket(`submission-${ticket.type}-${ticket.date}.json`, ticket));
        document.getElementById("ticket-copy-now").addEventListener("click", () => {
          navigator.clipboard?.writeText(bodyText);
        });
      }
    });
  }

  function renderContactPage() {
    const main = document.getElementById("page-main");
    if (!main) return;

    const TOPICS = [
      {
        id: "suggestion",
        label: "اقتراح حلقة أو سلسلة",
        hint: "فكرة أو شبهة تودّ مناقشتها",
        extraLabel: "اسم السلسلة الأقرب لاقتراحك",
        extraPlaceholder: "مثال: ندوة الجامعة، اجلس بنا نؤمن ساعة...",
        prompts: ["أقترح مناقشة موضوع...", "أودّ سماع سلسلة جديدة عن...", "لدي سؤال فكري يحتاج تفصيلًا:"]
      },
      {
        id: "tech",
        label: "بلاغ عن رابط أو صوت",
        hint: "مشكلة تشغيل أو ملف ناقص",
        extraLabel: "اسم الحلقة أو رابط الصفحة",
        extraPlaceholder: "مثال: wahm.html — الحلقة 3",
        prompts: ["ملف الصوت لا يعمل في...", "مدة الحلقة غير مطابقة في...", "لاحظت خطأ إملائيًا في..."]
      },
      {
        id: "partner",
        label: "تعاون أو استضافة بوابة",
        hint: "شراكة أو إطلاق بوابة خاصة",
        extraLabel: "الجهة أو المشروع (اختياري)",
        extraPlaceholder: "اسم المؤسسة أو المبادرة",
        prompts: ["نرغب في التعاون لإطلاق بوابة صوتية...", "نرغب في استضافة محتوًى عبر المنصة..."]
      },
      {
        id: "general",
        label: "استفسار عام",
        hint: "رسالة سريعة أو شكر",
        extraLabel: "موضوع الرسالة",
        extraPlaceholder: "موضوع مختصر",
        prompts: ["شكرًا لكم على هذا الجهد الطيب...", "لدي استفسار بخصوص..."]
      }
    ];

    let activeTopic = TOPICS[0];

    main.innerHTML = `
      <div class="container" style="padding-top:20px;">
        <div class="smart-form-shell">
          <h1 style="margin:0 0 6px;">تواصل معنا</h1>
          <p style="color:var(--text-soft);margin:0 0 16px;">اختر نوع رسالتك أو أحد القوالب الجاهزة وعدّل عليه كما تشاء.</p>

          <form id="contact-form" novalidate>
            <div class="topic-grid" id="topic-grid">
              ${TOPICS.map((t, i) => `
                <button type="button" class="topic-card ${i === 0 ? "active" : ""}" data-topic="${t.id}">
                  <strong>${esc(t.label)}</strong>
                  <span>${esc(t.hint)}</span>
                </button>
              `).join("")}
            </div>

            <div class="field-group">
              <label for="ct-template">نص جاهز للتعديل (اختياري)</label>
              <select id="ct-template" class="form-select"></select>
            </div>

            <div class="form-grid-2">
              <div class="field-group">
                <label for="ct-name">الاسم *</label>
                <input id="ct-name" type="text" placeholder="اسمك الكريم" required />
                <div class="field-error" id="err-ct-name"></div>
              </div>
              <div class="field-group">
                <label for="ct-extra" id="ct-extra-label">${esc(activeTopic.extraLabel)}</label>
                <input id="ct-extra" type="text" placeholder="${esc(activeTopic.extraPlaceholder)}" />
                <div class="field-error"></div>
              </div>
            </div>

            <div class="form-grid-2">
              <div class="field-group">
                <label for="ct-email">البريد الإلكتروني الصحيح *</label>
                <input id="ct-email" type="email" dir="ltr" placeholder="name@example.com" required />
                <div class="field-error" id="err-ct-email"></div>
              </div>
              <div class="field-group">
                <label for="ct-phone">رقم الهاتف / واتساب *</label>
                <input id="ct-phone" type="tel" dir="ltr" placeholder="+201000000000" required />
                <div class="field-error" id="err-ct-phone"></div>
              </div>
            </div>

            <div class="field-group">
              <label for="ct-msg">رسالتك *</label>
              <div class="prompt-chips" id="prompt-chips"></div>
              <textarea id="ct-msg" rows="5" placeholder="اكتب رسالتك هنا..." required></textarea>
              <div class="field-error" id="err-ct-msg"></div>
            </div>

            <button type="submit" class="btn-primary">إرسال الرسالة</button>
            <div id="contact-status"></div>
          </form>
        </div>
      </div>`;

    const msgEl = document.getElementById("ct-msg");
    const ctTpl = document.getElementById("ct-template");
    function renderPrompts() {
      document.getElementById("ct-extra-label").textContent = activeTopic.extraLabel;
      document.getElementById("ct-extra").placeholder = activeTopic.extraPlaceholder;
      ctTpl.innerHTML = `<option value="">اختر نصًا جاهزًا (اختياري)...</option>` + activeTopic.prompts.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
      const chips = document.getElementById("prompt-chips");
      chips.innerHTML = activeTopic.prompts.map((p) => `<button type="button" class="prompt-chip">${esc(p)}</button>`).join("");
      chips.querySelectorAll(".prompt-chip").forEach((c) => {
        c.addEventListener("click", () => {
          msgEl.value = msgEl.value ? `${msgEl.value}\n${c.textContent} ` : `${c.textContent} `;
          msgEl.focus();
        });
      });
    }
    ctTpl.addEventListener("change", () => {
      if (ctTpl.value) {
        msgEl.value = ctTpl.value + " ";
        msgEl.focus();
      }
    });
    renderPrompts();

    main.querySelectorAll("#topic-grid .topic-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTopic = TOPICS.find((t) => t.id === btn.dataset.topic) || TOPICS[0];
        main.querySelectorAll("#topic-grid .topic-card").forEach((b) => b.classList.toggle("active", b === btn));
        renderPrompts();
      });
    });

    // Live email & phone feedback
    document.getElementById("ct-email").addEventListener("blur", (e) => {
      const ok = !e.target.value.trim() || isValidEmail(e.target.value);
      e.target.classList.toggle("input-invalid", !ok);
      document.getElementById("err-ct-email").textContent = ok ? "" : "صيغة البريد الإلكتروني غير صحيحة.";
    });
    document.getElementById("ct-phone").addEventListener("blur", (e) => {
      const ok = !e.target.value.trim() || isValidPhone(e.target.value);
      e.target.classList.toggle("input-invalid", !ok);
      document.getElementById("err-ct-phone").textContent = ok ? "" : "أدخل رقم هاتف صحيحًا (8–15 رقمًا، يُسمح بـ + في البداية).";
    });

    document.getElementById("contact-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const checks = [
        ["ct-name", (v) => v.length >= 2, "يرجى إدخال الاسم."],
        ["ct-email", isValidEmail, "يرجى إدخال بريد إلكتروني صحيح."],
        ["ct-phone", isValidPhone, "يرجى إدخال رقم هاتف صحيح (8–15 رقمًا)."],
        ["ct-msg", (v) => v.length >= 10, "يرجى كتابة رسالة واضحة (10 أحرف على الأقل)."]
      ];
      let validAll = true;
      for (const [id, fn, msg] of checks) {
        const el = document.getElementById(id);
        const err = document.getElementById(`err-${id}`);
        const ok = fn(el.value.trim());
        el.classList.toggle("input-invalid", !ok);
        err.textContent = ok ? "" : msg;
        if (!ok) validAll = false;
      }
      const box = document.getElementById("contact-status");
      if (!validAll) {
        box.innerHTML = `<div class="form-status err">يرجى التأكد من صحة البريد الإلكتروني ورقم الهاتف وجميع الحقول المطلوبة.</div>`;
        return;
      }

      const payload = {
        kind: "contact_message",
        topic: activeTopic.label,
        name: document.getElementById("ct-name").value.trim(),
        extra: document.getElementById("ct-extra").value.trim(),
        email: document.getElementById("ct-email").value.trim(),
        phone: normalizePhone(document.getElementById("ct-phone").value.trim()),
        message: msgEl.value.trim(),
        date: new Date().toISOString()
      };

      const res = await submitToEndpoint(payload);
      const bodyText = [
        `تصنيف الرسالة: ${payload.topic}`,
        `الاسم: ${payload.name}`,
        payload.extra ? `تفصيل إضافي: ${payload.extra}` : "",
        `البريد: ${payload.email}`,
        `الهاتف: ${payload.phone}`,
        `الرسالة:\n${payload.message}`
      ].filter(Boolean).join("\n");
      if (res.sent) {
        box.innerHTML = `<div class="form-status ok">تم إرسال رسالتك إلى إدارة البوابة بنجاح. سنتواصل معك عبر بريدك أو رقم هاتفك قريبًا.</div>`;
        e.target.reset();
      } else {
        box.innerHTML = `
          <div class="form-status ok">
            <strong>تم تجهيز رسالتك بنجاح!</strong>
            <div style="margin-top:6px;font-size:.86rem;">ملاحظة للإدارة: لتفعيل الإرسال التلقائي المباشر إلى البريد السري دون إظهاره للزوار، أضف رابط <code>Form Endpoint</code> (Formspree / Web3Forms) من لوحة التحكم.</div>
            <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-primary" id="ct-copy-now">نسخ الرسالة</button>
              <button type="button" class="btn-secondary" id="ct-dl-now">تنزيل كملف</button>
            </div>
          </div>`;
        document.getElementById("ct-copy-now").addEventListener("click", () => navigator.clipboard?.writeText(bodyText));
        document.getElementById("ct-dl-now").addEventListener("click", () => downloadTicket(`contact-${payload.date.slice(0,10)}.json`, payload));
      }
    });
  }

  window.PORTAL_V2_PAGES = {
    esc,
    renderCustomPage,
    renderPortalPage,
    renderCommunityPage,
    renderContributePage,
    renderContactPage
  };
})();
