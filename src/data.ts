export type Rings = number[][];
/** [bottom dm, top dm, dome, building index, rings in dm] */
export type Solid = [number, number, number, number, Rings];
export interface Base {
  water: Rings[];
  parks: Rings[];
  roads: [rank: number, width: number, points: number[]][];
  rails: [lightRail: number, points: number[]][];
  bridge: { deck: Rings[]; towers: { h: number; ring: number[] }[] };
  capitol: number;
}
export interface TransitMeta { start: number; step: number; samples: number; scale: number; rail: number[] }
export interface Landmark { name: string; x: number; y: number; top_m: number; lat: number; lon: number }
export interface Stats {
  buildings: { total: number };
  landmarks: Landmark[];
  transit: { service_date: string; weekday: string };
}

export interface Archetype { key: string; label: string; leaf: 'deciduous' | 'evergreen' | 'unknown'; hMax: number; hRate: number; wMax: number; wRate: number; count: number }
export interface TreeMeta {
  count: number;
  fetched: string;
  dbh: [label: string, inches: number][];
  archetypes: Archetype[];
  species: [common: string, botanical: string, archetype: number, height: number, width: number, count: number][];
}

const get = async (name: string) => {
  const r = await fetch(`${import.meta.env.BASE_URL}data/${name}`);
  if (!r.ok) throw new Error(`${name}: ${r.status}. Run "npm run data" first.`);
  return r;
};
const json = async <T>(name: string): Promise<T> => (await get(name)).json() as Promise<T>;

export async function loadData() {
  const [solids, base, stats, meta, track, treeMeta, trees] = await Promise.all([
    json<Solid[]>('buildings.json'), json<Base>('base.json'), json<Stats>('stats.json'),
    json<TransitMeta>('transit.json'), get('transit.bin').then((r) => r.arrayBuffer()),
    json<TreeMeta>('trees.json'), get('trees.bin').then((r) => r.arrayBuffer()),
  ]);
  return { solids, base, stats, meta, track: new Int16Array(track), treeMeta, trees: new DataView(trees) };
}
