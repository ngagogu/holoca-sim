// ホーム：はじめに開く画面。対戦・デッキ作製・カードリスト・開封・確率から選ぶ
// デザイン：白い紙に大きな文字。色はエールの6色だけ（各メニューに1色）
import { t } from "./i18n.js";
import { esc } from "./data.js";
import { savedDecks, count, validateDeck } from "./deck.js";

// [タブ, エールの色, 説明のキー]
export const MENU = [
  ["play", "red", "home_play"],
  ["deck", "blue", "home_deck"],
  ["cards", "green", "home_cards"],
  ["pack", "yellow", "home_pack"],
  ["prob", "purple", "home_prob"],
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
    const ok = !!(db && d.oshi && validateDeck(db, d).length === 0);
    const nCards = db ? db.cards.length : 0;
    const deckLine = o
      ? `<span class="hm-cur">${esc(t("home_curDeck"))}：<b>${esc(d.name || o.name)}</b>（${esc(t("oshiSlot"))} ${esc(o.name)}・${count(d.main)}/50・${esc(t("cheer"))}${count(d.cheer)}/20）</span>`
      : `<span class="hm-cur">${esc(t("home_noDeck"))}</span>`;
    const row = ([k, col, key]) => {
      const main = k === "play";
      const desc = k === "cards" && nCards ? t("home_cardsN", nCards) : t(key);
      return `<li class="hm-row${main ? " main" : ""}">
        <button type="button" class="hm-link" data-go="${k}"><i class="hm-dot cc-${col}" aria-hidden="true"></i><span class="hm-lbl">${esc(t("tab_" + k))}</span></button>
        <div class="hm-desc"><span>${esc(desc)}</span>${main ? deckLine + (ok
          ? `<button type="button" class="hm-cta" data-go="battle">${esc(t("home_quick"))}</button>`
          : `<button type="button" class="hm-cta ghost" data-go="deck">${esc(t("home_makeDeck"))}</button>`) : ""}
          ${k === "deck" && nSaved ? `<span class="hm-cur">${esc(t("home_saved", nSaved))}</span>` : ""}</div>
      </li>`;
    };
    this.el.innerHTML = `<div class="hm-wrap">
      <h1 class="hm-title">${t("home_title")}</h1>
      <p class="hm-lead">${esc(t("home_sub"))}</p>
      <ul class="hm-list">${MENU.map(row).join("")}</ul>
    </div>`;
    this.el.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.go;
      app._askDeckStart = k === "deck";
      app.goto(k);
      app._askDeckStart = false;
    }));
  }
}
