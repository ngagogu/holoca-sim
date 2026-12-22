// カードデータの読み込みと検索
import { t } from "./i18n.js";

export const COLORS = ["white", "green", "red", "blue", "purple", "yellow"];
export const COLOR_HEX = { white: "#f2f2f2", green: "#43b05c", red: "#e0474c", blue: "#3b82f6", purple: "#9b59d0", yellow: "#f2c230", any: "#9aa3ad" };
export const BLOOMS = ["Debut", "1st", "2nd", "Spot"];
export const BASE_RARES = ["C", "U", "R", "RR", "OSR"];
export const RARE_ORDER = ["SEC", "OUR", "UR", "HR", "SY", "SR", "S", "OSR", "RR", "R", "U", "C", "P"];
export const RESTRICTED = { "hBP01-030": 1, "hBP07-101": 1 };   // 制限カード（2026-06-19 施行）。改定時はここを更新

export const SITES = { ja: "https://hololive-official-cardgame.com", en: "https://en.hololive-official-cardgame.com" };

export class CardDB {
  constructor(json, edition) {
    this.edition = edition;
    this.site = json.site || SITES[edition];
    this.generatedAt = json.generated_at || "";
    this.products = json.products || [];
    this.cards = json.cards || [];
    this.prints = json.prints || [];
    this.byNo = new Map();
    this.cards.forEach((c, i) => {
      c._i = i; this.byNo.set(c.no, c);
      for (const sk of c.skills || []) if (sk.kind === "other" && /ステージ|stage/i.test(sk.label || "")) sk.kind = "stage";   // 推しステージスキル
    });
    this.printsByNo = new Map();
    for (const p of this.prints) {
      if (!this.printsByNo.has(p.no)) this.printsByNo.set(p.no, []);
      this.printsByNo.get(p.no).push(p);
    }
    for (const [, list] of this.printsByNo) list.sort((a, b) => rareRank(b.rare) - rareRank(a.rare));   // 基本レアリティを先に
    this.productByCode = new Map(this.products.map(p => [p.code, p]));
    this.cardSets = new Map();
    for (const p of this.prints) {
      if (!this.cardSets.has(p.no)) this.cardSets.set(p.no, new Set());
      p.sets.forEach(s => this.cardSets.get(p.no).add(s));
    }
  }
  get(no) { return this.byNo.get(no); }

  /** プロキシ（発売前カード）を入れ替える。公式に同じ番号があれば公式を優先して入れない。入れなかった番号を返す */
  setProxies(list, images) {
    this.proxyImages = images || {};
    const old = new Set(this.cards.filter(c => c.proxy).map(c => c.no));
    if (old.size) {
      this.cards = this.cards.filter(c => !c.proxy);
      this.prints = this.prints.filter(p => !p.proxy);
      for (const no of old) { this.byNo.delete(no); this.printsByNo.delete(no); this.cardSets.delete(no); }
      this.products = this.products.filter(p => p.code !== "PROXY");
    }
    const skipped = [];
    const add = [];
    for (const raw of list || []) {
      if (!raw || !raw.no) continue;
      if (this.byNo.has(raw.no)) { skipped.push(raw.no); continue; }
      const c = Object.assign({}, raw, { proxy: true });
      const pr = { no: c.no, rare: c.rare || "PX", img: "proxy:" + c.no, id: "", sets: ["PROXY"], proxy: true };
      this.cards.push(c); this.prints.push(pr);
      this.byNo.set(c.no, c); this.printsByNo.set(c.no, [pr]); this.cardSets.set(c.no, new Set(["PROXY"]));
      add.push(c);
    }
    if (add.length) this.products.push({ code: "PROXY", cat: "PROXY", name: "プロキシ / Proxy", date: "9999-12-31", count: add.length });
    this.productByCode = new Map(this.products.map(p => [p.code, p]));
    return skipped;
  }
  basePrint(no) {
    const list = this.printsByNo.get(no) || [];
    return list.find(p => BASE_RARES.includes(p.rare)) || list[0] || null;
  }
  /** そのカードの全レアリティ（基本レアリティが先） */
  printsOf(no) { return this.printsByNo.get(no) || []; }
  /** デッキで選んだレアリティ（art: { カード番号: 画像のパス }）。無ければ基本レアリティ */
  printFor(no, art) {
    const want = art && art[no];
    return (want && this.printsOf(no).find(p => p.img === want)) || this.basePrint(no);
  }
  img(printOrNo) {
    const p = typeof printOrNo === "string" ? this.basePrint(printOrNo) : printOrNo;
    if (p && p.img && p.img.startsWith("proxy:")) return (this.proxyImages || {})[p.no] || "";
    return p && p.img ? (p.img.startsWith("http") ? p.img : this.site + p.img) : "";
  }
  detailUrl(no) {
    if ((this.get(no) || {}).proxy) return "";
    const p = this.basePrint(no);
    return p && p.id ? `${this.site}/cardlist/?id=${p.id}` : `${this.site}/cardlist/`;
  }
  search(f = {}) {
    const q = norm(f.q || "");
    const words = q ? q.split(/\s+/).filter(Boolean) : [];
    const textToo = f.text !== false;      // カード名だけでなく、効果テキスト・タグ・種類も検索する
    const nameHit = new Set();
    const list = this.cards.filter(c => {
      if (f.type) {
        if (f.type === "buzz") { if (!c.buzz) return false; }
        else if (f.type.startsWith("sub_")) { if (c.type !== "support" || c.sub !== f.type.slice(4)) return false; }
        else if (c.type !== f.type) return false;
      }
      if (f.color) {
        if (f.color === "colorless") { if ((c.color || []).length) return false; }
        else if (!(c.color || []).includes(f.color)) return false;
      }
      if (f.bloom && c.bloom !== f.bloom) return false;
      if (f.set && !(this.cardSets.get(c.no) || new Set()).has(f.set)) return false;
      if (words.length) {
        const head = norm(c.name + " " + c.no + " " + (c.tags || []).join(" "));
        if (words.every(w => head.includes(w))) { nameHit.add(c); return true; }
        if (!textToo) return false;
        const hay = head + " " + norm(cardText(c) + " " + typeLabel(c) + " " + (c.bloom || "") + " " + (c.typeLabel || ""));
        if (!words.every(w => hay.includes(w))) return false;
      }
      return true;
    });
    // 名前・番号・タグで当たったカードを先に、テキストで当たったカードを後に並べる
    if (!words.length) return list;
    return [...list.filter(c => nameHit.has(c)), ...list.filter(c => !nameHit.has(c))];
  }
}

/** 弾の表示名（長すぎる名前は短くする。選択肢が画面からはみ出さないように） */
export function prodLabel(p, max = 26) {
  let n = (p.name || "").replace(/^【[^】]*】\s*/, "").replace(/hololive OFFICIAL CARD GAME\s*/i, "").trim() || p.name || "";
  if (n.length > max) n = n.slice(0, max - 1) + "…";
  return `${p.code}｜${n}`;
}

export function rareRank(r) { const i = RARE_ORDER.indexOf(r); return i < 0 ? -1 : i; }

// ひらがな⇔カタカナ・全角半角・大文字小文字をそろえる
export function norm(s) {
  return (s || "").normalize("NFKC").toLowerCase()
    .replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

export function cardText(c) {
  const parts = [];
  (c.skills || []).forEach(s => parts.push(s.name, s.text));
  (c.keywords || []).forEach(k => parts.push(k.name, k.text));
  (c.arts || []).forEach(a => parts.push(a.name, a.text));
  if (c.extra) parts.push(c.extra);
  if (c.text) parts.push(c.text);
  return parts.join(" ");
}

export function typeLabel(c) {
  if (c.type === "support") return t("support") + (c.sub ? "・" + t("sub_" + c.sub) : "") + (c.limited ? "・LIMITED" : "");
  if (c.type === "holomem") return (c.buzz ? t("buzz") + " " : "") + t("holomem");
  return t(c.type);
}

export function colorName(col) { return col === "any" ? t("any") : t(col); }

export function colorDots(cols) {
  return (cols || []).map(c => `<i class="dot" style="--c:${COLOR_HEX[c] || "#888"}" title="${colorName(c)}"></i>`).join("");
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

// カードの名前で「〈名前〉としても扱う」を含めた名前の集合
export function namesOf(c) {
  const s = new Set([c.name]);
  const ex = c.extra || "";
  if (/としても扱う|also regarded as/i.test(ex)) for (const m of ex.matchAll(/〈([^〉]+)〉/g)) s.add(m[1]);
  return s;
}

const cache = {};
export async function loadDB(edition) {
  if (cache[edition]) return cache[edition];
  const res = await fetch(`data/${edition}/cards.json`, { cache: "no-cache" });
  if (!res.ok) throw new Error(res.status);
  const db = new CardDB(await res.json(), edition);
  cache[edition] = db;
  return db;
}

let rates = null;
export async function loadRates() {
  if (rates) return rates;
  try { rates = await (await fetch("pack_rates.json", { cache: "no-cache" })).json(); }
  catch { rates = { default: { packSize: 8, packsPerBox: 12, slots: [], hits: {} }, sets: {} }; }
  return rates;
}

// カード画像（読めないときは文字のカードにする）
/**
 * カード画像の読み込みに失敗したら、少し待って取り直す（最大3回）。
 * 一度に多くの画像を読むとき・通信が不安定なとき・公式に画像が上がる前の失敗が残っているときの対策。
 */
if (typeof window !== "undefined") {
  window.__imgRetry = img => {
    const base = img.dataset.src || img.getAttribute("src") || "";
    const n = +(img.dataset.retry || 0);
    if (n >= 3 || base.startsWith("data:") || base.startsWith("blob:")) { img.remove(); return; }
    img.dataset.src = base;
    img.dataset.retry = String(n + 1);
    img.style.visibility = "hidden";        // 取り直す間は文字の表示を見せる
    setTimeout(() => {
      if (!img.isConnected) return;
      img.loading = "eager";
      img.src = base + (base.includes("?") ? "&" : "?") + "r=" + (n + 1) + Date.now().toString(36).slice(-4);
    }, 800 * (n + 1) + Math.random() * 500);
  };
  // 通信が戻ったら、表示できていない画像をもう一度読む
  window.addEventListener("online", () => document.querySelectorAll(".cimg img").forEach(im => { if (!im.complete || !im.naturalWidth) { im.dataset.retry = "0"; window.__imgRetry(im); } }));
}

/**
 * デッキ構築の「サポート → 汎用」に出すカード（どのデッキにも入れやすいサポート。LIMITEDも含む）。
 * カード名（日本語版）とカード番号の両方で判定する。名前の一致で再録の別番号も含まれ、英語版は番号で判定する。
 * 追加・削除するときは、この一覧を書き換える。
 */
export const GENERIC_SUPPORTS = [
  ["ふつうのパソコン", "hBP01-104"], ["フレンドリーパソコン", "hBP05-074"], ["じゃあ敵だね", "hBP01-108"],
  ["みっころね24", "hBP02-084"], ["凸待ち", "hBP03-088"], ["み俺恥", "hBP05-079"],
  ["SorAZセレブレーション", "hBP05-080"], ["ブルームステージ", "hBP06-090"], ["ギリわるロボ", "hBP07-094"],
  ["ブヒー！", "hBP07-099"], ["クリエイターパソコン", "hBP08-091"], ["パパは仕事を辞める", "hBP08-094"],
  ["破滅の呪文", "hBP08-095"], ["応援するホロリス", "hBP09-093"], ["コンビプレイ", "hBP09-097"],
  ["スイカバブル", "hBP09-098"], ["春先のどか", "hSD01-016"], ["マネちゃん", "hSD01-017"],
  ["サブパソコン", "hSD01-018"], ["holoAN", "hSD14-010"], ["ステラ", "hSD17-010"],
];
const GEN_NAMES = new Set(GENERIC_SUPPORTS.map(x => x[0].normalize("NFKC")));
const GEN_NOS = new Set(GENERIC_SUPPORTS.map(x => x[1]));
export function isGeneric(c) {
  return !!c && c.type === "support" && (GEN_NOS.has(c.no) || GEN_NAMES.has(String(c.name || "").normalize("NFKC")));
}
/** 汎用の表示順（一覧の順） */
export function genericOrder(c) {
  const nm = String(c.name || "").normalize("NFKC");
  const i = GENERIC_SUPPORTS.findIndex(x => x[1] === c.no || x[0].normalize("NFKC") === nm);
  return i < 0 ? 999 : i;
}

export function cardImgHTML(db, no, opts = {}) {
  const c = db.get(no);
  const src = opts.print ? db.img(opts.print) : opts.art && opts.art[no] ? db.img(db.printFor(no, opts.art)) : db.img(no);
  const name = c ? c.name : no;
  const alt = esc(name);
  const fallback = c ? fallbackHTML(c) : esc(no);
  return `<div class="cimg ${opts.cls || ""}" data-no="${esc(no)}">${src ? `<img loading="lazy" decoding="async" src="${esc(src)}" alt="${alt}" referrerpolicy="no-referrer" onload="this.style.visibility=''" onerror="window.__imgRetry?__imgRetry(this):this.remove()">` : ""}<div class="fb">${fallback}</div>${c && c.proxy ? `<span class="pxb">PROXY</span>` : ""}</div>`;
}

function fallbackHTML(c) {
  const top = c.type === "holomem" ? `${c.bloom || ""} HP${c.hp || ""}` : c.type === "oshi" ? `LIFE ${c.life}` : typeLabel(c);
  return `<b>${esc(c.name)}</b><small>${esc(top)}</small><span class="fbdots">${colorDots(c.color)}</span><small>${esc(c.no)}</small>`;
}

export function cardDetailHTML(db, no) {
  const c = db.get(no);
  if (!c) return esc(no);
  const row = (k, v) => v ? `<tr><th>${esc(k)}</th><td>${v}</td></tr>` : "";
  let h = `<div class="detail"><div class="dimg">${cardImgHTML(db, no)}</div><div class="dtxt">`;
  h += `<h3>${esc(c.name)}</h3><p class="muted">${esc(c.no)}　${esc(typeLabel(c))}</p><table>`;
  h += row(t("life"), c.life);
  h += row(t("hp"), c.hp);
  h += row(t("bloomLv"), esc(c.bloom));
  if (c.color) h += row(t("colorLbl"), colorDots(c.color) + " " + esc((c.color || []).map(colorName).join("")));
  if (c.baton) h += row(t("baton"), colorDots(c.baton));
  h += row(t("tags"), esc((c.tags || []).join(" ")));
  h += `</table>`;
  for (const s of c.skills || []) {
    h += `<div class="blk"><b>${esc(s.kind === "sp" ? t("spSkill") : s.kind === "oshi" ? t("oshiSkill") : s.kind === "stage" ? t("stageSkill") : s.label)}</b>${s.kind === "stage" ? "" : ` [${esc(s.cost)}]`} <b>${esc(s.name)}</b> ${s.limit ? `<small>(${s.limit === "turn" ? "1/Turn" : "1/Game"})</small>` : ""}<p>${nl(s.text)}</p></div>`;
  }
  for (const k of c.keywords || []) h += `<div class="blk"><b>${esc(t("kw_" + k.kind))}</b> <b>${esc(k.name)}</b><p>${nl(k.text)}</p></div>`;
  for (const a of c.arts || []) {
    h += `<div class="blk"><b>${esc(t("arts"))}</b> ${colorDots(a.cost)} <b>${esc(a.name)}</b> ${a.dmg}${a.plus ? "+" : ""}`;
    if (a.tokkou && a.tokkou.length) h += ` <small>${esc(t("tokkou"))}: ${a.tokkou.map(x => colorName(x.color) + "+" + x.val).join(" ")}</small>`;
    h += `${a.text ? `<p>${nl(a.text)}</p>` : ""}</div>`;
  }
  if (c.extra) h += `<div class="blk"><b>${esc(t("extra"))}</b><p>${nl(c.extra)}</p></div>`;
  if (c.text) h += `<div class="blk"><p>${nl(c.text)}</p></div>`;
  h += c.proxy ? `<p class="small muted">PROXY｜${esc(t("proxyNote"))}</p></div></div>` : `<p><a href="${esc(db.detailUrl(no))}" target="_blank" rel="noopener noreferrer">${esc(t("officialDetail"))}</a></p></div></div>`;
  return h;
}

function nl(s) { return esc(s).replace(/\n/g, "<br>"); }
