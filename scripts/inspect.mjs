import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--window-size=1200,760', '--mute-audio'],
  defaultViewport: { width: 1200, height: 760 },
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
  await page.goto('http://localhost:5173/?lowfx=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__game && window.__game.state === "menu"', { timeout: 30000 });
  await sleep(1200);
  const hits = await page.evaluate(() => {
    const g = window.__game;
    const THREE = g.camera.constructor;
    // Three module isn't global; use existing objects.
    const ray = g.raycaster;
    ray.far = 900; ray.camera = g.camera;
    const out = [];
    for (const [nx, ny] of [[0.7, 0.75], [0.85, 0.8], [0.6, 0.7], [-0.8, 0.75]]) {
      const origin = g.camera.position.clone();
      const dir = new g.camera.position.constructor(nx, ny, 0.5).unproject(g.camera).sub(origin).normalize();
      ray.set(origin, dir);
      const hs = ray.intersectObjects(g.scene.children, true).slice(0, 4).map((h) => ({
        name: h.object.name || h.object.type,
        parent: h.object.parent?.name || h.object.parent?.type,
        dist: +h.distance.toFixed(1),
        geo: h.object.geometry?.type,
      }));
      out.push({ nx, ny, hs });
    }
    return out;
  });
  console.log(JSON.stringify(hits, null, 2));
  await page.screenshot({ path: 'test/08-wedge.png' });

  await page.evaluate(() => { window.__game.clouds.visible = false; });
  await sleep(400);
  await page.screenshot({ path: 'test/09-noclouds.png' });

  const near = await page.evaluate(() => {
    const g = window.__game;
    const rows = [];
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.getWorldPosition(new o.position.constructor());
      const d = p.distanceTo(g.camera.position);
      if (d < 120 && p.y > 6) rows.push({ name: o.name || o.type, y: +p.y.toFixed(1), d: +d.toFixed(1), geo: o.geometry?.type });
    });
    return rows.slice(0, 40);
  });
  console.log('NEAR', JSON.stringify(near));
} finally {
  await browser.close().catch(() => {});
}
