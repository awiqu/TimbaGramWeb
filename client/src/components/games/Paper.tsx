import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../../strings';
import { GameBar, Joystick, type Stick, rand, useBest } from './common';

/**
 * Paper.io in 3D on a round map: leave your land, draw a line and come back to take everything it
 * encloses. You move in any direction; your own line and the edge of the map never kill, the edge just
 * does not let you through. Crossing someone's line knocks them out; if someone crosses yours, you are out.
 */

const N = 64; // grid side, in cells
const C = N / 2; // the map centre
const R = 30; // map radius, in cells
const SPEED = 6.5; // cells per second
const TURN = 7; // radians per second
const STEP = 1 / 60;
const BOT_NAMES = ['Тимофей', 'Пупс', 'Барсик', 'Кекс', 'Зефирка', 'Бублик'];
const COLORS = ['#3390ec', '#ff5f6d', '#34c759', '#ff9f0a', '#af52de', '#00c7be', '#ff2d92'];

const idx = (x: number, y: number) => y * N + x;
const INSIDE = new Uint8Array(N * N);
let INSIDE_COUNT = 0;
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++)
    if ((x + 0.5 - C) ** 2 + (y + 0.5 - C) ** 2 <= R * R) {
      INSIDE[idx(x, y)] = 1;
      INSIDE_COUNT++;
    }

interface P {
  id: number;
  name: string;
  color: string;
  x: number; // position in cells, fractional
  y: number;
  angle: number;
  target: number | null; // the heading it turns to
  cell: number;
  alive: boolean;
  bot: boolean;
  trail: number[];
  respawnAt: number;
  // bot mind
  wander: number;
  goHome: boolean;
  thinkAt: number;
}

interface World {
  own: Int8Array;
  trail: Int8Array;
  players: P[];
  over: boolean;
  time: number;
  dirty: boolean; // land or lines changed since the last draw
}

function freeSpot(w: World): [number, number] {
  for (let k = 0; k < 300; k++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * (R - 6);
    const x = Math.floor(C + Math.cos(a) * r);
    const y = Math.floor(C + Math.sin(a) * r);
    let ok = true;
    for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 3; dx++) if (w.own[idx(x + dx, y + dy)] !== -1 || w.trail[idx(x + dx, y + dy)] !== -1) ok = false;
    if (ok) return [x, y];
  }
  return [C + rand(10) - 5, C + rand(10) - 5];
}

function spawnPlayer(w: World, p: P) {
  const [x, y] = freeSpot(w);
  Object.assign(p, { x: x + 0.5, y: y + 0.5, cell: idx(x, y), angle: Math.random() * Math.PI * 2, target: null, alive: true, trail: [], goHome: false, wander: 0 });
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 5) w.own[idx(x + dx, y + dy)] = p.id;
  w.dirty = true;
}

function kill(w: World, p: P) {
  p.alive = false;
  for (const c of p.trail) w.trail[c] = -1;
  p.trail = [];
  for (let i = 0; i < w.own.length; i++) if (w.own[i] === p.id) w.own[i] = -1;
  p.respawnAt = w.time + 3;
  w.dirty = true;
}

/** Turn the line into land and take everything the land now encloses. */
function capture(w: World, p: P) {
  for (const c of p.trail) {
    w.own[c] = p.id;
    w.trail[c] = -1;
  }
  p.trail = [];
  // flood from the grid border (always outside the round map) through everything that is not p's land
  const seen = new Uint8Array(N * N);
  const stack: number[] = [];
  for (let i = 0; i < N; i++)
    for (const c of [idx(i, 0), idx(i, N - 1), idx(0, i), idx(N - 1, i)])
      if (!seen[c]) {
        seen[c] = 1;
        stack.push(c);
      }
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % N;
    const y = (c - x) / N;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = idx(nx, ny);
      if (seen[n] || w.own[n] === p.id) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  for (let i = 0; i < N * N; i++) {
    if (seen[i] || !INSIDE[i] || w.own[i] === p.id) continue;
    // an enemy's line inside the new land knocks them out
    const tr = w.trail[i];
    if (tr !== -1 && tr !== p.id) {
      const victim = w.players[tr];
      if (victim?.alive) kill(w, victim);
    }
    w.own[i] = p.id;
  }
  w.dirty = true;
}

/** The player steps into cell `c`. */
function enter(w: World, p: P, c: number) {
  p.cell = c;
  const tr = w.trail[c];
  if (tr !== -1 && tr !== p.id) kill(w, w.players[tr]!); // someone else's line: they are out
  if (w.own[c] === p.id) {
    if (p.trail.length) capture(w, p);
  } else if (w.trail[c] !== p.id) {
    // crossing your own line is fine, it just stays as it is
    w.trail[c] = p.id;
    p.trail.push(c);
    w.dirty = true;
  }
}

const turnTo = (from: number, to: number, max: number) => {
  let d = to - from;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return from + Math.max(-max, Math.min(max, d));
};

function move(w: World, p: P) {
  if (p.target !== null) p.angle = turnTo(p.angle, p.target, TURN * STEP);
  let nx = p.x + Math.cos(p.angle) * SPEED * STEP;
  let ny = p.y + Math.sin(p.angle) * SPEED * STEP;
  // the edge does not kill, it just holds you on the map: you slide along it
  const d = Math.hypot(nx - C, ny - C);
  const lim = R - 0.6;
  if (d > lim) {
    nx = C + ((nx - C) / d) * lim;
    ny = C + ((ny - C) / d) * lim;
  }
  const ox = p.cell % N;
  const oy = (p.cell - ox) / N;
  p.x = nx;
  p.y = ny;
  const cx = Math.floor(nx);
  const cy = Math.floor(ny);
  if (cx === ox && cy === oy) return;
  // a diagonal step goes through a side cell too, so a line never has a diagonal gap
  if (cx !== ox && cy !== oy) {
    const side = INSIDE[idx(cx, oy)] ? idx(cx, oy) : idx(ox, cy);
    enter(w, p, side);
    if (!p.alive) return;
  }
  enter(w, p, idx(cx, cy));
}

function botThink(w: World, p: P) {
  const inside = w.own[p.cell] === p.id;
  if (inside) {
    if (p.goHome || !p.wander) p.wander = 10 + rand(18);
    p.goHome = false;
  } else if (p.trail.length >= p.wander) p.goHome = true;
  // an enemy close to the line: hurry home
  if (p.trail.length && w.players.some((o) => o.alive && o.id !== p.id && p.trail.some((c) => Math.abs((c % N) - o.x) + Math.abs(Math.floor(c / N) - o.y) < 5)))
    p.goHome = true;
  if (p.goHome) {
    let best = Infinity;
    let tx = p.x;
    let ty = p.y;
    for (let i = 0; i < N * N; i++) {
      if (w.own[i] !== p.id) continue;
      const d = (i % N) + 0.5 - p.x;
      const e = Math.floor(i / N) + 0.5 - p.y;
      const dd = d * d + e * e;
      if (dd < best) {
        best = dd;
        tx = (i % N) + 0.5;
        ty = Math.floor(i / N) + 0.5;
      }
    }
    p.target = Math.atan2(ty - p.y, tx - p.x);
  } else if (Math.hypot(p.x - C, p.y - C) > R - 4) {
    p.target = Math.atan2(C - p.y, C - p.x) + (Math.random() - 0.5) * 1.6;
  } else if (p.target === null || Math.random() < 0.12) {
    p.target = p.angle + (Math.random() - 0.5) * 2.4;
  }
}

function newWorld(): World {
  const w: World = { own: new Int8Array(N * N).fill(-1), trail: new Int8Array(N * N).fill(-1), players: [], over: false, time: 0, dirty: true };
  for (let i = 0; i < 6; i++) {
    const p: P = {
      id: i,
      name: i === 0 ? t.games.you : BOT_NAMES[i - 1]!,
      color: COLORS[i]!,
      x: 0,
      y: 0,
      angle: 0,
      target: null,
      cell: 0,
      alive: true,
      bot: i > 0,
      trail: [],
      respawnAt: 0,
      wander: 0,
      goHome: false,
      thinkAt: 0,
    };
    w.players.push(p);
    spawnPlayer(w, p);
  }
  return w;
}

function tick(w: World) {
  w.time += STEP;
  for (const p of w.players) {
    if (!p.alive) {
      if (p.bot && w.time >= p.respawnAt) spawnPlayer(w, p);
      continue;
    }
    if (p.bot && w.time >= p.thinkAt) {
      p.thinkAt = w.time + 0.15;
      botThink(w, p);
    }
    move(w, p);
  }
  // two heads bump: the one with the longer line loses
  const alive = w.players.filter((p) => p.alive);
  for (const a of alive)
    for (const b of alive)
      if (a.id < b.id && a.alive && b.alive && (a.trail.length || b.trail.length) && Math.hypot(a.x - b.x, a.y - b.y) < 0.8)
        kill(w, a.trail.length >= b.trail.length ? a : b);
}

const share = (w: World, id: number) => {
  let n = 0;
  for (let i = 0; i < w.own.length; i++) if (w.own[i] === id) n++;
  return (n / INSIDE_COUNT) * 100;
};

const lighten = (hex: string, a: number) => new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), a);

function nameSprite(name: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '700 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 7;
  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.strokeText(name, 128, 32);
  g.fillStyle = color;
  g.fillText(name, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set(4, 1, 1);
  s.position.y = 1.7;
  s.renderOrder = 10;
  return s;
}

/** Grid cell centre → world coordinates (grid y goes along world z, towards the camera). */
const wx = (x: number) => x - C;
const wz = (y: number) => y - C;

export default function PaperIo() {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<World>(newWorld());
  const stick = useRef<Stick>({ x: 0, y: 0 });
  const startedRef = useRef(false);
  const [pct, setPct] = useState(0);
  const [over, setOver] = useState(false);
  const [started, setStarted] = useState(false);
  const [board, setBoard] = useState<{ name: string; color: string; pct: number }[]>([]);
  const [best, submit] = useBest('paper');
  const submitRef = useRef(submit);
  submitRef.current = submit;

  const start = () => {
    if (startedRef.current) return;
    startedRef.current = true;
    setStarted(true);
  };

  useEffect(() => {
    const el = host.current!;
    const width = el.clientWidth;
    const height = Math.round(Math.min(width * 1.15, window.innerHeight - 300, 460));
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, Math.max(260, height));
    renderer.domElement.style.touchAction = 'none';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#c9d6e6');
    scene.fog = new THREE.Fog(scene.background, 30, 60);
    const camera = new THREE.PerspectiveCamera(50, width / Math.max(260, height), 0.1, 200);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.3);
    sun.position.set(-8, 20, 10);
    scene.add(sun);

    // the round map: a thick disc with a soft bumper along the edge
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.2, R + 0.6, 1.2, 96), new THREE.MeshLambertMaterial({ color: '#f4f6f9' }));
    floor.position.y = -0.6;
    scene.add(floor);
    const rings = new THREE.Group();
    for (let r = 6; r < R; r += 6) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.05, r + 0.05, 96), new THREE.MeshBasicMaterial({ color: '#e3e8ef' }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.01;
      rings.add(ring);
    }
    scene.add(rings);
    const bumper = new THREE.Mesh(new THREE.TorusGeometry(R + 0.3, 0.45, 12, 128), new THREE.MeshLambertMaterial({ color: '#8fa3bd' }));
    bumper.rotation.x = -Math.PI / 2;
    bumper.position.y = 0.2;
    scene.add(bumper);

    // land and lines are instanced boxes, one per cell
    const landMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.01, 0.2, 1.01), new THREE.MeshLambertMaterial(), INSIDE_COUNT);
    const lineMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.86, 0.14, 0.86), new THREE.MeshLambertMaterial(), INSIDE_COUNT);
    landMesh.count = 0;
    lineMesh.count = 0;
    // the instances move all over the map: their cached bounds would cull them
    landMesh.frustumCulled = false;
    lineMesh.frustumCulled = false;
    scene.add(landMesh, lineMesh);
    const landColors = COLORS.map((c) => lighten(c, 0.3));
    const lineColors = COLORS.map((c) => lighten(c, 0.55));
    const m = new THREE.Matrix4();
    const rebuild = (w: World) => {
      let l = 0;
      let k = 0;
      for (let i = 0; i < N * N; i++) {
        if (!INSIDE[i]) continue;
        const x = wx((i % N) + 0.5);
        const z = wz(Math.floor(i / N) + 0.5);
        const o = w.own[i];
        if (o !== -1) {
          m.makeTranslation(x, 0.1, z);
          landMesh.setMatrixAt(l, m);
          landMesh.setColorAt(l, landColors[o]!);
          l++;
        }
        const tr = w.trail[i];
        if (tr !== -1) {
          m.makeTranslation(x, o !== -1 ? 0.27 : 0.07, z);
          lineMesh.setMatrixAt(k, m);
          lineMesh.setColorAt(k, lineColors[tr]!);
          k++;
        }
      }
      landMesh.count = l;
      lineMesh.count = k;
      landMesh.instanceMatrix.needsUpdate = true;
      lineMesh.instanceMatrix.needsUpdate = true;
      if (landMesh.instanceColor) landMesh.instanceColor.needsUpdate = true;
      if (lineMesh.instanceColor) lineMesh.instanceColor.needsUpdate = true;
    };

    // players: a rounded block with a face that looks where it goes, and a name above
    const bodyGeo = new THREE.BoxGeometry(0.95, 0.8, 0.95);
    const eyeGeo = new THREE.SphereGeometry(0.12, 10, 8);
    const pupilGeo = new THREE.SphereGeometry(0.06, 8, 6);
    const white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const black = new THREE.MeshBasicMaterial({ color: '#1b1b1f' });
    const avatars = world.current.players.map((p) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, new THREE.MeshLambertMaterial({ color: p.color }));
      body.position.y = 0.4;
      const face = new THREE.Group();
      for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(eyeGeo, white);
        eye.position.set(0.48, 0.55, s * 0.2);
        const pupil = new THREE.Mesh(pupilGeo, black);
        pupil.position.set(0.58, 0.55, s * 0.2);
        face.add(eye, pupil);
      }
      g.add(body, face, nameSprite(p.name, p.color));
      scene.add(g);
      return { g, face };
    });

    // tap or point on the map: steer towards that spot
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    let pointed: number | null = null;
    let pressed = false;
    const aim = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      if (!ray.ray.intersectPlane(plane, hit)) return;
      const me = world.current.players[0]!;
      pointed = Math.atan2(hit.z - wz(me.y), hit.x - wx(me.x));
    };
    const down = (e: PointerEvent) => {
      pressed = true;
      renderer.domElement.setPointerCapture(e.pointerId);
      aim(e);
      start();
    };
    const moveP = (e: PointerEvent) => {
      if (pressed || e.pointerType === 'mouse') aim(e);
    };
    const up = () => {
      pressed = false;
    };
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', moveP);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);

    // arrows / WASD: held keys add up to eight directions
    const held = new Set<string>();
    const keyDir: Record<string, [number, number]> = {
      arrowup: [0, -1], w: [0, -1], ц: [0, -1],
      arrowdown: [0, 1], s: [0, 1], ы: [0, 1],
      arrowleft: [-1, 0], a: [-1, 0], ф: [-1, 0],
      arrowright: [1, 0], d: [1, 0], в: [1, 0],
    }; // prettier-ignore
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!keyDir[k]) return;
      e.preventDefault();
      if (e.type === 'keydown') {
        held.add(k);
        pointed = null;
        start();
      } else held.delete(k);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);

    const camPos = new THREE.Vector3();
    const look = new THREE.Vector3();
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let uiAt = 0;
    let seen = world.current;
    const frame = (now: number) => {
      const w = world.current;
      if (w !== seen) {
        seen = w;
        pointed = null;
        uiAt = 0;
      }
      const me = w.players[0]!;
      // steering: joystick, then keys, then the pointer
      const s = stick.current;
      let kx = 0;
      let ky = 0;
      for (const k of held) {
        kx += keyDir[k]![0];
        ky += keyDir[k]![1];
      }
      if (Math.hypot(s.x, s.y) > 0.3) {
        me.target = Math.atan2(s.y, s.x);
        pointed = null;
        start();
      } else if (kx || ky) me.target = Math.atan2(ky, kx);
      else if (pointed !== null) me.target = pointed;

      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (startedRef.current && !w.over) {
        while (acc >= STEP) {
          tick(w);
          acc -= STEP;
        }
        if (!me.alive) {
          w.over = true;
          setOver(true);
        }
      } else acc = 0;

      if (w.dirty) {
        w.dirty = false;
        rebuild(w);
      }
      if (now >= uiAt && me.alive) {
        uiAt = now + 400;
        const mine = share(w, 0);
        setPct(mine);
        if (startedRef.current) submitRef.current(Math.round(mine * 10) / 10);
        setBoard(
          w.players
            .map((p) => ({ name: p.name, color: p.color, pct: share(w, p.id) }))
            .sort((a, b) => b.pct - a.pct)
            .slice(0, 4),
        );
      }

      w.players.forEach((p, i) => {
        const a = avatars[i]!;
        a.g.visible = p.alive;
        if (!p.alive) return;
        a.g.position.set(wx(p.x), (startedRef.current ? Math.abs(Math.sin(now / 110 + i)) * 0.12 : 0) + 0.02, wz(p.y));
        a.face.rotation.y = -p.angle;
        a.g.children[0]!.rotation.y = -p.angle;
      });

      // the camera follows you from above and behind, the map stays north-up
      look.set(wx(me.x), 0, wz(me.y));
      camPos.set(look.x, 22, look.z + 13);
      camera.position.lerp(camPos, camera.position.lengthSq() ? 0.12 : 1);
      camera.lookAt(camera.position.x, 0, camera.position.z - 13);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointermove', moveP);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', up);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const mat of mats) {
          (mat as THREE.SpriteMaterial).map?.dispose();
          mat.dispose();
        }
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const restart = () => {
    world.current = newWorld();
    startedRef.current = false;
    setOver(false);
    setStarted(false);
    setPct(0);
  };
  return (
    <div className="game">
      <GameBar left={t.games.land(pct.toFixed(1))} right={`🏆 ${best}%`} onRestart={restart} />
      <div className="paper-stage">
        <div ref={host} className="helix-host" />
        {board.length > 0 && (
          <div className="paper-board">
            {board.map((b) => (
              <div key={b.name}>
                <i style={{ background: b.color }} />
                {b.name} <b>{b.pct.toFixed(1)}%</b>
              </div>
            ))}
          </div>
        )}
        {!started && !over && <div className="paper-hint">{t.games.paperStart}</div>}
        {over && (
          <button className="helix-overlay" onClick={restart}>
            {t.games.paperOver(pct.toFixed(1))}
          </button>
        )}
      </div>
      <Joystick
        onMove={(v) => {
          stick.current = v;
        }}
      />
    </div>
  );
}
