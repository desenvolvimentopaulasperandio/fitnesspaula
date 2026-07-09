(() => {
  "use strict";

  const SUPABASE_URL = window.SUPABASE_URL;
  const SUPABASE_KEY = window.SUPABASE_PUBLISHABLE_KEY;
  const SESSION_KEY = "fp_admin_session";

  const loginScreen = document.getElementById("login-screen");
  const dashboardScreen = document.getElementById("dashboard-screen");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const logoutBtn = document.getElementById("logout-btn");

  // --- auth (GoTrue REST, sem carregar a SDK do supabase-js) ---
  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function setSession(data) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  async function signIn(email, password) {
    const res = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_KEY },
      body: JSON.stringify({ email, password })
    });
    if (!res.ok) {
      let msg = "Credenciais inválidas.";
      try {
        const err = await res.json();
        if (err && err.error_description) msg = err.error_description;
      } catch (e) {}
      throw new Error(msg);
    }
    const data = await res.json();
    setSession(data);
    return data;
  }

  // GET autenticado no PostgREST. `query` é a query string já pronta (select=..., order=..., etc.)
  async function pgSelect(table, query) {
    const session = getSession();
    if (!session || !session.access_token) throw new Error("not_authenticated");
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": "Bearer " + session.access_token }
    });
    if (res.status === 401) {
      clearSession();
      throw new Error("session_expired");
    }
    if (!res.ok) throw new Error("query_failed:" + table);
    return res.json();
  }

  function showLogin(message) {
    loginScreen.style.display = "flex";
    dashboardScreen.style.display = "none";
    if (message) loginError.textContent = message;
  }

  function showDashboard() {
    loginScreen.style.display = "none";
    dashboardScreen.style.display = "block";
  }

  // --- carregamento + agregação dos dados ---
  const WHATSAPP_EVENT_TYPES = [
    "link_click_whatsapp_icon",
    "whatsapp_cta_click",
    "chat_wa_cta_click",
    "chat_group_cta_click"
  ];

  const LINK_EVENT_TYPES = [
    { type: "link_click_instagram", label: "Instagram" },
    { type: "link_click_tiktok", label: "TikTok" },
    { type: "link_click_whatsapp_icon", label: "Ícone WhatsApp (bio)" },
    { type: "card_modal_opened", label: "Abriu \"O Resgate de Si\"" },
    { type: "whatsapp_cta_click", label: "\"Falar com a Paula\" (pop-up)" },
    { type: "chat_group_cta_click", label: "\"Quero entrar para o grupo\"" }
  ];

  const FUNNEL_STAGES = [
    { type: "page_view", label: "Visitou a página" },
    { type: "chat_opened", label: "Abriu o chat" },
    { type: "chat_name_given", label: "Deu o nome" },
    { type: "chat_whatsapp_given", label: "Deu o WhatsApp" },
    { type: "chat_email_given", label: "Deu o e-mail" },
    { type: "chat_group_cta_click", label: "Clicou pra entrar no grupo" }
  ];

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function digitsOnly(s) {
    return String(s || "").replace(/\D/g, "");
  }

  function renderTiles(events, leads) {
    const pageViews = events.filter((e) => e.event_type === "page_view").length;
    const uniqueSessions = new Set(events.map((e) => e.session_id)).size;
    const whatsappClicks = events.filter((e) => WHATSAPP_EVENT_TYPES.includes(e.event_type)).length;

    const tiles = [
      { num: pageViews, label: "Visitas" },
      { num: uniqueSessions, label: "Sessões únicas" },
      { num: whatsappClicks, label: "Cliques pro WhatsApp", highlight: true },
      { num: leads.length, label: "Leads capturados" }
    ];

    document.getElementById("tiles").innerHTML = tiles.map((t) => `
      <div class="tile${t.highlight ? " highlight" : ""}">
        <div class="num">${t.num}</div>
        <div class="label">${escapeHtml(t.label)}</div>
      </div>
    `).join("");
  }

  function renderLinksTable(events) {
    const counts = {};
    for (const e of events) counts[e.event_type] = (counts[e.event_type] || 0) + 1;

    const rows = LINK_EVENT_TYPES.map((l) => `
      <tr><td>${escapeHtml(l.label)}</td><td>${counts[l.type] || 0}</td></tr>
    `).join("");

    document.getElementById("links-table").innerHTML = `
      <table>
        <thead><tr><th>Link / ação</th><th>Cliques</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function renderFunnel(events) {
    const stageCounts = FUNNEL_STAGES.map((stage) => {
      const sessions = new Set(events.filter((e) => e.event_type === stage.type).map((e) => e.session_id));
      return { ...stage, count: sessions.size };
    });

    const max = Math.max(1, stageCounts[0] ? stageCounts[0].count : 1);

    document.getElementById("funnel").innerHTML = stageCounts.map((s, i) => {
      const pct = max ? Math.round((s.count / max) * 100) : 0;
      const prev = i > 0 ? stageCounts[i - 1].count : null;
      const dropLabel = prev ? `${s.count} de ${prev}` : `${s.count}`;
      return `
        <div class="funnel-row">
          <div class="funnel-label">${escapeHtml(s.label)}</div>
          <div class="funnel-bar-wrap"><div class="funnel-bar" style="width:${pct}%"></div></div>
          <div class="funnel-count">${dropLabel}</div>
        </div>
      `;
    }).join("");
  }

  function renderLeadsTable(leads) {
    if (!leads.length) {
      document.getElementById("leads-table").innerHTML = '<div class="empty">Nenhum lead ainda.</div>';
      return;
    }
    const rows = leads.map((l) => {
      const digits = digitsOnly(l.whatsapp);
      const waLink = digits ? `<a href="https://wa.me/${digits}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.whatsapp)}</a>` : escapeHtml(l.whatsapp || "—");
      const date = l.created_at ? new Date(l.created_at).toLocaleString("pt-BR") : "—";
      const newsletter = l.newsletter_opt_in
        ? '<span class="pill yes">sim</span>'
        : '<span class="pill no">não</span>';
      return `
        <tr>
          <td>${escapeHtml(l.name || "—")}</td>
          <td>${waLink}</td>
          <td>${escapeHtml(l.email || "—")}</td>
          <td>${newsletter}</td>
          <td>${date}</td>
        </tr>
      `;
    }).join("");

    document.getElementById("leads-table").innerHTML = `
      <table>
        <thead><tr><th>Nome</th><th>WhatsApp</th><th>E-mail</th><th>Newsletter</th><th>Quando</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  async function loadDashboard() {
    const [events, leads] = await Promise.all([
      pgSelect("events", "select=event_type,session_id,created_at&order=created_at.desc&limit=10000"),
      pgSelect("leads", "select=name,whatsapp,email,newsletter_opt_in,created_at&order=created_at.desc")
    ]);
    renderTiles(events, leads);
    renderLinksTable(events);
    renderFunnel(events);
    renderLeadsTable(leads);
  }

  // --- eventos de UI ---
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    loginError.textContent = "";
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    try {
      await signIn(email, password);
      showDashboard();
      await loadDashboard();
    } catch (err) {
      showLogin(err.message || "Não foi possível entrar.");
    }
  });

  logoutBtn.addEventListener("click", () => {
    clearSession();
    showLogin();
  });

  // --- boot ---
  (async function init() {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
      showLogin("Supabase não configurado.");
      return;
    }
    const session = getSession();
    if (!session) {
      showLogin();
      return;
    }
    try {
      showDashboard();
      await loadDashboard();
    } catch (err) {
      clearSession();
      showLogin("Sua sessão expirou. Entre novamente.");
    }
  })();
})();
