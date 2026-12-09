import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new',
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
  await sleep(1500);

  const result = await page.evaluate(async () => {
    const g = window.__game;
    const counters = {};
    for (const b of g.bots) {
      const n = b.kart.name;
      counters[n] = { updates: 0, fireTrue: 0, tryFire: 0, proj: 0, reactionMin: 99, lastReaction: null };
      const origUpdate = b.update.bind(b);
      b.update = (dt) => {
        const r = origUpdate(dt);
        const c = counters[n];
        c.updates++;
        if (r.fire) c.fireTrue++;
        c.reactionMin = Math.min(c.reactionMin, b.reaction);
        c.lastReaction = b.reaction;
        return r;
      };
      const origFire = b.kart.tryFire.bind(b.kart);
      b.kart.tryFire = () => {
        counters[n].tryFire++;
        return origFire();
      };
    }
    const startProj = g.projectiles.list.length;
    await new Promise((r) => setTimeout(r, 4000));
    for (const b of g.bots) counters[b.kart.name].proj = g.projectiles.list.length - startProj;
    return {
      counters,
      debug: g.bots.map((b) => ({
        name: b.kart.name,
        reaction: b.reaction,
        retarget: b.retarget,
        target: b.target?.name,
        aimJitter: b.kart.aimJitter,
        profileReaction: b.profile.reaction,
        reverse: b.reverseTimer,
        dist: b.target ? +b.kart.pos.distanceTo(b.target.pos).toFixed(1) : null,
      })),
    };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close().catch(() => {});
}
