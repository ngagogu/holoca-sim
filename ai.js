// 簡易CPU：ルールで処理できる行動（配置・ブルーム・コラボ・バトンタッチ・アーツ）だけで戦う。
// サポートカードと推しスキルは効果を自動処理できないため使わない。

const LV = { Debut: 0, Spot: 0, "1st": 1, "2nd": 2 };

/** pi の番の判断を1つ行う。行動しなかったら null */
export function runCpu(g, pi) {
  const s = g.s;
  if (s.step === "over") return null;
  const pd = s.pending[0];
  if (pd) return pd.p === pi ? resolvePending(g, pd) : null;
  if (s.active !== pi) return null;
  if (s.step === "main") return mainAction(g, pi) || g.endMain();
  if (s.step === "performance") return perfAction(g, pi) || g.endTurn();
  return g.mNextStep();
}

function handValue(g, pi, id) {
  const d = g.def(id);
  if (d.type === "holomem") {
    const debuts = g.P(pi).hand.filter(x => g.def(x).bloom === "Debut").length;
    if (d.bloom === "Debut") return debuts <= 1 ? 100 : 30;
    return 20 + (LV[d.bloom] || 0) * 5;
  }
  return 5;
}

function bestTarget(g, pi) {
  // エールを一番必要としているホロメン（センター → コラボ → バック）
  const p = g.P(pi);
  const list = [p.center, p.collab, ...p.back].filter(Boolean);
  let best = null, bestScore = -1;
  list.forEach((h, idx) => {
    const d = g.top(h);
    const need = Math.max(0, ...(d.arts || []).map(a => a.cost.length)) - h.cheers.length;
    const score = (need > 0 ? 50 : 0) + (h === p.center ? 30 : h === p.collab ? 20 : 10 - idx) + (LV[d.bloom] || 0) * 5;
    if (score > bestScore) { bestScore = score; best = h; }
  });
  return best;
}

function resolvePending(g, pd) {
  const p = g.P(pd.p);
  switch (pd.kind) {
    case "mulligan": return g.resolve({ mull: false });
    case "react": return g.reactFinish();   // 「…時に使える」推しスキル（画面のないCPUは使わない）
    case "mullReturn": {
      const ids = [...p.hand].sort((a, b) => handValue(g, pd.p, a) - handValue(g, pd.p, b)).slice(0, pd.n);
      return g.resolve({ ids });
    }
    case "setup": {
      const debuts = p.hand.filter(id => g.def(id).bloom === "Debut").sort((a, b) => (g.def(b).hp || 0) - (g.def(a).hp || 0));
      const center = debuts[0];
      const back = p.hand.filter(id => id !== center && ["Debut", "Spot"].includes(g.def(id).bloom)).slice(0, 4);
      return g.resolve({ center, back });
    }
    case "cheer": case "lifeCheer": {
      const h = bestTarget(g, pd.p);
      return g.resolve({ hid: h.hid });
    }
    case "center": {
      const cand = pd.cand.map(hid => g.findH(hid).h).sort((a, b) => (g.hpOf(b) - b.dmg) - (g.hpOf(a) - a.dmg));
      return g.resolve({ hid: cand[0].hid });
    }
  }
  return null;
}

function canAttack(g, h) {
  return (g.top(h).arts || []).some(a => g.payable(h.cheers, g.artsCost ? g.artsCost(h.owner, h, a) : a.cost));
}

function mainAction(g, pi) {
  const p = g.P(pi);
  // 1. ブルーム（センター優先・高いレベル優先）
  const blooms = [];
  for (const id of p.hand) {
    const d = g.def(id);
    if (d.type !== "holomem" || !(d.bloom === "1st" || d.bloom === "2nd")) continue;
    for (const hid of g.bloomTargets(id)) {
      const f = g.findH(hid);
      blooms.push({ id, hid, score: (f.pos === "center" ? 30 : f.pos === "collab" ? 20 : 10) + (LV[d.bloom] || 0) * 5 + (d.hp || 0) / 100 });
    }
  }
  if (blooms.length) { blooms.sort((a, b) => b.score - a.score); const r = g.bloom(blooms[0].id, blooms[0].hid); if (r.ok) return r; }
  // 2. Debut / Spot をバックへ（5人まで）
  for (const id of p.hand) {
    const d = g.def(id);
    if (d.type === "holomem" && (d.bloom === "Debut" || d.bloom === "Spot") && p.back.length < 4 && g.canPlayBack(id).ok) return g.playBack(id);
  }
  // 3. バトンタッチ（センターが攻撃できず、バックに攻撃できるホロメンがいる時）
  if (p.center && !canAttack(g, p.center)) {
    const b = p.back.filter(h => !h.rest && canAttack(g, h)).sort((x, y) => g.hpOf(y) - g.hpOf(x))[0];
    if (b && g.canBaton(b.hid).ok) { const r = g.baton(b.hid); if (r.ok) return r; }
  }
  // 4. コラボ（ホロパワーが増える）
  if (!p.collab && p.deck.length > 3) {
    const c = p.back.filter(h => !h.rest).sort((x, y) => (canAttack(g, y) - canAttack(g, x)) || (g.hpOf(y) - g.hpOf(x)))[0];
    if (c && g.canCollab(c.hid).ok) return g.collab(c.hid);
  }
  return null;
}

function perfAction(g, pi) {
  const p = g.P(pi), o = g.opp(pi);
  if (o === null) return null;
  const q = g.P(o);
  const forced = g.forcedTarget && g.forcedTarget(g.opp(pi));
  const targets = forced ? [g.findH(forced).h] : [q.center, q.collab].filter(Boolean);
  if (!targets.length) return null;
  for (const h of [p.center, p.collab].filter(Boolean)) {
    const opts = g.artsOptions(h.hid).filter(x => x.ok);
    if (!opts.length) continue;
    let best = null;
    for (const op of opts) for (const t of targets) {
      const dm = g.artsDamage(h.hid, op.i, t.hid, 0).total;
      const kill = t.dmg + dm >= g.hpOf(t);
      const score = dm + (kill ? 1000 + (g.top(t).lifeLoss || 1) * 100 : 0) + (t === q.center ? 5 : 0);
      if (!best || score > best.score) best = { op, t, score };
    }
    if (best) { const r = g.arts(h.hid, best.op.i, best.t.hid, 0); if (r.ok) return r; }
  }
  return null;
}
