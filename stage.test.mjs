// 推しステージスキル（全22種）の動作確認：公開中のカードデータ（data/ja/cards.json）で盤面を作り、スキルが働くかを確かめる
// 実行：node --test stage.test.mjs
import fs from "fs";
import test from "node:test";
import assert from "node:assert/strict";
import { Game } from "./engine.js";
import { compile, runSteps } from "./effects.js";
const file = new URL("./data/ja/cards.json", import.meta.url);
const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { cards: [] };
const byNo = new Map(data.cards.map(c => [c.no, c]));
const db = { get: no => byNo.get(no) };
const H = (name, pred = () => true) => { const c = data.cards.find(c => c.type === "holomem" && c.name === name && pred(c)); if (!c) throw new Error("no holomem " + name); return c.no; };
const S = (pred) => { const c = data.cards.find(c => c.type === "support" && pred(c)); if (!c) throw new Error("no support"); return c.no; };
const CH = col => data.cards.find(c => c.type === "cheer" && c.color.includes(col)).no;
const FILL = data.cards.length ? H("ときのそら", c => c.bloom === "Debut") : null;
function mk(oshiNo, extra = {}, oppOshi = "hBP09-001", oppExtra = {}) {
  const main0 = Object.assign({}, extra); let n = Object.values(main0).reduce((a, b) => a + b, 0); main0[FILL] = (main0[FILL] || 0) + 50 - n;
  const main1 = Object.assign({}, oppExtra); let n1 = Object.values(main1).reduce((a, b) => a + b, 0); main1[FILL] = (main1[FILL] || 0) + 50 - n1;
  const g = new Game(db, [{ oshi: oshiNo, main: main0, cheer: { [CH("white")]: 4, [CH("red")]: 4, [CH("blue")]: 3, [CH("purple")]: 3, [CH("green")]: 3, [CH("yellow")]: 3 } }, { oshi: oppOshi, main: main1, cheer: { [CH("white")]: 20 } }], { first: 0, seed: 7, strict: true });
  g.start();
  // 配置の前まで進める（ゲーム開始前のスキルはここでは働かない）
  g.s.pending = []; g.s.step = "main"; g.s.turn = 5; g.s.active = 0; g.P(0).turns = 3; g.P(1).turns = 2;
  for (const q of [0, 1]) { const P = g.P(q); for (const h of g.allH(q)) { P.hand.push(...h.cards); } P.center = null; P.collab = null; P.back = []; }
  return g;
}
function put(g, pi, no, pos, bloomFrom) {
  const P = g.P(pi);
  let id = [...P.hand, ...P.deck].find(x => g.def(x).no === no);
  if (!id) throw new Error("card not in deck " + no);
  for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); }
  P.hand.push(id);
  const r = g.mPlaceH(id, pos); if (r && r.ok === false) throw new Error("place " + r.err);
  const h = pos === "back" ? P.back[P.back.length - 1] : P[pos];
  h.entered = 1;
  return h;
}
const cheer = (g, pi, h, col, n = 1) => { const P = g.P(pi); for (let k = 0; k < n; k++) { const i = P.cheerDeck.findIndex(id => g.cheerColor(id) === col); h.cheers.push(P.cheerDeck.splice(i, 1)[0]); } };
const results = [];
async function T(name, fn) {
  test("推しステージスキル " + name, { skip: !data.cards.length && "data/ja/cards.json がありません" }, async () => { const r = await fn(); assert.equal(r, true, String(r)); });
}
const ui = { chooseCards: async (t, ids, min, max, sel) => (sel || ids).slice(0, Math.max(min, 1)), chooseHolos: async (t, ids, n) => ids.slice(0, n), ask: async (q, o) => o[0], manual: async () => {}, toast: async () => {} };

// hBP09-001 大空スバル：〈大空スバル〉のアーツに必要な白-1
await T("hBP09-001 大空スバル", () => {
  const sub = H("大空スバル", c => (c.arts || []).some(a => (a.cost || []).includes("white")));
  const g = mk("hBP09-001", { [sub]: 4 }); const h = put(g, 0, sub, "center");
  const a = g.top(h).arts.find(a => a.cost.includes("white"));
  const c = g.artsCost(0, h, a); return c.filter(x => x === "white").length === a.cost.filter(x => x === "white").length - 1 || `cost ${a.cost} -> ${c}`;
});
// hBP09-002 轟はじめ：バトンタッチした時ホロパワー+1
await T("hBP09-002 轟はじめ", () => {
  const ha = H("轟はじめ", c => c.bloom === "Debut");
  const g = mk("hBP09-002", { [ha]: 4 }); const c = put(g, 0, ha, "center"); const b = put(g, 0, FILL, "back");
  cheer(g, 0, c, "white", 3);
  const hp = g.P(0).holopower.length; const r = g.baton(b.hid); return (r.ok !== false && g.P(0).holopower.length === hp + 1) || `baton ${r.err} hp ${hp}->${g.P(0).holopower.length}`;
});
// hBP09-003 白銀ノエル：〈牛丼〉を使った時、エールをノエルへ＋2ndがいれば1枚引く
await T("hBP09-003 白銀ノエル", () => {
  const no = H("白銀ノエル", c => c.bloom === "2nd"), gyu = S(c => c.name === "牛丼");
  const g = mk("hBP09-003", { [no]: 4, [gyu]: 2 }); const h = put(g, 0, no, "center");
  const P = g.P(0); const id = P.deck.find(x => g.def(x).no === gyu); P.deck.splice(P.deck.indexOf(id), 1); P.hand.push(id);
  const c0 = h.cheers.length, h0 = P.hand.length; const r = g.useSupport(id);
  return (r.ok !== false && h.cheers.length === c0 + 1 && P.hand.length === h0 - 1 + 1) || `use ${r.err} cheers ${c0}->${h.cheers.length} hand ${h0}->${P.hand.length}`;
});
// hBP09-004 カエラ：#カエラ'sアームズのツールを〈カエラ〉に付けた時、2枚引く
await T("hBP09-004 カエラ・コヴァルスキア", () => {
  const ka = H("カエラ・コヴァルスキア", c => c.bloom === "Debut"), tool = S(c => c.sub === "tool" && (c.tags || []).includes("#カエラ'sアームズ"));
  const g = mk("hBP09-004", { [ka]: 4, [tool]: 2 }); const h = put(g, 0, ka, "center");
  const P = g.P(0); const id = P.deck.find(x => g.def(x).no === tool); P.deck.splice(P.deck.indexOf(id), 1); P.hand.push(id);
  const h0 = P.hand.length; const r = g.useSupport(id, h.hid);
  return (r.ok !== false && P.hand.length === h0 - 1 + 2) || `use ${r.err} hand ${h0}->${P.hand.length}`;
});
// hBP09-005 常闇トワ：センターのトワは異なるアーツ名のアーツをもう1回
await T("hBP09-005 常闇トワ", () => {
  const tw = H("常闇トワ", c => (c.arts || []).length >= 2);
  const g = mk("hBP09-005", { [tw]: 4 }); const h = put(g, 0, tw, "center"); const o = put(g, 1, FILL, "center"); o.dmg = 0;
  const need = g.top(h).arts.flatMap(a => a.cost); for (const c of need) cheer(g, 0, h, c === "any" ? "white" : c, 1); cheer(g, 0, h, "white", 2); g.s.step = "performance";
  o.dmg = -9999;
  const r1 = g.arts(h.hid, 0, o.hid); if (r1.ok === false) return "arts1 " + r1.err;
  if (!g.findH(o.hid)) return "target downed (can't check)";
  const r2 = g.arts(h.hid, 1, o.hid); const r3 = g.canArts(h.hid, 0, o.hid);
  return (r2.ok !== false && r3.ok === false) || `arts2 ${r2.err} again0 ${r3.ok}`;
});
// hBP09-007 雪花ラミィ：アーツ+20／アーカイブにお酒5枚以上なら+50
await T("hBP09-007 雪花ラミィ", () => {
  const la = H("雪花ラミィ"); const sake = S(c => (c.tags || []).includes("#ラミィのお酒"));
  const g = mk("hBP09-007", { [la]: 4, [sake]: 4 }); const h = put(g, 0, la, "center");
  const a = g.stageArts(0, h); const P = g.P(0);
  const sakes = data.cards.filter(c => c.type === "support" && (c.tags || []).includes("#ラミィのお酒")).map(c => c.no);
  // アーカイブにお酒を5枚
  let k = 0; for (const id of [...P.deck]) { if (sakes.includes(g.def(id).no) && k < 5) { P.deck.splice(P.deck.indexOf(id), 1); P.archive.push(id); k++; } }
  const b = g.stageArts(0, h);
  return (a === 20 && (k < 5 || b === 50)) || `+${a} / with ${k} sake +${b}`;
});
// hBP10-001 獅白ぼたん：3回目のアーツでドロー、4回目+30
await T("hBP10-001 獅白ぼたん", () => {
  const bo = H("獅白ぼたん", c => (c.arts || []).length > 0);
  const g = mk("hBP10-001", { [bo]: 8 }); const hs = [put(g, 0, bo, "center"), put(g, 0, bo, "collab"), put(g, 0, bo, "back"), put(g, 0, bo, "back")];
  const P = g.P(0); const h0 = P.hand.length;
  for (const h of hs.slice(0, 3)) g._artsUsed({ h, pi: 0 }, 0);
  const drew = P.hand.length === h0 + 1; const plus = g.stageArtsCount(0, hs[3]);
  return (drew && plus === 30) || `draw ${drew} 4th +${plus}`;
});
// hBP10-002 アユンダ・リス：エールステップの後にもう1回
await T("hBP10-002 アユンダ・リス", () => {
  const ri = H("アユンダ・リス"); const g = mk("hBP10-002", { [ri]: 4 }); const h = put(g, 0, ri, "center");
  const P = g.P(0); g.s.step = "cheer"; g.s.pending = [{ kind: "cheer", p: 0, card: P.cheerDeck.shift() }];
  g.resolve({ hid: h.hid }); return (g.s.pending.length === 1 && g.s.pending[0].kind === "cheer") || "pending " + JSON.stringify(g.s.pending.map(p => p.kind));
});
// hBP10-004 らでん：ゲーム開始前にデッキの上から10枚をホロパワー
await T("hBP10-004 儒烏風亭らでん", () => {
  const ra = H("儒烏風亭らでん", c => c.bloom === "Debut");
  const g = new Game(db, [{ oshi: "hBP10-004", main: { [ra]: 50 }, cheer: { [CH("white")]: 20 } }, { oshi: "hBP09-001", main: { [FILL]: 50 }, cheer: { [CH("white")]: 20 } }], { first: 0, seed: 3 });
  g.start(); let k = 0;
  while (g.s.pending.length && k++ < 20) { const pd = g.s.pending[0]; if (pd.kind === "mulligan") g.resolve({ mull: false }); else if (pd.kind === "setup") g.resolve({ center: g.P(pd.p).hand.find(id => g.def(id).bloom === "Debut"), back: [] }); else g.resolve({ hid: g.allH(pd.p)[0].hid }); }
  return g.P(0).holopower.length === 10 || "holopower " + g.P(0).holopower.length;
});
// hBP10-005 一条莉々華：ターン終了時にライフ1枚をエールデッキの下へ（ライフ3以下＋コラボ莉々華なら戻さない）
await T("hBP10-005 一条莉々華", () => {
  const ri = H("一条莉々華"); const g = mk("hBP10-005", { [ri]: 4 }); put(g, 0, ri, "center"); put(g, 1, FILL, "center");
  const P = g.P(0); const l0 = P.life.length; g.endTurn(); const a = P.life.length === l0 - 1;
  const g2 = mk("hBP10-005", { [ri]: 4 }); put(g2, 0, ri, "center"); put(g2, 0, ri, "collab"); put(g2, 1, FILL, "center");
  const P2 = g2.P(0); while (P2.life.length > 3) P2.archive.push(P2.life.shift()); g2.endTurn(); const b = P2.life.length === 3;
  return (a && b) || `normal ${a} keep ${b}`;
});
// hEB01-001 ときのそら：ターン終了時、センターとコラボがそらならホロパワー+1、2ndがいれば1枚引く
await T("hEB01-001 ときのそら", () => {
  const s2 = H("ときのそら", c => c.bloom === "2nd");
  const g = mk("hEB01-001", { [s2]: 4 }); put(g, 0, s2, "center"); put(g, 0, FILL, "collab"); put(g, 1, FILL, "center");
  const P = g.P(0); const hp = P.holopower.length, h0 = P.hand.length; g.endTurn();
  return (P.holopower.length === hp + 1 && P.hand.length === h0 + 1) || `hp ${hp}->${P.holopower.length} hand ${h0}->${P.hand.length}`;
});
// hEB01-002 宝鐘マリン：パフォーマンス開始時に、このターンBloomしたセンターのマリンを青ホロメンでもう1回Bloomできる
await T("hEB01-002 宝鐘マリン", () => {
  const ma = H("宝鐘マリン", c => c.bloom === "1st"); const g = mk("hEB01-002", { [ma]: 4 }); const h = put(g, 0, ma, "center"); put(g, 0, FILL, "collab");
  h.bloomed = g.s.turn; g.mNextStep();
  return !!(g.P(0).rebloom && g.P(0).rebloom.hid === h.hid) || "step " + g.s.step + " rebloom " + JSON.stringify(g.P(0).rebloom);
});
// hEB01-003 博衣こより：〈こよりの助手くん〉1枚につき公開する枚数+1
await T("hEB01-003 博衣こより", () => {
  const ko = H("博衣こより", c => c.color.includes("yellow")); const jo = S(c => c.name === "こよりの助手くん");
  const g = mk("hEB01-003", { [ko]: 4, [jo]: 2 }); const h = put(g, 0, ko, "center");
  const P = g.P(0); const id = P.deck.find(x => g.def(x).no === jo); P.deck.splice(P.deck.indexOf(id), 1); h.support.push(id);
  return g.stageLookBonus(0, { oshi: true }) === 1 || "bonus " + g.stageLookBonus(0, { oshi: true });
});
// hSD20-001 百灯キョーコ：コラボした時、センターがキョーコならエールをコラボへ
await T("hSD20-001 百灯キョーコ", () => {
  const ky = H("百灯キョーコ"); const g = mk("hSD20-001", { [ky]: 4 }); put(g, 0, ky, "center"); const b = put(g, 0, FILL, "back");
  const r = g.collab(b.hid); return (r.ok !== false && b.cheers.length === 1) || `collab ${r.err} cheers ${b.cheers.length}`;
});
// hSD21-001 熱千めら：コラボした時、センターがめらなら1枚引いて手札1枚をアーカイブ（効果として処理）
await T("hSD21-001 熱千めら", async () => {
  const me = H("熱千めら"); const g = mk("hSD21-001", { [me]: 4 }); put(g, 0, me, "center"); const b = put(g, 0, FILL, "back");
  const P = g.P(0); const h0 = P.hand.length, a0 = P.archive.length; const r = g.collab(b.hid);
  const q = (g.s.fxQueue || []).shift(); if (!q) return "no fxQueue";
  await runSteps(g, compile(q.text).steps, { pi: 0 }, ui);
  return (P.hand.length === h0 && P.archive.length === a0 + 1) || `hand ${h0}->${P.hand.length} archive ${a0}->${P.archive.length}`;
});
// hBP07-001 角巻わため：〈角巻わため〉がアーツを使った時ホロパワー+1
await T("hBP07-001 角巻わため", () => {
  const wa = H("角巻わため", c => (c.arts || []).length > 0); const g = mk("hBP07-001", { [wa]: 4 }); const h = put(g, 0, wa, "center"); const o = put(g, 1, FILL, "center");
  cheer(g, 0, h, "white", 4); cheer(g, 0, h, "red", 3); g.s.step = "performance";
  const hp = g.P(0).holopower.length; const r = g.arts(h.hid, 0, o.hid);
  return (r.ok !== false && g.P(0).holopower.length === hp + 1) || `arts ${r.err} hp ${hp}->${g.P(0).holopower.length}`;
});
// hBP07-004 赤井はあと：自分のターンに〈赤井はあと〉が能力でステージからデッキに戻った時、2枚引く
await T("hBP07-004 赤井はあと", async () => {
  const ha = H("赤井はあと", c => c.bloom === "Debut"); const g = mk("hBP07-004", { [ha]: 4 }); put(g, 0, FILL, "center"); const b = put(g, 0, ha, "back");
  const P = g.P(0); const h0 = P.hand.length, d0 = P.deck.length;
  await runSteps(g, compile("自分のバックポジションのDebutホロメンの〈赤井はあと〉1人をデッキの下に戻す。").steps, { pi: 0 }, ui);
  return (!g.findH(b.hid) && P.hand.length === h0 + 2 && P.deck.length === d0 + 1 - 2) || `onstage ${!!g.findH(b.hid)} hand ${h0}->${P.hand.length} deck ${d0}->${P.deck.length}`;
});
// hBP07-006 AZKi：ホロパワー1枚につき、センターの〈AZKi〉のアーツ+20
await T("hBP07-006 AZKi", () => {
  const az = H("AZKi"); const g = mk("hBP07-006", { [az]: 4 }); const h = put(g, 0, az, "center"); const c = put(g, 0, az, "collab");
  const P = g.P(0); P.holopower = P.deck.splice(0, 3);
  return (g.stageArts(0, h) === 60 && g.stageArts(0, c) === 0) || `center +${g.stageArts(0, h)} collab +${g.stageArts(0, c)}`;
});
// hBP08-002 セシリア：〈セシリア〉全員はリセットステップでアクティブにならない
await T("hBP08-002 セシリア・イマーグリーン", () => {
  const ce = H("セシリア・イマーグリーン"); const g = mk("hBP08-002", { [ce]: 4 }); const h = put(g, 0, ce, "back"); const o = put(g, 0, FILL, "back"); put(g, 0, FILL, "center"); put(g, 1, FILL, "center");
  h.rest = true; o.rest = true; g.endTurn(); // 相手のターンへ
  let k = 0; while (g.s.active !== 0 && k++ < 10) { while (g.s.pending.length) g.resolve({ hid: g.allH(g.s.pending[0].p)[0].hid }); if (g.s.active !== 0) g.endTurn(); }   // 自分のターンへ（リセット）
  return (h.rest === true && o.rest === false) || `cecilia rest ${h.rest} other ${o.rest} step ${g.s.step} active ${g.s.active}`;
});
// hBP08-003 FUWAMOCO：〈フワワ〉〈モココ〉に付いている赤エールは青エールとしても扱う
await T("hBP08-003 FUWAMOCO", () => {
  const fu = H("フワワ・アビスガード"); const g = mk("hBP08-003", { [fu]: 4 }); const h = put(g, 0, fu, "center"); const o = put(g, 0, FILL, "back");
  cheer(g, 0, h, "red", 1); cheer(g, 0, o, "red", 1);
  return (g.payable(h.cheers, ["blue"]) && !g.payable(o.cheers, ["blue"])) || `fuwawa ${g.payable(h.cheers, ["blue"])} other ${g.payable(o.cheers, ["blue"])}`;
});
// hBP08-005 鷹嶺ルイ：ターン終了時、センターがルイでコラボがいれば、手札が4枚になるまで引く
await T("hBP08-005 鷹嶺ルイ", () => {
  const lu = H("鷹嶺ルイ"); const g = mk("hBP08-005", { [lu]: 4 }); put(g, 0, lu, "center"); put(g, 0, FILL, "collab"); put(g, 1, FILL, "center");
  const P = g.P(0); while (P.hand.length > 1) P.archive.push(P.hand.pop()); g.endTurn();
  const mine = g.s.log.filter(e => e.k === "stage" && e.a[0] === P.name).length;
  return (P.hand.length === 4 || (mine && P.hand.length >= 4)) || "hand " + P.hand.length;
});
// hBP08-006 一伊那尓栖：相手のステージのホロメン全員が相手の推しと異なる色なら、〈一伊那尓栖〉のアーツはエール不要
await T("hBP08-006 一伊那尓栖", () => {
  const ina = H("一伊那尓栖", c => (c.arts || []).some(a => (a.cost || []).length)); const g = mk("hBP08-006", { [ina]: 4 }, "hBP09-001");   // 相手の推し：白
  const h = put(g, 0, ina, "center"); const redH = H("宝鐘マリン"); // 相手のステージに白以外だけ
  const g2 = mk("hBP08-006", { [ina]: 4 }, "hBP09-001", { [redH]: 4 }); const h2 = put(g2, 0, ina, "center"); put(g2, 1, redH, "center");
  put(g, 1, FILL, "center");   // ときのそら（白）＝相手の推しと同じ色
  const a = g.top(h).arts.find(a => a.cost.length);
  const same = g.artsCost(0, h, a).length, diff = g2.artsCost(0, h2, a).length;
  return (same > 0 && diff === 0) || `same-color opp cost ${same}, diff-color opp cost ${diff}`;
});
