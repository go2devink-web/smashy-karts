import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await sleep(900);
  await page.screenshot({ path: 'test/10-mobile-menu.png' });
  await page.click('#play-btn');
  await page.waitForFunction('window.__game.state === "playing"', { timeout: 40000 });
  await sleep(600);
  // touch joystick drag + fire
  const joy = await page.$('#joy-base');
  const box = await joy.boundingBox();
  await page.touchscreen.touchStart(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.touchMove(box.x + box.width / 2, box.y + box.height / 2 - 40);
  await page.touchscreen.touchEnd();
  await sleep(1500);
  const state = await page.evaluate(() => {
    const g = window.__game;
    return {
      state: g.state,
      touchVisible: !document.getElementById('touch-controls').classList.contains('hidden'),
      speed: +g.player.vel.length().toFixed(1),
      hudWidth: document.getElementById('hud-bottom-left').getBoundingClientRect().width,
      weaponRight: document.getElementById('weapon-panel').getBoundingClientRect().right,
      viewport: window.innerWidth,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  await page.screenshot({ path: 'test/11-mobile-game.png' });
  console.log(JSON.stringify({ state, errors }, null, 2));
} finally {
  await browser.close().catch(() => {});
}
