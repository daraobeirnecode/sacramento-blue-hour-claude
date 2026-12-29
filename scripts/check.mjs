// npm run check: film, interactive mode and landmark coordinates, tested at the same time on dist/.
import { mkdirSync, readFileSync } from 'node:fs';
import { open } from './browser.mjs';

mkdirSync('output/check', { recursive: true });
const failures = [];
const expect = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };

/** WGS84 -> UTM 10N, Kruger series written out here so it does not depend on pyproj. */
function utm10(lat, lon) {
  const f = 1 / 298.257223563, n = f / (2 - f), rad = Math.PI / 180;
  const A = (6378137 / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const a = [n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3, (13 / 48) * n ** 2 - (3 / 5) * n ** 3, (61 / 240) * n ** 3];
  const s = Math.sin(lat * rad), l = (lon + 123) * rad, e = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let E = eta, N = xi;
  a.forEach((k, i) => { const j = 2 * (i + 1); E += k * Math.cos(j * xi) * Math.sinh(j * eta); N += k * Math.sin(j * xi) * Math.cosh(j * eta); });
  return [500000 + 0.9996 * A * E, 0.9996 * A * N];
}

function data() {
  const s = JSON.parse(readFileSync('dist/data/stats.json', 'utf8'));
  for (const l of s.landmarks) {
    const [e, n] = utm10(l.lat, l.lon);
    const d = Math.hypot(e - s.origin_utm[0] - l.x, n - s.origin_utm[1] - l.y);
    expect(d < 0.25, `${l.name} scene position matches its WGS84 coordinates (${d.toFixed(2)} m)`);
  }
  const sum = Object.values(s.buildings.height_methods).reduce((a, m) => a + m.count, 0);
  expect(sum === s.buildings.total, `height methods add up to ${s.buildings.total} buildings`);
}

function cityTrees() {
  const m = JSON.parse(readFileSync('dist/data/trees.json', 'utf8')), s = m.stats;
  const sum = (o) => Object.values(o).reduce((a, n) => a + n, 0);
  expect(s.downloaded === s.service_count && s.unique_asset_ids === s.service_count, `all ${s.service_count} City records downloaded once`);
  expect(m.count + sum(s.excluded) === s.downloaded, `${m.count} trees drawn + ${s.excluded_total} excluded = ${s.downloaded}`);
  expect(sum(s.all.by_archetype) === m.count && m.species.reduce((a, x) => a + x[5], 0) === m.count, 'archetype and species counts add up');
  expect(readFileSync('dist/data/trees.bin').length === m.count * 12, 'trees.bin holds every tree');
  // The only OSM point features ever drawn would have to come through base.json, and it has no tree layer.
  expect(!Object.keys(JSON.parse(readFileSync('dist/data/base.json', 'utf8'))).some((k) => /tree/i.test(k)), 'no OSM tree layer in the scene');
}

async function film() {
  const { pages: [a, b], errors, close } = await open({ pages: 2 });
  console.log(`     GPU: ${await a.evaluate(() => window.film.gpu)}`);
  const seen = new Set();
  for (const t of [0, 5, 10, 15, 20]) {
    const s = await a.evaluate((x) => window.film.renderAt(x), t);
    s.labels.filter((l) => l.opacity > 0.9).forEach((l) => seen.add(l.name));
    const p = await a.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 108, height: 192 });
      const g = c.getContext('2d');
      g.drawImage(document.getElementById('view'), 0, 0, 108, 192);
      const d = g.getImageData(0, 0, 108, 192).data, v = [];
      for (let i = 0; i < d.length; i += 4) v.push((d[i] + d[i + 1] + d[i + 2]) / 3);
      const mean = v.reduce((x, y) => x + y) / v.length;
      return { mean, sd: Math.sqrt(v.reduce((x, y) => x + (y - mean) ** 2, 0) / v.length) };
    });
    expect(p.mean > 15 && p.sd > 15 && s.vehicles > 0 && s.trees > 0, `t=${t}: picture has content (mean ${p.mean.toFixed(0)}, sd ${p.sd.toFixed(0)}), ${s.vehicles} vehicles, ${s.trees} trees in view`);
  }
  // Compares the WebGL canvas. The GPU itself rounds one or two of the 6.2 million values differently by a single
  // level in about 1 frame in 50 (also with every tree hidden), so that much is allowed and nothing more.
  const shot = (p, t) => p.evaluate(async (x) => {
    await window.film.renderAt(x);
    const c = Object.assign(document.createElement('canvas'), { width: 1080, height: 1920 }), g = c.getContext('2d');
    g.drawImage(document.getElementById('view'), 0, 0);
    let s = ''; const d = g.getImageData(0, 0, 1080, 1920).data;
    for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
    return btoa(s);
  }, t);
  const [one, two] = (await Promise.all([shot(a, 7), shot(b, 13).then(() => shot(b, 7))])).map((x) => Buffer.from(x, 'base64'));
  let off = 0, step = 0;
  for (let i = 0; i < one.length; i++) if (one[i] !== two[i]) { off++; step = Math.max(step, Math.abs(one[i] - two[i])); }
  expect(one.length === two.length && one.length === 1080 * 1920 * 4 && off <= 6 && step <= 1,
    `the same t gives the same 3D picture in two different pages (${off} of ${one.length} values differ, largest step ${step})`);
  const box = await a.evaluate(() => ['#head h1', '#subtitle', '#clock', '#foot p:last-child'].map((q) => {
    const r = document.createRange(); r.selectNodeContents(document.querySelector(q)); const k = r.getBoundingClientRect(); return [k.left, k.right];
  }));
  expect(box.every(([l, r]) => l >= 30 && r <= 1050), 'overlay text sits inside the frame');
  console.log(`     labels fully visible at sampled times: ${[...seen].join(', ')}`);
  await close();
  expect(errors.length === 0, `film: no console or page errors ${errors.join(' | ')}`);
}

async function interactive() {
  const { pages: [p], errors, close } = await open({ query: '', viewport: { width: 1280, height: 800 } });
  await p.waitForFunction(() => document.querySelectorAll('.mark').length === 3 && Number(document.getElementById('scrub').value) > 0.3, null, { timeout: 60000 });
  await p.click('#play');
  const t = () => p.inputValue('#scrub');
  const t0 = await t(); await p.waitForTimeout(400);
  expect(t0 === await t(), 'pause holds the time');
  await p.locator('#scrub').fill('12');
  await p.waitForTimeout(200);
  expect((await p.textContent('#clock')) === '5:09 PM PST', 'scrubber sets the clock');
  await p.click('#mode');
  await p.waitForTimeout(300);
  const before = await p.locator('.mark').first().getAttribute('style');
  await p.mouse.move(640, 400); await p.mouse.down(); await p.mouse.move(800, 420, { steps: 6 }); await p.mouse.up();
  await p.waitForTimeout(500);
  expect(before !== await p.locator('.mark').first().getAttribute('style'), 'dragging orbits the camera');
  const legend = await p.locator('#trees .row').count();
  expect(legend === 10 && await p.locator('#trees').isVisible(), `tree legend lists ${legend} archetypes`);
  const info = p.locator('#tree-info');
  let found = null;
  for (let y = 700; y > 380 && !found; y -= 24) for (let x = 400; x < 1240 && !found; x += 22) {
    await p.mouse.move(x, y); await p.waitForTimeout(65);
    if (await info.isVisible()) found = [x, y];
  }
  expect(!!found, 'pointing at a tree shows its details');
  if (found) {
    await p.mouse.down(); await p.mouse.up();
    await p.mouse.move(640, 60); await p.waitForTimeout(150);
    const text = await info.innerText();
    expect(await info.isVisible() && /DBH/.test(text), `a click keeps them open: ${text.replace(/\n/g, ' / ')}`);
  }
  await p.screenshot({ path: 'output/check/explore.png' });
  const ms = await p.evaluate(() => new Promise((done) => {
    const at = []; const f = (n) => { at.push(n); if (at.length < 91) requestAnimationFrame(f); else done((at[90] - at[0]) / 90); }; requestAnimationFrame(f);
  }));
  console.log(`     explore: ${ms.toFixed(1)} ms per frame at 1280x800`);
  await p.click('#mode'); await p.click('#play'); await p.waitForTimeout(300);
  await p.screenshot({ path: 'output/check/film-browser.png' });
  await close();
  expect(errors.length === 0, `interactive: no console or page errors ${errors.join(' | ')}`);
}

data();
cityTrees();
await Promise.all([film(), interactive()]);
if (failures.length) { console.error(`${failures.length} check(s) failed`); process.exit(1); }
console.log('All checks passed');
