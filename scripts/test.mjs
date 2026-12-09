import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const exe = fs.existsSync(EDGE) ? EDGE : 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const logs = [];
const errors = [];
let browser;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  browser = await puppeteer.launch({
    executablePath: exe,
    headless: 'new',
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--no-sandbox',
      '--window-size=1200,760',
      '--mute-audio',
    ],
    defaultViewport: { width: 1200, height: 760 },
  });

  const page = await browser.newPage();
  page.on('console', (m) => logs.push({ type: m.type(), text: m.text() }));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`REQFAIL ${r.url()} ${r.failure()?.errorText}`));

  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await sleep(800);

  const boot = await page.evaluate(() => {
    const g = window.__game;
    return {
      hasGame: !!g, state: g.state, karts: g.karts.length, bots: g.bots.length,
      player: g.player?.name ?? null,
      canvas: !!document.querySelector('#game-root canvas'),
      loadingDone: document.getElementById('loading-screen').classList.contains('done'),
      arenaGround: g.arena.ground.length,
      spawns: g.arena.spawnPoints.length,
      pickups: g.pickups.pickups.length,
      render: g.renderer.info.render,
      audio: g.audio.ctx?.state ?? 'none',
    };
  });
  await page.screenshot({ path: 'test/01-menu.png' });

  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });
  await sleep(500);

  const afterStart = await page.evaluate(() => {
    const g = window.__game;
    return {
      state: g.state, karts: g.karts.length, playerAlive: g.player.alive,
      pos: { x: +g.player.pos.x.toFixed(1), y: +g.player.pos.y.toFixed(1), z: +g.player.pos.z.toFixed(1) },
      health: g.player.health,
      hudVisible: !document.getElementById('hud').classList.contains('hidden'),
      scoreboardRows: document.querySelectorAll('.sb-row').length,
      timer: document.getElementById('timer').textContent,
      render: g.renderer.info.render,
      audio: g.audio.ctx?.state,
      engineRunning: !!g.audio.engine?.osc,
    };
  });
  await page.screenshot({ path: 'test/02-gameplay.png' });

  // drive, boost and shoot
  await page.keyboard.down('KeyW');
  await sleep(1200);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('Space');
  await sleep(1800);
  await page.keyboard.up('Space');
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await sleep(300);

  const driving = await page.evaluate(() => {
    const g = window.__game;
    return {
      state: g.state,
      pos: { x: +g.player.pos.x.toFixed(1), y: +g.player.pos.y.toFixed(1), z: +g.player.pos.z.toFixed(1) },
      speed: +g.player.vel.length().toFixed(1),
      boost: +g.player.boostMeter.toFixed(2),
      weapon: g.player.weapon,
      ammo: g.player.ammo,
      scores: g.karts.map((k) => `${k.name}:${k.score}`),
      projectiles: g.projectiles.list.length,
      matchTime: +g.matchTime.toFixed(1),
      hudHealth: document.getElementById('health-text').textContent,
      hudAmmo: document.getElementById('weapon-ammo').textContent,
    };
  });
  await page.screenshot({ path: 'test/03-driving.png' });

  // pickup test: teleport onto nearest crate
  const pickup = await page.evaluate(async () => {
    const g = window.__game;
    const p = g.pickups.pickups.find((x) => x.active);
    if (!p) return { ok: false };
    g.player.pos.x = p.x;
    g.player.pos.z = p.z;
    g.player.pos.y = g.getGroundHeight(p.x, p.z);
    await new Promise((r) => setTimeout(r, 700));
    return { ok: true, weapon: g.player.weapon, ammo: g.player.ammo, active: p.active };
  });

  // damage + death + respawn
  const death = await page.evaluate(async () => {
    const g = window.__game;
    const before = g.player.health;
    g.player.invuln = 0;
    g.player.takeDamage(25);
    const hurt = g.player.health;
    const killer = g.karts.find((k) => k !== g.player);
    g.player.takeDamage(999, killer);
    const overlay = !document.getElementById('respawn-overlay').classList.contains('hidden');
    await new Promise((r) => setTimeout(r, 6500));
    return { before, hurt, overlay, aliveAgain: g.player.alive, respawnHealth: g.player.health, killerScore: killer.score };
  });

  // let the bots battle for a while
  await sleep(6000);
  const later = await page.evaluate(() => {
    const g = window.__game;
    return {
      state: g.state,
      scores: g.karts.map((k) => `${k.name}:${k.score}`),
      totalScore: g.karts.reduce((a, k) => a + k.score, 0),
      alive: g.karts.filter((k) => k.alive).length,
      projectiles: g.projectiles.list.length,
      killfeedRows: document.querySelectorAll('.kf-row').length,
      matchTime: +g.matchTime.toFixed(1),
      hudUpdates: document.querySelectorAll('.sb-row').length,
    };
  });
  await page.screenshot({ path: 'test/04-fight.png' });

  // pause test
  await page.keyboard.press('Escape');
  await sleep(500);
  const paused = await page.evaluate(() => ({
    state: window.__game.state,
    visible: !document.getElementById('pause').classList.contains('hidden'),
  }));
  await page.screenshot({ path: 'test/05-pause.png' });
  await page.keyboard.press('Escape');
  await sleep(400);

  // force match end
  const over = await page.evaluate(async () => {
    const g = window.__game;
    g.player.score = 20;
    g.pendingEnd = 0.2;
    g.pendingReason = 'score';
    await new Promise((r) => setTimeout(r, 1200));
    return {
      state: g.state,
      overlay: !document.getElementById('gameover').classList.contains('hidden'),
      title: document.getElementById('over-title').textContent,
      boardRows: document.querySelectorAll('.ob-row').length,
      stats: document.getElementById('over-stats').textContent.replace(/\s+/g, ' ').trim(),
    };
  });
  await page.screenshot({ path: 'test/06-gameover.png' });

  // restart from game over
  await page.click('#again-btn');
  await sleep(1200);
  const restarted = await page.evaluate(() => ({
    state: window.__game.state,
    karts: window.__game.karts.length,
    playerScore: window.__game.player.score,
    timer: document.getElementById('timer').textContent,
  }));

  console.log(JSON.stringify({
    boot, afterStart, driving, pickup, death, later, paused, over, restarted,
    errors,
    consoleErrors: logs.filter((l) => l.type === 'error'),
    consoleWarnings: logs.filter((l) => l.type === 'warning' || l.type === 'warn').slice(0, 8),
  }, null, 2));
} finally {
  if (browser) await browser.close().catch(() => {});
}
