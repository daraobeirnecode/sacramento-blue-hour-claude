import * as THREE from 'three';
import type { TreeMeta } from './data';
import type { TreeInfo, Trees } from './trees';

const LEAF = { deciduous: 'Deciduous, bare in December', evergreen: 'Evergreen, in leaf', unknown: 'Leaf habit unknown' } as const;
const el = (tag: string, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });

/** Tree legend and tree details for Explore mode. */
export function treePanel(trees: Trees, meta: TreeMeta, walls: THREE.Mesh, camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement) {
  const list = document.getElementById('tree-list')!;
  const number = (n: number) => n.toLocaleString('en-US');
  document.getElementById('tree-total')!.textContent = `${number(meta.count)} City trees`;
  for (const leaf of ['deciduous', 'evergreen', 'unknown'] as const) {
    const rows = meta.archetypes.map((a, i) => ({ a, i })).filter(({ a }) => a.leaf === leaf).sort((p, q) => q.a.count - p.a.count);
    const head = el('div', '', 'group');
    head.append(el('span', LEAF[leaf]), el('span', number(rows.reduce((s, { a }) => s + a.count, 0))));
    list.append(head);
    for (const { a, i } of rows) {
      const row = el('div', '', 'row');
      row.append(trees.portrait(i, 56), el('span', a.label), el('span', number(a.count)));
      list.append(row);
    }
  }

  const tip = document.getElementById('tree-info')!;
  const caster = new THREE.Raycaster();
  let pinned: TreeInfo | null = null;
  let hovered: TreeInfo | null = null;
  let active = false;
  let down: [number, number] | null = null;
  let last = 0;

  const find = (e: PointerEvent): TreeInfo | null => {
    const r = canvas.getBoundingClientRect();
    caster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const t = trees.pick(caster.ray, (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / r.height);
    if (!t) return null;
    caster.far = t.distance;
    const hidden = caster.intersectObject(walls, false).length > 0;
    caster.far = Infinity;
    return hidden ? null : t;
  };
  const show = () => {
    const t = pinned ?? hovered;
    tip.hidden = !active || !t;
    if (!t) return;
    tip.replaceChildren(
      el('b', t.common), el('i', t.botanical || 'Botanical name not recorded'),
      el('span', t.recorded ? `Trunk diameter ${t.dbh} (DBH)` : `DBH not recorded, drawn as ${t.dbh}`),
      el('span', `${t.archetype.label}. ${LEAF[t.archetype.leaf]}`));
  };
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || pinned || e.buttons || e.pointerType === 'touch' || e.timeStamp - last < 60) return;
    last = e.timeStamp;
    hovered = find(e);
    show();
  });
  canvas.addEventListener('pointerleave', () => { hovered = null; show(); });
  canvas.addEventListener('pointerup', (e) => {
    if (!active || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    pinned = find(e) ?? hovered; // the camera may still be gliding: keep what is on show
    hovered = null;
    show();
  });

  const v = new THREE.Vector3();
  return {
    setActive(on: boolean) { active = on; pinned = hovered = null; show(); },
    /** Keep the details beside their tree while the camera moves. */
    follow(width: number, height: number) {
      const t = pinned ?? hovered;
      if (!active || !t) return;
      v.copy(t.position).project(camera);
      const x = Math.min(width - tip.offsetWidth - 8, Math.max(8, (v.x * 0.5 + 0.5) * width + 12));
      const y = Math.min(height - tip.offsetHeight - 8, Math.max(8, (0.5 - v.y * 0.5) * height - tip.offsetHeight - 12));
      tip.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      tip.style.visibility = v.z < 1 ? 'visible' : 'hidden';
    },
  };
}
