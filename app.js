{
  const cfg = window.APP_CONFIG || {};
  const app = document.getElementById("app");
  const params = new URLSearchParams(location.search);
  const exId = params.get("e");
  const token = params.get("k");

  const WORDS = ["מרגש", "מעורר מחשבה", "יפה", "מפתיע", "מטלטל", "מבלבל", "משעמם"];
  const RATING_LABELS = ["בכלל לא", "קצת", "במידה", "הרבה", "מאוד"];
  const DEFAULT_Q = "מה נשאר איתך מהתערוכה?";

  // ---------- עזרים ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baseUrl = () => location.origin + location.pathname;
  const visitorUrl = (id) => `${baseUrl()}?e=${encodeURIComponent(id)}`;
  const adminUrl = (id, k) => `${visitorUrl(id)}&k=${encodeURIComponent(k)}`;
  const fmtDate = (iso) => new Date(iso).toLocaleString("he-IL",
    { day: "numeric", month: "numeric", year: "2-digit", hour: "2-digit", minute: "2-digit" });

  const store = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } },
    set(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} },
  };

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("הועתק"); }
    catch { window.prompt("העתיקו את הקישור:", text); }
  }

  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT")
    && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR-ANON-KEY");

  async function rpc(fn, args) {
    const headers = { apikey: cfg.SUPABASE_ANON_KEY, "Content-Type": "application/json" };
    // מפתח anon ישן הוא JWT; מפתח publishable חדש נשלח רק ב-apikey
    if (cfg.SUPABASE_ANON_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${cfg.SUPABASE_ANON_KEY}`;
    const res = await fetch(`${cfg.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${fn}`,
      { method: "POST", headers, body: JSON.stringify(args) });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const err = new Error((data && data.message) || res.statusText);
      err.status = res.status; err.code = data && data.code;
      throw err;
    }
    return data;
  }

  function qrSvg(text, cell = 8) {
    const qr = qrcode(0, "H");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
  }

  function errorView(title, detail) {
    app.innerHTML = `<section class="card narrow"><h1>${esc(title)}</h1>
      <p class="muted">${esc(detail || "")}</p><p><a class="btn ghost" href="./">לדף הבית</a></p></section>`;
  }

  // ---------- דף הבית: יצירת תערוכה ----------
  function homeView() {
    const mine = store.get("my-exhibitions");
    const journal = store.get("my-impressions");
    app.innerHTML = `
      <section class="hero">
        <h1>מה נשאר איתם<br>מהתערוכה?</h1>
        <p class="lead">יוצרים תערוכה, מדפיסים את קוד ה־QR ותולים בכניסה.
        ביציאה המבקרים סורקים בטלפון וכותבים את ההתרשמות שלהם, בלי אפליקציה ובלי הרשמה.</p>
      </section>
      <section class="card">
        <h2>תערוכה חדשה</h2>
        <form id="create" class="form">
          <label>שם התערוכה
            <input name="name" required maxlength="120" autocomplete="off" placeholder="למשל: אור וצל בצילום הישראלי">
          </label>
          <label>מקום <span class="opt">(לא חובה)</span>
            <input name="venue" maxlength="120" autocomplete="off" placeholder="למשל: מוזיאון תל אביב, אגף 3">
          </label>
          <label>השאלה למבקרים
            <input name="question" maxlength="200" value="${esc(DEFAULT_Q)}">
          </label>
          <button class="btn" type="submit">יצירת קוד QR</button>
        </form>
      </section>
      ${mine.length ? `<section class="card"><h2>התערוכות שלי</h2><ul class="list">
        ${mine.map((x) => `<li><a href="${esc(adminUrl(x.id, x.token))}">${esc(x.name)}</a>
          <span class="muted">${esc(x.venue || "")}</span></li>`).join("")}</ul>
        <p class="muted small">שמורות בדפדפן הזה בלבד. קישור הניהול הוא המפתח לתוצאות, כדאי לשמור אותו גם במקום אחר.</p></section>` : ""}
      ${journal.length ? journalHtml(journal) : ""}`;

    document.getElementById("create").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const btn = ev.target.querySelector("button");
      btn.disabled = true; btn.textContent = "יוצר…";
      try {
        const [row] = await rpc("create_exhibition", {
          p_name: f.get("name"), p_venue: f.get("venue"), p_question: f.get("question"),
        });
        const list = store.get("my-exhibitions");
        list.unshift({ id: row.id, token: row.admin_token, name: String(f.get("name")).trim(), venue: String(f.get("venue")).trim() });
        store.set("my-exhibitions", list);
        location.href = adminUrl(row.id, row.admin_token) + "&new=1";
      } catch (e) {
        btn.disabled = false; btn.textContent = "יצירת קוד QR";
        toast("היצירה נכשלה: " + e.message);
      }
    });
  }

  function journalHtml(journal) {
    return `<section class="card"><h2>ההתרשמויות שלי</h2><ul class="journal">
      ${journal.map((j) => `<li><div class="jhead"><strong>${esc(j.name)}</strong>
        <span class="muted small">${esc(fmtDate(j.at))}</span></div>
        <div class="muted small">${"●".repeat(j.rating)}${"○".repeat(5 - j.rating)} ${esc(j.word || "")}</div>
        ${j.body ? `<p>${esc(j.body)}</p>` : ""}</li>`).join("")}
      </ul><p class="muted small">היומן שלך, שמור בטלפון הזה בלבד.</p></section>`;
  }

  // ---------- טופס המבקר ----------
  async function visitorView() {
    let ex;
    try { [ex] = await rpc("get_exhibition", { p_id: exId }); }
    catch { return errorView("לא הצלחנו לטעון את התערוכה", "בדקו את החיבור ונסו שוב."); }
    if (!ex) return errorView("התערוכה לא נמצאה", "ייתכן שהקוד שסרקתם ישן או שגוי.");
    document.title = `${ex.name} — רושם`;
    document.body.classList.add("night");

    app.innerHTML = `
      <section class="exp" id="exp">
        <div class="spot" aria-hidden="true"></div>
        <header class="exp-head">
          <p class="exp-venue">${esc(ex.venue || "רגע לפני שיוצאים")}</p>
          <h1>${esc(ex.name)}</h1>
        </header>
        <form id="resp" novalidate>
          <fieldset class="step" data-step="0">
            <legend>כמה התערוכה נגעה בך?</legend>
            <div class="orbs" role="radiogroup">
              ${RATING_LABELS.map((l, i) => `<label class="orb" style="--i:${i}">
                <input type="radio" name="rating" value="${i + 1}" aria-label="${i + 1} — ${esc(l)}">
                <span></span></label>`).join("")}
            </div>
            <p class="orb-label" id="orbLabel">געו באור</p>
          </fieldset>

          <fieldset class="step" data-step="1" hidden>
            <legend>במילה אחת?</legend>
            <div class="words-pick">${WORDS.map((w, i) => `<label class="wchip" style="--d:${i}">
              <input type="radio" name="wordpick" value="${esc(w)}"><span>${esc(w)}</span></label>`).join("")}</div>
            <input class="own" name="word" maxlength="40" placeholder="או מילה משלך…" autocomplete="off" enterkeyhint="next">
            <div class="exp-nav"><button type="button" class="next" data-go="2">המשך</button></div>
          </fieldset>

          <fieldset class="step" data-step="2" hidden>
            <legend class="big-q">${esc(ex.question || DEFAULT_Q)}</legend>
            <textarea name="body" rows="5" maxlength="2000" placeholder="כתבו כאן…"></textarea>
            <div class="exp-nav"><button type="submit" class="next send">להשאיר את הרושם</button></div>
            <p class="exp-note">אנונימי. עותק נשמר גם אצלך בטלפון.</p>
          </fieldset>

          <div class="exp-foot">
            <button type="button" class="back" id="back" hidden>→ חזרה</button>
            <ol class="dots" aria-hidden="true"><li class="on"></li><li></li><li></li></ol>
          </div>
        </form>
      </section>`;

    const exp = document.getElementById("exp");
    const form = document.getElementById("resp");
    const steps = [...form.querySelectorAll(".step")];
    const dots = [...form.querySelectorAll(".dots li")];
    const back = document.getElementById("back");
    let cur = 0;

    function go(n) {
      cur = n;
      steps.forEach((s, i) => (s.hidden = i !== n));
      dots.forEach((d, i) => d.classList.toggle("on", i <= n));
      back.hidden = n === 0;
      const focusEl = n === 2 ? form.body : null;
      if (focusEl) setTimeout(() => focusEl.focus(), 350);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    // דירוג: האור מתחזק ומתחמם
    form.querySelectorAll("[name=rating]").forEach((r) => r.addEventListener("change", () => {
      const v = Number(r.value);
      exp.style.setProperty("--lvl", v);
      document.getElementById("orbLabel").textContent = RATING_LABELS[v - 1];
      clearTimeout(go.t);
      go.t = setTimeout(() => go(1), 650);
    }));
    form.word.addEventListener("input", () => form.querySelectorAll("[name=wordpick]").forEach((r) => (r.checked = false)));
    form.querySelectorAll("[name=wordpick]").forEach((r) => r.addEventListener("change", () => {
      form.word.value = "";
      clearTimeout(go.t);
      go.t = setTimeout(() => go(2), 450);
    }));
    form.word.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(2); } });
    form.querySelector("[data-go='2']").addEventListener("click", () => go(2));
    back.addEventListener("click", () => go(cur - 1));

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = new FormData(form);
      const rating = Number(f.get("rating"));
      if (!rating) return go(0);
      const word = (f.get("word") || f.get("wordpick") || "").toString().trim();
      const body = (f.get("body") || "").toString().trim();
      const btn = form.querySelector(".send");
      btn.disabled = true; btn.textContent = "שולח…";
      try {
        await rpc("submit_response", { p_exhibition_id: exId, p_rating: rating, p_word: word, p_body: body });
        const j = store.get("my-impressions");
        j.unshift({ id: exId, name: ex.name, rating, word, body, at: new Date().toISOString() });
        store.set("my-impressions", j);
        exp.classList.add("sent");
        exp.innerHTML = `<div class="spot" aria-hidden="true"></div>
          <div class="after">
            <p class="exp-venue">הרושם שלך נשאר כאן</p>
            <p class="after-word">${esc(word || "תודה")}</p>
            ${body ? `<blockquote>${esc(body)}</blockquote>` : ""}
            <p class="exp-note">נשלח ל„${esc(ex.name)}”, ועותק נשמר ביומן שלך.</p>
            <a class="next" href="./">ליומן ההתרשמויות שלי</a>
          </div>`;
      } catch (e) {
        btn.disabled = false; btn.textContent = "להשאיר את הרושם";
        toast("השליחה נכשלה, נסו שוב");
      }
    });
  }

  // ---------- דף הניהול ----------
  async function adminView() {
    let ex, rows;
    try {
      [[ex], rows] = await Promise.all([
        rpc("get_exhibition", { p_id: exId }),
        rpc("get_results", { p_id: exId, p_token: token }),
      ]);
    } catch (e) {
      if (e.code === "42501") return errorView("אין גישה", "מפתח הניהול בקישור לא תואם לתערוכה.");
      return errorView("לא הצלחנו לטעון את התוצאות", e.message);
    }
    if (!ex) return errorView("התערוכה לא נמצאה");
    document.title = `${ex.name} — ניהול — רושם`;

    // שומרים בדפדפן גם אם הגיעו מקישור
    const mine = store.get("my-exhibitions");
    if (!mine.some((x) => x.id === ex.id)) {
      mine.unshift({ id: ex.id, token, name: ex.name, venue: ex.venue || "" });
      store.set("my-exhibitions", mine);
    }

    const vUrl = visitorUrl(ex.id);
    const aUrl = adminUrl(ex.id, token);
    const isNew = params.get("new") === "1";
    if (isNew) history.replaceState(null, "", aUrl);

    const n = rows.length;
    const avg = n ? rows.reduce((s, r) => s + r.rating, 0) / n : 0;
    const dist = [5, 4, 3, 2, 1].map((v) => ({ v, c: rows.filter((r) => r.rating === v).length }));
    const maxD = Math.max(1, ...dist.map((d) => d.c));
    const wordCount = {};
    rows.forEach((r) => { if (r.word) wordCount[r.word] = (wordCount[r.word] || 0) + 1; });
    const words = Object.entries(wordCount).sort((a, b) => b[1] - a[1]).slice(0, 12);

    app.innerHTML = `
      ${isNew ? `<div class="notice"><strong>התערוכה נוצרה.</strong> הקישור לדף הזה הוא מפתח הניהול היחיד.
        שמרו אותו (למשל שלחו לעצמכם במייל). <button class="link" data-copy="${esc(aUrl)}">העתקת קישור הניהול</button></div>` : ""}
      <section class="admin-head">
        <p class="eyebrow">${esc(ex.venue || "ניהול תערוכה")}</p>
        <h1>${esc(ex.name)}</h1>
      </section>

      <section class="grid2">
        <div class="card poster" id="poster">
          <p class="poster-name">${esc(ex.name)}</p>
          <div class="qr">${qrSvg(vUrl)}</div>
          <p class="poster-lead">ביציאה, סרקו וענו:</p>
          <p class="poster-call">${esc(ex.question || DEFAULT_Q)}</p>
          <p class="poster-sub">בלי אפליקציה, בלי הרשמה, דקה אחת</p>
        </div>
        <div class="card actions">
          <h2>השלט לכניסה</h2>
          <p class="muted">מדפיסים, תולים בכניסה, והמבקרים סורקים ביציאה.</p>
          <div class="row">
            <button class="btn" id="print">הדפסת השלט</button>
            <button class="btn ghost" id="dl">הורדת QR (SVG)</button>
          </div>
          <h3>קישורים</h3>
          <div class="linkrow"><span>למבקרים</span><code>${esc(vUrl)}</code><button class="btn ghost sm" data-copy="${esc(vUrl)}">העתקה</button></div>
          <div class="linkrow"><span>ניהול (סודי)</span><code>${esc(aUrl)}</code><button class="btn ghost sm" data-copy="${esc(aUrl)}">העתקה</button></div>
          <p><a href="${esc(vUrl)}" target="_blank" rel="noopener">לפתוח את טופס המבקרים ←</a></p>
        </div>
      </section>

      <section class="card">
        <div class="sec-head"><h2>מה המבקרים אומרים</h2>
          <div class="row"><button class="btn ghost sm" id="refresh">רענון</button>
          ${n ? `<button class="btn ghost sm" id="csv">ייצוא CSV</button>` : ""}</div></div>
        ${n ? `
        <div class="stats">
          <div class="stat"><b>${n}</b><span>התרשמויות</span></div>
          <div class="stat"><b>${avg.toFixed(1)}</b><span>ממוצע מתוך 5</span></div>
          <div class="bars">${dist.map((d) => `<div class="bar"><span>${d.v}</span>
            <i style="width:${(d.c / maxD) * 100}%"></i><em>${d.c}</em></div>`).join("")}</div>
        </div>
        ${words.length ? `<h3>במילה אחת</h3><div class="words">${words.map(([w, c]) =>
          `<span style="font-size:${15 + (c / words[0][1]) * 13}px">${esc(w)} <small>${c}</small></span>`).join("")}</div>` : ""}
        <h3>התגובות</h3>
        <ul class="responses">${rows.map((r) => `<li data-id="${r.id}">
          <div class="rhead"><span class="dots" aria-label="דירוג ${r.rating}">${"●".repeat(r.rating)}${"○".repeat(5 - r.rating)}</span>
            ${r.word ? `<span class="pill">${esc(r.word)}</span>` : ""}
            <span class="muted small">${esc(fmtDate(r.created_at))}</span>
            <button class="link del" data-del="${r.id}">מחיקה</button></div>
          ${r.body ? `<p>${esc(r.body)}</p>` : ""}</li>`).join("")}</ul>`
        : `<p class="empty">עוד אין התרשמויות. אחרי שהשלט ייתלה, הן יופיעו כאן.</p>`}
      </section>`;

    app.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copy(b.dataset.copy)));
    document.getElementById("print").addEventListener("click", () => window.print());
    document.getElementById("refresh").addEventListener("click", adminView);
    document.getElementById("dl").addEventListener("click", () => {
      const blob = new Blob([qrSvg(vUrl, 20)], { type: "image/svg+xml" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `qr-${ex.name}.svg` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const csvBtn = document.getElementById("csv");
    if (csvBtn) csvBtn.addEventListener("click", () => {
      const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
      const lines = [["תאריך", "דירוג", "מילה", "התרשמות"].map(q).join(",")]
        .concat(rows.map((r) => [fmtDate(r.created_at), r.rating, r.word, r.body].map(q).join(",")));
      const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${ex.name}.csv` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    app.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "בטוח? למחוק"; return; }
      b.disabled = true;
      try {
        await rpc("delete_response", { p_id: exId, p_token: token, p_response_id: Number(b.dataset.del) });
        toast("נמחק"); adminView();
      } catch { b.disabled = false; toast("המחיקה נכשלה"); }
    }));
  }

  // ---------- ניתוב ----------
  if (!configured) {
    errorView("צריך להגדיר את Supabase", "יש למלא את הכתובת והמפתח הציבורי בקובץ config.js.");
  } else if (exId && token) {
    adminView();
  } else if (exId) {
    visitorView();
  } else {
    homeView();
  }
}
