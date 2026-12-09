import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--window-size=1400,860', '--mute-audio'],
  defaultViewport: { width: 1400, height: 860 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });
  await page.goto('https://smashy-karts.smashy-karts.workers.dev/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 40000 });
  await page.screenshot({ path: 'test/13-live-menu.png' });
  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });
  await page.keyboard.down('KeyW');
  await sleep(1200);
  await page.keyboard.down('Space');
  await sleep(1600);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyW');
  await sleep(1500);
  const result = await page.evaluate(() => {
    const g = window.__game;
    return {
      url: location.href,
      state: g.state,
      karts: g.karts.length,
      playerAlive: g.player.alive,
      health: g.player.health,
      speed: +g.player.vel.length().toFixed(1),
      weapon: g.player.weapon,
      scores: g.karts.map((k) => `${k.name}:${k.score}`),
      timer: document.getElementById('timer').textContent,
      canvas: { w: g.renderer.domElement.width, h: g.renderer.domElement.height },
      audio: g.audio.ctx?.state,
    };
  });
  await page.screenshot({ path: 'test/14-live-game.png' });
  console.log(JSON.stringify({ result, errors }, null, 2));
} finally {
  await browser.close().catch(() => {});
}
