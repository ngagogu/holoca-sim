// イベント（サポート）の自動処理の確認：公開中のカードデータ（data/ja/cards.json）で盤面を作り、スキルが働くかを確かめる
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
  test("イベント " + name, { skip: !data.cards.length && "data/ja/cards.json がありません" }, async () => { const r = await fn(); assert.equal(r, true, String(r)); });
}
const ui = { chooseCards: async (t, ids, min, max, sel) => (sel || ids).slice(0, Math.max(min, 1)), chooseHolos: async (t, ids, n) => ids.slice(0, n), ask: async (q, o) => o[0], manual: async () => {}, toast: async () => {} };


const prep = (g, no) => { const P = g.P(0); const id = [...P.hand, ...P.deck].find(x => g.def(x).no === no); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } P.hand.push(id); return id; };
const play = async (g, no) => { const id = prep(g, no);
  const r = g.useSupport(id); if (r.ok === false) throw new Error("support " + r.err); await runSteps(g, compile(g.def(id).text).steps, { pi: 0, prechecked: true, usingCard: id }, ui); return id; };
const SUIKA = "hBP09-098", AREA = "hBP06-095";
const otherLimited = () => data.cards.find(c => c.type === "support" && c.limited && c.no !== SUIKA).no;

// スイカバブル：アーカイブにほかのLIMITEDが無ければ4枚引くだけ
await T("hBP09-098 スイカバブル（LIMITEDなし）", async () => {
  const g = mk("hBP09-001", { [SUIKA]: 1 }); put(g, 0, FILL, "center");
  prep(g, SUIKA); const n0 = g.P(0).hand.length; await play(g, SUIKA);
  return g.P(0).hand.length === n0 - 1 + 4 || `hand ${n0} -> ${g.P(0).hand.length}`;
});
// スイカバブル：アーカイブにLIMITEDがあれば、引いた後に手札4枚をデッキの下へ
await T("hBP09-098 スイカバブル（LIMITEDあり）", async () => {
  const lim = otherLimited();
  const g = mk("hBP09-001", { [SUIKA]: 1, [lim]: 1 }); put(g, 0, FILL, "center");
  const P = g.P(0), lid = [...P.hand, ...P.deck].find(x => g.def(x).no === lim); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(lid); if (i >= 0) P[z].splice(i, 1); } P.archive.push(lid);
  prep(g, SUIKA); const n0 = P.hand.length; await play(g, SUIKA);
  const bottom = P.deck.slice(-4);
  return (P.hand.length === n0 - 1 && bottom.length === 4) || `hand ${n0} -> ${P.hand.length}`;
});
// IDENTIFY -AREA 15-：エールデッキ0枚なら、#ID1期生がセンターをダウンさせた時に相手のライフ-1が追加
for (const empty of [true, false]) await T(`hBP06-095 AREA 15（エールデッキ${empty ? "0枚" : "あり"}）`, async () => {
  const id1 = data.cards.find(c => c.type === "holomem" && (c.tags || []).includes("#ID1期生") && c.bloom === "Debut" && (c.arts || []).some(a => a.cost.length <= 1)).no;
  const g = mk("hBP09-001", { [AREA]: 1, [id1]: 8 }); const me = put(g, 0, id1, "center");
  const opp = put(g, 1, FILL, "center"); put(g, 1, FILL, "back");
  cheer(g, 0, me, "white", 2); if (empty) g.P(0).cheerDeck = [];
  prep(g, AREA); const n0 = g.P(0).hand.length; await play(g, AREA);
  const got = g.P(0).hand.length - (n0 - 1);
  opp.dmg = g.hpOf(opp) - 1; g.s.step = "performance";
  const ai = g.top(me).arts.findIndex(a => g.canArts(me.hid, g.top(me).arts.indexOf(a), opp.hid).ok);
  const life0 = g.P(1).life.length; const r = g.arts(me.hid, ai, opp.hid);
  const lost = life0 - g.P(1).life.length;
  return (got >= 1 && r.down && lost === (empty ? 2 : 1)) || `got ${got} down ${r.down} lost ${lost} ${r.err || ""}`;
});
// スイカ割り：選んだ2ndがアーツでダウンさせたら2枚引く
await T("hEB01-028 スイカ割り", async () => {
  const s2 = data.cards.find(c => c.type === "holomem" && c.bloom === "2nd" && (c.arts || []).some(a => a.cost.length <= 2)).no;
  const g = mk("hBP09-001", { "hEB01-028": 1, [s2]: 2 }); const me = put(g, 0, s2, "center");
  const opp = put(g, 1, FILL, "center"); put(g, 1, FILL, "back");
  cheer(g, 0, me, "white", 3); cheer(g, 0, me, "red", 3); cheer(g, 0, me, "blue", 2); cheer(g, 0, me, "green", 2); cheer(g, 0, me, "purple", 2); cheer(g, 0, me, "yellow", 2);
  await play(g, "hEB01-028");
  opp.dmg = g.hpOf(opp) - 1; g.s.step = "performance";
  const ai = g.top(me).arts.findIndex((a, i) => g.canArts(me.hid, i, opp.hid).ok);
  const n0 = g.P(0).hand.length; const r = g.arts(me.hid, ai, opp.hid);
  return (r.down && g.P(0).hand.length === n0 + 2) || `down ${r.down} hand ${n0}->${g.P(0).hand.length} ${r.err || ""} ai ${ai}`;
});
// フレンドリーパソコン：Debutを2枚出したら手札1枚をデッキの下へ（1枚なら戻さない）
for (const two of [true, false]) await T(`hBP05-074 フレンドリーパソコン（${two ? 2 : 1}枚出す）`, async () => {
  const ex = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && /何枚でも入れられる/.test(c.extra || "")).no;
  const g = mk("hBP09-001", { "hBP05-074": 1, [ex]: 6 }); put(g, 0, FILL, "center");
  const ui2 = Object.assign({}, ui, { chooseCards: async (t, ids, min, max, sel) => /選ぶ（デッキ）/.test(t) ? (sel || ids).slice(0, two ? 2 : 1) : (sel || ids).slice(0, Math.max(min, 1)) });
  const id = prep(g, "hBP05-074"); const P = g.P(0); const n0 = P.hand.length, b0 = P.back.length;
  const r = g.useSupport(id); if (r.ok === false) return "support " + r.err;
  await runSteps(g, compile(g.def(id).text).steps, { pi: 0, prechecked: true, usingCard: id }, ui2);
  const placed = P.back.length - b0, handDiff = n0 - 1 - P.hand.length;
  return (placed === (two ? 2 : 1) && handDiff === (two ? 1 : 0)) || `placed ${placed} handDiff ${handDiff}`;
});
// hBP09-062 ムーナ：ギフトの特殊ダメージでダウンさせても、またギフトが働く（ターンの制限なし）
await T("hBP09-062 ムーナのギフト（続けて働く）", async () => {
  const id1 = data.cards.filter(c => c.type === "holomem" && (c.tags || []).includes("#ID1期生") && c.bloom === "Debut" && c.no !== "hBP09-062").map(c => c.no);
  const ex = { "hBP09-062": 2 }; id1.slice(0, 4).forEach(n => ex[n] = 2);
  const g = mk("hBP09-001", ex); g.s.step = "performance";
  const mo = put(g, 0, "hBP09-062", "center"); for (const n of id1.slice(0, 4)) put(g, 0, n, "back");
  cheer(g, 0, mo, "blue", 3); g.s.strict = false;
  const oc = put(g, 1, FILL, "center"); const ob = [put(g, 1, FILL, "back"), put(g, 1, FILL, "back"), put(g, 1, FILL, "back")];
  oc.dmg = g.hpOf(oc) - 1; ob.forEach(h => h.dmg = g.hpOf(h) - 10);
  const r = g.arts(mo.hid, 0, oc.hid); if (!r.down) return "arts " + (r.err || "no down");
  let runs = 0; while (g.s.fxQueue && g.s.fxQueue.length && runs < 10) { const it = g.s.fxQueue.shift(); runs++; await runSteps(g, compile(it.text).steps, Object.assign({ pi: it.p, hid: it.hid }, it.ctx || {}), ui); }
  return (runs === 4 && g.allH(1).length === 0) || `runs ${runs} left ${g.allH(1).length}`;
});
// 条件の自動判定（「条件を満たしていますか」と聞かない）
await T("条件の自動判定（スイカバブル・フレンドリーパソコン・じゃんけん）", async () => {
  const walk = arr => (arr || []).every(st => (!["if", "require"].includes(st.t) || st.cond) && walk(st.then) && walk(st.branches));
  const bad = ["hBP09-098", "hBP05-074", "hSD20-013", "hBP07-095", "hBP06-095", "hBP10-089"].filter(no => !walk(compile(db.get(no).text).steps));
  return bad.length === 0 || bad.join(",");
});
// hBP10-052 儒烏風亭らでんのギフト：自分のターンにホロパワーからアーカイブに置かれたら手札に加える
await T("hBP10-052 らでんのギフト（ホロパワーから手札へ）", async () => {
  const g = mk("hBP09-001", { "hBP10-052": 2 }); const P = g.P(0);
  const ids = [...P.hand, ...P.deck].filter(x => g.def(x).no === "hBP10-052");
  for (const id of ids) { for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } P.holopower.unshift(id); }
  g.mMove(ids[0], "archive", 0); const mine = P.hand.includes(ids[0]);
  g.s.active = 1; g.mMove(ids[1], "archive", 0); const theirs = P.archive.includes(ids[1]);
  return (mine && theirs) || `mine ${mine} theirs ${theirs}`;
});
// hBP10-052 らでんのアーツ：先に特殊ダメージで相手のバックをダウンさせても、アーツのダメージは与える
await T("hBP10-052 らでんのアーツ（特殊ダメージのあとにアーツダメージ）", async () => {
  const bunka = data.cards.filter(c => c.type === "support" && (c.tags || []).includes("#文化")).map(c => c.no);
  const raOshi = data.cards.find(c => c.type === "oshi" && c.name === "儒烏風亭らでん").no;
  const ex = { "hBP10-052": 2, [bunka[0]]: 3, [bunka[1] || bunka[0]]: bunka[1] ? 2 : 4 };
  const big = data.cards.find(c => c.type === "holomem" && c.bloom === "1st" && c.hp >= 200).no, small = data.cards.find(c => c.type === "holomem" && c.bloom === "1st" && c.hp <= 100).no;
  const g = mk(raOshi, ex, "hBP09-001", { [big]: 2, [small]: 2 }); g.s.step = "performance";
  const P = g.P(0); for (const id of [...P.hand, ...P.deck].filter(x => (g.def(x).tags || []).includes("#文化"))) { for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } P.archive.push(id); }
  for (let k = 0; k < 3; k++) P.holopower.push(P.deck.shift());
  const ra = put(g, 0, "hBP10-052", "center"); cheer(g, 0, ra, "blue", 2); cheer(g, 0, ra, "white", 2);
  const oc = put(g, 1, big, "center");
  const ob = put(g, 1, small, "back"); put(g, 1, FILL, "back");
  const a = g.top(ra).arts[0];
  const { splitArts } = await import("./effects.js");
  const { pre } = splitArts(compile(a.text).steps);
  const ui2 = Object.assign({}, ui, { chooseHolos: async (t, ids, n) => [ob.hid, oc.hid].filter(h => ids.includes(h)).slice(0, n) });
  const ctx = await runSteps(g, pre, { pi: 0, hid: ra.hid, target: oc.hid, artsPlus: 0 }, ui2);
  const dmg0 = oc.dmg; const backDown = !g.findH(ob.hid);
  const r = g.arts(ra.hid, 0, oc.hid, ctx.artsPlus || 0, { declared: true });
  return (backDown && r.ok !== false && oc.dmg > dmg0) || `backDown ${backDown} arts ${r.err || "ok"} dmg ${dmg0}->${oc.dmg}`;
});
// きっかけで働く能力（追加分）：エールが付いた・手札から付けた・バトンタッチでバックへ・Bloomレベルが上がった・1回にN以上のアーツダメージ
const trig = g => (g.s.fxQueue || []).map(x => x.label);
await T("きっかけ：ファンが付いたホロメンにエールが付いた（hBP03-113）", () => {
  const risu = H("アユンダ・リス", c => c.bloom === "Debut");
  const g = mk("hBP09-001", { [risu]: 2, "hBP03-113": 1 }); const h = put(g, 0, risu, "center");
  const fan = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === "hBP03-113"); g.mMove(fan, { hid: h.hid, as: "support" });
  g.s.fxQueue = []; g.mCheerTop(0, h.hid); return trig(g).some(l => /Risuners/.test(l)) || trig(g).join(",");
});
await T("きっかけ：ツールを手札から付けた（hBP02-088 森カリオペの鎌）", () => {
  const cal = H("森カリオペ", c => c.bloom === "1st");
  const g = mk("hBP09-001", { [cal]: 2, "hBP02-088": 1 }); const h = put(g, 0, cal, "center");
  const tool = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === "hBP02-088"); const P = g.P(0); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(tool); if (i >= 0) P[z].splice(i, 1); } P.hand.push(tool);
  g.s.fxQueue = []; const r = g.useSupport(tool, h.hid); return (r.ok !== false && trig(g).some(l => /鎌/.test(l))) || `${r.err} ${trig(g).join(",")}`;
});
await T("きっかけ：バトンタッチしてバックへ（hBP06-084 AIこより）", () => {
  const g = mk("hBP09-001", { "hBP06-084": 2 }); const c = put(g, 0, "hBP06-084", "center"); const b = put(g, 0, FILL, "back");
  cheer(g, 0, c, "white", 2); g.s.fxQueue = []; const r = g.baton(b.hid); return (r.ok !== false && trig(g).length === 1) || `${r.err} ${trig(g).join(",")}`;
});
await T("きっかけ：Bloomレベルが上がった（hBP08-104 けはい）", () => {
  const d = H("水宮枢", c => c.bloom === "Debut"), f = H("水宮枢", c => c.bloom === "1st");
  const g = mk("hBP09-001", { [d]: 2, [f]: 2, "hBP08-104": 1 }); const h = put(g, 0, d, "center"); h.entered = 1;
  const tool = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === "hBP08-104"); g.mMove(tool, { hid: h.hid, as: "support" });
  const P = g.P(0); const fid = [...P.hand, ...P.deck].find(x => g.def(x).no === f); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(fid); if (i >= 0) P[z].splice(i, 1); } P.hand.push(fid);
  g.s.fxQueue = []; const r = g.bloom(fid, h.hid); return (r.ok !== false && trig(g).some(l => /けはい/.test(l))) || `${r.err} ${trig(g).join(",")}`;
});
await T("きっかけ：1回に40以上のアーツダメージ（hBP09-008）", () => {
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 40 && a.cost.length <= 1)).no;
  const g = mk("hBP09-001", { "hBP09-008": 2 }, "hBP09-001", { [atk]: 2 });
  g.s.active = 1; g.s.step = "performance"; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  const sb = put(g, 0, "hBP09-008", "center"); put(g, 0, FILL, "back"); sb.dmg = 0;
  g.s.fxQueue = []; g.s.strict = false; const ai = g.top(a).arts.findIndex(x => x.dmg >= 40); g.arts(a.hid, ai, sb.hid);
  return trig(g).length >= 1 || "no trigger";
});
// 「…時に使える」推しスキル（相手のターンに聞く）
const reactRun = async (g, kind) => { const pd = g.s.pending.find(x => x.kind === "react"); if (!pd) return null; const r = g.reactUse(kind); if (r.ok === false) return r; await runSteps(g, compile(r.body).steps, Object.assign({ pi: r.pi }, r.ctx || {}), ui); return g.reactFinish(); };
await T("時に使える：受けるダメージ-20（hSD05-001）", async () => {
  const wh = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.color || []).includes("white") && c.hp >= 100).no;
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 30 && a.cost.length <= 1)).no;
  const g = mk("hSD05-001", { [wh]: 2 }, "hBP09-001", { [atk]: 2 });
  for (let k = 0; k < 2; k++) g.P(0).holopower.push(g.P(0).deck.shift());
  const me = put(g, 0, wh, "center"); put(g, 0, FILL, "back");
  g.s.active = 1; g.s.step = "performance"; g.s.strict = false; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  const ai = g.top(a).arts.findIndex(x => x.dmg >= 30); const r = g.arts(a.hid, ai, me.hid);
  if (!r.deferred) return "not deferred";
  const r2 = await reactRun(g, "sp"); const base = g.top(a).arts[ai].dmg;
  return (r2 && r2.resumed === "arts" && me.dmg === base - 20) || `dmg ${me.dmg} base ${base}`;
});
await T("時に使える：ダウンした時、減るライフ-1と手札に戻す（hBP01-006）", async () => {
  const red = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.color || []).includes("red")).no;
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 30 && a.cost.length <= 1)).no;
  const g = mk("hBP01-006", { [red]: 2 }, "hBP09-001", { [atk]: 2 });
  for (let k = 0; k < 2; k++) g.P(0).holopower.push(g.P(0).deck.shift());
  const me = put(g, 0, red, "center"); put(g, 0, FILL, "back"); me.dmg = g.hpOf(me) - 1; const stackId = me.cards[0];
  g.s.active = 1; g.s.step = "performance"; g.s.strict = false; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  const life0 = g.P(0).life.length; const ai = g.top(a).arts.findIndex(x => x.dmg >= 30); const r = g.arts(a.hid, ai, me.hid);
  if (!r.down) return "no down"; const pend = g.s.pending.some(x => x.kind === "react" && x.ev === "down");
  await reactRun(g, "sp");
  return (pend && g.P(0).life.length === life0 && g.P(0).hand.includes(stackId)) || `pend ${pend} life ${life0}->${g.P(0).life.length} hand ${g.P(0).hand.includes(stackId)}`;
});
await T("時に使える：使わないを選ぶと普段どおり", async () => {
  const wh = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.color || []).includes("white") && c.hp >= 100).no;
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 30 && a.cost.length <= 1)).no;
  const g = mk("hSD05-001", { [wh]: 2 }, "hBP09-001", { [atk]: 2 });
  for (let k = 0; k < 2; k++) g.P(0).holopower.push(g.P(0).deck.shift());
  const me = put(g, 0, wh, "center"); put(g, 0, FILL, "back");
  g.s.active = 1; g.s.step = "performance"; g.s.strict = false; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  const ai = g.top(a).arts.findIndex(x => x.dmg >= 30); g.arts(a.hid, ai, me.hid); const r2 = g.reactFinish();
  return (r2.resumed === "arts" && me.dmg === g.top(a).arts[ai].dmg && g.P(0).holopower.length === 2) || `dmg ${me.dmg}`;
});
// ほかのホロメンの出来事で働く能力
await T("きっかけ：このホロメン以外の自分の#Justiceがダウンした（hBP08-046）", async () => {
  const just = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.tags || []).includes("#Justice") && c.no !== "hBP08-046").no;
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 30 && a.cost.length <= 1)).no;
  const g = mk("hBP09-001", { "hBP08-046": 2, [just]: 2 }, "hBP09-001", { [atk]: 2 });
  const c = put(g, 0, just, "center"); put(g, 0, "hBP08-046", "collab"); put(g, 0, FILL, "back"); c.dmg = g.hpOf(c) - 1;
  g.s.active = 1; g.s.step = "performance"; g.s.strict = false; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  g.s.fxQueue = []; g.arts(a.hid, g.top(a).arts.findIndex(x => x.dmg >= 30), c.hid);
  return (g.s.fxQueue || []).some(x => x.p === 0) || (g.s.fxQueue || []).map(x => x.label).join(",") || "none";
});
await T("きっかけ：このホロメンに〈ミオファ〉が付いた（hBP07-024）", () => {
  const miofa = data.cards.find(c => c.type === "support" && c.name === "ミオファ").no;
  const g = mk("hBP09-001", { "hBP07-024": 2, [miofa]: 1 }); const h = put(g, 0, "hBP07-024", "center");
  const id = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === miofa); g.s.fxQueue = []; g.mMove(id, { hid: h.hid, as: "support" });
  return (g.s.fxQueue || []).length >= 1 || "none";
});
await T("きっかけ：1stからBloomしているこのホロメンがアーツを使った（hBP06-065）", () => {
  const first = H("ロボ子さん", c => c.bloom === "1st" && c.no !== "hBP06-065"); const deb = H("ロボ子さん", c => c.bloom === "Debut");
  const g = mk("hBP09-001", { "hBP06-065": 2, [first]: 2, [deb]: 2 });
  const h = put(g, 0, deb, "center"); const P = g.P(0);
  for (const no of [first, "hBP06-065"]) { const id = [...P.hand, ...P.deck].find(x => g.def(x).no === no); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } h.cards.push(id); }
  cheer(g, 0, h, "white", 3); cheer(g, 0, h, "purple", 2); const o = put(g, 1, FILL, "center"); put(g, 1, FILL, "back");
  g.s.step = "performance"; g.s.strict = false; g.s.fxQueue = []; g.arts(h.hid, 0, o.hid);
  return (g.s.fxQueue || []).some(x => x.p === 0) || "none";
});
await T("きっかけ：自分のパフォーマンスステップが開始する（hSD11-006）", () => {
  const g = mk("hBP09-001", { "hSD11-006": 2 }); put(g, 0, "hSD11-006", "center"); g.s.fxQueue = []; g.endMain();
  return (g.s.fxQueue || []).length >= 1 || "none";
});
// ギリわるロボ：ライフ3以下なら、かわりにお互いの手札をデッキに戻して4枚ずつ
for (const low of [false, true]) await T(`hBP07-094 ギリわるロボ（ライフ${low ? "3以下" : "4以上"}）`, async () => {
  const g = mk("hBP09-001", { "hBP07-094": 1 }); put(g, 0, FILL, "center"); put(g, 1, FILL, "center");
  if (low) while (g.P(0).life.length > 3) g.P(0).archive.push(g.P(0).life.shift());
  const opp0 = g.P(1).hand.slice(); prep(g, "hBP07-094"); await play(g, "hBP07-094");
  const oppChanged = g.P(1).hand.join() !== opp0.join();
  return (g.P(0).hand.length === 4 && (low ? oppChanged && g.P(1).hand.length === 4 : !oppChanged)) || `me ${g.P(0).hand.length} opp ${g.P(1).hand.length} changed ${oppChanged}`;
});
// わためいと：相手のターンにダウンしたら、黄エール1~2枚を他の〈角巻わため〉へ
await T("hBP03-112 わためいと（ダウンした時に黄エールを付け替え）", async () => {
  const wd = H("角巻わため", c => c.bloom === "Debut");
  const atk = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.dmg >= 30 && a.cost.length <= 1)).no;
  const g = mk("hBP09-001", { [wd]: 4, "hBP03-112": 1 }, "hBP09-001", { [atk]: 2 });
  const w1 = put(g, 0, wd, "center"), w2 = put(g, 0, wd, "back"); cheer(g, 0, w1, "yellow", 2); w1.dmg = g.hpOf(w1) - 1;
  const fan = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === "hBP03-112"); g.mMove(fan, { hid: w1.hid, as: "support" });
  g.s.active = 1; g.s.step = "performance"; g.s.strict = false; const a = put(g, 1, atk, "center"); cheer(g, 1, a, "white", 2);
  g.s.fxQueue = []; g.arts(a.hid, g.top(a).arts.findIndex(x => x.dmg >= 30), w1.hid);
  const it = (g.s.fxQueue || []).find(x => /わためいと/.test(x.label)); if (!it) return "no trigger";
  const ui2 = Object.assign({}, ui, { chooseCards: async (t, ids, min, max) => ids.slice(0, max) });
  await runSteps(g, compile(it.text).steps, Object.assign({ pi: it.p, hid: it.hid }, it.ctx || {}), ui2);
  return w2.cheers.length === 2 || `w2 cheers ${w2.cheers.length}`;
});
// hBP09-022 わためいとの楽園：ホロパワー10枚以上なら、選んだ相手のホロメンをこのターンの間2ndとしても扱う
for (const hp of [10, 9]) await T(`hBP09-022 わためいとの楽園（ホロパワー${hp}枚）`, async () => {
  const { parseFilter } = await import("./effects.js");
  const g = mk("hBP09-001", { "hBP09-022": 1 }); put(g, 0, FILL, "center");
  const o = put(g, 1, FILL, "center"); for (let k = 0; k < hp; k++) g.P(0).holopower.push(g.P(0).deck.shift());
  const kw = db.get("hBP09-022").keywords.find(k => k.kind === "bloom");
  await runSteps(g, compile(kw.text).steps, { pi: 0 }, Object.assign({}, ui, { chooseHolos: async (t, ids) => [o.hid] }));
  const is2nd = parseFilter("2ndホロメン")(g.top(o)), isDebut = parseFilter("Debutホロメン")(g.top(o));
  g.s.turn++; const after = parseFilter("2ndホロメン")(g.top(o));
  return (is2nd === (hp >= 10) && isDebut && !after) || `2nd ${is2nd} debut ${isDebut} nextTurn ${after}`;
});
// 追加で読めるようになった文
await T("X1枚につき：お互いのステージのエール1枚につき1枚引く（hSD12-008 の後半）", async () => {
  const g = mk("hBP09-001", {}); const a = put(g, 0, FILL, "center"), b = put(g, 1, FILL, "center"); cheer(g, 0, a, "white", 2); cheer(g, 1, b, "white", 1);
  const n0 = g.P(0).hand.length; await runSteps(g, compile("お互いのステージのエール1枚につき、自分のデッキを1枚引く。").steps, { pi: 0 }, ui);
  return g.P(0).hand.length === n0 + 3 || `${n0}->${g.P(0).hand.length}`;
});
await T("[マスコットとファン]を好きな枚数選び、1人に付ける（hBP07-002）", async () => {
  const mas = data.cards.find(c => c.type === "support" && c.sub === "mascot").no, fan = data.cards.find(c => c.type === "support" && c.sub === "fan").no;
  const g = mk("hBP09-001", { [mas]: 1, [fan]: 1 }); const h = put(g, 0, FILL, "center"); const P = g.P(0);
  for (const id of [...P.hand, ...P.deck].filter(x => [mas, fan].includes(g.def(x).no))) { for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } P.archive.push(id); }
  const ui2 = Object.assign({}, ui, { chooseCards: async (t, ids, min, max) => ids.slice(0, max) });
  await runSteps(g, compile("自分のアーカイブの[マスコットとファン]を好きな枚数選び、自分のホロメン1人に付ける。").steps, { pi: 0 }, ui2);
  return h.support.length === 2 || `support ${h.support.length}`;
});
await T("ファンを赤エールとしても扱う（hBP01-126）", () => {
  const red = data.cards.find(c => c.type === "holomem" && c.bloom === "Debut" && (c.arts || []).some(a => a.cost.length === 1 && a.cost[0] === "red")).no;
  const g = mk("hBP09-001", { [red]: 2, "hBP01-126": 1 }); g.s.step = "performance";
  const h = put(g, 0, red, "center"); const o = put(g, 1, FILL, "center");
  const ai = g.top(h).arts.findIndex(a => a.cost.length === 1 && a.cost[0] === "red");
  const before = g.canArts(h.hid, ai, o.hid).ok;
  const fan = [...g.P(0).hand, ...g.P(0).deck].find(x => g.def(x).no === "hBP01-126"); g.mMove(fan, { hid: h.hid, as: "support" });
  const after = g.canArts(h.hid, ai, o.hid).ok;
  return (!before && after) || `before ${before} after ${after}`;
});
await T("相手のメインステップの間、HPは相手の能力で減らない（hBP04-024）", () => {
  const no = "hBP04-024"; const g = mk("hBP09-001", { [no]: 2 }); const h = put(g, 0, no, "center");
  g.s.active = 1; g.s.step = "main"; g.mDamage(h.hid, 50, { special: true }); const locked = h.dmg === 0;
  g.s.step = "performance"; g.mDamage(h.hid, 50, { special: true }); const normal = h.dmg === 50;
  return (locked && normal) || `locked ${locked} normal ${normal}`;
});
await T("交代してバックに移ったホロメンのHP回復（hSD07-001）", async () => {
  const g = mk("hBP09-001", {}); const c = put(g, 0, FILL, "center"), b = put(g, 0, FILL, "back"); c.dmg = 50;
  await runSteps(g, compile("自分のセンターホロメンとお休みしていないバックホロメン1人を交代させる。さらに、バックポジションに移動したホロメンのHP30回復。").steps, { pi: 0 }, ui);
  return (g.P(0).center === b && c.dmg === 20) || `center ${g.P(0).center === b} dmg ${c.dmg}`;
});
await T("相手は、自身のバックホロメンをコラボに移動させる", async () => {
  const g = mk("hBP09-001", {}); put(g, 0, FILL, "center"); put(g, 1, FILL, "center"); const ob = put(g, 1, FILL, "back");
  await runSteps(g, compile("相手は、自身のバックホロメン1人をコラボポジションに移動させる(移動はコラボとしては扱わない)。").steps, { pi: 0 }, ui);
  return g.P(1).collab === ob || "not moved";
});
await T("このターンの間、LIMITEDを2枚まで（hBP06-008）", async () => {
  const lims = data.cards.filter(c => c.type === "support" && c.limited && !/このカードは/.test(c.text)).slice(0, 2).map(c => c.no);
  const g = mk("hBP09-001", { [lims[0]]: 1, [lims[1]]: 1 }); put(g, 0, FILL, "center"); g.P(0).turns = 3;
  await runSteps(g, compile("このターンの間、自分が使えるLIMITEDのサポートカードの枚数は2枚になる。").steps, { pi: 0 }, ui);
  const P = g.P(0); const ids = lims.map(no => prep(g, no));
  const r1 = g.useSupport(ids[0]), r2 = g.useSupport(ids[1]);
  return (r1.ok !== false && r2.ok !== false) || `${r1.err} ${r2.err}`;
});
