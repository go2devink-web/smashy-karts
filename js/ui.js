import { WEAPON_DEFS } from './kart.js';
import { formatTime, clamp } from './utils.js';

export class UI {
  constructor(game) {
    this.game = game;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      menu: $('menu'),
      pause: $('pause'),
      gameover: $('gameover'),
      loading: $('loading-screen'),
      play: $('play-btn'),
      name: $('player-name'),
      botSeg: $('bot-seg'),
      diffSeg: $('diff-seg'),
      healthFill: $('health-fill'),
      healthGhost: $('health-ghost'),
      healthText: $('health-text'),
      boostFill: $('boost-fill'),
      weaponIcon: $('weapon-icon'),
      weaponName: $('weapon-name'),
      weaponAmmo: $('weapon-ammo'),
      weaponCooldown: $('weapon-cooldown'),
      scoreboard: $('scoreboard-list'),
      killfeed: $('killfeed'),
      timer: $('timer'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      vignette: $('damage-vignette'),
      toast: $('center-toast'),
      countdown: $('countdown'),
      respawn: $('respawn-overlay'),
      respawnBy: $('respawn-by'),
      respawnCount: $('respawn-count'),
      minimap: $('minimap'),
      streak: $('streak-toast'),
      mute: $('hud-mute'),
      pauseBtn: $('hud-pause'),
      resume: $('resume-btn'),
      restart: $('restart-btn'),
      quit: $('quit-btn'),
      again: $('again-btn'),
      toMenu: $('menu-btn'),
      overTitle: $('over-title'),
      overSub: $('over-sub'),
      overStats: $('over-stats'),
      overBoard: $('over-board'),
      over: document.getElementById('gameover'),
    };
    this.mmCtx = this.el.minimap.getContext('2d');
    this.menuBots = Number(localStorage.getItem('smashy-bots')) || 5;
    this.menuDiff = localStorage.getItem('smashy-diff') || 'normal';
    this._ghostTimer = null;
    this._toastTimer = null;
    this._feedTimers = new Set();
    this._lastKf = [];

    this.el.name.value = localStorage.getItem('smashy-name') || 'Rookie';

    this.bind();
    this.syncSegments();
    this.setWeapon('blaster', Infinity);
    this.setHealth(100, 100);
    this.setBoost(1);
  }

  bind() {
    const { game } = this;

    this.el.botSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-bots]');
      if (!btn) return;
      this.menuBots = Number(btn.dataset.bots);
      localStorage.setItem('smashy-bots', String(this.menuBots));
      this.syncSegments();
      game.audio.sfx('ui');
    });

    this.el.diffSeg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-diff]');
      if (!btn) return;
      this.menuDiff = btn.dataset.diff;
      localStorage.setItem('smashy-diff', this.menuDiff);
      this.syncSegments();
      game.audio.sfx('ui');
    });

    const start = () => {
      const name = (this.el.name.value || 'Rookie').trim().slice(0, 12) || 'Rookie';
      localStorage.setItem('smashy-name', name);
      game.audio.init();
      game.audio.sfx('ui');
      game.startMatch({ name, bots: this.menuBots, difficulty: this.menuDiff });
    };
    this.el.play.addEventListener('click', start);
    this.el.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') start();
      e.stopPropagation();
    });

    this.el.resume.addEventListener('click', () => game.togglePause(false));
    this.el.restart.addEventListener('click', () => game.restartMatch());
    this.el.quit.addEventListener('click', () => game.quitToMenu());
    this.el.again.addEventListener('click', () => game.restartMatch());
    this.el.toMenu.addEventListener('click', () => game.quitToMenu());
    this.el.pauseBtn.addEventListener('click', () => game.togglePause());
    this.el.mute.addEventListener('click', () => this.toggleMute());

    const updateMute = () => {
      const muted = this.game.audio.isMuted();
      this.el.mute.textContent = muted ? '🔇' : '🔊';
    };
    this.updateMute = updateMute;
    updateMute();
  }

  toggleMute() {
    const next = !this.game.audio.isMuted();
    this.game.audio.setMuted(next);
    this.updateMute?.();
    if (!next) this.game.audio.sfx('ui');
  }

  syncSegments() {
    for (const b of this.el.botSeg.querySelectorAll('button')) {
      b.classList.toggle('active', Number(b.dataset.bots) === this.menuBots);
    }
    for (const b of this.el.diffSeg.querySelectorAll('button')) {
      b.classList.toggle('active', b.dataset.diff === this.menuDiff);
    }
  }

  hideLoading() {
    this.el.loading.classList.add('done');
  }

  showMenu() {
    this.el.menu.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.pause.classList.add('hidden');
    this.el.gameover.classList.add('hidden');
    this.el.respawn.classList.add('hidden');
  }

  showHUD() {
    this.el.menu.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.el.gameover.classList.add('hidden');
    this.el.pause.classList.add('hidden');
  }

  showPause(show) {
    this.el.pause.classList.toggle('hidden', !show);
  }

  /* ───────────── HUD ───────────── */
  setHealth(hp, max = 100) {
    const pct = clamp(hp / max, 0, 1);
    const shown = Math.max(0, Math.ceil(hp));
    if (this._lastHpPct === pct && this._lastHpText === shown) return;
    this._lastHpPct = pct;
    this._lastHpText = shown;
    this.el.healthFill.style.transform = `scaleX(${pct})`;
    this.el.healthFill.classList.toggle('low', pct <= 0.3);
    this.el.healthText.textContent = String(Math.max(0, Math.ceil(hp)));
    const old = this._ghost ?? pct;
    this.el.healthGhost.style.transform = `scaleX(${Math.max(old, pct)})`;
    if (this._ghostTimer) clearTimeout(this._ghostTimer);
    this._ghostTimer = setTimeout(() => {
      this.el.healthGhost.style.transform = `scaleX(${pct})`;
    }, 220);
    this._ghost = pct;
  }

  setBoost(pct) {
    this.el.boostFill.style.transform = `scaleX(${clamp(pct, 0, 1)})`;
    this.el.boostFill.classList.toggle('empty', pct <= 0.03);
  }

  setWeapon(type, ammo) {
    const def = WEAPON_DEFS[type] || WEAPON_DEFS.blaster;
    this.el.weaponIcon.textContent = def.icon;
    this.el.weaponName.textContent = def.name;
    this.el.weaponAmmo.textContent = Number.isFinite(ammo) ? `${ammo} LEFT` : 'UNLIMITED';
  }

  updateCooldown(ratio) {
    this.el.weaponCooldown.style.transform = `scaleX(${clamp(1 - ratio, 0, 1)})`;
  }

  setTimer(seconds) {
    const text = formatTime(seconds);
    if (text === this._lastTimerText) return;
    this._lastTimerText = text;
    this.el.timer.textContent = text;
    this.el.timer.classList.toggle('low', seconds <= 30);
  }

  updateScoreboard(karts) {
    const sorted = [...karts].sort((a, b) => b.score - a.score || a.deaths - b.deaths || a.name.localeCompare(b.name));
    const key = sorted.map((k) => `${k.name}:${k.score}:${k.deaths}`).join('|');
    if (key === this._sbKey) return;
    this._sbKey = key;
    let html = '';
    sorted.forEach((k, i) => {
      const color = '#' + k.color.toString(16).padStart(6, '0');
      html += `<div class="sb-row${k.isPlayer ? ' me' : ''}">`
        + `<span class="sb-rank">${i + 1}</span>`
        + `<span class="sb-dot" style="background:${color};color:${color}"></span>`
        + `<span class="sb-name">${escapeHtml(k.name)}</span>`
        + `<span class="sb-score">${k.score}</span>`
        + `</div>`;
    });
    this.el.scoreboard.innerHTML = html;
  }

  addKillfeed(killer, victim, killerColor, victimColor) {
    const row = document.createElement('div');
    row.className = 'kf-row';
    if (killer) {
      row.innerHTML = `<b style="color:${killerColor}">${escapeHtml(killer)}</b> <span class="kf-icon">💥</span> <span class="kf-victim" style="color:${victimColor}">${escapeHtml(victim)}</span>`;
    } else {
      row.innerHTML = `<b style="color:${victimColor}">${escapeHtml(victim)}</b> <span class="kf-icon">💥</span> <span class="kf-victim">the arena</span>`;
    }
    this.el.killfeed.prepend(row);
    while (this.el.killfeed.children.length > 4) this.el.killfeed.lastElementChild.remove();
    setTimeout(() => row.remove(), 5200);
  }

  toast(text, ms = 1500) {
    this.el.toast.innerHTML = text;
    this.el.toast.classList.add('show');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), ms);
  }

  countdown(text, color = '#fff') {
    const el = this.el.countdown;
    el.textContent = text;
    el.style.color = color;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  damageFlash(strength = 1) {
    this.el.vignette.style.transition = 'none';
    this.el.vignette.style.opacity = String(clamp(0.85 * strength, 0, 0.9));
    clearTimeout(this._vignetteTimer);
    this._vignetteTimer = setTimeout(() => {
      this.el.vignette.style.transition = 'opacity 0.45s ease';
      this.el.vignette.style.opacity = '0';
    }, 40);
  }

  hitmarker(kill = false) {
    const el = this.el.hitmarker;
    el.classList.remove('show', 'kill');
    void el.offsetWidth;
    el.classList.add('show');
    if (kill) el.classList.add('kill');
  }

  hitmarkerFlash(color) {
    const hex = typeof color === 'number' ? '#' + color.toString(16).padStart(6, '0') : color;
    this.el.crosshair.style.filter = `drop-shadow(0 0 6px ${hex})`;
    setTimeout(() => { this.el.crosshair.style.filter = ''; }, 240);
  }

  setCrosshairTarget(on) {
    this.el.crosshair.classList.toggle('target', on);
  }

  showRespawn(byName) {
    this.el.respawn.classList.remove('hidden');
    this.el.respawnBy.textContent = byName ? `SMASHED BY ${byName.toUpperCase()}` : 'YOU GOT SMASHED';
    this.el.respawnCount.textContent = '3';
  }

  updateRespawn(seconds) {
    this.el.respawnCount.textContent = String(Math.max(0, Math.ceil(seconds)));
  }

  hideRespawn() {
    this.el.respawn.classList.add('hidden');
  }

  streak(text) {
    if (!text) {
      this.el.streak.style.opacity = '0';
      return;
    }
    this.el.streak.textContent = text;
    this.el.streak.style.opacity = '1';
    clearTimeout(this._streakTimer);
    this._streakTimer = setTimeout(() => { this.el.streak.style.opacity = '0'; }, 2200);
  }

  showGameOver(player, karts, { winner, reason }) {
    const sorted = [...karts].sort((a, b) => b.score - a.score || a.deaths - b.deaths);
    const place = sorted.indexOf(player) + 1;

    if (winner === player) {
      this.el.overTitle.textContent = 'VICTORY!';
      this.el.overTitle.classList.remove('lose');
      this.el.overSub.textContent = 'You smashed the competition';
    } else if (place <= 3) {
      this.el.overTitle.textContent = 'SO CLOSE!';
      this.el.overTitle.classList.remove('lose');
      this.el.overSub.textContent = `${winner.name.toUpperCase()} WINS THE MATCH`;
    } else {
      this.el.overTitle.textContent = 'SMASHED!';
      this.el.overTitle.classList.add('lose');
      this.el.overSub.textContent = `${winner.name.toUpperCase()} WINS THE MATCH`;
    }

    this.el.overStats.innerHTML = `
      <div class="stat-box"><div class="stat-val">${player.score}</div><div class="stat-key">SMASHES</div></div>
      <div class="stat-box"><div class="stat-val">${player.deaths}</div><div class="stat-key">DEATHS</div></div>
      <div class="stat-box"><div class="stat-val">${Math.round(player.damageDealt)}</div><div class="stat-key">DAMAGE</div></div>
      <div class="stat-box"><div class="stat-val">#${place}</div><div class="stat-key">PLACE</div></div>`;

    let html = '';
    sorted.forEach((k, i) => {
      const color = '#' + k.color.toString(16).padStart(6, '0');
      html += `<div class="ob-row${k.isPlayer ? ' me' : ''}">`
        + `<span class="ob-rank">${i + 1}</span>`
        + `<span class="sb-dot" style="background:${color};color:${color}"></span>`
        + `<span class="ob-name">${escapeHtml(k.name)}</span>`
        + `<span class="ob-score">${k.score}</span></div>`;
    });
    this.el.overBoard.innerHTML = html;
    this.el.gameover.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
  }

  /* ───────────── MINIMAP ───────────── */
  drawMinimap(karts, player) {
    const ctx = this.mmCtx;
    const S = 180;
    ctx.clearRect(0, 0, S, S);
    const half = this.game.arenaHalf + 4;
    const scale = S / (half * 2);
    const toX = (x) => S / 2 + x * scale;
    const toY = (z) => S / 2 + z * scale;

    // arena
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(toX(-half + 4), toY(-half + 4), (half - 4) * 2 * scale, (half - 4) * 2 * scale);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(toX(-half + 4), toY(-half + 4), (half - 4) * 2 * scale, (half - 4) * 2 * scale);

    // center platform
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 19 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(155,92,255,0.25)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(180,140,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // pickups
    for (const p of this.game.pickups.pickups) {
      if (!p.active) continue;
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(toX(p.x) - 2, toY(p.z) - 2, 4, 4);
    }

    // karts
    for (const k of karts) {
      if (!k.alive) continue;
      const x = toX(k.pos.x);
      const y = toY(k.pos.z);
      const color = '#' + k.color.toString(16).padStart(6, '0');
      ctx.beginPath();
      ctx.arc(x, y, k === player ? 5 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (k === player) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        // facing tick
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.sin(k.yaw) * 11, y - Math.cos(k.yaw) * 11);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
