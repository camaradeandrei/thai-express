/* Thaï Express — apprendre le thaï pour francophones
   Méthode : répétition espacée (SM-2 adapté) + rappel actif + vocabulaire par fréquence + écoute + tons en couleur
   + histoires (lecture en contexte) + quêtes du jour, coffres, gels de série, mini-jeux */

const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const TONES = {
  M: { n: "moyen", m: "→" }, L: { n: "bas", m: "↓" }, F: { n: "descendant", m: "↘" },
  H: { n: "haut", m: "↑" }, R: { n: "montant", m: "↗" },
};
const DAY = 86400000;
const NEW_PER_LESSON = 8;
const MAX_REVIEWS = 20;
const STORY_STEP = 15; // mots à apprendre dans le niveau pour débloquer l'histoire suivante
const MAX_FREEZES = 2;
const RANKS = [
  [0, "Touriste", "🧳"], [200, "Routard", "🎒"], [600, "Voyageur", "✈️"], [1500, "Expat", "🏡"],
  [3500, "Local", "🛺"], [7000, "Maître", "🐘"], [12000, "Légende", "👑"],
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
const STORY_LIST = typeof STORIES !== "undefined" ? STORIES : [];

/* ---------- État ---------- */
const KEY = "thaiExpress.v1";
const today = () => new Date().toLocaleDateString("sv");
const yesterday = () => new Date(Date.now() - DAY).toLocaleDateString("sv");
let S = load();
function fresh() {
  return { name: "", level: "A1", xp: 0, streak: 0, lastDay: null, dayXP: 0, dayDate: today(), goal: 50,
    cards: {}, badges: [], lessons: 0, bestCombo: 0, onboarded: false,
    freezes: 0, stories: {}, hist: {}, q: null, chests: 0, perfects: 0, best: { flash: 0, tones: 0 }, rankSeen: 0, methodSeen: false };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return upgrade(s); } catch (e) {}
  return fresh();
}
function upgrade(s) { // anciennes sauvegardes : on complète les champs manquants
  const o = Object.assign(fresh(), s);
  o.best = Object.assign({ flash: 0, tones: 0 }, s.best || {});
  if (s.rankSeen == null) o.rankSeen = rankIndex(o.xp);
  if (s.perfects == null && (s.badges || []).includes("perfect")) o.perfects = 1;
  return o;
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
      S = upgrade(remote); localSave(); onRemoteLoaded();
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
let tab = "learn";
function onRemoteLoaded() {
  if (inLesson) return; // ne jamais interrompre une leçon en cours
  if (!S.name) screenWelcome(); else if (!S.onboarded) screenExperience(); else go(tab);
}

/* ---------- Jour, série, gels ---------- */
let pendingToast = null;
function rollDay() {
  const t = today();
  if (S.dayDate !== t) { S.dayDate = t; S.dayXP = 0; }
  if (!S.q || S.q.date !== t) S.q = newQuests();
  if (S.lastDay && S.lastDay !== t && S.lastDay !== yesterday()) {
    const missed = Math.round((new Date(t) - new Date(S.lastDay)) / DAY) - 1;
    if (S.streak > 0 && missed > 0 && S.freezes >= missed) {
      S.freezes -= missed; S.lastDay = yesterday();
      pendingToast = `🧊 ${missed > 1 ? missed + " gels utilisés" : "Gel utilisé"} : ta série de ${S.streak} jours est sauvée !`;
    } else S.streak = 0;
  }
}
// Toute activité terminée (leçon, histoire, jeu) compte pour la série du jour
function markActive() {
  if (S.lastDay === today()) return false;
  S.streak = S.lastDay === yesterday() ? S.streak + 1 : 1;
  S.lastDay = today();
  if (S.streak % 7 === 0 && S.freezes < MAX_FREEZES) { S.freezes++; toast("🧊 +1 gel de série (récompense 7 jours)"); }
  return true;
}

/* ---------- XP, rangs, historique ---------- */
function rankIndex(xp = S.xp) { return RANKS.reduce((k, r, i) => (xp >= r[0] ? i : k), 0); }
const rank = (xp = S.xp) => { const i = rankIndex(xp); return { r: RANKS[i], next: RANKS[i + 1] || null }; };
function gainXP(n) {
  const before = S.dayXP;
  S.xp += n; S.dayXP += n;
  const t = today(); S.hist[t] = (S.hist[t] || 0) + n;
  const keys = Object.keys(S.hist).sort(); while (keys.length > 30) delete S.hist[keys.shift()];
  if (before < S.goal && S.dayXP >= S.goal) toast("🎯 Objectif du jour atteint !");
}
function checkRank() {
  const i = rankIndex();
  if (i > (S.rankSeen || 0)) {
    S.rankSeen = i; save();
    const [, n, e] = RANKS[i];
    setTimeout(() => { modal(`<div class="center"><div class="hero-emoji">${e}</div><h2>Nouveau rang : ${n} !</h2>
      <p class="muted">Tu as atteint ${RANKS[i][0]} XP. ${RANKS[i + 1] ? `Prochain rang : ${RANKS[i + 1][2]} ${RANKS[i + 1][1]} à ${RANKS[i + 1][0]} XP.` : "Tu es au sommet. ผู้เชี่ยวชาญ !"}</p></div>`); confetti(); }, 600);
  }
}

/* ---------- Quêtes du jour ---------- */
const QUESTS = {
  xp: { e: "⭐", t: () => `Gagner ${S.goal} XP`, n: () => S.goal },
  lesson: { e: "📘", t: () => "Terminer une leçon", n: () => 1 },
  combo: { e: "⚡", t: () => "Faire un combo ×5", n: () => 5 },
  listen: { e: "👂", t: () => "Réussir 5 exercices d'écoute", n: () => 5 },
  story: { e: "📖", t: () => "Lire une histoire", n: () => 1 },
  flash: { e: "🚀", t: () => "Jouer au Défi éclair", n: () => 1 },
  tones: { e: "🎵", t: () => "Jouer à la Chasse aux tons", n: () => 1 },
  perfect: { e: "🎯", t: () => "Une leçon sans faute", n: () => 1 },
  fresh: { e: "✨", t: () => "Découvrir 8 nouveaux mots", n: () => 8 },
};
function newQuests() {
  const pool = ["lesson", "combo", "story", "flash", "tones", "perfect", "fresh"];
  if (hasAudio()) pool.push("listen");
  // tirage déterministe selon la date : mêmes quêtes sur tous les appareils
  let seed = [...today()].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const picks = pool.map((id) => [rnd(), id]).sort((a, b) => a[0] - b[0]).slice(0, 2).map((x) => x[1]);
  return { date: today(), ids: ["xp", ...picks], p: {}, chest: false };
}
function bump(id, v = 1, asMax) {
  if (!S.q || S.q.date !== today()) S.q = newQuests();
  S.q.p[id] = asMax ? Math.max(S.q.p[id] || 0, v) : (S.q.p[id] || 0) + v;
}
const questVal = (id) => Math.min(QUESTS[id].n(), id === "xp" ? S.dayXP : (S.q.p[id] || 0));
const questDone = (id) => questVal(id) >= QUESTS[id].n();
const allQuestsDone = () => S.q && S.q.ids.every(questDone);

/* ---------- Badges ---------- */
const BADGES = [
  ["first", "🌱", "Premier pas", "Terminer une leçon", () => S.lessons >= 1],
  ["streak3", "🔥", "En feu", "3 jours d'affilée", () => S.streak >= 3],
  ["streak7", "📅", "Semaine parfaite", "7 jours d'affilée", () => S.streak >= 7],
  ["streak30", "🌕", "Un mois entier", "30 jours d'affilée", () => S.streak >= 30],
  ["words50", "🧠", "50 mots", "Apprendre 50 cartes", () => learned() >= 50],
  ["words150", "💯", "Centurion", "Apprendre 150 cartes", () => learned() >= 150],
  ["words300", "🎓", "Érudit", "Apprendre 300 cartes", () => learned() >= 300],
  ["level", "🏆", "Niveau bouclé", "Voir toutes les cartes d'un niveau", () => LEVELS.some((lv) => learned(lv) === BY_LEVEL[lv].length)],
  ["perfect", "🎯", "Sans faute", "Une leçon à 100 %", () => S.perfects >= 1],
  ["combo10", "⚡", "Combo ×10", "10 bonnes réponses de suite", () => S.bestCombo >= 10],
  ["story1", "📖", "Conteur", "Lire une histoire", () => Object.keys(S.stories).length >= 1],
  ["stars", "🌟", "Lecteur attentif", "3 étoiles sur 5 histoires", () => Object.values(S.stories).filter((v) => v === 3).length >= 5],
  ["storyall", "📚", "Bibliothèque", "Lire toutes les histoires", () => STORY_LIST.length > 0 && STORY_LIST.every((s) => S.stories[s.id] != null)],
  ["flash", "🚀", "Éclair", "20 points au Défi éclair", () => S.best.flash >= 20],
  ["tones", "🎵", "Oreille d'or", "9/10 à la Chasse aux tons", () => S.best.tones >= 9],
  ["chest5", "🎁", "Chasseur de trésors", "Ouvrir 5 coffres", () => S.chests >= 5],
];
function checkBadges() {
  const got = [];
  BADGES.forEach(([id, , , , cond]) => { if (!S.badges.includes(id) && cond()) { S.badges.push(id); got.push(id); } });
  return got;
}
const badgeHTML = (ids, fresh) => `<div class="badges mt ${fresh ? "fresh" : ""}">${ids.map((id) => BADGES.find((b) => b[0] === id)).map(([id, e, n, d]) =>
  `<div class="badge ${fresh || S.badges.includes(id) ? "on" : ""} ${fresh ? "pop" : ""}" title="${esc(d)}"><div class="b">${e}</div>${n}${fresh ? "" : `<small>${esc(d)}</small>`}</div>`).join("")}</div>`;
const newBadgesHTML = (got) => got.length ? `<div class="panel mt"><h3>🏅 Nouveau${got.length > 1 ? "x" : ""} badge${got.length > 1 ? "s" : ""} !</h3>${badgeHTML(got, true)}</div>` : "";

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
const plural = (n, w) => n + " " + w + (n > 1 ? "s" : "");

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
  // ๆ répète le mot qui précède : on le lit deux fois au lieu de l'ignorer
  const u = new SpeechSynthesisUtterance(text.replace(/(\S+?)\s*ๆ/g, "$1$1").replace(/ฯ/g, ""));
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
function toast(text) {
  const d = document.createElement("div"); d.className = "toast"; d.textContent = text;
  document.body.appendChild(d);
  requestAnimationFrame(() => d.classList.add("show"));
  setTimeout(() => { d.classList.remove("show"); setTimeout(() => d.remove(), 300); }, 2800);
}
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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
function modal(html, btn = "Compris !") {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal pop" role="dialog">${html}<button class="btn mt" data-close>${btn}</button></div>`;
  bg.addEventListener("click", (e) => { if (e.target === bg || e.target.hasAttribute("data-close")) bg.remove(); });
  document.body.appendChild(bg);
  return bg;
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

/* ---------- Mise en page : écran + barre d'onglets ---------- */
const TABS = [["learn", "🏠", "Apprendre"], ["stories", "📖", "Histoires"], ["games", "🎮", "Jeux"], ["profile", "👤", "Profil"]];
function page(html, withTab) {
  app.innerHTML = html + (withTab ? `<nav class="tabbar" aria-label="Navigation"><div class="tabs">${TABS.map(([id, e, n]) =>
    `<button class="tab ${id === withTab ? "on" : ""}" data-tab="${id}" ${id === withTab ? 'aria-current="page"' : ""}><span>${e}</span>${n}</button>`).join("")}</div></nav>` : "");
  document.body.classList.toggle("has-tabs", !!withTab);
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => go(b.dataset.tab));
  window.scrollTo(0, 0);
}
function go(t) {
  tab = t;
  ({ learn: screenHome, stories: screenStories, games: screenGames, profile: screenProfile }[t] || screenHome)();
}
// Pied d'écran commun aux fins d'activité
function afterActivity() { const got = checkBadges(); save(); return got; }

/* =========================================================
   ÉCRANS
   ========================================================= */

/* ---------- 1. Bienvenue : prénom ---------- */
function screenWelcome() {
  page(`
    <div class="grow center">
      <div class="hero-emoji">🐘</div>
      <h1>Thaï Express</h1>
      <p class="muted">Parle thaï en quelques mois, 15 minutes par jour.</p>
      <div class="panel mt2" style="text-align:left">
        <h3>Comment t'appelles-tu ?</h3>
        <input class="text mt" id="name" maxlength="24" placeholder="Ton prénom" autocomplete="given-name">
      </div>
    </div>
    <button class="btn mt" id="go" disabled>Continuer</button>`);
  const inp = $("#name"), btn = $("#go");
  inp.focus();
  inp.oninput = () => (btn.disabled = !inp.value.trim());
  inp.onkeydown = (e) => { if (e.key === "Enter" && inp.value.trim()) btn.click(); };
  btn.onclick = () => { S.name = inp.value.trim(); save(); screenExperience(); };
}

/* ---------- 2. Expérience ---------- */
function screenExperience() {
  page(`
    <div class="grow center">
      <div class="hero-emoji">🙏</div>
      <h1 class="thai">สวัสดี ${esc(S.name)} !</h1>
      <p class="muted">« Sawatdi » = bonjour. Faisons connaissance avec ton niveau.</p>
      <div class="panel mt2" style="text-align:left">
        <h3>As-tu déjà étudié le thaï ?</h3>
        <button class="btn ghost mt" id="never">🌱 Non, je débute totalement</button>
        <button class="btn mt" id="test">⏱️ Oui — test de niveau (3 minutes)</button>
      </div>
    </div>`);
  $("#never").onclick = () => { S.level = "A1"; S.onboarded = true; save(); firstHome(); };
  $("#test").onclick = () => screenPlacementIntro(screenExperience);
}
function firstHome() {
  go("learn");
  if (!S.methodSeen) { S.methodSeen = true; save(); modalMethod(); }
}

/* ---------- 3. Test de niveau (3 minutes, adaptatif) ---------- */
function screenPlacementIntro(back) {
  page(`
    <div class="grow center">
      <div class="hero-emoji">⏱️</div>
      <h2>Test de niveau</h2>
      <p class="muted">Tu as <b>3 minutes</b>. Les questions deviennent plus difficiles à chaque palier
      (A1 → A2 → B1 → B2 → C1). Si tu ne sais pas, touche « Je ne sais pas » : aucune pénalité, c'est juste pour bien te placer.</p>
    </div>
    <button class="btn gold" id="start">C'est parti !</button>
    <button class="link mt" id="back">Retour</button>`);
  $("#start").onclick = runPlacement;
  $("#back").onclick = back || screenExperience;
}

function runPlacement() {
  const PER = 4, PASS = 3, TIME = 180;
  let li = 0, qi = 0, good = 0, passed = 0, timeLeft = TIME, done = false;
  inLesson = true;
  let set = shuffle(BY_LEVEL[LEVELS[0]]).slice(0, PER);
  const fmt = (s) => Math.floor(s / 60) + ":" + String(Math.max(0, s % 60)).padStart(2, "0");
  const timer = setInterval(() => {
    timeLeft--;
    const el = $("#timer"); if (el) el.textContent = fmt(timeLeft);
    const bar = $("#tbar"); if (bar) bar.style.width = (timeLeft / TIME) * 100 + "%";
    if (timeLeft <= 0) finish();
  }, 1000);

  function finish() {
    if (done) return; done = true; clearInterval(timer); inLesson = false;
    const lvl = LEVELS[Math.min(passed, LEVELS.length - 1)];
    S.level = lvl; S.onboarded = true; save();
    page(`
      <div class="grow center">
        <div class="hero-emoji">🎉</div>
        <h2>Ton niveau : ${lvl}</h2>
        <p class="muted">${passed === 0 ? "Parfait pour démarrer sur de bonnes bases ! On commence par l'essentiel."
          : `Tu as validé ${plural(passed, "palier")}. On te place en <b>${lvl}</b> — tu pourras toujours revenir aux niveaux précédents.`}</p>
        <div class="row mt2" style="justify-content:center;gap:6px">
          ${LEVELS.map((l, i) => `<span class="chip ${l === lvl ? "on" : ""} ${i > passed ? "locked" : ""}">${i < passed ? "✓ " : ""}${l}</span>`).join("")}
        </div>
      </div>
      <button class="btn gold" id="go">Commencer à apprendre</button>`);
    confetti();
    $("#go").onclick = firstHome;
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
    const pool = shuffle(BY_LEVEL[LEVELS[li]].filter((c) => c.id !== card.id && c.fr !== card.fr)).slice(0, 3);
    const opts = shuffle([card, ...pool]);
    page(`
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
        <button class="opt idk" data-id="?">🤷 Je ne sais pas</button>
      </div>`);
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.id === card.id;
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.id === card.id) x.classList.add("correct"); });
      if (!ok && b.dataset.id !== "?") b.classList.add("wrong");
      if (ok) good++;
      qi++;
      if (qi - good > PER - PASS) qi = PER; // arrêt anticipé : palier impossible à valider
      setTimeout(next, ok ? 450 : 900);
    });
  }
  next();
}

/* ---------- 4. Onglet Apprendre ---------- */
let showAllThemes = false;
function topbar() {
  const { r } = rank();
  return `<div class="topbar">
    <span class="stat fire" title="Série de jours">🔥 ${S.streak}${S.freezes ? `<small class="frz" title="Gels de série">🧊${S.freezes}</small>` : ""}</span>
    <span class="stat" title="XP total">⭐ ${S.xp}</span>
    <span class="stat" title="Rang">${r[2]} <span class="rk">${r[1]}</span></span>
    <button class="icon-btn sm" id="method" title="La méthode" aria-label="La méthode">📖</button>
  </div>`;
}
function screenHome() {
  rollDay(); save();
  const lv = S.level, total = BY_LEVEL[lv].length, l = learned(lv), m = mastered(lv);
  const due = dueCards().length, nw = Math.min(NEW_PER_LESSON, newCards(lv).length);
  const { r, next } = rank();
  const goalPct = Math.min(100, Math.round((S.dayXP / S.goal) * 100));
  const lvData = DATA.find((d) => d.level === lv);
  const qDone = S.q.ids.filter(questDone).length;

  page(`
    ${topbar()}
    <div class="hero">
      <div class="row" style="gap:16px">
        <div class="ring light" style="--p:${goalPct}"><div>${goalPct >= 100 ? "✓" : `${S.dayXP}<br><small>/${S.goal}</small>`}</div></div>
        <div class="grow">
          <h2 class="thai" style="margin:0">สวัสดี ${esc(S.name)} !</h2>
          <p style="margin:2px 0 0;opacity:.9">${goalPct >= 100 ? "Objectif du jour atteint 🎉" : `Objectif du jour : ${S.goal} XP`}</p>
          ${next ? `<div class="bar glass mt" style="height:8px"><i style="width:${((S.xp - r[0]) / (next[0] - r[0])) * 100}%"></i></div>
          <small style="opacity:.85">${next[0] - S.xp} XP avant ${next[2]} ${next[1]}</small>` : ""}
        </div>
      </div>
      <button class="btn gold mt" id="lesson" ${due + nw === 0 ? "disabled" : ""}>
        ${due + nw === 0 ? "✅ Tout est à jour — reviens demain !" : `▶ Leçon du jour · ${nw ? `${nw} nouveau${nw > 1 ? "x" : ""}` : "révision"}${due ? ` · ${Math.min(due, MAX_REVIEWS)} à réviser` : ""}`}
      </button>
      ${due > 0 && nw > 0 ? `<button class="btn glass-btn mt" id="review">🔁 Révision seule (${Math.min(due, MAX_REVIEWS)})</button>` : ""}
    </div>

    <div class="panel mt">
      <div class="row between"><h3 style="margin:0">🗓️ Quêtes du jour</h3><small class="muted b8">${qDone}/3</small></div>
      ${S.q.ids.map((id) => { const v = questVal(id), n = QUESTS[id].n(), ok = v >= n; return `
        <div class="quest ${ok ? "done" : ""}"><span class="qe">${ok ? "✅" : QUESTS[id].e}</span><div class="grow">
          <div class="row between"><b>${QUESTS[id].t()}</b><small class="muted">${v}/${n}</small></div>
          <div class="bar mt" style="height:8px;margin-top:6px"><i style="width:${(v / n) * 100}%"></i></div></div></div>`; }).join("")}
      <button class="chest ${allQuestsDone() && !S.q.chest ? "ready" : ""}" id="chest" ${allQuestsDone() && !S.q.chest ? "" : "disabled"}>
        <span class="ce">${S.q.chest ? "📭" : "🎁"}</span>
        <span>${S.q.chest ? "Coffre ouvert — reviens demain !" : allQuestsDone() ? "Ouvre ton coffre !" : "Termine les 3 quêtes pour ouvrir le coffre"}</span>
      </button>
    </div>

    <div class="panel mt">
      <div class="levels" role="tablist">${LEVELS.map((x) => `<button class="lvl ${x === lv ? "on" : ""}" data-lv="${x}" role="tab" aria-selected="${x === lv}">${x}<small>${Math.round((learned(x) / BY_LEVEL[x].length) * 100)}%</small></button>`).join("")}</div>
      <div class="row between mt"><h3 style="margin:0">${lv} · ${lvData.title}</h3><span class="muted b8">${l}/${total}</span></div>
      <div class="bar mt" style="height:10px;margin-top:8px"><i style="width:${(l / total) * 100}%"></i></div>
      <small class="muted">${plural(m, "carte")} maîtrisée${m > 1 ? "s" : ""} (intervalle ≥ 3 semaines)</small>
    </div>

    <div class="panel mt">
      <h3>Thèmes <span class="muted">· touche un thème pour l'étudier</span></h3>
      ${lvData.themes.map((th, ti) => {
        const cs = BY_LEVEL[lv].filter((c) => c.theme === ti), k = cs.filter((c) => S.cards[c.id]).length;
        return `<button class="theme" data-th="${ti}" ${ti >= 5 && !showAllThemes ? "hidden" : ""}><div class="em">${k === cs.length ? "✅" : th.emoji}</div><div class="grow">
          <div class="row between"><b>${th.name}</b><small class="muted">${k}/${cs.length}</small></div>
          <div class="bar" style="height:8px;margin-top:6px"><i style="width:${(k / cs.length) * 100}%"></i></div></div><span class="chev">›</span></button>`;
      }).join("")}
      ${lvData.themes.length > 5 ? `<button class="btn ghost themes-more" id="more">${showAllThemes ? "Réduire" : `Voir les ${lvData.themes.length} thèmes`}</button>` : ""}
    </div>
    ${hasAudio() ? "" : `<p class="muted center mt" style="font-size:13px">🔇 Aucune voix thaïe détectée sur cet appareil : l'audio est désactivé.<br>
      iPhone / Mac : Réglages › Accessibilité › Contenu énoncé › Voix › Thaï.<br>Android : Paramètres › Synthèse vocale › installer le thaï.</p>`}
    ${canInstall() ? `<button class="btn ghost mt" id="install">📲 Installer l'application</button>` : ""}
    <div class="sync" id="sync"></div>
  `, "learn");
  refreshSyncLabel();
  if ($("#install")) $("#install").onclick = doInstall;
  if ($("#more")) $("#more").onclick = () => { showAllThemes = !showAllThemes; screenHome(); };
  app.querySelectorAll("[data-lv]").forEach((b) => b.onclick = () => { S.level = b.dataset.lv; save(); screenHome(); });
  app.querySelectorAll("[data-th]").forEach((b) => b.onclick = () => startLesson({ theme: +b.dataset.th }));
  $("#lesson").onclick = () => startLesson({});
  if ($("#review")) $("#review").onclick = () => startLesson({ reviewOnly: true });
  $("#method").onclick = modalMethod;
  $("#chest").onclick = openChest;
  if (pendingToast) { toast(pendingToast); pendingToast = null; }
}

function openChest() {
  if (!allQuestsDone() || S.q.chest) return;
  S.q.chest = true; S.chests++;
  const xp = 30 + Math.floor(Math.random() * 6) * 10;
  gainXP(xp);
  const frz = S.freezes < MAX_FREEZES && Math.random() < 0.35;
  if (frz) S.freezes++;
  const got = afterActivity();
  modal(`<div class="center"><div class="hero-emoji chest-open">🎁</div><h2>Coffre du jour</h2>
    <div class="reward pop">+${xp} XP</div>${frz ? `<div class="reward pop">🧊 +1 gel de série</div><p class="muted">Un gel protège ta série si tu oublies un jour.</p>` : ""}
    ${newBadgesHTML(got)}</div>`, "Super !");
  confetti(); screenHome(); checkRank();
}

function modalMethod() {
  modal(`
    <h2>📖 La méthode Thaï Express</h2>
    <p class="muted">Combinaison des techniques les plus efficaces selon la recherche en apprentissage des langues :</p>
    <ol class="method">
      <li><b>Répétition espacée</b> — chaque carte revient juste avant que tu l'oublies (1 j, 3 j, 1 sem., 3 sem.…). Tu retiens 3 à 4× plus avec moins d'effort.</li>
      <li><b>Rappel actif</b> — tu cherches la réponse <i>avant</i> de la voir. C'est l'effort de mémoire qui ancre le mot.</li>
      <li><b>Les mots les plus fréquents d'abord</b> — environ 1 000 mots couvrent 80 % des conversations du quotidien.</li>
      <li><b>Des histoires en contexte</b> — tu retrouves tes mots dans de vrais dialogues : c'est ce qui les fait passer en mémoire longue.</li>
      <li><b>Les tons en couleur</b> — en thaï, le ton change le sens (ใกล้ « près » / ไกล « loin »). Chaque ton a sa couleur et sa flèche.</li>
      <li><b>Exercices mélangés + écoute</b> — reconnaître, retrouver, écouter : ton cerveau apprend sous plusieurs angles.</li>
      <li><b>15 minutes chaque jour</b> — la régularité bat la durée. Garde ta série 🔥 ; les gels 🧊 te protègent un jour d'oubli.</li>
    </ol>
    <h3 class="mt">Les 5 tons</h3>
    ${legendHTML()}
    <p class="muted mt" style="font-size:13px">Romanisation : système officiel international (RTGS). Les tons sont indiqués par la couleur et la flèche au-dessus de chaque syllabe.</p>
  `);
}

/* ---------- 5. Leçon ---------- */
function startLesson({ reviewOnly = false, theme = null }) {
  rollDay();
  let due = reviewOnly || theme == null ? dueCards().slice(0, MAX_REVIEWS) : [];
  let nw, practice = false;
  if (theme != null) {
    nw = newCards(S.level).filter((c) => c.theme === theme).slice(0, NEW_PER_LESSON);
    if (!nw.length) { // thème déjà vu en entier : entraînement libre, sans toucher au calendrier de révision
      practice = true;
      due = shuffle(BY_LEVEL[S.level].filter((c) => c.theme === theme)).slice(0, 10);
    }
  } else nw = reviewOnly ? [] : newCards(S.level).slice(0, due.length >= 15 ? 4 : NEW_PER_LESSON);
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
  const L = { q, pos: 0, total: q.length, xp: 0, combo: 0, maxCombo: 0, correct: 0, graded: 0, rated: new Set(), newIds: nw.map((c) => c.id), practice };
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
    <button class="close" id="quit" title="Quitter" aria-label="Quitter">✕</button>
    <div class="bar"><i style="width:${(L.pos / L.total) * 100}%"></i></div>
    <span class="combo">${L.combo >= 2 ? "⚡×" + L.combo : ""}</span>
  </div>`;
}
const audioBtns = () => hasAudio() ? `<div class="audio"><button class="icon-btn" data-say aria-label="Écouter">🔊</button><button class="icon-btn" data-slow title="Lentement" aria-label="Écouter lentement">🐢</button></div>` : "";

function renderStep(L) {
  if (L.pos >= L.q.length) return finishLesson(L);
  const step = L.q[L.pos], c = step.c;
  const top = lessonTop(L);

  if (step.type === "intro") {
    page(top + `
      <div class="prompt-label">✨ Nouveau mot</div>
      <div class="flash pop">
        ${audioBtns()}
        <div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div>
        <div class="roman">${romanHTML(c)}</div>
        <div class="fr-big mt">${esc(c.fr)}</div>
        ${c.note ? `<div class="note">💡 ${esc(c.note)}</div>` : ""}
      </div>
      ${legendHTML()}
      <div class="grow"></div>
      <button class="btn mt" id="next">Je retiens ✓</button>`);
    bindAudio(c); setTimeout(() => speak(c.th), 300);
    $("#next").onclick = () => { addXP(L, 2); bump("fresh"); L.pos++; renderStep(L); };
  }

  else if (step.type === "flip") {
    page(top + `
      <div class="prompt-label">🧠 Te souviens-tu du sens ?</div>
      <div class="flash pop">
        ${audioBtns()}
        <div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div>
        <div class="roman">${romanHTML(c)}</div>
        <div id="back" hidden><div class="fr-big mt">${esc(c.fr)}</div>${c.note ? `<div class="note">💡 ${esc(c.note)}</div>` : ""}</div>
      </div>
      <div class="grow"></div>
      <div id="actions" class="mt"><button class="btn" id="show">Afficher la réponse</button></div>`);
    bindAudio(c);
    $("#show").onclick = () => {
      $("#back").hidden = false; speak(c.th);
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
      <div class="pop"><button class="big-audio" data-say aria-label="Écouter">🔊</button><div class="center"><button class="link" data-slow>🐢 Plus lentement</button></div></div>`;
    else prompt = `<div class="prompt-label">🔎 Que signifie ce mot ?</div>
      <div class="flash pop">${audioBtns()}<div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div><div class="roman">${romanHTML(c)}</div></div>`;

    page(top + prompt + `
      <div class="options">
        ${opts.map((o, i) => isFr2Th
          ? `<button class="opt thaiopt" data-id="${o.id}"><span class="t1 thai">${o.th}</span><span class="t2">${o.ro.replace(/-/g, "")}</span></button>`
          : `<button class="opt" data-id="${o.id}"><span class="k">${i + 1}</span>${esc(o.fr)}</button>`).join("")}
      </div>
      <div class="grow"></div>
      <div style="height:150px"></div>`);
    bindAudio(c);
    if (isListen) setTimeout(() => speak(c.th), 300);
    const t0 = Date.now();
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.id === c.id;
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.id === c.id) x.classList.add("correct"); });
      if (!ok) { b.classList.add("wrong"); b.classList.add("shake"); }
      if (!isListen || !ok) speak(c.th);
      if (ok && isListen) bump("listen");
      const fast = Date.now() - t0 < 4000;
      grade(L, step, ok, ok ? (fast ? 3 : 2) : 0);
      showFeedback(L, ok, c);
    });
  }

  const quit = $("#quit");
  if (quit) quit.onclick = () => ask("Quitter la leçon ? Ta progression sur les cartes déjà vues est conservée.", "Quitter", () => { inLesson = false; save(); go("learn"); });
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
    bump("combo", L.combo, true);
    addXP(L, 10 + Math.min(L.combo, 10));
  } else {
    L.combo = 0;
    // la carte revient un peu plus tard dans la leçon
    L.q.splice(Math.min(L.q.length, L.pos + 3), 0, { c, type: "th2fr", retry: true }); L.total++;
  }
  if (!L.practice) {
    // Une seule notation SRS par carte et par leçon (la première tentative compte)
    if (!L.rated.has(c.id) && !step.retry) { L.rated.add(c.id); rate(c.id, q); }
    else if (!S.cards[c.id]) rate(c.id, q);
  }
  save();
}

function addXP(L, n) {
  L.xp += n; gainXP(n);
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
  const next = () => { document.removeEventListener("keydown", key); f.remove(); L.pos++; renderStep(L); };
  const key = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); } };
  setTimeout(() => document.addEventListener("keydown", key), 50);
  f.querySelector("#cont").onclick = next;
}

function finishLesson(L) {
  inLesson = false;
  const acc = L.graded ? Math.round((L.correct / L.graded) * 100) : 100;
  let bonus = 20; const perfect = acc === 100 && L.graded >= 5;
  if (perfect) bonus += 30;
  L.xp += bonus; gainXP(bonus);
  markActive();
  S.lessons++; S.bestCombo = Math.max(S.bestCombo, L.maxCombo);
  if (perfect) { S.perfects++; bump("perfect"); }
  bump("lesson");
  const got = afterActivity();

  page(`
    <div class="grow center">
      <div class="hero-emoji">${acc >= 90 ? "🏆" : acc >= 70 ? "🎉" : "💪"}</div>
      <h1>${L.practice ? "Entraînement terminé !" : "Leçon terminée !"}</h1>
      <p class="muted">${acc >= 90 ? "Impressionnant, " : acc >= 70 ? "Beau travail, " : "Chaque erreur te fait progresser, "}${esc(S.name)} !</p>
      <div class="summary-grid mt2">
        <div class="panel"><b>+${L.xp}</b><small class="muted">XP</small></div>
        <div class="panel"><b>${acc}%</b><small class="muted">précision</small></div>
        <div class="panel"><b>🔥 ${S.streak}</b><small class="muted">jour${S.streak > 1 ? "s" : ""}</small></div>
      </div>
      ${L.newIds.length ? `<div class="panel mt" style="text-align:left"><h3>Nouveaux mots (${L.newIds.length})</h3>
        ${L.newIds.map((id) => BY_ID[id]).map((c) => `<div class="wordrow"><span class="thai" style="font-size:20px;font-weight:700">${c.th}</span><span class="muted" style="text-align:right">${esc(c.fr)}</span></div>`).join("")}</div>` : ""}
      ${newBadgesHTML(got)}
      ${allQuestsDone() && !S.q.chest ? `<div class="panel mt gold-panel">🎁 <b>Toutes les quêtes sont faites :</b> ton coffre t'attend !</div>` : ""}
    </div>
    <button class="btn gold mt" id="home">Continuer</button>`);
  confetti();
  $("#home").onclick = () => go("learn");
  checkRank();
}

/* ---------- 6. Onglet Histoires ---------- */
const storyUnlockNeed = (s) => STORY_LIST.filter((x) => x.level === s.level).indexOf(s) * STORY_STEP;
const stars = (n) => `<span class="stars">${[0, 1, 2].map((i) => `<span class="${i < n ? "on" : ""}">★</span>`).join("")}</span>`;
function screenStories() {
  rollDay();
  const read = STORY_LIST.filter((s) => S.stories[s.id] != null).length;
  page(`
    ${topbar()}
    <div class="hero slim">
      <h2 style="margin:0">📖 Histoires</h2>
      <p style="margin:4px 0 0;opacity:.9">De vrais dialogues avec les mots que tu apprends. Touche une bulle pour la traduire, puis réponds à 3 questions.</p>
      <div class="bar glass mt" style="height:8px"><i style="width:${(read / STORY_LIST.length) * 100}%"></i></div>
      <small style="opacity:.85">${read}/${STORY_LIST.length} histoires lues</small>
    </div>
    ${LEVELS.map((lv) => {
      const list = STORY_LIST.filter((s) => s.level === lv);
      if (!list.length) return "";
      return `<h3 class="sec">${lv} · ${DATA.find((d) => d.level === lv).title}</h3><div class="story-list">${list.map((s) => {
        const need = storyUnlockNeed(s), have = learned(lv), open = have >= need, best = S.stories[s.id];
        return `<button class="story ${open ? "" : "locked"}" data-story="${s.id}">
          <div class="em">${open ? s.emoji : "🔒"}</div>
          <div class="grow"><b>${s.title}</b><div class="thai muted">${s.thai}</div>
          ${open ? (best != null ? stars(best) : `<small class="new-tag">Nouveau</small>`) : `<small class="muted">Apprends encore ${need - have} mot${need - have > 1 ? "s" : ""} en ${lv}</small>`}</div>
          <span class="chev">›</span></button>`;
      }).join("")}</div>`;
    }).join("")}
  `, "stories");
  $("#method").onclick = modalMethod;
  app.querySelectorAll("[data-story]").forEach((b) => b.onclick = () => {
    const s = STORY_LIST.find((x) => x.id === b.dataset.story);
    const need = storyUnlockNeed(s), have = learned(s.level);
    if (have < need) return toast(`🔒 Apprends ${need - have} mot${need - have > 1 ? "s" : ""} de plus en ${s.level} pour débloquer cette histoire`);
    openStory(s);
  });
}

function openStory(s) {
  inLesson = true;
  let shown = 0;
  page(`
    <div class="lesson-top">
      <button class="close" id="quit" title="Quitter" aria-label="Quitter">✕</button>
      <div class="bar"><i id="sbar" style="width:0%"></i></div>
      <button class="chip" id="frAll" aria-pressed="false">🇫🇷 FR</button>
    </div>
    <div class="story-head"><span class="em">${s.emoji}</span><div><h2 style="margin:0">${s.title}</h2><div class="thai muted">${s.thai}</div></div></div>
    <div class="chat" id="chat"></div>
    <div class="grow"></div>
    <div class="sticky-actions"><button class="btn" id="nextLine">Commencer ▶</button></div>`);
  const chat = $("#chat");
  $("#quit").onclick = () => ask("Quitter l'histoire ?", "Quitter", () => { inLesson = false; go("stories"); });
  $("#frAll").onclick = (e) => { const on = chat.classList.toggle("show-fr"); e.currentTarget.classList.toggle("on", on); e.currentTarget.setAttribute("aria-pressed", on); };
  const multi = s.who.length > 1;
  function addLine() {
    const [w, th, ro, t, fr] = s.lines[shown];
    const [name, av] = s.who[w];
    const side = multi && w === 1 ? "right" : "left";
    chat.insertAdjacentHTML("beforeend", `<div class="brow ${side} pop">
      <div class="av" aria-hidden="true">${av}</div>
      <div class="bubble" data-i="${shown}">
        <div class="bname">${esc(name)}</div>
        <div class="bthai thai">${th}</div>
        <div class="broman">${romanHTML({ ro, t })}</div>
        <div class="bfr">${esc(fr)}</div>
        <div class="btools"><button class="mini" data-say aria-label="Écouter">🔊</button><button class="mini" data-tr>Traduire</button></div>
      </div></div>`);
    const b = chat.lastElementChild.querySelector(".bubble");
    b.querySelector("[data-say]").onclick = (e) => { e.stopPropagation(); speak(th); };
    b.querySelector("[data-tr]").onclick = (e) => { e.stopPropagation(); b.classList.toggle("open"); };
    b.onclick = () => b.classList.toggle("open");
    speak(th);
    shown++;
    $("#sbar").style.width = (shown / s.lines.length) * 100 + "%";
    b.scrollIntoView({ behavior: "smooth", block: "center" });
    $("#nextLine").textContent = shown < s.lines.length ? "Suite ▶" : "Répondre aux questions ✍️";
  }
  $("#nextLine").onclick = () => { if (shown < s.lines.length) addLine(); else storyQuiz(s); };
  addLine();
}

function storyQuiz(s) {
  let qi = 0, good = 0;
  function ask1() {
    const [question, answers] = s.quiz[qi];
    const opts = shuffle(answers.map((a, i) => ({ a, ok: i === 0 })));
    page(`
      <div class="lesson-top">
        <button class="close" id="quit" aria-label="Quitter">✕</button>
        <div class="bar purple"><i style="width:${(qi / s.quiz.length) * 100}%"></i></div>
        <span class="combo">${qi + 1}/${s.quiz.length}</span>
      </div>
      <div class="prompt-label">${s.emoji} ${s.title} · compréhension</div>
      <div class="flash pop"><div class="fr-big" style="font-size:22px">${esc(question)}</div></div>
      <div class="options">${opts.map((o, i) => `<button class="opt" data-ok="${o.ok ? 1 : 0}"><span class="k">${i + 1}</span><span class="${/[฀-๿]/.test(o.a) ? "thai" : ""}">${esc(o.a)}</span></button>`).join("")}</div>
      <button class="link mt" id="reread">↩︎ Relire l'histoire</button>`);
    $("#quit").onclick = () => ask("Quitter l'histoire ?", "Quitter", () => { inLesson = false; go("stories"); });
    $("#reread").onclick = () => modal(`<h3>${s.emoji} ${s.title}</h3>${s.lines.map(([w, th, , , fr]) =>
      `<div class="wordrow" style="display:block"><b>${esc(s.who[w][0])} :</b> <span class="thai">${th}</span><br><small class="muted">${esc(fr)}</small></div>`).join("")}`, "Retour à la question");
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.ok === "1";
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.ok === "1") x.classList.add("correct"); });
      if (!ok) b.classList.add("wrong", "shake"); else good++;
      qi++;
      setTimeout(() => (qi < s.quiz.length ? ask1() : finishStory(s, good)), ok ? 600 : 1300);
    });
  }
  ask1();
}

function finishStory(s, good) {
  inLesson = false;
  const prev = S.stories[s.id];
  const first = prev == null;
  const xp = first ? 20 + good * 10 : 5 + Math.max(0, good - prev) * 10;
  S.stories[s.id] = Math.max(prev || 0, good);
  gainXP(xp); bump("story"); markActive();
  const got = afterActivity();
  page(`
    <div class="grow center">
      <div class="hero-emoji">${s.emoji}</div>
      <h1>Histoire terminée !</h1>
      <div class="big-stars">${stars(good)}</div>
      <p class="muted">${good === 3 ? "Compréhension parfaite !" : good === 2 ? "Très bien compris !" : "Relis-la un peu plus tard, tu vas progresser."}</p>
      <div class="summary-grid mt2">
        <div class="panel"><b>+${xp}</b><small class="muted">XP</small></div>
        <div class="panel"><b>${good}/3</b><small class="muted">réponses</small></div>
        <div class="panel"><b>🔥 ${S.streak}</b><small class="muted">jour${S.streak > 1 ? "s" : ""}</small></div>
      </div>
      ${newBadgesHTML(got)}
    </div>
    <button class="btn gold mt" id="home">Continuer</button>`);
  if (good >= 2) confetti();
  $("#home").onclick = () => go("stories");
  checkRank();
}

/* ---------- 7. Onglet Jeux ---------- */
function screenGames() {
  rollDay();
  page(`
    ${topbar()}
    <div class="hero slim">
      <h2 style="margin:0">🎮 Jeux</h2>
      <p style="margin:4px 0 0;opacity:.9">Des parties courtes pour réviser autrement. Elles comptent pour ta série et tes quêtes.</p>
    </div>
    <button class="game mt" id="gFlash">
      <div class="gi" style="--g1:#ff7a59;--g2:#f4a300">🚀</div>
      <div class="grow"><b>Défi éclair</b><div class="muted">60 secondes, un maximum de bonnes réponses.</div>
      <small class="rec">Record : ${S.best.flash}</small></div><span class="chev">›</span></button>
    <button class="game mt" id="gTones">
      <div class="gi" style="--g1:#2563eb;--g2:#16a34a">🎵</div>
      <div class="grow"><b>Chasse aux tons</b><div class="muted">Écoute un mot et trouve son ton parmi les 5.</div>
      <small class="rec">Record : ${S.best.tones}/10</small></div><span class="chev">›</span></button>
    <div class="panel mt">
      <h3>Les 5 tons du thaï</h3>
      ${legendHTML()}
      <p class="muted mt" style="font-size:14px;margin-bottom:0">Le même son peut avoir 5 sens selon le ton : <span class="thai">ไม้</span> (bois, ton haut), <span class="thai">ไม่</span> (non, descendant), <span class="thai">ไหม</span> (question, montant)…</p>
    </div>
  `, "games");
  $("#method").onclick = modalMethod;
  $("#gFlash").onclick = playFlash;
  $("#gTones").onclick = playTones;
}

function playFlash() {
  const seen = CARDS.filter((c) => S.cards[c.id]);
  const pool = seen.length >= 12 ? seen : BY_LEVEL[S.level].slice(0, 40);
  const TIME = 60;
  let score = 0, combo = 0, time = TIME, done = false, last = null;
  inLesson = true;
  const timer = setInterval(() => {
    time--;
    const el = $("#timer"); if (el) el.textContent = time;
    const bar = $("#tbar"); if (bar) bar.style.width = (time / TIME) * 100 + "%";
    if (time <= 0) end();
  }, 1000);
  function q() {
    if (done) return;
    let c; do { c = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && c === last);
    last = c;
    const opts = shuffle([c, ...distractors(c)]);
    page(`
      <div class="lesson-top">
        <button class="close" id="quit" aria-label="Quitter">✕</button>
        <div class="bar purple"><i id="tbar" style="width:${(time / TIME) * 100}%"></i></div>
        <span class="timer" id="timer">${time}</span>
      </div>
      <div class="flash-score">🚀 <b>${score}</b>${combo >= 3 ? ` <span class="combo">⚡×${combo}</span>` : ""}</div>
      <div class="flash"><div class="big-thai thai ${c.th.length > 10 ? "md" : ""}">${c.th}</div><div class="roman">${romanHTML(c)}</div></div>
      <div class="options">${opts.map((o, i) => `<button class="opt" data-id="${o.id}"><span class="k">${i + 1}</span>${esc(o.fr)}</button>`).join("")}</div>`);
    $("#quit").onclick = () => { done = true; clearInterval(timer); inLesson = false; go("games"); };
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const ok = b.dataset.id === c.id;
      app.querySelectorAll(".opt").forEach((x) => { x.disabled = true; if (x.dataset.id === c.id) x.classList.add("correct"); });
      if (ok) { score++; combo++; } else { combo = 0; b.classList.add("wrong", "shake"); }
      setTimeout(q, ok ? 220 : 800);
    });
  }
  function end() {
    if (done) return; done = true; clearInterval(timer); inLesson = false;
    const record = score > S.best.flash;
    if (record) S.best.flash = score;
    const xp = score * 3;
    gainXP(xp); bump("flash"); markActive();
    const got = afterActivity();
    page(`
      <div class="grow center">
        <div class="hero-emoji">🚀</div>
        <h1>${score} bonne${score > 1 ? "s" : ""} réponse${score > 1 ? "s" : ""}</h1>
        <p class="muted">${record && score > 0 ? "🏅 Nouveau record !" : `Record : ${S.best.flash}`}</p>
        <div class="summary-grid mt2" style="grid-template-columns:1fr 1fr">
          <div class="panel"><b>+${xp}</b><small class="muted">XP</small></div>
          <div class="panel"><b>🔥 ${S.streak}</b><small class="muted">jour${S.streak > 1 ? "s" : ""}</small></div>
        </div>
        ${newBadgesHTML(got)}
      </div>
      <button class="btn gold mt" id="again">Rejouer</button>
      <button class="btn ghost mt" id="home">Retour aux jeux</button>`);
    if (record && score > 0) confetti();
    $("#again").onclick = playFlash;
    $("#home").onclick = () => go("games");
    checkRank();
  }
  q();
}

function playTones() {
  const lv = LEVELS.indexOf(S.level) >= 2 ? CARDS : CARDS.filter((c) => c.level === "A1" || c.level === "A2");
  const pool = shuffle(lv.filter((c) => c.t.length === 1));
  // on évite deux fois le même ton d'affilée et on prend d'abord les mots déjà vus
  const seen = pool.filter((c) => S.cards[c.id]);
  const list = (seen.length >= 10 ? seen : pool).slice(0, 10);
  let qi = 0, good = 0;
  inLesson = true;
  function q() {
    const c = list[qi];
    page(`
      <div class="lesson-top">
        <button class="close" id="quit" aria-label="Quitter">✕</button>
        <div class="bar"><i style="width:${(qi / list.length) * 100}%"></i></div>
        <span class="combo">${qi + 1}/${list.length}</span>
      </div>
      <div class="prompt-label">🎵 Quel est le ton de ce mot ?</div>
      <div class="flash pop">
        ${audioBtns()}
        <div class="big-thai thai">${c.th}</div>
        <div class="roman plain" id="ro">${esc(c.ro)}</div>
        <div class="muted mt" id="mean" hidden>${esc(c.fr)}</div>
      </div>
      <div class="tones">${Object.entries(TONES).map(([k, v]) => `<button class="tone-btn t${k}" data-t="${k}"><span>${v.m}</span>${v.n}</button>`).join("")}</div>
      ${hasAudio() ? "" : `<p class="muted center mt" style="font-size:13px">🔇 Sans voix thaïe, devine à partir de l'écriture.</p>`}`);
    bindAudio(c); setTimeout(() => speak(c.th), 250);
    $("#quit").onclick = () => { inLesson = false; go("games"); };
    app.querySelectorAll(".tone-btn").forEach((b) => b.onclick = () => {
      const ok = b.dataset.t === c.t;
      app.querySelectorAll(".tone-btn").forEach((x) => { x.disabled = true; if (x.dataset.t === c.t) x.classList.add("correct"); });
      if (ok) good++; else b.classList.add("wrong", "shake");
      $("#ro").outerHTML = `<div class="roman">${romanHTML(c)}</div>`;
      $("#mean").hidden = false;
      qi++;
      setTimeout(() => (qi < list.length ? q() : end()), ok ? 900 : 1600);
    });
  }
  function end() {
    inLesson = false;
    const record = good > S.best.tones;
    if (record) S.best.tones = good;
    const xp = good * 5;
    gainXP(xp); bump("tones"); markActive();
    const got = afterActivity();
    page(`
      <div class="grow center">
        <div class="hero-emoji">🎵</div>
        <h1>${good}/10</h1>
        <p class="muted">${good >= 9 ? "Une oreille d'or !" : good >= 6 ? "Belle oreille, continue !" : "Les tons demandent du temps : écoute bien les flèches."}${record && good > 0 ? " 🏅 Nouveau record !" : ""}</p>
        <div class="summary-grid mt2" style="grid-template-columns:1fr 1fr">
          <div class="panel"><b>+${xp}</b><small class="muted">XP</small></div>
          <div class="panel"><b>🔥 ${S.streak}</b><small class="muted">jour${S.streak > 1 ? "s" : ""}</small></div>
        </div>
        ${newBadgesHTML(got)}
      </div>
      <button class="btn gold mt" id="again">Rejouer</button>
      <button class="btn ghost mt" id="home">Retour aux jeux</button>`);
    if (good >= 8) confetti();
    $("#again").onclick = playTones;
    $("#home").onclick = () => go("games");
    checkRank();
  }
  q();
}

/* ---------- 8. Onglet Profil ---------- */
function screenProfile() {
  rollDay();
  const { r, next } = rank(), ri = rankIndex();
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() - (6 - i) * DAY); return [d.toLocaleDateString("sv"), d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "")]; });
  const vals = days.map(([k]) => S.hist[k] || 0), max = Math.max(S.goal, ...vals), week = vals.reduce((a, b) => a + b, 0);
  const storiesRead = Object.keys(S.stories).length;
  page(`
    <div class="topbar"><h2 style="margin:0">Profil</h2><button class="icon-btn sm" id="settings" aria-label="Réglages">⚙️</button></div>
    <div class="hero center">
      <div class="avatar">${r[2]}</div>
      <h2 style="margin:6px 0 0">${esc(S.name)}</h2>
      <p style="margin:0;opacity:.9">${r[1]} · ${S.xp} XP</p>
      ${next ? `<div class="bar glass mt" style="height:8px"><i style="width:${((S.xp - r[0]) / (next[0] - r[0])) * 100}%"></i></div>
      <small style="opacity:.85">${next[0] - S.xp} XP avant ${next[2]} ${next[1]}</small>` : ""}
    </div>

    <div class="stat-grid mt">
      <div class="panel"><b>🔥 ${S.streak}</b><small>jours de série</small></div>
      <div class="panel"><b>🧊 ${S.freezes}/${MAX_FREEZES}</b><small>gels de série</small></div>
      <div class="panel"><b>${learned()}</b><small>mots vus</small></div>
      <div class="panel"><b>${mastered()}</b><small>maîtrisés</small></div>
      <div class="panel"><b>${S.lessons}</b><small>leçons</small></div>
      <div class="panel"><b>${storiesRead}/${STORY_LIST.length}</b><small>histoires</small></div>
    </div>

    <div class="panel mt">
      <div class="row between"><h3 style="margin:0">Cette semaine</h3><small class="muted b8">${week} XP</small></div>
      <div class="chart mt" role="img" aria-label="XP gagnés ces 7 derniers jours">
        ${days.map(([k, n], i) => `<div class="col ${k === today() ? "now" : ""}"><small>${vals[i] || ""}</small><div class="bar-v"><i style="height:${(vals[i] / max) * 100}%" class="${vals[i] >= S.goal ? "hit" : ""}"></i></div><span>${n}</span></div>`).join("")}
      </div>
      <small class="muted">Barre dorée = objectif du jour (${S.goal} XP) atteint.</small>
    </div>

    <div class="panel mt">
      <h3>Rangs</h3>
      <div class="ranks">${RANKS.map(([x, n, e], i) => `<div class="rank ${i <= ri ? "on" : ""} ${i === ri ? "cur" : ""}"><div class="re">${e}</div><b>${n}</b><small>${x} XP</small></div>`).join("")}</div>
    </div>

    <div class="panel mt">
      <div class="row between"><h3 style="margin:0">Badges</h3><small class="muted b8">${S.badges.length}/${BADGES.length}</small></div>
      ${badgeHTML(BADGES.map((b) => b[0]))}
    </div>

    <div class="panel mt">
      <h3>🧊 Gels de série</h3>
      <p class="muted" style="margin:0;font-size:14px">Un gel protège automatiquement ta série si tu oublies un jour. Tu en gagnes un tous les 7 jours de série, ou parfois dans le coffre du jour (${MAX_FREEZES} maximum).</p>
    </div>
    <button class="btn ghost mt" id="method2">📖 La méthode</button>
    <div class="sync" id="sync"></div>
  `, "profile");
  refreshSyncLabel();
  $("#settings").onclick = screenSettings;
  $("#method2").onclick = modalMethod;
}

/* ---------- 9. Réglages ---------- */
function screenSettings() {
  page(`
    <div class="topbar"><button class="link" id="back">← Retour</button><h3 style="margin:0">Réglages</h3><span style="width:60px"></span></div>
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
      <p class="muted" style="margin:0">Leçons : <b>${S.lessons}</b> · Cartes vues : <b>${learned()}</b>/${CARDS.length} · Maîtrisées : <b>${mastered()}</b> · Meilleur combo : <b>${S.bestCombo}</b> · Coffres : <b>${S.chests}</b></p>
    </div>
    <button class="btn ghost mt" id="retest">⏱️ Refaire le test de niveau</button>
    <button class="btn bad mt" id="reset">Réinitialiser toute la progression</button>`);
  const keepName = () => { const n = $("#name").value.trim(); if (n) S.name = n; };
  $("#back").onclick = () => { keepName(); save(); go("profile"); };
  app.querySelectorAll("[data-goal]").forEach((b) => b.onclick = () => { keepName(); S.goal = +b.dataset.goal; save(); screenSettings(); });
  $("#retest").onclick = () => { keepName(); save(); screenPlacementIntro(screenSettings); };
  $("#reset").onclick = () => ask("Effacer toute ta progression ? Cette action est irréversible.", "Tout effacer", () => {
    try { localStorage.removeItem(KEY); } catch (e) {}
    S = fresh(); save(); screenWelcome();
  }, true);
}

/* ---------- Clavier : 1-5 pour répondre, Entrée / Espace pour avancer ---------- */
document.addEventListener("keydown", (e) => {
  const el = e.target instanceof Element ? e.target : document.body;
  if (el.matches("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector(".modal-bg, .feedback")) return;
  if ((e.key === "Enter" || e.key === " ") && el.closest("button")) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 9) {
    const opts = [...app.querySelectorAll(".opt:not(:disabled), .tone-btn:not(:disabled)")];
    if (opts[n - 1]) { e.preventDefault(); opts[n - 1].click(); }
  } else if (e.key === "Enter" || e.key === " ") {
    const b = $("#show") || $("#next") || $("#nextLine");
    if (b) { e.preventDefault(); b.click(); }
  }
});

/* ---------- Installation (application web / PWA) ---------- */
let installEvt = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canInstall = () => !isStandalone() && !window.claude && location.protocol === "https:" && (installEvt || isIOS());
const onHome = () => !inLesson && tab === "learn" && $("#lesson");
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (onHome()) screenHome(); });
addEventListener("appinstalled", () => { installEvt = null; if (onHome()) screenHome(); });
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

/* ---------- Démarrage ---------- */
rollDay();
if (!S.name) screenWelcome();
else if (!S.onboarded) screenExperience();
else go("learn");
initCloud();
// Les voix arrivent parfois après le premier affichage : on rafraîchit l'accueil quand elles sont prêtes
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", () => { if (onHome()) screenHome(); });
