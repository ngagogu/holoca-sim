// ホーム：はじめに開く画面。対戦・デッキ作製・カードリスト・開封・確率から選ぶ
import { t } from "./i18n.js";
import { esc, cardImgHTML } from "./data.js";
import { savedDecks, count, validateDeck } from "./deck.js";

export const MENU = [
  ["play", "⚔️", "home_play"],
  ["deck", "🃏", "home_deck"],
  ["cards", "📖", "home_cards"],
  ["pack", "🎁", "home_pack"],
  ["prob", "📊", "home_prob"],
];

export class HomeView {
  constructor(el, app) { this.el = el; this.app = app; }
  onDB() { this.render(); }
  onLang() { this.render(); }
  onDeck() { if (!this.el.hidden) this.render(); }
  show() { this.render(); }
  render() {
    const app = this.app, db = app.db, d = app.deck;
    const o = db && d.oshi && db.get(d.oshi);
    const nSaved = savedDecks().filter(x => (x.edition || "ja") === app.edition).length;
    const ok = db && d.oshi && validateDeck(db, d).length === 0;
    const tile = ([k, ic, key]) => `<button type="button" class="hm-tile hm-${k}" data-go="${k}">
        <span class="hm-ic">${ic}</span>
        <span class="hm-tx"><b>${esc(t("tab_" + k))}</b><small>${esc(t(key))}</small></span>
        <span class="hm-ar">›</span></button>`;
    this.el.innerHTML = `<div class="hm-wrap">
      <div class="hm-hero">
        <div class="hm-title">${esc(t("appTitle"))}</div>
        <div class="hm-sub">${esc(t("home_sub"))}</div>
      </div>
      <div class="hm-grid">${MENU.map(tile).join("")}</div>
      ${db ? `<div class="hm-deck">
        <span class="hm-oshi">${o ? cardImgHTML(db, o.no, { art: d.art }) : "🃏"}</span>
        <span class="hm-dtx"><small>${esc(t("home_curDeck"))}</small><b>${esc(d.name || (o ? o.name : t("home_noDeck")))}</b>
          <small>${o ? `${esc(t("oshiSlot"))}：${esc(o.name)}｜${count(d.main)}/50・${esc(t("cheer"))}${count(d.cheer)}/20` : esc(t("home_noDeckSub"))}${nSaved ? `｜📚 ${esc(t("home_saved", nSaved))}` : ""}</small></span>
        ${ok ? `<button type="button" class="hm-quick" data-go="battle">▶ ${esc(t("home_quick"))}</button>` : `<button type="button" class="hm-quick ghost" data-go="deck">${esc(t("home_makeDeck"))}</button>`}
      </div>` : ""}
    </div>`;
    this.el.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.go;
      app._askDeckStart = k === "deck";
      app.goto(k);
      app._askDeckStart = false;
    }));
  }
}
