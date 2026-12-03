/* Thaï Express — apprendre le thaï pour francophones
   Méthode : répétition espacée (SM-2 adapté) + rappel actif + vocabulaire par fréquence + écoute + tons en couleur */

const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const TONES = {
  M: { n: "moyen", m: "→" }, L: { n: "bas", m: "↓" }, F: { n: "descendant", m: "↘" },
  H: { n: "haut", m: "↑" }, R: { n: "montant", m: "↗" },
};
const DAY = 86400000;
const NEW_PER_LESSON = 8;
const MAX_REVIEWS = 20;
const RANKS = [
  [0, "Touriste", "🧳"], [200, "Routard", "🎒"], [600, "Voyageur", "✈️"], [1500, "Expat", "🏡"],
  [3500, "Local", "🛺"], [7000, "Maître", "🐘"], [12000, "Légende", "👑"],
];
const BADGES = [
  ["first", "🌱", "Premier pas", "Terminer une leçon"],
  ["streak3", "🔥", "En feu", "3 jours d'affilée"],
  ["streak7", "📅", "Semaine parfaite", "7 jours d'affilée"],
  ["words50", "🧠", "50 mots", "Apprendre 50 cartes"],
  ["words150", "💯", "Centurion", "Apprendre 150 cartes"],
  ["perfect", "🎯", "Sans faute", "Une leçon à 100 %"],
  ["combo10", "⚡", "Combo ×10", "10 bonnes réponses de suite"],
  ["level", "🏆", "Niveau bouclé", "Voir toutes les cartes d'un niveau"],
];

/* ---------- Cartes ---------- */
const CARDS = [], BY_LEVEL = {}, BY_ID = {};
DATA.forEach((lv) => {
  BY_LEVEL[lv.level] = [];
  lv.themes.forEach((th, ti) => th.cards.forEach((c) => {
    const card = { id: lv.level + ":" + c[0], th: c[0], ro: c[1], t: c[2], fr: c[3], note: c[4] || "", level: lv.level, theme: ti };
    if (card.ro.split(/[- ]/).length !== card.t.length) console.warn("Tons ≠ syllabes :", card.th);
    CARDS.push(card); BY_LEVEL[lv.level].push(card); BY_ID[card.id] = card;
  }));
});

/* ---------- État ---------- */
const KEY = "thaiExpress.v1";
const today = () => new Date().toLocaleDateString("sv");
const yesterday = () => new Date(Date.now() - DAY).toLocaleDateString("sv");
let S = load();
function fresh() {
  return { name: "", level: "A1", xp: 0, streak: 0, lastDay: null, dayXP: 0, dayDate: today(), goal: 50,
    cards: {}, badges: [], lessons: 0, bestCombo: 0, onboarded: false };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return Object.assign(fresh(), s); } catch (e) {}
  return fresh();
}
function localSave() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
function save() { S.updatedAt = Date.now(); localSave(); scheduleCloud(); }

/* ---------- Synchronisation entre appareils (claude.ai) ----------
   Sur claude.ai, la progression est aussi enregistrée dans l'espace privé de l'utilisateur
   (data/users/<id>/progress) : on retrouve ses cartes sur le téléphone et l'ordinateur.
   Ailleurs (fichier local, autre hébergeur), seule la sauvegarde du navigateur est utilisée. */
const Cloud = { ref: null, on: false, timer: null, busy: false, again: false };
async function initCloud() {
  if (!window.claude || typeof window.claude.use !== "function") return;
  try {
    const [db, user] = await Promise.all([window.claude.use("db"), window.claude.use("user")]);
    if (!db || !user) return;
    const id = await user.id();
    if (!id) return;
    const ref = db.doc("data/users/" + id + "/progress");
    const snap = await ref.get();
    let remote = null;
    if (snap.exists) { try { remote = JSON.parse(snap.data().json); } catch (e) {} }
    Cloud.ref = ref; Cloud.on = true; // on n'écrit qu'après avoir lu la version distante
    if (remote && remote.onboarded && (!S.onboarded || (remote.updatedAt || 0) > (S.updatedAt || 0))) {
      S = Object.assign(fresh(), remote); localSave(); onRemoteLoaded();
    } else if (S.name) { scheduleCloud(0); }
    refreshSyncLabel();
  } catch (e) { Cloud.ref = null; Cloud.on = false; }
}
function scheduleCloud(delay = 1500) {
  if (!Cloud.ref) return;
  clearTimeout(Cloud.timer);
  Cloud.timer = setTimeout(pushCloud, delay);
}
async function pushCloud() {
  if (!Cloud.ref) return;
  if (Cloud.busy) { Cloud.again = true; return; }
  Cloud.busy = true;
  try { await Cloud.ref.set({ json: JSON.stringify(S), updatedAt: S.updatedAt || Date.now() }); Cloud.on = true; }
  catch (e) { if (e && (e.code === "invalid_argument" || e.code === "not_granted")) { Cloud.ref = null; Cloud.on = false; } }
  Cloud.busy = false; refreshSyncLabel();
  if (Cloud.again) { Cloud.again = false; pushCloud(); }
}
function refreshSyncLabel() {
  const el = document.getElementById("sync");
  if (el) el.textContent = Cloud.on ? "☁️ Progression synchronisée sur tous tes appareils" : "📱 Progression enregistrée sur cet appareil";
}
let inLesson = false;
function onRemoteLoaded() {
  if (inLesson) return; // ne jamais interrompre une leçon en cours
  if (!S.name) screenWelcome(); else if (!S.onboarded) screenExperience(); else screenHome();
}
function rollDay() {
  if (S.dayDate !== today()) { S.dayDate = today(); S.dayXP = 0; }
  if (S.lastDay && S.lastDay !== today() && S.lastDay !== yesterday()) S.streak = 0;
}

/* ---------- Répétition espacée ---------- */
function rate(id, q) { // q : 0 encore, 1 difficile, 2 bien, 3 facile
  const now = Date.now();
  const c = S.cards[id] || { i: 0, e: 2.5, d: 0, r: 0, lapses: 0, seen: now };
  if (q === 0) {
    c.r = 0; c.i = 0; c.e = Math.max(1.3, c.e - 0.2); c.lapses++; c.d = now + 10 * 60000;
  } else {
    if (c.r === 0) c.i = [0, 0.5, 1, 3][q];
    else if (c.r === 1) c.i = [0, 2, 3, 6][q];
    else c.i = Math.round(c.i * [0, 1.2, c.e, c.e * 1.3][q] * 10) / 10;
    c.e = Math.min(3, Math.max(1.3, c.e + [0, -0.15, 0, 0.15][q]));
    c.r++; c.d = now + c.i * DAY;
  }
  S.cards[id] = c;
}
const learned = (lv) => (lv ? BY_LEVEL[lv] : CARDS).filter((c) => S.cards[c.id]).length;
const mastered = (lv) => (lv ? BY_LEVEL[lv] : CARDS).filter((c) => S.cards[c.id] && S.cards[c.id].i >= 21).length;
const dueCards = () => CARDS.filter((c) => S.cards[c.id] && S.cards[c.id].d <= Date.now()).sort((a, b) => S.cards[a.id].d - S.cards[b.id].d);
const newCards = (lv) => BY_LEVEL[lv].filter((c) => !S.cards[c.id]);

/* ---------- Utilitaires ---------- */
const $ = (s) => document.querySelector(s);
const app = $("#app");
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rank = (xp = S.xp) => { let r = RANKS[0], next = null; RANKS.forEach((x, i) => { if (xp >= x[0]) { r = x; next = RANKS[i + 1] || null; } }); return { r, next }; };

function romanHTML(c) {
  let i = 0;
  return c.ro.split(/([- ])/).map((p) => {
    if (p === "-") return '<span class="sep">·</span>';
    if (p === " ") return "&nbsp; ";
    const t = c.t[i++] || "M";
    return `<span class="syl t${t}" data-m="${TONES[t].m}" title="Ton ${TONES[t].n}">${p}</span>`;
  }).join("");
}
const legendHTML = () => `<div class="legend">${Object.entries(TONES).map(([k, v]) => `<span class="t${k}">${v.m} ${v.n}</span>`).join("")}</div>`;

/* ---------- Audio (synthèse vocale thaïe) ---------- */
let thaiVoice = null;
function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  const vs = speechSynthesis.getVoices();
  thaiVoice = vs.find((v) => /^th/i.test(v.lang)) || null;
}
if ("speechSynthesis" in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(text, slow) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/ๆ/g, ""));
  u.lang = "th-TH"; if (thaiVoice) u.voice = thaiVoice;
  u.rate = slow ? 0.5 : 0.85;
  speechSynthesis.speak(u);
}
const hasAudio = () => "speechSynthesis" in window && !!thaiVoice;

/* ---------- Effets ---------- */
function floatXP(n) {
  const d = document.createElement("div"); d.className = "xpfloat"; d.textContent = "+" + n + " XP";
  document.body.appendChild(d); setTimeout(() => d.remove(), 1000);
}
function confetti() {
  const cv = $("#confetti"), ctx = cv.getContext("2d");
  cv.width = innerWidth; cv.height = innerHeight;
  const cols = ["#7b2cbf", "#f4a300", "#2bb673", "#e5484d", "#2563eb", "#ffc94a"];
  const P = Array.from({ length: 140 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.5,
    vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, s: 5 + Math.random() * 6, r: Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)] }));
  let t = 0;
  (function f() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    P.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.r += 0.1; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6); ctx.restore(); });
    if (++t < 200) requestAnimationFrame(f); else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}
function modal(html) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal pop" role="dialog">${html}<button class="btn mt" data-close>Compris !</button></div>`;
  bg.addEventListener("click", (e) => { if (e.target === bg || e.target.hasAttribute("data-close")) bg.remove(); });
  document.body.appendChild(bg);
}
// Confirmation dans la page (les boîtes confirm() du navigateur sont bloquées sur claude.ai)
function ask(text, okLabel, onOk, danger) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal pop" role="alertdialog"><p style="font-weight:700;font-size:17px">${esc(text)}</p>
    <div class="row mt"><button class="btn ghost" data-no>Annuler</button><button class="btn ${danger ? "bad" : ""}" data-yes>${esc(okLabel)}</button></div></div>`;
  bg.addEventListener("click", (e) => {
    if (e.target === bg || e.target.hasAttribute("data-no")) bg.remove();
    else if (e.target.hasAttribute("data-yes")) { bg.remove(); onOk(); }
  });
  document.body.appendChild(bg);
}

/* =========================================================
   ÉCRANS
   ========================================================= */

/* ---------- 1. Bienvenue : prénom ---------- */
function screenWelcome() {
  app.innerHTML = `
    <div class="grow center">
      <div class="hero-emoji">🐘</div>
      <h1>Thaï Express</h1>
      <p class="muted">Parle thaï en quelques mois, 15 minutes par jour.</p>
      <div class="panel mt2" style="text-align:left">
        <h3>Comment t'appelles-tu ?</h3>
        <input class="text mt" id="name" maxlength="24" placeholder="Ton prénom" autocomplete="given-name">
      </div>
    </div>
    <button class="btn mt" id="go" disabled>Continuer</button>`;
  const inp = $("#name"), go = $("#go");
  inp.focus();
  inp.oninput = () => (go.disabled = !inp.value.trim());
  inp.onkeydown = (e) => { if (e.key === "Enter" && inp.value.trim()) go.click(); };
  go.onclick = () => { S.name = inp.value.trim(); save(); screenExperience(); };
}

/* ---------- 2. Expérience ---------- */
function screenExperience() {
  app.innerHTML = `
    <div class="grow center">
      <div class="hero-emoji">🙏</div>
      <h1 class="thai">สวัสดี ${esc(S.name)} !</h1>
      <p class="muted">« Sawatdi » = bonjour. Faisons connaissance avec ton niveau.</p>
      <div class="panel mt2" style="text-align:left">
        <h3>As-tu déjà étudié le thaï ?</h3>
        <button class="btn ghost mt" id="never">🌱 Non, je débute totalement</button>
        <button class="btn mt" id="test">⏱️ Oui — test de niveau (3 minutes)</button>
      </div>
    </div>`;
  $("#never").onclick = () => { S.level = "A1"; S.onboarded = true; save(); screenHome(); modalMethod(); };
  $("#test").onclick = screenPlacementIntro;
}

/* ---------- 3. Test de niveau (3 minutes, adaptatif) ---------- */
function screenPlacementIntro() {
  app.innerHTML = `
    <div class="grow center">
      <div class="hero-emoji">⏱️</div>
      <h2>Test de niveau</h2>
      <p class="muted">Tu as <b>3 minutes</b>. Les questions deviennent plus difficiles à chaque palier
      (A1 → A2 → B1 → B2 → C1). Si tu ne sais pas, clique sur « Je ne sais pas » : aucune pénalité, c'est juste pour bien te placer.</p>
    </div>
    <button class="btn gold" id="start">C'est parti !</button>
    <button class="link mt" id="back">Retour</button>`;
  $("#start").onclick = runPlacement;
  $("#back").onclick = screenExperience;
}

function runPlacement() {
  const PER = 4, PASS = 3, TIME = 180;
  let li = 0, qi = 0, good = 0, passed = 0, timeLeft = TIME, done = false;
  inLesson = true;
  let set = shuffle(BY_LEVEL[LEVELS[0]]).slice(0, PER);
  const timer = setInterval(() => { timeLeft--; const el = $("#timer"); if (el) el.textContent = fmt(timeLeft); if (timeLeft <= 0) finish(); }, 1000);
  const fmt = (s) => Math.floor(s / 60) + ":" + String(Math.max(0, s % 60)).padStart(2, "0");

  function finish() {
    if (done) return; done = true; clearInterval(timer); inLesson = false;
    const lvl = LEVELS[Math.min(passed, LEVELS.length - 1)];
    S.level = lvl; S.onboarded = true; save();
    app.innerHTML = `
      <div class="grow center">
        <div class="hero-emoji">🎉</div>
        <h2>Ton niveau : ${lvl}</h2>
        <p class="muted">${passed === 0 ? "Parfait pour démarrer sur de bonnes bases ! On commence par l'essentiel."
          : `Tu as validé ${passed} palier${passed > 1 ? "s" : ""}. On te place en <b>${lvl}</b> — tu pourras toujours revenir aux niveaux précédents.`}</p>
        <div class="row center mt2" style="justify-content:center;gap:6px">
          ${LEVELS.map((l, i) => `<span class="chip ${l === lvl ? "on" : ""} ${i > passed ? "locked" : ""}">${i < passed ? "✓ " : ""}${l}</span>`).join("")}
        </div>
      </div>
      <button class="btn gold" id="go">Commencer à apprendre</button>`;
    confetti();
    $("#go").onclick = () => { screenHome(); modalMethod(); };
  }

  function next() {
    if (done) return;
    if (qi >= PER) {
      if (good >= PASS) { passed++; li++; }
      else return finish();
      if (li >= LEVELS.length) return finish();
      qi = 0; good = 0; set = shuffle(BY_LEVEL[LEVELS[li]]).slice(0, PER);
    }
    const card = set[qi];
    const pool = shuffle(BY_LEVEL[LEVELS[li]].filter((c) => c.id !== card.id)).slice(0, 3);
    const opts = shuffle([card, ...pool]);
    app.innerHTML = `
      <div class="lesson-top">
        <span class="chip on">${LEVELS[li]}</span>
        <div class="bar purple"><i style="width:${(timeLeft / TIME) * 100}%" id="tbar"></i></div>
        <span class="timer" id="timer">${fmt(timeLeft)}</span>
      </div>
      <div class="prompt-label">Que signifie ce mot ?</div>
      <div class="flash pop">
        <div class="big-thai thai ${card.th.length > 10 ? "md" : ""}">${card.th}</div>
        <div class="roman">${romanHTML(card)}</div>
      </div>
      <div class="options">
        ${opts.map((o, i) => `<button class="opt" data-id="${o.id}"><span class="k">${i + 1}</span>${esc(o.fr)}</button>`).join("")}
        <button class="opt" data-id="?" style="justify-content:center;color:var(--muted)">🤷 Je ne sais pas</button>
      </div>`;
    const tbar = $("#tbar");
    const tick = setInterval(() => { if (!tbar.isConnected) return clearInterval(tick); tbar.style.width = (timeLeft / TIME) * 100 + "%"; }, 1000);
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.id === card.id;
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.id === card.id) x.classList.add("correct"); });
      if (!ok && b.dataset.id !== "?") b.classList.add("wrong");
      if (ok) good++;
      qi++;
      // Arrêt anticipé : palier impossible à valider
      if (qi - good > PER - PASS) qi = PER;
      setTimeout(next, ok ? 450 : 900);
    });
  }
  next();
}

/* ---------- 4. Accueil ---------- */
function screenHome() {
  rollDay(); save();
  const lv = S.level, total = BY_LEVEL[lv].length, l = learned(lv), m = mastered(lv);
  const due = dueCards().length, nw = Math.min(NEW_PER_LESSON, newCards(lv).length);
  const { r, next } = rank();
  const goalPct = Math.min(100, Math.round((S.dayXP / S.goal) * 100));
  const lvData = DATA.find((d) => d.level === lv);

  app.innerHTML = `
    <div class="topbar">
      <span class="stat" title="Série de jours">🔥 ${S.streak}</span>
      <span class="stat" title="XP total">⭐ ${S.xp}</span>
      <span class="stat" title="Rang">${r[2]} ${r[1]}</span>
      <button class="link" id="settings" style="font-size:22px;padding:0">⚙️</button>
    </div>

    <div class="panel row" style="gap:16px">
      <div class="ring" style="--p:${goalPct}"><div>${S.dayXP}<br><small class="muted">/${S.goal}</small></div></div>
      <div class="grow">
        <h2 class="thai" style="margin:0">สวัสดี ${esc(S.name)} !</h2>
        <p class="muted" style="margin:2px 0 0">${goalPct >= 100 ? "Objectif du jour atteint ! 🎉" : "Objectif du jour : " + S.goal + " XP"}</p>
        ${next ? `<div class="bar purple mt" style="height:8px"><i style="width:${((S.xp - r[0]) / (next[0] - r[0])) * 100}%"></i></div>
        <small class="muted">${next[0] - S.xp} XP avant ${next[2]} ${next[1]}</small>` : ""}
      </div>
    </div>

    <div class="row wrap mt" id="levels">
      ${LEVELS.map((x) => `<button class="chip ${x === lv ? "on" : ""}" data-lv="${x}">${x}</button>`).join("")}
      <button class="link" id="method" style="margin-left:auto">📖 Méthode</button>
    </div>

    <div class="panel mt">
      <div class="row between"><h3 style="margin:0">${lv} · ${lvData.title}</h3><span class="muted" style="font-weight:800">${l}/${total}</span></div>
      <div class="bar mt" style="height:10px"><i style="width:${(l / total) * 100}%"></i></div>
      <small class="muted">${m} carte${m > 1 ? "s" : ""} maîtrisée${m > 1 ? "s" : ""} (intervalle ≥ 3 semaines)</small>
      <button class="btn gold mt" id="lesson" ${due + nw === 0 ? "disabled" : ""}>
        ${due + nw === 0 ? "✅ Tout est à jour — reviens demain !" : `▶ Leçon du jour · ${nw} nouvelle${nw > 1 ? "s" : ""}${due ? ` · ${Math.min(due, MAX_REVIEWS)} à réviser` : ""}`}
      </button>
      ${due > 0 ? `<button class="btn ghost mt" id="review">🔁 Révision seule (${Math.min(due, MAX_REVIEWS)})</button>` : ""}
    </div>

    <div class="panel mt">
      <h3>Thèmes (${lvData.themes.length})</h3>
      ${lvData.themes.map((th, ti) => {
        const cs = BY_LEVEL[lv].filter((c) => c.theme === ti), k = cs.filter((c) => S.cards[c.id]).length;
        return `<div class="theme" ${ti >= 5 && !showAllThemes ? "hidden" : ""}><div class="em">${th.emoji}</div><div class="grow">
          <div class="row between"><b>${th.name}</b><small class="muted">${k}/${cs.length}</small></div>
          <div class="bar mt" style="height:8px;margin-top:6px"><i style="width:${(k / cs.length) * 100}%"></i></div></div></div>`;
      }).join("")}
      ${lvData.themes.length > 5 ? `<button class="btn ghost themes-more" id="more">${showAllThemes ? "Réduire" : `Voir les ${lvData.themes.length} thèmes`}</button>` : ""}
    </div>

    <div class="panel mt">
      <h3>Badges</h3>
      <div class="badges mt">
        ${BADGES.map(([id, e, n, d]) => `<div class="badge ${S.badges.includes(id) ? "on" : ""}" title="${d}"><div class="b">${e}</div>${n}</div>`).join("")}
      </div>
    </div>
    ${hasAudio() ? "" : `<p class="muted center mt" style="font-size:13px">🔇 Aucune voix thaïe détectée sur cet appareil : l'audio est désactivé.<br>
      iPhone / Mac : Réglages › Accessibilité › Contenu énoncé › Voix › Thaï.<br>Android : Paramètres › Synthèse vocale › installer le thaï.</p>`}
    ${canInstall() ? `<button class="btn ghost mt" id="install">📲 Installer l'application</button>` : ""}
    <div class="sync" id="sync"></div>
  `;
  refreshSyncLabel();
  if ($("#install")) $("#install").onclick = doInstall;
  if ($("#more")) $("#more").onclick = () => { showAllThemes = !showAllThemes; screenHome(); };
  app.querySelectorAll("[data-lv]").forEach((b) => b.onclick = () => { S.level = b.dataset.lv; save(); screenHome(); });
  $("#lesson").onclick = () => startLesson(false);
  if ($("#review")) $("#review").onclick = () => startLesson(true);
  $("#method").onclick = modalMethod;
  $("#settings").onclick = screenSettings;
}

function modalMethod() {
  modal(`
    <h2>📖 La méthode Thaï Express</h2>
    <p class="muted">Combinaison des techniques les plus efficaces selon la recherche en apprentissage des langues :</p>
    <ol class="method">
      <li><b>Répétition espacée</b> — chaque carte revient juste avant que tu l'oublies (1 j, 3 j, 1 sem., 3 sem.…). Tu retiens 3 à 4× plus avec moins d'effort.</li>
      <li><b>Rappel actif</b> — tu cherches la réponse <i>avant</i> de la voir. C'est l'effort de mémoire qui ancre le mot.</li>
      <li><b>Les mots les plus fréquents d'abord</b> — environ 1 000 mots couvrent 80 % des conversations du quotidien.</li>
      <li><b>Des phrases toutes faites</b> — tu apprends des blocs réutilisables plutôt que des règles de grammaire.</li>
      <li><b>Les tons en couleur</b> — en thaï, le ton change le sens (ใกล้ « près » / ไกล « loin »). Chaque ton a sa couleur et sa flèche.</li>
      <li><b>Exercices mélangés + écoute</b> — reconnaître, retrouver, écouter : ton cerveau apprend sous plusieurs angles.</li>
      <li><b>15 minutes chaque jour</b> — la régularité bat la durée. Garde ta série 🔥 !</li>
    </ol>
    <h3 class="mt">Les 5 tons</h3>
    ${legendHTML()}
    <p class="muted mt" style="font-size:13px">Romanisation : système officiel international (RTGS). Les tons sont indiqués par la couleur et la flèche au-dessus de chaque syllabe.</p>
  `);
}

/* ---------- 5. Leçon ---------- */
function startLesson(reviewOnly) {
  rollDay();
  const due = dueCards().slice(0, MAX_REVIEWS);
  const nCount = reviewOnly ? 0 : (due.length >= 15 ? 4 : NEW_PER_LESSON);
  const nw = reviewOnly ? [] : newCards(S.level).slice(0, nCount);
  const types = ["th2fr", "fr2th", "flip"]; if (hasAudio()) types.push("listen");

  // File : les nouvelles cartes sont présentées puis testées plus loin ; les révisions sont intercalées
  let q = [];
  const reviews = shuffle(due).map((c) => ({ c, type: types[Math.floor(Math.random() * types.length)] }));
  nw.forEach((c, i) => {
    q.push({ c, type: "intro" });
    if (reviews.length) q.push(reviews.shift());
    if (i % 2 === 1) { q.push({ c: nw[i - 1], type: "th2fr" }); q.push({ c, type: "fr2th" }); }
  });
  if (nw.length % 2 === 1) q.push({ c: nw[nw.length - 1], type: "th2fr" });
  q = q.concat(reviews);
  if (!q.length) return screenHome();

  inLesson = true;
  const L = { q, pos: 0, total: q.length, xp: 0, combo: 0, maxCombo: 0, correct: 0, graded: 0, rated: new Set(), newIds: nw.map((c) => c.id) };
  renderStep(L);
}

function distractors(card, n = 3) {
  const same = BY_LEVEL[card.level].filter((c) => c.id !== card.id && c.fr !== card.fr);
  const sameTheme = shuffle(same.filter((c) => c.theme === card.theme));
  const rest = shuffle(same.filter((c) => c.theme !== card.theme));
  return sameTheme.slice(0, 2).concat(rest).slice(0, n);
}

function lessonTop(L) {
  return `<div class="lesson-top">
    <button class="close" id="quit" title="Quitter">✕</button>
    <div class="bar"><i style="width:${(L.pos / L.total) * 100}%"></i></div>
    <span class="combo">${L.combo >= 2 ? "⚡×" + L.combo : ""}</span>
  </div>`;
}
const audioBtns = (c) => hasAudio() ? `<div class="audio"><button class="icon-btn" data-say>🔊</button><button class="icon-btn" data-slow title="Lentement">🐢</button></div>` : "";

function renderStep(L) {
  if (L.pos >= L.q.length) return finishLesson(L);
  const step = L.q[L.pos], c = step.c;
  const top = lessonTop(L);

  if (step.type === "intro") {
    app.innerHTML = top + `
      <div class="prompt-label">✨ Nouveau mot</div>
      <div class="flash pop">
        ${audioBtns(c)}
        <div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div>
        <div class="roman">${romanHTML(c)}</div>
        <div class="fr-big mt">${esc(c.fr)}</div>
        ${c.note ? `<div class="note">💡 ${esc(c.note)}</div>` : ""}
      </div>
      ${legendHTML()}
      <div class="grow"></div>
      <button class="btn mt" id="next">Je retiens ✓</button>`;
    bindAudio(c); setTimeout(() => speak(c.th), 300);
    $("#next").onclick = () => { addXP(L, 2); L.pos++; renderStep(L); };
  }

  else if (step.type === "flip") {
    app.innerHTML = top + `
      <div class="prompt-label">🧠 Te souviens-tu du sens ?</div>
      <div class="flash pop">
        ${audioBtns(c)}
        <div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div>
        <div class="roman">${romanHTML(c)}</div>
        <div id="back" style="display:none"><div class="fr-big mt">${esc(c.fr)}</div>${c.note ? `<div class="note">💡 ${esc(c.note)}</div>` : ""}</div>
      </div>
      <div class="grow"></div>
      <div id="actions" class="mt"><button class="btn" id="show">Afficher la réponse</button></div>`;
    bindAudio(c);
    $("#show").onclick = () => {
      $("#back").style.display = "block"; speak(c.th);
      $("#actions").innerHTML = `<div class="rate">
        <button class="btn bad" data-q="0">Encore<small>oublié</small></button>
        <button class="btn ghost" data-q="1">Difficile<small>de justesse</small></button>
        <button class="btn ok" data-q="2">Bien<small>retrouvé</small></button>
        <button class="btn" data-q="3">Facile<small>immédiat</small></button></div>`;
      app.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => {
        const qv = +b.dataset.q;
        grade(L, step, qv > 0, qv);
        L.pos++; renderStep(L);
      });
    };
  }

  else { // QCM : th2fr, fr2th, listen
    const opts = shuffle([c, ...distractors(c)]);
    const isFr2Th = step.type === "fr2th", isListen = step.type === "listen";
    let prompt;
    if (isFr2Th) prompt = `<div class="prompt-label">🔎 Comment dit-on en thaï ?</div>
      <div class="flash pop"><div class="fr-big">${esc(c.fr)}</div></div>`;
    else if (isListen) prompt = `<div class="prompt-label">👂 Écoute et choisis le sens</div>
      <div class="pop"><button class="big-audio" data-say>🔊</button><div class="center"><button class="link" data-slow>🐢 Plus lentement</button></div></div>`;
    else prompt = `<div class="prompt-label">🔎 Que signifie ce mot ?</div>
      <div class="flash pop">${audioBtns(c)}<div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div><div class="roman">${romanHTML(c)}</div></div>`;

    app.innerHTML = top + prompt + `
      <div class="options">
        ${opts.map((o, i) => isFr2Th
          ? `<button class="opt thaiopt" data-id="${o.id}"><span class="t1 thai">${o.th}</span><span class="t2">${o.ro.replace(/-/g, "")}</span></button>`
          : `<button class="opt" data-id="${o.id}"><span class="k">${i + 1}</span>${esc(o.fr)}</button>`).join("")}
      </div>
      <div class="grow"></div>
      <div style="height:150px"></div>`;
    bindAudio(c);
    if (isListen) setTimeout(() => speak(c.th), 300);
    const t0 = Date.now();
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.id === c.id;
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.id === c.id) x.classList.add("correct"); });
      if (!ok) { b.classList.add("wrong"); b.classList.add("shake"); }
      if (!isListen || !ok) speak(c.th);
      const fast = Date.now() - t0 < 4000;
      grade(L, step, ok, ok ? (fast ? 3 : 2) : 0);
      showFeedback(L, ok, c);
    });
  }

  const quit = $("#quit");
  if (quit) quit.onclick = () => ask("Quitter la leçon ? Ta progression sur les cartes déjà vues est conservée.", "Quitter", () => { inLesson = false; save(); screenHome(); });
}

function bindAudio(c) {
  app.querySelectorAll("[data-say]").forEach((b) => b.onclick = () => speak(c.th));
  app.querySelectorAll("[data-slow]").forEach((b) => b.onclick = () => speak(c.th, true));
}

function grade(L, step, ok, q) {
  const c = step.c;
  L.graded++;
  if (ok) {
    L.correct++; L.combo++; L.maxCombo = Math.max(L.maxCombo, L.combo);
    addXP(L, 10 + Math.min(L.combo, 10));
  } else {
    L.combo = 0;
    // la carte revient un peu plus tard dans la leçon
    L.q.splice(Math.min(L.q.length, L.pos + 3), 0, { c, type: "th2fr", retry: true }); L.total++;
  }
  // Une seule notation SRS par carte et par leçon (la première tentative compte)
  if (!L.rated.has(c.id) && !step.retry) { L.rated.add(c.id); rate(c.id, q); }
  else if (!S.cards[c.id]) rate(c.id, q);
  save();
}

function addXP(L, n) {
  L.xp += n; S.xp += n; S.dayXP += n;
  if (n >= 10) floatXP(n);
}

function showFeedback(L, ok, c) {
  const f = document.createElement("div");
  const cheers = ["Excellent !", "Bravo !", "Parfait !", "เก่งมาก ! (Très fort !)", "Super !"];
  f.className = "feedback " + (ok ? "ok" : "bad");
  f.innerHTML = `<div class="inner">
    <h3>${ok ? "✅ " + cheers[Math.floor(Math.random() * cheers.length)] : "❌ Pas tout à fait"}</h3>
    <p style="margin:4px 0 12px"><span class="thai" style="font-size:20px;font-weight:700">${c.th}</span> · ${romanHTML(c).replace(/syl/g, "syl-i")} = <b>${esc(c.fr)}</b></p>
    <button class="btn ${ok ? "ok" : "bad"}" id="cont">Continuer</button></div>`;
  document.body.appendChild(f);
  requestAnimationFrame(() => f.classList.add("show"));
  const go = () => { document.removeEventListener("keydown", key); f.remove(); L.pos++; renderStep(L); };
  const key = (e) => { if (e.key === "Enter") go(); };
  document.addEventListener("keydown", key);
  f.querySelector("#cont").onclick = go;
}

function finishLesson(L) {
  inLesson = false;
  const acc = L.graded ? Math.round((L.correct / L.graded) * 100) : 100;
  let bonus = 20; if (acc === 100 && L.graded >= 5) bonus += 30;
  S.xp += bonus; S.dayXP += bonus; L.xp += bonus;
  // Série
  if (S.lastDay !== today()) { S.streak = S.lastDay === yesterday() ? S.streak + 1 : 1; S.lastDay = today(); }
  S.lessons++; S.bestCombo = Math.max(S.bestCombo, L.maxCombo);
  // Badges
  const got = [];
  const give = (id, cond) => { if (cond && !S.badges.includes(id)) { S.badges.push(id); got.push(id); } };
  give("first", true);
  give("streak3", S.streak >= 3); give("streak7", S.streak >= 7);
  give("words50", learned() >= 50); give("words150", learned() >= 150);
  give("perfect", acc === 100 && L.graded >= 5);
  give("combo10", L.maxCombo >= 10);
  give("level", LEVELS.some((lv) => learned(lv) === BY_LEVEL[lv].length));
  save();

  app.innerHTML = `
    <div class="grow center">
      <div class="hero-emoji">${acc >= 90 ? "🏆" : acc >= 70 ? "🎉" : "💪"}</div>
      <h1>Leçon terminée !</h1>
      <p class="muted">${acc >= 90 ? "Impressionnant, " : acc >= 70 ? "Beau travail, " : "Chaque erreur te fait progresser, "}${esc(S.name)} !</p>
      <div class="summary-grid mt2">
        <div class="panel"><b>+${L.xp}</b><small class="muted">XP</small></div>
        <div class="panel"><b>${acc}%</b><small class="muted">précision</small></div>
        <div class="panel"><b>🔥 ${S.streak}</b><small class="muted">jour${S.streak > 1 ? "s" : ""}</small></div>
      </div>
      ${L.newIds.length ? `<div class="panel mt" style="text-align:left"><h3>Nouveaux mots (${L.newIds.length})</h3>
        ${L.newIds.map((id) => BY_ID[id]).map((c) => `<div class="wordrow"><span class="thai" style="font-size:20px;font-weight:700">${c.th}</span><span class="muted" style="text-align:right">${esc(c.fr)}</span></div>`).join("")}</div>` : ""}
      ${got.length ? `<div class="panel mt"><h3>🏅 Nouveau${got.length > 1 ? "x" : ""} badge${got.length > 1 ? "s" : ""} !</h3>
        <div class="badges mt">${got.map((id) => BADGES.find((b) => b[0] === id)).map(([id, e, n]) => `<div class="badge on pop"><div class="b">${e}</div>${n}</div>`).join("")}</div></div>` : ""}
    </div>
    <button class="btn gold mt" id="home">Continuer</button>`;
  confetti();
  $("#home").onclick = screenHome;
}

/* ---------- 6. Réglages ---------- */
function screenSettings() {
  app.innerHTML = `
    <div class="topbar"><button class="link" id="back">← Retour</button><h3 style="margin:0">Réglages</h3><span></span></div>
    <div class="panel">
      <h3>Prénom</h3>
      <input class="text mt" id="name" value="${esc(S.name)}" maxlength="24">
    </div>
    <div class="panel mt">
      <h3>Objectif quotidien</h3>
      <div class="row wrap mt">
        ${[[30, "Détente"], [50, "Normal"], [100, "Sérieux"], [200, "Intensif"]].map(([g, n]) => `<button class="chip ${S.goal === g ? "on" : ""}" data-goal="${g}">${n} · ${g} XP</button>`).join("")}
      </div>
    </div>
    <div class="panel mt">
      <h3>Statistiques</h3>
      <p class="muted" style="margin:0">Leçons : <b>${S.lessons}</b> · Cartes vues : <b>${learned()}</b>/${CARDS.length} · Maîtrisées : <b>${mastered()}</b> · Meilleur combo : <b>${S.bestCombo}</b></p>
    </div>
    <button class="btn ghost mt" id="retest">⏱️ Refaire le test de niveau</button>
    <button class="btn bad mt" id="reset">Réinitialiser toute la progression</button>`;
  $("#back").onclick = () => { const n = $("#name").value.trim(); if (n) S.name = n; save(); screenHome(); };
  app.querySelectorAll("[data-goal]").forEach((b) => b.onclick = () => { S.goal = +b.dataset.goal; save(); screenSettings(); });
  $("#retest").onclick = screenPlacementIntro;
  $("#reset").onclick = () => ask("Effacer toute ta progression ? Cette action est irréversible.", "Tout effacer", () => {
    try { localStorage.removeItem(KEY); } catch (e) {}
    S = fresh(); save(); screenWelcome();
  }, true);
}

/* ---------- Démarrage ---------- */
/* ---------- Installation (application web / PWA) ---------- */
let installEvt = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canInstall = () => !isStandalone() && !window.claude && location.protocol === "https:" && (installEvt || isIOS());
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (!inLesson && $("#lesson")) screenHome(); });
addEventListener("appinstalled", () => { installEvt = null; if (!inLesson && $("#lesson")) screenHome(); });
async function doInstall() {
  if (installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (e) {} installEvt = null; screenHome(); return; }
  modal(`<h2>📲 Installer sur iPhone / iPad</h2>
    <ol class="method">
      <li>Ouvre cette page dans <b>Safari</b>.</li>
      <li>Touche le bouton <b>Partager</b> (le carré avec une flèche vers le haut).</li>
      <li>Choisis <b>« Sur l'écran d'accueil »</b>, puis <b>Ajouter</b>.</li>
    </ol>
    <p class="muted">L'icône Thaï Express apparaît sur ton écran d'accueil et l'app fonctionne même sans internet.</p>`);
}

let showAllThemes = false;
if (!S.name) screenWelcome();
else if (!S.onboarded) screenExperience();
else screenHome();
initCloud();
// Les voix arrivent parfois après le premier affichage : on rafraîchit l'accueil quand elles sont prêtes
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => { if (!inLesson && $("#lesson")) screenHome(); });
