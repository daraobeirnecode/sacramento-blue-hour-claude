import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildCity } from './city';
import { loadData } from './data';
import { treePanel } from './explore';
import { finish } from './shaders';
import { clockText, DURATION, placeCamera, serviceTime } from './timeline';
import { Transit } from './transit';
import { Trees } from './trees';

interface Film {
  duration: number;
  gpu: string;
  /** Draw the frame for time t, resolving once the browser has presented it. */
  renderAt(t: number): Promise<{ vehicles: number; trees: number; labels: { name: string; x: number; y: number; opacity: number }[] }>;
}
declare global { interface Window { film?: Film } }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const headless = new URLSearchParams(location.search).has('render');
if (headless) document.body.classList.add('render');

async function start() {
  const [data] = await Promise.all([
    loadData(),
    ...['500 20px Barlow', '600 20px Barlow', '500 20px "Barlow Condensed"', '600 20px "Barlow Condensed"'].map((f) => document.fonts.load(f)),
  ]);

  const stage = $('stage');
  const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('view'), powerPreference: 'high-performance', preserveDrawingBuffer: headless });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, 9 / 16, 5, 26000);
  const city = buildCity(data.solids, data.base);
  const transit = new Transit(data.meta, data.track);
  const trees = new Trees(data.treeMeta, data.trees, city.lamps);
  scene.add(city.group, transit.group, trees.group);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  const grade = new ShaderPass(finish);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.55, 0.62));
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  const date = new Date(`${data.stats.transit.service_date}T12:00:00Z`)
    .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  $('subtitle').textContent = `Blue hour, scheduled transit for ${date}`;

  const marks = data.stats.landmarks.map((l) => {
    const el = document.createElement('div');
    el.className = 'mark';
    el.append(Object.assign(document.createElement('b'), { textContent: l.name }), document.createElement('i'));
    $('labels').append(el);
    return { el, name: l.name, p: new THREE.Vector3(l.x, l.top_m + 3, -l.y) };
  });

  let width = 0;
  let height = 0;
  const resize = () => {
    width = stage.clientWidth;
    height = stage.clientHeight;
    renderer.setPixelRatio(headless ? 1 : Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const v = new THREE.Vector3();
  const drawLabels = () => marks.map(({ el, name, p }) => {
    v.copy(p).project(camera);
    const x = (v.x * 0.5 + 0.5) * width;
    const y = (0.5 - v.y * 0.5) * height;
    const film = !document.body.classList.contains('explore');
    // Fade near the frame edge, and before a label could reach the title or the credits.
    const pad = film ? 0.15 : 0.04;
    const inside = Math.min(x / width - pad, 1 - pad - x / width) / 0.06;
    const clear = film ? Math.min((y / height - 0.29) / 0.03, (0.86 - y / height) / 0.03) : 1;
    const opacity = v.z < 1 ? Math.min(1, Math.max(0, Math.min(inside, clear))) : 0;
    el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    el.style.opacity = opacity.toFixed(3);
    return { name, x, y, opacity };
  });

  const draw = (t: number) => {
    camera.updateMatrixWorld();
    city.update(t, (height * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))));
    transit.update(serviceTime(t), camera);
    trees.update(camera);
    grade.uniforms.uSeed.value = (Math.round(t * 30) * 7.13) % 100;
    composer.render();
    $('clock').textContent = clockText(t);
    return { vehicles: transit.visible, trees: trees.visible, labels: drawLabels() };
  };

  resize();
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  const presented = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

  if (headless) {
    window.film = {
      duration: DURATION, gpu,
      async renderAt(t) {
        placeCamera(camera, t);
        const state = draw(t);
        await presented();
        return state;
      },
    };
    return;
  }

  // Browser mode: play the film, or explore freely while the same clock keeps running.
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enabled: false, enableDamping: true, maxPolarAngle: Math.PI * 0.49, minDistance: 60, maxDistance: 5000 });
  const panel = treePanel(trees, data.treeMeta, city.walls, camera, renderer.domElement);
  let t = 0;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let explore = false;
  const scrub = $<HTMLInputElement>('scrub');
  const play = $('play');
  const mode = $('mode');
  const showPlay = () => { play.textContent = playing ? 'Pause' : 'Play'; };
  showPlay();
  play.onclick = () => { playing = !playing; showPlay(); };
  scrub.oninput = () => { t = Number(scrub.value); playing = false; showPlay(); };
  mode.onclick = () => {
    explore = !explore;
    if (explore) controls.target.copy(placeCamera(camera, t)).setY(0);
    controls.enabled = explore;
    document.body.classList.toggle('explore', explore);
    panel.setActive(explore);
    mode.textContent = explore ? 'Film' : 'Explore';
    resize();
  };
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); play.click(); }
  });
  new ResizeObserver(resize).observe(stage);
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    if (playing) t = (t + Math.min(0.1, (now - last) / 1000)) % DURATION;
    last = now;
    if (explore) controls.update(); else placeCamera(camera, t);
    draw(t);
    panel.follow(width, height);
    scrub.value = String(t);
    $('time').textContent = clockText(t).replace(' PST', '');
  });
}

start().catch((e: unknown) => {
  $('subtitle').textContent = 'The scene could not be loaded.';
  console.error(e);
});
