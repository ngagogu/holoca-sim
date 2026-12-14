// プロキシ（発売前の新弾カード）：カード情報の入力・画像の切り抜き・保存
// カード情報はブラウザの localStorage、画像は IndexedDB に保存する（この端末のブラウザの中だけ。サイトには上がらない）
import { t } from "./i18n.js";
import { esc, cardImgHTML, colorDots, COLORS, BLOOMS, typeLabel } from "./data.js";

const KEY = ed => "hs.proxy." + ed;
const ON_KEY = "hs.proxy.on";

export function proxyOn() { try { return localStorage.getItem(ON_KEY) === "1"; } catch { return false; } }
export function setProxyOn(v) { try { localStorage.setItem(ON_KEY, v ? "1" : "0"); } catch {} }
export function loadProxies(ed) { try { return JSON.parse(localStorage.getItem(KEY(ed)) || "[]"); } catch { return []; } }
function saveProxies(ed, list) { try { localStorage.setItem(KEY(ed), JSON.stringify(list)); } catch { alert("保存領域がいっぱいです / Storage is full"); } }

// ------------------------------------------------------------ 画像（IndexedDB）
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("holoca-sim", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("img");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function imgOp(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction("img", mode);
    const req = fn(tx.objectStore("img"));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
  });
}
export const putImage = (ed, no, dataUrl) => imgOp("readwrite", st => st.put(dataUrl, ed + ":" + no));
export const delImage = (ed, no) => imgOp("readwrite", st => st.delete(ed + ":" + no));
export async function loadImages(ed) {
  try {
    const db = await idb();
    return await new Promise(res => {
      const out = {};
      const tx = db.transaction("img", "readonly");
      const cur = tx.objectStore("img").openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        if (String(c.key).startsWith(ed + ":")) out[String(c.key).slice(ed.length + 1)] = c.value;
        c.continue();
      };
      tx.oncomplete = () => res(out);
      tx.onerror = () => res(out);
    });
  } catch { return {}; }
}

/** 今の版のプロキシをカードデータに反映する（オフなら外す） */
export async function applyProxies(app) {
  const db = app.db; if (!db) return [];
  if (!proxyOn()) { db.setProxies([], {}); return []; }
  const images = await loadImages(app.edition);
  return db.setProxies(loadProxies(app.edition), images);
}

/** 書き出し用（画像込み） */
export async function exportProxies(ed) {
  const cards = loadProxies(ed);
  const all = await loadImages(ed);
  const images = {};
  for (const c of cards) if (all[c.no]) images[c.no] = all[c.no];
  return { edition: ed, cards, images };
}
/** 読み込み（同じ番号は上書き）。読み込んだ数を返す */
export async function importProxies(ed, data) {
  if (!data || !Array.isArray(data.cards)) return 0;
  const list = loadProxies(ed);
  let imgFail = 0;
  for (const c of data.cards) {
    if (!c || !c.no) continue;
    const i = list.findIndex(x => x.no === c.no);
    if (i >= 0) list[i] = c; else list.push(c);
    // 画像の保存に失敗しても（プライベートブラウズなど）カードは取り込む
    if (data.images && data.images[c.no]) { try { await putImage(ed, c.no, data.images[c.no]); } catch { imgFail++; } }
  }
  saveProxies(ed, list);
  importProxies.imgFail = imgFail;
  return data.cards.length;
}

/** ファイルの中身（テキスト）からプロキシのデータを読む。BOM・前後の空白・余計な文字に強くする */
export function parseProxyFile(text) {
  let s = String(text || "").replace(/^\uFEFF/, "").trim();
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a > 0 || (b >= 0 && b < s.length - 1)) s = s.slice(a, b + 1);
  const data = JSON.parse(s);
  if (!data || !Array.isArray(data.cards)) throw new Error("not proxy");
  return data;
}

// ------------------------------------------------------------ 画面：一覧
export function openProxyManager(app, onChange) {
  const ed = app.edition, db = app.db;
  const list = loadProxies(ed);
  const official = new Set(list.filter(c => db.cards.some(x => x.no === c.no && !x.proxy)).map(c => c.no));
  const on = proxyOn();
  app.modal(`<h3>${esc(t("proxyTitle"))}</h3>
    <p class="small muted">${esc(t("proxyHelp"))}</p>
    <div class="row wrap">
      <label class="sw"><input id="pxOn" type="checkbox"${on ? " checked" : ""}><span>${esc(t("proxyUse"))} ${on ? "ON" : "OFF"}</span></label>
      <button id="pxNew">＋ ${esc(t("proxyNew"))}</button>
      <button id="pxExp" class="small">⬇ ${esc(t("proxyExport"))}</button>
      <button id="pxImp" class="small">⬆ ${esc(t("proxyImport"))}</button>
      <input id="pxFile" type="file" hidden>
    </div>
    <details class="pxhow small"><summary>📱 ${esc(t("pxHowTitle"))}</summary><ol>${t("pxHow").map(x => `<li>${esc(x)}</li>`).join("")}</ol></details>
    <ul class="dlist pxlist">${list.length ? list.map(c => `<li data-no="${esc(c.no)}"><span class="mini">${on ? cardImgHTML(db, c.no) : ""}</span>
      <span class="nm"><b>${esc(c.name || "")}</b><small>${esc(c.no)}｜${esc(typeLabel(c))} ${colorDots(c.color)}${official.has(c.no) ? `｜<span class="okc">${esc(t("proxyOfficial"))}</span>` : ""}</small></span>
      <span class="qty"><button class="small pxEdit">${esc(t("edit"))}</button><button class="small pxCopy">${esc(t("duplicate"))}</button><button class="small pxDel">${esc(t("deleteDeck"))}</button></span></li>`).join("") : `<li class="muted">${esc(t("proxyNone"))}</li>`}</ul>`, body => {
    const q = s => body.querySelector(s);
    q("#pxOn").addEventListener("change", async e => { setProxyOn(e.target.checked); await onChange(); openProxyManager(app, onChange); });
    q("#pxNew").addEventListener("click", () => openProxyEditor(app, null, onChange));
    q("#pxExp").addEventListener("click", async () => {
      const data = await exportProxies(ed);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: "holoca-sim-proxy", v: 1, ...data })], { type: "application/json" }));
      a.download = `holoca-proxy-${ed}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.json`;
      document.body.appendChild(a); a.click(); a.remove();
    });
    q("#pxImp").addEventListener("click", () => q("#pxFile").click());
    q("#pxFile").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = "";
      app.toast(t("pxReading"), 20000);
      const r = new FileReader();
      r.onerror = () => app.toast("✕ " + t("pxBad"), 6000);
      r.onload = async () => {
        let data;
        try { data = parseProxyFile(r.result); }
        catch { app.toast("✕ " + t("pxBad") + (f.name ? `\n（${f.name}）` : ""), 6000); return; }
        try {
          // ファイルに書かれた版（日本語版・英語版）に取り込む
          const ted = data.edition === "en" || data.edition === "ja" ? data.edition : ed;
          const n = await importProxies(ted, data);
          if (n) setProxyOn(true);
          let msg = t("proxyImported", n);
          if (ted !== ed) msg += "\n" + t("pxOtherEd", ted === "ja" ? t("edJa") : t("edEn"));
          if (importProxies.imgFail) msg += "\n⚠ " + t("pxImgFail", importProxies.imgFail);
          app.toast(msg, 6000); await onChange(); openProxyManager(app, onChange);
        } catch (err) { app.toast("✕ " + t("pxSaveFail") + "\n" + (err && err.message || ""), 6000); }
      };
      r.readAsText(f, "utf-8");
    });
    body.querySelectorAll(".pxlist li[data-no]").forEach(li => {
      const no = li.dataset.no, c = list.find(x => x.no === no);
      li.querySelector(".pxEdit").addEventListener("click", () => openProxyEditor(app, c, onChange));
      li.querySelector(".pxCopy").addEventListener("click", () => openProxyEditor(app, Object.assign({}, JSON.parse(JSON.stringify(c)), { no: c.no + "-2", _copyImgFrom: c.no }), onChange, true));
      li.querySelector(".pxDel").addEventListener("click", async () => {
        if (!confirm(t("confirmDelete", c.name || no))) return;
        saveProxies(ed, loadProxies(ed).filter(x => x.no !== no));
        await delImage(ed, no).catch(() => {});
        await onChange(); openProxyManager(app, onChange);
      });
    });
  });
}

// ------------------------------------------------------------ 画面：入力
const TYPES = [["oshi", "oshi"], ["holomem", "holomem"], ["buzz", "buzz"], ["sub_staff", "support"], ["sub_item", "support"], ["sub_event", "support"],
  ["sub_tool", "support"], ["sub_mascot", "support"], ["sub_fan", "support"], ["cheer", "cheer"]];

function typeKey(c) {
  if (!c) return "holomem";
  if (c.type === "holomem") return c.buzz ? "buzz" : "holomem";
  if (c.type === "support") return "sub_" + (c.sub || "item");
  return c.type || "holomem";
}

export function openProxyEditor(app, card, onChange, isNew) {
  const ed = app.edition;
  const c = card ? JSON.parse(JSON.stringify(card)) : { no: "", name: "", type: "holomem", color: [], bloom: "Debut", hp: 0, baton: ["any"], arts: [{ name: "", cost: ["any"], dmg: 0, plus: false, tokkou: [], text: "" }] };
  const editing = !!card && !isNew;
  const origNo = editing ? card.no : null;
  let cropped = null;           // 新しく切り抜いた画像
  let removeImg = false;
  const tk = typeKey(c);
  const costHTML = (cost, idx) => `<span class="cost" data-i="${idx}">${colorDots(cost)}</span>
      ${["any", ...COLORS].map(col => `<button type="button" class="small cbtn" data-i="${idx}" data-c="${col}" style="--c:${col === "any" ? "#9aa3ad" : ""}">${esc(col === "any" ? "◇" : t(col))}</button>`).join("")}<button type="button" class="small cclr" data-i="${idx}">⌫</button>`;
  const artsHTML = (a, i) => `<fieldset class="pxarts" data-i="${i}" data-cost="${esc(JSON.stringify(a.cost || []))}"><legend>${esc(t("arts"))} ${i + 1}</legend>
      <div class="row wrap"><input class="an" placeholder="${esc(t("pxArtsName"))}" value="${esc(a.name || "")}"><input class="ad num" type="number" min="0" step="10" value="${a.dmg || 0}"><label class="chk"><input class="ap" type="checkbox"${a.plus ? " checked" : ""}>＋</label></div>
      <div class="row wrap small">${esc(t("pxCost"))} ${costHTML(a.cost || [], i)}</div>
      <div class="row wrap small">${esc(t("tokkou"))} <select class="atc"><option value="">-</option>${COLORS.map(col => `<option value="${col}"${(a.tokkou || [])[0] && a.tokkou[0].color === col ? " selected" : ""}>${esc(t(col))}</option>`).join("")}</select> +<input class="atv num" type="number" min="0" step="10" value="${((a.tokkou || [])[0] || {}).val || 50}"></div>
      <textarea class="at" rows="2" placeholder="${esc(t("pxEffect"))}">${esc(a.text || "")}</textarea></fieldset>`;
  const skill = k => (c.skills || []).find(s => s.kind === k) || {};
  const html = `<h3>${esc(editing ? t("proxyEdit") : t("proxyNew"))}</h3>
    <form class="pxform" onsubmit="return false">
      <div class="pximg"><div id="pxPrev"></div>
        <button type="button" id="pxPick" class="small">🖼 ${esc(t("pxImage"))}</button>
        <button type="button" id="pxNoImg" class="small">${esc(t("pxNoImage"))}</button>
        <input id="pxImgFile" type="file" accept="image/*" hidden>
        <p class="small muted">${esc(t("pxImageNote"))}</p></div>
      <div class="pxfields">
        <div class="row wrap"><label>${esc(t("pxNo"))}<input id="fNo" value="${esc(c.no)}" placeholder="hBP10-001" required></label>
          <label>${esc(t("pxName"))}<input id="fCardTitle" value="${esc(c.name)}" required></label>
          <label>${esc(t("rarity"))}<input id="fRare" class="num" value="${esc(c.rare || "")}" placeholder="RR"></label></div>
        <div class="row wrap"><label>${esc(t("pxType"))}<select id="fType">${TYPES.map(([k]) => `<option value="${k}"${k === tk ? " selected" : ""}>${esc(t(k))}</option>`).join("")}</select></label>
          <label class="chk" data-for="support"><input id="fLim" type="checkbox"${c.limited ? " checked" : ""}>LIMITED</label></div>
        <div class="row wrap" data-for="oshi holomem buzz cheer">${esc(t("colorLbl"))} ${COLORS.map(col => `<label class="chk"><input type="checkbox" class="fCol" value="${col}"${(c.color || []).includes(col) ? " checked" : ""}>${colorDots([col])}${esc(t(col))}</label>`).join("")}</div>
        <div data-for="oshi">
          <label>LIFE <input id="fLife" class="num" type="number" min="1" max="9" value="${c.life || 5}"></label>
          <fieldset><legend>${esc(t("stageSkill"))}</legend><input id="fS0n" placeholder="${esc(t("pxSkillName"))}" value="${esc(skill("stage").name || "")}"><textarea id="fS0t" rows="2" placeholder="${esc(t("pxEffect"))}">${esc(skill("stage").text || "")}</textarea></fieldset>
          <fieldset><legend>${esc(t("oshiSkill"))}</legend><div class="row wrap"><input id="fS1n" placeholder="${esc(t("pxSkillName"))}" value="${esc(skill("oshi").name || "")}"><label>${esc(t("holopower"))} -<input id="fS1c" class="num" value="${esc(skill("oshi").cost ?? 1)}"></label></div><textarea id="fS1t" rows="2" placeholder="${esc(t("pxEffect"))}">${esc(skill("oshi").text || "")}</textarea></fieldset>
          <fieldset><legend>${esc(t("spSkill"))}</legend><div class="row wrap"><input id="fS2n" placeholder="${esc(t("pxSkillName"))}" value="${esc(skill("sp").name || "")}"><label>${esc(t("holopower"))} -<input id="fS2c" class="num" value="${esc(skill("sp").cost ?? 2)}"></label></div><textarea id="fS2t" rows="2" placeholder="${esc(t("pxEffect"))}">${esc(skill("sp").text || "")}</textarea></fieldset>
        </div>
        <div data-for="holomem buzz">
          <div class="row wrap"><label>HP <input id="fHp" class="num" type="number" min="0" step="10" value="${c.hp || 0}"></label>
            <label>Bloom <select id="fBloom">${BLOOMS.map(b => `<option${b === c.bloom ? " selected" : ""}>${b}</option>`).join("")}</select></label>
            <label>${esc(t("baton"))} ◇×<input id="fBaton" class="num" type="number" min="0" max="5" value="${(c.baton || []).length}"></label></div>
          <label>${esc(t("tags"))} <input id="fTags" value="${esc((c.tags || []).join(" "))}" placeholder="#JP #0期生 #歌"></label>
          <fieldset><legend>${esc(t("keyword"))}</legend><div class="row wrap"><select id="fKwK"><option value="">-</option>${["collab", "bloom", "gift"].map(k => `<option value="${k}"${((c.keywords || [])[0] || {}).kind === k ? " selected" : ""}>${esc(t("kw_" + k))}</option>`).join("")}</select>
            <input id="fKwN" placeholder="${esc(t("pxSkillName"))}" value="${esc(((c.keywords || [])[0] || {}).name || "")}"></div><textarea id="fKwT" rows="2" placeholder="${esc(t("pxEffect"))}">${esc(((c.keywords || [])[0] || {}).text || "")}</textarea></fieldset>
          <div id="fArts">${(c.arts && c.arts.length ? c.arts : [{ cost: [] }]).map(artsHTML).join("")}</div>
          <button type="button" id="fArtsAdd" class="small">＋ ${esc(t("arts"))}</button>
          <label>${esc(t("extra"))}<textarea id="fExtra" rows="2" placeholder="${esc(t("pxExtraHint"))}">${esc(c.extra || "")}</textarea></label>
        </div>
        <div data-for="support"><label>${esc(t("pxEffect"))}<textarea id="fText" rows="4">${esc(c.text || "")}</textarea></label>
          <label>${esc(t("tags"))} <input id="fTagsS" value="${esc((c.tags || []).join(" "))}" placeholder="#文化"></label></div>
        <div class="row"><button type="button" id="fSave">${esc(t("saveDeck"))}</button><span id="fErr" class="ng small"></span></div>
      </div>
    </form>`;
  app.modal(html, async body => {
    const q = s => body.querySelector(s);
    const prev = async () => {
      let src = cropped;
      if (!src && !removeImg) { const imgs = await loadImages(ed); src = imgs[origNo || c._copyImgFrom || ""] || ""; }
      q("#pxPrev").innerHTML = `<div class="cimg">${src ? `<img src="${src}" alt="">` : ""}<div class="fb"><b>${esc(q("#fCardTitle").value || "?")}</b><small>${esc(q("#fNo").value)}</small></div><span class="pxb">PROXY</span></div>`;
    };
    const showFor = () => {
      const k = q("#fType").value;
      const kind = TYPES.find(x => x[0] === k)[1] === "support" ? "support" : k;
      body.querySelectorAll("[data-for]").forEach(el => { el.hidden = !el.dataset.for.split(" ").includes(kind); });
    };
    q("#fType").addEventListener("change", showFor); showFor(); prev();
    q("#fCardTitle").addEventListener("input", prev);
    // エールのコスト入力
    body.addEventListener("click", e => {
      const b = e.target.closest(".cbtn, .cclr"); if (!b) return;
      const fs = b.closest("fieldset"); const span = fs.querySelector(".cost");
      const cur = JSON.parse(fs.dataset.cost || "[]");
      if (b.classList.contains("cclr")) cur.pop(); else cur.push(b.dataset.c);
      cur.sort((x, y) => (x === "any") - (y === "any"));
      fs.dataset.cost = JSON.stringify(cur); span.innerHTML = colorDots(cur);
    });
    q("#fArtsAdd").addEventListener("click", () => {
      const n = body.querySelectorAll(".pxarts").length;
      q("#fArts").insertAdjacentHTML("beforeend", artsHTML({ cost: [] }, n));
    });
    // 画像
    q("#pxPick").addEventListener("click", () => q("#pxImgFile").click());
    q("#pxNoImg").addEventListener("click", () => { cropped = null; removeImg = true; prev(); });
    q("#pxImgFile").addEventListener("change", e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => openCropper(body, String(r.result), url => { cropped = url; removeImg = false; prev(); });
      r.readAsDataURL(f);
      e.target.value = "";
    });
    q("#fSave").addEventListener("click", async () => {
      const no = q("#fNo").value.trim().normalize("NFKC"), name = q("#fCardTitle").value.trim();
      if (!no || !name) { q("#fErr").textContent = t("pxNeed"); return; }
      if (app.db.cards.some(x => x.no === no && !x.proxy)) { q("#fErr").textContent = t("pxExists"); return; }
      const list = loadProxies(ed);
      if (no !== origNo && list.some(x => x.no === no)) { q("#fErr").textContent = t("pxDup"); return; }
      const k = q("#fType").value;
      const out = { no, name, typeLabel: "" };
      const rare = q("#fRare").value.trim(); if (rare) out.rare = rare.toUpperCase();
      if (k === "oshi" || k === "holomem" || k === "buzz") out.type = k === "buzz" ? "holomem" : k;
      else if (k === "cheer") out.type = "cheer";
      else { out.type = "support"; out.sub = k.slice(4); if (q("#fLim").checked) out.limited = true; }
      if (k === "buzz") { out.buzz = true; out.lifeLoss = 2; }
      if (out.type !== "support") out.color = [...body.querySelectorAll(".fCol:checked")].map(x => x.value);
      if (out.type === "oshi") {
        out.life = +q("#fLife").value || 5;
        const cost = v => (String(v).trim().toUpperCase() === "X" ? "X" : Math.max(0, parseInt(v, 10) || 0));
        out.skills = [];
        if (q("#fS0n").value || q("#fS0t").value) out.skills.push({ kind: "stage", label: t("stageSkill"), name: q("#fS0n").value, cost: null, limit: null, text: q("#fS0t").value });
        if (q("#fS1n").value || q("#fS1t").value) out.skills.push({ kind: "oshi", label: "", name: q("#fS1n").value, cost: cost(q("#fS1c").value), limit: "turn", text: q("#fS1t").value });
        if (q("#fS2n").value || q("#fS2t").value) out.skills.push({ kind: "sp", label: "", name: q("#fS2n").value, cost: cost(q("#fS2c").value), limit: "game", text: q("#fS2t").value });
      }
      if (out.type === "holomem") {
        out.hp = +q("#fHp").value || 0;
        out.bloom = q("#fBloom").value;
        out.baton = Array(Math.max(0, +q("#fBaton").value || 0)).fill("any");
        out.tags = q("#fTags").value.split(/\s+/).filter(Boolean).map(x => x.startsWith("#") ? x : "#" + x);
        if (q("#fKwK").value) out.keywords = [{ kind: q("#fKwK").value, name: q("#fKwN").value, text: q("#fKwT").value }];
        out.arts = [...body.querySelectorAll(".pxarts")].map(fs => {
          const cost = JSON.parse(fs.dataset.cost || "[]");
          const tc = fs.querySelector(".atc").value;
          return { name: fs.querySelector(".an").value, cost, dmg: +fs.querySelector(".ad").value || 0, plus: fs.querySelector(".ap").checked,
            tokkou: tc ? [{ color: tc, val: +fs.querySelector(".atv").value || 50 }] : [], text: fs.querySelector(".at").value };
        }).filter(a => a.name || a.dmg);
        const ex = q("#fExtra").value.trim();
        if (ex) { out.extra = ex; if (/何枚でも|any number/i.test(ex)) out.any = true; const m = ex.match(/(?:ライフ|Life)\s*[-－−]\s*(\d+)/); if (m) out.lifeLoss = +m[1]; }
      }
      if (out.type === "support") {
        out.text = q("#fText").value;
        const tg = q("#fTagsS").value.split(/\s+/).filter(Boolean).map(x => x.startsWith("#") ? x : "#" + x);
        if (tg.length) out.tags = tg;
      }
      const i = list.findIndex(x => x.no === origNo);
      if (i >= 0) list[i] = out; else list.push(out);
      saveProxies(ed, list);
      // 画像
      try {
        const imgs = await loadImages(ed);
        if (origNo && origNo !== no && imgs[origNo]) { await putImage(ed, no, imgs[origNo]); await delImage(ed, origNo); }
        if (c._copyImgFrom && imgs[c._copyImgFrom] && !cropped && !removeImg) await putImage(ed, no, imgs[c._copyImgFrom]);
        if (cropped) await putImage(ed, no, cropped);
        if (removeImg) await delImage(ed, no);
      } catch { app.toast(t("pxImgFail")); }
      if (!proxyOn()) setProxyOn(true);
      await onChange();
      app.toast("✓ " + name);
      openProxyManager(app, onChange);
    });
  });
}

// ------------------------------------------------------------ 画像の切り抜き（カードの縦横比 63:88 で枠を合わせる）
function openCropper(host, src, done) {
  const wrap = document.createElement("div");
  wrap.className = "cropper";
  wrap.innerHTML = `<p class="small">${esc(t("pxCropHelp"))}</p><div class="cbox"><canvas></canvas></div>
    <div class="row wrap"><button type="button" class="cok">${esc(t("pxCropOk"))}</button><button type="button" class="small cno">${esc(t("cancel"))}</button>
    <label class="small">${esc(t("pxZoom"))} <input class="czoom" type="range" min="1" max="4" step="0.1" value="1"></label></div>`;
  host.prepend(wrap);
  wrap.scrollIntoView({ block: "start" });
  const cv = wrap.querySelector("canvas"), ctx = cv.getContext("2d");
  const img = new Image();
  let scale = 1, zoom = 1, ox = 0, oy = 0;     // 表示：画像座標 → 画面座標 = (x - ox) * scale
  let rect = null;                              // 画像座標の切り抜き枠 {x, y, w}
  const R = 88 / 63;
  const fit = () => {
    const maxW = Math.min(wrap.clientWidth || 600, 640), maxH = Math.min(window.innerHeight * 0.6, 640);
    const base = Math.min(maxW / img.width, maxH / img.height);
    scale = base * zoom;
    cv.width = Math.round(Math.min(img.width * base, maxW)); cv.height = Math.round(Math.min(img.height * base, maxH));
    if (!rect) { const w = Math.min(img.width * 0.4, img.height * 0.4 / R); rect = { x: (img.width - w) / 2, y: (img.height - w * R) / 2, w }; }
    clampView(); draw();
  };
  const clampView = () => {
    ox = Math.max(0, Math.min(ox, img.width - cv.width / scale));
    oy = Math.max(0, Math.min(oy, img.height - cv.height / scale));
  };
  const draw = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, ox, oy, cv.width / scale, cv.height / scale, 0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(0,0,0,.45)";
    const x = (rect.x - ox) * scale, y = (rect.y - oy) * scale, w = rect.w * scale, h = rect.w * R * scale;
    ctx.fillRect(0, 0, cv.width, y); ctx.fillRect(0, y + h, cv.width, cv.height - y - h);
    ctx.fillRect(0, y, x, h); ctx.fillRect(x + w, y, cv.width - x - w, h);
    ctx.strokeStyle = "#ff5aa5"; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#ff5aa5"; ctx.fillRect(x + w - 10, y + h - 10, 12, 12);
  };
  img.onload = fit;
  img.src = src;
  const pos = e => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * (cv.width / b.width) / scale + ox, y: (e.clientY - b.top) * (cv.height / b.height) / scale + oy }; };
  let drag = null;
  cv.addEventListener("pointerdown", e => {
    cv.setPointerCapture(e.pointerId);
    const p = pos(e), h = rect.w * R;
    const corner = Math.abs(p.x - (rect.x + rect.w)) < 16 / scale && Math.abs(p.y - (rect.y + h)) < 16 / scale;
    const inside = p.x > rect.x && p.x < rect.x + rect.w && p.y > rect.y && p.y < rect.y + h;
    drag = corner ? { mode: "size", p } : inside ? { mode: "move", p, r: { ...rect } } : { mode: "new", p };
    if (drag.mode === "new") rect = { x: p.x, y: p.y, w: 4 / scale };
  });
  cv.addEventListener("pointermove", e => {
    if (!drag) return;
    const p = pos(e);
    if (drag.mode === "move") { rect.x = drag.r.x + p.x - drag.p.x; rect.y = drag.r.y + p.y - drag.p.y; }
    else { rect.w = Math.max(10, Math.max(p.x - rect.x, (p.y - rect.y) / R)); }
    rect.x = Math.max(0, Math.min(rect.x, img.width - rect.w)); rect.y = Math.max(0, Math.min(rect.y, img.height - rect.w * R));
    rect.w = Math.min(rect.w, img.width - rect.x, (img.height - rect.y) / R);
    draw();
  });
  cv.addEventListener("pointerup", () => { drag = null; });
  wrap.querySelector(".czoom").addEventListener("input", e => {
    zoom = +e.target.value;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.w * R / 2;
    fit();
    ox = cx - cv.width / scale / 2; oy = cy - cv.height / scale / 2; clampView(); draw();
  });
  wrap.querySelector(".cno").addEventListener("click", () => wrap.remove());
  wrap.querySelector(".cok").addEventListener("click", () => {
    const out = document.createElement("canvas");
    out.width = 400; out.height = Math.round(400 * R);
    out.getContext("2d").drawImage(img, rect.x, rect.y, rect.w, rect.w * R, 0, 0, out.width, out.height);
    done(out.toDataURL("image/jpeg", 0.88));
    wrap.remove();
  });
}
