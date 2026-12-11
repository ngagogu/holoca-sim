// バグ報告：GitHub の Issue 作成画面を、内容を埋めた状態で開く（GitHub アカウントが無い人は文をコピー）
import { t, lang } from "./i18n.js";
import { esc } from "./data.js";
import { encodeDeck } from "./deck.js";

/** サイトの URL からリポジトリを割り出す（ngagogu.github.io/holoca-sim → ngagogu/holoca-sim） */
export function repoOf(loc = location) {
  const m = loc.hostname.match(/^([^.]+)\.github\.io$/i);
  const first = loc.pathname.split("/").filter(Boolean)[0];
  if (m && first) return `${m[1]}/${first}`;
  return "ngagogu/holoca-sim";
}

function envText(app) {
  const v = app.views[app.tab];
  const g = v && v.g;
  const lines = [
    `- ${t("br_screen")}: ${t("tab" + app.tab[0].toUpperCase() + app.tab.slice(1))}`,
    `- ${t("edition")}: ${app.edition}｜UI: ${lang()}｜${t("dataAt")}: ${(app.db && app.db.generatedAt) || "-"}`,
    `- ${t("br_device")}: ${window.innerWidth}×${window.innerHeight} (dpr ${window.devicePixelRatio || 1})｜${navigator.userAgent}`,
  ];
  if (g) lines.push(`- ${t("br_game")}: ${t("turn", g.s.turn)}｜${g.s.step}｜${t("strict")}: ${g.s.strict ? "ON" : "OFF"}${g.s.solo ? "｜solo" : ""}`);
  return lines.join("\n");
}

function attachText(app) {
  const v = app.views[app.tab];
  const out = [];
  if (app.deck && (app.deck.oshi || Object.keys(app.deck.main || {}).length)) out.push(`${t("br_deckCode")}: ${encodeDeck(app.deck, app.edition)}`);
  if (v && v.g && v.fmtLog) {
    const log = v.g.s.log.slice(-25).map(e => v.fmtLog(e));
    out.push(`${t("log")}（${t("br_last")} ${log.length}）:\n` + log.map(x => "  " + x).join("\n"));
  }
  return out.join("\n\n");
}

export function openBugReport(app) {
  const repo = repoOf();
  app.modal(`<h3>🐞 ${esc(t("br_title"))}</h3>
    <p class="small muted">${esc(t("br_help"))}</p>
    <label class="blk-l">${esc(t("br_what"))}<textarea id="brWhat" rows="4" placeholder="${esc(t("br_whatPh"))}"></textarea></label>
    <label class="blk-l">${esc(t("br_steps"))}<textarea id="brSteps" rows="3" placeholder="${esc(t("br_stepsPh"))}"></textarea></label>
    <label class="chk"><input id="brAttach" type="checkbox" checked>${esc(t("br_attach"))}</label>
    <details class="small"><summary>${esc(t("br_preview"))}</summary><pre id="brEnv" class="brpre"></pre></details>
    <div class="row wrap"><button id="brGo">${esc(t("br_github"))}</button><button id="brCopy" class="small">${esc(t("br_copy"))}</button></div>
    <p class="small muted">${esc(t("br_note"))}</p>`, body => {
    const q = s => body.querySelector(s);
    const build = () => {
      const what = q("#brWhat").value.trim(), steps = q("#brSteps").value.trim();
      const parts = [`## ${t("br_what")}\n${what || "-"}`];
      if (steps) parts.push(`## ${t("br_steps")}\n${steps}`);
      parts.push(`## ${t("br_env")}\n${envText(app)}`);
      if (q("#brAttach").checked) { const a = attachText(app); if (a) parts.push(`## ${t("br_attachTitle")}\n\`\`\`\n${a}\n\`\`\``); }
      const title = "[bug] " + (what.split("\n")[0] || t("br_title")).slice(0, 60);
      return { title, body: parts.join("\n\n") };
    };
    const refresh = () => { q("#brEnv").textContent = build().body; };
    ["#brWhat", "#brSteps", "#brAttach"].forEach(s => q(s).addEventListener("input", refresh));
    q("#brAttach").addEventListener("change", refresh);
    refresh();
    q("#brGo").addEventListener("click", () => {
      const r = build();
      if (!q("#brWhat").value.trim()) { app.toast(t("br_need")); q("#brWhat").focus(); return; }
      let bodyText = r.body;
      if (bodyText.length > 6000) bodyText = bodyText.slice(0, 6000) + "\n…";   // URL が長すぎると開けないため
      const url = `https://github.com/${repo}/issues/new?labels=bug&title=${encodeURIComponent(r.title)}&body=${encodeURIComponent(bodyText)}`;
      window.open(url, "_blank", "noopener");
    });
    q("#brCopy").addEventListener("click", () => {
      const r = build(), text = r.title + "\n\n" + r.body;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => app.toast(t("copied")), () => { q("#brEnv").parentElement.open = true; });
    });
  });
}
