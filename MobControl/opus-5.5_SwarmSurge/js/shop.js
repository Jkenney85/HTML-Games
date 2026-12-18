// Upgrades & Themes drawer: upgrade cards (level, stat preview, Brick cost)
// and theme cards (preview swatch, unlock / equip). Purchases go through
// storage.js; the game is told via callbacks so it can apply changes live.

import { UPGRADES, UPGRADE_ORDER, THEMES, THEME_ORDER, upgradeCost } from './config.js';
import { storage } from './storage.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);

const ICONS = {
  cannon: '<path d="M8 21h8l-1-6H9z"/><rect x="9.5" y="3" width="5" height="12" rx="2"/><rect x="8.5" y="2" width="7" height="3" rx="1.2"/>',
  mob: '<rect x="4" y="6" width="7" height="11" rx="3.5"/><rect x="13" y="6" width="7" height="11" rx="3.5"/><path d="M13 6.5h7v3h-7z" fill="#c9d2de"/><path d="M6 19v2M9 19v2M15 19v2M18 19v2" stroke-width="2" stroke-linecap="round"/>',
  champion: '<path d="M3 18h18l-1.5-10-4.5 4-3-7-3 7-4.5-4z"/>',
  rocket: '<path d="M12 2c3 2 4.5 5.5 4.5 9.5V16h-9v-4.5C7.5 7.5 9 4 12 2z"/><path d="M7.5 13 4 17v3l3.5-2M16.5 13l3.5 4v3l-3.5-2"/>',
};

export const BRICK_SVG = '<svg class="brick-ico" viewBox="0 0 20 14" aria-hidden="true"><rect x="0.5" y="0.5" width="19" height="13" rx="2.5" fill="#f08a2c" stroke="#9c4a10"/><path d="M1 7h18M10 1v6M5 7v6M15 7v6" stroke="#9c4a10" stroke-width="1"/><rect x="2.5" y="2.2" width="5" height="1.6" fill="#ffd2a0"/></svg>';

function vibrate(ms) {
  // Browsers only allow vibration after the player has interacted with the page.
  const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
  try { if (active && navigator.vibrate) navigator.vibrate(ms); } catch { /* unsupported */ }
}

export class Shop {
  /**
   * @param {object} cb { onClose(), onUpgrade(id, level), onTheme(id) }
   */
  constructor(cb) {
    this.cb = cb;
    this.tab = 'upgrades';
    this.el = $('shop');
    $('shop-close').addEventListener('click', () => { audio.onUiTap(); this.close(); });
    for (const btn of this.el.querySelectorAll('[data-tab]')) {
      btn.addEventListener('click', () => { audio.onUiTap(); this.show(btn.dataset.tab); });
    }
    $('shop-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) this.act(btn.dataset.action, btn.dataset.id, btn);
    });
  }

  get isOpen() { return !this.el.classList.contains('hidden'); }

  open(tab = this.tab) {
    this.el.classList.remove('hidden');
    this.show(tab);
  }

  close() {
    this.el.classList.add('hidden');
    if (this.cb.onClose) this.cb.onClose();
  }

  show(tab) {
    this.tab = tab;
    for (const btn of this.el.querySelectorAll('[data-tab]')) {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    this.render();
    $('shop-list').scrollTop = 0;
  }

  render() {
    $('shop-bricks').textContent = storage.get('bricks').toLocaleString();
    $('shop-list').innerHTML = this.tab === 'themes' ? this.themeCards() : this.upgradeCards();
  }

  upgradeCards() {
    const bricks = storage.get('bricks');
    return UPGRADE_ORDER.map((id) => {
      const u = UPGRADES[id];
      const lvl = storage.level(id);
      const max = lvl >= u.maxLevel;
      const cost = upgradeCost(id, lvl);
      const can = !max && bricks >= cost;
      const pips = Array.from({ length: u.maxLevel }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `
        <article class="shop-card" data-card="${id}">
          <div class="shop-icon ${u.icon}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[u.icon]}</svg></div>
          <div class="shop-body">
            <h3>${u.name} <span class="lvl">Lv ${lvl}${max ? ' \u00b7 MAX' : `/${u.maxLevel}`}</span></h3>
            <div class="pips">${pips}</div>
            <p class="stat">${u.describe(lvl)}${max ? '' : ` <b>\u2192 ${u.describe(lvl + 1)}</b>`}</p>
          </div>
          <button class="buy" data-action="upgrade" data-id="${id}" ${max ? 'disabled' : ''} aria-disabled="${!can}"
            aria-label="${max ? 'Maxed' : `Upgrade for ${cost} bricks`}">
            ${max ? 'MAX' : `${BRICK_SVG}<span>${cost.toLocaleString()}</span>`}
          </button>
        </article>`;
    }).join('');
  }

  themeCards() {
    const bricks = storage.get('bricks');
    const active = storage.get('activeTheme');
    return THEME_ORDER.map((id) => {
      const t = THEMES[id];
      const p = t.palette;
      const owned = storage.ownsTheme(id);
      const isActive = id === active;
      const label = isActive ? 'Equipped' : owned ? 'Equip' : `${BRICK_SVG}<span>${t.cost.toLocaleString()}</span>`;
      const swatch = `
        <div class="swatch" style="background:linear-gradient(${p.bgTop},${p.bgBottom})">
          <div class="swatch-track" style="background:linear-gradient(${p.trackFar},${p.trackNear});border-color:${p.wallTop}">
            <span class="dot" style="background:${p.enemy};top:18%;left:44%"></span>
            <span class="gate" style="background:${p.gateMul}"></span>
            <span class="dot" style="background:${p.player};top:62%;left:36%"></span>
            <span class="dot" style="background:${p.player};top:70%;left:52%"></span>
          </div>
        </div>`;
      return `
        <article class="shop-card theme ${isActive ? 'active' : ''}" data-card="${id}">
          ${swatch}
          <div class="shop-body">
            <h3>${t.name} ${t.cost === 0 ? '<span class="lvl">Free</span>' : ''}</h3>
            <p class="stat">${t.blurb}</p>
          </div>
          <button class="buy ${owned ? 'equip' : ''}" data-action="theme" data-id="${id}" ${isActive ? 'disabled' : ''}
            aria-disabled="${!owned && bricks < t.cost}">${label}</button>
        </article>`;
    }).join('');
  }

  act(action, id, btn) {
    if (action === 'upgrade') {
      const lvl = storage.level(id);
      const cost = upgradeCost(id, lvl);
      if (lvl >= UPGRADES[id].maxLevel) return;
      if (!storage.spend(cost)) return this.deny(btn);
      storage.setLevel(id, lvl + 1);
      this.celebrate(id);
      if (this.cb.onUpgrade) this.cb.onUpgrade(id, lvl + 1);
    } else if (action === 'theme') {
      if (!storage.ownsTheme(id)) {
        if (!storage.spend(THEMES[id].cost)) return this.deny(btn);
        storage.unlockTheme(id);
        this.celebrate(id);
      } else {
        audio.onUiTap();
      }
      storage.setTheme(id);
      if (this.cb.onTheme) this.cb.onTheme(id);
      this.render();
    }
  }

  celebrate(id) {
    audio.onUpgradePurchase();
    vibrate(15);
    this.render();
    const card = $('shop-list').querySelector(`[data-card="${id}"]`);
    if (card) card.classList.add('bought');
    const b = $('shop-bricks').parentElement;
    b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  }

  deny(btn) {
    audio.onDenied();
    btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
  }
}
