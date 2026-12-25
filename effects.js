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
/** 名前・タグの比較用（全角半角・大文字小文字をそろえる。カードのテキストと公式データで表記がずれるため） */
const NK = s => String(s || "").normalize("NFKC").toLowerCase();
export function parseFilter(phrase) {
  let s = phrase.trim().replace(/^自分の(?!推しホロメン)/, "").replace(/\d+~$/, "");
  // 「[緑青黄]エール」：どれかの色のエール
  { const cm = s.match(/^\[([白緑赤青紫黄]+)\]エール$/); if (cm) { const cs = [...cm[1]].map(c => COLOR_JA[c]); return c => c.type === "cheer" && (c.color || []).some(x => cs.includes(x)); } }
  // 「Debutの紫ホロメン」→「紫Debutホロメン」
  s = s.replace(/(Debut|1st|2nd|Spot)の(白|緑|赤|青|紫|黄)ホロメン/, "$2$1ホロメン");
  let alts = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1).split(/か/.test(s) ? "か" : "と") : [s];
  // 「Buzz以外の[1stホロメンか2ndホロメン]」「#白上'sキャラクターを持つ[マスコットとファン]」：前後の言葉をそれぞれに付ける
  { const bm = s.match(/^(.*?)\[([^\]]+)\](.*)$/); if (bm && (bm[1] || bm[3]) && !/[、。]/.test(bm[2])) { const sep = /と/.test(bm[2]) && !/か/.test(bm[2]) ? "と" : "か"; alts = bm[2].split(sep).map(a => bm[1] + a + bm[3]); } }
  const preds = alts.map(one).filter(Boolean);
  if (!preds.length) return null;
  return c => preds.some(p => p(c));
  function one(a) {
    a = a.trim();
    const conds = [];
    if (/Buzz以外の/.test(a)) { conds.push(c => !c.buzz); a = a.replace(/Buzz以外の/, ""); }
    const kwm = a.match(/(ギフト|コラボエフェクト|ブルームエフェクト)を持つ、?/);
    if (kwm) { const kind = { ギフト: "gift", コラボエフェクト: "collab", ブルームエフェクト: "bloom" }[kwm[1]]; conds.push(c => (c.keywords || []).some(k => k.kind === kind)); a = a.replace(kwm[0], ""); }
    const nm = a.match(/カード名に「([^」]+)」を含む/);
    if (nm) { const w = nm[1]; conds.push(c => (c.name || "").includes(w)); a = a.replace(nm[0], ""); }
    { const sm2 = a.match(/^(戻したホロメン|エールを送られたホロメン|選んだホロメン)と同じカード名の/); if (sm2) { const kind = sm2[1]; conds.push(c => { const g = NOW.g, cx = NOW.ctx || {}; if (!g) return false; let names = [];
      if (kind === "戻したホロメン") names = (cx.moved || []).map(id => g.def(id).name);
      else if (kind === "エールを送られたホロメン") names = (cx.sentTo || []).map(h => g.findH(h)).filter(Boolean).map(f => g.top(f.h).name);
      else names = (cx.chosen || []).map(h => g.findH(h)).filter(Boolean).map(f => g.top(f.h).name);
      return names.some(n => NK(c.name) === NK(n) || NK(c.extra || "").includes("〈" + NK(n) + "〉")); }); a = a.replace(sm2[0], ""); } }
    if (/^(?:自分の)?ステージのホロメン全員と異なるカード名の/.test(a)) { conds.push(c => { const g = NOW.g; if (!g) return true; return !g.allH(NOW.pi).some(h => NK(g.top(h).name) === NK(c.name)); }); a = a.replace(/^(?:自分の)?ステージのホロメン全員と異なるカード名の/, ""); }
    { const sm3 = a.match(/^(?:自分の)?(センター|コラボ)ホロメンと同じカード名の/); if (sm3) { const pos = sm3[1] === "センター" ? "center" : "collab"; conds.push(c => { const g = NOW.g; const h = g && g.P(NOW.pi)[pos]; return !!h && (NK(g.top(h).name) === NK(c.name) || NK(c.extra || "").includes("〈" + NK(g.top(h).name) + "〉")); }); a = a.replace(sm3[0], ""); } }
    if (/^エクストラを持つ/.test(a)) { conds.push(c => !!c.extra); a = a.replace(/^エクストラを持つ/, ""); }
    if (/^自分の推しホロメンと同じカード名の/.test(a)) { conds.push(c => { const o = NOW.g && NOW.g.def(NOW.g.P(NOW.pi).oshi); return !!o && (NK(c.name) === NK(o.name) || NK(c.extra || "").includes("〈" + NK(o.name) + "〉")); }); a = a.replace(/^自分の推しホロメンと同じカード名の/, ""); }
    if (/^自分の推しホロメンと同色の/.test(a)) { conds.push(c => { const o = NOW.g && NOW.g.def(NOW.g.P(NOW.pi).oshi); return !!o && (c.color || []).some(x => (o.color || []).includes(x)); }); a = a.replace(/^自分の推しホロメンと同色の/, ""); }
    if (/^選んだホロメンと同色の/.test(a)) { conds.push(c => { const h = NOW.g && NOW.chosen && NOW.g.findH(NOW.chosen); const d = h && NOW.g.top(h.h); return !!d && (c.color || []).some(x => (d.color || []).includes(x)); }); a = a.replace(/^選んだホロメンと同色の/, ""); }
    const ex = a.match(/エクストラ「([^」]+)」を持つ/);
    if (ex) { const want = ex[1]; conds.push(c => (c.extra || "").includes(want) || (/何枚でも/.test(want) && !!c.any)); a = a.replace(ex[0], ""); }
    // 「〈X〉以外の」：その名前を除く
    for (const nx of [...a.matchAll(/〈([^〉]+)〉以外の/g)].map(m => NK(m[1]))) conds.push(c => !(NK(c.name) === nx || NK(c.extra).includes("〈" + nx + "〉")));
    a = a.replace(/〈[^〉]+〉以外の/g, "");
    const tagsNot = [...a.matchAll(/#([^#を]+?)を持たない/g)].map(m => NK("#" + m[1].trim()));
    a = a.replace(/#[^#を]+?を持たない/g, "");
    const tags = [...a.matchAll(/#([^#を]+?)を持つ/g)].map(m => NK("#" + m[1].trim()));
    a = a.replace(/#[^#を]+?を持つ/g, "");
    const names = [...a.matchAll(/〈([^〉]+)〉/g)].map(m => NK(m[1]));
    a = a.replace(/〈[^〉]+〉/g, "");
    for (const t of tags) conds.push(c => (c.tags || []).some(x => NK(x) === t));
    for (const t of tagsNot) conds.push(c => !(c.tags || []).some(x => NK(x) === t));
    if (names.length) conds.push(c => names.some(n => NK(c.name) === n || NK(c.extra).includes("〈" + n + "〉")));
    const col = a.match(/^(白|緑|赤|青|紫|黄)/);
    if (col) { conds.push(c => (c.color || []).includes(COLOR_JA[col[1]])); a = a.slice(1); }
    const bl = a.match(/^(Debut|1st|2nd|Spot|Buzz)/);
    if (bl) { const b = bl[1]; conds.push(c => c.type === "holomem" && (b === "Buzz" ? c.buzz : c.bloom === b || (c.alsoBloom || []).includes(b))); a = a.slice(b.length); }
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
  s = s.replace(/^、/, "")
    .replace(/^(自分|相手)の(センター|コラボ|バック)ホロメンの(〈[^〉]+〉)$/, "$1の$3$2ホロメン")
    .replace(/(センター|コラボ|バック)ポジションの(.*?)ホロメン(\d+人)?$/, "$2$1ホロメン$3");
  if (/[、。]|につき/.test(s)) return null;
  if (/^このホロメン以外の/.test(s)) { const r = parseHolo(s.slice(9)); if (r) r.exclSelf = true; return r; }
  if (/^このホロメン/.test(s)) { out.self = true; return out; }
  if (/^(選んだ|その|(?:この能力で)?エールを送られた)ホロメン/.test(s)) { out.chosen = true; return out; }
  // ホロメンの状態で絞る条件（盤面を見る）
  const hf = [];
  let om = s.match(/^(相手|自分)の推しホロメンと(同色の|異なる色を持つ)/);
  if (om) {
    const whose = om[1], same = om[2] === "同色の";
    hf.push((g, h, pi) => { const q = whose === "相手" ? g.opp(pi) : pi; const o = q !== null && g.def(g.P(q).oshi); const c = g.top(h).color || []; const share = !!o && c.some(x => (o.color || []).includes(x)); return same ? share : !share; });
    s = s.slice(om[0].length);
  }
  if (s.startsWith("相手の")) { out.side = "opp"; s = s.slice(3); } else if (s.startsWith("自分の")) s = s.slice(3);
  if (/^お休みしている/.test(s)) { hf.push((g, h) => !!h.rest); s = s.replace(/^お休みしている/, ""); }
  // 「[〈不知火フレア〉か#ENを持つホロメン]」「センターホロメンの[…]」
  { const bm = s.match(/^(?:(センター|コラボ|バック)ホロメンの)?(\[[^\]]+\])(?:(\d+)人)?$/); if (bm) { const f = parseFilter(bm[2]); if (f) { out.filter = f; if (bm[1]) out.pos = [{ センター: "center", コラボ: "collab", バック: "back" }[bm[1]]]; if (bm[3]) out.n = +bm[3]; if (hf.length) out.hfilter = (g, h, pi) => hf.every(fn => fn(g, h, pi)); return out; } } }
  let sm;
  // 「#恐竜を持つツールが付いている」「〈古代武器〉が付いている」「サポートカードが付いていない」「エールが3枚以上付いている」
  let gm;
  while ((gm = s.match(/^(.+?)が(\d+)?(?:枚以上)?付いて(いる|いない)/)) && !/^(?:\[?(?:ツール|マスコット|ファン)(?:と(?:ツール|マスコット|ファン))?\]?|サポート)$/.test(gm[1])) {
    const what = gm[1], need = gm[2] ? +gm[2] : 1, neg = gm[3] === "いない";
    let pred;
    if (/^エール$/.test(what)) pred = (g, h) => h.cheers.length >= need;
    else { const f = parseFilter(what.replace(/カード$/, "")); if (!f) break; pred = (g, h) => h.support.filter(id => f(g.def(id))).length >= need; }
    hf.push(neg ? (g, h, p) => !pred(g, h, p) : pred);
    s = s.slice(gm[0].length).replace(/^の/, "");
  }
  while ((sm = s.match(/^(?:ステージの)?(?:\[?(ツール|マスコット|ファン)(?:と(ツール|マスコット|ファン))?\]?|サポート)が付いている/)) || (sm = s.match(/^(お休みしている|アクティブな|ダメージを受けている|HPが減っている|HPが\d+以上減っている|残りHP\d+以下の|エールが付いていない|このターンにBloomした|このターンに出した|このターンにステージに出た)/))) {
    const w = sm[0];
    if (/付いている$/.test(w)) { const subs = [sm[1], sm[2]].filter(Boolean).map(x => SUB_JA[x]); hf.push((g, h) => h.support.some(id => { const d = g.def(id); return subs.length ? subs.includes(d.sub) : true; })); }
    else if (w === "お休みしている") hf.push((g, h) => h.rest);
    else if (w === "アクティブな") hf.push((g, h) => !h.rest);
    else if (w === "ダメージを受けている" || w === "HPが減っている") hf.push((g, h) => h.dmg > 0);
    else if (/^HPが(\d+)以上減っている$/.test(w)) { const k = +RegExp.$1; hf.push((g, h) => h.dmg >= k); }
    else if (/^残りHP(\d+)以下の$/.test(w)) { const k = +RegExp.$1; hf.push((g, h) => g.hpOf(h) - h.dmg <= k); }
    else if (w === "このターンにステージに出た") hf.push((g, h) => h.entered === g.s.turn);
    else if (w === "エールが付いていない") hf.push((g, h) => !h.cheers.length);
    else if (w === "このターンにBloomした") hf.push((g, h) => h.bloomed === g.s.turn);
    else if (w === "このターンに出した") hf.push((g, h) => h.entered === g.s.turn);
    s = s.slice(w.length);
  }
  if (hf.length) out.hfilter = (g, h, pi) => hf.every(f => f(g, h, pi));
  s = s.replace(/^ステージの/, "");
  const nm = s.match(/(\d+)人$/); if (nm) { out.n = +nm[1]; s = s.slice(0, -nm[0].length); }
  if (/全員$/.test(s)) { out.all = true; s = s.replace(/全員$/, ""); s = s.replace(/\[([^\]]+)\]$/, (_, x) => "[" + x.replace(/ホロメンと/g, "ホロメンか") + "]"); }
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
export function compileSentence(raw) { return compileSentence0(raw) || compileMore(normText(raw).replace(/^(そして|その後|さらに)、?/, "")); }
function compileSentence0(raw) {
  let s = normText(raw).replace(/^(そして|その後|さらに)、?/, "").replace(/^■/, "").replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
  // 「…時に使える」推しスキルの効果
  { let sm;
    if ((sm = s.match(/^このターンの間、選んだホロメンは(Debut|1st|2nd)ホロメンとしても扱う。$/))) return { steps: [{ t: "alsoBloom", b: sm[1] }] };
    if ((sm = s.match(/^そのホロメン1人が受けるダメージ-(\d+)。$/))) return { steps: [{ t: "takenMod", v: +sm[1] }] };
    if ((sm = s.match(/^REDIRECT:(.+)$/))) { const f = parseFilter(sm[1].replace(/^\[(Buzz|1st|2nd)か(Buzz|1st|2nd)\]の(白|緑|赤|青|紫|黄)ホロメン$/, "[$3$1ホロメンか$3$2ホロメン]")) || parseFilter(sm[1]); if (f) return { steps: [{ t: "redirectArts", filter: f }] }; }
    if ((sm = s.match(/^自分の〈([^〉]+)〉全員が受けるダメージ-(\d+)。$/))) return { steps: [{ t: "takenMod", v: +sm[2], name: sm[1] }] };
    if ((sm = s.match(/^(?:さらに、)?自分の減るライフ-(\d+)。$/))) return { steps: [{ t: "lifeReduce", n: +sm[1] }] };
    if (/^(?:さらに、)?ダウンした1人を選び、そのホロメンを含め重なっているホロメンすべてを手札に戻す。$/.test(s)) return { steps: [{ t: "downStack", all: true }] };
    // 「このホロメンの黄エール1~2枚を、自分の他の〈角巻わため〉1人に付け替えられる」（ダウンした時はアーカイブに置かれたエールから）
    if ((sm = s.match(/^このホロメンの(?:(白|緑|赤|青|紫|黄))?エール(\d+)(?:~(\d+))?枚を、?自分の他の(.+?)(?:1人)?に付け替え(る|られる)。$/))) {
      const h = parseHolo("自分の" + sm[4]); if (h) return { steps: [{ t: "downCheer", color: sm[1] ? COLOR_JA[sm[1]] : null, min: sm[3] ? +sm[2] : +sm[2], n: sm[3] ? +sm[3] : +sm[2], holo: Object.assign({}, h, { n: 1 }), one: true, optional: sm[5] === "られる", self: true }] };
    }
    if ((sm = s.match(/^自分のダウンしたホロメン1人の(?:(白|緑|赤|青|紫|黄))?エールすべてを、自分の他のホロメンに割り振って付け替える。$/))) return { steps: [{ t: "downCheer", color: sm[1] ? COLOR_JA[sm[1]] : null, n: 99 }] };
    if ((sm = s.match(/^そのホロメンのエール(\d+)枚を自分の他のホロメンに付け替え、そのダウンしたホロメンを含め重なっているホロメンの中から(\d+)枚を手札に戻す。$/))) return { steps: [{ t: "downCheer", color: null, n: +sm[1] }, { t: "downStack", n: +sm[2] }] };
    if ((sm = s.match(/^そのホロメンに付いている(ファン|マスコット|ツール)(\d+)枚を手札に戻す。$/))) return { steps: [{ t: "downSupport", sub: { ファン: "fan", マスコット: "mascot", ツール: "tool" }[sm[1]], n: +sm[2] }] };
    if ((sm = s.match(/^そのホロメンのエール(\d+)枚を自分の他の(.+?)に付け替える。$/))) { const h = parseHolo("自分の" + sm[2]); if (h) return { steps: [{ t: "moveCheer", from: "chosen", n: +sm[1], holo: h }] }; }
    if ((sm = s.match(/^相手のセンターホロメンとコラボホロメンのエール(\d+)枚ずつを(?:好きな順で)?(エールデッキの下に戻す|アーカイブする)。$/))) { const to = sm[2] === "アーカイブする" ? "archive" : "cheerDeckBottom"; return { steps: ["center", "collab"].map(p => ({ t: "oppCheer", holo: { side: "opp", pos: [p], n: 1, all: true }, n: +sm[1], to })) }; }
    if ((sm = s.match(/^このターンに自分の(.+?)がアーツを使った回数1回につき、自分のデッキを(\d+)枚引く。$/))) { const f = parseFilter(sm[1]); if (f) return { steps: [{ t: "drawPerArts", filterText: sm[1], n: +sm[2] }] }; }
    if ((sm = s.match(/^その相手のバックホロメン1人に特殊ダメージ(\d+)を与える。$/))) return { steps: [{ t: "special", holo: { side: "opp", pos: ["back"], n: 1, chosen: true }, v: +sm[1] }] };
  }
  // 「このカードは、前の相手のターンに自分のホロメンがダウンしていなければ使えない。」
  { const sm = s.match(/^このカードは、(.+?)してい(?:なければ|ない時にしか)使えない。$/); if (sm) { const c = parseCond(sm[1] + "していた"); if (c) return { steps: [{ t: "require", cond: c, text: sm[1] + "していた" }] }; } }
  // 「自分のデッキを2枚引き、サイコロを1回振る:…」：2つの文に分ける
  { const sm = s.match(/^(自分のデッキを\d+枚引)き、(サイコロを\d+回振る:.+)$/); if (sm) { const a = compileSentence(sm[1] + "く。"), b = compileSentence(sm[2]); if (a && b) return { steps: [...a.steps, ...b.steps] }; } }
  // お互いにサイコロを振る（出た目を比べる）
  if (/^お互いにサイコロを1回振る。$/.test(s)) return { steps: [{ t: "diceBoth" }] };
  // じゃんけん（勝敗が決まるまで）
  if (/^相手と勝敗が決まるまでじゃんけんする。$/.test(s)) return { steps: [{ t: "janken" }] };
  // 「自分のステージのマスコット2枚につき、サイコロを1回振れる:奇数が1回以上出たなら、…」
  { const sm = s.match(/^自分のステージの(マスコット|ファン|ツール)(\d+)枚につき、サイコロを1回振(る|れる):((?:奇数|偶数|\d+以上|\d+以下|\d+)(?:か(?:奇数|偶数|\d+以上|\d+以下|\d+))*)が(\d+)回以上出たなら、(.+)$/);
    if (sm) { const r = compileSentence(sm[6]); if (r) { const kind = { マスコット: "mascot", ファン: "fan", ツール: "tool" }[sm[1]], div = +sm[2], test = sm[4], k = +sm[5];
      return { steps: [{ t: "dice", optional: sm[3] === "れる", supportPer: kind, div, branches: [{ t: "if", text: `${test}が${k}回以上出た`, cond: x => (x.ctx.diceAll || []).filter(v => diceTest(test, v)).length >= k, then: r.steps }] }] }; } } }
  if (!s) return { steps: [] };
  // 情報だけの文（自動処理しないが、手動扱いにもしない）
  if (/^LIMITED/.test(s) || /しか付けられない|だけに付けられ|何枚でも付けられる|1枚だけ付けられる/.test(s)) return { steps: [] };
  if (/^◆/.test(s)) return { steps: [{ t: "passiveHeader", text: s }] };
  if (/^(この(ツール|マスコット|ファン)が付いている(ホロメン|〈[^〉]+〉)の(アーツ|HP)\+\d+。)$/.test(s)) return { steps: [] };   // 常時（エンジン側で計算）
  if (/はターンに\d+回しか使えない。$/.test(s)) return { steps: [] };
  if (/^ただし、数える枚数は(\d+)枚まで。$/.test(s)) return { steps: [{ t: "capCount", n: +RegExp.$1 }] };
  if (/^ただし、(?:この能力で)?ダウンしても(?:相手の)?ライフは減らない。$/.test(s)) return { steps: [{ t: "noLifeLast" }] };
  if (/^ただし、特殊ダメージは除く。$/.test(s)) return { steps: [] };
  if (/^ただし、振れる回数は(\d+)回まで。$/.test(s)) return { steps: [{ t: "diceCap", n: +RegExp.$1 }] };
  if (/^このアーツは、相手のバックホロメンも対象にできる。$/.test(s)) return { steps: [] };   // エンジンが対象を広げる
  if (/^(?:(.+?)なら、)?このアーツダメージは軽減されない。$/.test(s) && (!RegExp.$1 || parseCond(RegExp.$1))) return { steps: [] };   // エンジンが判定する
  // 「[センターポジション限定]…」：このホロメンがその位置にいる時だけ
  { const pl = posLimit(s); if (pl.pos) { const r = compileSentence(pl.rest); return r ? { steps: [{ t: "posIf", pos: pl.pos, then: r.steps }] } : null; } }
  // 「かわりに、…」：前の文のアーツ+を置き換える
  if (/^かわりに、/.test(s)) { const r = compileSentence(s.slice(5)); return r ? { steps: r.steps.map(st => st.t === "artsPlus" || st.t === "artsMod" ? Object.assign({}, st, { replace: true }) : st) } : null; }
  { const mm = s.match(/^(選んだホロメン|そのホロメン)のアーツ\+(\d+)。$/); if (mm) return { steps: [{ t: "artsMod", holo: parseHolo(mm[1]), v: +mm[2] }] }; }
  if (/^自分の〈[^〉]+〉がこのターンに\d+回目のアーツを使う時、そのアーツ\+\d+。$/.test(s)) return { steps: [] };   // 推しステージスキル（エンジンが処理）
  { const mm = s.match(/^(このターンの間、)?(.+?のアーツ\+\d+)し、(.+)$/); if (mm) { const a = compileSentence((mm[1] || "") + mm[2] + "。"), b = compileSentence((mm[1] || "") + mm[3]); if (a && b) return { steps: [...a.steps, ...b.steps] }; } }
  { const mm = s.match(/^(.+?)1(?:枚|人)につき、(自分の.+?)のアーツ\+(\d+)。$/); if (mm) { const h = parseHolo(mm[2].replace(/全員$/, "")); if (h) return { steps: [{ t: "artsMod", holo: Object.assign({}, h, /全員$/.test(mm[2]) ? { all: true } : {}), v: +mm[3], per: mm[1] }] }; } }
  { const mm = s.match(/^(自分の.+?)のアーツ\+(\d+)。$/); if (mm) { const h = parseHolo(mm[1].replace(/全員$/, "")); if (h) return { steps: [{ t: "artsMod", holo: Object.assign({}, h, /全員$/.test(mm[1]) ? { all: true } : {}), v: +mm[2] }] }; } }
  if (/^相手は、自身のバックホロメン1人をコラボポジションに移動させる。$/.test(s)) return { steps: [{ t: "oppToCollab" }] };
  // アーツの使える条件・必要なエールの増減・もう1回（エンジンが判定する）
  if (/^このアーツは、.+?(?:なら|の時)、エール\d+枚を必要とせずに使える。$/.test(s) || /^このアーツは、.+?(?:でなければ|なければ|が付いていないと)使えない。$/.test(s)
    || /^.+?(?:なら|の時)、(?:かわりに、)?このアーツに必要な(?:無色|白|緑|赤|青|紫|黄)-\d+。$/.test(s) || /^自分のセンターホロメンに付いている〈[^〉]+〉1枚につき、このアーツに必要な無色-1。$/.test(s)
    || /^このアーツを使った後、(?:同じアーツを|このホロメンが持つ異なるアーツ名のアーツを)もう1回使える。$/.test(s)) return { steps: [] };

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
  // 「Aなら、Bできる:C」「Aの時、Bに戻せる:C」：条件は全体にかかる
  { const cm = s.match(/^([^:、]+?)(?:なら|の時|時)、([^:]+?(?:できる|られる|せる|れる|ける):.+)$/); if (cm) { const c = parseCond(cm[1]); const r = c && compileSentence(cm[2]); if (r) return { steps: [{ t: "if", cond: c, text: cm[1], then: r.steps }] }; } }
  // 任意のコスト「…できる:…」「…付け替えられる:…」
  m = s.match(/^(.+?)(?:できる|られる):(.+)$/);
  if (!m) {
    // 「…に戻せる:」「…に送れる:」：払えるコストなら払う。そうでなければ、その動作をしてから続きを行う
    const m2 = s.match(/^(.+?(?:に戻|に送|を引|に付け替え))(?:せる|れる|ける|られる):(.+)$/);
    if (m2) {
      const cost = parseCost(m2[1]), rest = compileSentence(m2[2]);
      if (cost && rest) return { steps: [{ t: "optCost", cost, text: m2[1], then: rest.steps }] };
      const act = compileSentence(m2[1] + ({ 戻: "す", 送: "る", 引: "く", 付け替え: "る" }[m2[1].match(/(戻|送|引|付け替え)$/)[1]]) + "。");
      if (act && rest) return { steps: [{ t: "optCost", cost: null, text: m2[1], costN: act.steps.length, then: [...act.steps, ...rest.steps] }] };
      return null;
    }
  }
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

  // ステージのホロメンをデッキに戻す
  m = s.match(/^(自分の.+?)(\d+)人をデッキの(上|下)に戻(す|せる)。$/);
  if (m) { const h = parseHolo(m[1] + m[2] + "人"); if (h) return { steps: [{ t: "holoToDeck", holo: h, where: m[3] === "上" ? "top" : "bottom", optional: m[4] === "せる" }] }; }
  // 残りHPを N にする
  m = s.match(/^(.+?)の残りHPを(\d+)にする。$/);
  if (m) { const h = parseHolo(m[1].replace(/(センター|コラボ|バック)ポジションの(.*?)ホロメン/, "$2$1ホロメン")); if (h) return { steps: [{ t: "setHP", holo: h, v: +m[2] }] }; }
  m = s.match(/^このターンの間、自分のサイコロの目の数すべてを(\d)として扱う。$/);
  if (m) return { steps: [{ t: "diceFix", v: +m[1] }] };
  m = s.match(/^このターンの間、(.+?)のアーツは、エールを必要とせずに使える。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "costFree", holo: h }] }; }
  m = s.match(/^このゲームの間、(.+?)のアーツに必要な無色-(\d+)。$/);
  if (m) { const h = parseHolo(m[1].replace(/全員$/, "")); if (h) return { steps: [{ t: "gameCostDown", name: m[1], v: +m[2] }] }; }
  if (/^相手のセンターポジションとコラボポジションのホロメンを入れ替える。$/.test(s)) return { steps: [{ t: "swapOppCC" }] };
  if (/^お互いのエールデッキの上から1枚をアーカイブする。$/.test(s)) return { steps: [{ t: "cheerTopBoth" }] };
  m = s.match(/^自分のデッキを下から(\d+)枚引いた後、手札(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "drawBottom", n: +m[1] }, { t: "handTo", n: +m[2], to: "archive" }] };
  // 相手が引く・デッキの下から引く
  m = s.match(/^相手は、自身のデッキを(\d+)枚引(く|ける)。$/);
  if (m) return { steps: [{ t: "drawOpp", n: +m[1], optional: m[2] === "ける" }] };
  m = s.match(/^お互い(?:、)?(?:それぞれの)?デッキを(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "drawBoth", n: +m[1] }] };
  m = s.match(/^(?:さらに)?自分のライフ-(\d+)。$/);
  if (m) return { steps: [{ t: "lifeLoss", side: "me", n: +m[1] }] };
  m = s.match(/^相手は、自身の(ホロパワー|デッキ)の上から(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "oppTopTo", zone: m[1] === "ホロパワー" ? "holopower" : "deck", n: +m[2], to: "archive" }] };
  m = s.match(/^相手は、自身の(ステージの(?:ツール|マスコット|ファン)|手札)(\d+)枚をアーカイブする。$/);
  if (m) { if (m[1] === "手札") return { steps: [{ t: "oppHandTo", n: +m[2], to: "archive" }] }; const sub = SUB_JA[m[1].replace("ステージの", "")]; return { steps: [{ t: "oppSupport", holo: { side: "opp", pos: null, all: true }, sub, n: +m[2] }] }; }
  m = s.match(/^このカードは、(.+?)(?:時|場合)にしか使えない。$/);
  if (m) return { steps: [{ t: "require", cond: parseCond(m[1]), text: m[1] }] };
  m = s.match(/^(選んだホロメン|そのホロメン|このホロメン)をお休みさせてバックポジションに移動させる。$/);
  if (m) return { steps: [{ t: "rest", holo: parseHolo(m[1]) }, { t: "toBack", holo: parseHolo(m[1]) }] };
  m = s.match(/^(選んだホロメン|そのホロメン|このホロメン)は、次の(?:相手|自分)のリセットステップでアクティブにならない。$/);
  if (m) return { steps: [{ t: "noUnrest", holo: parseHolo(m[1]), mine: /自分の/.test(s) }] };
  m = s.match(/^その中から(\d+)(?:~(\d+))?枚を手札に加える。$/);
  if (m) return { steps: [{ t: "pickLooked", filter: () => true, n: +(m[2] || m[1]), to: "hand", must: !m[2], desc: "カード" }] };
  m = s.match(/^自分のアーカイブの\[(.+)\](\d+)枚ずつを手札に(?:戻す|加える)。$/);
  if (m) { const parts = m[1].split("と"); const fs = parts.map(parseFilter); if (fs.every(Boolean)) return { steps: fs.map((f, i) => ({ t: "search", from: "archive", filter: f, n: +m[2], to: "hand", desc: parts[i] })) }; }
  m = s.match(/^自分のデッキを下から(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "drawBottom", n: +m[1] }] };
  if (/^相手の手札すべてを見る。$/.test(s)) return { steps: [{ t: "peekOpp" }] };
  // アーカイブのカードをデッキ・エールデッキの上か下へ
  m = s.match(/^自分のアーカイブの(.+?)(?:合計)?(\d+)(?:~(\d+))?枚を(?:好きな順で)?(デッキ|エールデッキ)の(上|下)に戻(す|せる)。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "archiveTo", filter: f, min: m[6] === "せる" ? 0 : +m[2], max: +(m[3] || m[2]), exact: !m[3], to: (m[4] === "デッキ" ? "deck" : "cheerDeck") + (m[5] === "上" ? "Top" : "Bottom"), desc: m[1], optional: m[6] === "せる" }] }; }
  // ステージのエールを外す（任意）
  m = s.match(/^自分のステージのエール(\d+)枚を(エールデッキの下に戻|アーカイブ)(?:せる|できる)。$/);
  if (m) return { steps: [{ t: "optCost", cost: null, text: `ステージのエール${m[1]}枚を${m[2] === "アーカイブ" ? "アーカイブ" : "エールデッキの下に戻す"}`, then: [{ t: "stageCheerTo", n: +m[1], to: m[2] === "アーカイブ" ? "archive" : "cheerDeckBottom" }] }] };
  // 交代
  m = s.match(/^(?:選んだホロメンと相手の(センター|コラボ)ホロメン|相手の(センター|コラボ)ホロメンと選んだホロメン)を交代させる。$/);
  if (m) return { steps: [{ t: "swapChosen", pos: POSMAP[m[1] || m[2]] }] };
  m = s.match(/^選んだホロメンを(センター|コラボ)ポジションに移動させる。$/);
  if (m) return { steps: [{ t: "swapChosen", pos: POSMAP[m[1]], moveOnly: true }] };
  // 選んだホロメンの能力（このターンの間）
  if (/^このターンの間、選んだホロメンはアーツを使った後、同じアーツをもう1回使える。$/.test(s)) return { steps: [{ t: "artsAgain", chosen: true }] };
  m = s.match(/^(?:このターンの間|次の相手のターンが終了するまで)、(.+?)は、すべての色を持つホロメンとして扱う。$/);
  if (m) { const h = parseHolo(m[1].replace(/全員$/, "")); if (h) return { steps: [{ t: "allColor", holo: Object.assign({}, h, /全員$/.test(m[1]) ? { all: true } : {}), long: /^次の/.test(s) }] }; }
  // バトンタッチに必要な無色+1（次の相手のターンが終了するまで）
  m = s.match(/^(?:相手のセンターポジションのホロメン1人は、次の相手のターンが終了するまで|次の相手のターンが終了するまで、(.+?)の)バトンタッチに必要な無色\+(\d+)。$/);
  if (m) { const h = m[1] ? parseHolo(m[1]) : { side: "opp", pos: ["center"], n: 1 }; if (h) return { steps: [{ t: "batonUp", holo: h, v: +m[2] }] }; }
  // 相手のエールを相手のホロメンに送る
  m = s.match(/^相手の(アーカイブのエール|エールデッキの上から)(\d+)(?:~(\d+))?枚を(?:、)?(相手の.+?)に送(る|れる)。$/);
  if (m) { const h = parseHolo(m[4]); if (h) return { steps: [{ t: "oppCheerSend", from: m[1] === "アーカイブのエール" ? "archive" : "cheerDeck", min: +m[2], max: +(m[3] || m[2]), holo: h, optional: m[5] === "れる" }] }; }
  // サポートを付け替える
  m = s.match(/^自分のステージの(マスコット|ツール|ファン)(\d+)枚を、?(.+?)に付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[3]); if (h) return { steps: [{ t: "moveSupport", sub: SUB_JA[m[1]], n: +m[2], holo: h, optional: m[4] === "られる" }] }; }
  // 数に応じて、このターンの間のアーツ+
  m = s.match(/^(.+?)1(?:枚|人|回)につき、このターンの間、(.+?)のアーツ\+(\d+)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "artsMod", holo: h, v: +m[3], per: m[1] }] }; }
  // 「このターンの間、この能力で奇数が出た回数1回につき、…」
  m = s.match(/^このターンの間、(?:この能力で)?((?:奇数|偶数|\d+以上|\d+以下|\d+)が出た回数|出た目の数)1回?につき、(.+)$/);
  if (m) { const r = compileSentence("このターンの間、" + m[2]); if (r) return { steps: [{ t: "repeat", what: m[1], then: r.steps }] }; }
  // アーツの増減（マイナス）
  m = s.match(/^このアーツ-(\d+)。$/);
  if (m) return { steps: [{ t: "artsPlus", v: -m[1] }] };
  // このターンの間、（選んだ／その／自分の…）ホロメンがホロメンをダウンさせた時、相手のライフ-N／デッキをN枚引く
  m = s.match(/^このターンの間、(そのホロメン|選んだホロメン|このホロメン|自分の.+?)が(アーツダメージで)?(?:相手の)?(センター)?ホロメンをダウンさせた時、(?:相手のライフ-(\d+)|自分のデッキを(\d+)枚引く)。$/);
  if (m) {
    const who = m[1], st = { t: "downMod", center: !!m[3], byArts: !!m[2], life: +(m[4] || 0), draw: +(m[5] || 0) };
    if (who === "このホロメン") st.self = true; else if (/^(その|選んだ)ホロメン$/.test(who)) st.chosen = true;
    else { const ft = who.replace(/^自分の/, ""); if (!parseFilter(ft)) return null; st.filter = ft; }
    return { steps: [st] };
  }
  // ライフを直接減らす
  m = s.match(/^相手のライフ-(\d+)。$/);
  if (m) return { steps: [{ t: "lifeLoss", side: "opp", n: +m[1] }] };
  // お休みさせる
  m = s.match(/^(.+?)をお休みさせ(る|られる|ることができる)。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "rest", holo: h, optional: m[2] !== "る" }] }; }
  // 相手のサポートをアーカイブ
  m = s.match(/^相手の(?:ステージの|(.+?)に付いている)(ツール|マスコット|ファン|サポート)(\d+)枚をアーカイブ(する|できる)。$/);
  if (m) { const h = m[1] ? parseHolo("相手の" + m[1]) : { side: "opp", pos: null, n: 9, all: true }; if (h) return { steps: [{ t: "oppSupport", holo: Object.assign({}, h, { all: true }), sub: m[2] === "サポート" ? null : SUB_JA[m[2]], n: +m[3], optional: m[4] === "できる" }] }; }
  // 相手のエールを外す
  m = s.match(/^相手の(?:ステージの|(.+?)の)エール(\d+)枚を(エールデッキの下に戻す|アーカイブする)。$/);
  if (m) { const h = m[1] ? parseHolo("相手の" + m[1]) : { side: "opp", pos: null }; if (h) return { steps: [{ t: "oppCheer", holo: Object.assign({}, h, { all: true }), n: +m[2], to: m[3] === "アーカイブする" ? "archive" : "cheerDeckBottom" }] }; }
  // 手札が N 枚になるまで引く
  m = s.match(/^(?:自分の)?手札が(?:(\d+)枚|(.+?)と同じ)になるまで、自分のデッキを引(く|ける)。$/);
  if (m) return { steps: [{ t: "drawUntil", n: m[1] ? +m[1] : null, what: m[2] || null, optional: m[3] === "ける" }] };
  // サイコロを数に応じて振る
  m = s.match(/^(.+?)1(?:枚|人)につき、サイコロを1回振(る|れる)。$/);
  if (m) return { steps: [{ t: "dice", n: 1, per: m[1], optional: m[2] === "れる" }] };
  // 出た目・回数に応じて
  m = s.match(/^(出た目の数|出た目の合計数|(?:奇数|偶数|\d+以上|\d+以下|\d+)が出た回数)1(?:回)?につき、(.+)$/);
  if (m) { const r = compileSentence(m[2]); if (r) return { steps: [{ t: "repeat", what: m[1], then: r.steps }] }; }
  m = s.match(/^出た目の合計数が(\d+)(以上|以下)なら、(.+)$/);
  if (m) { const r = compileSentence(m[3]); if (r) return { steps: [{ t: "diceSumIf", v: +m[1], cmp: m[2], then: r.steps }] }; }
  // バックも対象にできる（このターンの間）
  m = s.match(/^このターンの間、(.+?)のアーツは、相手の(2nd|1st|ダメージを受けている|HPが減っている|Debut以外の)?の?バックホロメンも対象にできる。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "backTarget", holo: h, need: { "2nd": "2nd", "1st": "1st", ダメージを受けている: "damaged", HPが減っている: "damaged", Debut以外の: "notDebut" }[m[2]] || null }] }; }
  // このターンの間、同じアーツをもう1回
  if (/^このホロメンはアーツを使った後、同じアーツをもう1回使う。$/.test(s)) return { steps: [{ t: "artsAgain" }] };
  // アーカイブのカードを範囲でデッキの下へ
  m = s.match(/^自分のアーカイブの(.+?)(\d+)~(\d+)枚を(?:好きな順で)?デッキの下に戻す。$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "archiveTo", filter: f, min: +m[2], max: +m[3], to: "deckBottom", desc: m[1] }] }; }
  // デッキの上から、数えた枚数を見る／公開する
  m = s.match(/^自分のデッキの上から、(.+?)と同じ枚数を(?:見る|公開する)。$/);
  if (m) return { steps: [{ t: "look", zone: "deck", n: 0, what: m[1] }] };
  // 数えて、そのすべてを
  m = s.match(/^このホロメンのエールを数えて、そのすべてを(?:好きな順で)?(エールデッキの下に戻す|アーカイブする)。$/);
  if (m) return { steps: [{ t: "countSelfCheer" }, { t: "selfCheerAll", to: m[1] === "アーカイブする" ? "archive" : "cheerDeckBottom" }] };

  // ドロー
  m = s.match(/^自分のデッキを(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "draw", n: +m[1] }] };
  m = s.match(/^自分のデッキを(\d+)枚引(?:いた後|き)、(?:自分の)?手札(\d+)枚を(?:好きな順で)?(アーカイブする|ホロパワーにする|デッキの下に戻す|デッキの上に戻す)。$/);
  if (m) return { steps: [{ t: "draw", n: +m[1] }, { t: "handTo", n: +m[2], to: { アーカイブする: "archive", ホロパワーにする: "holopower", デッキの下に戻す: "deckBottom", デッキの上に戻す: "deckTop" }[m[3]] }] };
  // デッキから探す
  m = s.match(/^自分のデッキから、?(.+?)(?:(\d+)~)?(\d+)枚(?:まで)?を(?:公開し、)?(手札に加える|ステージに出(?:す|せる)|(.+?)に付ける)。$/);
  if (m) {
    const f = parseFilter(m[1].replace(/^(Debut|1st|2nd|Spot)ホロメンの(〈[^〉]+〉)$/, "$1$2")); if (!f) return null;
    const to = m[4] === "手札に加える" ? "hand" : m[4].startsWith("ステージに出") ? "stage" : "attach";
    const holo = to === "attach" ? parseHolo(m[5]) : null;
    if (to === "attach" && !holo) return null;
    const st = { t: "search", from: "deck", filter: f, n: +m[3], to, holo, desc: m[1] };
    if (m[2]) st.min = +m[2];
    return { steps: [st] };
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
  m = s.match(/^自分のアーカイブの(.*?)エール(\d+)~(\d+)枚を(?:選び、)?、?(.+?)に(?:割り振って)?送(る|れる)。$/);
  if (m) {
    const h = parseHolo(m[4].replace(/^自分の(.+?)(\d+)人$/, "自分の$1$2人"));
    const col = m[1].match(COLOR_RE);
    if (h) return { steps: [{ t: "cheer", from: "archive", filter: c => c.type === "cheer" && (!col || (c.color || []).includes(COLOR_JA[col[1]])), n: +m[3], min: m[5] === "れる" ? 0 : +m[2], holo: Object.assign({}, h, { n: 1 }), optional: m[5] === "れる" }] };
  }
  m = s.match(/^自分のアーカイブの(.*?)エールを、?(.+?)(全員|(\d+)~(\d+)人|(\d+)人)に1枚ずつ送(る|れる)。$/);
  if (m) {
    const h = parseHolo(m[2] + (/ホロメン$|〉$/.test(m[2]) ? "" : "ホロメン"));
    const col = m[1].match(COLOR_RE);
    if (h) return { steps: [{ t: "cheerToEach", filter: c => c.type === "cheer" && (!col || (c.color || []).includes(COLOR_JA[col[1]])), holo: h, all: m[3] === "全員", min: m[4] ? +m[4] : m[6] ? +m[6] : 0, max: m[5] ? +m[5] : m[6] ? +m[6] : 99, optional: m[7] === "れる" }] };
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
  m = s.match(/^(.+?)1色につき、このアーツ\+(\d+)。$/);
  if (m) return { steps: [{ t: "artsPer", what: m[1] + "1色", v: +m[2] }] };
  m = s.match(/^(.+?)(\d+)(枚|人)?につき、このアーツ\+(\d+)。$/);
  if (m) return { steps: [{ t: "artsPer", what: m[1], v: +m[4] }] };
  // ステージのホロメンを選ぶ
  m = s.match(/^((?:自分|相手)の.+?)を選ぶ。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "choose", holo: h }] }; }
  // 数に応じた特殊ダメージ・アーツ+
  m = s.match(/^(相手の.+?)に、(.+?)(?:1人|1枚)?につき、?特殊ダメージ(\d+)を与える。$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "special", holo: h, v: +m[3], per: m[2] }] }; }
  m = s.match(/^このターンの間、(.+?)(?:1人|1枚)につき、(.+?)のアーツ\+(\d+)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "artsMod", holo: h, v: +m[3], per: m[1] }] }; }
  m = s.match(/^ただし、数える(?:人数|枚数)は(\d+)(?:人|枚)まで。$/);
  if (m) return { steps: [{ t: "capCount", n: +m[1] }] };
  // 特殊ダメージ
  m = s.match(/^(相手の.+?|選んだホロメン|そのホロメン|この能力でエールを送られたホロメン|このホロメン|このホロメン以外の自分の.+?|自分の.+?)に特殊ダメージ(\d+)を与える(?:\((?:ダウンしても相手のライフは減らない)\)|（ダウンしても相手のライフは減らない）)?。$/);
  if (m) {
    const h = parseHolo(m[1]); if (!h) return null;
    return { steps: [{ t: "special", holo: h, v: +m[2], noLife: /ライフは減らない/.test(s) }] };
  }
  m = s.match(/^お互いの(.+?)に特殊ダメージ(\d+)を与える。$/);
  if (m) { const h = parseHolo("自分の" + m[1]), h2 = parseHolo("相手の" + m[1]); if (h && h2) return { steps: [{ t: "special", holo: h2, v: +m[2] }, { t: "special", holo: h, v: +m[2], own: true }] }; }
  // 回復
  m = s.match(/^(.+?)1(?:色|枚|人)につき、(.+?)のHP(\d+)回復。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "heal", holo: h, v: +m[3], per: m[1] }] }; }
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
  m = s.match(/^自分の手札(\d+)枚を(?:好きな順で)?デッキの下に戻す。$/);
  if (m) return { steps: [{ t: "handTo", n: +m[1], to: "deckBottom" }] };
  if (/^このアーツは、相手のセンターホロメンしか対象にできない。$/.test(s)) return { steps: [] };   // エンジンが対象を制限する
  // その他よくある型
  m = s.match(/^自分のデッキの上から(\d+)枚をアーカイブできる。$/);
  if (m) return { steps: [{ t: "optCost", cost: null, text: `デッキの上から${m[1]}枚をアーカイブ`, then: [{ t: "topTo", n: +m[1], to: "archive" }] }] };
  m = s.match(/^自分のエールデッキの上から(\d+)枚をアーカイブする。$/);
  if (m) return { steps: [{ t: "cheerTopArchive", n: +m[1] }] };
  if (/^自分の手札すべてをデッキに戻してシャッフルする。$/.test(s)) return { steps: [{ t: "handAllToDeck" }] };
  if (/^お互いの手札すべてをデッキに戻してシャッフルする。$/.test(s)) return { steps: [{ t: "handAllToDeck", both: true }] };
  m = s.match(/^それぞれのデッキを(\d+)枚引く。$/);
  if (m) return { steps: [{ t: "drawBoth", n: +m[1] }] };
  m = s.match(/^このホロメンのエール(\d+)枚を(.+?)に付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[2].replace(/他の/, "")); if (h) return { steps: [{ t: "moveCheer", from: "self", n: +m[1], holo: h, optional: m[3] === "られる" }] }; }
  m = s.match(/^自分のステージのエール(\d+)枚を、?(.+?)に付け替え(る|られる)。$/);
  if (m) { const h = parseHolo(m[2]); if (h) return { steps: [{ t: "moveCheer", from: "stage", n: +m[1], holo: h, optional: m[3] === "られる" }] }; }
  m = s.match(/^自分のアーカイブの(.+?)(\d+)枚を(.+?)に付け(る|られる)。$/);
  if (m) { const f = parseFilter(m[1]); const h = parseHolo(m[3]); if (f && h) return { steps: [{ t: "search", from: "archive", filter: f, n: +m[2], to: "attach", holo: h, optional: m[4] === "られる", desc: m[1] }] }; }
  m = s.match(/^自分のエールデッキから、(.+?)(?:(\d+)~)?(\d+)枚を公開し、(.+?)に(?:割り振って)?送る。$/);
  if (m) { const f = parseFilter(m[1]); const h = parseHolo(m[4]); if (f && h) { const st = { t: "cheer", from: "cheerDeck", filter: f, n: +m[3], holo: h }; if (m[2]) st.min = +m[2]; return { steps: [st] }; } }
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
  s = normText(s).replace(/^自分のメインステップで、/, "");
  let m = s.match(/^自分のホロパワー(?:の上から)?(\d+)(?:[~～](\d+))?枚をアーカイブ$/);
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
  return parseCostGen(s);
}

/** いろいろなコスト（手札・デッキの上・エール・重なっているホロメン・付いているサポート・アーカイブ・お休み）。払えるものは自動で払う */
function parseCostGen(s) {
  let m;
  // 「AかB」：どちらかを払う
  m = s.match(/^(自分の.+?)か(自分の.+)$/);
  if (m && !/\[[^\]]*$/.test(m[1])) {
    const tail = m[2].match(/(をアーカイブ|をデッキの下に戻|をホロパワーにする)$/);
    const a = parseCost(tail && !/(をアーカイブ|をデッキの下に戻|をホロパワーにする)$/.test(m[1]) ? m[1] + tail[1] : m[1]), b = parseCost(m[2]);
    if (a && b) return { t: "or", opts: [a, b], texts: [m[1], m[2]] };
  }
  const range = (x, y) => ({ min: +x, max: y === "好きな枚数" ? 99 : +(y || x) });
  const DEST = { アーカイブ: "archive", デッキの下に戻: "deckBottom", デッキの上に戻: "deckTop", ホロパワーにする: "holopower", エールデッキの下に戻: "cheerDeckBottom" };
  const destRe = "(アーカイブ|デッキの下に戻|デッキの上に戻|ホロパワーにする|エールデッキの下に戻)";
  // 手札の同じタグを持つホロメン
  m = s.match(/^自分の手札の同じタグを持つホロメン(\d+)枚をアーカイブ$/);
  if (m) return { t: "gen", src: "hand", filter: c => c.type === "holomem", sameTag: true, desc: "同じタグを持つホロメン", min: +m[1], max: +m[1], to: "archive" };
  // 手札
  m = s.match(new RegExp(`^自分の手札(?:の(.+?))?(?:(\\d+)(?:[~～](\\d+))?枚を|を(好きな枚数)(?:選んで)?)(?:公開し、)?(?:好きな順で)?${destRe}$`));
  if (m) { const f = m[1] ? parseFilter(m[1]) : () => true; if (f) return Object.assign({ t: "gen", src: "hand", filter: f, desc: m[1] || "カード", to: DEST[m[5]] }, m[4] ? { min: 1, max: 99 } : range(m[2], m[3])); }
  // デッキ・エールデッキの上から
  m = s.match(/^(?:自分の)?(デッキ|エールデッキ)の上から(\d+)(?:[~～](\d+))?枚をアーカイブ$/);
  if (m) return Object.assign({ t: "gen", src: m[1] === "デッキ" ? "deckTop" : "cheerDeckTop", to: "archive" }, range(m[2], m[3]));
  // アーカイブからデッキへ
  m = s.match(/^自分のアーカイブの(.+?)(\d+)枚をデッキに戻してシャッフル$/);
  if (m) { const f = parseFilter(m[1]); if (f) return { t: "gen", src: "archive", filter: f, desc: m[1], min: +m[2], max: +m[2], to: "deckShuffle" }; }
  // エール
  m = s.match(new RegExp(`^(このホロメン|この(?:ツール|マスコット|ファン)が付いているホロメン|自分のステージ|自分の.+?)(?:の|に付いている)(\\[[^\\]]+\\]|(?:(?:白|緑|赤|青|紫|黄)(?:以外の)?)?エール)(?:(\\d+)(?:[~～](\\d+))?枚を|を(好きな枚数))${destRe}$`));
  if (m) {
    const holo = /^この/.test(m[1]) ? { self: true } : m[1] === "自分のステージ" ? { side: "me" } : parseHolo(m[1] + (/ホロメン$|〉$/.test(m[1]) ? "" : "ホロメン"));
    if (holo) {
      let cf = () => true;
      if (m[2] && m[2] !== "エール") {
        const cols = [...m[2].matchAll(/(白|緑|赤|青|紫|黄)/g)].map(x => COLOR_JA[x[1]]);
        const not = /以外/.test(m[2]);
        cf = col => not ? !cols.includes(col) : cols.includes(col);
      }
      return Object.assign({ t: "gen", src: "cheer", holo: Object.assign({}, holo, { all: true }), cheerFilter: cf, desc: "エール", to: DEST[m[6]] }, m[5] ? { min: 1, max: 99 } : range(m[3], m[4]));
    }
  }
  // 重なっているホロメン
  m = s.match(new RegExp(`^(このホロメン|自分の.+?)に重なっている(.*?)ホロメン(?:(\\d+)枚|すべて)を${destRe}$`));
  if (m) {
    const holo = m[1] === "このホロメン" ? { self: true } : parseHolo(m[1] + (/〉$/.test(m[1]) ? "" : ""));
    const f = m[2] ? parseFilter(m[2] + "ホロメン") : () => true;
    if (holo && f) return { t: "gen", src: "stack", holo: Object.assign({}, holo, { all: true }), filter: f, desc: (m[2] || "") + "ホロメン", min: m[3] ? +m[3] : 1, max: m[3] ? +m[3] : 99, all: !m[3], to: DEST[m[4]] };
  }
  // 付いているサポート・ステージのサポート
  m = s.match(new RegExp(`^(?:(このホロメン|この(?:ツール|マスコット|ファン)が付いているホロメン|自分の.+?)に付いている|自分のステージの)(.+?)(\\d+)(?:[~～](\\d+))?枚を${destRe}$`));
  if (m) {
    const holo = !m[1] ? { side: "me" } : /^この/.test(m[1]) ? { self: true } : parseHolo(m[1]);
    const f = parseFilter(m[2]);
    if (holo && f) return Object.assign({ t: "gen", src: "support", holo: Object.assign({}, holo, { all: true }), filter: f, desc: m[2], to: DEST[m[5]] }, range(m[3], m[4]));
  }
  // デッキ・ホロパワーの上から公開（公開したカードは「公開したカード」として後の文で使う）
  m = s.match(/^自分の(デッキ|ホロパワー)の上から(\d+)枚を公開$/);
  if (m) return { t: "gen", src: "reveal", zone: m[1] === "デッキ" ? "deck" : "holopower", min: +m[2], max: +m[2] };
  // HP回復（回復した分を数える）
  m = s.match(/^(自分の.+?)のHP(\d+)回復$/);
  if (m) { const h = parseHolo(m[1]); if (h) return { t: "gen", src: "heal", holo: h, v: +m[2], min: 1, max: 1 }; }
  // このホロメンのエールを付け替える
  m = s.match(/^このホロメンの(?:(白|緑|赤|青|紫|黄))?エール(\d+)枚を、?(自分の.+?)に付け替え$/);
  if (m) { const h = parseHolo(m[3].replace(/他の/, "")); if (h) return { t: "gen", src: "cheer", holo: { self: true, all: true }, cheerFilter: col => !m[1] || col === COLOR_JA[m[1]], desc: "エール", min: +m[2], max: +m[2], to: { holo: h } }; }
  // お休みさせる
  m = s.match(/^(自分の.+?)をお休みさせ(?:る|ること)?(?:が)?$/);
  if (m) { const h = parseHolo(m[1].replace(/のアクティブな/, "のアクティブな")); if (h) return { t: "gen", src: "rest", holo: h, min: h.n || 1, max: h.n || 1, desc: "ホロメン" }; }
  return null;
}

/** 汎用コストの候補（カード・ホロメン） */
function costCands(g, ctx, c) {
  const P = g.P(ctx.pi);
  const holos = () => {
    if (c.holo.self) { const f = ctx.hid && g.findH(ctx.hid); return f ? [f.h] : []; }
    return g.allH(ctx.pi).filter(h => { const f = g.findH(h.hid); return (!c.holo.pos || c.holo.pos.includes(f.pos)) && (!c.holo.filter || c.holo.filter(g.top(h))) && (!c.holo.hfilter || c.holo.hfilter(g, h, ctx.pi)); });
  };
  switch (c.src) {
    case "hand": return P.hand.filter(id => c.filter(g.def(id)));
    case "deckTop": return P.deck.slice(0, c.max);
    case "cheerDeckTop": return P.cheerDeck.slice(0, c.max);
    case "archive": return P.archive.filter(id => c.filter(g.def(id)));
    case "cheer": return holos().flatMap(h => h.cheers.filter(id => c.cheerFilter(g.cheerColor(id))));
    case "stack": return holos().flatMap(h => h.cards.slice(0, -1).filter(id => c.filter(g.def(id))));
    case "support": return holos().flatMap(h => h.support.filter(id => c.filter(g.def(id))));
    case "rest": return holos().filter(h => !h.rest).map(h => h.hid);
    case "reveal": return P[c.zone].slice(0, c.max);
    case "heal": return holos().filter(h => h.dmg > 0).map(h => h.hid);
  }
  return [];
}

/** 条件文 → 判定関数（判定できなければ null＝プレイヤーに確認） */
export function parseCond(s0) {
  const s1 = normText(s0).replace(/。$/, "");
  const r = parseCond1(s1);
  if (r) return r;
  // 言い回しの揺れ：「…の時」の「の」、「が、4枚以上」の読点、「自分のメインステップで、」
  const v = s1.replace(/の$/, "").replace(/に、/, "に").replace(/が、(\d+)/, "が$1").replace(/^自分のメインステップで、/, "").replace(/(\d+枚(?:以上|以下))$/, "$1ある");
  return v !== s1 ? parseCond1(v) : null;
}
function parseCond1(s) {
  // 「[センターポジション限定]…」：このホロメンがセンターにいて、かつ…
  let m = s.match(/^\[(センター|コラボ|バック)ポジション限定\](.+)$/);
  if (m) { const pos = POSMAP[m[1]], rest = parseCond(m[2]); if (!rest) return null; return x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return !!f && f.pos === pos && rest(x); }; }
  // 「AでB」「A、B」：両方を満たす
  // 「AがいるかBがいない」：どちらかを満たす
  { const om = s.match(/^(.+?(?:いる|いない|ある|ない))か、(.+)$/); if (om) { const a = parseCond(om[1]), b = parseCond(om[2]); if (a && b) return x => a(x) || b(x); } }
  const and = s.split(/で、|、(?=自分|相手|この)/);
  if (and.length > 1) { const ps = and.map(p => parseCond(p.replace(/いて$/, "いる").replace(/あって$/, "ある"))); if (ps.every(Boolean)) return x => ps.every(p => p(x)); }
  const more = parseCondMore(s);
  if (more) return more;
  if ((m = s.match(/^自分の推しホロメンが〈([^〉]+)〉$/))) { const n = m[1]; return x => x.oshiName() === n; }
  if ((m = s.match(/^自分の推しホロメンが((?:〈[^〉]+〉か)+〈[^〉]+〉)$/))) { const ns = [...m[1].matchAll(/〈([^〉]+)〉/g)].map(y => y[1]); return x => ns.includes(x.oshiName()); }
  if ((m = s.match(/^自分のステージに(?:ホロメンの)?〈([^〉]+)〉がいる$/))) { const n = m[1]; return x => x.stage("me").some(d => x.hasName(d, n)); }
  if ((m = s.match(/^このホロメンに(白|緑|赤|青|紫|黄)エールが付いている$/))) { const c = COLOR_JA[m[1]]; return x => x.selfCheers().some(cc => cc === c); }
  if ((m = s.match(/^このホロメンにエールが(\d+)枚以上付いている$/))) { const n = +m[1]; return x => x.selfCheers().length >= n; }
  if ((m = s.match(/^自分のホロパワーが(\d+)枚以上ある$/))) { const n = +m[1]; return x => x.count("holopower") >= n; }
  if ((m = s.match(/^自分のアーカイブに(.+?)が(\d+)枚以上ある$/))) { const f = parseFilter(m[1]); const n = +m[2]; if (f) return x => x.zoneDefs("archive").filter(f).length >= n; }
  if ((m = s.match(/^自分のアーカイブに(.+?)がある$/))) { const f = parseFilter(m[1]); if (f) return x => x.zoneDefs("archive").some(f); }
  if ((m = s.match(/^自分の(デッキ|エールデッキ|手札|ホロパワー|アーカイブ)の枚数が(\d+)枚(以上|以下)?$/))) {
    const z = { デッキ: "deck", エールデッキ: "cheerDeck", 手札: "hand", ホロパワー: "holopower", アーカイブ: "archive" }[m[1]], n = +m[2], op = m[3];
    return x => { const c = x.count(z); return op === "以上" ? c >= n : op === "以下" ? c <= n : c === n; };
  }
  if ((m = s.match(/^自分の手札がこのカードを含まずに(\d+)枚以下$/))) { const n = +m[1]; return x => x.count("hand") <= n; }
  if (/^自分が後攻で最初のターン$/.test(s)) return x => x.isSecondFirstTurn();
  if ((m = s.match(/^自分のステージのホロメン全員が(.+?)を持つホロメン$/))) { const t = m[1]; return x => x.stage("me").every(d => (d.tags || []).includes(t)); }
  if ((m = s.match(/^自分の(.+?)を持つコラボホロメンがいる$/))) { const t = m[1]; return x => x.posDefs("me", "collab").some(d => (d.tags || []).includes(t)); }
  if ((m = s.match(/^自分の(センター|コラボ)ホロメンが(.+)$/))) { const pos = POSMAP[m[1]]; const f = parseFilter(m[2].replace(/を持つ$/, "を持つホロメン").replace(/(?<!ホロメン)$/, "")); if (f) return x => x.posDefs("me", pos).some(f); }
  return parseCondCount(s);
}

/** そのほかの条件（選んだホロメン・エールの枚数と色・ライフ・使ったカードやスキル・前のターンのダウン・アーツの対象） */
function parseCondExtra(s) {
  let m;
  const cmp = (n, k, op) => op === "以上" ? n >= k : op === "以下" ? n <= k : op === "未満" ? n < k : n === k;
  const holoOf = (x, who) => {
    if (who === "このホロメン") { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return f ? [f.h] : []; }
    if (who === "選んだホロメン" || who === "そのホロメン") { const hs = (x.ctx.chosen || []).map(h => x.g.findH(h)).filter(Boolean).map(f => f.h).slice(0, 1); if (!hs.length && x.ctx.down) return [{ hid: x.ctx.down.hid, cards: x.ctx.down.stack, cheers: x.ctx.down.cheers, support: x.ctx.down.support, dmg: 0 }]; return hs; }
    if (who === "このアーツの対象") { const f = x.ctx.target && x.g.findH(x.ctx.target); return f ? [f.h] : []; }
    const pm = who.match(/^(自分|相手)の(センター|コラボ)(?:ホロメン)?$/); if (pm) { const q = pm[1] === "相手" ? x.g.opp(x.pi) : x.pi; const h = q === null ? null : x.g.P(q)[POSMAP[pm[2]]]; return h ? [h] : []; }
    return null;
  };
  const WHO = "(このホロメン|選んだホロメン|そのホロメン|このアーツの対象|(?:自分|相手)の(?:センター|コラボ)(?:ホロメン)?)";
  // 「選んだホロメンがBuzzホロメンか2ndホロメン」「自分のセンターが2nd〈X〉」「このアーツの対象が相手の2ndホロメン」
  m = s.match(new RegExp(`^${WHO}が、?(?:相手の)?(.+?)(?:の)?$`));
  if (m && !/付いて|エール|HP|ダメージ|色|アーツ|Bloom|ダウン|コラボした|移動/.test(m[2])) {
    let ph = m[2].replace(/の$/, "");
    const posM = ph.match(/^(.*?)(センター|コラボ|バック)ホロメン$/); let pos = null;
    if (posM) { pos = POSMAP[posM[2]]; ph = (posM[1] || "") + "ホロメン"; }
    const alts = ph.split(/か(?=Buzz|Debut|1st|2nd|Spot|〈|#)/);
    const fs = alts.map(a => parseFilter(/ホロメン$|〉$/.test(a) ? a : a + "ホロメン"));
    const lvl = ph.match(/^(1st)以上の/);
    if (lvl) return x => { const hs = holoOf(x, m[1]); return !!hs && hs.some(h => ["1st", "2nd"].includes(x.g.top(h).bloom) && (!pos || x.g.findH(h.hid).pos === pos)); };
    if (fs.every(Boolean)) return x => { const hs = holoOf(x, m[1]); return !!hs && hs.length > 0 && hs.some(h => fs.some(f => f(x.g.top(h))) && (!pos || x.g.findH(h.hid).pos === pos)); };
  }
  // 「このホロメンに青エールが2枚以上付いている」「選んだホロメンに紫エールが付いている」「このホロメンに緑以外のエールが2枚以上」「[緑青黄]エールが合計10枚以上」
  m = s.match(new RegExp(`^${WHO}に(?:(白|緑|赤|青|紫|黄)(以外の)?|\\[([^\\]]+)\\])?エールが(?:合計)?(?:(\\d+)枚(以上|以下))?付いて(いる|いない)$`));
  if (m) {
    const cols = m[1] ? [COLOR_JA[m[1]]] : m[3] ? [...m[3].matchAll(/(白|緑|赤|青|紫|黄)/g)].map(y => COLOR_JA[y[1]]) : null;
    const not = !!m[2], k = m[4] ? +m[4] : 1, op = m[5] || "以上", neg = m[6] === "いない";
    return x => { const hs = holoOf(x, m[1]) || []; const n = hs.reduce((a, h) => a + h.cheers.filter(id => { const c = x.g.cheerColor(id); return !cols || (not ? !cols.includes(c) : cols.includes(c)); }).length, 0); const ok = cmp(n, k, op); return neg ? !ok : ok; };
  }
  // 「自分のセンターホロメンの色が紫」
  m = s.match(/^(自分|相手)のセンターホロメンの色が(白|緑|赤|青|紫|黄)$/);
  if (m) return x => { const q = m[1] === "相手" ? x.g.opp(x.pi) : x.pi; const h = q === null ? null : x.g.P(q).center; return !!h && (x.g.top(h).color || []).includes(COLOR_JA[m[2]]); };
  // ライフ
  m = s.match(/^自分のライフが相手(以下|以上|より少ない|より多い)$/);
  if (m) return x => { const o = x.g.opp(x.pi); if (o === null) return false; const a = x.g.P(x.pi).life.length, b = x.g.P(o).life.length; return { 以下: a <= b, 以上: a >= b, より少ない: a < b, より多い: a > b }[m[1]]; };
  m = s.match(/^自分のライフが初期ライフから(\d+)以上減っている$/);
  if (m) return x => { const o = x.g.def(x.g.P(x.pi).oshi) || {}; return (o.life || 0) - x.g.P(x.pi).life.length >= +m[1]; };
  // ステージのホロメンの人数・エール
  m = s.match(/^自分のステージのホロメンが(?:(\d+)人(以上|以下)|相手より(少ない|多い))$/);
  if (m) return x => { const n = x.g.allH(x.pi).length; if (m[1]) return cmp(n, +m[1], m[2]); const o = x.g.opp(x.pi); if (o === null) return false; const b = x.g.allH(o).length; return m[3] === "少ない" ? n < b : n > b; };
  m = s.match(/^自分のステージのエールの枚数が相手(以下|以上|より(\d+)枚多い|より少ない|より多い)$/);
  if (m) return x => { const o = x.g.opp(x.pi); if (o === null) return false; const c = q => x.g.allH(q).reduce((a, h) => a + h.cheers.length, 0); const a = c(x.pi), b = c(o); return m[2] ? a - b === +m[2] : { 以下: a <= b, 以上: a >= b, より少ない: a < b, より多い: a > b }[m[1]]; };
  m = s.match(/^自分のステージにエールが(\d+)色以上ある$/);
  if (m) return x => new Set(x.g.allH(x.pi).flatMap(h => h.cheers.map(id => x.g.cheerColor(id)))).size >= +m[1];
  m = s.match(/^自分のステージのエールすべてが(白|緑|赤|青|紫|黄)エール$/);
  if (m) return x => { const ids = x.g.allH(x.pi).flatMap(h => h.cheers); return ids.length > 0 && ids.every(id => x.g.cheerColor(id) === COLOR_JA[m[1]]); };
  // 使ったスキル・カード
  m = s.match(/^(?:このターンに|このゲーム中に、)自分の(SP)?推しスキル(?:「([^」]+)」)?を使っていた$/);
  if (m) { const thisTurn = /^このターン/.test(s); return x => x.g.s.log.some(e => e.k === "oshi" && e.a[0] === x.g.P(x.pi).name && (!thisTurn || e.t === x.g.s.turn) && (!m[2] || e.a[1] === m[2]) && (!m[1] || (x.g.def(x.g.P(x.pi).oshi).skills || []).some(k => k.kind === "sp" && k.name === e.a[1]))); }
  m = s.match(/^このターンに自分が(.+?)を使って(いた|いない)$/);
  if (m) { const f = parseFilter(m[1].replace(/カード$/, "")); if (f) return x => { const used = x.g.s.log.some(e => e.t === x.g.s.turn && (e.k === "support" || e.k === "attach") && e.a[0] === x.g.P(x.pi).name && (() => { const id = e.k === "support" ? e.a[2] : e.a[3]; const d = id ? x.g.def(id) : null; return !!d && f(d); })()); return m[2] === "いた" ? used : !used; }; }
  if (/^このターンに自分のホロメンがステージからデッキに戻っていた$/.test(s)) return x => x.g.s.log.some(e => e.t === x.g.s.turn && e.k === "toDeck" && e.a[0] === x.g.P(x.pi).name);
  // 前の相手のターンにダウン
  m = s.match(/^(?:前の|直前の)相手のターンに自分の(.*?)ホロメンがダウンしていた$/);
  if (m) { const f = m[1] ? parseFilter(m[1] + "ホロメン") : () => true; if (f) return x => x.g.s.log.some(e => e.k === "down" && e.t === x.g.s.turn - 1 && e.a[0] === x.g.P(x.pi).name && (() => { const d = e.a[2] && x.g.db.get(e.a[2]); return !d || f(d); })()); }
  // 人数つきの「〜がN人以上いる」
  m = s.match(/^((?:自分|相手)の.+?ホロメン)が(\d+)人(以上|以下)いる$/);
  if (m) { const h = parseHolo(m[1]); if (h) return x => { const q = h.side === "opp" ? x.g.opp(x.pi) : x.pi; if (q === null) return false; const P = x.g.P(q); let c = []; for (const p of h.pos || ["center", "collab", "back"]) c.push(...(p === "back" ? P.back : [P[p]]).filter(Boolean)); c = c.filter(y => (!h.filter || h.filter(x.g.top(y))) && (!h.hfilter || h.hfilter(x.g, y, x.pi))); return cmp(c.length, +m[2], m[3]); }; }
  m = s.match(/^相手のバックホロメンのHPが減っている$/);
  if (m) return x => { const o = x.g.opp(x.pi); return o !== null && x.g.P(o).back.some(h => h.dmg > 0); };
  return parseCondAuto(s);
}
/** さらにそのほかの条件（カードの記録・盤面の細かい状態） */
function parseCondAuto(s) {
  let m;
  const cmp = (n, k, op) => op === "以上" ? n >= k : op === "以下" ? n <= k : op === "未満" ? n < k : op === "より多い" ? n > k : op === "より少ない" || op === "より小さい" ? n < k : op === "より大きい" ? n > k : n === k;
  const me = x => x.g.P(x.pi), oppP = x => { const o = x.g.opp(x.pi); return o === null ? null : x.g.P(o); };
  const selfH = x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return f ? f.h : null; };
  const stageCheer = q => q === null ? 0 : null;
  const cheersOn = (g, q) => g.allH(q).reduce((a, h) => a + h.cheers.length, 0);
  const alts = ph => { const fs = ph.split(/か(?=Buzz|Debut|1st|2nd|Spot|〈|#|サポート|ホロメン|イベント|アイテム|ツール|マスコット|ファン|スタッフ|LIMITED)/).map(a => parseFilter(a) || parseFilter(a + "カード") || parseFilter(a.replace(/の$/, ""))); return fs.every(Boolean) ? d => fs.some(f => f(d)) : null; };
  // お互いのステージのエールが合計N枚以上ある
  if ((m = s.match(/^お互いのステージのエールが合計(\d+)枚(以上|以下)ある$/))) { const n = +m[1], op = m[2]; return x => { const o = x.g.opp(x.pi); return cmp(cheersOn(x.g, x.pi) + (o === null ? 0 : cheersOn(x.g, o)), n, op); }; }
  // 自分のステージのエール（の枚数）が相手より…
  if ((m = s.match(/^(?:自分のステージの)?エール(?:の枚数)?が相手(以下|以上|より少ない|より多い|より(\d+)枚(以上)?多い)$/))) {
    return x => { const o = x.g.opp(x.pi); if (o === null) return false; const a = cheersOn(x.g, x.pi), b = cheersOn(x.g, o); if (m[2]) return m[3] ? a - b >= +m[2] : a - b === +m[2]; return cmp(a, b, m[1]); };
  }
  if ((m = s.match(/^エールが(\d+)枚以上多い$/))) { const n = +m[1]; return x => { const o = x.g.opp(x.pi); return o !== null && cheersOn(x.g, x.pi) - cheersOn(x.g, o) >= n; }; }
  // この能力で公開した／アーカイブした／戻したカードが…
  if ((m = s.match(/^(?:この能力で)?(公開した|アーカイブした|戻した)カードが、?(.+?)(?:の)?$/))) {
    const neg = /を持たない$/.test(m[2]); const ph = m[2].replace(/を持たない$/, "を持つ");
    const f = alts(/を持つ$/.test(ph) ? ph + "カード" : ph); if (!f) return null;
    const kind = m[1];
    return x => { const ids = kind === "公開した" ? [...(x.ctx.revealed || []), ...(x.ctx.paidIds || []), ...(x.ctx.lookedAll || [])] : kind === "アーカイブした" ? [...(x.ctx.paidIds || []), ...(x.ctx.moved || [])] : (x.ctx.moved || []);
      const ds = [...new Set(ids)].map(id => x.g.def(id)); if (!ds.length) return false; return neg ? ds.every(d => !f(d)) : ds.some(f); };
  }
  // その中に…がある（見た・公開したカード、見た相手の手札）
  if ((m = s.match(/^その中に(.+?)が(?:(\d+)枚(以上))?ある$/))) {
    const f = alts(m[1]); if (!f) return null; const n = m[2] ? +m[2] : 1;
    return x => [...new Set(x.ctx.lookedAll || x.ctx.looked || [])].filter(id => f(x.g.def(id))).length >= n;
  }
  // 「（ホロメン）N枚を（デッキに）戻した」「付けた」「N枚以上付けた」「この能力でN枚アーカイブした」
  if ((m = s.match(/^(?:(.+?))?(\d+)枚(?:以上)?を?(?:デッキに)?戻した$/))) { const f = m[1] ? alts(m[1]) : null; const n = +m[2]; return x => (x.ctx.moved || []).filter(id => !f || f(x.g.def(id))).length >= n; }
  if ((m = s.match(/^(?:(\d+)枚(?:以上)?)?付けた$/))) { const n = m[1] ? +m[1] : 1; return x => (x.ctx.moved || []).length >= n; }
  if ((m = s.match(/^(?:この能力で)?(\d+)枚(?:以上)?アーカイブした$/))) { const n = +m[1]; return x => Math.max((x.ctx.paidIds || []).length, x.ctx.paid || 0, (x.ctx.moved || []).length) >= n; }
  if ((m = s.match(/^(\d+)枚以上$/))) { const n = +m[1]; return x => Math.max((x.ctx.paidIds || []).length, x.ctx.paid || 0, (x.ctx.moved || []).length) >= n; }
  // 盤面
  if (/^自分のステージにこのホロメンと異なる色のホロメンがいる$/.test(s)) return x => { const h = selfH(x); if (!h) return false; const c = x.g.top(h).color || []; return x.g.allH(x.pi).some(o => o !== h && (x.g.top(o).color || []).some(k => !c.includes(k))); };
  if ((m = s.match(/^相手のバックホロメン全員のHPが合計(\d+)以上減っている$/))) { const n = +m[1]; return x => { const P = oppP(x); return !!P && P.back.reduce((a, h) => a + h.dmg, 0) >= n; }; }
  if (/^このホロメンがBuzzホロメンからBloomしている$/.test(s)) return x => { const h = selfH(x); return !!h && h.cards.slice(0, -1).some(id => x.g.def(id).buzz); };
  if (/^このターンにこのホロメンがBloomしていた$/.test(s)) return x => { const h = selfH(x); return !!h && h.bloomed === x.g.s.turn; };
  if (/^このターンに自分のホロメンがアーカイブからBloomしていた$/.test(s)) return x => (x.g.turnStat ? x.g.turnStat(x.pi, "bloomFromArchive") : 0) > 0;
  if (/^このターンに自分のステージのエールがアーカイブされていた$/.test(s)) return x => (x.g.turnStat ? x.g.turnStat(x.pi, "cheerArchived") : 0) > 0;
  if ((m = s.match(/^このターンに自分のデッキからカードを(\d+)枚以上アーカイブしていた$/))) { const n = +m[1]; return x => (x.g.turnStat ? x.g.turnStat(x.pi, "deckArchived") : 0) >= n; }
  if ((m = s.match(/^このホロメンの残りHPが(\d+)(以上|以下)$/))) { const n = +m[1]; return x => { const h = selfH(x); return !!h && cmp(x.g.hpOf(h) - h.dmg, n, m[2]); }; }
  if ((m = s.match(/^自分の(.+?)以外の(.+?)を持つホロメンに((?:(?:白|緑|赤|青|紫|黄)エールか)*(?:白|緑|赤|青|紫|黄)エール)が付いている$/))) {
    const ex = m[1].replace(/^〈|〉$/g, ""), tag = m[2], cols = [...m[3].matchAll(/(白|緑|赤|青|紫|黄)/g)].map(y => COLOR_JA[y[1]]);
    return x => x.g.allH(x.pi).some(h => { const d = x.g.top(h); return d.name !== ex && (d.tags || []).includes(tag) && h.cheers.some(id => cols.includes(x.g.cheerColor(id))); });
  }
  if ((m = s.match(/^自分の(.+?)に(#\S+?)を持つ(ツール|マスコット|ファン)が付いている$/))) {
    const hf = alts(m[1]), tag = m[2], kind = { ツール: "tool", マスコット: "mascot", ファン: "fan" }[m[3]]; if (!hf) return null;
    return x => x.g.allH(x.pi).some(h => hf(x.g.top(h)) && h.support.some(id => { const d = x.g.def(id); return d.sub === kind && (d.tags || []).includes(tag); }));
  }
  if ((m = s.match(/^その相手の(センター|コラボ)ホロメンに(ツール|マスコット|ファン)が付いている$/))) { const kind = { ツール: "tool", マスコット: "mascot", ファン: "fan" }[m[2]], pos = POSMAP[m[1]]; return x => { const P = oppP(x); const h = P && P[pos]; return !!h && h.support.some(id => x.g.def(id).sub === kind); }; }
  if ((m = s.match(/^このアーツの対象が、?相手のHPが減っているホロメン$/))) return x => { const f = x.ctx.target && x.g.findH(x.ctx.target); return !!f && f.h.dmg > 0; };
  if ((m = s.match(/^このアーツの対象が相手のバトンタッチに必要な無色が(\d+)つ以上のホロメン$/))) { const n = +m[1]; return x => { const f = x.ctx.target && x.g.findH(x.ctx.target); return !!f && (x.g.top(f.h).baton || []).length >= n; }; }
  if ((m = s.match(/^自分の(#\S+?)を持つ\[センターホロメンとコラボホロメン\]に異なる色のエールが付いている$/))) {
    const tag = m[1]; return x => { const P = me(x); const c = P.center, k = P.collab; if (!c || !k) return false; if (![c, k].every(h => (x.g.top(h).tags || []).includes(tag))) return false;
      const a = new Set(c.cheers.map(id => x.g.cheerColor(id))), b = new Set(k.cheers.map(id => x.g.cheerColor(id))); return [...a].some(p => [...b].some(q => p !== q)); };
  }
  if ((m = s.match(/^自分のステージに同じカード名の\[((?:Debut|1st|2nd)(?:と(?:Debut|1st|2nd))*)\]ホロメンがいる$/))) {
    const need = m[1].split("と"); return x => { const by = {}; for (const h of x.g.allH(x.pi)) { const d = x.g.top(h); (by[d.name] = by[d.name] || new Set()).add(d.bloom); } return Object.values(by).some(st => need.every(b => st.has(b))); };
  }
  if ((m = s.match(/^(自分|お互い)のセンターホロメンとコラボホロメンが(.+)$/))) {
    const f = alts(/^〈[^〉]+〉$/.test(m[2]) ? m[2] : m[2].replace(/(?<!ホロメン)$/, "")); if (!f) return null;
    return x => { const P = me(x); return !!P.center && !!P.collab && f(x.g.top(P.center)) && f(x.g.top(P.collab)); };
  }
  if ((m = s.match(/^お互いのセンターホロメンが(.+)$/))) { const f = alts(m[1]); if (!f) return null; return x => { const a = me(x).center, P = oppP(x), b = P && P.center; return !!a && !!b && f(x.g.top(a)) && f(x.g.top(b)); }; }
  if ((m = s.match(/^自分のセンターホロメンに重なっているホロメンが(\d+)枚以上ある$/))) { const n = +m[1]; return x => { const c = me(x).center; return !!c && c.cards.length - 1 >= n; }; }
  if ((m = s.match(/^(自分|相手)のセンターホロメンのHPが減っている$/))) return x => { const P = m[1] === "自分" ? me(x) : oppP(x); return !!P && !!P.center && P.center.dmg > 0; };
  if ((m = s.match(/^相手のステージのホロメン全員が、?相手の推しホロメンと異なる色を持つ$/))) return x => { const P = oppP(x); if (!P) return false; const oc = (x.g.def(P.oshi) || {}).color || []; const hs = x.g.allH(x.g.opp(x.pi)); return hs.length > 0 && hs.every(h => !(x.g.top(h).color || []).some(c => oc.includes(c))); };
  if ((m = s.match(/^自分の\[推しホロメンが〈([^〉]+)〉か推しホロメンの色が(白|緑|赤|青|紫|黄)\]で、自分のステージに\[ツールとマスコットとファン\]が合計(\d+)枚以上ある$/))) {
    const nm = m[1], col = COLOR_JA[m[2]], n = +m[3];
    return x => { const o = x.g.def(me(x).oshi) || {}; if (!(o.name === nm || (o.color || []).includes(col))) return false; return x.g.allH(x.pi).reduce((a, h) => a + h.support.filter(id => ["tool", "mascot", "fan"].includes(x.g.def(id).sub)).length, 0) >= n; };
  }
  if ((m = s.match(/^〈([^〉]+)〉とコラボした$/))) { const nm = m[1]; return x => { const c = me(x).center; return !!c && x.hasName(x.g.top(c), nm); }; }
  // 記録（ログ）から
  const myLog = (x, k, t) => x.g.s.log.filter(e => e.k === k && e.a[0] === me(x).name && (t === undefined || e.t === t));
  if ((m = s.match(/^このターンに自分の〈[^〉]+〉の能力でサイコロを(\d+)回以上振っていた$/))) { const n = +m[1]; return x => myLog(x, "dice", x.g.s.turn).length >= n; }
  if ((m = s.match(/^このターンにこのホロメンが自分の推しスキル「([^」]+)」でアクティブになっていた$/))) { const nm = m[1]; return x => myLog(x, "oshi", x.g.s.turn).some(e => e.a[1] === nm); }
  if ((m = s.match(/^自分の(SP)?推しスキル「([^」]+)」でBloomした$/))) { const nm = m[2]; return x => myLog(x, "oshi", x.g.s.turn).some(e => e.a[1] === nm); }
  if ((m = s.match(/^(?:前の|直前の)相手のターンに自分の(.*?)ホロメンがダウンしてい(?:る|て)$/))) return parseCond(`直前の相手のターンに自分の${m[1]}ホロメンがダウンしていた`);
  if ((m = s.match(/^(?:前の|直前の)相手のターンにダウンしていた自分のホロメンが〈([^〉]+)〉$/))) { const nm = m[1]; return x => x.g.s.log.some(e => e.k === "down" && e.t === x.g.s.turn - 1 && e.a[0] === me(x).name && e.a[1] === nm); }
  if ((m = s.match(/^このターンの自分のメインステップに(.+)$/))) return parseCond("このターンに" + m[1]);
  if ((m = s.match(/^自分の(白|緑|赤|青|紫|黄)ホロメンが相手のホロメンをダウンさせた$/))) {
    const col = COLOR_JA[m[1]];
    return x => { const L = x.g.s.log; let i = L.length - 1; for (; i >= 0 && L[i].t === x.g.s.turn; i--) if (L[i].k === "down" && L[i].a[0] !== me(x).name) break;
      if (i < 0 || L[i].t !== x.g.s.turn) return false; for (let j = i - 1; j >= 0 && L[j].t === x.g.s.turn; j--) if (L[j].k === "arts" && L[j].a[0] === me(x).name) return x.g.allH(x.pi).some(h => x.g.top(h).name === L[j].a[1] && (x.g.top(h).color || []).includes(col));
      return false; };
  }
  // アーツの結果
  if (/^このアーツで相手の(センター|コラボ)?ホロメンをダウンさせた$/.test(s)) { const pos = (s.match(/相手の(センター|コラボ)/) || [])[1]; return x => !!x.ctx.down && (!pos || x.ctx.targetPos === POSMAP[pos]); }
  if ((m = s.match(/^与えたダメージが(\d+)(以上|以下)$/))) { const n = +m[1]; return x => cmp(x.ctx.dealt || 0, n, m[2]); }
  // サイコロ
  if ((m = s.match(/^出た目の合計数が(\d+)(以上|以下)$/))) { const n = +m[1]; return x => cmp((x.ctx.diceAll || []).reduce((a, b) => a + b, 0), n, m[2]); }
  if ((m = s.match(/^自分の出た目の数が相手(以上|以下|より大きい|より小さい)$/))) return x => x.ctx.dice != null && x.ctx.oppDice != null && cmp(x.ctx.dice, x.ctx.oppDice, m[1]);
  if (/^自分が勝った$/.test(s)) return x => x.ctx.won === true;
  if (/^相手のステージのホロメン全員が、相手の推しホロメンと異なる色を持つ$/.test(s)) return x => { const o = x.g.opp(x.pi); if (o === null) return false; const oc = (x.g.def(x.g.P(o).oshi) || {}).color || [], hs = x.g.allH(o); return hs.length > 0 && hs.every(h => !(x.g.top(h).color || []).some(c => oc.includes(c))); };
  if ((m = s.match(/^このホロメンに((?:〈[^〉]+〉か)*〈[^〉]+〉)が付いている$/))) { const ns = [...m[1].matchAll(/〈([^〉]+)〉/g)].map(y => y[1]); return x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return !!f && f.h.support.some(id => ns.includes(x.g.def(id).name)); }; }
  if ((m = s.match(/^(?:このアーツで相手の(センター)?ホロメンをダウンさせた時、)?与えたダメージが残りHPを(?:(\d+)以上)?オーバーして(?:いれば|いた)$/))) { const n = m[2] ? +m[2] : 1, c = !!m[1]; return x => !!x.ctx.down && (!c || x.ctx.targetPos === "center") && (x.ctx.overkill || 0) >= n; }
  if ((m = s.match(/^このゲーム中に、自分の(?:〈[^〉]+〉の)?(SP)?推しスキル「([^」]+)」を使っていた$/))) { const nm = m[2]; return x => x.g.s.log.some(e => e.k === "oshi" && e.a[0] === x.g.P(x.pi).name && e.a[1] === nm); }
  if (/^そのパフォーマンスステップに自分のライフが減っていた$/.test(s)) return x => (x.g.turnStat ? x.g.turnStat(x.pi, "lifeLost") : 0) > 0;
  if (/^このターンにこのホロメンがアーツを使っていた$/.test(s)) return x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return !!f && x.g.s.log.some(e => e.k === "arts" && e.t === x.g.s.turn && e.a[0] === x.g.P(x.pi).name && e.a[1] === x.g.top(f.h).name); };
  if (/^自分のステージのホロメンが(\d+)人以下$/.test(s)) { const n = +s.match(/(\d+)/)[1]; return x => x.g.allH(x.pi).length <= n; }
  if (/^出た目の合計数がお互いのライフの合計数と同じ$/.test(s)) return x => { const o = x.g.opp(x.pi); return (x.ctx.diceAll || []).reduce((a, b) => a + b, 0) === x.g.P(x.pi).life.length + (o === null ? 0 : x.g.P(o).life.length); };
  return null;
}


/** 数・有無の条件（「自分のステージにホロメンが3人以上いる」「相手の手札が7枚以上ある」など） */
function parseCondCount(s) {
  let m;
  s = s.replace(/の枚数が/, "が");
  const r0 = parseCondExtra(s); if (r0) return r0;
  const side = (x, w) => w === "相手" ? x.g.opp(x.pi) : x.pi;
  const zoneItems = (x, q, z) => {
    if (q === null || q === undefined) return [];
    const g = x.g, P = g.P(q);
    if (z === "ステージ") { const out = []; for (const h of g.allH(q)) { out.push(g.top(h)); for (const id of h.support) out.push(g.def(id)); for (const id of h.cheers) out.push(Object.assign({}, g.def(id), { color: [g.cheerColor(id)] })); } return out; }
    const key = { アーカイブ: "archive", 手札: "hand", ホロパワー: "holopower", デッキ: "deck", エールデッキ: "cheerDeck", ライフ: "life" }[z];
    return key ? P[key].map(id => g.def(id)) : null;
  };
  const cmp = (n, k, op) => op === "以上" ? n >= k : op === "以下" ? n <= k : n === k;
  // 「XのY(の枚数)がN枚以上」
  m = s.match(/^(自分|相手)の(ステージ|アーカイブ|手札|ホロパワー|デッキ|エールデッキ|ライフ)(?:に|の)?(.*?)(?:の枚数)?が(?:(\d+)(?:枚|人)?(以上|以下)?)?(?:ある|いる|あり)?$/);
  if (m) {
    const [, who, z, what, num, op] = m;
    const f = what ? parseFilter(what.replace(/^の/, "")) : () => true;
    if (!f) return null;
    if (!num && !what) return null;
    const k = num ? +num : 1, o = num ? (op || "") : "以上";
    if (z === "ステージ" && !what) return null;
    return x => { const it = zoneItems(x, side(x, who), z); return !!it && cmp(it.filter(c => (z !== "ステージ" || what) && f(c)).length, k, o); };
  }
  m = s.match(/^(自分|相手)の(ステージ|アーカイブ|手札|ホロパワー)に(.+?)がいない$/);
  if (m) { const f = parseFilter(m[3]); if (f) return x => !zoneItems(x, side(x, m[1]), m[2]).some(f); }
  // 「自分のコラボホロメンがいない」「自分の#3期生を持つセンターホロメンがいる」
  m = s.match(/^((?:自分|相手)の.+?(?:ホロメン|〉))が(いる|いない)$/);
  if (m) { const h = parseHolo(m[1]); if (h) return x => { const q = h.side === "opp" ? x.g.opp(x.pi) : x.pi; if (q === null) return m[2] === "いない"; const P = x.g.P(q); let c = []; for (const p of h.pos || ["center", "collab", "back"]) c.push(...(p === "back" ? P.back : [P[p]]).filter(Boolean)); c = c.filter(y => (!h.filter || h.filter(x.g.top(y))) && (!h.hfilter || h.hfilter(x.g, y, x.pi))); return m[2] === "いる" ? c.length > 0 : c.length === 0; }; }
  // 付いているもの
  m = s.match(/^このホロメンに(.+?)が付いて(いる|いない)$/);
  if (m) { const f = parseFilter(m[1]); if (f) return x => { const f2 = x.ctx.hid && x.g.findH(x.ctx.hid); const has = !!f2 && f2.h.support.some(id => f(x.g.def(id))); return m[2] === "いる" ? has : !has; }; }
  m = s.match(/^このホロメンのHPが減って(いる|いない)$/);
  if (m) return x => { const f2 = x.ctx.hid && x.g.findH(x.ctx.hid); const d = !!f2 && f2.h.dmg > 0; return m[1] === "いる" ? d : !d; };
  if (/^自分の推しホロメンが推しステージスキルを持つ$/.test(s)) return x => { const o = x.g.def(x.g.P(x.pi).oshi) || {}; return (o.skills || []).some(k => k.kind === "stage") || /推しステージスキル/.test(JSON.stringify(o.skills || o.text || "")); };
  m = s.match(/^自分の(ライフ|手札|ホロパワー|アーカイブ|ステージのエール)(?:の枚数)?が相手より(少ない|多い)$/);
  if (m) return x => { const o = x.g.opp(x.pi); if (o === null) return false; const n = q => m[1] === "ステージのエール" ? x.g.allH(q).reduce((a, h) => a + h.cheers.length, 0) : x.g.P(q)[{ ライフ: "life", 手札: "hand", ホロパワー: "holopower", アーカイブ: "archive" }[m[1]]].length; return m[2] === "少ない" ? n(x.pi) < n(o) : n(x.pi) > n(o); };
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
  if ((m = s.match(/^(?:(.+?)を)?(\d+)枚(?:以上)?(?:出した|ステージに出した)$/))) {
    const f = m[1] ? parseFilter(m[1]) : null, n = +m[2]; if (m[1] && !f) return null;
    return x => (x.ctx.moved || []).filter(id => !f || f(x.g.def(id))).length >= n;
  }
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
  if ((m = s.match(/^自分のステージに(#\S+?)を持つ(Debut|1st|2nd|Buzz|Spot)ホロメンがいる$/))) { const t = m[1], b = m[2]; return x => H(x, me(x)).some(h => { const d = x.g.top(h); return (d.tags || []).includes(t) && (b === "Buzz" ? d.buzz : d.bloom === b || (d.alsoBloom || []).includes(b)); }); }
  if ((m = s.match(/^自分のステージに(Debut|1st|2nd|Buzz|Spot)ホロメンがいる$/))) { const b = m[1]; return x => H(x, me(x)).some(h => { const d = x.g.top(h); return b === "Buzz" ? d.buzz : d.bloom === b || (d.alsoBloom || []).includes(b); }); }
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
/** 予約した効果（「次の…パフォーマンスステップが開始する時」）の手順。盤面の記録には番号だけを残す */
const DELAYED = new Map();
export function delayedSteps(id) { return DELAYED.get(id) || null; }
/** 文を手順にする。条件の主語が省かれた文（「サポートカードなら」「4回目のアーツなら」）は、前の条件から補って自動で判定する */
export function compile(text) {
  const r = compile0(text);
  // 「Aなら、かわりに、B」（前の文の効果を置き換える。アーツ+の置き換えは別に扱う）
  if (/なら、かわりに、/.test(normText(String(text || "")))) {
    const k = r.steps.findIndex((st, i) => i > 0 && st.t === "if" && st.cond && !st.else && !(st.then || []).some(x => x.t === "artsPlus" || x.t === "artsMod" || x.replace) && new RegExp(st.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "なら、かわりに、").test(normText(text)));
    if (k > 0) { const st = r.steps[k]; r.steps = [Object.assign({}, st, { then: [...st.then, ...r.steps.slice(k + 1)], else: r.steps.slice(0, k) })]; }
  }
  { const k = r.steps.findIndex(st => st.t === "manual" && /^.+?なら、かわりに、.+$/.test(normText(st.text)));
    if (k > 0) { const mm = normText(r.steps[k].text).match(/^(.+?)なら、かわりに、(.+)$/); const c = parseCond(mm[1]); const alt = c && compileSentence(mm[2]);
      if (alt) r.steps = [{ t: "if", cond: c, text: mm[1], then: [...alt.steps, ...r.steps.slice(k + 1)], else: r.steps.slice(0, k) }]; } }
  let prev = null;
  const walk = arr => { for (const st of arr || []) {
    // 「次の自分（相手）のパフォーマンスステップが開始する時、…」：あとで働く効果として予約する
    if (st.t === "if" && !st.cond && st.text) { const dm = normText(st.text).match(/^次の(自分|相手)のパフォーマンスステップが開始する$/); if (dm) { st.t = "delay"; st.who = dm[1] === "自分" ? "me" : "opp"; } }
    if ((st.t === "if" || st.t === "require") && st.text) {
      if (!st.cond && prev) { const f = elided(prev, normText(st.text)); if (f) { st.cond = f.cond; st.text = f.text; } }
      if (st.cond) prev = st.text;
    }
    walk(st.then); walk(st.else); walk(st.branches); (st.options || []).forEach(o => walk(o.steps));
  } };
  walk(r.steps);
  let ask = 0; const cnt = arr => (arr || []).forEach(st => { if ((st.t === "if" || st.t === "require") && !st.cond) ask++; cnt(st.then); cnt(st.else); cnt(st.branches); (st.options || []).forEach(o => cnt(o.steps)); });
  cnt(r.steps); r.ask = ask;
  return r;
}
function elided(prev, frag) {
  // 「このホロメンに赤エールと青エールが付いている」→「どちらか1色しか付いていない」
  let m = prev.match(/^(.+?)に(白|緑|赤|青|紫|黄)エールと(白|緑|赤|青|紫|黄)エールが付いている$/);
  if (m && /^どちらか1色しか付いていない$/.test(frag)) { const a = parseCond(`${m[1]}に${m[2]}エールが付いている`), b = parseCond(`${m[1]}に${m[3]}エールが付いている`); if (a && b) return { cond: x => a(x) !== b(x), text: `${m[1]}に${m[2]}エールか${m[3]}エールのどちらか1色だけが付いている` }; }
  const cands = [];
  // 数字だけ違う：「…3回目のアーツ」→「4回目のアーツ」、「…5枚以上ある」→「10枚以上ある」
  const gen = frag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\d+/g, "\\d+");
  if (/\d/.test(frag)) { const re = new RegExp(gen + "$"); if (re.test(prev)) cands.push(prev.replace(re, frag)); }
  if (/^\d+(?:枚|人)?(?:以上|以下)$/.test(frag)) cands.push(prev.replace(/\d+(?:枚|人)?(?:以上|以下)(.*)$/, frag + "$1"));
  // 色だけ違う：「自分のステージに赤エールがある」→「青エールがある」
  if (/^(白|緑|赤|青|紫|黄)エール/.test(frag)) cands.push(prev.replace(/(白|緑|赤|青|紫|黄)エール.*$/, frag));
  // 主語を補う：「アーカイブしたカードが、ホロメン」→「サポートカード」
  if (!/が/.test(frag)) cands.push(prev.replace(/が、?[^が]*$/, "が" + frag));
  for (const t of cands) { if (t === prev) continue; const c = parseCond(t); if (c) return { cond: c, text: t }; }
  return null;
}
function compile0(text) {
  const steps = [];
  let auto = 0, manual = 0, ask = 0, prevCond = null;
  const all = sentences(text);
  const oi = all.findIndex(x => /^以下の能力から1つを選んで使う。$/.test(normText(x)));
  if (oi >= 0) {
    // ■で始まる文ごとに選択肢を作る（次の■までが1つ）
    const head = compile(all.slice(0, oi).join("\n"));
    const opts = [];
    for (const x of all.slice(oi + 1)) { if (/^■/.test(x) || !opts.length) opts.push([x.replace(/^■/, "")]); else opts[opts.length - 1].push(x); }
    const cs = opts.map(o => ({ label: o.join("").slice(0, 40), c: compile(o.join("\n")) }));
    if (cs.every(o => o.c.manual === 0)) {
      return { steps: [...head.steps, { t: "chooseOne", options: cs.map(o => ({ label: o.label, steps: o.c.steps })) }], auto: head.auto + 1 + cs.reduce((n, o) => n + o.c.auto, 0), manual: head.manual, ask: head.ask };
    }
  }
  for (const sen0 of all) {
    let sen = sen0;
    // 「8枚以上なら、かわりに、…」：前の文の条件の数だけを変えたもの
    const ell = normText(sen).match(/^(\d+(?:枚|人)?(?:以上|以下))(?:ある|減っている)?(?:なら|の時)、(.+)$/);
    if (ell && prevCond && /\d+(?:枚|人)?(?:以上|以下)/.test(prevCond)) {
      const toks = [...prevCond.matchAll(/\d+(?:枚|人)?(?:以上|以下)/g)], last = toks[toks.length - 1];
      sen = prevCond.slice(0, last.index) + ell[1] + prevCond.slice(last.index + last[0].length) + "なら、" + ell[2];
    }
    const pc = normText(sen).replace(/^(そして|その後|さらに)、?/, "").replace(/^\[[^\]]+限定\]/, "").match(/^(.+?)(?:なら|の時)、/);
    if (pc) prevCond = pc[1];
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
      m = sen.match(/^この(?:ツール|マスコット|ファン)が付いている(.*?)の(アーツ|HP)\+(\d+)。$/);
      if (m) {
        let subj = m[1], ok = true;
        if (subj !== "ホロメン") {
          subj = subj.replace(/^\[([^\]]+)\]の(〈[^〉]+〉)$/, (_, a, n) => "[" + a.split("か").map(x => x + n).join("か") + "]");
          const f = parseFilter(subj) || parseFilter(subj.replace(/ホロメン$/, "") + "ホロメン");
          ok = !!f && f(holderDef);
        }
        if (ok) { if (m[2] === "HP") hp += +m[3]; else arts += +m[3]; }
      }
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
  NOW.g = g; NOW.pi = ctx.pi; NOW.chosen = ctx.chosen[0] || ctx.hid || null; NOW.ctx = ctx;
  { const ph = steps.find(s => s.t === "perHoloCap"); if (ph) ctx.perHoloCap = ph.n; }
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
        else if (st.else) await runSteps(g, st.else, ctx, ui);
        break;
      }
      case "optCost": {
        const can = st.cost ? canPay(g, ctx, st.cost) : true;
        if (!can) break;
        const q = /アーカイブ$/.test(st.text) ? `${st.text}しますか？` : /付け替え$/.test(st.text) ? `${st.text}ますか？` : `「${st.text}」を行いますか？`;
        const yes = await ui.ask(q, ["はい", "いいえ"]);
        if (yes !== "はい") break;
        if (st.cost) { const paid = await pay(g, ctx, st.cost, ui); ctx.paid = paid; if (paid === 0) break; }
        if (st.costN) {
          // 「…を戻せる:…」の「戻す」部分をコストとして先に行う。何も動かせなかったら、続きの効果は行わない
          const fp = () => JSON.stringify([0, 1].map(q => { if (q !== pi && q !== opp) return 0; const P = g.P(q); if (!P) return 0; return [P.hand.length, P.deck.length, P.archive.length, P.holopower.length, P.cheerDeck.length, ...g.allH(q).map(h => h.cards.length + ":" + h.cheers.length + ":" + h.support.length)]; }));
          const before = fp();
          await runSteps(g, st.then.slice(0, st.costN), ctx, ui);
          if (ctx.stopped || fp() === before) { await ui.toast(`支払えなかったので、続きの効果は行いません：${st.text}`); break; }
          await runSteps(g, st.then.slice(st.costN), ctx, ui);
          break;
        }
        await runSteps(g, st.then, ctx, ui);
        break;
      }
      case "delay": {
        const id = `d${g.s.turn}-${(g.s.delayN = (g.s.delayN || 0) + 1)}-${Math.floor(Math.random() * 1e6)}`;
        DELAYED.set(id, st.then);
        (g.s.delayed = g.s.delayed || []).push({ id, p: pi, forPi: st.who === "me" ? pi : opp, turn: g.s.turn, inPerf: g.s.step === "performance", label: st.text, ctx: { chosen: ctx.chosen || [], hid: ctx.hid || null } });
        await ui.toast(`予約：${st.text}時に処理します`);
        break;
      }
      case "takenMod": {   // 受けるダメージ-N（このターンの間）
        const hs = st.name ? g.allH(pi).filter(h => g.hasName(g.top(h), st.name)).map(h => h.hid) : [(ctx.chosen || [])[0] || ctx.target].filter(Boolean);
        for (const hid of hs) g.s.mods.push({ hid, val: -st.v, turn: g.s.turn, taken: true });
        if (hs.length) await ui.toast(`受けるダメージ-${st.v}`);
        break;
      }
      case "drawPerArts": {   // このターンに〈…〉がアーツを使った回数
        const f = parseFilter(st.filterText); const name = g.P(pi).name;
        const n = g.s.log.filter(e => e.k === "arts" && e.t === g.s.turn && e.a[0] === name && (() => { const d = g.allH(pi).map(h => g.top(h)).find(d => d.name === e.a[1]) || (g.db.cards || []).find?.(c => c.name === e.a[1]); return !!d && f(d); })()).length;
        if (n) g.mDraw(pi, n * st.n);
        await ui.toast(`アーツを使った回数 ${n}回 → ${n * st.n}枚引く`);
        break;
      }
      case "alsoBloom": {   // このターンの間、選んだホロメンは○○ホロメンとしても扱う
        for (const hid of (ctx.chosen || []).filter(h => g.findH(h))) g.s.mods.push({ hid, val: 0, turn: g.s.turn, alsoBloom: st.b });
        if ((ctx.chosen || []).length) await ui.toast(`このターンの間、${st.b}ホロメンとしても扱います`);
        break;
      }
      case "repeat": {   // 「X1枚につき、Y」
        const cnt = Math.floor(countFor(g, ctx, st.per, st.unit) / (st.div || 1));
        if (!cnt) { await ui.toast(`（${st.per}：0）`); break; }
        for (let k = 0; k < Math.min(cnt, ctx.capCount || 99); k++) { await runSteps(g, st.steps, ctx, ui); if (g.s.step === "over") break; }
        break;
      }
      case "healPerDealt": { const f = ctx.hid && g.findH(ctx.hid); const v = Math.floor((ctx.dealt || 0) / st.per) * st.v; if (f && v && f.h.dmg) g.mDamage(ctx.hid, -Math.min(v, f.h.dmg)); break; }
      case "pickEach": {   // [AとB]1枚ずつ
        const P = g.P(pi), got = [];
        for (let k = 0; k < st.filters.length; k++) {
          const zone = st.from === "looked" ? ctx.looked : P.deck;
          const cands = zone.filter(id => !got.includes(id) && st.filters[k](g.def(id)));
          if (!cands.length) { await ui.toast(`${st.descs[k]} がありません`); continue; }
          const pick = await ui.chooseCards(`${st.descs[k]}を1枚選ぶ`, st.from === "looked" ? zone.filter(id => !got.includes(id)) : cands, st.from === "looked" ? 1 : 0, 1, cands);
          if (pick[0]) got.push(pick[0]);
        }
        for (const id of got) { if (st.to === "stage") g.mPlaceH(id, "back"); else g.mMove(id, "hand", pi); }
        if (st.from === "looked") ctx.looked = ctx.looked.filter(id => !got.includes(id));
        ctx.revealed = [...(ctx.revealed || []), ...got]; ctx.moved = [...(ctx.moved || []), ...got];
        if (st.from === "deck") g.mShuffle(pi, "deck");
        break;
      }
      case "chooseEach": {   // [〈A〉と〈B〉]1人ずつ
        if (st.optional) { const y = await ui.ask("行いますか？", ["はい", "いいえ"]); if (y !== "はい") { ctx.stopped = true; break; } }
        const got = [];
        for (let k = 0; k < st.filters.length; k++) {
          const t2 = await chooseHolo(g, ctx, { side: "me", pos: null, n: 1, filter: st.filters[k], excludeList: got }, ui, `${st.descs[k]}を1人選ぶ`);
          if (t2[0]) got.push(t2[0]);
        }
        ctx.chosen = got; NOW.chosen = got[0] || null;
        break;
      }
      case "chooseMany": {
        if (st.optional) { const y = await ui.ask("行いますか？", ["はい", "いいえ"]); if (y !== "はい") { ctx.stopped = true; break; } }
        const got = [];
        for (let k = 0; k < st.max; k++) { const t2 = await chooseHolo(g, ctx, Object.assign({}, st.holo, { n: 1, excludeList: got }), ui, `ホロメンを選ぶ（${k + 1}人目／${st.min}~${st.max}人）`); if (!t2[0]) break; got.push(t2[0]); }
        ctx.chosen = got;
        break;
      }
      case "cheerToEach": {   // 選んだホロメンに1枚ずつ送る
        if (ctx.stopped) break;
        const P = g.P(pi);
        for (const hid of (ctx.chosen || []).filter(h => g.findH(h))) {
          const zone = st.from === "cheerDeck" ? P.cheerDeck : P.archive;
          const cands = zone.filter(id => st.filter(g.def(id))); if (!cands.length) break;
          const f = g.findH(hid);
          const pick = await ui.chooseCards(`${g.top(f.h).name} に送るエールを選ぶ`, cands, 1, 1);
          if (pick[0]) { g.mMove(pick[0], { hid, as: "cheer" }); (ctx.sent = ctx.sent || []).push(pick[0]); (ctx.sentTo = ctx.sentTo || []).push(hid); }
        }
        break;
      }
      case "attachMany": {   // アーカイブ（デッキ）から好きな枚数選んで付ける
        const P = g.P(pi), zone = st.from === "deck" ? P.deck : P.archive;
        const cands = zone.filter(id => st.filter(g.def(id)));
        if (!cands.length) { await ui.toast(`${st.desc} がありません`); break; }
        const mx = Math.min(st.max, cands.length), mn = Math.min(st.min, mx);
        const ids = await ui.chooseCards(`付ける${st.desc}を選ぶ（${mn === mx ? mx : mn + "～" + (st.max >= 99 ? "好きな枚数" : mx)}）`, cands, mn, mx);
        let one = null;
        for (const id of ids) {
          let hid = one;
          if (!hid) { const t2 = await chooseHolo(g, ctx, Object.assign({}, st.holo, { n: 1 }), ui, `${g.def(id).name} を付けるホロメン`); hid = t2[0]; if (!st.spread) one = hid; }
          if (hid) g.mMove(id, { hid, as: "support" });
        }
        ctx.moved = ids;
        break;
      }
      case "cheerShift": {   // エールの付け替え
        const P = g.P(pi); let pool = [], selfHid = null;
        if (st.from === "self") { if (ctx.down) { pool = ctx.down.cheers.filter(id => P.archive.includes(id)); selfHid = ctx.down.hid; } else { const f = ctx.hid && g.findH(ctx.hid); if (f) { pool = f.h.cheers.slice(); selfHid = f.h.hid; } } }
        else if (st.from === "stage") for (const h of g.allH(pi)) pool.push(...h.cheers);
        else { const hs = g.allH(pi).filter(h => (!st.fromHolo.filter || st.fromHolo.filter(g.top(h))) && (!st.fromHolo.hfilter || st.fromHolo.hfilter(g, h, pi))); for (const h of hs) pool.push(...h.cheers); }
        if (st.cols) pool = pool.filter(id => st.cols.includes(g.cheerColor(id)));
        if (!pool.length) { if (st.optional || st.min === 0) await ui.toast("付け替えられるエールがありません"); break; }
        const holo = Object.assign({ side: "me", pos: null, n: 1 }, st.holo || {}, { n: 1, exclude: selfHid });
        if (st.optional) { const y = await ui.ask(`エールを付け替えますか？`, ["はい", "いいえ"]); if (y !== "はい") break; }
        const mx = Math.min(st.max, pool.length), mn = Math.min(st.min, mx);
        const ids = await ui.chooseCards(`付け替えるエールを選ぶ（${mn === mx ? mx : mn + "～" + mx}枚）`, pool, mn, mx);
        if (st.one) { const t2 = await chooseHolo(g, ctx, holo, ui, "エールを付けるホロメン"); if (t2[0]) for (const id of ids) g.mMove(id, { hid: t2[0], as: "cheer" }); }
        else for (const id of ids) { const L = g.locate(id); const t2 = await chooseHolo(g, ctx, Object.assign({}, holo, { exclude: selfHid || (L && L.h && L.h.hid) }), ui, `${g.def(id).name} を付けるホロメン`); if (t2[0]) g.mMove(id, { hid: t2[0], as: "cheer" }); }
        break;
      }
      case "artsModTopHp": {
        const hs = g.allH(pi); if (!hs.length) break;
        const left = h => g.hpOf(h) - h.dmg, mx = Math.max(...hs.map(left));
        for (const h of hs.filter(h => left(h) === mx)) g.mMod(h.hid, st.v);
        break;
      }
      case "costModColor": { const hs = await chooseHolo(g, ctx, st.holo, ui, "アーツに必要なエールを減らすホロメン"); for (const hid of hs) g.s.mods.push({ hid, val: 0, turn: g.s.turn, costDownColor: { c: st.c, n: st.n } }); break; }
      case "chosenStackTo": {
        const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]); if (!f) break;
        if (st.optional) { const y = await ui.ask(`${g.top(f.h).name}（重なっているホロメンすべて）を${st.to === "hand" ? "手札に戻しますか" : "デッキの下に戻しますか"}？`, ["はい", "いいえ"]); if (y !== "はい") break; }
        if (st.to === "hand") g.mRemoveH(ctx.chosen[0], "hand"); else g.mReturnHToDeck(ctx.chosen[0], "bottom");
        break;
      }
      case "underToHand": {
        const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]); if (!f) break;
        const under = f.h.cards.slice(0, -1); if (!under.length) break;
        const ids = await ui.chooseCards("手札に戻す重なっているホロメンを選ぶ", under, Math.min(st.min, under.length), Math.min(st.n, under.length));
        for (const id of ids) g.mMove(id, "hand", pi);
        break;
      }
      case "specialPer": {
        const hid = st.who === "chosen" ? (ctx.chosen || [])[0] : ctx.target; const f = hid && g.findH(hid); if (!f) break;
        const n = st.what === "cheer" ? f.h.cheers.length : (g.top(f.h).baton || []).length; if (!n) break;
        const src = ctx.hid && g.findH(ctx.hid);
        g.mDamage(hid, n * st.v, { special: true, attacker: src && src.pi !== f.pi ? src.h : undefined });
        break;
      }
      case "holoCheerTo": {
        const hs = g.allH(pi).filter(h => (!st.holo.filter || st.holo.filter(g.top(h))) && (!st.holo.hfilter || st.holo.hfilter(g, h, pi)));
        const pool = hs.flatMap(h => h.cheers); if (!pool.length) { await ui.toast("対象のエールがありません"); break; }
        if (st.optional) { const y = await ui.ask("エールをアーカイブしますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const ids = await ui.chooseCards("アーカイブするエールを選ぶ", pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.paidIds = [...(ctx.paidIds || []), ...ids]; ctx.paid = (ctx.paid || 0) + ids.length;
        break;
      }
      case "bothHandBottom": { ctx.returnedBy = {}; for (const q of [pi, opp].filter(q => q !== null)) { const ids = g.P(q).hand.slice(); ctx.returnedBy[q] = ids.length; for (const id of ids) g.mMove(id, "deckBottom", q); } break; }
      case "bothDrawReturned": for (const [q, n] of Object.entries(ctx.returnedBy || {})) if (n) g.mDraw(+q, n); break;
      case "lookedTopOrBottom": { for (const id of ctx.looked.slice()) { const a = await ui.ask(`${g.def(id).name} をデッキの上と下のどちらに戻しますか？`, ["上", "下"]); g.mMove(id, a === "上" ? "deckTop" : "deckBottom", pi); } ctx.looked = []; break; }
      case "usingToDeck": { if (ctx.dice === st.unless) break; const id = ctx.usingCard; const P = g.P(pi); if (id && P.archive.includes(id)) { g.mMove(id, "deckBottom", pi); g.mShuffle(pi, "deck"); await ui.toast("このカードをデッキに戻してシャッフルしました"); } break; }
      case "handToF": {
        const P = g.P(pi), cands = P.hand.filter(id => id !== ctx.usingCard && st.filter(g.def(id)));
        if (!cands.length) { if (!st.optional) await ui.toast(`手札に${st.desc}がありません`); ctx.stopped = !st.optional; break; }
        if (st.optional) { const y = await ui.ask(`手札の${st.desc}をデッキに戻しますか？`, ["はい", "いいえ"]); if (y !== "はい") break; }
        const ids = await ui.chooseCards(`デッキに戻す${st.desc}を選ぶ`, P.hand, Math.min(st.n, cands.length), Math.min(st.n, cands.length), cands);
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.revealed = [...(ctx.revealed || []), ...ids]; ctx.moved = ids;
        break;
      }
      case "perHoloCap": ctx.perHoloCap = st.n; break;
      case "fxBloom": {   // 効果でBloomさせる（手札・アーカイブ・デッキのホロメンを使う）
        const P = g.P(pi);
        let cands = st.holo.selfOnly ? [ctx.hid && g.findH(ctx.hid)].filter(Boolean).map(f => f.h) : st.holo.chosen ? (ctx.chosen || []).map(h => g.findH(h)).filter(Boolean).map(f => f.h) : g.allH(pi).filter(h => (!st.holo.filter || st.holo.filter(g.top(h))) && (!st.holo.hfilter || st.holo.hfilter(g, h, pi)) && (!st.holo.pos || st.holo.pos.includes(g.findH(h.hid).pos)));
        if (st.holo.notSelf) cands = cands.filter(h => h.hid !== ctx.hid);
        if (/Bloomした/.test(st.cond)) cands = cands.filter(h => h.bloomed === g.s.turn && (!/Debutホロメンから/.test(st.cond) || (h.cards.length >= 2 && g.def(h.cards[h.cards.length - 2]).bloom === "Debut")));
        if (/出した|ステージに出た/.test(st.cond)) cands = cands.filter(h => h.entered === g.s.turn || h.enteredTurn === g.s.turn);
        const selfF = ctx.hid && g.findH(ctx.hid);
        const zone = st.from === "hand" ? P.hand : st.from === "archive" ? P.archive : st.from === "under" ? (selfF ? selfF.h.cards.slice(0, -1) : []) : P.deck;
        const LV = { Debut: 0, Spot: 0, "1st": 1, "2nd": 2 };
        const ok = (h, id) => { const d = g.def(id), top = g.top(h); if (d.type !== "holomem" || (st.fromF && !st.fromF(d))) return false; const a = LV[top.bloom], b = LV[d.bloom]; const nameOk = d.name === top.name || (d.extra || "").includes("〈" + top.name + "〉") || (top.extra || "").includes("〈" + d.name + "〉"); return nameOk && b > 0 && (b === a + 1 || (b === a && a >= 1)); };
        cands = cands.filter(h => zone.some(id => ok(h, id)));
        if (!cands.length) { await ui.toast("Bloomできるホロメンがいません"); break; }
        if (st.optional) { const y = await ui.ask("Bloomさせますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const t2 = await chooseHolo(g, ctx, { side: "me", pos: null, n: 1, filter: null, excludeList: g.allH(pi).filter(h => !cands.includes(h)).map(h => h.hid) }, ui, "Bloomさせるホロメン");
        const f = t2[0] && g.findH(t2[0]); if (!f) break;
        const ids = zone.filter(id => ok(f.h, id));
        const pick = await ui.chooseCards("Bloomに使うホロメンを選ぶ", ids, 1, 1);
        if (!pick[0]) break;
        g.mBloomFx(pick[0], f.h.hid);
        if (st.from === "deck") g.mShuffle(pi, "deck");
        const kw = (g.def(pick[0]).keywords || []).find(k => k.kind === "bloom");
        if (kw) { await ui.toast(`ブルームエフェクト「${kw.name}」`); await runSteps(g, compile(kw.text).steps, { pi, hid: f.h.hid }, ui); }
        break;
      }
      case "costModChosen": {
        for (const hid of (ctx.chosen || []).filter(h => g.findH(h))) {
          if (st.replace) { const prev = g.s.mods.filter(x => x.costDown && x.kind === "arts" && x.hid === hid && x.turn === g.s.turn).reduce((n, x) => n + x.costDown, 0); const add = st.n - prev; if (add > 0) g.s.mods.push({ hid, val: 0, turn: g.s.turn, costDown: add, kind: "arts" }); }
          else g.s.mods.push({ hid, val: 0, turn: g.s.turn, costDown: st.n, kind: "arts" });
        }
        break;
      }
      case "artsPerColor": {
        const hs = g.allH(pi).filter(h => (!st.holo.filter || st.holo.filter(g.top(h))) && (!st.holo.hfilter || st.holo.hfilter(g, h, pi)));
        for (const h of hs) { const n = new Set(h.cheers.map(id => g.cheerColor(id))).size; if (n) g.mMod(h.hid, n * st.v); }
        break;
      }
      case "handAnyTo": {
        const P = g.P(pi); if (!P.hand.length) break;
        const ids = await ui.chooseCards("デッキの下に戻す手札を選ぶ（好きな枚数）", P.hand.slice(), 0, P.hand.length);
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.moved = ids;
        break;
      }
      case "specialSplit": {
        if (opp === null) break;
        for (let k = 0; k < Math.floor(st.total / st.step); k++) {
          const t2 = await chooseHolo(g, ctx, { side: "opp", pos: st.pos ? [st.pos] : null, n: 1 }, ui, `特殊ダメージ${st.step}を与える相手のホロメン（${k + 1}/${Math.floor(st.total / st.step)}）`);
          if (!t2[0]) break; const src = ctx.hid && g.findH(ctx.hid);
          g.mDamage(t2[0], st.step, { special: true, attacker: src ? src.h : undefined });
          if (g.s.step === "over") break;
        }
        break;
      }
      case "specialDistinct": {
        const hs = g.allH(pi).filter(h => (!st.holo.filter || st.holo.filter(g.top(h))) && (!st.holo.pos || st.holo.pos.includes(g.findH(h.hid).pos)));
        const n = new Set(hs.map(h => g.top(h).name)).size; if (!n || opp === null) break;
        const t2 = await chooseHolo(g, ctx, { side: "opp", pos: ["center", "back"], n: 1 }, ui, `特殊ダメージ${n * st.v}を与える相手のホロメン`);
        if (t2[0]) { const src = ctx.hid && g.findH(ctx.hid); g.mDamage(t2[0], n * st.v, { special: true, attacker: src ? src.h : undefined }); }
        break;
      }
      case "oppBackToCollab": {
        if (opp === null) break; const O = g.P(opp); if (O.collab || !O.back.length) break;
        const t2 = await chooseHolo(g, Object.assign({}, ctx, { pi: opp }), { side: "me", pos: ["back"], n: 1 }, ui, "相手がコラボポジションに移動させるバックホロメン（相手が選ぶ）");
        if (t2[0]) g.mMoveH(t2[0], "collab");
        break;
      }
      case "specialPlusMod": { const hs = st.who === "self" ? [ctx.hid] : (ctx.chosen || []); for (const hid of hs.filter(Boolean)) g.s.mods.push({ hid, val: 0, turn: g.s.turn, specialPlus: st.v, specialCenter: st.center }); break; }
      case "swapCenter": {
        const q = st.side === "opp" ? opp : pi; if (q === null) break; const P = g.P(q); if (!P.center) break;
        const cands = P.back.filter(h => (!st.filter || st.filter(g.top(h))) && (st.cond !== "HPが減っている" || h.dmg > 0) && (st.cond !== "お休みしていない" || !h.rest) && (st.cond !== "お休みしている" || h.rest));
        if (!cands.length) { await ui.toast("交代できるホロメンがいません"); break; }
        if (st.optional) { const y = await ui.ask("センターホロメンと交代させますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const oldC = P.center.hid;
        const t2 = await chooseHolo(g, Object.assign({}, ctx, { pi: q }), { side: "me", pos: ["back"], n: 1, excludeList: P.back.filter(h => !cands.includes(h)).map(h => h.hid) }, ui, "センターと交代するバックホロメン");
        if (t2[0]) { g.mMoveH(t2[0], "center"); ctx.movedBack = oldC; }
        break;
      }
      case "swapCollab": {
        const P = g.P(pi); if (!P.collab || !st.f1(g.top(P.collab))) { await ui.toast("条件に合うコラボホロメンがいません"); break; }
        const cands = P.back.filter(h => st.f2(g.top(h))); if (!cands.length) break;
        const oldC = P.collab.hid;
        const t2 = await chooseHolo(g, ctx, { side: "me", pos: ["back"], n: 1, excludeList: P.back.filter(h => !cands.includes(h)).map(h => h.hid) }, ui, "コラボと交代するバックホロメン");
        if (t2[0]) { g.mMoveH(t2[0], "collab"); ctx.movedBack = oldC; }
        break;
      }
      case "swapSelfCollab": {
        const P = g.P(pi), f = ctx.hid && g.findH(ctx.hid); if (!f || f.pos !== "back" || !P.collab) break;
        if (g.hpOf(P.collab) - P.collab.dmg > st.hpMax) { await ui.toast(`コラボホロメンの残りHPが${st.hpMax}より多いので交代できません`); break; }
        const y = await ui.ask("コラボホロメンとこのホロメンを交代しますか？", ["はい", "いいえ"]); if (y !== "はい") break;
        ctx.movedBack = P.collab.hid; g.mMoveH(ctx.hid, "collab");
        break;
      }
      case "healMovedBack": { const f = ctx.movedBack && g.findH(ctx.movedBack); if (f && f.h.dmg) g.mDamage(ctx.movedBack, -Math.min(st.v, f.h.dmg)); break; }
      case "searchDistinct": {
        const P = g.P(pi), got = [];
        for (let k = 0; k < st.n; k++) {
          const names = got.map(id => g.def(id).name);
          const cands = P.deck.filter(id => st.filter(g.def(id)) && !names.includes(g.def(id).name)); if (!cands.length) break;
          const pick = await ui.chooseCards(`${st.desc}を選ぶ（異なるカード名・${k + 1}/${st.n}）`, cands, 0, 1); if (!pick[0]) break; got.push(pick[0]);
        }
        for (const id of got) g.mMove(id, st.to, pi);
        g.mShuffle(pi, "deck"); ctx.moved = got; ctx.revealed = got;
        break;
      }
      case "revealToLooked": {
        const P = g.P(pi), cands = P.deck.filter(id => st.filter(g.def(id)));
        const ids = await ui.chooseCards(`公開する${st.desc}を選ぶ（${st.n}枚）`, cands, Math.min(st.n, cands.length), Math.min(st.n, cands.length));
        ctx.looked = [...ids]; ctx.revealed = [...ids];
        for (const id of ids) { P.deck.splice(P.deck.indexOf(id), 1); P.deck.unshift(id); }   // 公開したカード（処理が終わるまでデッキの上に置いておく）
        break;
      }
      case "searchTo": {
        const P = g.P(pi); if (!P.deck.length) break;
        const ids = await ui.chooseCards(`公開して${st.to === "archive" ? "アーカイブする" : "動かす"}カードを選ぶ`, P.deck.slice(), Math.min(st.n, P.deck.length), Math.min(st.n, P.deck.length));
        for (const id of ids) g.mMove(id, st.to, pi); g.mShuffle(pi, "deck");
        break;
      }
      case "stageSupTo": {
        const pool = g.allH(pi).flatMap(h => h.support).filter(id => st.filter(g.def(id)));
        if (pool.length < st.n && !st.optional) { await ui.toast("アーカイブするカードが足りません"); ctx.paid = 0; break; }
        if (st.optional) { const y = await ui.ask("アーカイブしますか？", ["はい", "いいえ"]); if (y !== "はい") { ctx.paid = 0; break; } }
        const ids = await ui.chooseCards("アーカイブするカードを選ぶ", pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.paid = ids.length; ctx.paidIds = ids;
        break;
      }
      case "restSelf": { const f = ctx.hid && g.findH(ctx.hid); if (f && !f.h.rest) g.mRest(ctx.hid, true); break; }
      case "selfToBack": { const f = ctx.hid && g.findH(ctx.hid); if (f && f.pos !== "back") g.mMoveH(ctx.hid, "back"); break; }
      case "underTo": {
        const hs = g.allH(pi).filter(h => st.filter(g.top(h)) && h.cards.length > 1);
        const pool = hs.flatMap(h => h.cards.slice(0, -1)); if (!pool.length) { await ui.toast("重なっているホロメンがいません"); break; }
        const ids = await ui.chooseCards("アーカイブする重なっているホロメンを選ぶ", pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        break;
      }
      case "activate": { const hs = await chooseHolo(g, ctx, st.holo, ui, "アクティブにするホロメン"); for (const hid of hs) { const f = g.findH(hid); if (f && f.h.rest) g.mRest(hid, false); } break; }
      case "pickOppArchive": {
        if (opp === null) break; const P = g.P(opp), cands = P.archive.filter(id => st.filter(g.def(id)));
        if (!cands.length) { await ui.toast("選べるカードがありません"); break; }
        ctx.picked = await ui.chooseCards("相手のアーカイブのカードを選ぶ", cands, Math.min(st.n, cands.length), Math.min(st.n, cands.length));
        break;
      }
      case "pickedTo": { const q = st.side === "opp" ? opp : pi; for (const id of ctx.picked || []) g.mMove(id, st.to, q); break; }
      case "oppSupArchive": {
        if (opp === null) break; const pool = g.allH(opp).flatMap(h => h.support).filter(id => g.def(id).sub === st.sub); if (!pool.length) break;
        const ids = await ui.chooseCards("相手がアーカイブするツール（相手が選ぶ）", pool, 1, 1); for (const id of ids) g.mMove(id, "archive", opp);
        break;
      }
      case "gameModNoRest": (g.s.gameMods = g.s.gameMods || []).push({ pi, noRestReset: st.name, name: "", v: 0 }); await ui.toast(`このゲームの間、〈${st.name}〉はリセットステップでお休みしません`); break;
      case "limitedMax": { g.P(pi).limitedMax = { turn: g.s.turn, n: st.n }; await ui.toast(`このターンはLIMITEDを${st.n}枚まで使えます`); break; }
      case "delayTurnEnd": {
        const id = `d${g.s.turn}-e${(g.s.delayN = (g.s.delayN || 0) + 1)}-${Math.floor(Math.random() * 1e6)}`;
        DELAYED.set(id, st.then);
        (g.s.delayed = g.s.delayed || []).push({ id, p: pi, forPi: g.s.active, at: "turnEnd", turn: g.s.turn, label: st.label, ctx: { chosen: ctx.chosen || [], hid: ctx.hid || null } });
        await ui.toast(`予約：${st.label}に処理します`);
        break;
      }
      case "oppCheerShift": {
        if (opp === null) break; const hs = g.allH(opp); const pool = hs.flatMap(h => h.cheers); if (!pool.length || hs.length < 2) break;
        const ids = await ui.chooseCards("付け替える相手のエールを選ぶ", pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) { const L = g.locate(id); const t2 = await chooseHolo(g, ctx, { side: "opp", pos: null, n: 1, exclude: L && L.h && L.h.hid }, ui, `${g.def(id).name} を付ける相手のホロメン`); if (t2[0]) g.mMove(id, { hid: t2[0], as: "cheer" }); }
        break;
      }
      case "restOrActive": { const f = ctx.hid && g.findH(ctx.hid); if (!f) break; const a = await ui.ask(`${g.top(f.h).name} をどうしますか？`, ["アクティブにする", "お休みさせる"]); g.mRest(ctx.hid, a !== "アクティブにする"); break; }
      case "specialCopy": {
        let srcH = null;
        if (st.src === "選んだホロメン") { const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]); srcH = f && f.h; }
        else { const q = opp; const P = q !== null ? g.P(q) : null; srcH = P && P[st.src.includes("センター") ? "center" : "collab"]; }
        const v = srcH ? srcH.dmg : 0; if (!v) { await ui.toast("受けているダメージがありません"); break; }
        const hs = await chooseHolo(g, ctx, st.holo, ui, `特殊ダメージ${v}を与えるホロメン`);
        for (const hid of hs) { const tf = g.findH(hid); const src = ctx.hid && g.findH(ctx.hid); g.mDamage(hid, v, { special: true, attacker: src && tf && tf.pi !== src.pi ? src.h : undefined }); }
        break;
      }
      case "activateSent": for (const hid of new Set(ctx.sentTo || [])) { const f = g.findH(hid); if (f && f.h.rest) g.mRest(hid, false); } break;
      case "note": await ui.toast(st.text); break;
      case "toDebut": {
        if (opp === null) break; const Q = g.P(opp);
        const cands = Q.back.filter(h => h.cards.some(id => g.def(id).bloom === "Debut") && (h.cards.length > 1 || h.support.length)).map(h => h.hid);
        if (!cands.length) { await ui.toast("Debutホロメンに戻せる相手のバックホロメンがいません"); break; }
        const t2 = await chooseHolo(g, ctx, { side: "opp", pos: ["back"], n: 1, excludeList: Q.back.filter(h => !cands.includes(h.hid)).map(h => h.hid) }, ui, "Debutホロメンに戻す相手のバックホロメン");
        const f = t2[0] && g.findH(t2[0]); if (!f) break;
        const keep = f.h.cards.find(id => g.def(id).bloom === "Debut");
        if (f.h.dmg) g.mDamage(f.h.hid, -f.h.dmg);
        for (const id of [...f.h.cards.filter(x => x !== keep), ...f.h.support]) g.mMove(id, "hand", opp);
        await ui.toast(`${g.def(keep).name} をDebutホロメンに戻しました`); break;
      }
      case "lookedAllArchiveOrTop": {
        const ids = (ctx.looked || []).slice(); if (!ids.length) break;
        const a = await ui.ask(`見たカード${ids.length}枚をどうしますか？`, ["すべてアーカイブ", "好きな順でデッキの上に戻す"]);
        if (a === "すべてアーカイブ") for (const id of ids) g.mMove(id, "archive", pi);
        else { const order = []; let left = ids.slice(); while (left.length > 1) { const p1 = await ui.chooseCards(`デッキの上に戻す順番：${order.length + 1}番目（一番上）から選ぶ`, left, 1, 1); const x = p1[0] || left[0]; order.push(x); left = left.filter(y => y !== x); } order.push(...left);
          for (const id of order.slice().reverse()) g.mMove(id, "deckTop", pi); }
        ctx.looked = []; break;
      }
      case "massReturn": {
        const qs = st.both ? [pi, opp].filter(q => q !== null) : [pi];
        for (const q of qs) { const P = g.P(q); const hand = P.hand.slice(); if (q === pi) ctx.handReturned = hand.length;
          const arc = P.archive.filter(id => st.types.includes(g.def(id).type));
          for (const id of [...hand, ...arc]) g.mMove(id, "deckBottom", q); g.mShuffle(q, "deck"); }
        await ui.toast(st.both ? "お互いの手札とアーカイブのカードをデッキに戻してシャッフルしました" : `手札${ctx.handReturned}枚とアーカイブのホロメンをデッキに戻してシャッフルしました`); break;
      }
      case "stop": ctx.stopped = true; break;
      case "searchDebutBuzz": {
        const P = g.P(pi), got = [];
        const deb = P.deck.filter(id => { const d = g.def(id); return d.type === "holomem" && d.bloom === "Debut" && P.deck.some(j => { const e = g.def(j); return e.type === "holomem" && e.buzz && e.name === d.name; }); });
        const p1 = await ui.chooseCards("Debutホロメンを選ぶ（同じカード名のBuzzホロメンもいっしょに）", deb, 0, 1);
        if (p1[0]) { got.push(p1[0]); const nm = g.def(p1[0]).name; const bz = P.deck.filter(j => { const e = g.def(j); return e.type === "holomem" && e.buzz && e.name === nm; }); const p2 = bz.length === 1 ? bz : await ui.chooseCards(`Buzzホロメン〈${nm}〉を選ぶ`, bz, 1, 1); if (p2[0]) got.push(p2[0]); }
        const gd = P.deck.filter(id => { const d = g.def(id); return d.type === "support" && (d.tags || []).includes("#Buzzグッズ"); });
        const p3 = await ui.chooseCards("#Buzzグッズを持つサポートカードを選ぶ", gd, 0, 1); if (p3[0]) got.push(p3[0]);
        for (const id of got) g.mMove(id, "hand", pi); ctx.revealed = got;
        if (got.length) await ui.toast(`公開して手札に加えた：${got.map(id => g.def(id).name).join("、")}`);
        break;
      }
      case "stageCheerArchive": {
        const pool = g.allH(pi).flatMap(h => h.cheers); if (!pool.length) break;
        const n = Math.min(st.n, pool.length);
        const ids = pool.length <= n ? pool : await ui.chooseCards(`アーカイブするステージのエールを${n}枚選ぶ`, pool, n, n);
        for (const id of ids) g.mMove(id, "archive", pi); break;
      }
      case "killSwapMod": g.s.mods.push({ val: 0, turn: g.s.turn, pi, killSwap: st.name }); ctx.chosen = []; break;
      case "oppSwapBackCenter": {
        if (opp === null) break; const Q = g.P(opp);
        if (!Q.center || !Q.back.length) { await ui.toast("交代できるホロメンがいません"); break; }
        const u2 = g._uiFor ? g._uiFor(opp) : ui;
        const t2 = await chooseHolo(g, Object.assign({}, ctx, { pi: opp }), { side: "me", pos: ["back"], n: 1 }, u2, "（相手が選ぶ）センターと交代させるバックホロメン");
        if (t2[0]) { const c0 = Q.center.hid; g.mSwapPos ? g.mSwapPos(t2[0], c0) : (g.mMoveH(c0, "back"), g.mMoveH(t2[0], "center")); }
        break;
      }
      case "moveLockNext": if (opp !== null) (g.s.moveLock = g.s.moveLock || []).push({ pi: opp, turn: g.s.turn + 1 }); await ui.toast("次の相手のターン、相手のセンターとコラボはバトンタッチ・移動・交代できません"); break;
      case "nextCut": {
        const base = { val: 0, nextCut: st.v, from: g.s.turn + 1, until: g.s.turn + 1, turn: g.s.turn, center: !!st.center, firstOnly: !!st.firstOnly, fromBloom: st.fromBloom || null, pi };
        if (st.who === "chosen") for (const hid of (ctx.chosen || []).filter(Boolean)) g.s.mods.push(Object.assign({}, base, { hid }));
        else g.s.mods.push(Object.assign({}, base, { name: st.name }));
        await ui.toast(`次の相手のターン、受けるアーツダメージ-${st.v}`); break;
      }
      case "globalArtsNext": (g.s.globalArts = g.s.globalArts || []).push({ v: st.v, until: g.s.turn + 1, hids: [pi, opp].filter(q => q !== null).flatMap(q => g.allH(q).map(h => h.hid)) }); await ui.toast(`次の相手のターン終了時まで、お互いのホロメン全員のアーツ+${st.v}`); break;
      case "extraTurn": g.s.extraTurn = { pi, after: g.s.turn }; await ui.toast("このターンの後に、もう1回自分のターンを開始します"); break;
      case "retarget": {
        if (opp === null) break; const backs = g.P(opp).back; if (!backs.length) break;
        if (st.optional) { const y = await ui.ask("このアーツの対象を相手のバックホロメンに変更しますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const t2 = await chooseHolo(g, ctx, { side: "opp", pos: ["back"], n: 1 }, ui, "新しいアーツの対象"); if (t2[0]) ctx.retarget = t2[0];
        break;
      }
      case "splitFront": ctx.splitFront = true; break;
      case "backTargetName": g.s.mods.push({ hid: null, val: 0, turn: g.s.turn, backTargetName: st.name, nth: st.nth, pi }); break;
      case "oshiCostMod": g.s.mods.push({ val: 0, turn: g.s.turn, pi, oshiCost: st.v, name: st.name }); await ui.toast(`このターン、「${st.name}」のホロパワーは${st.v}`); break;
      case "againMod": for (const hid of (ctx.chosen || []).filter(Boolean)) g.s.mods.push({ hid, val: 0, turn: g.s.turn, again: true }); break;
      case "specialOverkill": {
        const v = ctx.overkill || 0; if (!v || opp === null) break;
        const t2 = await chooseHolo(g, ctx, { side: "opp", pos: null, n: 1, filter: st.bloom ? (d => d.bloom === st.bloom) : null }, ui, `特殊ダメージ${v}を与える相手のホロメン`);
        if (t2[0]) { const src = ctx.hid && g.findH(ctx.hid); g.mDamage(t2[0], v, { special: true, attacker: src ? src.h : undefined }); }
        break;
      }
      case "specialBackSum": { if (opp === null) break; const P = g.P(opp); const v = P.back.reduce((n, h) => n + h.dmg, 0); if (!v || !P.center) break; const src = ctx.hid && g.findH(ctx.hid); g.mDamage(P.center.hid, v, { special: true, attacker: src ? src.h : undefined }); break; }
      case "specialLast": { const v = ctx.lastDealt || 0; if (!v || opp === null) break; const t2 = await chooseHolo(g, ctx, { side: "opp", pos: ["back"], n: 1 }, ui, `特殊ダメージ${v}を与える相手のバックホロメン`); if (t2[0]) g.mDamage(t2[0], v, { special: true }); break; }
      case "tokkouMod": { const hid = ctx.hid; if (hid) g.s.mods.push({ hid, val: 0, turn: g.s.turn, tokkouMod: { color: st.color, val: st.v } }); await ui.toast(`このターンの間、特攻+${st.v}`); break; }
      case "lifeLock": (g.s.lifeLock = g.s.lifeLock || []).push({ pi, turn: g.s.turn }); await ui.toast("このターンの間、自分のライフは相手の能力で減りません"); break;
      case "targetRestBack": { const f = ctx.target && g.findH(ctx.target); if (!f) break; g.mRest(ctx.target, true); if (f.pos !== "back") g.mMoveH(ctx.target, "back"); ctx.chosen = [ctx.target]; break; }
      case "noUnrestNext": for (const hid of (ctx.chosen || []).filter(Boolean)) g.s.mods.push({ hid, val: 0, turn: g.s.turn, noUnrest: true, until: g.s.turn + 1 }); break;
      case "cheerTopArchiveRange": {
        const P = g.P(pi); const mx = Math.min(st.max, P.cheerDeck.length); if (!mx) { ctx.stopped = true; break; }
        const n = mx <= st.min ? mx : +(await ui.ask("エールデッキの上からアーカイブする枚数", Array.from({ length: mx - st.min + 1 }, (_, k) => String(st.min + k))));
        const ids = P.cheerDeck.slice(0, n); for (const id of ids) g.mMove(id, "archive", pi);
        ctx.paid = ids.length; ctx.paidIds = ids;
        break;
      }
      case "chooseMonoDistinct": {
        const got = [];
        for (let k = 0; k < 2; k++) { const used = got.map(h => g.top(g.findH(h).h).color[0]); const ex = g.allH(pi).filter(h => (g.top(h).color || []).length !== 1 || used.includes(g.top(h).color[0]) || got.includes(h.hid)).map(h => h.hid);
          const t2 = await chooseHolo(g, ctx, { side: "me", pos: null, n: 1, excludeList: ex }, ui, `色が1色のホロメンを選ぶ（${k + 1}/2・異なる色）`); if (t2[0]) got.push(t2[0]); }
        ctx.chosen = got; break;
      }
      case "searchSameColorEach": {
        const P = g.P(pi), got = [];
        for (const hid of ctx.chosen || []) { const f = g.findH(hid); if (!f) continue; const c = (g.top(f.h).color || [])[0];
          const cands = P.deck.filter(id => { const d = g.def(id); return d.type === "holomem" && d.bloom === "1st" && !d.buzz && (d.color || []).includes(c) && !got.includes(id); });
          const pick = await ui.chooseCards(`${g.top(f.h).name} と同色の1stホロメンを選ぶ`, cands, 0, 1); if (pick[0]) got.push(pick[0]); }
        for (const id of got) g.mMove(id, "hand", pi); g.mShuffle(pi, "deck"); break;
      }
      case "srcMove": {
        const id = ctx.srcId; const L = id && g.locate(id); if (!L || !L.h) break;
        if (st.optional) { const y = await ui.ask(`${g.def(id).name} を付け替えますか？`, ["はい", "いいえ"]); if (y !== "はい") break; }
        const t2 = await chooseHolo(g, ctx, Object.assign({}, st.holo, { n: 1, exclude: L.h.hid }), ui, `${g.def(id).name} を付けるホロメン`);
        if (t2[0]) g.mMove(id, { hid: t2[0], as: "support" });
        break;
      }
      case "diceMod": (g.s.diceMods = g.s.diceMods || []).push({ pi, turn: g.s.turn, v: st.picked ? ctx.pickedNum : st.v, double: !!st.double, whenN: st.whenN || 0, names: st.names || null }); await ui.toast("このターンのサイコロの目を変えます"); break;
      case "pickNum": { const a = await ui.ask("数を選ぶ", st.opts.map(String)); ctx.pickedNum = +a || st.opts[0]; break; }
      case "oppCenterCheerAll": { if (opp === null) break; const c = g.P(opp).center; if (!c) break; for (const id of c.cheers.slice()) g.mMove(id, st.to, opp); break; }
      case "oppHoloToHand": { if (opp === null) break; const P = g.P(opp); if (P.holopower.length) g.mMove(P.holopower[0], "hand", opp); break; }
      case "srcTo": { const id = ctx.srcId; const P = g.P(pi); if (id && (P.archive.includes(id) || g.locate(id))) g.mMove(id, st.to, pi); break; }
      case "supTo": {
        const D = ctx.down, P = g.P(pi);
        let pool = D ? D.support.filter(id => P.archive.includes(id)) : (() => { const f = ctx.hid && g.findH(ctx.hid); return f ? f.h.support.slice() : []; })();
        pool = pool.filter(id => st.filter(g.def(id)));
        if (!pool.length) break;
        if (st.optional) { const y = await ui.ask("カードを戻しますか？", ["はい", "いいえ"]); if (y !== "はい") break; }
        const ids = await ui.chooseCards("戻すカードを選ぶ", pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        break;
      }
      case "lookedCheerF": {
        const cands = ctx.looked.filter(id => st.filter(g.def(id))); if (!cands.length) break;
        const ids = await ui.chooseCards("送るエールを選ぶ", ctx.looked, Math.min(st.n, cands.length), Math.min(st.n, cands.length), cands);
        for (const id of ids) { const t2 = await chooseHolo(g, ctx, st.holo, ui, `${g.def(id).name} を送るホロメン`); if (t2[0]) { g.mMove(id, { hid: t2[0], as: "cheer" }); ctx.looked = ctx.looked.filter(x => x !== id); } }
        break;
      }
      case "redirectArts": {
        const t2 = await chooseHolo(g, ctx, { side: "me", pos: null, n: 1, filter: st.filter, exclude: ctx.target }, ui, "かわりにダメージを受けるホロメン");
        if (t2[0]) { g.s.redirect = t2[0]; await ui.toast("ダメージを、選んだホロメンがかわりに受けます"); }
        break;
      }
      case "lifeReduce": g.s.lifeReduce = (g.s.lifeReduce || 0) + st.n; await ui.toast(`減るライフ-${st.n}`); break;
      case "downStack": {   // ダウンしたホロメン（重なっていたカード）を手札へ
        const D = ctx.down; if (!D) break;
        const P = g.P(pi), ids = D.stack.filter(id => P.archive.includes(id));
        const pick = st.all ? ids : await ui.chooseCards(`手札に戻すカードを${st.n}枚選ぶ（ダウンしたホロメン）`, ids, Math.min(st.n, ids.length), Math.min(st.n, ids.length));
        for (const id of pick) g.mMove(id, "hand", pi);
        break;
      }
      case "downCheer": {   // ダウンしたホロメン（または、このホロメン）のエールを、他のホロメンに付け替える
        const D = ctx.down, P = g.P(pi);
        let pool;
        if (D) pool = D.cheers.filter(id => P.archive.includes(id));
        else if (st.self) { const f = ctx.hid && g.findH(ctx.hid); pool = f ? f.h.cheers.slice() : []; }
        else break;
        pool = pool.filter(id => !st.color || g.cheerColor(id) === st.color);
        if (!pool.length) { if (st.optional) await ui.toast("付け替えられるエールがありません"); break; }
        const selfHid = D ? D.hid : ctx.hid;
        const holo = Object.assign({ side: "me", pos: null, n: 1 }, st.holo || {}, { exclude: selfHid });
        if (st.one && !g.allH(pi).some(x => x.hid !== selfHid && (!holo.filter || holo.filter(g.top(x))))) { await ui.toast("付け替え先のホロメンがいません"); break; }
        if (st.optional) { const y = await ui.ask(`エールを付け替えますか？（${pool.length}枚）`, ["はい", "いいえ"]); if (y !== "はい") break; }
        let ids = pool;
        if (st.n < 99) { const mx = Math.min(st.n, pool.length), mn = Math.min(st.min ?? st.n, mx); ids = await ui.chooseCards(`付け替えるエールを選ぶ（${mn === mx ? mx : mn + "～" + mx}枚）`, pool, mn, mx); }
        if (st.one) { const t2 = await chooseHolo(g, ctx, holo, ui, "エールを付けるホロメン"); if (t2[0]) for (const id of ids) g.mMove(id, { hid: t2[0], as: "cheer" }); }
        else for (const id of ids) { const t2 = await chooseHolo(g, ctx, holo, ui, `${g.def(id).name} を付けるホロメン`); if (t2[0]) g.mMove(id, { hid: t2[0], as: "cheer" }); }
        break;
      }
      case "downSupport": {
        const D = ctx.down; if (!D) break;
        const P = g.P(pi), ids = D.support.filter(id => P.archive.includes(id) && g.def(id).sub === st.sub);
        const pick = await ui.chooseCards(`手札に戻すカードを選ぶ`, ids, Math.min(st.n, ids.length), Math.min(st.n, ids.length));
        for (const id of pick) g.mMove(id, "hand", pi);
        break;
      }
      case "diceBoth": {   // お互いにサイコロを1回振る
        ctx.dice = g.mDice(pi).value; ctx.diceAll = [ctx.dice];
        if (opp !== null) ctx.oppDice = g.mDice(opp).value;
        await ui.toast(`🎲 自分 ${ctx.dice}／相手 ${ctx.oppDice ?? "-"}`);
        break;
      }
      case "janken": {     // じゃんけん：勝敗が決まるまで（あいこはやり直し）
        const H = ["グー", "チョキ", "パー"]; let a, b, n = 0;
        do { a = Math.floor(g._rand() * 3); b = Math.floor(g._rand() * 3); n++; } while (a === b && n < 20);
        if (a === b) b = (a + 1) % 3;
        ctx.won = (a + 3 - b) % 3 === 2;   // グー(0)はチョキ(1)に勝つ…
        g.log("janken", g.P(pi).name, H[a], H[b], ctx.won ? 1 : 0);
        await ui.toast(`じゃんけん：自分 ${H[a]}／相手 ${H[b]} → ${ctx.won ? "勝ち" : "負け"}`);
        break;
      }
      case "dice": {
        if (st.optional) { const yes = await ui.ask("サイコロを振りますか？", ["はい", "いいえ"]); if (yes !== "はい") break; }
        let times = st.n || 1;
        if (st.supportPer) times = Math.floor(g.allH(pi).reduce((a, h) => a + h.support.filter(id => g.def(id).sub === st.supportPer).length, 0) / (st.div || 1));
        if (st.per) times = Math.min(countExpr(g, ctx, st.per) ?? await countPer(g, ctx, st.per, ui), (steps.find(x => x.t === "diceCap") || {}).n || 99);
        ctx.diceAll = [];
        if (!times) break;
        ctx.diceAll = await rollDice(g, ctx, ui, times); ctx.dice = ctx.diceAll[ctx.diceAll.length - 1];
        await ui.toast("🎲 " + ctx.diceAll.join(", "));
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
          else if (st.to === "stage") { const r = g.mPlaceH(id, "back"); if (r && r.ok === false) { ctx.moved = ids.slice(0, ids.indexOf(id)); await ui.toast("ステージがいっぱいで出せません"); break; } }
          else if (st.to === "attach") { const t = await chooseHolo(g, ctx, st.holo, ui, `${g.def(id).name} を付けるホロメン`); if (t[0]) g.mMove(id, { hid: t[0], as: "support" }); }
        }
        break;
      }
      case "look": {
        const zone = g.P(pi)[st.zone];
        const base = st.what ? (countExpr(g, ctx, st.what) ?? await countPer(g, ctx, st.what, ui)) : st.n;
        const n = base + (st.zone === "deck" ? (ctx.lookBonus || 0) : 0);   // 博衣こよりの推しステージスキルなどで増える
        if (n > base) await ui.toast(`推しステージスキルで、見る枚数+${n - st.n}`);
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
        ctx.revealed = [...(ctx.revealed || []), ...ids]; ctx.moved = [...(ctx.moved || []), ...ids];
        break;
      }
      case "restLooked": {
        let ids = ctx.looked.slice();
        if (st.to === "archive" && ctx.hid && ctx.artsName) { const f = g.findH(ctx.hid);
          const kw = f && (g.top(f.h).keywords || []).find(k => { const mm = normText(k.text).match(/^\[ターンに1回\]このホロメンのアーツ「([^」]+)」でカードを公開した時、公開したサポートカード1枚を、アーカイブするかわりに手札に加えられる/); return mm && mm[1] === ctx.artsName; });
          // 「…でカードを公開した時、公開したカード3枚が同じBloomレベルのホロメンなら、相手のライフ-1」
          for (const k2 of (f ? g.top(f.h).keywords || [] : [])) { const m2 = normText(k2.text).match(/^\[ターンに1回\]このホロメンのアーツ「([^」]+)」でカードを公開した時、公開したカード(\d+)枚が同じBloomレベルのホロメンなら、(.+)$/);
            if (!m2 || m2[1] !== ctx.artsName) continue; const key2 = `slot|${f.h.hid}|${g.s.turn}`; if ((g.s.abilityUse || {})[key2]) continue;
            const ds = ids.map(id => g.def(id)); if (ds.length === +m2[2] && ds.every(d => d.type === "holomem" && d.bloom === ds[0].bloom)) { (g.s.abilityUse = g.s.abilityUse || {})[key2] = 1; await ui.toast(`${k2.name}：公開したカードが同じBloomレベル`); const b2 = compile(m2[3]); await runSteps(g, b2.steps, Object.assign({}, ctx, { looked: [] }), ui); } }
          const key = kw && `puipui|${f.h.hid}|${g.s.turn}`;
          if (kw && !(g.s.abilityUse || {})[key]) { const sups = ids.filter(id => g.def(id).type === "support");
            if (sups.length) { const p1 = await ui.chooseCards(`${kw.name}：アーカイブするかわりに手札に加えるサポートカード（しないなら選ばない）`, sups, 0, 1); if (p1[0]) { g.mMove(p1[0], "hand", pi); ids = ids.filter(x => x !== p1[0]); (g.s.abilityUse = g.s.abilityUse || {})[key] = 1; } } } }
        if (st.alsoRevealed) ids = [...new Set([...ids, ...(ctx.revealed || []).filter(id => { const L = g.locate(id); return L && L.zone === "hand"; })])];
        if (st.to !== "keep") for (const id of ids) g.mMove(id, st.to, pi);
        ctx.looked = []; break;
      }
      case "shuffle": g.mShuffle(pi, st.zone); break;
      case "topTo": for (let i = 0; i < st.n && g.P(pi).deck.length; i++) g.mMove(g.P(pi).deck[0], st.to, pi); break;
      case "handTo": {
        const hand = g.P(pi).hand.slice();
        if (!hand.length) break;
        const sub = st.to === "archive" ? await handSubOshi(g, ctx, st.n, ui) : 0, nn = st.n - sub;
        if (nn <= 0) break;
        const ids = await ui.chooseCards(`手札から${nn}枚選ぶ（${{ holopower: "ホロパワー", deckBottom: "デッキの下", deckTop: "デッキの上" }[st.to] || "アーカイブ"}へ）`, hand, Math.min(nn, hand.length), Math.min(nn, hand.length));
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
            const must = !st.optional && st.n < 99 && k < (st.min ?? st.n);
            const pick = await ui.chooseCards(`送るエールを選ぶ（${ZONE_JA[st.from] || ""}${st.min !== undefined ? `・${k + 1}枚目／${st.min}~${st.n}枚` : ""}）`, all, must ? 1 : 0, 1, cands);
            card = pick[0];
          }
          if (!card) break;
          const capped = ctx.perHoloCap ? Object.entries((ctx.sentTo || []).reduce((o, h) => (o[h] = (o[h] || 0) + 1, o), {})).filter(([, n]) => n >= ctx.perHoloCap).map(([h]) => h) : [];
          const t = await chooseHolo(g, ctx, capped.length ? Object.assign({}, st.holo, { excludeList: [...(st.holo.excludeList || []), ...capped] }) : st.holo, ui, `${g.def(card).name} を送るホロメン`);
          if (!t[0]) break;
          g.mMove(card, { hid: t[0], as: "cheer" });
          (ctx.sent = ctx.sent || []).push(card); (ctx.sentTo = ctx.sentTo || []).push(t[0]);
          if (st.from === "cheerTop" && !g.P(pi).cheerDeck.length) break;
        }
        break;
      }
      case "artsMod": {
        const v = st.per ? st.v * Math.min(countExpr(g, ctx, st.per) ?? await countPer(g, ctx, st.per, ui), ctx.capCount || 99) : st.v;
        if (!v) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, `アーツ+${v} するホロメン`);
        if (st.replace && ctx.lastMods) for (const m of ctx.lastMods) { const i = g.s.mods.indexOf(m); if (i >= 0) g.s.mods.splice(i, 1); }   // 「かわりに」：前の+を取り消す
        const n0 = g.s.mods.length;
        for (const hid of hs) g.mMod(hid, v);
        ctx.lastMods = g.s.mods.slice(n0);
        if (hs.length === 1 && !st.holo.chosen) { ctx.chosen = hs.slice(); NOW.chosen = hs[0]; }
        break;
      }
      case "artsPlus": ctx.artsPlus += st.replace ? st.v - (ctx.lastPlus || 0) : st.v; ctx.lastPlus = st.v; break;
      case "artsPer": {
        const n = await countPer(g, ctx, st.what, ui);
        ctx.artsPlus += n * st.v; ctx.lastPlus = n * st.v;
        break;
      }
      case "diceCap": break;
      case "posIf": { const f = ctx.hid && g.findH(ctx.hid); if (f && st.pos.includes(f.pos)) await runSteps(g, st.then, ctx, ui); break; }
      case "lifeLoss": { const q = st.side === "opp" ? opp : pi; if (q !== null) g.mLifeLoss(q, st.n); break; }
      case "chooseOne": {
        const pick = await ui.ask("以下の能力から1つを選んで使う", st.options.map(o => o.label));
        const o = st.options.find(x => x.label === pick) || st.options[0];
        await runSteps(g, o.steps, ctx, ui);
        break;
      }
      case "rest": {
        const hs = (await chooseHolo(g, ctx, st.holo, ui, "お休みさせるホロメン")).filter(x => { const f = g.findH(x); return f && !f.h.rest; });
        if (!hs.length) break;
        if (st.optional && (await ui.ask("お休みさせますか？", ["はい", "いいえ"])) !== "はい") break;
        for (const hid of hs) g.mRest(hid, true);
        break;
      }
      case "oppSupport": {
        if (opp === null) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, "");
        const pool = [];
        for (const hid of hs) { const f = g.findH(hid); if (f) pool.push(...f.h.support.filter(id => !st.sub || g.def(id).sub === st.sub)); }
        if (!pool.length) { await ui.toast("対象のサポートがありません"); break; }
        if (st.optional && (await ui.ask("相手のサポートをアーカイブしますか？", ["はい", "いいえ"])) !== "はい") break;
        const ids = await ui.chooseCards(`アーカイブする相手のサポートを${st.n}枚選ぶ`, pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, "archive", opp);
        break;
      }
      case "oppCheer": {
        if (opp === null) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, "");
        const pool = [];
        for (const hid of hs) { const f = g.findH(hid); if (f) pool.push(...f.h.cheers); }
        if (!pool.length) { await ui.toast("対象のエールがありません"); break; }
        const ids = await ui.chooseCards(`${st.to === "archive" ? "アーカイブする" : "エールデッキの下に戻す"}相手のエールを${st.n}枚選ぶ`, pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, opp);
        break;
      }
      case "drawUntil": {
        const want = st.n ?? (countExpr(g, ctx, st.what) ?? await countPer(g, ctx, st.what, ui));
        const need = want - g.P(pi).hand.length;
        if (need <= 0) break;
        if (st.optional && (await ui.ask(`手札が${want}枚になるまで引きますか？`, ["はい", "いいえ"])) !== "はい") break;
        g.mDraw(pi, need);
        break;
      }
      case "repeat": {
        const w = st.what, all = ctx.diceAll || [];
        let n = 0;
        if (w === "出た目の数") n = ctx.dice || 0;
        else if (w === "出た目の合計数") n = all.reduce((a, b) => a + b, 0);
        else n = all.filter(v => diceTest(w.replace(/が出た回数$/, ""), v)).length;
        const single = st.then.length === 1 && st.then[0].t === "artsPlus";
        if (single) { ctx.artsPlus += n * st.then[0].v; ctx.lastPlus = n * st.then[0].v; break; }
        const mod = st.then.find(x => x.t === "artsMod");
        if (mod && st.then.length === 1) { await runSteps(g, [Object.assign({}, mod, { v: mod.v * n })], ctx, ui); break; }
        for (let k = 0; k < n; k++) await runSteps(g, st.then, ctx, ui);
        break;
      }
      case "diceSumIf": { const sum = (ctx.diceAll || []).reduce((a, b) => a + b, 0); if (st.cmp === "以上" ? sum >= st.v : sum <= st.v) await runSteps(g, st.then, ctx, ui); break; }
      case "backTarget": { const hs = await chooseHolo(g, ctx, st.holo, ui, "バックホロメンも対象にできるホロメン"); for (const hid of hs) g.s.mods.push({ hid, val: 0, turn: g.s.turn, backTarget: true, need: st.need }); break; }
      case "downMod": {   // このターンの間、ダウンさせた時の追加効果（エンジンの _down が見る）
        const base = { downMod: true, pi, val: 0, turn: g.s.turn, center: st.center, byArts: st.byArts, life: st.life, draw: st.draw };
        if (st.filter) g.s.mods.push(Object.assign(base, { filter: st.filter }));
        else { const hs = st.self ? [ctx.hid] : (ctx.chosen || []); for (const hid of hs.filter(Boolean)) g.s.mods.push(Object.assign({}, base, { hid })); }
        break;
      }
      case "artsAgain": { const t = st.chosen ? ctx.chosen.find(x => g.findH(x)) : ctx.hid; if (t) g.s.mods.push({ hid: t, val: 0, turn: g.s.turn, again: true }); break; }
      case "archiveTo": {
        const P = g.P(pi);
        const cands = P.archive.filter(id => st.filter(g.def(id)));
        if (!cands.length || cands.length < st.min) { await ui.toast("アーカイブに対象のカードが足りません"); break; }
        if (st.optional && (await ui.ask(`アーカイブの${st.desc}を戻しますか？`, ["はい", "いいえ"])) !== "はい") break;
        const lo = st.exact ? Math.min(st.max, cands.length) : Math.max(st.min, 1);
        const ids = await ui.chooseCards(`${st.desc}を${st.exact ? st.max : st.min + "~" + st.max}枚選ぶ`, cands, Math.min(lo, cands.length), Math.min(st.max, cands.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.moved = ids;
        break;
      }
      case "drawOpp": if (opp !== null && (!st.optional || (await ui.ask(`相手はデッキを${st.n}枚引きますか？`, ["はい", "いいえ"])) === "はい")) g.mDraw(opp, st.n); break;
      case "oppTopTo": if (opp !== null) { const Q = g.P(opp); for (let k = 0; k < st.n && Q[st.zone].length; k++) g.mMove(Q[st.zone][0], st.to, opp); } break;
      case "oppHandTo": {
        if (opp === null) break;
        const hand = g.P(opp).hand.slice(); if (!hand.length) break;
        const ids = await ui.chooseCards(`相手が手札から${st.n}枚選ぶ（アーカイブへ）`, hand, Math.min(st.n, hand.length), Math.min(st.n, hand.length));
        for (const id of ids) g.mMove(id, st.to, opp);
        break;
      }
      case "toBack": { const hs = await chooseHolo(g, ctx, st.holo, ui, "バックに移動させるホロメン"); for (const hid of hs) { const f = g.findH(hid); if (f && f.pos !== "back") g.mMoveH(hid, "back"); } break; }
      case "noUnrest": {
        const hs = await chooseHolo(g, ctx, st.holo, ui, "");
        for (const hid of hs) { const f = g.findH(hid); if (f) g.s.mods.push({ hid, val: 0, turn: g.s.turn, until: g.s.turn + (f.pi === pi ? 2 : 1), noUnrest: true }); }
        break;
      }
      case "drawBottom": { const P = g.P(pi); for (let k = 0; k < st.n && P.deck.length; k++) g.mMove(P.deck[P.deck.length - 1], "hand", pi); break; }
      case "peekOpp": if (opp !== null && g.P(opp).hand.length) await ui.chooseCards("相手の手札（見るだけ）", g.P(opp).hand.slice(), 0, 1, []); break;
      case "stageCheerTo": {
        const pool = []; for (const h of g.allH(pi)) pool.push(...h.cheers);
        if (!pool.length) break;
        const ids = await ui.chooseCards(`ステージのエールを${st.n}枚選ぶ`, pool, Math.min(st.n, pool.length), Math.min(st.n, pool.length));
        for (const id of ids) g.mMove(id, st.to, pi);
        ctx.paid = ids.length; ctx.moved = ids;
        break;
      }
      case "swapChosen": {
        if (opp === null) break;
        const c = ctx.chosen.find(x => g.findH(x));
        if (!c) break;
        const q = g.P(opp), fc = g.findH(c);
        if (fc.pi !== opp) break;
        if (st.moveOnly || !q[st.pos]) { if (!q[st.pos] || st.moveOnly) g.mMoveH(c, st.pos); break; }
        g.mMoveH(c, st.pos);
        break;
      }
      case "allColor": {
        const hs = await chooseHolo(g, ctx, st.holo, ui, "すべての色を持つホロメンとして扱うホロメン");
        for (const hid of hs) { const m = { hid, val: 0, turn: g.s.turn, allColor: true }; if (st.long) m.until = g.s.turn + 1; g.s.mods.push(m); }
        break;
      }
      case "batonUp": {
        const hs = await chooseHolo(g, ctx, st.holo, ui, "バトンタッチに必要な無色を増やすホロメン");
        for (const hid of hs) g.s.mods.push({ hid, val: 0, turn: g.s.turn, until: g.s.turn + 1, batonUp: st.v });
        break;
      }
      case "oppCheerSend": {
        if (opp === null) break;
        const Q = g.P(opp);
        const pool = st.from === "archive" ? Q.archive.filter(id => g.def(id).type === "cheer") : Q.cheerDeck.slice(0, st.max);
        if (!pool.length) break;
        if (st.optional && (await ui.ask("相手のエールを相手のホロメンに送りますか？", ["はい", "いいえ"])) !== "はい") break;
        const ids = st.from === "archive" ? await ui.chooseCards(`送る相手のエールを${st.min}~${st.max}枚選ぶ`, pool, Math.min(st.min, pool.length), Math.min(st.max, pool.length)) : pool;
        const sent = [];
        for (const id of ids) { const t2 = await chooseHolo(g, ctx, st.holo, ui, `${g.def(id).name} を送る相手のホロメン`); if (t2[0]) { g.mMove(id, { hid: t2[0], as: "cheer" }); sent.push(t2[0]); } }
        if (sent.length) { ctx.chosen = [...new Set(sent)]; NOW.chosen = ctx.chosen[0]; }
        break;
      }
      case "moveSupport": {
        const pool = []; for (const h of g.allH(pi)) pool.push(...h.support.filter(id => g.def(id).sub === st.sub));
        if (!pool.length) break;
        if (st.optional && (await ui.ask("付け替えますか？", ["はい", "いいえ"])) !== "はい") break;
        const ids = await ui.chooseCards("付け替えるカードを選ぶ", pool, 1, Math.min(st.n, pool.length));
        for (const id of ids) { const from = g.locate(id); const t2 = await chooseHolo(g, ctx, Object.assign({}, st.holo, { exclude: from && from.h ? from.h.hid : null }), ui, `${g.def(id).name} を付け替える先`); if (t2[0]) g.mMove(id, { hid: t2[0] }); }
        break;
      }
      case "cheerToEach": {
        const P = g.P(pi);
        const side = g.allH(pi).filter(x => (!st.holo.filter || st.holo.filter(g.top(x))) && (!st.holo.hfilter || st.holo.hfilter(g, x, pi)) && (!st.holo.pos || st.holo.pos.includes(g.findH(x.hid).pos)));
        if (!side.length) break;
        if (st.optional && (await ui.ask("アーカイブのエールを送りますか？", ["はい", "いいえ"])) !== "はい") break;
        let targets = side.map(x => x.hid);
        if (!st.all) { const n = Math.min(st.max, targets.length); targets = targets.length <= st.min ? targets : await ui.chooseHolos(`エールを1枚ずつ送るホロメン（${st.min}~${st.max}人）`, targets, n); }
        for (const hid of targets) {
          const cands = P.archive.filter(id => st.filter(g.def(id)));
          if (!cands.length) break;
          const pick = cands.length === 1 ? cands : await ui.chooseCards(`${g.top(g.findH(hid).h).name} に送るエールを選ぶ`, cands, 1, 1);
          if (pick[0]) g.mMove(pick[0], { hid, as: "cheer" });
        }
        break;
      }
      case "holoToDeck": {
        const cands = (await (async () => { const h2 = Object.assign({}, st.holo, { all: true }); return chooseHolo(g, ctx, h2, ui, ""); })());
        if (!cands.length) { await ui.toast("対象のホロメンがいません"); break; }
        if (st.optional && (await ui.ask("ホロメンをデッキに戻しますか？", ["はい", "いいえ"])) !== "はい") break;
        const n = st.holo.n || 1;
        const pick = cands.length <= n ? cands : await ui.chooseHolos("デッキに戻すホロメン", cands, n);
        for (const hid of pick) g.mReturnHToDeck(hid, st.where);
        ctx.paidIds = pick;
        break;
      }
      case "setHP": { const hs = await chooseHolo(g, ctx, st.holo, ui, `残りHPを${st.v}にするホロメン`); for (const hid of hs) g.mSetHP(hid, st.v); break; }
      case "diceFix": g.s.diceFix = (g.s.diceFix || []).filter(x => x.turn === g.s.turn).concat([{ pi, turn: g.s.turn, v: st.v }]); break;
      case "costFree": { const hs = await chooseHolo(g, ctx, st.holo, ui, "エールを必要とせずにアーツを使えるホロメン"); for (const hid of hs) g.s.mods.push({ hid, val: 0, turn: g.s.turn, costFree: true }); break; }
      case "oppToCollab": { if (opp === null) break; const Q = g.P(opp); if (Q.collab || !Q.back.length) break; const t2 = await ui.chooseHolos("コラボポジションに移動させる相手のバックホロメン（相手が選ぶ）", Q.back.map(h => h.hid), 1); if (t2[0]) g.mMoveH(t2[0], "collab"); break; }
      case "swapOppCC": { if (opp === null) break; const Q = g.P(opp); if (Q.center && Q.collab) g.mMoveH(Q.collab.hid, "center"); break; }
      case "cheerTopBoth": for (const q of [pi, opp]) if (q !== null && g.P(q).cheerDeck.length) { const id = g.P(q).cheerDeck[0]; g.mMove(id, "archive", q); (ctx.archivedCheer = ctx.archivedCheer || []).push(id); } break;
      case "countSelfCheer": { const f = ctx.hid && g.findH(ctx.hid); ctx.counted = f ? f.h.cheers.length : 0; break; }
      case "choose": ctx.chosen = await chooseHolo(g, ctx, st.holo, ui, "ホロメンを選ぶ"); NOW.chosen = ctx.chosen[0] || null; break;
      case "special": {
        const v = st.per ? st.v * Math.min((countExpr(g, ctx, st.per) ?? await countPer(g, ctx, st.per, ui)), ctx.capCount || 99) : st.v;
        if (!v) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, `特殊ダメージ${v}を与える${st.holo.side === "opp" ? "相手の" : ""}ホロメン`);
        const noLife = st.noLife || steps.slice(steps.indexOf(st) + 1).some(x => x.t === "noLifeLast");
        // 与える側の「相手のホロメン1人に与える特殊ダメージ+10」（ツール・マスコット・ファン）
        const src = ctx.hid && g.findH(ctx.hid);
        for (const hid of hs) {
          let add = 0;
          const tf = g.findH(hid);
          if (src && tf && tf.pi !== src.pi) { const sp = g.pmods(src.h).specialPlus || {}; add = (sp.any || 0) + (tf.pos === "center" ? sp.center || 0 : 0);
            for (const md of g.s.mods) if (md.specialPlus && md.hid === src.h.hid && md.turn === g.s.turn && (!md.specialCenter || tf.pos === "center")) add += md.specialPlus; }
          if (tf && tf.pi !== pi && tf.pos === "center") add += okayuPlus(g, pi, src ? g.top(src.h) : (ctx.src && ctx.src.oshi ? g.def(g.P(pi).oshi) : null), !src && !!(ctx.src && ctx.src.oshi));
          if (tf && tf.pi !== pi && tf.pos === "back" && g.s.active !== tf.pi) {
            if (!(g.s.specialImmune || []).some(x => x.pi === tf.pi && x.turn === g.s.turn)) for (const gh of g.allH(tf.pi)) { const kw = (g.top(gh).keywords || []).find(k => /^相手のターンで、自分のバックホロメンが相手から特殊ダメージを受ける時、このホロメンに重なっているホロメン1枚をアーカイブできる:このターンの間、自分のバックホロメン全員は特殊ダメージを受けない/.test(normText(k.text)));
              if (!kw || gh.cards.length < 2) continue;
              const u2 = g._uiFor ? g._uiFor(tf.pi) : ui;
              const y = await u2.ask(`（${g.P(tf.pi).name}）${g.top(gh).name}のギフト「${kw.name}」：重なっているホロメン1枚をアーカイブして、このターンの間バックホロメン全員が特殊ダメージを受けないようにしますか？`, ["使う", "使わない"]);
              if (y !== "使う") break;
              const under = gh.cards.slice(0, -1); const p1 = under.length === 1 ? under : await u2.chooseCards("アーカイブする重なっているホロメン", under, 1, 1);
              if (p1[0]) { g.mMove(p1[0], "archive", tf.pi); (g.s.specialImmune = g.s.specialImmune || []).push({ pi: tf.pi, turn: g.s.turn, pos: "back" }); }
              break; }
            if ((g.s.specialImmune || []).some(x => x.pi === tf.pi && x.turn === g.s.turn)) { await ui.toast(`${g.top(tf.h).name} は特殊ダメージを受けません`); continue; }
          }
          g.mDamage(hid, v + add, { noLife, special: true, multi: hs.filter(Boolean).length > 1, attacker: src && tf && tf.pi !== src.pi ? src.h : undefined });   // 対象が2人以上なら「相手のホロメン1人に特殊ダメージを与えた時」は使えない（公式Q&A）   // このホロメンの能力で相手をダウンさせた時の能力（ギフトなど）も働く
        }
        break;
      }
      case "heal": {
        const v = st.per ? st.v * Math.min(countExpr(g, ctx, st.per) ?? await countPer(g, ctx, st.per, ui), ctx.capCount || 99) : st.v;
        if (!v) break;
        const hs = await chooseHolo(g, ctx, st.holo, ui, `HP${v >= 9999 ? "すべて" : v}回復するホロメン`);
        for (const hid of hs) { const f = g.findH(hid); if (!f) continue;
          let vv = v;
          // 「[ターンに1回]このホロメンが〈牛丼〉の能力で回復するHP+100」
          const srcName = ctx.usingCard ? g.def(ctx.usingCard).name : null;
          if (srcName) for (const k of g.top(f.h).keywords || []) { const mm = normText(k.text).match(/^\[ターンに1回\]このホロメンが〈([^〉]+)〉の能力で回復するHP\+(\d+)。/); const key = `heal|${f.h.hid}|${g.s.turn}`; if (mm && mm[1] === srcName && !(g.s.abilityUse || {})[key]) { vv += +mm[2]; (g.s.abilityUse = g.s.abilityUse || {})[key] = 1; } }
          if (f.h.dmg) { g.mDamage(hid, -Math.min(vv, f.h.dmg)); if (f.pi === pi && g._trigger) g._trigger(f.h, "healed"); } }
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
      case "gameCostDown": { (g.s.gameMods = g.s.gameMods || []).push({ pi, name: st.name, v: st.v }); break; }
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
        if (t[0]) { ctx.movedBack = p.center.hid; g.mMoveH(t[0], "center"); }
        break;
      }
      case "cheerTopArchive": for (let i = 0; i < st.n && g.P(pi).cheerDeck.length; i++) g.mMove(g.P(pi).cheerDeck[0], "archive", pi); break;
      case "handAllToDeck": for (const q of st.both && opp !== null ? [pi, opp] : [pi]) { for (const id of g.P(q).hand.slice()) g.mMove(id, "deckBottom", q); g.mShuffle(q, "deck"); } break;
      case "drawBoth": g.mDraw(pi, st.n); if (opp !== null) g.mDraw(opp, st.n); break;
      case "topToRange": {
        const r = await ui.ask(`デッキの上から何枚アーカイブしますか？`, Array.from({ length: st.max - st.min + 1 }, (_, i) => String(st.min + i)));
        for (let i = 0; i < (+r || st.min) && g.P(pi).deck.length; i++) g.mMove(g.P(pi).deck[0], st.to, pi);
        break;
      }
      case "moveCheer": {
        let pool = [];
        if (st.from === "self") { const f = ctx.hid && g.findH(ctx.hid); pool = f ? f.h.cheers.slice() : []; }
        else if (st.from === "chosen") { const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]); pool = f ? f.h.cheers.slice() : []; }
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
  if (c.t === "gen" && c.sameTag) { const ds = costCands(g, ctx, c).map(id => g.def(id)); const cnt = {}; for (const d of ds) for (const tg of new Set(d.tags || [])) cnt[tg] = (cnt[tg] || 0) + 1; return Object.values(cnt).some(n => n >= c.min); }
  if (c.t === "gen") return costCands(g, ctx, c).length >= c.min;
  if (c.t === "or") return c.opts.some(o => canPay(g, ctx, o));
  return true;
}
/** 「自分の赤ホロメンの能力で手札をアーカイブする時に使える:アーカイブする手札1枚につき自分のホロパワー1枚を、かわりにアーカイブできる」：かわりにした枚数を返す */
export async function handSubOshi(g, ctx, n, ui) {
  const pi = ctx.pi, P = g.P(pi), o = g.def(P.oshi) || {};
  const sk = (o.skills || []).find(s => s.kind === "oshi" && /^自分の(白|緑|赤|青|紫|黄)?ホロメンの能力で手札をアーカイブする時に使える:アーカイブする手札1枚につき自分のホロパワー1枚を、かわりにアーカイブできる/.test(normText(s.text)));
  if (!sk || !n || !P.holopower.length || !g.useOshi) return 0;
  const col = normText(sk.text).match(/^自分の(白|緑|赤|青|紫|黄)?ホロメン/)[1];
  const f = ctx.hid && g.findH(ctx.hid); if (!f || f.pi !== pi || (col && !(g.top(f.h).color || []).includes(COLOR_JA[col]))) return 0;
  if (!g.canOshi(pi, "oshi", 1).ok) return 0;
  const mx = Math.min(n, P.holopower.length);
  const a = await ui.ask(`推しスキル「${sk.name}」：手札のかわりにホロパワーを何枚アーカイブしますか？`, ["使わない", ...Array.from({ length: mx }, (_, k) => String(k + 1))]);
  const k = +a || 0; if (!k) return 0;
  const r = g.useOshi(pi, "oshi", k); return r.ok ? k : 0;
}
/** 「このファン（マスコット）が付いているホロメンの能力でエールをアーカイブする時、アーカイブする（青）エール1枚のかわりに、このファンをアーカイブできる」：かわりにした枚数（0か1） */
export async function cheerSubSup(g, ctx, color, ui) {
  const f = ctx.hid && g.findH(ctx.hid); if (!f) return 0;
  for (const id of f.h.support) { const m = normText(g.def(id).text || "").match(/この(?:ファン|マスコット)が付いて(?:い)?るホロメンの能力でエールをアーカイブする時、アーカイブする(白|緑|赤|青|紫|黄)?エール1枚のかわりに、この(?:ファン|マスコット)をアーカイブできる/);
    if (!m || (m[1] && color && COLOR_JA[m[1]] !== color)) continue;
    const y = await ui.ask(`${g.def(id).name}：エール1枚のかわりに、この${g.def(id).sub === "fan" ? "ファン" : "マスコット"}をアーカイブしますか？`, ["はい", "いいえ"]);
    if (y === "はい") { g.mMove(id, "archive", f.pi); return 1; } }
  return 0;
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
  if (c.t === "or") {
    const ok = c.opts.map((o, i) => canPay(g, ctx, o) ? i : -1).filter(i => i >= 0);
    let i = ok[0];
    if (ok.length > 1) { const r = await ui.ask("どちらを払いますか？", ok.map(k => c.texts[k])); i = ok[Math.max(0, c.texts.indexOf(r))] ?? ok[0]; i = c.texts.indexOf(r) >= 0 ? c.texts.indexOf(r) : ok[0]; }
    return pay(g, ctx, c.opts[i], ui);
  }
  if (c.t === "gen" && c.to === "archive" && (c.src === "hand" || c.src === "cheer") && !c._sub) {
    const sub = c.src === "hand" ? await handSubOshi(g, ctx, c.max >= 99 ? 0 : c.max, ui) : (c.holo && c.holo.self ? await cheerSubSup(g, ctx, null, ui) : 0);
    if (sub) { const c2 = Object.assign({}, c, { _sub: true, min: Math.max(0, c.min - sub), max: Math.max(0, c.max - sub) }); return (c2.max > 0 ? await pay(g, ctx, c2, ui) : 0) + sub; }
  }
  if (c.t === "gen") {
    const cands = costCands(g, ctx, c);
    const top = c.src === "deckTop" || c.src === "cheerDeckTop";
    let ids;
    if (top) {
      let n = c.min;
      if (c.max > c.min) { const r = await ui.ask(`${c.src === "deckTop" ? "デッキ" : "エールデッキ"}の上から何枚アーカイブしますか？`, Array.from({ length: Math.min(c.max, cands.length) - c.min + 1 }, (_, i) => String(c.min + i))); n = +r || c.min; }
      ids = cands.slice(0, n);
    } else if (c.src === "reveal") {
      ctx.looked = cands.slice(); ctx.lookedZone = c.zone; ctx.paidIds = cands.slice();
      await ui.chooseCards(`公開したカード（${c.zone === "deck" ? "デッキ" : "ホロパワー"}の上から${cands.length}枚）`, cands, 0, 1, []);
      return cands.length;
    } else if (c.src === "heal") {
      const t2 = cands.length === 1 ? cands : await ui.chooseHolos("HPを回復するホロメン", cands, 1);
      if (!t2[0]) return 0;
      const f = g.findH(t2[0]), v = Math.min(c.v, f.h.dmg);
      g.mDamage(t2[0], -v); ctx.healed = v;
      return v;
    } else if (c.src === "rest") {
      ids = cands.length <= c.min ? cands.slice(0, c.min) : await ui.chooseHolos("お休みさせるホロメン", cands, c.min);
      for (const hid of ids) g.mRest(hid, true);
      ctx.paidIds = ids;
      return ids.length;
    } else if (c.all) ids = cands;
    else {
      const mx = Math.min(c.max, cands.length);
      if (c.sameTag) {
        for (let k = 0; k < 3; k++) {
          ids = await ui.chooseCards(`同じタグを持つホロメンを${c.min}枚選ぶ`, cands, c.min, c.min);
          const common = ids.map(id => new Set(g.def(id).tags || [])).reduce((a, b) => new Set([...a].filter(x => b.has(x))));
          if (common.size) break;
          await ui.toast("同じタグを持つホロメンを選んでください"); ids = null;
        }
        if (!ids) return 0;
      } else ids = cands.length === c.min && c.min === mx ? cands : await ui.chooseCards(`${c.to === "archive" ? "アーカイブする" : c.to === "holopower" ? "ホロパワーにする" : "戻す"}${c.desc || "カード"}を${c.max >= 99 ? "好きな枚数" : c.max > c.min ? c.min + "~" + c.max + "枚" : c.min + "枚"}選ぶ`, cands, c.min, mx);
    }
    for (const id of ids) {
      if (c.to && typeof c.to === "object") {
        const from = g.locate(id);
        const t2 = await chooseHolo(g, ctx, Object.assign({}, c.to.holo, { exclude: from && from.h ? from.h.hid : null }), ui, `${g.def(id).name} を付け替える先`);
        if (t2[0]) g.mMove(id, { hid: t2[0], as: "cheer" });
      } else if (c.to === "deckShuffle") g.mMove(id, "deckBottom", ctx.pi); else g.mMove(id, c.to, ctx.pi);
    }
    if (c.to === "deckShuffle") g.mShuffle(ctx.pi, "deck");
    ctx.paidIds = ids;
    ctx.paidCards = ids.slice();
    return ids.length;
  }
  if (c.t === "hand") {
    const sub = await handSubOshi(g, ctx, c.max || c.n, ui);
    const n0 = Math.max(0, c.n - sub), mx = Math.min(Math.max(0, (c.max || c.n) - sub), p.hand.length);
    const ids = mx <= 0 ? [] : await ui.chooseCards(`アーカイブする手札を${c.max ? n0 + "～" + mx : n0}枚選ぶ`, p.hand.slice(), Math.min(n0, mx), mx);
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    ctx.paidIds = ids;
    return ids.length + sub;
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
    const sub = await cheerSubSup(g, ctx, c.color, ui), n = c.n - sub;
    const pool = []; for (const h of g.allH(ctx.pi)) pool.push(...h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color));
    const ids = n > 0 ? await ui.chooseCards(`アーカイブするエールを${n}枚選ぶ`, pool, n, n) : [];
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    return ids.length + sub;
  }
  if (c.t === "cheerSelf") {
    const f = g.findH(ctx.hid);
    const sub = await cheerSubSup(g, ctx, c.color, ui), n = c.n - sub;
    const cands = f.h.cheers.filter(id => !c.color || g.cheerColor(id) === c.color);
    const ids = n <= 0 ? [] : cands.length === n ? cands : await ui.chooseCards(`アーカイブするエールを${n}枚選ぶ`, cands, n, n);
    for (const id of ids) g.mMove(id, "archive", ctx.pi);
    return ids.length + sub;
  }
  return 0;
}

/** 「〜1人につき」「〜1枚につき」の〜を数える（数えられなければ null） */
export function countExpr(g, ctx, what) {
  let w = normText(what).replace(/(1人|1枚|1回|1)$/, "").replace(/^この能力で/, "");
  if (/^このターンに自分が使っていた(.*)$/.test(w)) {
    const f = parseFilter(RegExp.$1.replace(/カード$/, "") || "サポート");
    if (f) return g.s.log.filter(e => e.t === g.s.turn && (e.k === "support" || e.k === "attach") && e.a[0] === g.P(ctx.pi).name).filter(e => { const id = e.k === "support" ? e.a[2] : e.a[3]; const d = id && g.def(id); return d ? f(d) : true; }).length;
  }
  const pi = ctx.pi, opp = g.opp(pi);
  let m;
  if (/^自分の初期ライフから減っているライフ$/.test(w)) { const o = g.def(g.P(pi).oshi) || {}; return Math.max(0, (o.life || 0) - g.P(pi).life.length); }
  if (/^アーカイブした(?:カード|エール|ホロパワー|手札)?$/.test(w)) return ctx.paid || (ctx.paidIds || []).length || 0;
  if (/^出た目の数$/.test(w)) return ctx.dice || 0;
  { const cm = w.match(/^(自分|相手|お互い)の(ステージ|アーカイブ)のエール(?:の)?色?$/); if (cm && /色/.test(what)) { const qs = cm[1] === "お互い" ? [pi, opp] : [cm[1] === "相手" ? opp : pi]; const cols = new Set(); for (const q of qs) { if (q === null) continue; const ids = cm[2] === "ステージ" ? g.allH(q).flatMap(h => h.cheers) : g.P(q).archive.filter(id => g.def(id).type === "cheer"); for (const id of ids) cols.add(g.cheerColor(id)); } return cols.size; } }
  if (/^回復したダメージ(\d+)$/.test(w)) return Math.floor((ctx.healed || 0) / +RegExp.$1);
  if (/^この能力で戻したエールの枚数$/.test(w)) return ctx.counted || 0;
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
    list = list.filter(h => (!hs.filter || hs.filter(g.top(h))) && (!hs.exclDebut || g.top(h).bloom !== "Debut") && (!hs.hfilter || hs.hfilter(g, h, pi)) && !(hs.exclSelf && h.hid === ctx.hid));
    if (distinct) return new Set(list.map(h => g.top(h).name)).size;
    return list.length;
  }
  return countMore(g, ctx, w, distinct);
}

/** 「[センターポジション限定]自分の（推しホロメンの〈X〉と）自分のステージの〈X〉全員が相手のセンターホロメンに与える特殊ダメージ+N」 */
function okayuPlus(g, pi, srcDef, byOshi) {
  if (!srcDef) return 0; let add = 0;
  const c = g.P(pi).center; if (!c) return 0;
  for (const k of g.top(c).keywords || []) {
    const m = normText(k.text).match(/^\[センターポジション限定\]自分の(?:推しホロメンの〈([^〉]+)〉と自分の)?ステージの〈([^〉]+)〉全員が相手のセンターホロメンに与える特殊ダメージ\+(\d+)。/);
    if (!m) continue;
    if (byOshi ? (m[1] && g.hasName(srcDef, m[1])) : g.hasName(srcDef, m[2])) add += +m[3];
  }
  return add;
}
/** サイコロを振る：「振る時に使える」「振った時に使える」推しスキル・ファン、ターンの間の扱い（すべてを5として扱う など） */
async function rollDice(g, ctx, ui, times) {
  const pi = ctx.pi, P = g.P(pi);
  const sf = ctx.hid && g.findH(ctx.hid);
  const byOshi = !!(ctx.src && ctx.src.oshi);
  const srcDef = byOshi ? g.def(P.oshi) : sf ? g.top(sf.h) : null;
  const oshi = g.def(P.oshi) || {};
  const skillWith = re => (oshi.skills || []).map(sk => ({ sk, m: normText(sk.text).match(re) })).filter(x => x.m && g.canOshi(pi, x.sk.kind).ok && !(x.sk.kind === "sp" ? P.spUsed : P.oshiTurn === g.s.turn));
  const payOshi = sk => { const c = g.canOshi(pi, sk.kind).cost || 0; for (let i = 0; i < c && P.holopower.length; i++) g.mMove(P.holopower[0], "archive", pi); if (sk.kind === "sp") P.spUsed = true; else P.oshiTurn = g.s.turn; g.log("oshi", P.name, sk.name, c, ""); };
  // 振る前：「サイコロの目の数1つを宣言し、次に出る目の数を宣言した目として扱う」
  let declared = null;
  for (const { sk } of skillWith(/^自分のホロメンの能力でサイコロを振る時に使える:サイコロの目の数1つを宣言し、次に出る目の数を宣言した目として扱う。/)) {
    if (byOshi) break;
    const y = await ui.ask(`推しスキル「${sk.name}」を使って、次に出る目を宣言しますか？`, ["使う", "使わない"]);
    if (y === "使う") { payOshi(sk); declared = +(await ui.ask("宣言する目", ["1", "2", "3", "4", "5", "6"])) || 6; }
    break;
  }
  const roll = () => { const v = g.mDice(pi).value; if (declared !== null) { const d = declared; declared = null; return d; } return v; };
  let vals = []; for (let k = 0; k < times; k++) vals.push(roll());
  // ターンの間の扱い
  const applyMods = arr => { let out = arr.slice(); for (const fx of (g.s.diceMods || []).filter(m => m.pi === pi && m.turn === g.s.turn)) { if (fx.whenN && fx.whenN !== times) continue; if (fx.names && !(srcDef && fx.names.some(n => g.hasName(srcDef, n)))) continue; out = out.map(v => fx.double ? v * 2 : fx.v); } return out; };
  vals = applyMods(vals);
  await ui.toast("🎲 " + vals.join(", "));
  // 振った後：振り直し・1つを4として扱う
  for (let guard = 0; guard < 4; guard++) {
    const opts = [];
    for (const { sk, m } of skillWith(/^自分の〈([^〉]+)〉の能力でサイコロを振った時に使える:サイコロを1回振り直す。/)) if (srcDef && g.hasName(srcDef, m[1])) opts.push({ label: `推しスキル「${sk.name}」：1回振り直す`, run: async () => { payOshi(sk); const i = vals.length > 1 ? Math.max(0, ["1つ目", "2つ目", "3つ目", "4つ目", "5つ目", "6つ目"].indexOf(await ui.ask("振り直す目", vals.map((v, k) => ["1つ目", "2つ目", "3つ目", "4つ目", "5つ目", "6つ目"][k] + `（${v}）`).map(x => x.replace(/（.*/, ""))))) : 0; vals[i] = applyMods([g.mDice(pi).value])[0]; } });
    for (const h of g.allH(pi)) for (const id of h.support) {
      const t = normText(g.def(id).text || "");
      if (sf && h === sf.h && /このファンが付いているホロメンが能力でサイコロを振った時、このファンをアーカイブできる:そのサイコロの結果をすべて無くし、はじめからサイコロを振り直す/.test(t) && !byOshi) opts.push({ label: `${g.def(id).name} をアーカイブして、はじめから振り直す`, run: async () => { g.mMove(id, "archive", pi); vals = applyMods(Array.from({ length: times }, () => g.mDice(pi).value)); } });
      const m4 = t.match(/自分の\[推しホロメンか(#\S+?)を持つホロメン\]の能力でサイコロを振った時、このファンをアーカイブできる:そのサイコロの目の数1つを(\d)として扱う/);
      if (m4 && (byOshi || (srcDef && (srcDef.tags || []).includes(m4[1])))) opts.push({ label: `${g.def(id).name} をアーカイブして、目の1つを${m4[2]}にする`, run: async () => { g.mMove(id, "archive", pi); const i = vals.length > 1 ? Math.max(0, vals.map(String).indexOf(await ui.ask(`${m4[2]}にする目`, vals.map(String)))) : 0; vals[i] = +m4[2]; } });
    }
    if (!opts.length) break;
    const a = await ui.ask(`サイコロの目：${vals.join(", ")}`, [...opts.map(o => o.label), "このまま"]);
    const o = opts.find(x => x.label === a); if (!o) break;
    await o.run(); await ui.toast("🎲 " + vals.join(", "));
  }
  return vals;
}
/** 「X1枚につき」の X を数える */
function countFor(g, ctx, per, unit) {
  const pi = ctx.pi, opp = g.opp(pi);
  let w = normText(per).replace(/^この能力で/, "");
  let m;
  if (/^送ったエール$/.test(w)) return (ctx.sent || []).length;
  if (/^オーバーしたダメージ$/.test(w)) return ctx.overkill || 0;
  if (/^手札からデッキに戻したカード$/.test(w)) return ctx.handReturned || 0;
  if (/^エールを送られたホロメン$/.test(w)) return new Set(ctx.sentTo || []).size;
  if (/^(?:手札からデッキに|デッキに|手札に)戻した(?:カード)?$/.test(w)) return (ctx.moved || []).length;
  if (/^アーカイブした(?:ホロパワー|カード|エール|手札)?$/.test(w) && unit !== "色") return ctx.paid || (ctx.paidIds || []).length || 0;
  if (/^アーカイブしたエール$/.test(w) && unit === "色") return new Set((ctx.paidIds || []).map(id => g.cheerColor(id))).size;
  if ((m = w.match(/^(相手|自分)の(センター|コラボ)ホロメンのバトンタッチに必要な無色$/))) { const q = m[1] === "相手" ? opp : pi; const h = q !== null && g.P(q)[m[2] === "センター" ? "center" : "collab"]; return h ? (g.top(h).baton || []).length : 0; }
  if (/^そのホロメンのバトンタッチに必要な無色$/.test(w)) { const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]) || (ctx.target && g.findH(ctx.target)); return f ? (g.top(f.h).baton || []).length : 0; }
  if (/^そのホロメンのエール$/.test(w)) { const f = (ctx.chosen || [])[0] && g.findH(ctx.chosen[0]); return f ? f.h.cheers.length : 0; }
  if (/^お互いのステージのエール$/.test(w)) return [pi, opp].filter(q => q !== null).reduce((n, q) => n + g.allH(q).reduce((a, h) => a + h.cheers.length, 0), 0);
  if ((m = w.match(/^自分のお休みしている(.+?)ホロメン$/))) { const f = m[1] ? parseFilter(m[1] + "ホロメン") : null; return g.allH(pi).filter(h => h.rest && (!f || f(g.top(h)))).length; }
  if ((m = w.match(/^このターンに自分の(.+?)がBloomした回数$/))) { const f = parseFilter(m[1]); const nm = g.P(pi).name; return g.s.log.filter(e => e.k === "bloom" && e.t === g.s.turn && e.a[0] === nm && (!f || (() => { const d = g.allH(pi).map(h => g.top(h)).find(d => d.name === e.a[2]); return d ? f(d) : true; })())).length; }
  const v = countExpr(g, ctx, unit === "色" ? per + "色" : per);
  return v || 0;
}

/** 数えるもの（その2）：ゾーンの枚数・付いているカード・サイコロの回数・この能力で動かしたカード */
function countMore(g, ctx, w, distinct) {
  const pi = ctx.pi, opp = g.opp(pi);
  let m;
  const filt = x => {
    if (!x) return () => true;
    x = x.replace(/の枚数$/, "").replace(/^の/, "");
    if (/^\[.+と.+\]$/.test(x)) { const fs = x.slice(1, -1).split("と").map(y => parseFilter(y)); return fs.every(Boolean) ? c => fs.some(f => f(c)) : null; }
    if (/^(?:カード)?$/.test(x)) return () => true;
    return parseFilter(x.replace(/カード$/, "").replace(/^エール$/, "エール"));
  };
  const uniq = (ids) => distinct ? new Set(ids.map(id => g.def(id).name)).size : ids.length;
  // サイコロ
  if (w === "出た目の合計数") return (ctx.diceAll || []).reduce((a, b) => a + b, 0);
  if ((m = w.match(/^((?:奇数|偶数|\d+以上|\d+以下|\d+)(?:か(?:奇数|偶数|\d+以上|\d+以下|\d+))*)が出た回数(?:1回)?$/))) return (ctx.diceAll || []).filter(v => diceTest(m[1], v)).length;
  if (/^このターンに自分が(?:能力で)?サイコロを振った回数(?:1回)?$/.test(w)) return g.s.log.filter(e => e.t === g.s.turn && e.k === "dice" && e.a[0] === g.P(pi).name).length;
  // この能力で動かしたカード
  if ((m = w.match(/^(?:この能力で)?(アーカイブした|戻した|公開した|手札に加えた)(.*)$/))) {
    const f = filt(m[2]); if (!f) return null;
    const ids = m[1] === "アーカイブした" ? (ctx.paidIds || []) : m[1] === "公開した" ? [...(ctx.revealed || []), ...(ctx.paidIds || []), ...(ctx.moved || [])] : (ctx.moved || []);
    return uniq([...new Set(ids)].filter(id => f(g.def(id))));
  }
  // 付いているカード・エール（このホロメン／選んだホロメン／自分の…ホロメン（全員））
  if ((m = w.match(/^(このホロメン|選んだホロメン|そのホロメン|(?:自分|相手|お互い)の.+?)(?:全員)?(?:に付いている|の)(.+)$/)) && !/^(?:自分|相手|お互い)の(?:ステージ|アーカイブ|手札|ホロパワー|デッキ|エールデッキ|ライフ)$/.test(m[1])) {
    let holos = [];
    if (m[1] === "このホロメン") { const f = ctx.hid && g.findH(ctx.hid); holos = f ? [f.h] : []; }
    else if (m[1] === "選んだホロメン" || m[1] === "そのホロメン") holos = (ctx.chosen || []).map(x => g.findH(x)).filter(Boolean).map(f => f.h);
    else {
      const p = m[1].replace(/^自分のセンターの/, "自分のセンターホロメンの").replace(/^自分のセンターホロメンの(〈[^〉]+〉)$/, "自分の$1センターホロメン").replace(/^お互いの/, "自分の");
      const hs = parseHolo(p.replace(/全員$/, "") + (/ホロメン$|〉$/.test(p) ? "" : "ホロメン"));
      if (!hs) return null;
      const sides = /^お互い/.test(m[1]) ? [pi, opp] : [hs.side === "opp" ? opp : pi];
      for (const q of sides) { if (q === null) continue; const P = g.P(q); for (const pos of hs.pos || ["center", "collab", "back"]) holos.push(...(pos === "back" ? P.back : [P[pos]]).filter(Boolean)); }
      holos = holos.filter(h => (!hs.filter || hs.filter(g.top(h))) && (!hs.hfilter || hs.hfilter(g, h, pi)));
    }
    const what = m[2];
    const cm = what.match(/^(?:(白|緑|赤|青|紫|黄))?エール$/);
    if (cm) return holos.reduce((n, h) => n + h.cheers.filter(id => !cm[1] || g.cheerColor(id) === COLOR_JA[cm[1]]).length, 0);
    const f = filt(what); if (!f) return null;
    return uniq(holos.flatMap(h => h.support.filter(id => f(g.def(id)))));
  }
  // ゾーンの枚数
  if ((m = w.match(/^(自分|相手|お互い)の(ステージ|アーカイブ|手札|ホロパワー|デッキ|エールデッキ|ライフ)(?:の|に(?:ある)?)?(.*?)(?:の枚数)?$/))) {
    const f = filt(m[3]); if (!f) return null;
    const qs = m[1] === "お互い" ? [pi, opp] : [m[1] === "相手" ? opp : pi];
    let ids = [];
    for (const q of qs) {
      if (q === null) continue;
      const P = g.P(q);
      if (m[2] === "ステージ") for (const h of g.allH(q)) ids.push(h.cards[h.cards.length - 1], ...h.support, ...h.cheers);
      else ids.push(...P[{ アーカイブ: "archive", 手札: "hand", ホロパワー: "holopower", デッキ: "deck", エールデッキ: "cheerDeck", ライフ: "life" }[m[2]]]);
    }
    if (!m[3] && m[2] === "ステージ") return null;
    return uniq(ids.filter(id => { const d = g.def(id); return f(d.type === "cheer" ? Object.assign({}, d, { color: [g.cheerColor(id)] }) : d); }));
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
  cands = cands.filter(x => (!h.filter || h.filter(g.top(x))) && (!h.hfilter || h.hfilter(g, x, ctx.pi)) && !(h.exclSelf && x.hid === ctx.hid) && (!h.exclDebut || g.top(x).bloom !== "Debut") && x.hid !== h.exclude && !(h.excludeList || []).includes(x.hid));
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

/** 条件文を盤面で判定する（判定できない文は null） */
export function condCheck(g, pi, hid, text) {
  const f = parseCond(text);
  if (!f) return null;
  try { return !!f(condApi(g, { pi, hid })); } catch { return null; }
}

/** アーツのテキストにある「使える条件」「必要なエールの増減」「もう1回使える」を読む */
export function artsRules(g, pi, hid, a) {
  const out = { blocked: false, freeAny: 0, costDown: {}, again: null, onlyCenter: false };
  for (const raw of sentences(a.text || "")) {
    let s = raw.replace(/^■/, "");
    const lim = posLimit(s.replace(/^\[(?:ターン|ゲーム)に\d+回\]/, ""));
    const f = hid && g.findH(hid);
    if (lim.pos && (!f || !lim.pos.includes(f.pos))) continue;
    s = lim.rest;
    let m;
    if ((m = s.match(/^このアーツは、(.+?)(?:なら|の時)、エール(\d+)枚を必要とせずに使える。$/))) { if (condCheck(g, pi, hid, m[1])) out.freeAny += +m[2]; continue; }
    if ((m = s.match(/^このアーツは、(.+?)(?:でなければ|なければ)(センター|コラボ)ポジションでは使えない。$/))) { if (f && f.pos === POSMAP[m[2]] && condCheck(g, pi, hid, m[1]) === false) out.blocked = true; continue; }
    if ((m = s.match(/^このアーツは、(.+?)(?:でなければ|なければ)使えない。$/))) { if (condCheck(g, pi, hid, m[1].replace(/が(\d+)枚以上$/, "が$1枚以上ある")) === false) out.blocked = true; continue; }
    if ((m = s.match(/^このアーツは、このホロメンに〈([^〉]+)〉が付いていないと使えない。$/))) { if (!f || !f.h.support.some(id => g.def(id).name === m[1])) out.blocked = true; continue; }
    if ((m = s.match(/^(.+?)(?:なら|の時)、(かわりに、)?このアーツに必要な(無色|白|緑|赤|青|紫|黄)-(\d+)。$/))) { if (condCheck(g, pi, hid, m[1])) { const c = m[3] === "無色" ? "any" : COLOR_JA[m[3]]; out.costDown[c] = m[2] ? +m[4] : (out.costDown[c] || 0) + +m[4]; } continue; }
    if ((m = s.match(/^自分のセンターホロメンに付いている〈([^〉]+)〉1枚につき、このアーツに必要な無色-1。$/))) { const P = g.P(pi); out.costDown.any = (out.costDown.any || 0) + (P.center ? P.center.support.filter(id => g.def(id).name === m[1]).length : 0); continue; }
    if (/^このアーツを使った後、同じアーツをもう1回使える。$/.test(s)) { out.again = "same"; continue; }
    if (/^このアーツを使った後、このホロメンが持つ異なるアーツ名のアーツをもう1回使える。$/.test(s)) { out.again = "diff"; continue; }
    if (/^このアーツは、相手のセンターホロメンしか対象にできない。$/.test(s)) out.onlyCenter = true;
    if (/^このアーツは、相手のバックホロメンも対象にできる。$/.test(s)) out.backTarget = true;
    if ((m = s.match(/^(?:(.+?)なら、)?このアーツダメージは軽減されない。$/)) && (!m[1] || condCheck(g, pi, hid, m[1]) === true)) out.noCut = true;
  }
  return out;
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
    zoneDefs: z => g.P(pi)[z].filter(id => id !== ctx.usingCard).map(id => g.def(id)),   // 使っている途中のサポートは数えない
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

/** 常に働く修正：アーツ+・HP+・受けるダメージ- などをまとめて返す（このホロメン自身の能力と、ほかのホロメンのギフトの両方）
 *  info.attacker：アーツを使ったホロメン（「相手の1stホロメンから受けるダメージ-」などの判定に使う） */
const SELF_RE = "(?:このホロメン|この(?:マスコット|ツール|ファン)が付いているホロメン)";
const COLOR_OR_ANY = { 無色: "any", 白: "white", 緑: "green", 赤: "red", 青: "blue", 紫: "purple", 黄: "yellow" };

/** 常時能力の文の前置き（ポジション限定・ターン・条件）を外す。働かない時は null。g が null なら形だけ見る */
function passiveGate(g, src, s0) {
  let s = normText(s0).replace(/^■/, "");
  const lim = posLimit(s); s = lim.rest;
  if (g && lim.pos) { const f = g.findH(src.hid); if (!f || !lim.pos.includes(f.pos)) return null; }
  let m;
  if ((m = s.match(/^(自分|相手)の(?:ターンの間|ターンで|パフォーマンスステップの間|メインステップの間)、/))) {
    if (g && ((m[1] === "自分") !== (g.s.active === src.owner))) return null;
    if (g && /パフォーマンス/.test(m[0]) && g.s.step !== "perf" && g.s.step !== "performance") return null;
    s = s.slice(m[0].length);
  }
  m = s.match(/^(.+?)(?:なら|間|(?<!した|された|使った|受けた|させた|付けた|出した|移動した)時)、(.+)$/);
  if (m && !/^このターン/.test(m[1]) && !/(?:時(?!間)|につき)/.test(m[1])) {
    const cond = m[1].replace(/の$/, "").replace(/この(?:ツール|マスコット|ファン)が付いているホロメン/g, "このホロメン");
    if (!g) { if (!parseCond(cond)) return null; }
    else if (condCheck(g, src.owner, src.hid, cond) !== true) return null;
    s = m[2];
  }
  return s;
}

/** 対象のホロメン（文の主語）に h が当てはまるか */
function holoFits(g, phrase, srcH, h) {
  let p = phrase.replace(/全員$/, "");
  let incSelf = false, exclSelf = false;
  if (/^このホロメンと/.test(p)) { incSelf = true; p = p.slice(6); }
  if (/^このホロメン以外の/.test(p)) { exclSelf = true; p = p.slice(9); }
  if (incSelf && h.hid === srcH.hid) return true;
  if (exclSelf && h.hid === srcH.hid) return false;
  if (/^このホロメン$/.test(p)) return h.hid === srcH.hid;
  const hs = parseHolo(p + (/ホロメン$|〉$/.test(p) ? "" : "ホロメン"));
  if (!hs || hs.self || hs.chosen) return false;
  const tp = hs.side === "opp" ? g.opp(srcH.owner) : srcH.owner;
  if (h.owner !== tp) return false;
  const f = g.findH(h.hid); if (!f) return false;
  if (hs.pos && !hs.pos.includes(f.pos)) return false;
  if (hs.filter && !hs.filter(g.top(h))) return false;
  if (hs.exclDebut && g.top(h).bloom === "Debut") return false;
  if (hs.hfilter && !hs.hfilter(g, h, srcH.owner)) return false;
  return true;
}

/** 攻撃側のホロメンが「相手の1stホロメン」「Buzzホロメン」などに当てはまるか */
function attackerFits(g, phrase, defender, attacker) {
  if (!attacker) return false;
  let p = phrase.replace(/^相手の/, "");
  if (/^(?:相手|ホロメン)$/.test(p) || p === "") return attacker.owner !== defender.owner;
  return holoFits(g, "相手の" + p, defender, attacker);
}

export function passiveMods(g, h, info = {}) {
  const res = { arts: 0, hp: 0, cutArts: 0, cutSpecial: 0, immuneArts: false, immuneSpecial: false, capArts: 0, costDown: {}, allColorless: false, batonDown: 0, backTarget: null, noCut: false };
  const f = g.findH(h.hid); if (!f) return res;
  const me = g.top(h);
  const att = info.attacker || null;
  const per = (what, src) => { const n = countExpr(g, { pi: src.owner, hid: src.hid }, what); return n === null ? 0 : n; };
  // 自分自身・付いているサポート
  for (const ab of abilityTexts(g, h)) {
    for (const s0 of activeSentences(g, h, ab.text)) {
      const s = passiveGate(g, h, s0); if (!s) continue;
      let m;
      if (ab.src !== "gift" && normText(s0).replace(/^■/, "") === s && /^この(?:マスコット|ツール|ファン)が付いているホロメンの(?:アーツ|HP)\+\d+。$/.test(s)) continue;   // passiveBonus（エンジン）で計算済み
      if ((m = s.match(new RegExp(`^${SELF_RE}のアーツ-(\\d+)。$`)))) res.arts -= +m[1];
      if ((m = s.match(/^このツールが付いている(#\S+?)を持たないホロメンが受けるダメージ\+(\d+)。$/)) && !(g.top(h).tags || []).includes(m[1])) { res.cutArts -= +m[2]; res.cutSpecial -= +m[2]; }
      if ((m = s.match(new RegExp(`^${SELF_RE}が、相手の(ホロメン1人|センターホロメン)に与える特殊ダメージ\\+(\\d+)。$`)))) { res.specialPlus = res.specialPlus || {}; const k = m[1] === "センターホロメン" ? "center" : "any"; res.specialPlus[k] = (res.specialPlus[k] || 0) + +m[2]; }
      if (new RegExp(`^${SELF_RE}のアーツに必要なエールの色すべてを無色(?:エール)?にする。$`).test(s)) res.allColorless = true;
      if ((m = s.match(new RegExp(`^${SELF_RE}の(アーツ|HP)\\+(\\d+)(?:し、.+)?。$`)))) { res[m[1] === "HP" ? "hp" : "arts"] += +m[2]; }
      if ((m = s.match(new RegExp(`^(.+?)1(?:枚|人)につき、${SELF_RE}の(アーツ|HP)\\+(\\d+)(?:し、.+)?。$`)))) { res[m[2] === "HP" ? "hp" : "arts"] += per(m[1], h) * +m[3]; }
      if ((m = s.match(new RegExp(`^${SELF_RE}が(?:(.+?)から)?(?:((?:センター|コラボ|バック)ポジション(?:か(?:センター|コラボ|バック)ポジション)?)で)?受ける(アーツ|特殊)?ダメージ([-+])(\\d+)。$`)))) {
        if (m[2] && !m[2].split("か").map(x => POS_JA[x.replace("ポジション", "")]).includes(f.pos)) continue;
        if (m[1] && !attackerFits(g, m[1], h, att)) continue;
        const v = (m[4] === "-" ? 1 : -1) * +m[5];
        if (m[3] !== "特殊") res.cutArts += v; if (m[3] !== "アーツ" && !m[1]) res.cutSpecial += v;
      }
      if ((m = s.match(new RegExp(`^${SELF_RE}は(?:(.+?)から)?(アーツ|特殊)?ダメージを受けない。$`)))) {
        if (m[1] && m[1] !== "相手" && !attackerFits(g, m[1], h, att)) continue;
        if (m[2] !== "特殊") res.immuneArts = true; if (m[2] !== "アーツ" && (!m[1] || m[1] === "相手")) res.immuneSpecial = true;
      }
      if ((m = s.match(new RegExp(`^${SELF_RE}は1回に(\\d+)以上のアーツダメージを受けない。$`)))) res.capArts = +m[1];
      if ((m = s.match(new RegExp(`^${SELF_RE}のアーツに必要な(無色|白|緑|赤|青|紫|黄)([-+])(\\d+)。$`)))) { const c = COLOR_OR_ANY[m[1]]; res.costDown[c] = (res.costDown[c] || 0) + (m[2] === "-" ? 1 : -1) * +m[3]; }
      if ((m = s.match(new RegExp(`^${SELF_RE}のバトンタッチに必要な無色(?:エール)?([-+])(\\d+)。$`)))) res.batonDown += (m[1] === "-" ? 1 : -1) * +m[2];
      if ((m = s.match(new RegExp(`^${SELF_RE}のアーツは、相手の(2nd|1st|Debut以外の)?の?バックホロメンも対象にできる。$`)))) res.backTarget = { "2nd": "2nd", "1st": "1st", Debut以外の: "notDebut" }[m[1]] || true;
      if ((m = s.match(new RegExp(`^${SELF_RE}のアーツは、相手のバックの(2nd|1st)ホロメンも対象にできる。$`)))) res.backTarget = m[1];
      if ((m = s.match(new RegExp(`^${SELF_RE}のアーツ「([^」]+)」に必要な(無色|白|緑|赤|青|紫|黄)-(\\d+)。$`)))) { res.costDownArts = res.costDownArts || {}; const c = COLOR_OR_ANY[m[2]]; (res.costDownArts[m[1]] = res.costDownArts[m[1]] || {})[c] = ((res.costDownArts[m[1]] || {})[c] || 0) + +m[3]; }
      if (new RegExp(`^${SELF_RE}のアーツダメージは軽減されない。$`).test(s)) res.noCut = true;
    }
  }
  // ほかのホロメン（自分のステージ）のギフト：「自分の#〇〇を持つコラボホロメンのアーツ+20」「自分のコラボホロメンが受けるダメージ-10」など
  for (const other of g.allH(f.pi)) {
    for (const ab of abilityTexts(g, other)) {
      if (ab.src !== "gift") continue;
      for (const s0 of activeSentences(g, other, ab.text)) {
        const s = passiveGate(g, other, s0); if (!s) continue;
        let m;
        if ((m = s.match(/^(自分の.+?|このホロメンと自分の.+?|このホロメン以外の自分の.+?)の(アーツ|HP)\+(\d+)。$/)) && !/^このホロメン(?:の|$)/.test(m[1])) {
          if (other.hid === h.hid && !/^このホロメンと/.test(m[1])) continue;
          if (holoFits(g, m[1], other, h)) res[m[2] === "HP" ? "hp" : "arts"] += +m[3];
          continue;
        }
        if ((m = s.match(/^(自分の.+?|このホロメンと自分の.+?|このホロメン以外の自分の.+?)(?:全員)?が(?:(センター|コラボ|バック)ポジションで)?受ける(アーツ|特殊)?ダメージ-(\d+)。$/))) {
          if (other.hid === h.hid && !/^このホロメンと/.test(m[1])) continue;
          if (m[2] && POSMAP[m[2]] !== f.pos) continue;
          if (!holoFits(g, m[1], other, h)) continue;
          if (m[3] !== "特殊") res.cutArts += +m[4]; if (m[3] !== "アーツ") res.cutSpecial += +m[4];
          continue;
        }
        if ((m = s.match(/^(自分の.+?)(?:全員)?は相手から(アーツ|特殊)?ダメージを受けない。$/))) {
          if (!holoFits(g, m[1], other, h)) continue;
          if (m[2] !== "特殊") res.immuneArts = true; if (m[2] !== "アーツ") res.immuneSpecial = true;
          continue;
        }
        if ((m = s.match(/^(自分の.+?)のアーツに必要な(無色|白|緑|赤|青|紫|黄)-(\d+)。$/)) && other.hid !== h.hid) {
          if (holoFits(g, m[1], other, h)) { const c = COLOR_OR_ANY[m[2]]; res.costDown[c] = (res.costDown[c] || 0) + +m[3]; }
          continue;
        }
        if ((m = s.match(/^(自分の.+?)のアーツに必要なエールの色すべてを無色にする。$/)) && other.hid !== h.hid) { if (holoFits(g, m[1], other, h)) res.allColorless = true; continue; }
        if ((m = s.match(/^(自分の.+?)のバトンタッチに必要な無色-(\d+)。$/))) { if (holoFits(g, m[1], other, h)) res.batonDown += +m[2]; continue; }
      }
    }
  }
  return res;
}

/** 常時能力として扱える文か（カバー率・手動表示の判定用） */
function isPassiveSentence(s0) {
  const s = passiveGate(null, null, s0); if (!s) return false;
  const R = [
    /^(?:自分の.+?|このホロメンと自分の.+?|このホロメン以外の自分の.+?)の(?:アーツ|HP)\+\d+。$/,
    new RegExp(`^${SELF_RE}のアーツ「[^」]+」に必要な(?:無色|白|緑|赤|青|紫|黄)-\\d+。$`),
    new RegExp(`^${SELF_RE}のアーツは、相手のバックの(?:2nd|1st)ホロメンも対象にできる。$`),
    new RegExp(`^${SELF_RE}の(アーツ|HP)\\+\\d+(?:し、.+)?。$`),
    new RegExp(`^.+?1(?:枚|人)につき、${SELF_RE}の(アーツ|HP)\\+\\d+(?:し、.+)?。$`),
    new RegExp(`^${SELF_RE}が(?:.+?から)?(?:(?:センター|コラボ|バック)ポジション(?:か(?:センター|コラボ|バック)ポジション)?で)?受ける(アーツ|特殊)?ダメージ[-+]\\d+。$`),
    new RegExp(`^${SELF_RE}は(?:.+?から)?(アーツ|特殊)?ダメージを受けない。$`),
    new RegExp(`^${SELF_RE}は1回に\\d+以上のアーツダメージを受けない。$`),
    new RegExp(`^${SELF_RE}のアーツに必要な(無色|白|緑|赤|青|紫|黄)[-+]\\d+。$`),
    new RegExp(`^${SELF_RE}のバトンタッチに必要な無色(?:エール)?[-+]\\d+。$`),
    new RegExp(`^${SELF_RE}のアーツ-\\d+。$`),
    new RegExp(`^${SELF_RE}が、相手の(?:ホロメン1人|センターホロメン)に与える特殊ダメージ\\+\\d+。$`),
    new RegExp(`^${SELF_RE}のアーツに必要なエールの色すべてを無色(?:エール)?にする。$`),
    new RegExp(`^${SELF_RE}のアーツは、相手の(?:2nd|1st|Debut以外の)?の?バックホロメンも対象にできる。$`),
    new RegExp(`^${SELF_RE}のアーツダメージは軽減されない。$`),
    /^(?:自分の.+?|このホロメンと自分の.+?|このホロメン以外の自分の.+?)(?:全員)?が(?:(?:センター|コラボ|バック)ポジションで)?受ける(アーツ|特殊)?ダメージ-\d+。$/,
    /^自分の.+?(?:全員)?は相手から(アーツ|特殊)?ダメージを受けない。$/,
    /^自分の.+?のアーツに必要な(無色|白|緑|赤|青|紫|黄)-\d+。$/,
    /^自分の.+?のアーツに必要なエールの色すべてを無色にする。$/,
    /^自分の.+?のバトンタッチに必要な無色-\d+。$/,
    /^(?:相手のホロメンのアーツは、自分のコラボホロメンしか対象にできない)。$/,
  ];
  return R.some(r => r.test(s));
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
    artsHit: /^このホロメンが相手のホロメンにアーツダメージを与えた時、/,
    damaged: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:1回に(?<n>\d+)以上の)?(?:相手から)?(?<arts>アーツ)?ダメージを受け(?:た|る)時、/,
    batonBack: /^このホロメンがバトンタッチしてバックポジションに移動した時、/,
    toCollab: /^このホロメンがコラボポジションに移動した時、/,
    levelUp: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)のBloomレベルが上がった時、/,
    cheered: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)にエールが付いた時、/,
    attached: /^この(?:ファン|マスコット|ツール)を(?:ホロメンに)?(?<from>手札かアーカイブ|手札)から(?:(?<lv>1st以上の)?〈(?<who>[^〉]+)〉に)?付けた時、/,
    collab: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)がコラボした時、/,
    bloom: /^(?:この(?:ファン|マスコット|ツール)が付いているホロメン)がBloomした時、/,
    arts: /^(?:(?<bfrom>1st|Debut)ホロメンからBloomしている)?(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:(?<pos>センター|コラボ)ポジションで)?アーツを使った時、/,
    healed: /^自分の能力で、(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が回復した時、/,
    specialDealt: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が相手のホロメンに(?:(?<n>\d+)以上の)?特殊ダメージを与えた時、/,
    gotSupport: /^このホロメンに〈(?<sup>[^〉]+)〉が付いた時、/,
    // ほかのホロメンの出来事（「自分の#Justiceを持つホロメンがダウンした時」など）
    anyDown: /^(?<excl>このホロメン以外の)?(?<side>自分|相手)の(?<subj>.+?)がダウンした時、/,
    anyCollab: /^(?<excl>このホロメン以外の)?(?<side>自分|相手)の(?<subj>.+?)がコラボした時、/,
    anyArts: /^(?<excl>このホロメン以外の)?(?<side>自分|相手)の(?<subj>.+?)がアーツを使った時、/,
    anyKill: /^(?<excl>このホロメン以外の)?(?<side>自分|相手)の(?<subj>.+?)が相手のホロメンをダウンさせた時、/,
    perfStart: /^(?<side>自分|相手)のパフォーマンスステップが開始する時、/,
    perfEnd: /^(?<side>自分|相手)のパフォーマンスステップが終了する時、/,
    kill: /^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が相手の(?<kpos>センター)?ホロメンをダウンさせた時、/,
    oshiUsed: /^自分の(?<sp>SP)?推しスキル(?:「(?<sk>[^」]+)」)?を使った時、/,
    anyToDeck: /^(?<side>自分|相手)の(?<subj>.+?)がステージからデッキに戻った時、/,
    anyDamaged: /^(?<excl>このホロメン以外の)?(?<side>自分|相手)の(?<subj>.+?)が(?<darts>アーツ)?ダメージを受けた時、/,
    anyEnter: /^(?<side>自分|相手)の(?<subj>.+?)がステージに出た時、/,
    endStart: /^(?<side>自分|相手)のエンドステップが開始する時、/,
  }[ev];
  if (!EV) return out;
  const srcs = info.sources || abilityTexts(g, h);
  for (const ab of srcs) {
    const ss = activeSentences(g, h, ab.text);
    for (let i = 0; i < ss.length; i++) {
      let s = ss[i].replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
      const askIt = /時に使える:/.test(s); if (askIt) s = s.replace(/時に使える:/, "時、");
      const lim = posLimit(s); s = lim.rest;
      if (lim.pos && !lim.pos.includes(pos)) continue;
      let turnCond = null;
      const tm = s.match(/^(相手|自分)のターンで、/);
      if (tm) { turnCond = tm[1]; s = s.slice(tm[0].length); }
      const m = s.match(EV);
      if (!m) continue;
      if (turnCond === "相手" && !theirTurn) continue;
      if (turnCond === "自分" && theirTurn) continue;
      const gr = m.groups || {};
      if (gr.pos && POS_JA[gr.pos] !== pos) continue;
      if (gr.bfrom && !h.cards.slice(0, -1).some(id => { const d = g.def(id); return gr.bfrom === "1st" ? d.bloom === "1st" : d.bloom === "Debut"; })) continue;
      if (ev === "specialDealt" && gr.n && !(info.n >= +gr.n)) continue;
      if (gr.kpos && info.targetPos !== "center") continue;
      if (ev === "oshiUsed") { if (info.subjectOwner !== owner || (gr.sp && info.kind !== "sp") || (gr.sk && info.skill !== gr.sk)) continue; }
      if (gr.darts && !info.byArts) continue;
      if (ev === "gotSupport" && info.supName !== gr.sup) continue;
      if (gr.side && ((gr.side === "自分") !== (info.subjectOwner === owner))) continue;
      if (gr.excl && info.subjectHid === h.hid) continue;
      if (gr.subj && !(g.reactSubject && g.reactSubject(gr.subj.replace(/ホロメン$/, "ホロメン"), info.subjectH, info.subjectPos))) continue;
      if (ev === "damaged" && ((gr.arts && !info.byArts) || (gr.n && !(info.n >= +gr.n)))) continue;
      if (ev === "attached") {
        if (gr.from === "手札" && info.zone !== "hand") continue;
        if (gr.from === "手札かアーカイブ" && !["hand", "archive"].includes(info.zone)) continue;
        const top = g.top(h);
        if (gr.who && !(top.name === gr.who || (top.extra || "").includes("〈" + gr.who + "〉"))) continue;
        if (gr.lv && !["1st", "2nd"].includes(top.bloom)) continue;
      }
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
      out.push({ label: `${ab.name}（${{ gift: "ギフト", fan: "ファン", mascot: "マスコット", tool: "ツール" }[ab.src] || ""}）`, text, hid: h.hid, p: owner, srcId: ab.id || null, ask: askIt });
    }
  }
  return out;
}

/** 文がきっかけで働く能力・常に働く能力として扱えるか（カバー率の計算と「手動」表示の判定用） */
/** エンジン・対戦画面がその場面で処理する文（支払い・Bloom・サイコロ・リアクションなど） */
const ENGINE_HANDLED = [
  /^自分の(?:白|緑|赤|青|紫|黄)?ホロメンの能力で手札をアーカイブする時に使える:アーカイブする手札1枚につき自分のホロパワー1枚を、かわりにアーカイブできる。$/,
  /^自分のライフが\d+以下の間、このホロメンは、自分の手札の(?:2nd|1st)〈[^〉]+〉に、Bloomレベルを無視してBloomできる。$/,
  /^相手のターンで、この(?:ファン|マスコット)が付いているホロメンがダメージを受ける時、この(?:ファン|マスコット)をアーカイブできる:この(?:ファン|マスコット)が付いていたホロメン(?:の|が)?受けるダメージ-\d+。$/,
  /^このファンが付いているホロメンが能力でサイコロを振った時、このファンをアーカイブできる:そのサイコロの結果をすべて無くし、はじめからサイコロを振り直す。$/,
  /^自分の\[推しホロメンか#\S+?を持つホロメン\]の能力でサイコロを振った時、このファンをアーカイブできる:そのサイコロの目の数1つを\d+として扱う。$/,
  /^\[ターンに1回\]このホロメンのアーツ「[^」]+」でカードを公開した時、公開したサポートカード1枚を、アーカイブするかわりに手札に加えられる。$/,
  /^\[ターンに1回\]このホロメンのアーツ「[^」]+」でカードを公開した時、公開したカード\d+枚が同じBloomレベルのホロメンなら、.+。$/,
  /^このツールが付いているホロメンがセンターホロメンの時、自分の推しスキル「[^」]+」の\[ターンに1回\]を\[ターンに\d+回\]に変更する。$/,
  /^この(?:ファン|マスコット)が付いて(?:い)?るホロメンの能力でエールをアーカイブする時、アーカイブする(?:白|緑|赤|青|紫|黄)?エール1枚のかわりに、この(?:ファン|マスコット)をアーカイブできる。$/,
  /^\[コラボポジション限定\]\[ターンに1回\]自分のメインステップで、サイコロを1回振れる:奇数の時、このマスコットが付いているホロメンをバックポジションに移動する。$/,
  /^\[コラボポジション限定\]相手のターンで、自分のセンターホロメンに付いている〈[^〉]+〉をアーカイブする時、アーカイブするかわりに、自分のバックホロメンの〈[^〉]+〉に付け替えられる。$/,
  /^このアーツは、.+?でなければコラボポジションでは使えない。$/,
  /^このホロメンは、自分のステージの#\S+?を持つホロメン全員のアーツを、すべて使える[(（]アーツを使うためのエールは必要[)）]。$/,
  /^この能力では最初のターンでもBloomできる。$/,
  /^このホロメンのアーツの対象が自分のアーカイブのエールと同色の相手のホロメンなら、このホロメンのアーツダメージは軽減されない。$/,
  /^自分のメインステップで、自分のアーカイブにホロメンが\d+枚以上あるなら、自分のホロメンを、アーカイブのこのホロメンを使ってBloomできる[(（]この能力は、アーカイブにある時のみ使える[)）]。$/,
  /^\[センターポジション限定\]相手のセンターホロメンのバトンタッチに必要な無色が\d+つ以上なら、相手のセンターホロメンのアーツに必要な無色\+\d+。$/,
  /^(?:\[(?:センター|コラボ)ポジション限定\])?自分の(?:SP)?推しスキル「[^」]+」の\[ホロパワー:-\d+\]を\[ホロパワー:-\d+\]に変更する。$/,
  /^\[センターポジション(?:・コラボポジション)?限定\]相手のセンターホロメンのバトンタッチに必要な無色\+\d+。$/,
  /^\[センターポジション限定\]相手のセンターホロメンとコラボホロメンは、すべての色を持つホロメンとして扱う。$/,
  /^\[ターンに1回\]このホロメンが〈[^〉]+〉の能力で回復するHP\+\d+。$/,
  /^(?:\[(?:センター|コラボ)ポジション限定\])?このホロメンがアーツダメージを受ける時、受けるダメージが\d+~\d+なら、そのダメージを受けない。$/,
  /^\[コラボポジション限定\]自分のセンターホロメンに#\S+?を持つツールが付いているなら、相手のホロメンのアーツは、自分のセンターホロメンしか対象にできない。$/,
  /^\[バックポジション限定\]自分のステージに〈[^〉]+〉が\d+人以上いるなら、相手のパフォーマンスステップの間、自分のライフは相手の能力で減らない。$/,
  /^自分の推しホロメンが〈[^〉]+〉で、前の相手のターンに自分のホロメンがダウンしていたなら、自分のメインステップに、自分のDebutホロメンを、手札のこのホロメンを使ってBloomレベルを無視してBloomできる。$/,
  /^自分のパフォーマンスステップの間、自分のセンターの〈[^〉]+〉の黄エールすべては、2枚として扱う。$/,
  /^このホロメンのアーツは、自分のコラボホロメンがいなければ使えない。$/,
  /^このカードは、自分の推しホロメンが〈[^〉]+〉なら、自分が先攻で最初のターンでも使える。$/,
  /^お互いのアーカイブのエール1色につき、このアーツに必要な無色-1。$/,
  /^自分のホロメン1人が相手からアーツダメージを受ける時、自分のステージの.+?1人を選べる:そのダメージを、選んだホロメンがかわりに受ける。$/,
  /^相手のターンで、自分のバックホロメンが相手から特殊ダメージを受ける時、このホロメンに重なっているホロメン1枚をアーカイブできる:このターンの間、自分のバックホロメン全員は特殊ダメージを受けない。$/,
  /^サイコロの目の数1つを宣言し、次に出る目の数を宣言した目として扱う。$/,
  // 推しステージスキル（engine.js の stageSkill で処理）
  /^自分の〈[^〉]+〉全員は、リセットステップでアクティブにならない。$/,
  /^自分の\[〈[^〉]+〉と〈[^〉]+〉\]に付いている(?:白|緑|赤|青|紫|黄)エールすべては、(?:白|緑|赤|青|紫|黄)エールとしても扱う。$/,
  /^相手のステージのホロメン全員が、相手の推しホロメンと異なる色を持つなら、自分の〈[^〉]+〉全員のアーツは、エールを必要とせずに使える。$/,
  /^自分のセンターの〈[^〉]+〉は、アーツを使った後、そのホロメンが持つ異なるアーツ名のアーツをもう1回使える。$/,
  /^自分のセンターが〈[^〉]+〉なら、自分のエールステップの後に、もう1回エールステップを開始する。$/,
  /^ゲーム開始前に、自分のデッキの上から\d+枚をホロパワーにする[(（]ホロパワーは1枚ずつ置く[)）]。$/,
  /^自分のターンが終了する時、自分のライフの上から1枚をエールデッキの下に戻す。$/,
  /^自分のライフが\d+以下で、自分のコラボが〈[^〉]+〉なら、戻さない。$/,
  /^自分のステージの〈[^〉]+〉1枚につき、自分の推しスキルと自分の(?:白|緑|赤|青|紫|黄)の〈[^〉]+〉の能力で、デッキの上から公開する枚数\+1。$/,
];
export function isPassiveOrTrigger(s) {
  { const t = normText(s).replace(/^■/, ""); if (ENGINE_HANDLED.some(r => r.test(t))) return "passive"; }
  if (isPassiveSentence(s.replace(/^\[(?:ターン|ゲーム)に\d+回\]/, ""))) return "passive";
  s = normText(s).replace(/^■/, "").replace(/^\[(?:ターン|ゲーム)に\d+回\]/, "");
  s = posLimit(s).rest.replace(/^(相手|自分)のターンで、/, "");
  const m = s.match(/^(?:このホロメン|この(?:ファン|マスコット|ツール)が付いているホロメン)が(?:相手から)?(?:ダウンした|ダメージを受けた|コラボした|Bloomした|(?:(?:センター|コラボ)ポジションで)?アーツを使った|相手のホロメンをダウンさせた)時、(.+)$/);
  if (m) return compileSentence(m[1]) ? "trigger" : null;
  if (/^このホロメンの(アーツ|HP)\+\d+。$/.test(s) || /^このホロメンが受ける(アーツ|特殊)?ダメージ-\d+。$/.test(s)) return "passive";
  if (/^(?:このファン|このマスコット)が付いているホロメンがアーツを使う時、(?:自分の推しホロメンが〈[^〉]+〉なら、)?この(?:ファン|マスコット)を(白|緑|赤|青|紫|黄)エールとしても扱う。$/.test(s)) return "passive";
  if (/^このホロメンに付いている(白|緑|赤|青|紫|黄)エールすべては、(白|緑|赤|青|紫|黄)エールとしても扱う。$/.test(s)) return "passive";
  if (/^このツールが付いている#\S+?を持たないホロメンが受けるダメージ\+\d+。$/.test(s)) return "passive";
  if (/^自分のターンで、このホロメンがホロパワーからアーカイブに置かれた時、このホロメンを自分の手札に加える。$/.test(s) || /^このホロメンはリセットステップでお休みしない。$/.test(s) || /^自分のリセットステップで、自分のセンターホロメンが〈[^〉]+〉の時、このホロメンはバックポジションに移動してもお休みしない。$/.test(s)) return "passive";
  if (/^(?:\[センターポジション限定\])?自分の(?:推しホロメンの〈[^〉]+〉と自分の)?ステージの〈[^〉]+〉全員が相手のセンターホロメンに与える特殊ダメージ\+\d+。$/.test(s)) return "passive";
  if (/このホロメンがホロパワーからアーカイブに置かれた時、このホロメンを自分の手札に加える。$/.test(s)) return "passive";
  if (/^(?:\[[^\]]+限定\])?相手のメインステップの間、自分のお休みしている〈[^〉]+〉全員のHPは相手の能力で減らず、変動しない。$/.test(s)) return "passive";
  if (/^この(?:ツール|マスコット|ファン)が付いている(?:#[^#]+?を持つホロメン|\[[^\]]+\]の〈[^〉]+〉)の(?:アーツ|HP)\+\d+。$/.test(s)) return "passive";
  if (/^このホロメンは、(?:異なるカード名の)?(?:マスコット|ツール|#.+?を持つツール)を(?:もう)?\d+枚まで付けられる/.test(s) || /^このホロメンにツールが付いているなら、このホロメンは、/.test(s)) return "passive";
  if (/^相手のメインステップの間、(?:このホロメン|このツールが付いているホロメン|自分のセンターホロメンの〈[^〉]+〉|自分のお休みしている〈[^〉]+〉)のHPは相手の能力で減らず、変動しない。$/.test(s)) return "passive";
  if (/^この(?:マスコット|ツール|ファン)が付いているホロメンが(?:(?:センター|コラボ|バック)ポジション(?:か(?:センター|コラボ|バック)ポジション)?で)?受ける(アーツ|特殊)?ダメージ-\d+。$/.test(s)) return "passive";
  const a = s.match(/^(自分の.+?)の(アーツ|HP)\+\d+。$/);
  if (a && parseHolo(a[1].replace(/全員$/, "") + (/ホロメン|〉$/.test(a[1]) ? "" : "ホロメン"))) return "passive";
  return null;
}

/** 読めなかった文の追加パターン（「…1枚につき、…」「1枚ずつ」「好きな枚数選び、割り振って付ける」など） */
function compileMore(s) {
  let m;
  s = s.replace(/^■/, "");
  if (/^自分のデッキから、同じカード名の\[DebutホロメンとBuzzホロメン\]1枚ずつと#Buzzグッズを持つサポートカード1枚を公開し、公開したカードを手札に加える。$/.test(s)) return { steps: [{ t: "searchDebutBuzz" }] };

  // 読点だけ違う形：「自分のアーカイブの、…」「…を使って、もう1回」
  if (/アーカイブの、|を使って、|ライフが相手のライフより/.test(s)) { const r = compileSentence(s.replace(/アーカイブの、/g, "アーカイブの").replace(/を使って、/g, "を使って").replace(/相手のライフより/g, "相手より")); if (r) return r; }
  if (/、アーカイブのエール/.test(s)) { const r = compileSentence(s.replace(/、アーカイブのエール/, "、自分のアーカイブのエール")); if (r) return r; }
  // 「…+100し、…」：前半と後半に分ける（「このターンの間、」は後半にもかかる）
  if ((m = s.match(/^((このターンの間、)?.+?[+-]\d+)し、(.+)$/))) { const a = compileSentence(m[1] + "。"), b = compileSentence((m[2] || "") + m[3]); if (a && b && ![...a.steps, ...b.steps].some(x => x.t === "manual")) return { steps: [...a.steps, ...b.steps] }; }
  // 「Aたら、B」
  if ((m = s.match(/^(.+?)ていたら、(.+)$/))) { const c = parseCond(m[1] + "ていた"), b = compileSentence(m[2]); if (c && b) return { steps: [{ t: "if", cond: c, text: m[1] + "ていた", then: b.steps }] }; }
  // 「自分のアーカイブのエール1枚をこのホロメンに送れる」
  if ((m = s.match(/^自分の(アーカイブ|エールデッキ)の(.*?エール)(\d+)枚をこのホロメンに送(る|れる)。$/))) { const f = parseFilter(m[2]); if (f) return { steps: [{ t: "cheer", from: m[1] === "アーカイブ" ? "archive" : "cheerDeck", filter: f, n: +m[3], holo: { self: true, n: 1 }, optional: m[4] === "れる" }] }; }
  if ((m = s.match(/^自分のデッキを(\d+)枚引ける。$/))) return { steps: [{ t: "optCost", cost: null, text: `デッキを${m[1]}枚引く`, then: [{ t: "draw", n: +m[1] }] }] };
  // 「このターンが終了する時、…」：ターンの終わりに予約
  if ((m = s.match(/^このターンが終了する時、(.+)$/))) { const b = compileSentence(m[1]); if (b) return { steps: [{ t: "delayTurnEnd", label: "このターンが終了する時", then: b.steps }] }; }
  // 「相手のステージのエール1枚を、相手のホロメンに付け替える」
  if ((m = s.match(/^相手のステージのエール(\d+)枚を、?相手の(?:他の)?ホロメンに付け替える。$/))) return { steps: [{ t: "oppCheerShift", n: +m[1] }] };
  if (/^このファンが付いているホロメンをアクティブにするかお休みさせる。$/.test(s)) return { steps: [{ t: "restOrActive" }] };
  // 「…の[赤エールか紫エール]1枚を…付け替える」
  if (/\[(?:[白緑赤青紫黄]エールか)+[白緑赤青紫黄]エール\]/.test(s)) { const s2 = s.replace(/\[((?:[白緑赤青紫黄]エールか)+[白緑赤青紫黄]エール)\]/g, (_, x) => "[" + x.replace(/エール/g, "") + "]エール"); if (s2 !== s) { const r = compileMore(s2); if (r) return r; } }
  // 「自分のステージのホロメンが5人以下の時、自分のデッキから、Debutホロメンの[〈A〉か〈B〉]1枚を公開できる:公開したホロメンをステージに出す」
  if ((m = s.match(/^(.+?)の時、自分のデッキから、(.+?)(\d+)枚を公開できる:公開したホロメンをステージに出す。$/))) {
    const c = parseCond(m[1]); const ph = m[2].replace(/^(Debut|1st|2nd|Spot)ホロメンの\[([^\]]+)\]$/, (_, b, x) => "[" + x.split("か").map(y => b + y).join("か") + "]"); const f = parseFilter(ph);
    if (c && f) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "search", from: "deck", filter: f, n: +m[3], to: "stage", desc: m[2] }] }] };
  }
  // 「このターンにBloomしたこのホロメンは、自分の手札の2ndホロメンを使ってもう1回Bloomできる」
  if ((m = s.match(/^(?:(.+?)なら、)?このターンにBloomしたこのホロメンは、自分の手札の(.*?)(?:ホロメン)?を使ってもう1回Bloomできる。$/))) { const c = m[1] ? parseCond(m[1]) : null; if (m[1] && !c) return null; const st = { t: "fxBloom", holo: { selfOnly: true }, cond: "Bloomした", from: "hand", fromF: m[2] ? parseFilter(m[2] + "ホロメン") : null, optional: true }; return { steps: c ? [{ t: "if", cond: c, text: m[1], then: [st] }] : [st] }; }
  if ((m = s.match(/^(?:自分の)?(このターンに(?:DebutホロメンからBloomした|Bloomした|出した|ステージに出た))(.+?)1人を、(?:自分の)?(手札|アーカイブ|デッキ)の(.*?)(?:ホロメン)?(?:を使って|に)(?:もう1回)?Bloom(させる|できる)。$/))) { const h = parseHolo("自分の" + m[2]); if (h) return { steps: [{ t: "fxBloom", holo: h, cond: m[1], from: { 手札: "hand", アーカイブ: "archive", デッキ: "deck" }[m[3]], fromF: m[4] ? parseFilter(m[4] + "ホロメン") || parseFilter(m[4]) : null, optional: m[5] === "できる" }] }; }
  if ((m = s.match(/^(?:(.+?)なら、)?選んだホロメンを(?:自分の)?(手札|アーカイブ|デッキ)の(.*?)(?:ホロメン)?を使って(?:もう1回)?Bloom(させる|できる)。$/))) { const c = m[1] ? parseCond(m[1]) : null; if (m[1] && !c) return null; const st = { t: "fxBloom", holo: { chosen: true }, cond: "", from: { 手札: "hand", アーカイブ: "archive", デッキ: "deck" }[m[2]], fromF: m[3] ? parseFilter(m[3] + "ホロメン") || parseFilter(m[3]) : null, optional: m[4] === "できる" }; return { steps: c ? [{ t: "if", cond: c, text: m[1], then: [st] }] : [st] }; }
  if ((m = s.match(/^このホロメン以外の自分の(.+?)1人を、このホロメンに重なっているホロメンを使ってBloomできる。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "fxBloom", holo: Object.assign({}, h, { notSelf: true }), cond: "", from: "under", fromF: null, optional: true }] }; }
  // 「X1枚（1人・1回・1色）につき、Y」：Y を X の数だけ行う
  if ((m = s.match(/^(.+?)(\d+)(枚|人|回|色|つ)につき、(.+)$/)) && !/:/.test(m[1])) {
    const inner = compileSentence(m[4]);
    if (inner && inner.steps.length && !inner.steps.some(x => x.t === "manual")) return { steps: [{ t: "repeat", per: m[1], unit: m[3], div: +m[2], steps: inner.steps }] };
  }
  if ((m = s.match(/^与えたダメージ(\d+)につき、このホロメンのHP(\d+)回復。$/))) return { steps: [{ t: "healPerDealt", per: +m[1], v: +m[2] }] };
  // 1枚ずつ：「その中から、[AとB]1枚ずつを公開し、手札に加える」「自分のデッキから、1st[〈A〉と〈B〉]1枚ずつをステージに出す」
  if ((m = s.match(/^(その中から|自分のデッキから)、(.*?)\[([^\]]+)\]1枚ずつ(?:と(.+?)1枚)?を(?:公開し、)?(?:公開した.+?を)?(手札に加える|ステージに出す)。$/))) {
    const pre = m[2].replace(/^Debutホロメンの$/, "Debut").replace(/^(1st|2nd|Spot)ホロメンの$/, "$1");
    if (/同じカード名の|それぞれ/.test(pre)) return null;
    const fs = m[3].split("と").map(a => parseFilter(pre + a)); if (m[4]) fs.push(parseFilter(m[4]));
    if (!fs.every(Boolean)) return null;
    return { steps: [{ t: "pickEach", from: m[1] === "その中から" ? "looked" : "deck", filters: fs, descs: [...m[3].split("と").map(a => pre + a), ...(m[4] ? [m[4]] : [])], to: m[5] === "ステージに出す" ? "stage" : "hand" }] };
  }
  if ((m = s.match(/^その中から、(.+?)1枚と(.+?)1枚を公開し、(?:公開したカードを)?手札に加える。$/))) { const fs = [parseFilter(m[1]), parseFilter(m[2])]; if (fs.every(Boolean)) return { steps: [{ t: "pickEach", from: "looked", filters: fs, descs: [m[1], m[2]], to: "hand" }] }; }
  // 「自分の[〈A〉と〈B〉]1人ずつを選ぶ」
  if ((m = s.match(/^自分の\[([^\]]+)\]1人ずつを選ぶ。$/))) { const fs = m[1].split("と").map(a => parseFilter(a)); if (fs.every(Boolean)) return { steps: [{ t: "chooseEach", filters: fs, descs: m[1].split("と") }] }; }
  // 「自分のアーカイブのエールを選んだホロメンに1枚ずつ送る」
  if ((m = s.match(/^自分の(アーカイブ|エールデッキ)の(.*?エール)を選んだホロメンに1枚ずつ送(る|れる)。$/))) { const f = parseFilter(m[2]); if (f) return { steps: [{ t: "cheerToEach", from: m[1] === "アーカイブ" ? "archive" : "cheerDeck", filter: f, optional: m[3] === "れる" }] }; }
  // 「自分のアーカイブの緑エール1枚ずつを、自分の#シューターを持つバックホロメン1~2人に送れる」「…[〈A〉と〈B〉]1人ずつに送れる」
  if ((m = s.match(/^自分の(アーカイブ|エールデッキ)の(.*?エール)1枚ずつを、自分の(.+?)に送(る|れる)。$/))) {
    const f = parseFilter(m[2]); if (!f) return null;
    let tm;
    if ((tm = m[3].match(/^\[([^\]]+)\]1人ずつ$/))) { const fs = tm[1].split("と").map(a => parseFilter(a)); if (fs.every(Boolean)) return { steps: [{ t: "chooseEach", filters: fs, descs: tm[1].split("と"), optional: m[4] === "れる" }, { t: "cheerToEach", from: m[1] === "アーカイブ" ? "archive" : "cheerDeck", filter: f }] }; return null; }
    if ((tm = m[3].match(/^(.+?)(?:(\d+)~)?(\d+)人$/))) { const h = parseHolo("自分の" + tm[1]); if (h) return { steps: [{ t: "chooseMany", holo: h, min: tm[2] ? +tm[2] : +tm[3], max: +tm[3], optional: m[4] === "れる" }, { t: "cheerToEach", from: m[1] === "アーカイブ" ? "archive" : "cheerDeck", filter: f }] }; }
    return null;
  }
  // 「自分のアーカイブの(X)を好きな枚数選び（N~M枚を選び／合計N枚を選び）、自分の(Y)に割り振って付けられる」
  if ((m = s.match(/^自分の(アーカイブ|デッキ)(?:の|から、)(.+?)(?:を好きな枚数選び|(?:合計)?(?:(\d+)~)?(\d+)枚を(?:選び|公開し))、自分の(.+?)(?:1人)?に(割り振って)?付け(る|られる)。$/))) {
    const f = parseFilter(m[2]); const h = parseHolo("自分の" + m[5].replace(/1人$/, "")); if (!f || !h) return null;
    const max = m[4] ? +m[4] : 99, min = m[3] ? +m[3] : m[4] && !m[3] ? +m[4] : 0;
    return { steps: [{ t: "attachMany", from: m[1] === "デッキ" ? "deck" : "archive", filter: f, desc: m[2], min: m[7] === "られる" ? 0 : min, max, holo: h, spread: !!m[6] }].concat(m[1] === "デッキ" ? [{ t: "shuffle", zone: "deck" }] : []) };
  }
  // エールの付け替え（このホロメン／自分のステージ／自分の…ホロメン）
  if ((m = s.match(/^(このホロメン|このファンが付いているホロメン|自分のステージ|自分の(.+?ホロメン))の(.*?)エール(?:を好きな枚数選び|(?:(\d+)~)?(\d+)枚(?:を選び|を)?)、?(?:自分の他のホロメンに割り振って|自分の他のホロメンに|自分の(.+?)(?:1人)?に)付け替え(る|られる)。$/))) {
    const colPart = m[3] ? m[3].replace(/^\[|\]$/g, "") : "";
    const cols = colPart ? [...colPart.matchAll(/(白|緑|赤|青|紫|黄)/g)].map(x => COLOR_JA[x[1]]) : null;
    const max = m[5] ? +m[5] : 99, min = m[4] ? +m[4] : m[5] ? +m[5] : 0;
    let holo = null; if (m[6]) { holo = parseHolo("自分の" + m[6].replace(/^バックホロメンの(〈[^〉]+〉)$/, "$1バックホロメン")); if (!holo) return null; }
    const from = /^このホロメン|^このファン/.test(m[1]) ? "self" : m[1] === "自分のステージ" ? "stage" : "holo";
    const fromHolo = from === "holo" ? parseHolo(m[1]) : null; if (from === "holo" && !fromHolo) return null;
    return { steps: [{ t: "cheerShift", from, fromHolo, cols, min, max, holo, optional: m[7] === "られる", one: !!holo }] };
  }
  // 「このホロメンのエールN枚を自分のバックホロメン1人に送れる」
  if ((m = s.match(/^このホロメンのエール(\d+)枚を自分の(.+?)に送(る|れる)。$/))) { const h = parseHolo("自分の" + m[2]); if (h) return { steps: [{ t: "cheerShift", from: "self", cols: null, min: +m[1], max: +m[1], holo: h, optional: m[3] === "れる", one: true }] }; }
  // 「このホロメン以外の自分のバックホロメン1人を選ぶ」「自分の#料理を持つホロメンを1人選ぶ」
  if ((m = s.match(/^((?:このホロメン以外の)?(?:自分|相手)の.+?)(?:を)?(\d+)人(?:を)?選ぶ。$/))) { const h = parseHolo(m[1].replace(/ホロメンを$/, "ホロメン")); if (h) return { steps: [{ t: "choose", holo: Object.assign({}, h, { n: +m[2] }) }] }; }
  // 受けているダメージと同じ数値の特殊ダメージ
  if ((m = s.match(/^(選んだホロメン|相手の(?:センター|コラボ|バック)ホロメン(?:1人)?)に、(選んだホロメン|相手のセンターホロメン|相手のコラボホロメン)が受けているダメージと同じ数値の特殊ダメージを与える。$/))) {
    const to = m[1] === "選んだホロメン" ? { chosen: true } : parseHolo(m[1]); if (!to) return null;
    return { steps: [{ t: "specialCopy", holo: to, src: m[2] }] };
  }
  // 「その後、この能力でエールを送られたホロメン全員をアクティブにする」
  if (/^この能力でエールを送られたホロメン全員をアクティブにする。$/.test(s)) return { steps: [{ t: "activateSent" }] };
  // エールを送る（[白エールか緑エール]・[緑青黄]エールすべて・N~M枚・送れる）
  if ((m = s.match(/^自分の(アーカイブ|エールデッキ)の(.+?エール\]?)(?:(すべて)|(?:(\d+)~)?(\d+)枚)を、?自分の(.+?)に(割り振って)?送(る|れる)。$/))) {
    const f = parseFilter(m[2]); const h = parseHolo("自分の" + m[6]); if (!f || !h) return null;
    const st = { t: "cheer", from: m[1] === "アーカイブ" ? "archive" : "cheerDeck", filter: f, n: m[3] ? 99 : +m[5], holo: h, optional: m[8] === "れる" };
    if (m[4]) st.min = +m[4]; if (m[3]) st.all = true;
    return { steps: [st] };
  }
  if ((m = s.match(/^自分のエールデッキの上から(?:(\d+)~)?(\d+)枚を、?自分の(.+?)に(割り振って)?送(る|れる)。$/))) {
    const h = parseHolo("自分の" + m[3]); if (!h) return null;
    const st = { t: "cheer", from: "cheerTop", n: +m[2], holo: h, optional: m[5] === "れる" }; if (m[1]) st.min = +m[1];
    return { steps: m[5] === "れる" ? [{ t: "optCost", cost: null, text: "エールデッキの上からエールを送る", then: [Object.assign(st, { optional: false })] }] : [st] };
  }
  // 「このターンの間、自分のステージの[Debutホロメンと1stホロメン]全員のアーツ+20」
  if ((m = s.match(/^このターンの間、自分のステージの(\[[^\]]+\])全員のアーツ\+(\d+)。$/))) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "artsMod", holo: { side: "me", pos: null, filter: f, n: 1, all: true }, v: +m[2] }] }; }
  if ((m = s.match(/^このターンの間、自分のステージの残りHPが最も高いホロメン全員のアーツ\+(\d+)。$/))) return { steps: [{ t: "artsModTopHp", v: +m[1] }] };
  // 「このターンの間、このホロメン（自分のセンターホロメン・選んだホロメン）のアーツに必要な赤-2」
  if ((m = s.match(/^(?:このターンの間、)?(このホロメン|選んだホロメン|そのホロメン|自分のセンターホロメン|自分のコラボホロメン)のアーツに必要な(白|緑|赤|青|紫|黄)-(\d+)。$/))) { const h = parseHolo(m[1]); if (h) return { steps: [{ t: "costModColor", holo: h, c: COLOR_JA[m[2]], n: +m[3] }] }; }
  // 「選んだホロメンを含め重なっているホロメンすべてを手札に戻せる／好きな順でデッキの下に戻す」
  if ((m = s.match(/^選んだホロメンを含め重なっているホロメンすべてを(手札に戻(?:す|せる)|(?:好きな順で)?デッキの下に戻す)。$/))) return { steps: [{ t: "chosenStackTo", to: /手札/.test(m[1]) ? "hand" : "deckBottom", optional: /せる$/.test(m[1]) }] };
  if ((m = s.match(/^選んだホロメンに重なっているホロメン(?:(\d+)~)?(\d+)枚を手札に戻す。$/))) return { steps: [{ t: "underToHand", min: m[1] ? +m[1] : +m[2], n: +m[2] }] };
  // 「このホロメンのHPを20回復する」
  if ((m = s.match(/^このホロメンのHPを?(\d+)回復(?:する)?。$/))) return { steps: [{ t: "heal", v: +m[1], holo: { self: true } }] };
  // 「選んだホロメンに、そのホロメンのエール1枚につき、特殊ダメージ30を与える」→ repeat が読めない形
  if ((m = s.match(/^(選んだホロメン|このアーツの対象のホロメン)に、そのホロメンの(エール|バトンタッチに必要な無色)1(?:枚|つ)につき、特殊ダメージ(\d+)を与える。$/))) return { steps: [{ t: "specialPer", who: m[1] === "選んだホロメン" ? "chosen" : "target", what: m[2] === "エール" ? "cheer" : "baton", v: +m[3] }] };
  // 「自分の#トリを持つホロメンのエール1枚をアーカイブする」
  if ((m = s.match(/^自分の(.+?ホロメン)のエール(\d+)枚をアーカイブ(する|できる)。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "holoCheerTo", holo: h, n: +m[2], to: "archive", optional: m[3] === "できる" }] }; }
  // 「自分のステージの2ndホロメンの[〈A〉か〈B〉]1人を選ぶ」
  if ((m = s.match(/^自分のステージの(Debut|1st|2nd|Buzz)ホロメンの\[([^\]]+)\](\d+)人を選ぶ。$/))) { const f = parseFilter("[" + m[2].split("か").map(a => m[1] + a).join("か") + "]"); if (f) return { steps: [{ t: "choose", holo: { side: "me", pos: null, filter: f, n: +m[3] } }] }; }
  // お互い手札をデッキの下に戻し、戻した枚数だけ引く
  if (/^お互い、手札すべてを好きな順でデッキの下に戻す。$/.test(s)) return { steps: [{ t: "bothHandBottom" }] };
  if (/^次に、お互い、デッキに戻したカード1枚につき、それぞれのデッキを1枚引く。$/.test(s)) return { steps: [{ t: "bothDrawReturned" }] };
  // 見た（公開した）カードの行き先
  if ((m = s.match(/^公開したカードが(.+?)なら、そのカードを手札に加える。$/))) { const f = parseFilter(m[1].replace(/カード$/, "")); if (f) return { steps: [{ t: "pickLooked", filter: f, n: 1, to: "hand", must: true, desc: m[1] }] }; }
  if ((m = s.match(/^(.+?)以外なら、そのカードをデッキの(上|下)に戻す。$/)) && !/^\d/.test(m[1])) return { steps: [{ t: "restLooked", to: m[2] === "上" ? "deckTop" : "deckBottom" }] };
  if (/^そのカードをデッキの上か下に戻す。$/.test(s)) return { steps: [{ t: "lookedTopOrBottom" }] };
  if ((m = s.match(/^(?:そして)?公開した(.+?)すべてを手札に加え、残ったカードを(アーカイブする|デッキの下に戻す)。$/))) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "pickLooked", filter: f, n: 99, to: "hand", must: true, desc: m[1], all: true }, { t: "restLooked", to: m[2] === "アーカイブする" ? "archive" : "deckBottom" }] }; }
  if ((m = s.match(/^(\d+)以外なら、このカードをデッキに戻してシャッフルする。$/))) return { steps: [{ t: "usingToDeck", unless: +m[1] }] };
  // 「自分の手札の〈宝鐘マリン〉1枚を公開し、デッキの下に戻せる」
  if ((m = s.match(/^自分の手札の(.+?)(\d+)枚を公開し、デッキの(上|下)に戻(す|せる)。$/))) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "handToF", filter: f, n: +m[2], to: m[3] === "上" ? "deckTop" : "deckBottom", optional: m[4] === "せる", desc: m[1] }] }; }
  // 「ただし、ホロメン1人に送る枚数は2枚まで」「ただし、引ける枚数は4枚まで」
  if ((m = s.match(/^ただし、ホロメン1人に送る枚数は(\d+)枚まで。$/))) return { steps: [{ t: "perHoloCap", n: +m[1] }] };
  if ((m = s.match(/^ただし、引ける枚数は(\d+)枚まで。$/))) return { steps: [{ t: "capCount", n: +m[1] }] };
  if ((m = s.match(/^自分のアーカイブの(.*?エール)(\d+)枚を選び、自分の(センター|コラボ)ホロメンと(センター|コラボ)ホロメンに割り振って送る。$/))) { const f = parseFilter(m[2] ? m[1] : m[1]); const P = { センター: "center", コラボ: "collab" }; if (f) return { steps: [{ t: "cheer", from: "archive", filter: f, n: +m[2], holo: { side: "me", pos: [P[m[3]], P[m[4]]], n: 1 } }] }; }
  // 「自分のステージの#秘密結社holoXを持つホロメン1人を選び、サイコロを3回振る」
  if ((m = s.match(/^自分の(?:ステージの)?(.+?)(\d+)人を選び、サイコロを(\d+)回振る。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "choose", holo: Object.assign({}, h, { n: +m[2] }) }, { t: "dice", n: +m[3] }] }; }
  // 「Aの時、Bければ、C」
  if ((m = s.match(/^(.+?)(?:の時|なら)、(.+?)(少な|多)ければ、(.+)$/))) { const c1 = parseCond(m[1]), c2 = parseCond(m[2] + m[3] + "い"); const r = (c1 && c2) && compileSentence(m[4]); if (r) return { steps: [{ t: "if", cond: x => c1(x) && c2(x), text: `${m[1]}・${m[2]}${m[3]}い`, then: r.steps }] }; }
  // 効果でBloomさせる：「自分のこのターンにBloomした#3期生を持つホロメン1人を、自分の手札のホロメンを使ってもう1回Bloomさせる」
  if ((m = s.match(/^(?:自分の(このターンに(?:DebutホロメンからBloomした|Bloomした|出した|ステージに出た))?(.+?)|選んだホロメン)(?:1人)?を、自分の(手札|アーカイブ|デッキ)の(.*?)(?:ホロメン)?を使って(?:もう1回)?Bloom(させる|できる)。$/))) {
    const cond = m[1] || "", who = m[2] || null;
    let h = who ? parseHolo("自分の" + who.replace(/^ステージの/, "")) : { chosen: true }; if (who && !h) return null;
    const fromF = m[4] ? parseFilter(m[4].replace(/^/, "") || "ホロメン") || (m[4] ? parseFilter(m[4] + "ホロメン") : null) : null;
    return { steps: [{ t: "fxBloom", holo: h, cond, from: { 手札: "hand", アーカイブ: "archive", デッキ: "deck" }[m[3]], fromF, optional: m[5] === "できる" }] };
  }
  // 「そのホロメンの色が白の時、さらに、そのアーツ+50」
  if ((m = s.match(/^(そのホロメン|選んだホロメン)の色が(白|緑|赤|青|紫|黄)の時、さらに、そのアーツ\+(\d+)。$/))) { const c = COLOR_JA[m[2]]; return { steps: [{ t: "if", text: `${m[1]}の色が${m[2]}`, cond: x => { const f = (x.ctx.chosen || [])[0] && x.g.findH(x.ctx.chosen[0]); return !!f && (x.g.top(f.h).color || []).includes(c); }, then: [{ t: "artsMod", holo: { chosen: true, n: 1 }, v: +m[3] }] }] }; }
  // 「そのホロメンが2ndホロメンの〈白銀ノエル〉なら、かわりに、そのアーツに必要な無色-2」（前の文の -1 を -2 にする）
  if ((m = s.match(/^(?:さらに、)?(そのホロメン|選んだホロメン)が(.+?)なら、(かわりに、)?そのホロメンの?アーツに必要な無色-(\d+)。$/)) || (m = s.match(/^(そのホロメン|選んだホロメン)が(.+?)なら、(かわりに、)そのアーツに必要な無色-(\d+)。$/))) {
    const f = parseFilter(m[2].replace(/^(Debut|1st|2nd)ホロメンの(〈[^〉]+〉)$/, "$1$2")); if (!f) return null;
    return { steps: [{ t: "if", text: `${m[1]}が${m[2]}`, cond: x => { const ff = (x.ctx.chosen || [])[0] && x.g.findH(x.ctx.chosen[0]); return !!ff && f(x.g.top(ff.h)); }, then: [{ t: "costModChosen", n: +m[4], replace: !!m[3] }] }] };
  }
  // 「このターンの間、自分のステージの#ID2期生を持つホロメン全員は、そのホロメンのエール1色につき、アーツ+20」
  if ((m = s.match(/^このターンの間、自分のステージの(.+?)全員は、そのホロメンのエール1色につき、アーツ\+(\d+)。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "artsPerColor", holo: Object.assign({}, h, { all: true }), v: +m[2] }] }; }
  // 「自分の手札2枚をアーカイブすることで、アーカイブの#ENを持つホロメン2枚を手札に戻す」
  if ((m = s.match(/^自分の手札(\d+)枚をアーカイブすることで、(?:自分の)?アーカイブの(.+?)(\d+)枚を手札に戻す。$/))) { const a = compileSentence(`自分の手札${m[1]}枚をアーカイブする。`), b = compileSentence(`自分のアーカイブの${m[2]}${m[3]}枚を手札に戻す。`); if (a && b) return { steps: [{ t: "optCost", cost: null, text: `手札${m[1]}枚をアーカイブ`, costN: a.steps.length, then: [...a.steps, ...b.steps], must: true }] }; }
  // 「自分の手札を好きな枚数選んで好きな順でデッキの下に戻す」
  if (/^自分の手札を好きな枚数選んで(?:好きな順で)?デッキの下に戻す。$/.test(s)) return { steps: [{ t: "handAnyTo", to: "deckBottom" }] };
  // 「相手のバックホロメンに特殊ダメージ30を10ずつ割り振って与える」
  if ((m = s.match(/^相手の(バック|センター|コラボ)?ホロメンに特殊ダメージ(\d+)を(\d+)ずつ割り振って与える。$/))) return { steps: [{ t: "specialSplit", pos: m[1] ? { バック: "back", センター: "center", コラボ: "collab" }[m[1]] : null, total: +m[2], step: +m[3] }] };
  // 「相手のセンターホロメンかバックホロメン1人どちらかに、自分の異なるカード名の#ReGLOSSを持つバックホロメン1人につき、特殊ダメージ10を与える」
  if ((m = s.match(/^相手のセンターホロメンかバックホロメン1人どちらかに、自分の異なるカード名の(.+?)1人につき、特殊ダメージ(\d+)を与える。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "specialDistinct", holo: h, v: +m[2] }] }; }
  // 「相手は、自身のバックホロメン1人をコラボポジションに移動させる」
  if (/^相手は、自身のバックホロメン1人をコラボポジションに移動させる(?:\(移動はコラボとしては扱わない\))?。$/.test(s)) return { steps: [{ t: "oppBackToCollab" }] };
  // 「このターンの間、選んだホロメンが、相手のホロメン1人に与える特殊ダメージ+100」
  if ((m = s.match(/^このターンの間、(選んだホロメン|このホロメン)が、相手の(ホロメン1人|センターホロメン)に与える特殊ダメージ\+(\d+)。$/))) return { steps: [{ t: "specialPlusMod", who: m[1] === "このホロメン" ? "self" : "chosen", v: +m[3], center: m[2] === "センターホロメン" }] };
  // 交代：「相手のセンターホロメンとHPが減っているバックホロメン1人を交代できる」「自分のセンターホロメンとお休みしていないバックホロメン1人を交代させる」
  if ((m = s.match(/^(自分|相手)のセンターホロメンと(HPが減っている|お休みしていない|お休みしている)?(.*?)バックホロメン(?:の(〈[^〉]+〉))?1人を交代(させる|できる)。$/))) {
    const q = m[4] ? parseFilter(m[4]) : m[3] ? parseFilter(m[3] + "ホロメン") : null; if ((m[4] || m[3]) && !q) return null;
    return { steps: [{ t: "swapCenter", side: m[1] === "相手" ? "opp" : "me", cond: m[2] || "", filter: q, optional: m[5] === "できる" }] };
  }
  if ((m = s.match(/^自分のコラボポジションの(.+?)と、バックホロメンの(〈[^〉]+〉)1人を交代させる。$/))) { const f1 = parseFilter(m[1]), f2 = parseFilter(m[2]); if (f1 && f2) return { steps: [{ t: "swapCollab", f1, f2 }] }; }
  if ((m = s.match(/^自分の残りHP(\d+)以下のコラボホロメンとこのホロメンを交代できる。$/))) return { steps: [{ t: "swapSelfCollab", hpMax: +m[1] }] };
  if ((m = s.match(/^(?:さらに、)?バックポジションに移動したホロメンのHP(\d+)回復。$/))) return { steps: [{ t: "healMovedBack", v: +m[1] }] };
  // 異なるカード名（デッキから）
  if ((m = s.match(/^自分のデッキから、異なるカード名の(.+?)(\d+)枚を公開し、手札に加える。$/))) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "searchDistinct", filter: f, n: +m[2], desc: m[1], to: "hand" }] }; }
  if ((m = s.match(/^自分のデッキから、(.+?)(\d+)枚を公開する。$/))) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "revealToLooked", filter: f, n: +m[2], desc: m[1] }] }; }
  if ((m = s.match(/^その中から(\d+)枚を手札に加え、残ったカードを(アーカイブする|デッキの下に戻す)。$/))) return { steps: [{ t: "pickLooked", filter: () => true, n: +m[1], to: "hand", must: true, desc: "カード" }, { t: "restLooked", to: m[2] === "アーカイブする" ? "archive" : "deckBottom" }] };
  if ((m = s.match(/^自分のデッキから、カード(\d+)枚を公開し、アーカイブする。$/))) return { steps: [{ t: "searchTo", n: +m[1], to: "archive" }] };
  // 「自分のステージの#カエラ'sアームズを持つツール2枚をアーカイブする」
  if ((m = s.match(/^自分のステージの(.+?)(\d+)枚をアーカイブ(する|できる)。$/)) && /ツール|マスコット|ファン/.test(m[1])) { const f = parseFilter(m[1]); if (f) return { steps: [{ t: "stageSupTo", filter: f, n: +m[2], to: "archive", optional: m[3] === "できる" }] }; }
  if ((m = s.match(/^(?:この能力で(\d+)枚アーカイブしたなら、)?相手のDebut以外の\[センターホロメンかコラボホロメン\]に、特殊ダメージ(\d+)を与える。$/))) { const st = { t: "special", holo: { side: "opp", pos: ["center", "collab"], n: 1, filter: d => d.bloom !== "Debut" }, v: +m[2] }; if (!m[1]) return { steps: [st] }; const n = +m[1]; return { steps: [{ t: "if", text: `この能力で${n}枚アーカイブした`, cond: x => (x.ctx.paid || 0) >= n, then: [st] }] }; }
  // 「自分のステージのエール1枚をエールデッキの下に戻し、自分のエールデッキから、エール1枚を自分のホロメンに送る」
  if ((m = s.match(/^自分のステージのエール(\d+)枚をエールデッキの下に戻し、(.+)$/))) { const b = compileSentence(m[2]); if (b) return { steps: [{ t: "stageCheerTo", n: +m[1], to: "cheerDeckBottom" }, ...b.steps] }; }
  // 「このホロメンに付いている〈雪夜月〉1枚をアーカイブし、自分のデッキを1枚引く」
  if ((m = s.match(/^(.+?)なら、このホロメンに付いている(〈[^〉]+〉)(\d+)枚をアーカイブし、(.+)$/))) { const c = parseCond(m[1]), f = parseFilter(m[2]), b = compileSentence(m[4]); if (c && f && b) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "supTo", filter: f, n: +m[3], to: "archive" }, ...b.steps] }] }; }
  // 「このホロメンをお休みさせ、自分のデッキの上から2枚を見る」
  if ((m = s.match(/^(.+?)なら、このホロメンをお休みさせ、(.+)$/))) { const c = parseCond(m[1]), b = compileSentence(m[2]); if (c && b) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "restSelf" }, ...b.steps] }] }; }
  // 「自分の〈ジジ・ムリン〉に重なっているホロメン1枚をアーカイブできる:自分の〈ジジ・ムリン〉1人をアクティブにする」
  if ((m = s.match(/^自分の(〈[^〉]+〉)に重なっているホロメン(\d+)枚をアーカイブできる:(.+)$/))) { const b = compileSentence(m[3]); const f = parseFilter(m[1]); if (b && f) return { steps: [{ t: "optCost", cost: null, text: `${m[1]}に重なっているホロメン${m[2]}枚をアーカイブ`, costN: 1, then: [{ t: "underTo", filter: f, n: +m[2], to: "archive" }, ...b.steps] }] }; }
  if ((m = s.match(/^自分の(〈[^〉]+〉)(\d+)人をアクティブにする。$/))) { const h = parseHolo("自分の" + m[1] + "ホロメン") || parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "activate", holo: Object.assign({}, h, { n: +m[2] }) }] }; }
  if ((m = s.match(/^(.+?)なら、このホロメンをバックポジションに移動させる。$/))) { const c = parseCond(m[1]); if (c) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "selfToBack" }] }] }; }
  // 「相手のアーカイブのエール以外のカードを1枚選ぶ」「選んだカードを相手のデッキの下に戻す」
  if ((m = s.match(/^■?相手のアーカイブの(.+?)を(\d+)枚選ぶ。$/))) { const ex = m[1].match(/^(.+?)以外のカード$/); const f = ex ? (d => !(parseFilter(ex[1]) || (() => false))(d)) : parseFilter(m[1]); if (f) return { steps: [{ t: "pickOppArchive", filter: f, n: +m[2] }] }; }
  if (/^選んだカードを相手のデッキの下に戻す。$/.test(s)) return { steps: [{ t: "pickedTo", to: "deckBottom", side: "opp" }] };
  if (/^■?相手は、自身のステージのツール1枚をアーカイブする。$/.test(s)) return { steps: [{ t: "oppSupArchive", sub: "tool" }] };
  // 「このカードは、自分の手札がこのカードを含まずに1枚以上なければ使えない」
  if ((m = s.match(/^このカードは、自分の手札がこのカードを含まずに(\d+)枚以上なければ使えない。$/))) { const n = +m[1]; return { steps: [{ t: "require", text: `手札（このカード以外）が${n}枚以上`, cond: x => { const hd = x.g.P(x.pi).hand; return (x.ctx.usingCard ? hd.filter(id => id !== x.ctx.usingCard).length : hd.length - 1) >= n; } }] }; }
  if ((m = s.match(/^このゲームの間、自分の(〈[^〉]+〉)全員は、リセットステップでお休みしない。$/))) return { steps: [{ t: "gameModNoRest", name: m[1].slice(1, -1) }] };
  // 「…の時、このホロメンは赤特攻+30を得る」などは別。このターンの間、LIMITED を2枚まで
  if ((m = s.match(/^(?:(.+?)なら、)?このターンの間、自分が使えるLIMITEDのサポート(?:カード)?の枚数は(\d+)枚になる。$/))) { const c = m[1] ? parseCond(m[1]) : null; if (m[1] && !c) return null; const st = { t: "limitedMax", n: +m[2] }; return { steps: c ? [{ t: "if", cond: c, text: m[1], then: [st] }] : [st] }; }
  // ===== 残りの仕組み（C6）
  if ((m = s.match(/^このアーツで相手のホロメンをダウンさせた時、与えたダメージが残りHPを(\d+)以上オーバーしていれば、(.+)$/))) { const b = compileSentence(m[2]), n = +m[1]; if (b) return { steps: [{ t: "if", text: `ダウンさせて、残りHPを${n}以上オーバーしていた`, cond: x => !!x.ctx.down && (x.ctx.overkill || 0) >= n, then: b.steps }] }; }
  if (/^相手のバックホロメン1人をDebutホロメンに戻す[(（]ダメージを無くした後、Debutホロメン1枚とエールすべてを残し、他のカードすべてを手札に戻す[)）]。$/.test(s)) return { steps: [{ t: "toDebut" }] };
  if (/^そのカードすべてを、アーカイブするか、好きな順でデッキの上に戻す。$/.test(s)) return { steps: [{ t: "lookedAllArchiveOrTop" }] };
  if ((m = s.match(/^自分の手札を数えて、自分の\[手札すべてとアーカイブの(ホロメン)すべて\]をデッキに戻してシャッフルする。$/))) return { steps: [{ t: "massReturn", both: false, types: ["holomem"] }] };
  if ((m = s.match(/^(.+?)なら、お互いの\[手札すべてとアーカイブのホロメンとサポートすべて\]をデッキに戻してシャッフルする。$/))) { const c = parseCond(m[1].replace(/^自分のセンターが/, "自分のセンターホロメンが")); if (c) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "massReturn", both: true, types: ["holomem", "support"] }], else: [{ t: "stop" }] }] }; }
  if ((m = s.match(/^自分のステージのエール(\d+)枚をアーカイブする。$/))) return { steps: [{ t: "stageCheerArchive", n: +m[1] }] };
  if ((m = s.match(/^このターンにステージに出た(.+?)を持つDebutホロメン1人を選ぶ。$/))) { const tag = m[1]; return { steps: [{ t: "choose", holo: { side: "me", pos: null, n: 1, filter: d => d.bloom === "Debut" && (d.tags || []).includes(tag), hfilter: (g2, h) => h.entered === g2.s.turn || h.enteredTurn === g2.s.turn } }] }; }
  if ((m = s.match(/^このターンの間、自分のステージの(〈[^〉]+〉)全員のアーツ\+(\d+)し、自分のステージの〈[^〉]+〉がアーツダメージで相手のセンターホロメンをダウンさせた時、相手は、自身のバックホロメン1人を選ぶ。$/))) { const a = compileSentence(`このターンの間、自分のステージの${m[1]}全員のアーツ+${m[2]}。`); if (a) return { steps: [...a.steps, { t: "killSwapMod", name: m[1].slice(1, -1) }] }; }
  if (/^KILLSWAP$/.test(s)) return { steps: [{ t: "oppSwapBackCenter" }] };
  // ===== 次の相手のターンまで続く効果・もう1回のターン・アーツの対象など
  if (/^次の相手のターンの間、相手のセンターホロメンとコラボホロメンは、バトンタッチ、移動、交代できない。$/.test(s)) return { steps: [{ t: "moveLockNext" }] };
  if ((m = s.match(/^次の相手のターンの間、選んだホロメンがセンターポジションで最初に受けるアーツダメージ-(\d+)。$/))) return { steps: [{ t: "nextCut", who: "chosen", v: +m[1], center: true, firstOnly: true }] };
  if ((m = s.match(/^(?:(.+?)なら、)?次の相手のターンの間、自分の(〈[^〉]+〉)全員が(1st|2nd|Debut)ホロメンから受けるアーツダメージ-(\d+)。$/))) { const c = m[1] ? parseCond(m[1]) : null; if (m[1] && !c) return null; const st = { t: "nextCut", name: m[2].slice(1, -1), fromBloom: m[3], v: +m[4] }; return { steps: c ? [{ t: "if", cond: c, text: m[1], then: [st] }] : [st] }; }
  if ((m = s.match(/^(?:\[センターポジション限定\])?次の相手のターン終了時まで、お互いのステージのホロメン全員のアーツ\+(\d+)。$/))) return { steps: [{ t: "globalArtsNext", v: +m[1] }] };
  if ((m = s.match(/^(.+?)なら、このターンの後に、もう1回自分のターンを開始する。$/))) { const c = parseCond(m[1].replace(/^自分のセンターホロメンが2ndの(〈[^〉]+〉)$/, "自分のセンターホロメンが2nd$1")); if (c) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "extraTurn" }] }] }; }
  if (/^このアーツの対象を相手のバックホロメン1人に変更できる。$/.test(s)) return { steps: [{ t: "retarget", pos: "back", optional: true }] };
  if ((m = s.match(/^このホロメンに(〈[^〉]+〉)が付いているなら、このアーツダメージは、アーツの対象のホロメンのかわりに、相手のセンターホロメンとコラボホロメンに与える。$/))) { const nm = m[1].slice(1, -1); return { steps: [{ t: "if", text: `このホロメンに${m[1]}が付いている`, cond: x => { const f = x.ctx.hid && x.g.findH(x.ctx.hid); return !!f && f.h.support.some(id => x.g.def(id).name === nm); }, then: [{ t: "splitFront" }] }] }; }
  if ((m = s.match(/^このターンの間、自分の(〈[^〉]+〉)の(\d+)回目のアーツは、相手のDebut以外のバックホロメンも対象にできる。$/))) return { steps: [{ t: "backTargetName", name: m[1].slice(1, -1), nth: +m[2] }] };
  if ((m = s.match(/^このターンの間、自分のSP推しスキル「([^」]+)」の\[ホロパワー:-(\d+)\]を\[ホロパワー:-(\d+)\]に変更する。$/))) return { steps: [{ t: "oshiCostMod", name: m[1], v: +m[3] }] };
  if ((m = s.match(/^このターンの間、自分の(〈[^〉]+〉)1人は、アーツを使った後、同じアーツをもう1回使う。$/))) { const h = parseHolo("自分の" + m[1]); if (h) return { steps: [{ t: "choose", holo: Object.assign({}, h, { n: 1 }) }, { t: "againMod" }] }; }
  // 残りHPを超えたダメージ（オーバー）
  if ((m = s.match(/^相手の(2nd|1st|Debut)?ホロメン1人に、オーバーしたダメージと同じ数値の特殊ダメージを与える。$/))) return { steps: [{ t: "specialOverkill", bloom: m[1] || null }] };
  if ((m = s.match(/^オーバーしたダメージ(\d+)につき、(.+)$/))) { const b = compileSentence(m[2]); if (b) return { steps: [{ t: "repeat", per: "オーバーしたダメージ", unit: "", div: +m[1], steps: b.steps }] }; }
  if ((m = s.match(/^相手のセンターホロメンに、相手のバックホロメン全員が受けているダメージの合計数と同じ数値の特殊ダメージを与える。$/))) return { steps: [{ t: "specialBackSum" }] };
  if ((m = s.match(/^相手のバックホロメン1人にそれと同じ数値の特殊ダメージを与える。$/))) return { steps: [{ t: "specialLast" }] };
  if ((m = s.match(/^その相手のホロメンに、そのホロメンが受けているダメージと同じ数値の特殊ダメージを与える。$/))) return { steps: [{ t: "specialCopy", holo: { chosen: true }, src: "選んだホロメン" }] };
  // じゃんけん（できる）と特攻
  if ((m = s.match(/^相手と勝敗が決まるまでじゃんけんできる:自分が勝った時、このターンの間、このホロメンは(白|緑|赤|青|紫|黄)特攻\+(\d+)を得る。$/))) return { steps: [{ t: "optCost", cost: null, text: "じゃんけんをする", then: [{ t: "janken" }, { t: "if", text: "自分が勝った", cond: x => x.ctx.won === true, then: [{ t: "tokkouMod", color: COLOR_JA[m[1]], v: +m[2] }] }] }] };
  // ライフが相手の能力で減らない
  if (/^このターンの間、自分のライフは相手の能力で減らない。$/.test(s)) return { steps: [{ t: "lifeLock" }] };
  // 「このアーツでダメージを与えた時、…このアーツの対象のホロメンをお休みさせてバックポジションに移動させる」「そのホロメンは次の相手のリセットステップでアクティブにならない」
  if ((m = s.match(/^このアーツでダメージを与えた時、(.+?)なら、このアーツの対象のホロメンをお休みさせてバックポジションに移動させる。$/))) { const c = parseCond(m[1]); if (c) return { steps: [{ t: "if", cond: c, text: m[1], then: [{ t: "targetRestBack" }] }] }; }
  if (/^そのホロメンは次の相手のリセットステップでアクティブにならない。$/.test(s)) return { steps: [{ t: "noUnrestNext" }] };
  // 「このカードは、自分の推しホロメンが〈一条莉々華〉で、自分のライフが初期ライフから7以上減っていなければ使えない」
  if ((m = s.match(/^このカードは、自分の推しホロメンが(〈[^〉]+〉)で、自分のライフが初期ライフから(\d+)以上減っていなければ使えない。$/))) { const nm = m[1].slice(1, -1), n = +m[2]; return { steps: [{ t: "require", text: `推しが${m[1]}で、ライフが${n}以上減っている`, cond: x => x.g.hasName(x.g.def(x.g.P(x.pi).oshi), nm) && (x.g.P(x.pi).lifeLost || 0) >= n }] }; }
  // 「自分のエールデッキの上から1~2枚をアーカイブする:アーカイブしたエール1枚につき、自分のデッキを1枚引く」
  if ((m = s.match(/^自分のエールデッキの上から(\d+)~(\d+)枚をアーカイブする:(.+)$/))) { const b = compileSentence(m[3]); if (b) return { steps: [{ t: "cheerTopArchiveRange", min: +m[1], max: +m[2] }, ...b.steps] }; }
  // 色が1色で異なる色のホロメン（hBP04-089）
  if (/^このカードは、自分のステージに色が1色で異なる色のホロメンが2人以上いなければ使えない。$/.test(s)) return { steps: [{ t: "require", text: "色が1色で異なる色のホロメンが2人以上", cond: x => new Set(x.g.allH(x.pi).map(h => x.g.top(h).color || []).filter(c => c.length === 1).map(c => c[0])).size >= 2 }] };
  if (/^自分のステージの色が1色で異なる色のホロメン2人を選ぶ。$/.test(s)) return { steps: [{ t: "chooseMonoDistinct" }] };
  if (/^自分のデッキから、Buzz以外のそれぞれ選んだホロメンと同色の1stホロメン1枚ずつを公開し、手札に加える。$/.test(s)) return { steps: [{ t: "searchSameColorEach" }] };
  // ファン・マスコットをエールのかわりにアーカイブ（支払いの時に聞く）／〈牛丼〉の回復+100 など：エンジン・支払いで処理
  if (/^(?:サイコロの目の数1つを宣言し、次に出る目の数を宣言した目として扱う|サイコロを1回振り直す)。$/.test(s)) return { steps: [{ t: "note", text: "この推しスキルは、サイコロを振る時に使うか自動で聞きます" }] };
  // このファン（マスコット・ツール）を手札に戻す／デッキの下に戻す
  if ((m = s.match(/^この(ファン|マスコット|ツール)を(手札|デッキの下)に戻す。$/))) return { steps: [{ t: "srcTo", to: m[2] === "手札" ? "hand" : "deckBottom" }] };
  if ((m = s.match(/^この(ファン|マスコット|ツール)をアーカイブする。$/))) return { steps: [{ t: "srcTo", to: "archive" }] };
  // 「このツールを自分の#サマーを持つ[センターホロメンかコラボホロメン]に付け替えられる」
  if ((m = s.match(/^この(ツール|マスコット|ファン)を自分の(.+?)に付け替え(る|られる)。$/))) { const h = parseHolo("自分の" + m[2].replace(/^(#\S+?を持つ)\[センターホロメンかコラボホロメン\]$/, "$1ホロメン")); if (h) { if (/センターホロメンかコラボホロメン/.test(m[2])) h.pos = ["center", "collab"]; return { steps: [{ t: "srcMove", holo: h, optional: m[3] === "られる" }] }; } }
  // サイコロ：ターンの間の扱い
  if ((m = s.match(/^このターンの間、自分のホロメンの能力でサイコロを1度に(\d+)回振る時、そのサイコロの目の数すべてを(\d)として扱う。$/))) return { steps: [{ t: "diceMod", v: +m[2], whenN: +m[1] }] };
  if ((m = s.match(/^このターンの間、自分の推しホロメンの(〈[^〉]+〉)と自分のステージの(〈[^〉]+〉)の能力でサイコロを振る時、そのサイコロの目の数すべてを(選んだ数|倍の数)として扱う。$/))) return { steps: [{ t: "diceMod", names: [m[1].slice(1, -1)], picked: m[3] === "選んだ数", double: m[3] === "倍の数" }] };
  if ((m = s.match(/^(\d)か(\d)を選ぶ。$/))) return { steps: [{ t: "pickNum", opts: [+m[1], +m[2]] }] };
  // 「そのホロメンが1回に200以上…」の相手側：「相手は、自身のセンターホロメンのエールすべてを好きな順でエールデッキの下に戻す」
  if (/^相手は、自身のセンターホロメンのエールすべてを(?:好きな順で)?エールデッキの下に戻す。$/.test(s)) return { steps: [{ t: "oppCenterCheerAll", to: "cheerDeckBottom" }] };
  if (/^相手は、自身のホロパワーの上から1枚を手札に加える。$/.test(s)) return { steps: [{ t: "oppHoloToHand" }] };
  if ((m = s.match(/^このホロメンに付いている(.+?)(\d+)枚を(手札に戻せる|手札に戻す|デッキの下に戻す)。$/))) { const f = parseFilter(m[1].replace(/カード$/, "")); if (f) return { steps: [{ t: "supTo", filter: f, n: +m[2], to: /デッキ/.test(m[3]) ? "deckBottom" : "hand", optional: /せる$/.test(m[3]) }] }; }
  // 「お互いのステージのエール1枚につき」などは repeat。ここでは「自分の手札をN枚…」の小物
  if (/^(?:そして)?自分のデッキをシャッフルする。$/.test(s)) return { steps: [{ t: "shuffle", zone: "deck" }] };
  if (/^(?:そして)?残ったカードをデッキに戻してシャッフルする。$/.test(s)) return { steps: [{ t: "restLooked", to: "deckBottom" }, { t: "shuffle", zone: "deck" }] };
  if ((m = s.match(/^(?:そして)?(?:公開した|残った)(?:カード|エール)を(好きな順でデッキの(上|下)に戻す|デッキの(上|下)に戻す|アーカイブする|裏向きにしてホロパワーの下に戻す)。$/))) {
    const to = /アーカイブ/.test(m[1]) ? "archive" : /ホロパワー/.test(m[1]) ? "holopowerBottom" : (m[2] || m[3]) === "上" ? "deckTop" : "deckBottom";
    return { steps: [{ t: "restLooked", to, alsoRevealed: /公開した/.test(s) }] };
  }
  if ((m = s.match(/^その中から、(.+?)(\d+)枚を(?:自分の)?(.+?)に送る。$/))) { const f = parseFilter(m[1]); const h = parseHolo("自分の" + m[3].replace(/^自分の/, "")); if (f && h) return { steps: [{ t: "lookedCheerF", filter: f, n: +m[2], holo: h }] }; }
  return null;
}
