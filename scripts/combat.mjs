import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const exe = fs.existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
  ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  : 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let browser;
try {
  browser = await puppeteer.launch({
    executablePath: exe, headless: 'new',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--window-size=1200,760', '--mute-audio'],
    defaultViewport: { width: 1200, height: 760 },
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });

  const samples = [];
  const t0 = Date.now();
  for (let i = 0; i < 6; i++) {
    await sleep(5000);
    samples.push(await page.evaluate(() => {
      const g = window.__game;
      return {
        t: +((Date.now() % 1000000) / 1000).toFixed(0),
        state: g.state,
        matchTime: +g.matchTime.toFixed(1),
        scores: g.karts.map((k) => `${k.name}:${k.score}`),
        damage: g.karts.map((k) => `${k.name}:${Math.round(k.damageDealt)}`),
        healths: g.karts.map((k) => Math.round(k.health)),
        weapons: g.karts.map((k) => k.weapon),
        alive: g.karts.filter((k) => k.alive).length,
        projectiles: g.projectiles.list.length,
        playerAlive: g.player.alive,
        engine: !!g.audio.engine,
      };
    }));
  }
  await page.screenshot({ path: 'test/07-combat.png' });

  // verify respawn works in real time
  const respawn = await page.evaluate(async () => {
    const g = window.__game;
    g.player.invuln = 0;
    g.player.takeDamage(999, g.karts[1]);
    const died = !g.player.alive;
    const start = performance.now();
    while (performance.now() - start < 6000) {
      await new Promise((r) => setTimeout(r, 200));
      if (g.player.alive) break;
    }
    return { died, aliveAgain: g.player.alive, health: g.player.health, ms: Math.round(performance.now() - start) };
  });

  console.log(JSON.stringify({ samples, respawn, errors, elapsed: Math.round((Date.now() - t0) / 1000) }, null, 2));
} finally {
  if (browser) await browser.close().catch(() => {});
}
