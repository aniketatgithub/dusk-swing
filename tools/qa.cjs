// Headless QA: iPhone portrait/landscape, title + autopilot gameplay +
// simulated touch, console errors, gameplay snapshot assertions.
const puppeteer = require('/home/hatch/workspace/.qa/shot/node_modules/puppeteer-core');
const CHROME = '/home/hatch/workspace/.qa/chrome-linux64/chrome';
const BASE = process.argv[2] || 'http://127.0.0.1:8123';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  const errors = [];
  const shots = [];
  async function page(w, h, mobile = true) {
    const p = await browser.newPage();
    await p.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
    p.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
    return p;
  }

  // Title (portrait)
  let p = await page(390, 844);
  await p.goto(`${BASE}/?seed=1337`, { waitUntil: 'networkidle0', timeout: 45000 });
  await sleep(3500);
  await p.screenshot({ path: 'screenshots/v4-title.png' }); shots.push('v4-title');

  // Simulated touch play: tap Play, hold/release rhythm with drag steer.
  await p.tap('#play');
  await sleep(600);
  const cdp = await p.createCDPSession();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
  });
  for (let i = 0; i < 6; i++) {
    await touch('touchStart', 195, 500);
    await sleep(650);
    await touch('touchMove', 195 + (i % 2 ? 60 : -60), 500);
    await sleep(650);
    await touch('touchEnd', 195, 500);
    await sleep(550);
  }
  const touchSnap = await p.evaluate(() => window.__game.snapshot());
  await p.screenshot({ path: 'screenshots/v4-touch.png' }); shots.push('v4-touch');
  await p.close();

  // Autopilot gameplay portrait + landscape (deterministic seed)
  p = await page(390, 844);
  await p.goto(`${BASE}/?seed=1337&auto=1`, { waitUntil: 'networkidle0', timeout: 45000 });
  await sleep(6000);
  await p.screenshot({ path: 'screenshots/v4-portrait.png' }); shots.push('v4-portrait');
  const snap1 = await p.evaluate(() => window.__game.snapshot());
  await sleep(12000);
  const snap2 = await p.evaluate(() => window.__game.snapshot());
  await p.screenshot({ path: 'screenshots/v4-swing.png' }); shots.push('v4-swing');
  await p.close();

  p = await page(844, 390);
  await p.goto(`${BASE}/?seed=42&auto=1`, { waitUntil: 'networkidle0', timeout: 45000 });
  await sleep(7000);
  await p.screenshot({ path: 'screenshots/v4-landscape.png' }); shots.push('v4-landscape');
  const snap3 = await p.evaluate(() => window.__game.snapshot());
  await p.close();
  await browser.close();

  console.log(JSON.stringify({ errors, shots, touchSnap, snap1, snap2, snap3 }, null, 1));
  const ok = errors.length === 0
    && touchSnap.distance > 60
    && snap2.distance > snap1.distance + 80
    && snap2.swings > 2 && snap3.distance > 60;
  console.log(ok ? 'QA PASS' : 'QA FAIL');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('QA ERROR', e.message); process.exit(2); });
