import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--window-size=1200,760', '--mute-audio'],
  defaultViewport: { width: 1200, height: 760 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });
  const cam = await page.evaluate(async () => {
    const g = window.__game;
    g.player.pos.set(49, g.getGroundHeight(49, 0), 0);
    g.player.yaw = -Math.PI / 2; // face inward so camera is pushed at the wall
    g.player.vel.set(0, 0, 0);
    await new Promise((r) => setTimeout(r, 900));
    return {
      cam: { x: +g.camera.position.x.toFixed(2), z: +g.camera.position.z.toFixed(2), y: +g.camera.position.y.toFixed(2) },
      limit: g.arenaHalf - 2,
      inside: Math.abs(g.camera.position.x) <= g.arenaHalf - 1.9 && Math.abs(g.camera.position.z) <= g.arenaHalf - 1.9,
    };
  });
  await page.screenshot({ path: 'test/12-wall.png' });
  console.log(JSON.stringify({ cam, errors }, null, 2));
} finally {
  await browser.close().catch(() => {});
}
