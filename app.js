// 画面全体（タブ・版の切り替え・共通の小物）
import { t, lang, setLang } from "./i18n.js";
import { registerSW, openOfflineDialog } from "./offline.js";
import { loadDB, cardDetailHTML, esc } from "./data.js";
import { DeckView, decodeDeck, emptyDeck } from "./deck.js";
import { PackView } from "./pack.js";
import { ProbView } from "./prob.js";
import { BoardView } from "./board.js";
import { applyProxies } from "./proxy.js";
import { HomeView, MENU } from "./home.js";
import { CardsView } from "./cards.js";
import { openBugReport } from "./bugreport.js";

const $ = id => document.getElementById(id);
const PLAY = ["battle", "solo"];   // 「対戦」タブの中：CPU・2人の対戦と一人回し

export const App = {
  edition: "ja",
  db: null,
  deck: emptyDeck(),
  views: {},
  tab: "home",
  lastPlay: "battle",
  showCard(no) {
    if (!this.db) return;
    $("modalBody").innerHTML = cardDetailHTML(this.db, no);
    $("modal").classList.remove("hasbar");
    $("modal").showModal();
  },
  modal(html, onReady) {
    $("modalBody").innerHTML = html;
    // 決定ボタンが下にある画面（カードの選択・確認・レアリティ）は、下の「閉じる」を出さない（スマホで重なるため。✕で閉じられる）
    $("modal").classList.toggle("hasbar", !!$("modalBody").querySelector(".fxbar, .fxask, .rarebar"));
    $("modal").showModal();
    if (onReady) onReady($("modalBody"));
  },
  closeModal() { $("modal").close(); },
  toast(msg, ms = 2600) {
    const el = $("toast");
    el.innerHTML = esc(msg).replace(/\n/g, "<br>");
    el.hidden = false;
    clearTimeout(this._tt);
    this._tt = setTimeout(() => { el.hidden = true; }, ms);
  },
  goto(tab) {
    // 「対戦」タブの中に、対戦（CPU・2人）と一人回しがある
    if (tab === "play") tab = this.lastPlay || "battle";
    if (!this.views[tab]) tab = "home";
    const inPlay = PLAY.includes(tab);
    if (inPlay) { this.lastPlay = tab; try { localStorage.setItem("hs.play", tab); } catch {} }
    this.tab = tab;
    document.body.style.overflow = "";
    document.body.dataset.tab = tab;
    document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === (inPlay ? "play" : tab)));
    window.scrollTo(0, 0);
    for (const k of Object.keys(this.views)) $("view-" + k).hidden = k !== tab;
    const v = this.views[tab];
    if (v && v.show) v.show();
  },
  /** プロキシのオンオフ・追加・編集の後に呼ぶ：カードデータに反映して画面を描き直す */
  async refreshProxies() {
    const skipped = await applyProxies(this);
    for (const v of Object.values(this.views)) if (v.render && !v.el.hidden) v.render();
    for (const v of Object.values(this.views)) if (v.onProxy) v.onProxy();
    return skipped;
  },
  setDeck(d) { this.deck = d; for (const v of Object.values(this.views)) if (v.onDeck) v.onDeck(); },
};

function applyTexts() {
  document.documentElement.lang = lang();
  $("appTitle").textContent = t("appTitle");
  // タブ：文字だけ。各項目にエールの色を1色ずつ（選ぶと、その色の下線）
  const cols = Object.fromEntries([["home", "ink"], ...MENU.map(([k, c]) => [k, c])]);
  for (const k of ["home", "play", "deck", "cards", "pack", "prob"]) { const b = $("tab_" + k); b.dataset.c = cols[k]; b.innerHTML = `<span class="tl">${esc(t("tab_" + k))}</span><span class="ts">${esc(t("tabS_" + k))}</span>`; }
  $("edLbl").textContent = t("edition") + " ";
  $("edition").options[0].textContent = t("edJa");
  $("edition").options[1].textContent = t("edEn");
  $("langBtn").textContent = t("uiLang");
  $("bugLink").textContent = "🐞 " + t("br_title");
  $("offLink").textContent = "📥 " + t("of_title");
  $("bugBtn").title = t("br_title");
  $("modalClose").textContent = t("close");
  $("foot").textContent = t("unofficial");
  document.title = t("appTitle");
}

async function loadEdition(ed) {
  App.edition = ed;
  try { localStorage.setItem("hs.edition", ed); } catch {}
  $("edition").value = ed;
  $("status").textContent = t("loading");
  $("status").hidden = false;
  try {
    App.db = await loadDB(ed);
    await applyProxies(App);
    $("status").hidden = true;
    $("dataAt").textContent = App.db.generatedAt ? `｜${t("dataAt")}: ${App.db.generatedAt}` : "";
  } catch (e) {
    App.db = null;
    $("status").textContent = t("loadFail");
    return;
  }
  for (const v of Object.values(App.views)) if (v.onDB) v.onDB();
}

function init() {
  applyTexts();
  App.views = {
    home: new HomeView($("view-home"), App),
    cards: new CardsView($("view-cards"), App),
    deck: new DeckView($("view-deck"), App),
    pack: new PackView($("view-pack"), App),
    prob: new ProbView($("view-prob"), App),
    solo: new BoardView($("view-solo"), App, "solo"),
    battle: new BoardView($("view-battle"), App, "battle"),
  };
  // ダイアログ：右上の ✕、またはダイアログの外を押すと閉じる
  $("modalX").addEventListener("click", () => App.closeModal());
  $("modal").addEventListener("click", e => {
    const r = $("modal").getBoundingClientRect();
    const out = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    if (out && e.target === $("modal")) App.closeModal();
  });
  document.querySelectorAll("#tabs button").forEach(b => b.addEventListener("click", () => {
    App._askDeckStart = b.dataset.tab === "deck";      // 「デッキ作製」を押したときだけ作り方を選ばせる
    App.goto(b.dataset.tab);
    App._askDeckStart = false;
  }));
  try { const lp = localStorage.getItem("hs.play"); if (PLAY.includes(lp)) App.lastPlay = lp; } catch {}
  $("edition").addEventListener("change", e => loadEdition(e.target.value));
  $("bugBtn").addEventListener("click", () => openBugReport(App));
  $("bugLink").addEventListener("click", e => { e.preventDefault(); openBugReport(App); });
  $("offLink").addEventListener("click", e => { e.preventDefault(); openOfflineDialog(App); });
  registerSW();
  $("langBtn").addEventListener("click", () => {
    setLang(lang() === "ja" ? "en" : "ja");
    applyTexts();
    for (const v of Object.values(App.views)) if (v.onLang) v.onLang();
  });
  // 共有URL（#deck=…）で開いたらデッキを読み込む
  const m = location.hash.match(/deck=([^&]+)/);
  let ed = null;
  try { ed = localStorage.getItem("hs.edition"); } catch {}
  const q = new URLSearchParams(location.search).get("ed");
  if (q === "ja" || q === "en") ed = q;
  if (m) {
    const d = decodeDeck(decodeURIComponent(m[1]));
    if (d) { App.deck = d; App._deckFromHash = true; if (d.edition) ed = d.edition; }
  }
  const tabQ = new URLSearchParams(location.search).get("tab");
  loadEdition(ed === "en" ? "en" : "ja").then(() => {
    if (tabQ && (App.views[tabQ] || tabQ === "play")) App.goto(tabQ);
    else if (m) App.goto("deck");
    else App.goto("home");
    if (m) {   // 読み込んだら URL からデッキを外す（再読み込みで作業中のデッキを上書きしないため）
      try { history.replaceState(null, "", location.pathname + location.search.replace(/[?&]ed=(ja|en)/, "").replace(/^&/, "?")); } catch {}
      if (App.db) { App.views.deck.changed(); App.toast(t("fromHash"), 5000); }
    }
  });
}

window.holocaApp = App;   // 動作確認・デバッグ用
/**
 * 入力欄で、ブラウザ・キーボードの自動入力（連絡先の氏名・住所などの候補）を出さない。
 * あとから描かれる入力欄にも効くように、画面の変化を見て付け直す。
 */
const TEXTY = 'input:not([type]),input[type="text"],input[type="search"],textarea';
function noAutofill(root) {
  const list = root.matches && root.matches(TEXTY) ? [root] : [...(root.querySelectorAll ? root.querySelectorAll(TEXTY) : [])];
  for (const el of list) {
    if (el.dataset.naf) continue;
    el.dataset.naf = "1";
    el.setAttribute("autocomplete", "off");
    el.setAttribute("autocorrect", "off");
    el.setAttribute("autocapitalize", "off");
    el.setAttribute("spellcheck", "false");
    el.setAttribute("data-form-type", "other");     // パスワード管理アプリ等にも「個人情報の欄ではない」と伝える
    el.setAttribute("data-lpignore", "true");
    el.setAttribute("data-1p-ignore", "");
    if (!el.name) el.name = "q-" + (el.id || "f") + "-" + Math.random().toString(36).slice(2, 7);   // 「name」などの語で氏名の欄と思われないように
    if (el.type === "search") el.setAttribute("enterkeyhint", "search");
  }
}
noAutofill(document.body);
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) noAutofill(n); })
  .observe(document.body, { childList: true, subtree: true });

init();
