// Quick look: node scripts/shots.mjs 0 5 10  ->  output/check/shot-*.png
import { mkdirSync } from 'node:fs';
import { open } from './browser.mjs';
mkdirSync('output/check', { recursive: true });
const times = process.argv.slice(2).map(Number);
const { pages: [page], errors, close } = await open();
console.log(await page.evaluate(() => window.film.gpu));
for (const t of times) {
  const s = await page.evaluate((x) => window.film.renderAt(x), t);
  await page.screenshot({ path: `output/check/shot-${String(t).padStart(5, '0')}.png` });
  console.log(t, s.vehicles, s.labels.map((l) => `${l.name} ${l.x.toFixed()},${l.y.toFixed()} ${l.opacity.toFixed(2)}`).join(' | '));
}
await close();
console.log('errors:', errors);
