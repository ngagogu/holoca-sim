// オフラインで使うための設定画面
// カードリストとアプリ本体はサービスワーカー（sw.js）が自動で端末に保存する。
// ここでは、保存の状態を見せ、カード画像を弾ごとにまとめて端末に保存・削除できるようにする。
import { t } from "./i18n.js";
import { prodLabel } from "./data.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const IMG = "holoca-img";
const imgKey = url => { const u = new URL(url); return u.origin + u.pathname; };

export function registerSW() {
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

async function status(app) {
  const out = { sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), imgs: 0, data: [], usage: null, quota: null, persisted: null };
  if (!("caches" in window)) return out;
  try { out.imgs = (await (await caches.open(IMG)).keys()).length; } catch {}
  try {
    const c = await caches.open("holoca-data");
    for (const r of await c.keys()) out.data.push(new URL(r.url).pathname.split("/").slice(-2)[0]);
  } catch {}
  try { const e = await navigator.storage.estimate(); out.usage = e.usage; out.quota = e.quota; } catch {}
  try { out.persisted = await navigator.storage.persisted(); } catch {}
  return out;
}

const mb = n => n == null ? "—" : n > 1e9 ? (n / 1e9).toFixed(1) + "GB" : Math.round(n / 1e6) + "MB";

export async function openOfflineDialog(app) {
  const db = app.db;
  const st = await status(app);
  const sets = (db ? db.products : []).filter(p => p.code !== "PROXY");
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  app.modal(`<h3>📥 ${esc(t("of_title"))}</h3>
    <div class="ofst">
      <div>${st.sw ? "✅" : "⏳"} ${esc(t(st.sw ? "of_appOk" : "of_appWait"))}</div>
      <div>${st.data.length ? "✅" : "⏳"} ${esc(t("of_data"))}：${esc(st.data.length ? st.data.map(e => e === "ja" ? t("edJa") : t("edEn")).join("・") : t("of_dataWait"))}</div>
      <div>🖼 ${esc(t("of_imgs", st.imgs))}</div>
      <div class="small muted">${esc(t("of_usage", mb(st.usage), mb(st.quota)))}</div>
    </div>
    <p class="small">${esc(t("of_auto"))}</p>
    <div class="ofset"><b>${esc(t("of_saveSet"))}</b>
      <div class="currow"><select id="ofSet">${sets.map(p => `<option value="${esc(p.code)}">${esc(prodLabel(p, 30))}</option>`).join("")}</select>
        <button type="button" id="ofGo">📥 ${esc(t("of_go"))}</button></div>
      <div id="ofProg" class="small" hidden><progress id="ofBar" max="1" value="0"></progress> <span id="ofTxt"></span> <button type="button" id="ofStop" class="small">${esc(t("cancel"))}</button></div>
      <p class="small muted">${esc(t("of_setNote"))}</p>
    </div>
    <div class="row wrap"><button type="button" id="ofPersist" class="ghostb">🔒 ${esc(t("of_persist"))}</button><button type="button" id="ofClear" class="small">🗑 ${esc(t("of_clear"))}</button></div>
    <details class="small ofhow"><summary>📱 ${esc(t("of_homeTitle"))}</summary><ol>${t(ios ? "of_home_ios" : "of_home_android").map(x => `<li>${esc(x)}</li>`).join("")}</ol></details>`, body => {
    let stop = false;
    body.querySelector("#ofGo").addEventListener("click", async () => {
      if (!("caches" in window)) { app.toast(t("of_noCache")); return; }
      const code = body.querySelector("#ofSet").value;
      const prints = db.prints.filter(p => (p.sets || []).includes(code));
      const urls = [...new Set(prints.map(p => db.img(p)).filter(u => u && u.startsWith("http")))];
      const c = await caches.open(IMG);
      const prog = body.querySelector("#ofProg"), bar = body.querySelector("#ofBar"), txt = body.querySelector("#ofTxt");
      prog.hidden = false; bar.max = urls.length; stop = false;
      let done = 0, saved = 0, failed = 0;
      const one = async u => {
        if (stop) return;
        try {
          if (await c.match(imgKey(u))) { saved++; return; }
          const res = await fetch(u, { mode: "no-cors", referrerPolicy: "no-referrer" });
          if (res.type === "opaque" || res.ok) { await c.put(imgKey(u), res); saved++; } else failed++;
        } catch { failed++; }
        finally { done++; bar.value = done; txt.textContent = t("of_prog", done, urls.length); }
      };
      // 公式サイトに負担をかけないよう、同時に3枚ずつ
      for (let i = 0; i < urls.length && !stop; i += 3) await Promise.all(urls.slice(i, i + 3).map(one));
      txt.textContent = stop ? t("of_stopped", saved) : t("of_done", saved, failed);
      try { navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage({ type: "trim" }); } catch {}
    });
    body.querySelector("#ofStop").addEventListener("click", () => { stop = true; });
    body.querySelector("#ofClear").addEventListener("click", async () => {
      if (!confirm(t("of_clearConfirm"))) return;
      try { await caches.delete(IMG); } catch {}
      app.toast(t("of_cleared")); openOfflineDialog(app);
    });
    body.querySelector("#ofPersist").addEventListener("click", async () => {
      let ok = false; try { ok = await navigator.storage.persist(); } catch {}
      app.toast(t(ok ? "of_persistOk" : "of_persistNg"), 5000);
    });
  });
}
