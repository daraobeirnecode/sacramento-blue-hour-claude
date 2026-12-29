// City of Sacramento "City Maintained Trees" -> public/data/trees.json + trees.bin.
// Node only, no packages: `npm run data` runs it after the Python pipeline, and `npm run build` runs it with
// --if-missing, because the tree files are not in Git and a fresh clone (or Vercel) has to make them.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

const LAYER = 'https://services5.arcgis.com/54falWtcpty3V47Z/arcgis/rest/services/City_Maintained_Trees/FeatureServer/0';
const RAW = 'data/raw/trees', OUT = 'public/data', PAGE = 2000;
const FIELDS = ['ASSET_ID', 'GISOBJID', 'SPECIES', 'BOTANICAL', 'CULTIVAR', 'DBH', 'STEMS', 'PLANTTYPE', 'GROWSPACE', 'LANDUSE', 'CONDUCTOR', 'HDSCAPE'];
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const pct = (n, d) => Math.round((10000 * n) / d) / 100;
const die = (m) => { console.error(m); process.exit(1); };

if (process.argv.includes('--if-missing') && existsSync(`${OUT}/trees.json`) && existsSync(`${OUT}/trees.bin`)) process.exit(0);

const { study_area_wgs84: AOI, origin_utm: ORIGIN } = read(`${OUT}/stats.json`);
// Same box as CONTEXT in config.py: the extent rivers and main roads are drawn for. Past it there is only fogged ground.
const EXTENT = [-121.600, 38.500, -121.380, 38.660];
const MAP = read('pipeline/species_archetypes.json');

async function call(path, params) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(LAYER + path, { method: 'POST', body: new URLSearchParams({ f: 'json', ...params }), signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (d.error) throw new Error(JSON.stringify(d.error));
      return d;
    } catch (e) {
      if (k === 4) throw e;
      console.log(`  retry after: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 2000 * (k + 1)));
    }
  }
}
const within = (b) => ({ where: '1=1', geometry: b.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects' });

async function download() {
  const layer = await call('', {});
  const names = new Set(layer.fields.map((f) => f.name));
  const missing = FIELDS.filter((f) => !names.has(f));
  if (missing.length) throw new Error(`the City layer no longer has: ${missing.join(', ')}`);
  const [{ count }, { count: aoi }] = await Promise.all([EXTENT, AOI].map((b) => call('/query', { ...within(b), returnCountOnly: 'true' })));
  const tmp = `${RAW}.part`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const offsets = Array.from({ length: Math.ceil(count / PAGE) }, (_, i) => i * PAGE);
  const files = offsets.map((o) => `page-${String(o).padStart(6, '0')}.json`);
  let next = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < offsets.length) {
      const i = next++;
      const d = await call('/query', { ...within(EXTENT), outFields: FIELDS.join(','), outSR: '32610', orderByFields: 'ASSET_ID',
        resultOffset: String(offsets[i]), resultRecordCount: String(PAGE), returnGeometry: 'true' });
      writeFileSync(`${tmp}/${files[i]}`, JSON.stringify(d));
    }
  }));
  // Written last, so an interrupted download is never mistaken for a full one.
  writeFileSync(`${tmp}/manifest.json`, JSON.stringify({
    fetched: new Date().toISOString(), layerEdited: new Date(layer.editingInfo.dataLastEditDate).toISOString(), extent: EXTENT, count, aoi, files,
  }));
  rmSync(RAW, { recursive: true, force: true });
  renameSync(tmp, RAW);
}

// ---------------------------------------------------------------- names

/** "maple, trident" and "TRIDENT MAPLE" share a key. Idea from Dara's sac-city-of-trees. */
const nameKey = (s) => s.toLowerCase().replace(/\b(tree|spp|species)\b/g, ' ').split(/[^a-z]+/).filter(Boolean).sort().join(' ');
const clean = (s) => (s ?? '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function commonName(s) {
  let c = clean(s);
  if (c === c.toUpperCase()) c = c.toLowerCase();
  const [a, b] = c.split(/,\s*/, 2);
  if (b) c = /^spp/.test(b) ? `${a} (species not recorded)` : `${b} ${a}`;
  return sentence(c.replace(/ spp\.?$/, ' (species not recorded)'));
}
const isBotanical = (r) => /[a-z]/.test(clean(r.BOTANICAL)) && clean(r.BOTANICAL) !== clean(r.SPECIES);

function mapper(records) {
  // Some records repeat the common name in BOTANICAL. Learn the botanical name from the well-formed ones.
  const votes = new Map();
  for (const r of records.filter(isBotanical)) {
    const k = nameKey(clean(r.SPECIES)), v = votes.get(k) ?? votes.set(k, new Map()).get(k);
    const b = clean(r.BOTANICAL);
    v.set(b, (v.get(b) ?? 0) + 1);
  }
  const rules = Object.entries(MAP.rules).sort((a, b) => b[0].length - a[0].length);
  const cache = new Map();
  return (r) => {
    const id = `${r.BOTANICAL}|${r.SPECIES}`;
    if (cache.has(id)) return cache.get(id);
    const common = clean(r.SPECIES);
    let botanical = clean(r.BOTANICAL), how = 'botanical';
    if (!isBotanical(r)) {
      const v = votes.get(nameKey(common));
      const word = MAP.common_name_words.find(([w]) => common.toLowerCase().includes(w));
      botanical = v ? [...v].sort((a, b) => b[1] - a[1])[0][0] : word ? word[1] : '';
      how = v ? 'matched common name' : word ? 'word in common name' : 'none';
    }
    botanical = sentence(MAP.botanical_typos[botanical.toLowerCase()] ?? botanical);
    if (/^\w+$/.test(botanical)) botanical += ' spp';
    const low = botanical.toLowerCase();
    const rule = rules.find(([k]) => low.startsWith(k) && !/[a-z]/.test(low[k.length] ?? ''))?.[1];
    const out = { common: common ? commonName(common) : 'Not recorded', botanical, to: rule?.to ?? 'generic', h: rule?.h ?? 1, w: rule?.w ?? 1, how };
    cache.set(id, out);
    return out;
  };
}

const MID = MAP.dbh_inches.classes.map((c) => c[1]);
const UPPER = [3.5, 6.5, 12.5, 18.5, 24.5, 36.5, 48.5, Infinity];
/** Index of the DBH class, or -1. Accepts "7 to 12", "7 - 12", "49+" and plain numbers. */
function dbhClass(s) {
  const n = (s ?? '').match(/\d+(\.\d+)?/g)?.map(Number);
  if (!n) return -1;
  const mid = n.length > 1 ? (n[0] + n[1]) / 2 : n[0];
  return mid > 0 ? UPPER.findIndex((u) => mid < u) : -1;
}

// ---------------------------------------------------------------- run

if (process.argv.includes('--refresh') || !existsSync(`${RAW}/manifest.json`)) {
  console.log('Downloading City Maintained Trees');
  await download().catch((e) => die(`City tree download failed: ${e.message}`));
} else console.log('City Maintained Trees: cached');

const man = read(`${RAW}/manifest.json`);
const features = man.files.flatMap((f) => read(`${RAW}/${f}`).features);
const assets = new Set(features.map((f) => f.attributes.ASSET_ID));
if (features.length !== man.count) die(`City trees: downloaded ${features.length}, service counted ${man.count}`);

const excluded = { 'vacant site': 0, 'unplantable site': 0, stump: 0, 'dead tree': 0, 'no geometry': 0, 'repeated ASSET_ID': 0, 'repeated GISOBJID': 0 };
const seenAsset = new Set(), seenGis = new Set(), kept = [];
for (const { attributes: a, geometry: g } of features) {
  const text = `${a.SPECIES} ${a.BOTANICAL} ${a.PLANTTYPE}`.toLowerCase();
  const site = Object.entries(MAP.not_a_tree).find(([w]) => text.includes(w))?.[1];
  const why = site ?? (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y) ? 'no geometry' : seenAsset.has(a.ASSET_ID) ? 'repeated ASSET_ID'
    : a.GISOBJID != null && seenGis.has(a.GISOBJID) ? 'repeated GISOBJID' : null);
  if (why) { excluded[why]++; continue; }
  seenAsset.add(a.ASSET_ID);
  seenGis.add(a.GISOBJID);
  kept.push({ a, x: g.x - ORIGIN[0], y: g.y - ORIGIN[1] });
}
const dropped = Object.values(excluded).reduce((s, n) => s + n, 0);
if (kept.length + dropped !== features.length) die('City trees: kept and excluded do not add up');

const mapTree = mapper(kept.map((t) => t.a));
const keys = Object.keys(MAP.archetypes);
for (const t of kept) { t.sp = mapTree(t.a); t.dbh = dbhClass(t.a.DBH); t.recorded = t.dbh >= 0; }
const usual = Object.fromEntries(keys.map((k) => {
  const v = kept.filter((t) => t.sp.to === k && t.recorded).map((t) => t.dbh).sort((a, b) => a - b);
  return [k, v[v.length >> 1] ?? 2];
}));
for (const t of kept) if (!t.recorded) t.dbh = usual[t.sp.to];

// A few riverbank points fall inside the simplified water outline; those stand at water level, not in mid-air.
const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
};
const water = read(`${OUT}/base.json`).water.map((rings) => {
  const xs = rings[0].filter((_, i) => i % 2 === 0), ys = rings[0].filter((_, i) => i % 2);
  return { rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
});
for (const t of kept) {
  const x = t.x * 10, y = t.y * 10;
  t.wet = water.some(({ rings, box: b }) => x > b[0] && x < b[2] && y > b[1] && y < b[3] && rings.filter((r) => inRing(x, y, r)).length % 2 === 1);
}

const groups = new Map();
for (const t of kept) {
  const id = `${t.sp.common.toLowerCase()}|${t.sp.botanical}`;
  if (!groups.has(id)) groups.set(id, { ...t.sp, n: 0 });
  t.id = id;
  groups.get(id).n++;
}
const species = [...groups].sort((a, b) => b[1].n - a[1].n);
const index = new Map(species.map(([id], i) => [id, i]));
const tally = (list, f) => { const m = {}; for (const t of list) { const k = f(t); m[k] = (m[k] ?? 0) + 1; } return m; };
const topOf = (list, n) => Object.entries(tally(list, (t) => t.sp.botanical || t.sp.common)).sort((a, b) => b[1] - a[1]).slice(0, n)
  .map(([name, count]) => ({ name, common: species.find(([, s]) => (s.botanical || s.common) === name)[1].common, count, pct: pct(count, list.length) }));
const leaf = (t) => MAP.archetypes[t.sp.to].leaf;
const summary = (list) => {
  const by = tally(list, (t) => t.sp.to), l = tally(list, leaf);
  return {
    trees: list.length, by_archetype: Object.fromEntries(keys.map((k) => [k, by[k] ?? 0])),
    deciduous: l.deciduous ?? 0, evergreen: l.evergreen ?? 0, leaf_unknown: l.unknown ?? 0, deciduous_pct: pct(l.deciduous ?? 0, list.length),
    dbh_default: list.filter((t) => !t.recorded).length, dbh_default_pct: pct(list.filter((t) => !t.recorded).length, list.length),
    generic_pct: pct(by.generic ?? 0, list.length), top_species: topOf(list, 10),
  };
};
// Kept in scene metres; the study area is a lat/lon box, so test it in the projected frame it was built from.
const { AOI_RING } = (() => {
  const f = 1 / 298.257223563, n = f / (2 - f), r = Math.PI / 180, e = (2 * Math.sqrt(n)) / (1 + n);
  const A = (6378137 / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64), c = [n / 2 - (2 / 3) * n ** 2, (13 / 48) * n ** 2];
  const utm = (lon, lat) => {
    const s = Math.sin(lat * r), l = (lon + 123) * r, t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
    const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let E = eta, N = xi;
    c.forEach((k, i) => { const j = 2 * (i + 1); E += k * Math.cos(j * xi) * Math.sinh(j * eta); N += k * Math.sin(j * xi) * Math.cosh(j * eta); });
    return [500000 + 0.9996 * A * E - ORIGIN[0], 0.9996 * A * N - ORIGIN[1]];
  };
  const [w, s, e2, n2] = AOI;
  return { AOI_RING: [[w, s], [e2, s], [e2, n2], [w, n2]].flatMap(([x, y]) => utm(x, y)) };
})();
const inAoi = kept.filter((t) => inRing(t.x, t.y, AOI_RING));

const stats = {
  service_count: man.count, downloaded: features.length, unique_asset_ids: assets.size, study_area_service_count: man.aoi,
  excluded, excluded_total: dropped, at_water_level: kept.filter((t) => t.wet).length,
  names: tally(kept, (t) => t.sp.how), dbh_default_class: Object.fromEntries(keys.map((k) => [k, MAP.dbh_inches.classes[usual[k]][0]])),
  unmapped: topOf(kept.filter((t) => t.sp.to === 'generic'), 10), all: summary(kept), study_area: summary(inAoi),
};

// 12 bytes a tree: x, y in decimetres (int32), species (uint16), DBH class (uint8), flags (uint8: 1 = DBH recorded, 2 = water level).
const bin = Buffer.alloc(kept.length * 12);
kept.forEach((t, i) => {
  bin.writeInt32LE(Math.round(t.x * 10), i * 12);
  bin.writeInt32LE(Math.round(t.y * 10), i * 12 + 4);
  bin.writeUInt16LE(index.get(t.id), i * 12 + 8);
  bin.writeUInt8(t.dbh, i * 12 + 10);
  bin.writeUInt8((t.recorded ? 1 : 0) | (t.wet ? 2 : 0), i * 12 + 11);
});
writeFileSync(`${OUT}/trees.bin`, bin);
writeFileSync(`${OUT}/trees.json`, JSON.stringify({
  source: 'City of Sacramento, City Maintained Trees', layer: LAYER, fetched: man.fetched, layer_edited: man.layerEdited, extent_wgs84: EXTENT,
  count: kept.length, dbh: MAP.dbh_inches.classes, archetypes: keys.map((k) => ({ key: k, ...MAP.archetypes[k], count: stats.all.by_archetype[k] })),
  species: species.map(([, s]) => [s.common, s.botanical, keys.indexOf(s.to), s.h, s.w, s.n]), stats,
}));

const N = (n) => n.toLocaleString('en-US').padStart(8);
console.log(`\nCity trees (fetched ${man.fetched}, layer last edited ${man.layerEdited})`);
console.log(`  service count ${N(man.count)} | downloaded ${N(features.length)} | unique ASSET_ID ${N(assets.size)} | duplicate ASSET_ID ${features.length - assets.size}`);
for (const [k, n] of Object.entries(excluded)) console.log(`  excluded, ${k.padEnd(20)}${N(n)}`);
console.log(`  drawn ${N(kept.length)}  (${N(kept.length)} + ${dropped} excluded = ${features.length}); at water level: ${stats.at_water_level}`);
for (const [name, s] of [['whole extent', stats.all], ['study area', stats.study_area]]) {
  console.log(`\n  ${name}: ${s.trees} trees, ${s.deciduous_pct}% deciduous, ${s.generic_pct}% generic fallback, ${s.dbh_default_pct}% default DBH (${s.dbh_default})`);
  for (const k of keys) console.log(`    ${k.padEnd(18)}${N(s.by_archetype[k])}  ${pct(s.by_archetype[k], s.trees).toFixed(2)}%`);
  s.top_species.forEach((t, i) => console.log(`    ${String(i + 1).padStart(2)}. ${t.name} (${t.common}) ${t.count}`));
}
console.log('\n  names:', stats.names, '\n  default DBH class:', stats.dbh_default_class);
console.log('  unmapped:', stats.unmapped.map((t) => `${t.name} ${t.count}`).join(', '));
