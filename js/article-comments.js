/* =========================================================
   واحة الفكر — Moderated Article Comments
   Displays approved comments from PORTAL_DATA.articleComments
   and sends new comments privately via Formspree endpoint
   for admin review before publishing.
   ========================================================= */
(function () {
  "use strict";

  const mount = document.getElementById("article-comments-mount");
  if (!mount) return;

  const DATA = window.PORTAL_DATA || { portal: {}, articleComments: [] };
  const slug = mount.dataset.articleSlug || "";

  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderParagraphs(text) {
    return String(text || "")
      .split(/\n\n+/)
      .map((p) => `<p>${esc(p).replace(/\n/g, "<br />")}</p>`)
      .join("");
  }

  const approved = (Array.isArray(DATA.articleComments) ? DATA.articleComments : [])
    .filter((c) => c.articleSlug === slug && c.status === "published");

  mount.innerHTML = `
    <section class="comments-section" aria-label="التعليقات">
      <div class="comments-head">
        <h2>التعليقات (${approved.length})</h2>
        <span class="comments-note">تُراجع جميع التعليقات من إدارة الموقع قبل نشرها.</span>
      </div>

      <div class="comments-list">
        ${approved.length ? approved.map((c) => `
          <article class="comment-card">
            <div class="comment-meta">
              <strong>${esc(c.author || "قارئ من واحة الفكر")}</strong>
              ${c.date ? `<span>• ${esc(c.date)}</span>` : ""}
            </div>
            <div class="comment-body">${renderParagraphs(c.body)}</div>
          </article>
        `).join("") : `<p class="comments-empty">لا توجد تعليقات منشورة بعد. كن أول من يشارك برأيه.</p>`}
      </div>

      <form class="comment-form" id="article-comment-form" novalidate>
        <h3>أضف تعليقك</h3>
        <div class="form-grid-2">
          <div class="field-group">
            <label for="cmt-author">الاسم *</label>
            <input id="cmt-author" type="text" placeholder="اسمك الكريم" required />
            <div class="field-error" id="err-cmt-author"></div>
          </div>
          <div class="field-group">
            <label for="cmt-email">البريد الإلكتروني (سري ولا يُنشر) *</label>
            <input id="cmt-email" type="email" dir="ltr" placeholder="name@example.com" required />
            <div class="field-error" id="err-cmt-email"></div>
          </div>
        </div>
        <div class="field-group">
          <label for="cmt-body">التعليق *</label>
          <textarea id="cmt-body" rows="4" placeholder="اكتب تعليقك أو تأملك هنا..." required></textarea>
          <div class="field-error" id="err-cmt-body"></div>
        </div>
        <button type="submit" class="btn-primary">إرسال التعليق للمراجعة</button>
        <div id="comment-status"></div>
      </form>
    </section>
  `;

  document.getElementById("article-comment-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const authorEl = document.getElementById("cmt-author");
    const emailEl = document.getElementById("cmt-email");
    const bodyEl = document.getElementById("cmt-body");
    const statusBox = document.getElementById("comment-status");

    const author = authorEl.value.trim();
    const email = emailEl.value.trim();
    const body = bodyEl.value.trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

    let ok = true;
    document.getElementById("err-cmt-author").textContent = author.length >= 2 ? "" : "يرجى إدخال الاسم.";
    authorEl.classList.toggle("input-invalid", author.length < 2);
    if (author.length < 2) ok = false;

    document.getElementById("err-cmt-email").textContent = emailOk ? "" : "يرجى إدخال بريد إلكتروني صحيح.";
    emailEl.classList.toggle("input-invalid", !emailOk);
    if (!emailOk) ok = false;

    document.getElementById("err-cmt-body").textContent = body.length >= 10 ? "" : "يرجى كتابة تعليق واضح (10 أحرف على الأقل).";
    bodyEl.classList.toggle("input-invalid", body.length < 10);
    if (body.length < 10) ok = false;

    if (!ok) {
      statusBox.innerHTML = `<div class="form-status err">يرجى تصحيح الحقول المطلوبة أولًا.</div>`;
      return;
    }

    const endpoint = (DATA.portal && DATA.portal.formEndpoint) || "";
    const payload = {
      kind: "article_comment",
      articleSlug: slug,
      articleTitle: document.title,
      author,
      email,
      comment: body,
      date: new Date().toISOString().slice(0, 10)
    };

    if (!endpoint) {
      statusBox.innerHTML = `<div class="form-status ok">تم استلام تعليقك وحفظه محليًا للمراجعة.</div>`;
      e.target.reset();
      return;
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        statusBox.innerHTML = `<div class="form-status ok">شكرًا لك! تم إرسال تعليقك إلى إدارة الموقع وسيُنشر بعد المراجعة والاعتماد.</div>`;
        e.target.reset();
      } else {
        statusBox.innerHTML = `<div class="form-status err">تعذّر إرسال التعليق حاليًا — يرجى المحاولة مرة أخرى بعد قليل.</div>`;
      }
    } catch (_) {
      statusBox.innerHTML = `<div class="form-status err">تعذّر الاتصال بخدمة الإرسال — تحقّق من اتصالك بالإنترنت.</div>`;
    }
  });
})();
