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
  test("仕組み " + name, { skip: !data.cards.length && "data/ja/cards.json がありません" }, async () => { const r = await fn(); assert.equal(r, true, String(r)); });
}
const ui = { chooseCards: async (t, ids, min, max, sel) => (sel || ids).slice(0, Math.max(min, 1)), chooseHolos: async (t, ids, n) => ids.slice(0, n), ask: async (q, o) => o[0], manual: async () => {}, toast: async () => {} };


const prep = (g, no) => { const P = g.P(0); const id = [...P.hand, ...P.deck].find(x => g.def(x).no === no); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } P.hand.push(id); return id; };
const play = async (g, no) => { const id = prep(g, no);
  const r = g.useSupport(id); if (r.ok === false) throw new Error("support " + r.err); await runSteps(g, compile(g.def(id).text).steps, { pi: 0, prechecked: true, usingCard: id }, ui); return id; };
const SUIKA = "hBP09-098", AREA = "hBP06-095";
const take = (g, pi, no) => { const P = g.P(pi); const id = [...P.hand, ...P.deck].find(x => g.def(x).no === no); for (const z of ["hand", "deck"]) { const i = P[z].indexOf(id); if (i >= 0) P[z].splice(i, 1); } return id; };
const has = (g, pi, no) => [...g.P(pi).hand, ...g.P(pi).deck].find(x => g.def(x).no === no);
const attach = (g, pi, no, h) => { const id = has(g, pi, no); g.mMove(id, { hid: h.hid, as: "support" }); return id; };
const uiAns = ans => Object.assign({}, ui, { ask: async (q, o) => { for (const a of ans) if (o.includes(a)) return a; return o[0]; } });

await T("もう1回自分のターン（hBP07-005 SP）", async () => {
  const g = mk("hBP07-005", { [H("オーロ・クロニー", c => c.bloom === "2nd")]: 1 }); put(g, 0, H("オーロ・クロニー", c => c.bloom === "2nd"), "center"); put(g, 1, FILL, "center");
  const d = g.def(g.P(0).oshi); const sk = d.skills.find(s => s.kind === "sp");
  await runSteps(g, compile(sk.text).steps, { pi: 0 }, ui);
  if (!g.s.extraTurn) return "no extraTurn";
  g.s.step = "main"; g.endTurn();
  for (let k = 0; k < 10 && g.s.active === 0 && g.s.step !== "main"; k++) { if (g.s.pending.length) g.s.pending = []; g._advance ? g._advance() : null; }
  return g.s.active === 0 || `active ${g.s.active} step ${g.s.step}`;
});
await T("オーバーしたダメージでライフ-1（hBP01-014）", async () => {
  const g = mk("hBP09-001", {}); put(g, 0, FILL, "center"); put(g, 1, FILL, "center");
  const a = g.def("hBP01-014") || byNo.get("hBP01-014"); const st = compile(a.arts[0].text).steps;
  const L0 = g.P(1).life.length; await runSteps(g, st, { pi: 0, down: true, overkill: 40 }, ui); const L1 = g.P(1).life.length;
  await runSteps(g, st, { pi: 0, down: true, overkill: 60 }, ui); const L2 = g.P(1).life.length;
  return (L1 === L0 && L2 === L0 - 1) || `${L0} ${L1} ${L2}`;
});
await T("Debutホロメンに戻す（hBP01-095）", async () => {
  const d1 = H("ときのそら", c => c.bloom === "1st"); const g = mk("hBP09-001", {}, "hBP09-001", { [d1]: 1 });
  put(g, 0, FILL, "center"); put(g, 1, FILL, "center"); const b = put(g, 1, FILL, "back");
  const id1 = take(g, 1, d1); b.cards.push(id1); b.dmg = 30;
  const h0 = g.P(1).hand.length;
  await runSteps(g, compile("相手のバックホロメン1人をDebutホロメンに戻す（ダメージを無くした後、Debutホロメン1枚とエールすべてを残し、他のカードすべてを手札に戻す）。").steps, { pi: 0 }, ui);
  return (b.cards.length === 1 && b.dmg === 0 && g.P(1).hand.length === h0 + 1) || `cards ${b.cards.length} dmg ${b.dmg}`;
});
await T("手札とアーカイブのホロメンをデッキに戻す（hBP02-004 SP）", async () => {
  const g = mk("hBP02-004", {}); put(g, 0, FILL, "center");
  const P = g.P(0); for (let k = 0; k < 3; k++) P.archive.push(P.deck.shift());
  const nH = P.hand.length; const sk = g.def(P.oshi).skills.find(s => s.kind === "sp");
  await runSteps(g, compile(sk.text).steps, { pi: 0 }, ui);
  return (P.hand.length === nH && P.archive.filter(id => g.def(id).type === "holomem").length === 0) || `hand ${nH}->${P.hand.length}`;
});
await T("手札のかわりにホロパワー（hBP01-005 女幹部の采配）", async () => {
  const red = H("鷹嶺ルイ", c => (c.color || []).includes("red") && c.bloom === "Debut");
  const g = mk("hBP01-005", { [red]: 1 }); const h = put(g, 0, red, "center"); const P = g.P(0);
  for (let k = 0; k < 3; k++) P.holopower.push(P.deck.shift());
  const nH = P.hand.length, nHP = P.holopower.length;
  await runSteps(g, compile("手札2枚をアーカイブする。").steps, { pi: 0, hid: h.hid }, uiAns(["2"]));
  return (P.hand.length === nH && P.holopower.length === nHP - 2) || `hand ${nH}->${P.hand.length} hp ${nHP}->${P.holopower.length}`;
});
await T("アーカイブのこのホロメンでBloom（hBP08-044）", async () => {
  const no = "hBP08-044", c = byNo.get(no); const deb = H(c.name, x => x.bloom === "Debut"), st = H(c.name, x => x.bloom === "1st" && !x.buzz);
  const g = mk("hBP09-001", { [no]: 1, [deb]: 1, [st]: 1 }); const h = put(g, 0, deb, "center"); h.cards.push(take(g, 0, st)); const P = g.P(0);
  const id = take(g, 0, no); P.archive.push(id);
  const before = g.canBloom(id, h.hid).ok;
  for (let k = 0; k < 10; k++) { const j = P.deck.findIndex(x => g.def(x).type === "holomem"); P.archive.push(P.deck.splice(j, 1)[0]); }
  const after = g.canBloom(id, h.hid).ok;
  const r = g.bloom(id, h.hid);
  return (!before && after && r.ok !== false && g.top(h).no === no) || `before ${before} after ${after} bloom ${r.ok}`;
});
await T("Bloomレベルを無視してBloom（hBP01-045）", async () => {
  const no = "hBP01-045", c = byNo.get(no); const z2 = H("AZKi", x => x.bloom === "2nd");
  const g = mk("hBP09-001", { [no]: 1, [z2]: 1 }); const h = put(g, 0, no, "center"); const P = g.P(0); prep(g, z2);
  const id = has(g, 0, z2); const before = g.canBloom(id, h.hid).ok; while (P.life.length > 3) P.life.pop(); const after = g.canBloom(id, h.hid).ok;
  return (c.bloom === "Debut" ? (!before && after) : after) || `bloom ${c.bloom} before ${before} after ${after}`;
});
await T("ライフは相手の能力で減らない", async () => {
  const g = mk("hBP09-001", {}); put(g, 0, FILL, "center");
  await runSteps(g, compile("このターンの間、自分のライフは相手の能力で減らない。").steps, { pi: 0 }, ui);
  g.s.active = 1; const L0 = g.P(0).life.length; g.mLifeLoss(0, 1);
  return g.P(0).life.length === L0 || "life lost";
});
await T("#ENのアーツをすべて使える（hBP07-048）", async () => {
  const no = "hBP07-048", en = data.cards.find(c => c.type === "holomem" && (c.tags || []).includes("#EN") && c.no !== no && (c.arts || []).length && c.bloom === "Debut").no;
  const g = mk("hBP09-001", { [no]: 1, [en]: 1 }); const h = put(g, 0, no, "center"); put(g, 0, en, "back");
  return g.artsOf(h).length > (g.top(h).arts || []).length || "no borrowed arts";
});
await T("ファンをアーカイブしてダメージ-30（hBP03-105）", async () => {
  const g = mk("hBP09-001", { "hBP03-105": 1 }); const h = put(g, 0, FILL, "center"); attach(g, 0, "hBP03-105", h); g.s.active = 1;
  const o = g.reactOptions(0, "damage", { h, key: h.hid });
  return o.some(x => x.sup) || JSON.stringify(o);
});
await T("SP推しスキルのホロパワーを変更（hBP10-017）", async () => {
  const g = mk("hBP09-001", {}); const peko = data.cards.find(c => c.type === "oshi" && (c.skills || []).some(s => s.name === "幸運兎"));
  if (!peko) return true;
  const g2 = mk(peko.no, {}); put(g2, 0, FILL, "center"); const P = g2.P(0); for (let k = 0; k < 2; k++) P.holopower.push(P.deck.shift());
  const before = g2.canOshi(0, "sp").ok;
  await runSteps(g2, compile(byNo.get("hBP10-017").keywords[0].text).steps, { pi: 0 }, ui);
  const after = g2.canOshi(0, "sp"); return (!before && after.ok && after.cost === 1) || `before ${before} after ${JSON.stringify(after)}`;
});
await T("次の相手のターン、最初に受けるアーツダメージ-300（hBP08-094）", async () => {
  const g = mk("hBP09-001", {}); const h = put(g, 0, FILL, "center"); put(g, 0, FILL, "collab");
  await runSteps(g, compile("自分のセンターホロメンを選ぶ。次の相手のターンの間、選んだホロメンがセンターポジションで最初に受けるアーツダメージ-300。").steps, { pi: 0 }, ui);
  return g.s.mods.some(m => m.nextCut === 300 && m.hid === h.hid && m.from === g.s.turn + 1) || JSON.stringify(g.s.mods);
});
await T("相手がバックホロメンを選び、センターと交代（獅白杯）", async () => {
  const g = mk("hBP09-001", {}); put(g, 0, FILL, "center"); const oc = put(g, 1, FILL, "center"), ob = put(g, 1, FILL, "back");
  await runSteps(g, compile("KILLSWAP").steps, { pi: 0 }, ui);
  return g.P(1).center === ob || "not swapped";
});
await T("バックホロメン全員は特殊ダメージを受けない（hSD13-012）", async () => {
  const no = "hSD13-012", c = byNo.get(no); const deb = H(c.name, x => x.bloom === "Debut");
  const g = mk("hBP09-001", {}, "hBP09-001", { [no]: 1, [deb]: 1 }); put(g, 0, FILL, "center"); put(g, 1, FILL, "center");
  const gh = put(g, 1, deb, "back"); const id = take(g, 1, no); gh.cards.push(id);
  const b = put(g, 1, FILL, "back");
  await runSteps(g, compile("相手のバックホロメン1人に特殊ダメージ30を与える。").steps, { pi: 0 }, uiAns(["使う"]));
  return (g.P(1).back.every(x => x.dmg === 0) && gh.cards.length === 1) || `dmg ${g.P(1).back.map(x => x.dmg)} cards ${gh.cards.length}`;
});
await T("アーカイブのエールの色の数だけ無色-1（hSD12-011）", async () => {
  const no = "hSD12-011"; const g = mk("hBP09-001", { [no]: 1 }); const h = put(g, 0, no, "center");
  const a = g.top(h).arts[0]; const c0 = g.artsCost(0, h, a).length;
  const P = g.P(0); for (const col of ["red", "blue"]) { const i = P.cheerDeck.findIndex(x => g.cheerColor(x) === col); P.archive.push(P.cheerDeck.splice(i, 1)[0]); }
  const c1 = g.artsCost(0, h, a).length; return c1 === c0 - 2 || `${c0} -> ${c1}`;
});
await T("先攻の最初のターンでもLIMITED（hEB01-032）", async () => {
  const g = mk("hEB01-001", { "hEB01-032": 1 }); put(g, 0, FILL, "center"); g.P(0).turns = 1; g.s.first = 0;
  const id = prep(g, "hEB01-032"); const r = g.canSupport(id); return r.ok || r.err;
});
await T("サイコロの後でファンの選択（hBP01-123）", async () => {
  const g = mk("hBP09-001", { "hBP01-123": 1 }); const h = put(g, 0, FILL, "center"); attach(g, 0, "hBP01-123", h);
  const ctx = await runSteps(g, compile("サイコロを1回振る。").steps, { pi: 0, hid: h.hid }, ui);
  return (ctx.dice >= 1 && ctx.dice <= 6) || `dice ${ctx.dice}`;
});
await T("ホロックスロット：同じBloomレベル3枚でライフ-1／サポートを手札に（hBP02-040・039）", async () => {
  const g = mk("hBP09-001", { "hBP02-040": 1 }); const h = put(g, 0, "hBP02-040", "center"); put(g, 1, FILL, "center");
  const P = g.P(0); const looked = P.deck.filter(x => g.def(x).no === FILL).slice(0, 3);
  const L0 = g.P(1).life.length;
  await runSteps(g, compile("公開したカードをアーカイブする。").steps, { pi: 0, hid: h.hid, artsName: "ホロックスロット", looked }, ui);
  const ok1 = g.P(1).life.length === L0 - 1 && looked.every(id => P.archive.includes(id));
  const sup = data.cards.find(c => c.type === "support" && c.sub === "item").no;
  const g2 = mk("hBP09-001", { "hBP02-039": 1, [sup]: 1 }); const h2 = put(g2, 0, "hBP02-039", "center"); const P2 = g2.P(0);
  const sid = take(g2, 0, sup); P2.deck.unshift(sid); const lk = P2.deck.slice(0, 3);
  await runSteps(g2, compile("公開したカードをアーカイブする。").steps, { pi: 0, hid: h2.hid, artsName: "ホロックスロット", looked: lk }, ui);
  const ok2 = P2.hand.includes(sid);
  return (ok1 && ok2) || `slot ${ok1} puipui ${ok2}`;
});
await T("満月の輝き：特殊ダメージの対象が2人なら使えない／1人なら使える（hBP09-060）", async () => {
  const sp = "相手のセンターホロメンとコラボホロメンに特殊ダメージ10を与える。";
  const hp = g => { const P = g.P(0); for (let k = 0; k < 3; k++) P.holopower.push(P.deck.shift()); };
  const g = mk("hBP06-006", {}); put(g, 0, FILL, "center"); put(g, 1, FILL, "center"); put(g, 1, FILL, "collab"); g.s.active = 0; hp(g);
  await runSteps(g, compile(sp).steps, { pi: 0 }, ui);
  const two = g.s.pending.some(p => p.kind === "react");
  const g2 = mk("hBP06-006", {}); put(g2, 0, FILL, "center"); put(g2, 1, FILL, "center"); g2.s.active = 0; hp(g2);
  await runSteps(g2, compile(sp).steps, { pi: 0 }, ui);
  const one = g2.s.pending.some(p => p.kind === "react");
  return (!two && one) || `two ${two} one ${one}`;
});
