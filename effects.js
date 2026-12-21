// カードテキストの自動処理（日本語版）
// テキストを文に分け、よくある型を「手順」に変換して、対象はプレイヤーが選ぶ。
// 判定できない条件はプレイヤーに確認し、変換できない文は「手動で処理」として表示する。
// 画面に依存しない（ui を渡して動かす）。Node でも動く。

/** 実行中の盤面（フィルターが推しの色などを見るため） */
const NOW = { g: null, pi: 0, chosen: null };
const COLOR_JA = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" };
const COLOR_RE = "(白|緑|赤|青|紫|黄)";
const SUB_JA = { ファン: "fan", マスコット: "mascot", ツール: "tool", イベント: "event", アイテム: "item", スタッフ: "staff" };

export function normText(s) {
  return String(s || "").normalize("NFKC").replace(/：/g, ":").replace(/[ \t]+/g, " ").replace(/ *\n[\s]*/g, "\n").trim();
}

/** 文に分ける（「。」と改行。カッコの中の「。」では切らない） */
export function sentences(text) {
  const out = [];
  for (const para of normText(text).split(/\n+/)) {
    let cur = "", depth = 0;
    for (const ch of para) {
      cur += ch;
      if (ch === "(" || ch === "（") depth++;
      if (ch === ")" || ch === "）") depth = Math.max(0, depth - 1);
      if (ch === "。" && depth === 0) { out.push(cur.trim()); cur = ""; }
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out.filter(Boolean);
}

// ------------------------------------------------------------ 対象カードの条件（「#歌を持つDebutホロメン」など）
export function parseFilter(phrase) {
  let s = phrase.trim().replace(/^自分の/, "");
  const alts = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1).split("か") : [s];
  const preds = alts.map(one).filter(Boolean);
  if (!preds.length) return null;
  return c => preds.some(p => p(c));
  function one(a) {
    a = a.trim();
    const conds = [];
    if (/Buzz以外の/.test(a)) { conds.push(c => !c.buzz); a = a.replace(/Buzz以外の/, ""); }
    const nm = a.match(/カード名に「([^」]+)」を含む/);
    if (nm) { const w = nm[1]; conds.push(c => (c.name || "").includes(w)); a = a.replace(nm[0], ""); }
    if (/^自分の推しホロメンと同色の/.test(a)) { conds.push(c => { const o = NOW.g && NOW.g.def(NOW.g.P(NOW.pi).oshi); return !!o && (c.color || []).some(x => (o.color || []).includes(x)); }); a = a.replace(/^自分の推しホロメンと同色の/, ""); }
    if (/^選んだホロメンと同色の/.test(a)) { conds.push(c => { const h = NOW.g && NOW.chosen && NOW.g.findH(NOW.chosen); const d = h && NOW.g.top(h.h); return !!d && (c.color || []).some(x => (d.color || []).includes(x)); }); a = a.replace(/^選んだホロメンと同色の/, ""); }
    const ex = a.match(/エクストラ「([^」]+)」を持つ/);
    if (ex) { const want = ex[1]; conds.push(c => (c.extra || "").includes(want) || (/何枚でも/.test(want) && !!c.any)); a = a.replace(ex[0], ""); }
    const tags = [...a.matchAll(/#([^\s#を]+)を持つ/g)].map(m => "#" + m[1]);
    a = a.replace(/#[^\s#を]+を持つ/g, "");
    const names = [...a.matchAll(/〈([^〉]+)〉/g)].map(m => m[1]);
    a = a.replace(/〈[^〉]+〉/g, "");
    for (const t of tags) conds.push(c => (c.tags || []).includes(t));
    if (names.length) conds.push(c => names.some(n => c.name === n || (c.extra || "").includes("〈" + n + "〉")));
    const col = a.match(/^(白|緑|赤|青|紫|黄)/);
    if (col) { conds.push(c => (c.color || []).includes(COLOR_JA[col[1]])); a = a.slice(1); }
    const bl = a.match(/^(Debut|1st|2nd|Spot|Buzz)/);
    if (bl) { const b = bl[1]; conds.push(c => c.type === "holomem" && (b === "Buzz" ? c.buzz : c.bloom === b)); a = a.slice(b.length); }
    a = a.replace(/以外の/, "");
    if (/^ホロメン/.test(a)) conds.push(c => c.type === "holomem");
    else if (/^エール/.test(a)) conds.push(c => c.type === "cheer");
    else if (/^サポート/.test(a)) conds.push(c => c.type === "support");
    else if (SUB_JA[a.replace(/[^ァ-ヶー]/g, "")]) { const sub = SUB_JA[a.replace(/[^ァ-ヶー]/g, "")]; conds.push(c => c.type === "support" && c.sub === sub); }
    else if (/^LIMITED/.test(a)) conds.push(c => !!c.limited);
    else if (/^(カード)?$/.test(a)) { /* 何でも（名前やタグだけの指定） */ }
    else if (!names.length && !tags.length) return null;   // 分からない
    return c => conds.every(f => f(c));
  }
}

// ------------------------------------------------------------ ステージのホロメンの指定（「自分のセンターホロメン」「相手のバックホロメン1人」など）
export function parseHolo(phrase) {
  let s = phrase.trim();
  const out = { side: "me", pos: null, filter: null, n: 1, all: false, both: null, chosen: false, self: false, exclDebut: false };
  if (/^このホロメン/.test(s)) { out.self = true; return out; }
  if (/^(選んだ|その)ホロメン/.test(s)) { out.chosen = true; return out; }
  if (s.startsWith("相手の")) { out.side = "opp"; s = s.slice(3); } else if (s.startsWith("自分の")) s = s.slice(3);
  s = s.replace(/^ステージの/, "");
  const nm = s.match(/(\d+)人$/); if (nm) { out.n = +nm[1]; s = s.slice(0, -nm[0].length); }
  if (/全員$/.test(s)) { out.all = true; s = s.replace(/全員$/, ""); }
  if (/Debut以外の/.test(s)) { out.exclDebut = true; s = s.replace(/Debut以外の/, ""); }
  s = s.replace(/どちらか$/, "");
  const both = s.match(/\[?(センター|コラボ|バック)ホロメン(と|か)(センター|コラボ|バック)ホロメン\]?$/);
  if (both) {
    out.pos = [POSMAP[both[1]], POSMAP[both[3]]]; out.both = both[2] === "と";
    s = s.slice(0, -both[0].length);
  } else {
    const pm = s.match(/(センター|コラボ|バック)?ホロメン$/);
    if (pm) { if (pm[1]) out.pos = [POSMAP[pm[1]]]; s = s.slice(0, -pm[0].length); }
    else if (/〈[^〉]+〉$/.test(s)) { /* 〈名前〉だけ */ }
    else return null;
  }
  // 残り：色・タグ・名前
  s = s.trim();
  if (s) {
    const col = s.match(/(白|緑|赤|青|紫|黄)$/);
    if (col) s = s.slice(0, -1);
    const f = s ? parseFilter(s + (s.endsWith("〉") ? "" : "ホロメン")) : null;
    out.filter = c => (!col || (c.color || []).includes(COLOR_JA[col[1]])) && (!f || f(c));
    if (s && !f) return null;
  }
  return out;
}
const POSMAP = { センター: "center", コラボ: "collab", バック: "back" };
const ZONE_JA = { deck: "デッキ", archive: "アーカイブ", holopower: "ホロパワー", cheerDeck: "エールデッキ", hand: "手札" };

// ------------------------------------------------------------ 文 → 手順
/**
 * 1文を手順に変換する。
 * 戻り値: { steps:[...] } または null（分からない）
 */
export function compileSentence(raw) {
  let s = normText(raw).replace(/^(そして|その後|さらに)、?/, "").replace(/^■/, "").replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
  if (!s) return { steps: [] };
  // 情報だけの文（自動処理しないが、手動扱いにもしない）
  if (/^LIMITED/.test(s) || /しか付けられない|だけに付けられ|何枚でも付けられる|1枚だけ付けられる/.test(s)) return { steps: [] };
  if (/^◆/.test(s)) return { steps: [{ t: "passiveHeader", text: s }] };
  if (/^(この(ツール|マスコット|ファン)が付いている(ホロメン|〈[^〉]+〉)の(アーツ|HP)\+\d+。)$/.test(s)) return { steps: [] };   // 常時（エンジン側で計算）
  if (/はターンに\d+回しか使えない。$/.test(s)) return { steps: [] };
  if (/^ただし、数える枚数は(\d+)枚まで。$/.test(s)) return { steps: [{ t: "capCount", n: +RegExp.$1 }] };
  if (/^ただし、ダウンしても相手のライフは減らない。$/.test(s)) return { steps: [{ t: "noLifeLast" }] };
  if (/^ただし、特殊ダメージは除く。$/.test(s)) return { steps: [] };

  // 使用条件「このカードは、…でなければ使えない。」
  let m = s.match(/^このカードは、(.+)をアーカイブしなければ使えない。$/);
  if (m) { const cost = parseCost(m[1] + "をアーカイブ"); if (cost) return { steps: [{ t: "mustCost", cost, text: m[1] }] }; }
  m = s.match(/^このカードは、(.+)でなければ使えない。$/);
  if (m) return { steps: [{ t: "require", cond: parseCond(m[1]), text: m[1] }] };

  // 条件のあとに任意のコストが続く文（「…の時、…付け替えられる:このアーツ+30。」）
  m = s.match(/^(.+?)(?:なら|の時|時)、(.+?(?:できる|られる):.+)$/);
  if (m && !/^このターンの間/.test(s)) {
    const r = compileSentence(m[2]);
    if (r) return { steps: [{ t: "if", cond: parseCond(m[1]), text: m[1], then: r.steps }] };
  }
  // 使うタイミングの説明（使った時点で満たしている）
  m = s.match(/^(.+?)(?:に|で)?使える:(.+)$/);
  if (m) return compileSentence(m[2]);
  // 「〜することで、〜」：コストを払って効果（払わなくてもよい）
  m = s.match(/^(.+?)(?:する)?ことで、(.+)$/);
  if (m) { const cost = parseCost(m[1]); const rest = compileSentence(m[2]); if (cost && rest) return { steps: [{ t: "optCost", cost, text: m[1], then: rest.steps }] }; }
  // 任意のコスト「…できる:…」「…付け替えられる:…」
  m = s.match(/^(.+?)(?:できる|られる):(.+)$/);
  if (m) {
    const cost = parseCost(m[1]);
    const rest = compileSentence(m[2]);
    if (cost && rest) return { steps: [{ t: "optCost", cost, text: m[1], then: rest.steps }] };
    if (rest) return { steps: [{ t: "optCost", cost: null, text: m[1], then: rest.steps }] };
    return null;
  }
  // サイコロ
  m = s.match(/^サイコロを(\d+)回振(る|れる)[:。](.*)$/);
  if (m) {
    const opt = m[2] === "れる";
    const after = m[3] ? compileDiceBranches(m[3]) : null;
    return { steps: [{ t: "dice", n: +m[1], optional: opt, branches: after }] };
  }
  m = s.match(/^(?:出た目が)?((?:奇数|偶数|\d+以上|\d+以下|\d+)(?:か(?:奇数|偶数|\d+以上|\d+以下|\d+))*)(?:の時|なら|の場合)、(.+)$/);
  if (m) { const r = compileSentence(m[2]); if (r) return { steps: [{ t: "diceIf", test: m[1], then: r.steps }] }; return null; }

  // 条件「…なら、…」「…時、…」
  m = s.match(/^(.+?)(?:なら|時|場合)、(.+)$/);
  if (m && !/^このターンの間/.test(s)) {
    const r = compileSentence(m[2]);
    if (r) return { steps: [{ t: "if", cond: parseCond(m[1]), text: m[1], then: r.steps }] };
    return null;
  }

  // ドロー
  m = s.match(/^自分のデッキを(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "draw", n: +m[1] }] };
  m = s.match(/^自分のデッキを(\d+)枚引(?:いた後|き)、(?:自分の)?手札(\d+)枚を(アーカイブする|ホロパワーにする|デッキの下に戻す)。$/);
  if (m) return { steps: [{ t: "draw", n: +m[1] }, { t: "handTo", n: +m[2], to: { アーカイブする: "archive", ホロパワーにする: "holopower", デッキの下に戻す: "deckBottom" }[m[3]] }] };
  // デッキから探す
  m = s.match(/^自分のデッキから、(.+?)(\d+)枚(?:まで)?を(?:公開し、)?(手札に加える|ステージに出(?:す|せる)|(.+?)に付ける)。$/);
  if (m) {
    const f = parseFilter(m[1].replace(/^(Debut|1st|2nd|Spot)ホロメンの(〈[^〉]+〉)$/, "$1$2")); if (!f) return null;
    const to = m[3] === "手札に加える" ? "hand" : m[3].startsWith("ステージに出") ? "stage" : "attach";
    const holo = to === "attach" ? parseHolo(m[4]) : null;
    if (to === "attach" && !holo) return null;
    return { steps: [{ t: "search", from: "deck", filter: f, n: +m[2], to, holo, desc: m[1] }] };
  }
  m = s.match(/^自分のデッキから、(.+?)を好きな枚数公開し、手札に加える。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "search", from: "deck", filter: f, n: 99, to: "hand", desc: m[1] }] }; }
  // 上から見る
  m = s.match(/^自分の(デッキ|ホロパワー|エールデッキ)の上から(\d+)枚を(見る|公開する)。$/);
  if (m) return { steps: [{ t: "look", zone: { デッキ: "deck", ホロパワー: "holopower", エールデッキ: "cheerDeck" }[m[1]], n: +m[2] }] };
  if (/^公開したカードを手札に加える。$/.test(s)) return { steps: [{ t: "restLooked", to: "hand" }] };
  if (/^公開したカードをデッキに戻してシャッフルする。$/.test(s)) return { steps: [{ t: "restLooked", to: "keep" }, { t: "shuffle", zone: "deck" }] };
  m = s.match(/^残ったエールを(?:好きな順で)?エールデッキの(下|上)に戻す。$/);
  if (m) return { steps: [{ t: "restLooked", to: m[1] === "下" ? "cheerDeckBottom" : "cheerDeckTop" }] };
  m = s.match(/^自分のアーカイブの(.+?)(\d+)(?:~(\d+))?枚をデッキに戻してシャッフルする。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "search", from: "archive", filter: f, n: +(m[3] || m[2]), min: +m[2], to: "deckBottom", desc: m[1] }, { t: "shuffle", zone: "deck" }] }; }
  if (/^自分のホロパワーを見る。$/.test(s)) return { steps: [{ t: "look", zone: "holopower", n: 99 }] };
  m = s.match(/^その中から、?(.+?)を好きな枚数公開し、(?:公開した.+?を)?手札に加える。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "pickLooked", filter: f, n: 99, to: "hand", desc: m[1] }] }; }
  m = s.match(/^その中から、?(.*?)(\d+)枚(まで)?を(?:公開し、)?手札に加える。$/);
  if (m) { const f = m[1] ? parseFilter(m[1]) : (() => true); if (f) return { steps: [{ t: "pickLooked", filter: f, n: +m[2], to: "hand", must: !m[1] && !m[3], desc: m[1] || "カード" }] }; }
  m = s.match(/^残ったカードを(?:好きな順で)?(デッキの下|デッキの上|ホロパワー)に戻す。$/);
  if (m) return { steps: [{ t: "restLooked", to: m[1] === "デッキの下" ? "deckBottom" : m[1] === "デッキの上" ? "deckTop" : "holopower" }] };
  if (/^残ったカードをアーカイブする。$/.test(s)) return { steps: [{ t: "restLooked", to: "archive" }] };
  if (/^公開したカードをアーカイブする。$/.test(s)) return { steps: [{ t: "restLooked", to: "archive" }] };
  m = s.match(/^(デッキ|エールデッキ|ホロパワー)をシャッフルする。$/);
  if (m) return { steps: [{ t: "shuffle", zone: { デッキ: "deck", エールデッキ: "cheerDeck", ホロパワー: "holopower" }[m[1]] }] };
  // ホロパワー
  m = s.match(/^自分のデッキの上から(\d+)枚をホロパワーにする。$/);
  if (m) return { steps: [{ t: "topTo", n: +m[1], to: "holopower" }] };
  m = s.match(/^(?:自分の)?手札(\d+)枚をホロパワーにする。$/);
  if (m) return { steps: [{ t: "handTo", n: +m[1], to: "holopower" }] };
  m = s.match(/^自分のデッキの上から(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "topTo", n: +m[1], to: "archive" }] };
  m = s.match(/^(?:自分の)?手札(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "handTo", n: +m[1], to: "archive" }] };
  // ダウンしたホロメンを手札に戻す（「アーカイブするかわりに手札に戻す」も同じ扱い）
  m = s.match(/^このホロメン(?:をアーカイブするかわりに|を)?(?:、)?手札に戻(す|せる)。$/) || s.match(/^このホロメンをアーカイブするかわりに手札に戻(す|せる)。$/);
  if (m) return { steps: [{ t: "returnDowned", all: true, optional: m[1] === "せる" }] };
  m = s.match(/^(?:このホロメン|そのホロメン)を含め重なっているホロメン(?:の中から(\d+)枚|すべて)を手札に戻(す|せる)。$/);
  if (m) return { steps: [{ t: "returnDowned", n: m[1] ? +m[1] : 99, optional: m[2] === "せる" }] };
  // 推しスキルのコストでアーカイブしたホロパワーから選ぶ
  m = s.match(/^この能力でホロパワーからアーカイブしたカードの中から(\d+)枚を手札に加える。$/);
  if (m) return { steps: [{ t: "pickPaid", n: +m[1] }] };
  // アーカイブから
  m = s.match(/^自分のアーカイブの(.+?)(\d+)枚をステージに出(す|せる)。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "search", from: "archive", filter: f, n: +m[2], to: "stage", optional: m[3] === "せる", desc: m[1] }] }; }
  m = s.match(/^自分のアーカイブの(.+?)(\d+)枚を手札に(戻す|戻せる|加える)。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "search", from: "archive", filter: f, n: +m[2], to: "hand", optional: m[3] === "戻せる", desc: m[1] }] }; }
  // エールを送る
  m = s.match(/^自分のエールデッキから、(.+?)(\d+)枚を、?(.+?)に送る。$/);
  if (m) { const f = parseFilter(m[1]); const h = parseHolo(m[3]); if (f && h) return { steps: [{ t: "cheer", from: "cheerDeck", filter: f, n: +m[2], holo: h }] }; }
  m = s.match(/^自分のエールデッキの上から(\d+)枚を、?(.+?)に送(る|れる)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [m[3] === "れる" ? { t: "optCost", cost: null, text: "エールデッキの上からエールを送る", then: [{ t: "cheer", from: "cheerTop", n: +m[1], holo: h }] } : { t: "cheer", from: "cheerTop", n: +m[1], holo: h }] }; }
  m = s.match(/^自分のアーカイブの(.*?)エール(\d+)枚を、?(.+?)に送(る|れる)。$/);
  if (m) {
    const h = parseHolo(m[3]);
    const col = m[1].match(COLOR_RE);
    if (h) return { steps: [{ t: "cheer", from: "archive", filter: c => c.type === "cheer" && (!col || (c.color || []).includes(COLOR_JA[col[1]])), n: +m[2], holo: h, optional: m[4] === "れる" }] };
  }
  m = s.match(/^自分のアーカイブのエールを(.+?)に好きな枚数送る。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "cheer", from: "archive", filter: c => c.type === "cheer", n: 99, holo: h }] }; }
  // アーツ
  m = s.match(/^このターンの間、(.+?)(?:1人|1枚)につき、(.+?)のアーツ\+(\d+)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "artsMod", holo: h, v: +m[3], per: m[1] }] }; }
  m = s.match(/^このターンの間、(.+?)のアーツ\+(\d+)。$/);
  if (m) {
    const h = parseHolo(m[1]); if (!h) return null;
    return { steps: [{ t: "artsMod", holo: h, v: +m[2] }] };
  }
  m = s.match(/^このアーツ\+(\d+)。$/);
  if (m) return { steps: [{ t: "artsPlus", v: +m[1] }] };
  m = s.match(/^(.+?)(\d+)(枚|人)?につき、このアーツ\+(\d+)。$/);
  if (m) return { steps: [{ t: "artsPer", what: m[1], v: +m[4] }] };
  // ステージのホロメンを選ぶ
  m = s.match(/^((?:自分|相手)の.+?)を選ぶ。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "choose", holo: h }] }; }
  // 数に応じた特殊ダメージ・アーツ+
  m = s.match(/^(相手の.+?)に、(.+?)(?:1人|1枚)?につき、特殊ダメージ(\d+)を与える。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "special", holo: h, v: +m[3], per: m[2] }] }; }
  m = s.match(/^このターンの間、(.+?)(?:1人|1枚)につき、(.+?)のアーツ\+(\d+)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "artsMod", holo: h, v: +m[3], per: m[1] }] }; }
  m = s.match(/^ただし、数える(?:人数|枚数)は(\d+)(?:人|枚)まで。$/);
  if (m) return { steps: [{ t: "capCount", n: +m[1] }] };
  // 特殊ダメージ
  m = s.match(/^(相手の.+?)に特殊ダメージ(\d+)を与える(?:\((?:ダウンしても相手のライフは減らない)\)|（ダウンしても相手のライフは減らない）)?。$/);
  if (m) {
    const h = parseHolo(m[1]); if (!h) return null;
    return { steps: [{ t: "special", holo: h, v: +m[2], noLife: /ライフは減らない/.test(s) }] };
  }
  // 回復
  m = s.match(/^(.+?)のHP(\d+)回復。$/) || s.match(/^(.+?)のHPすべて回復。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "heal", holo: h, v: m[2] ? +m[2] : 9999 }] }; }
  // 交代
  if (/^相手のセンターホロメンとバックホロメン1人を交代させる。$/.test(s)) return { steps: [{ t: "swapOpp" }] };
  m = s.match(/^このホロメンを(バック|センター|コラボ)ポジションに移動(する|できる)。$/);
  if (m) return { steps: [{ t: "moveSelf", pos: POSMAP[m[1]], optional: m[2] === "できる" }] };
  if (/^自分のセンターホロメンと(?:お休みしていない)?バックホロメン1人を交代させる。$/.test(s)) return { steps: [{ t: "swapOwn" }] };
  // エールまわり
  m = s.match(/^自分のアーカイブのエール(\d+)(?:~(\d+))?枚をエールデッキに戻(す|せる)。$/);
  if (m) return { steps: [{ t: "search", from: "archive", filter: c => c.type === "cheer", n: +(m[2] || m[1]), min: m[3] === "せる" ? 0 : +m[1], to: "cheerDeckBottom", desc: "エール" }, { t: "shuffle", zone: "cheerDeck" }] };
  if (/^このホロメンのエールすべてをアーカイブする。$/.test(s)) return { steps: [{ t: "selfCheerAll", to: "archive" }] };
  m = s.match(/^自分のステージのエール(\d+)(?:~(\d+))?枚を、?(?:選び、)?(.+?)に(?:割り振って)?付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[3]); if (h) return { steps: [{ t: "moveCheer", from: "stage", n: +(m[2] || m[1]), holo: h, optional: m[4] === "られる" }] }; }
  m = s.match(/^自分のアーカイブのエール1枚ずつを、(.+?)(?:(\d+)~)?(\d+)人(?:ずつ)?に送(る|れる)。$/);
  if (m) { const h = parseHolo(m[1] + "1人"); if (h) return { steps: [{ t: "cheerEach", from: "archive", holo: h, max: +m[3], optional: m[4] === "れる" }] }; }
  m = s.match(/^その中から、(.+?)(\d+)枚をアーカイブする。$/);
  if (m) { const f = m[1] === "" ? (() => true) : parseFilter(m[1]); if (f) return { steps: [{ t: "pickLooked", filter: f, n: +m[2], to: "archive", must: true, desc: m[1] || "カード" }] }; }
  m = s.match(/^その中から、(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "pickLooked", filter: () => true, n: +m[1], to: "archive", must: true, desc: "カード" }] };
  m = s.match(/^その中から、エール(\d+)枚を公開し、(.+?)に送る。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "lookedCheer", n: +m[1], holo: h }] }; }
  m = s.match(/^自分のデッキから、(.+?)(\d+)(?:~(\d+))?枚をアーカイブ(する|できる)。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "search", from: "deck", filter: f, n: +(m[3] || m[2]), to: "archive", optional: m[4] === "できる", desc: m[1] }] }; }
  m = s.match(/^自分のお休みしている(.+?)(\d+)人をアクティブにする。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "unrest", filter: f, n: +m[2] }] }; }
  m = s.match(/^このターンの間、(.+?)の(アーツ|バトンタッチ)に必要な無色(?:エール)?-(\d+)。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "costMod", holo: h, kind: m[2] === "アーツ" ? "arts" : "baton", v: +m[3] }] }; }
  m = s.match(/^自分の手札(\d+)枚をデッキの下に戻す。$/);
  if (m) return { steps: [{ t: "handTo", n: +m[1], to: "deckBottom" }] };
  if (/^このアーツは、相手のセンターホロメンしか対象にできない。$/.test(s)) return { steps: [] };   // エンジンが対象を制限する
  // その他よくある型
  m = s.match(/^自分のデッキの上から(\d+)枚をアーカイブできる。$/);
  if (m) return { steps: [{ t: "optCost", cost: null, text: `デッキの上から${m[1]}枚をアーカイブ`, then: [{ t: "topTo", n: +m[1], to: "archive" }] }] };
  m = s.match(/^自分のエールデッキの上から(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "cheerTopArchive", n: +m[1] }] };
  if (/^自分の手札すべてをデッキに戻してシャッフルする。$/.test(s)) return { steps: [{ t: "handAllToDeck" }] };
  m = s.match(/^それぞれのデッキを(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "drawBoth", n: +m[1] }] };
  m = s.match(/^このホロメンのエール(\d+)枚を(.+?)に付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[2].replace(/他の/, "")); if (h) return { steps: [{ t: "moveCheer", from: "self", n: +m[1], holo: h, optional: m[3] === "られる" }] }; }
  m = s.match(/^自分のステージのエール(\d+)枚を、?(.+?)に付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "moveCheer", from: "stage", n: +m[1], holo: h, optional: m[3] === "られる" }] }; }
  m = s.match(/^自分のアーカイブの(.+?)(\d+)枚を(.+?)に付け(る|られる)。$/);
  if (m) { const f = parseFilter(m[1]); const h = parseHolo(m[3]); if (f && h) return { steps: [{ t: "search", from: "archive", filter: f, n: +m[2], to: "attach", holo: h, optional: m[4] === "られる", desc: m[1] }] }; }
  m = s.match(/^自分のエールデッキから、(.+?)(\d+)枚を公開し、(.+?)に送る。$/);
  if (m) { const f = parseFilter(m[1]); const h = parseHolo(m[3]); if (f && h) return { steps: [{ t: "cheer", from: "cheerDeck", filter: f, n: +m[2], holo: h }] }; }
  m = s.match(/^自分のデッキから、\[(.+)\](\d+)枚ずつを公開し、手札に加える。$/);
  if (m) {
    const parts = m[1].split("と").map(x => x.trim());
    const fs = parts.map(parseFilter);
    if (fs.every(Boolean)) return { steps: fs.map((f, i) => ({ t: "search", from: "deck", filter: f, n: +m[2], to: "hand", desc: parts[i] })) };
  }
  m = s.match(/^自分のデッキ(?:の上)?から(\d+)~(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "topToRange", min: +m[1], max: +m[2], to: "archive" }] };
  return null;
}

function compileDiceBranches(rest) {
  // 「4以上の時、…。奇数の時、…。」のような続き
  const out = [];
  for (const sen of sentences(rest)) {
    const r = compileSentence(sen);
    if (!r) out.push({ t: "manual", text: sen }); else out.push(...r.steps);
  }
  return out;
}

function parseCost(s) {
  let m = s.match(/^自分のホロパワー(\d+)(?:～(\d+))?枚をアーカイブ$/);
  if (m) return { t: "holopower", n: +m[1], max: m[2] ? +m[2] : +m[1] };
  m = s.match(/^自分の手札(\d+)枚をアーカイブ$/);
  if (m) return { t: "hand", n: +m[1] };
  m = s.match(/^自分の手札(\d+)~(\d+)枚をアーカイブ$/);
  if (m) return { t: "hand", n: +m[1], max: +m[2] };
  m = s.match(/^自分の(?:ホロメン|ステージ)の(白|緑|赤|青|紫|黄)?エール(\d+)枚をアーカイブ$/);
  if (m) return { t: "cheerStage", n: +m[2], color: m[1] ? COLOR_JA[m[1]] : null };
  m = s.match(/^自分のステージのエール(\d+)枚をアーカイブ$/);
  if (m) return { t: "cheerStage", n: +m[1] };
  m = s.match(/^このホロメンのエール(\d+)枚を、?自分の(バック|センター|コラボ)?ホロメン(\d+)人に1枚ずつ付け替え(?:る|られる)?$/);
  if (m) return { t: "cheerSplit", n: +m[1], pos: m[2] ? POSMAP[m[2]] : null, people: +m[3] };
  m = s.match(/^このホロメンの(?:(白|緑|赤|青|紫|黄))?エール(\d+)枚をアーカイブ$/);
  if (m) return { t: "cheerSelf", n: +m[2], color: m[1] ? COLOR_JA[m[1]] : null };
  return null;
}

/** 条件文 → 判定関数（判定できなければ null＝プレイヤーに確認） */
export function parseCond(s) {
  s = normText(s).replace(/。$/, "");
  // 「[センターポジション限定]…」：このホロメンがセンターにいて、かつ…
  let m = s.match(/^\[(センター|コラボ|バック)ポジション限定\](.+)$/);
  if (m) { const pos = POSMAP[m[1]], rest = parseCond(m[2]); if (!rest) return null; return x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return !!f && f.pos === pos && rest(x); }; }
  // 「AでB」「A、B」：両方を満たす
  const and = s.split(/で、|、(?=自分|相手|この)/);
  if (and.length > 1) { const ps = and.map(parseCond); if (ps.every(Boolean)) return x => ps.every(p => p(x)); }
  const more = parseCondMore(s);
  if (more) return more;
  if ((m = s.match(/^自分の推しホロメンが〈([^〉]+)〉$/))) { const n = m[1]; return x => x.oshiName() === n; }
  if ((m = s.match(/^自分のステージに(?:ホロメンの)?〈([^〉]+)〉がいる$/))) { const n = m[1]; return x => x.stage("me").some(d => x.hasName(d, n)); }
  if ((m = s.match(/^このホロメンに(白|緑|赤|青|紫|黄)エールが付いている$/))) { const c = COLOR_JA[m[1]]; return x => x.selfCheers().some(cc => cc === c); }
  if ((m = s.match(/^このホロメンにエールが(\d+)枚以上付いている$/))) { const n = +m[1]; return x => x.selfCheers().length >= n; }
  if ((m = s.match(/^自分のホロパワーが(\d+)枚以上ある$/))) { const n = +m[1]; return x => x.count("holopower") >= n; }
  if ((m = s.match(/^自分のアーカイブに(.+?)が(\d+)枚以上ある$/))) { const f = parseFilter(m[1]); const n = +m[2]; if (f) return x => x.zoneDefs("archive").filter(f).length >= n; }
  if ((m = s.match(/^自分の手札がこのカードを含まずに(\d+)枚以下$/))) { const n = +m[1]; return x => x.count("hand") <= n; }
  if (/^自分が後攻で最初のターン$/.test(s)) return x => x.isSecondFirstTurn();
  if ((m = s.match(/^自分のステージのホロメン全員が(.+?)を持つホロメン$/))) { const t = m[1]; return x => x.stage("me").every(d => (d.tags || []).includes(t)); }
  if ((m = s.match(/^自分の(.+?)を持つコラボホロメンがいる$/))) { const t = m[1]; return x => x.posDefs("me", "collab").some(d => (d.tags || []).includes(t)); }
  if ((m = s.match(/^自分の(センター|コラボ)ホロメンが(.+)$/))) { const pos = POSMAP[m[1]]; const f = parseFilter(m[2].replace(/を持つ$/, "を持つホロメン").replace(/(?<!ホロメン)$/, "")); if (f) return x => x.posDefs("me", pos).some(f); }
  return null;
}

/** 盤面・このターンの記録から判定できる条件（ブルームエフェクト・アーツ・サポートなど） */
const CJ = { 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" };
function parseCondMore(s) {
  let m;
  const me = x => x.pi, op = x => x.g.opp(x.pi);
  const H = (x, q) => (q === null || q === undefined ? [] : x.g.allH(q));
  const self = x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return f ? f.h : null; };
  const atts = (x, h) => h ? [...h.support].map(id => x.g.def(id)) : [];
  const cheerN = (x, q) => H(x, q).reduce((n, h) => n + h.cheers.length, 0);
  const turnLog = (x, k, t = x.g.s.turn) => x.g.s.log.filter(e => e.t === t && e.k === k && e.a[0] === x.g.P(x.pi).name);
  const lvl = b => ({ Debut: 0, "1st": 1, "2nd": 2, Spot: -1 }[b] ?? -1);
  // 直前の処理の結果（「…アーカイブできる。アーカイブしたなら、…」など）
  if (/^(?:それを)?アーカイブした$/.test(s)) return x => (x.ctx.paid || 0) > 0;
  if ((m = s.match(/^(\d+)枚以上アーカイブした$/))) { const n = +m[1]; return x => (x.ctx.paid || 0) >= n; }
  if (/^(?:手札に)?(?:戻した|加えた)$/.test(s)) return x => (x.ctx.moved || []).length > 0;
  if ((m = s.match(/^(\d+)枚(?:以上)?(?:戻した|加えた)$/))) { const n = +m[1]; return x => (x.ctx.moved || []).length >= n; }
  if ((m = s.match(/^(?:アーカイブした|戻した|公開した)カードが、?(サポート(?:カード)?|ホロメン|(#\S+?)を持つ)$/))) {
    const kind = m[1], tag = m[2];
    return x => [...(x.ctx.paidIds || []), ...(x.ctx.moved || [])].some(id => { const d = x.g.def(id); return tag ? (d.tags || []).includes(tag) : kind === "ホロメン" ? d.type === "holomem" : d.type === "support"; });
  }
  // サイコロの出目
  if ((m = s.match(/^(?:出た目が)?((?:奇数|偶数|\d+以上|\d+以下|\d+)(?:か(?:奇数|偶数|\d+以上|\d+以下|\d+))*)$/))) { const tst = m[1]; return x => x.ctx.dice != null && diceTest(tst, x.ctx.dice); }
  if ((m = s.match(/^出た目の数が自分のライフ(以上|以下)$/))) { const ge = m[1] === "以上"; return x => x.ctx.dice != null && (ge ? x.ctx.dice >= x.g.P(x.pi).life.length : x.ctx.dice <= x.g.P(x.pi).life.length); }
  // エールの枚数
  if ((m = s.match(/^(自分|相手)のステージにエールが(\d+)枚以上ある$/))) { const side = m[1], n = +m[2]; return x => cheerN(x, side === "自分" ? me(x) : op(x)) >= n; }
  if ((m = s.match(/^自分のステージのエールの枚数が相手より(多い|少ない)$/))) { const more = m[1] === "多い"; return x => { const a = cheerN(x, me(x)), b = cheerN(x, op(x)); return more ? a > b : a < b; }; }
  if ((m = s.match(/^自分のステージに\[?((?:白|緑|赤|青|紫|黄)+)\]?エールがある$/))) { const cs = [...m[1]].map(c => CJ[c]); return x => H(x, me(x)).some(h => h.cheers.some(id => cs.includes(x.g.cheerColor(id)))); }
  // このホロメン
  if ((m = s.match(/^(\d)以外$/))) { const n = +m[1]; return x => x.ctx.dice != null && x.ctx.dice !== n; }
  if (/^BuzzホロメンからBloomした$/.test(s)) return x => { const h = self(x); return !!h && h.cards.length >= 2 && !!x.g.def(h.cards[h.cards.length - 2]).buzz; };
  if ((m = s.match(/^(自分|相手)のホロパワーが(\d+)枚以上ある$/))) { const side = m[1], n = +m[2]; return x => { const q = side === "自分" ? me(x) : op(x); return q !== null && x.g.P(q).holopower.length >= n; }; }
  if ((m = s.match(/^自分のアーカイブに(#\S+?)を持つ(サポート|ホロメン)がある$/))) { const t = m[1], ty = m[2] === "サポート" ? "support" : "holomem"; return x => x.g.P(x.pi).archive.some(id => { const d = x.g.def(id); return d.type === ty && (d.tags || []).includes(t); }); }
  if ((m = s.match(/^自分のステージに\[((?:白|緑|赤|青|紫|黄)(?:と(?:白|緑|赤|青|紫|黄))+)\]エールがある$/))) { const cs = m[1].split("と").map(c => CJ[c]); return x => { const have = new Set(); H(x, me(x)).forEach(h => h.cheers.forEach(id => have.add(x.g.cheerColor(id)))); return cs.every(c => have.has(c)); }; }
  if ((m = s.match(/^自分のステージのホロメンが(\d+)人(以下|以上)$/))) { const n = +m[1], le = m[2] === "以下"; return x => { const k = H(x, me(x)).length; return le ? k <= n : k >= n; }; }
  if ((m = s.match(/^直前の相手のターンに自分の(#\S+?)を持つホロメンがダウンしていた$/))) { const t = m[1]; return x => x.g.s.log.some(e => e.t === x.g.s.turn - 1 && e.k === "down" && e.a[0] === x.g.P(x.pi).name && x.g.P(x.pi).archive.some(id => { const d = x.g.def(id); return d.name === e.a[1] && (d.tags || []).includes(t); })); }
  if (/^DebutからBloomした$/.test(s)) return x => { const h = self(x); return !!h && h.cards.length >= 2 && x.g.def(h.cards[h.cards.length - 2]).bloom === "Debut"; };
  if ((m = s.match(/^このホロメンに〈([^〉]+)〉が(?:(\d+)枚以上)?付いている$/))) { const n = m[1], k = +(m[2] || 1); return x => atts(x, self(x)).filter(d => d.name === n).length >= k; }
  if ((m = s.match(/^このホロメンに(ツール|マスコット|ファン)(?:か(ツール|マスコット|ファン))?が付いている$/))) { const subs = [SUB_JA[m[1]], m[2] && SUB_JA[m[2]]].filter(Boolean); return x => atts(x, self(x)).some(d => subs.includes(d.sub)); }
  if ((m = s.match(/^このホロメンに(#\S+?)を持つサポート(?:カード)?が付いている$/))) { const t = m[1]; return x => atts(x, self(x)).some(d => (d.tags || []).includes(t)); }
  if ((m = s.match(/^このホロメンに重なっているホロメンが(\d+)枚(以上)?(?:ある)?$/))) { const n = +m[1], ge = !!m[2]; return x => { const h = self(x); const k = h ? h.cards.length - 1 : 0; return ge ? k >= n : k === n; }; }
  if (/^(?:このアーツで|このホロメンが)相手のホロメンをダウンさせた$/.test(s)) return x => !!x.ctx.down;
  if ((m = s.match(/^このアーツの対象が(\d)(?:st|nd)以上のホロメン$/))) { const n = +m[1]; return x => { const f = x.ctx.target && x.g.findH(x.ctx.target); return !!f && lvl(x.g.top(f.h).bloom) >= n; }; }
  if ((m = s.match(/^このアーツがこのターンに使う(\d+)回目のアーツ$/))) { const n = +m[1]; return x => turnLog(x, "arts").length + 1 === n; }
  // ステージ
  if ((m = s.match(/^自分のステージに〈([^〉]+)〉以外の(#\S+?)を持つホロメンがいる$/))) { const n = m[1], t = m[2]; return x => H(x, me(x)).some(h => { const d = x.g.top(h); return !x.hasName(d, n) && (d.tags || []).includes(t); }); }
  if ((m = s.match(/^自分のステージに(#\S+?)を持つホロメンが(\d+)人以上いる$/))) { const t = m[1], n = +m[2]; return x => H(x, me(x)).filter(h => (x.g.top(h).tags || []).includes(t)).length >= n; }
  if ((m = s.match(/^自分のステージに(#\S+?)を持つ(Debut|1st|2nd|Buzz|Spot)ホロメンがいる$/))) { const t = m[1], b = m[2]; return x => H(x, me(x)).some(h => { const d = x.g.top(h); return (d.tags || []).includes(t) && (b === "Buzz" ? d.buzz : d.bloom === b); }); }
  if ((m = s.match(/^自分のステージに(Debut|1st|2nd|Buzz|Spot)ホロメンがいる$/))) { const b = m[1]; return x => H(x, me(x)).some(h => { const d = x.g.top(h); return b === "Buzz" ? d.buzz : d.bloom === b; }); }
  if ((m = s.match(/^自分のステージに〈([^〉]+)〉が(?:ある|(\d+)人以上いる)$/))) { const n = m[1], k = +(m[2] || 1); return x => H(x, me(x)).filter(h => x.hasName(x.g.top(h), n) || h.support.some(id => x.g.def(id).name === n)).length >= k; }
  if ((m = s.match(/^自分の〈([^〉]+)〉が付いているホロメンがいる$/))) { const n = m[1]; return x => H(x, me(x)).some(h => atts(x, h).some(d => d.name === n)); }
  if ((m = s.match(/^自分の(#\S+?)を持つ(ツール|マスコット|ファン)が付いているホロメンがいる$/))) { const t = m[1], sub = SUB_JA[m[2]]; return x => H(x, me(x)).some(h => atts(x, h).some(d => d.sub === sub && (d.tags || []).includes(t))); }
  if ((m = s.match(/^自分の(ツール|マスコット|ファン)が付いているホロメンがいる$/))) { const sub = SUB_JA[m[1]]; return x => H(x, me(x)).some(h => atts(x, h).some(d => d.sub === sub)); }
  if ((m = s.match(/^自分のお休みしている(?:(#\S+?)を持つ)?ホロメンが(\d+)人以上いる$/))) { const t = m[1], n = +m[2]; return x => H(x, me(x)).filter(h => h.rest && (!t || (x.g.top(h).tags || []).includes(t))).length >= n; }
  if (/^自分のセンターが自分の推しホロメンと同じカード名$/.test(s)) return x => { const P = x.g.P(x.pi); return !!P.center && x.g.top(P.center).name === (x.g.def(P.oshi) || {}).name; };
  if ((m = s.match(/^相手のセンターホロメンのバトンタッチに必要な無色が(\d+)つ以上$/))) { const n = +m[1]; return x => { const q = op(x); if (q === null) return false; const P = x.g.P(q); return !!P.center && (x.g.top(P.center).baton || []).length >= n; }; }
  // ライフ・手札
  if ((m = s.match(/^自分のライフが(\d+)(以下|以上)の?$/))) { const n = +m[1], le = m[2] === "以下"; return x => { const k = x.g.P(x.pi).life.length; return le ? k <= n : k >= n; }; }
  if ((m = s.match(/^自分のライフが相手より(少ない|多い)$/))) { const less = m[1] === "少ない"; return x => { const q = op(x); if (q === null) return false; const a = x.g.P(x.pi).life.length, b = x.g.P(q).life.length; return less ? a < b : a > b; }; }
  if ((m = s.match(/^(自分|相手)の手札が(\d+)枚(以下|以上)(?:ある)?$/))) { const side = m[1], n = +m[2], le = m[3] === "以下"; return x => { const q = side === "自分" ? me(x) : op(x); if (q === null) return false; const k = x.g.P(q).hand.length; return le ? k <= n : k >= n; }; }
  // 推し
  if ((m = s.match(/^自分の推しホロメンが(?:(白|緑|赤|青|紫|黄)の)?〈([^〉]+)〉の?$/))) { const c = m[1] && CJ[m[1]], n = m[2]; return x => { const d = x.g.def(x.g.P(x.pi).oshi) || {}; return d.name === n && (!c || (d.color || []).includes(c)); }; }
  if ((m = s.match(/^自分の推しホロメンの色が((?:白|緑|赤|青|紫|黄)(?:か(?:白|緑|赤|青|紫|黄))*)$/))) { const cs = m[1].split("か").map(c => CJ[c]); return x => ((x.g.def(x.g.P(x.pi).oshi) || {}).color || []).some(c => cs.includes(c)); }
  // アーカイブ
  if ((m = s.match(/^自分のアーカイブにギフトを持つホロメンが(\d+)枚以上ある$/))) { const n = +m[1]; return x => x.g.P(x.pi).archive.filter(id => { const d = x.g.def(id); return d.type === "holomem" && (d.keywords || []).some(k => k.kind === "gift"); }).length >= n; }
  // このターン・直前のターンの記録
  if ((m = s.match(/^このターンに自分が〈([^〉]+)〉を使っていた$/))) { const n = m[1]; return x => turnLog(x, "support").some(e => e.a[1] === n); }
  if ((m = s.match(/^このターンに自分が(#\S+?)を持つ(イベント|アイテム|サポートカード)を使っていた$/))) { const t = m[1], sub = m[2] === "イベント" ? "event" : m[2] === "アイテム" ? "item" : null; return x => turnLog(x, "support").some(e => { const d = x.g.P(x.pi).archive.map(id => x.g.def(id)).find(c => c.name === e.a[1]); return d && (d.tags || []).includes(t) && (!sub || d.sub === sub); }); }
  if (/^このターンに自分がサポートカードを使っていた$/.test(s)) return x => turnLog(x, "support").length + turnLog(x, "attach").length > 0;
  if ((m = s.match(/^このターンに自分の〈([^〉]+)〉がアーツを使っていた$/))) { const n = m[1]; return x => turnLog(x, "arts").some(e => e.a[1] === n); }
  if (/^このターンに自分のホロメンがバトンタッチしていた$/.test(s)) return x => turnLog(x, "baton").length > 0;
  if (/^このターンに自分のホロメンがBloomしていた$/.test(s)) return x => turnLog(x, "bloom").length > 0;
  if (/^直前の相手のターンに自分のホロメンがダウンしていた$/.test(s)) return x => x.g.s.log.some(e => e.t === x.g.s.turn - 1 && e.k === "down" && e.a[0] === x.g.P(x.pi).name);
  return null;
}

/** 「Aし、B。」を「Aする。B。」に分けて読む（どちらも読めたときだけ） */
const SPLIT = [["引き、", "引く。"], ["アーカイブし、", "アーカイブする。"], ["送り、", "送る。"], ["戻し、", "戻す。"], ["与え、", "与える。"], ["シャッフルし、", "シャッフルする。"], ["加え、", "加える。"], ["出し、", "出す。"], ["付け替え、", "付け替える。"], ["回復し、", "回復。"], ["見て、", "見る。"]];
function compileSplit(s) {
  for (const [a, b] of SPLIT) {
    let at = s.indexOf(a);
    while (at > 0) {
      const head = s.slice(0, at) + b, tail = s.slice(at + a.length);
      // 条件「…なら、」の中で分けたときは、条件を後ろの文にも付ける
      const cond = head.match(/^(.+?(?:なら|の時|時|場合)、)/);
      const r1 = compileSentence(head);
      const r2 = compileSentence(tail) || (cond ? compileSentence(cond[1] + tail) : null);
      if (r1 && r2) return { steps: [...r1.steps, ...r2.steps] };
      at = s.indexOf(a, at + 1);
    }
  }
  return null;
}

/** テキスト全体 → 手順（分からない文は manual） */
export function compile(text) {
  const steps = [];
  let auto = 0, manual = 0, ask = 0;
  for (const sen of sentences(text)) {
    const r = compileSentence(sen) || compileSplit(normText(sen).replace(/^(そして|その後|さらに)、?/, ""));
    if (!r) {
      if (isPassiveOrTrigger(sen)) { auto++; continue; }   // 常に働く／きっかけで働く能力（エンジンが別の場面で処理する）
      steps.push({ t: "manual", text: sen }); manual++; continue;
    }
    steps.push(...r.steps);
    auto++;
    const walk = arr => arr.forEach(st => { if ((st.t === "if" || st.t === "require") && !st.cond) ask++; if (st.then) walk(st.then); if (st.branches) walk(st.branches); });
    walk(r.steps);
  }
  return { steps, auto, manual, ask };
}

// ------------------------------------------------------------ 常時効果（ツール・マスコット・ファン）
/** 付いているサポートのテキストから、ホロメンへのアーツ+・HP+ を数える */
export function passiveBonus(supportDefs, holderDef) {
  let arts = 0, hp = 0;
  for (const d of supportDefs) {
    let active = true;
    for (const raw of sentences(d.text || "")) {
      const sen = raw.replace(/^■/, "");
      let m = sen.match(/^◆(?:(\d)st以上の)?〈([^〉]+)〉に付いていたら能力追加$/);
      if (m) {
        const lvOk = !m[1] || ({ "1st": 1, "2nd": 2 }[holderDef.bloom] || 0) >= +m[1];
        active = lvOk && (holderDef.name === m[2] || (holderDef.extra || "").includes("〈" + m[2] + "〉"));
        continue;
      }
      if (/^◆/.test(sen)) { active = false; continue; }
      if (!active) continue;
      m = sen.match(/^この(?:ツール|マスコット|ファン)が付いている(?:ホロメン|〈[^〉]+〉)の(アーツ|HP)\+(\d+)。$/);
      if (m) { if (m[1] === "HP") hp += +m[2]; else arts += +m[2]; }
    }
  }
  return { arts, hp };
}

// ------------------------------------------------------------ 実行
/**
 * 手順を実行する。
 * ui: { chooseCards(title, ids, min, max), chooseHolos(title, hids, n, min), ask(title, opts), manual(text), toast(text) }（すべて Promise を返す）
 * ctx: { pi, hid（このホロメン）, artsPlus（アーツ+の合計）, label }
 */
export async function runSteps(g, steps, ctx, ui) {
  ctx.looked = ctx.looked || [];
  ctx.chosen = ctx.chosen || [];
  NOW.g = g; NOW.pi = ctx.pi; NOW.chosen = ctx.chosen[0] || ctx.hid || null;
  const cap = steps.find(s => s.t === "capCount"); if (cap) ctx.capCount = cap.n;   // 「ただし、数える人数はN人まで」は前の文にも効く
  ctx.artsPlus = ctx.artsPlus || 0;
  const pi = ctx.pi, opp = g.opp(pi);
  const X = condApi(g, ctx);
  for (const st of steps) {
    if (g.s.step === "over") return ctx;
    switch (st.t) {
      case "passiveHeader": case "noLifeLast": break;
      case "capCount": ctx.capCount = st.n; break;
      case "manual": await ui.manual(st.text); break;
      case "require": {
        if (ctx.prechecked) break;
        const ok = st.cond ? st.cond(X) : await askCond(ui, st.text);
        if (!ok) { ctx.stopped = true; await ui.toast("✕ " + st.text); return ctx; }
        break;
      }
      case "if": {
        const ok = st.cond ? st.cond(X) : await askCond(ui, st.text);
        if (ok) await runSteps(g, st.then, ctx, ui);
        break;
      }
      case "optCost": {
        const can = st.cost ? canPay(g, ctx, st.cost) : true;
        if (!can) break;
        const q = /アーカイブ$/.test(st.text) ? `${st.text}しますか？` : /付け替え$/.test(st.text) ? `${st.text}ますか？` : `「${st.text}」を行いますか？`;
        const yes = await ui.ask(q, ["はい", "いいえ"]);
        if (yes !== "はい") break;
        if (st.cost) { const paid = await pay(g, ctx, st.cost, ui); ctx.paid = paid; if (paid === 0) break; }
        await runSteps(g, st.then, ctx, ui);
        break;
      }
      case "dice": {
        if (st.optional) { const yes = await ui.ask("サイコロを振りますか？", ["はい", "いいえ"]); if (yes !== "はい") break; }
        const r = g.mDice(pi);
        ctx.dice = r.value;
        await ui.toast("🎲 " + r.value);
        if (st.branches) await runSteps(g, st.branches, ctx, ui);
        break;
      }
      case "diceIf": if (diceTest(st.test, ctx.dice)) await runSteps(g, st.then, ctx, ui); break;
      case "draw": g.mDraw(pi, st.n); break;
      case "search": {
        const zone = st.from === "deck" ? g.P(pi).deck : st.from === "archive" ? g.P(pi).archive : g.P(pi)[st.from];
        const cands = zone.filter(id => st.filter(g.def(id)));
        if (!cands.length) { await ui.toast(`該当なし：${st.desc || ""}`); break; }
        const max = Math.min(st.n, cands.length);
        // 対象以外のカードも見せる（対象を先に、ほかは選べない状態で後ろに並べる）
        const all = [...cands, ...zone.filter(id => !cands.includes(id))];
        const ids = await ui.chooseCards(`${st.desc || "カード"}を${st.n >= 99 ? "好きな枚数" : st.n + "枚まで"}選ぶ（${ZONE_JA[st.from] || ""}）`, all, st.optional || st.from === "deck" ? 0 : st.min != null ? Math.min(st.min, max) : (st.n >= 99 ? 0 : Math.min(1, max)), max, cands);
        ctx.moved = ids;
        for (const id of ids) {
          if (["hand", "deckBottom", "cheerDeckBottom", "archive"].includes(st.to)) g.mMove(id, st.to, pi);
          else if (st.to === "stage") { const r = g.mPlaceH(id, "back"); if (r && r.ok === false) { await ui.toast("ステージがいっぱいで出せません"); break; } }
          else if (st.to === "attach") { const t = await chooseHolo(g, ctx, st.holo, ui, `${g.def(id).name} を付けるホロメン`); if (t[0]) g.mMove(id, { hid: t[0], as: "support" }); }
        }
        break;
      }
      case "look": {
        const zone = g.P(pi)[st.zone];
        const n = st.n + (st.zone === "deck" ? (ctx.lookBonus || 0) : 0);   // 博衣こよりの推しステージスキルなどで増える
        if (n > st.n) await ui.toast(`推しステージスキルで、見る枚数+${n - st.n}`);
        ctx.looked = zone.slice(0, Math.min(n, zone.length));
        ctx.lookedZone = st.zone;
        break;
      }
      case "pickLooked": {
        const cands = ctx.looked.filter(id => st.filter(g.def(id)));
        if (!ctx.looked.length) break;
        const max = Math.min(st.n, cands.length);
        const ids = await ui.chooseCards(`見たカードから ${st.desc} を${st.n >= 99 ? "好きな枚数" : st.must ? st.n + "枚" : st.n + "枚まで"}選ぶ`, ctx.looked, st.must ? max : 0, max, cands);
        for (const id of ids) { g.mMove(id, st.to === "archive" ? "archive" : "hand", pi); ctx.looked = ctx.looked.filter(x => x !== id); }
        break;
      }
      case "restLooked": if (st.to !== "keep") for (const id of ctx.looked) g.mMove(id, st.to, pi); ctx.looked = []; break;
      case "shuffle": g.mShuffle(pi, st.zone); break;
      case "topTo": for (let i = 0; i < st.n && g.P(pi).deck.length; i++) g.mMove(g.P(pi).deck[0], st.to, pi); break;
      case "handTo": {
        const hand = g.P(pi).hand.slice();
        if (!hand.length) break;
        const ids = await ui.chooseCards(`手札から${st.n}枚選ぶ（${st.to === "holopower" ? "ホロパワー" : "アーカイブ"}へ）`, hand, Math.min(st.n, hand.length), Math.min(st.n, hand.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        break;
      }
      case "cheer": {
        for (let k = 0; k < st.n; k++) {
          let card;
          if (st.from === "cheerTop") card = g.P(pi).cheerDeck[0];
          else {
            const zone = st.from === "cheerDeck" ? g.P(pi).cheerDeck : g.P(pi).archive;
            const cands = zone.filter(id => st.filter(g.def(id)));
            if (!cands.length) break;
            const all = [...cands, ...zone.filter(id => !cands.includes(id))];
            const pick = await ui.chooseCards(`送るエールを選ぶ（${ZONE_JA[st.from] || ""}）`, all, st.optional || st.n >= 99 ? 0 : 1, 1, cands);
            card = pick[0];
          }
          if (!card) break;
          const t = await chooseHolo(g, ctx, st.holo, ui, `${g.def(card).name} を送るホロメン`);
          if (!t[0]) break;
          g.mMove(card, { hid: t[0], as: "cheer" });
          if (st.from === "cheerTop" && !g.P(pi).cheerDeck.length) break;
        }
        break;
      }
      case "artsMod": {
        const v = st.per ? st.v * Math.min(countExpr(g, ctx, st.per) ?? 0, ctx.capCount || 99) : st.v;
        if (!v) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, `アーツ+${v} するホロメン`);
        for (const hid of hs) g.mMod(hid, v);
        break;
      }
      case "artsPlus": ctx.artsPlus += st.v; break;
      case "artsPer": {
        const n = await countPer(g, ctx, st.what, ui);
        ctx.artsPlus += n * st.v;
        break;
      }
      case "choose": ctx.chosen = await chooseHolo(g, ctx, st.holo, ui, "ホロメンを選ぶ"); NOW.chosen = ctx.chosen[0] || null; break;
      case "special": {
        const v = st.per ? st.v * Math.min((countExpr(g, ctx, st.per) ?? await countPer(g, ctx, st.per, ui)), ctx.capCount || 99) : st.v;
        if (!v) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, `特殊ダメージ${v}を与える相手のホロメン`);
        const noLife = st.noLife || steps[steps.indexOf(st) + 1]?.t === "noLifeLast";
        for (const hid of hs) g.mDamage(hid, v, { noLife, special: true });
        break;
      }
      case "heal": {
        const hs = await chooseHolo(g, ctx, st.holo, ui, `HPを回復するホロメン`);
        for (const hid of hs) { const f = g.findH(hid); if (f && f.h.dmg) g.mDamage(hid, -Math.min(st.v, f.h.dmg)); }
        break;
      }
      case "selfCheerAll": { const f = ctx.hid && g.findH(ctx.hid); if (f) for (const id of f.h.cheers.slice()) g.mMove(id, st.to, pi); break; }
      case "cheerEach": {
        const P = g.P(pi);
        const got = [];
        for (let k = 0; k < st.max; k++) {
          const cands = P.archive.filter(id => g.def(id).type === "cheer");
          if (!cands.length) break;
          if (st.optional && k === 0 && (await ui.ask("アーカイブのエールを送りますか？", ["はい", "いいえ"])) !== "はい") break;
          const pick = await ui.chooseCards(`送るエールを選ぶ（${k + 1}人目）`, cands, 0, 1);
          if (!pick[0]) break;
          const t2 = await chooseHolo(g, ctx, Object.assign({}, st.holo, { excludeList: got }), ui, `${g.def(pick[0]).name} を送るホロメン（1人に1枚）`);
          if (!t2[0]) break;
          g.mMove(pick[0], { hid: t2[0], as: "cheer" }); got.push(t2[0]);
        }
        break;
      }
      case "lookedCheer": {
        const cands = ctx.looked.filter(id => g.def(id).type === "cheer");
        const ids = await ui.chooseCards(`送るエールを${st.n}枚選ぶ`, ctx.looked, 0, Math.min(st.n, cands.length), cands);
        for (const id of ids) { const t2 = await chooseHolo(g, ctx, st.holo, ui, `${g.def(id).name} を送るホロメン`); if (t2[0]) { g.mMove(id, { hid: t2[0], as: "cheer" }); ctx.looked = ctx.looked.filter(x => x !== id); } }
        break;
      }
      case "unrest": {
        const cands = g.allH(pi).filter(h => h.rest && st.filter(g.top(h))).map(h => h.hid);
        const hs = cands.length <= st.n ? cands : await ui.chooseHolos("アクティブにするホロメン", cands, st.n);
        for (const hid of hs) g.mRest(hid, false);
        break;
      }
      case "costMod": {
        const hs = await chooseHolo(g, ctx, st.holo, ui, `${st.kind === "arts" ? "アーツ" : "バトンタッチ"}に必要なエールを減らすホロメン`);
        for (const hid of hs) g.s.mods.push({ hid, val: 0, turn: g.s.turn, costDown: st.v, kind: st.kind });
        break;
      }
      case "returnDowned": {
        const P = g.P(pi);
        const cands = (ctx.downCards || []).filter(id => P.archive.includes(id) && g.def(id).type === "holomem");
        if (!cands.length) break;
        if (st.optional && (await ui.ask("ダウンしたホロメンを手札に戻しますか？", ["はい", "いいえ"])) !== "はい") break;
        const ids = st.all || st.n >= cands.length ? cands : await ui.chooseCards(`手札に戻すホロメンを${st.n}枚選ぶ`, cands, st.n, st.n);
        for (const id of ids) g.mMove(id, "hand", pi);
        ctx.moved = ids;
        break;
      }
      case "pickPaid": {
        const P = g.P(pi);
        const cands = (ctx.paidCards || []).filter(id => P.archive.includes(id));
        if (!cands.length) { await ui.toast("ホロパワーからアーカイブしたカードがありません"); break; }
        const ids = await ui.chooseCards(`ホロパワーからアーカイブしたカードから${st.n}枚を手札に加える`, cands, Math.min(st.n, cands.length), Math.min(st.n, cands.length));
        for (const id of ids) g.mMove(id, "hand", pi);
        break;
      }
      case "mustCost": {
        if (!canPay(g, ctx, st.cost)) { ctx.stopped = true; await ui.toast("✕ " + st.text); return ctx; }
        ctx.paid = await pay(g, ctx, st.cost, ui);
        break;
      }
      case "moveSelf": {
        const f = ctx.hid && g.findH(ctx.hid);
        if (!f || f.pos === st.pos) break;
        if (st.optional && (await ui.ask(`このホロメンを${{ back: "バック", center: "センター", collab: "コラボ" }[st.pos]}に移動しますか？`, ["はい", "いいえ"])) !== "はい") break;
        g.mMoveH(ctx.hid, st.pos);
        break;
      }
      case "swapOwn": {
        const p = g.P(pi);
        const backs = p.back.filter(h => !h.rest);
        if (!backs.length || !p.center) break;
        const t = await ui.chooseHolos("センターと交代させるバックホロメン", backs.map(h => h.hid), 1, 1);
        if (t[0]) g.mMoveH(t[0], "center");
        break;
      }
      case "cheerTopArchive": for (let i = 0; i < st.n && g.P(pi).cheerDeck.length; i++) g.mMove(g.P(pi).cheerDeck[0], "archive", pi); break;
      case "handAllToDeck": for (const id of g.P(pi).hand.slice()) g.mMove(id, "deckBottom", pi); g.mShuffle(pi, "deck"); break;
      case "drawBoth": g.mDraw(pi, st.n); if (opp !== null) g.mDraw(opp, st.n); break;
      case "topToRange": {
        const r = await ui.ask(`デッキの上から何枚アーカイブしますか？`, Array.from({ length: st.max - st.min + 1 }, (_, i) => String(st.min + i)));
        for (let i = 0; i < (+r || st.min) && g.P(pi).deck.length; i++) g.mMove(g.P(pi).deck[0], st.to, pi);
        break;
      }
      case "moveCheer": {
        let pool = [];
        if (st.from === "self") { const f = ctx.hid && g.findH(ctx.hid); pool = f ? f.h.cheers.slice() : []; }
        else for (const h of g.allH(pi)) pool.push(...h.cheers);
        if (!pool.length) break;
        if (st.optional) { const y = await ui.ask("エールを付け替えますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const ids = await ui.chooseCards("付け替えるエールを選ぶ", pool, 1, Math.min(st.n, pool.length));
        for (const id of ids) {
          const from = g.locate(id);
          const t = await chooseHolo(g, ctx, Object.assign({}, st.holo, { exclude: from && from.h ? from.h.hid : null }), ui, `${g.def(id).name} を付け替える先`);
          if (t[0]) g.mMove(id, { hid: t[0], as: "cheer" });
        }
        break;
      }
      case "swapOpp": {
        if (opp === null) break;
        const q = g.P(opp);
        if (!q.back.length || !q.center) break;
        const t = await ui.chooseHolos("相手のセンターと交代させるバックホロメン", q.back.map(h => h.hid), 1, 1);
        if (t[0]) g.mMoveH(t[0], "center");
        break;
      }
    }
  }
  return ctx;
}

/** カードを使う前の確認（使用条件・必須コスト）。満たさなければ {ok:false, text} */
export async function precheck(g, steps, ctx, ui) {
  const X = condApi(g, ctx);
  for (const st of steps) {
    if (st.t === "require") { const ok = st.cond ? st.cond(X) : await askCond(ui, st.text); if (!ok) return { ok: false, text: st.text }; }
    if (st.t === "mustCost" && !canPay(g, ctx, st.cost)) return { ok: false, text: st.text };
  }
  return { ok: true };
}

/** アーツのテキストを「ダメージ前」と「ダメージ後（ダウンさせた時など）」に分ける */
export function splitArts(steps) {
  const after = st => (st.t === "if" || st.t === "diceIf") && /ダウン|ダメージを与え/.test(st.text || "");
  return { pre: steps.filter(s => !after(s)), post: steps.filter(after) };
}

async function askCond(ui, text) {
  const r = await ui.ask(`条件を満たしていますか？\n「${text}」`, ["満たしている", "満たしていない"]);
  return r === "満たしている";
}

function diceTest(test, v) {
  return test.split("か").some(t => {
    if (t === "奇数") return v % 2 === 1;
    if (t === "偶数") return v % 2 === 0;
    let m = t.match(/^(\d+)以上$/); if (m) return v >= +m[1];
    m = t.match(/^(\d+)以下$/); if (m) return v <= +m[1];
    return v === +t;
  });
}

function canPay(g, ctx, c) {
  const p = g.P(ctx.pi);
  if (c.t === "holopower") return p.holopower.length >= c.n;
  if (c.t === "hand") return p.hand.length >= c.n;
  if (c.t === "cheerStage") return g.allH(ctx.pi).reduce((n, h) => n + h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color).length, 0) >= c.n;
  if (c.t === "cheerSplit") {
    const f = ctx.hid && g.findH(ctx.hid); if (!f || f.h.cheers.length < c.n) return false;
    const P = g.P(ctx.pi), targets = (c.pos ? (c.pos === "back" ? P.back : [P[c.pos]]) : g.allH(ctx.pi)).filter(h => h && h.hid !== ctx.hid);
    return targets.length >= c.people;
  }
  if (c.t === "cheerSelf") { const f = ctx.hid && g.findH(ctx.hid); return !!f && f.h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color).length >= c.n; }
  return true;
}
async function pay(g, ctx, c, ui) {
  const p = g.P(ctx.pi);
  if (c.t === "holopower") {
    let n = c.n;
    if (c.max > c.n) { const r = await ui.ask(`ホロパワーを何枚アーカイブしますか？`, Array.from({ length: Math.min(c.max, p.holopower.length) - c.n + 1 }, (_, i) => String(c.n + i))); n = +r || c.n; }
    ctx.paidIds = [];
    for (let i = 0; i < n && p.holopower.length; i++) { ctx.paidIds.push(p.holopower[0]); g.mMove(p.holopower[0], "archive", ctx.pi); }
    return n;
  }
  if (c.t === "hand") {
    const mx = Math.min(c.max || c.n, p.hand.length);
    const ids = await ui.chooseCards(`アーカイブする手札を${c.max ? c.n + "～" + c.max : c.n}枚選ぶ`, p.hand.slice(), c.n, mx);
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    ctx.paidIds = ids;
    return ids.length;
  }
  if (c.t === "cheerSplit") {
    const f = g.findH(ctx.hid), P = g.P(ctx.pi);
    let pool = f.h.cheers.slice();
    const targets = (c.pos ? (c.pos === "back" ? P.back : [P[c.pos]]) : g.allH(ctx.pi)).filter(h => h && h.hid !== ctx.hid).map(h => h.hid);
    const ids = pool.length === c.n ? pool : await ui.chooseCards(`付け替えるエールを${c.n}枚選ぶ`, pool, c.n, c.n);
    const used = [];
    for (const id of ids) {
      const left = targets.filter(h => !used.includes(h) && g.findH(h));
      if (!left.length) break;
      const t = left.length === 1 ? left : await ui.chooseHolos(`${g.def(id).name} を付け替えるホロメン（1人に1枚ずつ）`, left, 1);
      if (!t[0]) break;
      g.mMove(id, { hid: t[0], as: "cheer" }); used.push(t[0]);
    }
    return used.length;
  }
  if (c.t === "cheerStage") {
    const pool = []; for (const h of g.allH(ctx.pi)) pool.push(...h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color));
    const ids = await ui.chooseCards(`アーカイブするエールを${c.n}枚選ぶ`, pool, c.n, c.n);
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    return ids.length;
  }
  if (c.t === "cheerSelf") {
    const f = g.findH(ctx.hid);
    const cands = f.h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color);
    const ids = cands.length === c.n ? cands : await ui.chooseCards(`アーカイブするエールを${c.n}枚選ぶ`, cands, c.n, c.n);
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    return ids.length;
  }
  return 0;
}

/** 「〜1人につき」「〜1枚につき」の〜を数える（数えられなければ null） */
export function countExpr(g, ctx, what) {
  let w = normText(what).replace(/(1人|1枚|1)$/, "");
  const pi = ctx.pi, opp = g.opp(pi);
  let m;
  if (/^自分の初期ライフから減っているライフ$/.test(w)) { const o = g.def(g.P(pi).oshi) || {}; return Math.max(0, (o.life || 0) - g.P(pi).life.length); }
  if (/^アーカイブした(?:カード|エール|ホロパワー|手札)?$/.test(w)) return ctx.paid || (ctx.paidIds || []).length || 0;
  if (/^このホロメンに重なっているホロメン$/.test(w)) { const f = ctx.hid && g.findH(ctx.hid); return f ? f.h.cards.length - 1 : 0; }
  if ((m = w.match(/^(このホロメン|(自分|相手)の(センター|コラボ)ホロメン)の(?:(白|緑|赤|青|紫|黄))?エール$/))) {
    let h = null;
    if (m[1] === "このホロメン") { const f = ctx.hid && g.findH(ctx.hid); h = f && f.h; }
    else { const q = m[2] === "自分" ? pi : opp; h = q !== null ? g.P(q)[m[3] === "センター" ? "center" : "collab"] : null; }
    if (!h) return 0;
    return h.cheers.filter(id => !m[4] || g.cheerColor(id) === COLOR_JA[m[4]]).length;
  }
  if ((m = w.match(/^(自分|相手)のステージのエール$/))) { const q = m[1] === "自分" ? pi : opp; return q === null ? 0 : g.allH(q).reduce((n, h) => n + h.cheers.length, 0); }
  // ホロメンの人数（「自分の異なるカード名の#歌を持つバックホロメン」など）
  const distinct = /異なるカード名の/.test(w); w = w.replace(/異なるカード名の/, "");
  const hs = parseHolo(w.replace(/^(自分|相手)のステージの/, "$1の"));
  if (hs && !hs.self && !hs.chosen) {
    const q = hs.side === "opp" ? opp : pi; if (q === null) return 0;
    const P = g.P(q);
    let list = [];
    for (const pos of hs.pos || ["center", "collab", "back"]) list.push(...(pos === "back" ? P.back : [P[pos]]).filter(Boolean));
    list = list.filter(h => (!hs.filter || hs.filter(g.top(h))) && (!hs.exclDebut || g.top(h).bloom !== "Debut"));
    if (distinct) return new Set(list.map(h => g.top(h).name)).size;
    return list.length;
  }
  return null;
}

async function countPer(g, ctx, what, ui) {
  const auto = countExpr(g, ctx, what);
  if (auto !== null) return Math.min(auto, ctx.capCount || 99);
  const w = normText(what);
  if (/^アーカイブしたホロパワー1?$/.test(w)) return ctx.paid || 0;
  let m = w.match(/^このホロメンに付いている(.+?)$/);
  if (m && ctx.hid) {
    const f = g.findH(ctx.hid);
    const filt = parseFilter(m[1].replace(/\d+$/, ""));
    if (f && filt) return [...f.h.support, ...f.h.cheers].filter(id => filt(g.def(id))).length;
  }
  m = w.match(/^自分のステージの(.+?)\d*$/);
  if (m) {
    const filt = parseFilter(m[1]);
    if (filt) {
      let n = 0;
      for (const h of g.allH(ctx.pi)) n += [...h.support, ...h.cheers].filter(id => filt(g.def(id))).length + (filt(g.top(h)) ? 1 : 0);
      return n;
    }
  }
  const r = await ui.ask(`「${what}」はいくつですか？`, ["0", "1", "2", "3", "4", "5", "6"]);
  return +r || 0;
}

/** ホロメンの指定に合う候補を出し、プレイヤーに選んでもらう */
async function chooseHolo(g, ctx, h, ui, title) {
  if (!h) return [];
  if (h.self) return ctx.hid && g.findH(ctx.hid) ? [ctx.hid] : [];
  if (h.chosen) return ctx.chosen.filter(x => g.findH(x));
  const pi = h.side === "opp" ? g.opp(ctx.pi) : ctx.pi;
  if (pi === null) return [];
  const p = g.P(pi);
  let cands = [];
  for (const pos of h.pos || ["center", "collab", "back"]) cands.push(...(pos === "back" ? p.back : [p[pos]]).filter(Boolean));
  cands = cands.filter(x => (!h.filter || h.filter(g.top(x))) && (!h.exclDebut || g.top(x).bloom !== "Debut") && x.hid !== h.exclude && !(h.excludeList || []).includes(x.hid));
  const ids = cands.map(x => x.hid);
  if (!ids.length) return [];
  if (h.all || (h.both && h.pos && h.pos.length === 2 && !h.pos.includes("back"))) return ids;
  if (h.both) {   // 「センターとバック1人」など
    const fixed = cands.filter(x => x === p.center || x === p.collab).map(x => x.hid);
    const backs = cands.filter(x => p.back.includes(x)).map(x => x.hid);
    const picked = backs.length ? await ui.chooseHolos(title + "（バック）", backs, Math.min(h.n, backs.length), Math.min(h.n, backs.length)) : [];
    return [...fixed, ...picked];
  }
  const n = Math.min(h.n, ids.length);
  if (ids.length === n && n === 1) return ids;
  return ui.chooseHolos(title, ids, n, n);
}

/** 条件判定に使う盤面の情報 */
function condApi(g, ctx) {
  const pi = ctx.pi;
  return {
    oshiName: () => (g.def(g.P(pi).oshi) || {}).name,
    stage: side => { const q = side === "opp" ? g.opp(pi) : pi; return q === null ? [] : g.allH(q).map(h => g.top(h)); },
    posDefs: (side, pos) => { const q = side === "opp" ? g.opp(pi) : pi; if (q === null) return []; const P = g.P(q); return (pos === "back" ? P.back : [P[pos]]).filter(Boolean).map(h => g.top(h)); },
    hasName: (d, n) => d.name === n || (d.extra || "").includes("〈" + n + "〉"),
    selfCheers: () => { const f = ctx.hid && g.findH(ctx.hid); return f ? f.h.cheers.map(id => g.cheerColor(id)) : []; },
    count: z => g.P(pi)[z].length,
    zoneDefs: z => g.P(pi)[z].map(id => g.def(id)),
    isSecondFirstTurn: () => pi !== g.s.first && g.P(pi).turns <= 1,
    g, ctx, pi,
  };
}

// ============================================================ 常に働く能力・きっかけで働く能力（ギフト・ファン・マスコット・ツール）
/** ホロメンが持つ能力の文（いちばん上のカードのギフト／付いているサポート） */
export function abilityTexts(g, h) {
  const out = [];
  const top = g.top(h);
  for (const k of top.keywords || []) if (k.kind === "gift") out.push({ src: "gift", name: k.name, text: k.text, card: top });
  for (const id of h.support) { const d = g.def(id); if (d && d.text) out.push({ src: d.sub, name: d.name, text: d.text, card: d, id }); }
  return out;
}

const POS_JA = { センター: "center", コラボ: "collab", バック: "back" };
/** 「[センターポジション・コラボポジション限定]」→ ["center","collab"] */
function posLimit(s) {
  const m = s.match(/^\[((?:センター|コラボ|バック)ポジション(?:・(?:センター|コラボ|バック)ポジション)*)限定\]/);
  if (!m) return { rest: s, pos: null };
  return { rest: s.slice(m[0].length), pos: m[1].split("・").map(x => POS_JA[x.replace("ポジション", "")]) };
}

/** その能力の文を、ブロック（◆の条件ごと）に分ける。◆の条件を満たさないブロックは外す */
function activeSentences(g, h, text) {
  const out = [];
  let on = true;
  const top = g.top(h);
  for (const raw of sentences(text || "")) {
    const s = raw.replace(/^■/, "");
    const m = s.match(/^◆(?:(\d)st以上の)?〈([^〉]+)〉に付いていたら能力追加$/);
    if (m) { on = (!m[1] || ({ "1st": 1, "2nd": 2 }[top.bloom] || 0) >= +m[1]) && (top.name === m[2] || (top.extra || "").includes("〈" + m[2] + "〉")); continue; }
    if (/^◆/.test(s)) { on = false; continue; }
    if (on) out.push(s);
  }
  return out;
}

/** 常に働く修正：アーツ+・HP+・受けるダメージ- をまとめて返す（このホロメン自身の能力と、ほかのホロメンのギフトの両方） */
export function passiveMods(g, h) {
  const f = g.findH(h.hid); if (!f) return { arts: 0, hp: 0, cutArts: 0, cutSpecial: 0 };
  const res = { arts: 0, hp: 0, cutArts: 0, cutSpecial: 0 };
  const me = g.top(h);
  // 自分自身・付いているサポート
  for (const ab of abilityTexts(g, h)) {
    if (ab.src !== "gift") continue;   // サポートの アーツ+/HP+ は passiveBonus（エンジン）で計算済み
    for (const s0 of activeSentences(g, h, ab.text)) {
      const { rest: s, pos } = posLimit(s0);
      if (pos && !pos.includes(f.pos)) continue;
      let m;
      if ((m = s.match(/^このホロメンの(アーツ|HP)\+(\d+)。$/))) res[m[1] === "HP" ? "hp" : "arts"] += +m[2];
      if ((m = s.match(/^このホロメンが受ける(アーツ|特殊)?ダメージ-(\d+)。$/))) { if (m[1] !== "特殊") res.cutArts += +m[2]; if (m[1] !== "アーツ") res.cutSpecial += +m[2]; }
    }
  }
  for (const ab of abilityTexts(g, h)) {
    if (ab.src === "gift") continue;
    for (const s0 of activeSentences(g, h, ab.text)) {
      const { rest: s, pos } = posLimit(s0);
      if (pos && !pos.includes(f.pos)) continue;
      const m = s.match(/^この(?:マスコット|ツール|ファン)が付いているホロメンが(?:((?:センター|コラボ|バック)ポジション(?:か(?:センター|コラボ|バック)ポジション)?)で)?受ける(アーツ|特殊)?ダメージ-(\d+)。$/);
      if (m) {
        const ps = m[1] ? m[1].split("か").map(x => POS_JA[x.replace("ポジション", "")]) : null;
        if (ps && !ps.includes(f.pos)) continue;
        if (m[2] !== "特殊") res.cutArts += +m[3]; if (m[2] !== "アーツ") res.cutSpecial += +m[3];
      }
    }
  }
  // ほかのホロメン（自分のステージ）のギフト：「自分の#〇〇を持つコラボホロメンのアーツ+20」など
  for (const other of g.allH(f.pi)) {
    const fo = g.findH(other.hid);
    for (const ab of abilityTexts(g, other)) {
      if (ab.src !== "gift") continue;
      for (const s0 of activeSentences(g, other, ab.text)) {
        const { rest: s, pos } = posLimit(s0);
        if (pos && !pos.includes(fo.pos)) continue;
        const m = s.match(/^(自分の.+?)の(アーツ|HP)\+(\d+)。$/);
        if (!m || /^このホロメン/.test(m[1])) continue;
        const hs = parseHolo(m[1].replace(/全員$/, "") + (/ホロメン|〉$/.test(m[1]) ? "" : "ホロメン"));
        if (!hs || hs.side !== "me") continue;
        if (hs.pos && !hs.pos.includes(f.pos)) continue;
        if (hs.filter && !hs.filter(me)) continue;
        if (/マスコットが付いているホロメン/.test(m[1]) && !h.support.some(id => g.def(id).sub === "mascot")) continue;
        res[m[2] === "HP" ? "hp" : "arts"] += +m[3];
      }
    }
  }
  return res;
}

/**
 * きっかけ（ダウンした・ダメージを受けた・コラボした・Bloomした・アーツを使った・相手をダウンさせた）で働く能力を探す。
 * 戻り値：[{ label, text（処理する文）, hid }]。文は画面側で効果として処理する。
 */
export function triggered(g, h, ev, info = {}) {
  const f = g.findH(h.hid);
  const pos = f ? f.pos : info.pos;
  const owner = h.owner;
  const theirTurn = g.s.active !== owner;
  const out = [];
  const EV = {
    down: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)がダウンした時、/,
    damaged: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:相手から)?ダメージを受けた時、/,
    collab: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)がコラボした時、/,
    bloom: /^(?:この(?:ファン|マスコット|ツール)が付いているホロメン)がBloomした時、/,
    arts: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:(センター|コラボ)ポジションで)?アーツを使った時、/,
    kill: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が相手のホロメンをダウンさせた時、/,
  }[ev];
  if (!EV) return out;
  const srcs = info.sources || abilityTexts(g, h);
  for (const ab of srcs) {
    const ss = activeSentences(g, h, ab.text);
    for (let i = 0; i < ss.length; i++) {
      let s = ss[i].replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
      const lim = posLimit(s); s = lim.rest;
      if (lim.pos && !lim.pos.includes(pos)) continue;
      let turnCond = null;
      const tm = s.match(/^(相手|自分)のターンで、/);
      if (tm) { turnCond = tm[1]; s = s.slice(tm[0].length); }
      const m = s.match(EV);
      if (!m) continue;
      if (turnCond === "相手" && !theirTurn) continue;
      if (turnCond === "自分" && theirTurn) continue;
      if (m[1] && POS_JA[m[1]] !== pos) continue;
      // 回数の制限（ターンに1回など）
      const once = ss[i].match(/^\[(ターン|ゲーム)に(\d+)回\]/);
      if (once) {
        const key = `${h.hid}|${ab.name}|${i}`;
        const used = (g.s.abilityUse = g.s.abilityUse || {});
        const u = used[key] || { turn: -1, n: 0 };
        const cnt = once[1] === "ターン" ? (u.turn === g.s.turn ? u.n : 0) : u.n;
        if (cnt >= +once[2]) continue;
        used[key] = { turn: g.s.turn, n: cnt + 1 };
      }
      // 続く文（「そして…」「その後…」など）もいっしょに処理する
      let text = s.slice(m[0].length);
      for (let j = i + 1; j < ss.length && /^(そして|その後|さらに|ただし)/.test(ss[j]); j++) text += ss[j];
      out.push({ label: `${ab.name}（${{ gift: "ギフト", fan: "ファン", mascot: "マスコット", tool: "ツール" }[ab.src] || ""}）`, text, hid: h.hid, p: owner });
    }
  }
  return out;
}

/** 文がきっかけで働く能力・常に働く能力として扱えるか（カバー率の計算と「手動」表示の判定用） */
export function isPassiveOrTrigger(s) {
  s = normText(s).replace(/^■/, "").replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
  s = posLimit(s).rest.replace(/^(相手|自分)のターンで、/, "");
  const m = s.match(/^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:相手から)?(?:ダウンした|ダメージを受けた|コラボした|Bloomした|(?:(?:センター|コラボ)ポジションで)?アーツを使った|相手のホロメンをダウンさせた)時、(.+)$/);
  if (m) return compileSentence(m[1]) ? "trigger" : null;
  if (/^このホロメンの(アーツ|HP)\+\d+。$/.test(s) || /^このホロメンが受ける(アーツ|特殊)?ダメージ-\d+。$/.test(s)) return "passive";
  if (/^この(?:マスコット|ツール|ファン)が付いているホロメンが(?:(?:センター|コラボ|バック)ポジション(?:か(?:センター|コラボ|バック)ポジション)?で)?受ける(アーツ|特殊)?ダメージ-\d+。$/.test(s)) return "passive";
  const a = s.match(/^(自分の.+?)の(アーツ|HP)\+\d+。$/);
  if (a && parseHolo(a[1].replace(/全員$/, "") + (/ホロメン|〉$/.test(a[1]) ? "" : "ホロメン"))) return "passive";
  return null;
}
