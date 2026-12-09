import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: exe, headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--window-size=1000,640', '--mute-audio'],
  defaultViewport: { width: 1000, height: 640 },
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });
  await sleep(3000);

  const debug = await page.evaluate(() => {
    const g = window.__game;
    return g.bots.map((b) => {
      const k = b.kart;
      const t = b.target;
      const dx = t ? t.pos.x - k.pos.x : 0;
      const dz = t ? t.pos.z - k.pos.z : 0;
      const d = Math.hypot(dx, dz);
      const aim = Math.atan2(dx, dz);
      const ad = (a, b) => { let x = (a - b + Math.PI) % (Math.PI * 2); if (x < 0) x += Math.PI * 2; return x - Math.PI; };
      return {
        name: k.name,
        alive: k.alive,
        target: t?.name,
        dist: +d.toFixed(1),
        reaction: +b.reaction.toFixed(2),
        reverse: +b.reverseTimer.toFixed(2),
        stuck: +b.stuck.toFixed(2),
        inputFire: b.input.fire,
        inputThrottle: +b.input.throttle.toFixed(2),
        fireTimer: +k.fireTimer.toFixed(2),
        turretYaw: +k.turretWorldYaw.toFixed(2),
        aimErr: +Math.abs(ad(aim, k.turretWorldYaw)).toFixed(2),
        bodyErr: +Math.abs(ad(aim, k.yaw)).toFixed(2),
        range: b.profile.range,
        weapon: k.weapon,
        ammo: k.ammo,
        state: g.state,
        projBefore: g.projectiles.list.length,
      };
    });
  });
  console.log('DEBUG', JSON.stringify(debug, null, 2));

  const manual = await page.evaluate(() => {
    const g = window.__game;
    const b = g.bots[0];
    const k = b.kart;
    k.fireTimer = 0;
    k.aimTarget = b.target;
    k.tryFire();
    return { projectiles: g.projectiles.list.length, weapon: k.weapon, ammo: k.ammo, fireTimer: k.fireTimer };
  });
  console.log('MANUAL', JSON.stringify(manual));

  await sleep(1000);
  const after = await page.evaluate(() => {
    const g = window.__game;
    return {
      projectiles: g.projectiles.list.map((p) => ({ type: p.type, owner: p.owner?.name, pos: [ +p.pos.x.toFixed(1), +p.pos.y.toFixed(1), +p.pos.z.toFixed(1) ] })),
      damage: g.karts.map((k) => `${k.name}:${Math.round(k.damageDealt)}`),
      scores: g.karts.map((k) => `${k.name}:${k.score}`),
      inputs: g.bots.map((b) => ({ name: b.kart.name, fire: b.input.fire, tgt: b.target?.name, dist: b.target ? +b.kart.pos.distanceTo(b.target.pos).toFixed(1) : null })),
    };
  });
  console.log('AFTER', JSON.stringify(after, null, 2));
} finally {
  await browser.close().catch(() => {});
}
