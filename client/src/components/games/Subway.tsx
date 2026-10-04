import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../../strings';
import { buzz, load, save, useBest } from './common';
import { BANK_BONUS, JET_BONUS, JET_TIME, MAGNET_BONUS, MAGNET_TIME, SKINS, type Shop, UPGRADES, balance, buySkin, buyUpgrade, loadShop, saveEarned, selectSkin, skinById, upgradeEffect } from './subwayShop';

/**
 * Тимба Серф 3D: бесконечный забег по рельсам, как в Subway Surfers. Три дорожки: свайп влево-вправо
 * меняет дорожку, вверх — прыжок, вниз — кувырок (в воздухе — быстрое приземление). Поезда не перепрыгнуть,
 * низкие барьеры перепрыгивают, верхние перекладины пролезают в кувырке. Монеты, магнит, реактивный ранец,
 * скорость растёт, время суток меняется. Очки: метры + 10 за монету.
 */

const LANE = 2.3;
const LANES = [-LANE, 0, LANE];
const GRAVITY = -42;
const JUMP_V = 14;
const ROLL_TIME = 0.7;
const START_SPEED = 16;
const MAX_SPEED = 38;
const STAND_H = 1.75;
const ROLL_H = 0.7;
const JET_Y = 4.4;
/** how far ahead the track is built, metres */
const AHEAD = 140;
const PARTICLES = 90;

type Kind = 'train' | 'low' | 'high';
interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}
interface Obstacle {
  kind: Kind;
  box: Box;
  obj: THREE.Object3D;
}
interface Pickup {
  kind: 'coin' | 'magnet' | 'jet';
  obj: THREE.Object3D;
  x: number;
  y: number;
  z: number;
}
interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  max: number;
}

/** sky, fog and light for the time of day: it changes as the run goes on */
const THEMES = [
  { sky: 0x7ec8ff, fog: 0xbfe6ff, light: 1.5 }, // day
  { sky: 0xff9a62, fog: 0xffc79a, light: 1.25 }, // sunset
  { sky: 0x6a5acd, fog: 0x9288dd, light: 0.95 }, // dusk
  { sky: 0x151c4a, fog: 0x2a3272, light: 0.7 }, // night
];
const THEME_LEN = 650;

const BUILDING_COLORS = [0xe8d9c5, 0xc9b8a6, 0xd6a77a, 0x9fb6c8, 0xb9a3c9, 0xa5c4a0, 0xe0b0a0, 0x8d99ae];
const TRAIN_COLORS = [0xe63946, 0x2a9d8f, 0xf4a261, 0x457b9d, 0x9b5de5, 0x06d6a0];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;

/** gravel with sleepers and rails for three lanes; one tile is 4 metres long */
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#58545c';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(${90 + Math.random() * 60},${86 + Math.random() * 56},${94 + Math.random() * 56},.55)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  const W = 12; // metres across the plane
  for (const lx of LANES) {
    const x0 = ((lx - 1.05 + W / 2) / W) * 256;
    const w = (2.1 / W) * 256;
    for (const y of [10, 138]) {
      g.fillStyle = '#6b4a2f';
      g.fillRect(x0, y, w, 26);
      g.fillStyle = 'rgba(0,0,0,.25)';
      g.fillRect(x0, y + 22, w, 4);
    }
    for (const rx of [lx - 0.72, lx + 0.72]) {
      const px = ((rx + W / 2) / W) * 256;
      g.fillStyle = '#c9ccd2';
      g.fillRect(px - 3, 0, 6, 256);
      g.fillStyle = 'rgba(255,255,255,.55)';
      g.fillRect(px - 1, 0, 2, 256);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function stripeTexture(a: string, b: string) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = a;
  g.fillRect(0, 0, 128, 32);
  g.fillStyle = b;
  for (let x = -32; x < 160; x += 32) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 16, 32);
    g.lineTo(x + 48, 0);
    g.lineTo(x + 32, 0);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function SubwaySurf() {
  const host = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'ready' | 'play' | 'dead' | 'shop'>('ready');
  const [hud, setHud] = useState({ points: 0, coins: 0, dist: 0, magnet: 0, jet: 0, shield: 0 });
  const [result, setResult] = useState<{ points: number; dist: number; coins: number; gain: number; record: boolean } | null>(null);
  const [shop, setShopState] = useState<Shop>(loadShop);
  const [shopTab, setShopTab] = useState<'skins' | 'up'>('skins');
  const shopRef = useRef(shop);
  const setShop = (next: Shop | null) => {
    if (!next) return;
    shopRef.current = next;
    setShopState(next);
  };
  const [best, submit] = useBest('subway');
  const bestRef = useRef(best);
  bestRef.current = best;
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const startRef = useRef<() => void>(() => {});
  const restartRef = useRef<() => void>(() => {});
  const shopOpenRef = useRef<() => void>(() => {});
  const skinRef = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    const el = host.current!;
    const width = el.clientWidth;
    const height = Math.round(Math.min(width * 1.55, window.innerHeight - 260));
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const sky = new THREE.Color(THEMES[0]!.sky);
    scene.background = sky;
    const fog = new THREE.Fog(THEMES[0]!.fog, 30, AHEAD - 10);
    scene.fog = fog;
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 220);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x556070, 1.5);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-6, 14, 8);
    scene.add(sun);

    // ---- the track ----
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 240), new THREE.MeshLambertMaterial({ map: groundTexture() }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const groundTex = (ground.material as THREE.MeshLambertMaterial).map!;
    groundTex.repeat.set(1, 240 / 4);
    // low walls at the sides of the track follow the player
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x8a8f98 });
    const walls = [-1, 1].map((s) => {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 240), wallMat);
      w.position.set(s * 6.25, 0.65, 0);
      scene.add(w);
      return w;
    });
    // buildings along both sides, recycled when they fall behind
    const buildingGeo = new THREE.BoxGeometry(1, 1, 1);
    const buildingMats = BUILDING_COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c }));
    const buildings: THREE.Mesh[] = [];
    const placeBuilding = (b: THREE.Mesh, z: number) => {
      const side = b.userData.side as number;
      const w = rnd(4, 8);
      const h = rnd(7, 24);
      const d = rnd(9, 16);
      b.scale.set(w, h, d);
      b.position.set(side * (8 + w / 2 + rnd(0, 3)), h / 2 - 0.2, z);
      b.material = pick(buildingMats);
    };
    for (let i = 0; i < 28; i++) {
      const b = new THREE.Mesh(buildingGeo, buildingMats[0]);
      b.userData.side = i % 2 ? 1 : -1;
      placeBuilding(b, 20 - Math.floor(i / 2) * 15);
      scene.add(b);
      buildings.push(b);
    }

    // ---- shared materials and geometries of the things on the track ----
    const trainGeos = new Map<number, THREE.BoxGeometry>();
    const trainGeo = (len: number) => {
      let g = trainGeos.get(len);
      if (!g) {
        g = new THREE.BoxGeometry(1.95, 3.1, len);
        trainGeos.set(len, g);
      }
      return g;
    };
    const trainMats = TRAIN_COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c }));
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x1d2433 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff4b0 });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0xd9dde3 });
    const lowMat = new THREE.MeshLambertMaterial({ map: stripeTexture('#e63946', '#ffffff') });
    const highMat = new THREE.MeshLambertMaterial({ map: stripeTexture('#ffc107', '#212121') });
    const postMat = new THREE.MeshLambertMaterial({ color: 0x4b4f58 });
    const coinGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 18);
    coinGeo.rotateX(Math.PI / 2);
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0x7a5200, metalness: 0.6, roughness: 0.3 });
    const magnetMat = new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0x550000 });
    const jetMat = new THREE.MeshStandardMaterial({ color: 0x4cc9f0, emissive: 0x08334a });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff9f1c });

    const obstacles: Obstacle[] = [];
    const pickups: Pickup[] = [];

    const addTrain = (lane: number, z: number, len: number) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(trainGeo(len), pick(trainMats));
      body.position.y = 1.65;
      g.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.18, len * 0.96), roofMat);
      roof.position.y = 3.28;
      g.add(roof);
      // the row of windows on both sides
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.99, 0.7, len * 0.9), darkMat);
      win.position.y = 2.2;
      g.add(win);
      // headlights on the end that faces the runner
      for (const s of [-0.55, 0.55]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.1), lightMat);
        l.position.set(s, 0.9, len / 2 + 0.03);
        g.add(l);
      }
      g.position.set(LANES[lane]!, 0, z);
      scene.add(g);
      obstacles.push({ kind: 'train', obj: g, box: { x0: LANES[lane]! - 0.98, x1: LANES[lane]! + 0.98, y0: 0, y1: 3.25, z0: z - len / 2, z1: z + len / 2 } });
    };
    const addLow = (lane: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.85, 0.5), lowMat);
      m.position.set(LANES[lane]!, 0.425, z);
      scene.add(m);
      obstacles.push({ kind: 'low', obj: m, box: { x0: LANES[lane]! - 1, x1: LANES[lane]! + 1, y0: 0, y1: 0.85, z0: z - 0.25, z1: z + 0.25 } });
    };
    const addHigh = (z: number) => {
      const g = new THREE.Group();
      const beam = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.55, 0.5), highMat);
      beam.position.y = 1.72;
      g.add(beam);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.3, 0.3), postMat);
        post.position.set(s * 3.8, 1.15, 0);
        g.add(post);
      }
      g.position.z = z;
      scene.add(g);
      // the bar hangs over the lane: a standing runner hits it, a rolling one passes below
      obstacles.push({ kind: 'high', obj: g, box: { x0: -3.7, x1: 3.7, y0: 1.4, y1: 2.0, z0: z - 0.25, z1: z + 0.25 } });
    };
    const addCoin = (x: number, y: number, z: number) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(coinGeo, coinMat));
      g.position.set(x, y, z);
      scene.add(g);
      pickups.push({ kind: 'coin', obj: g, x, y, z });
    };
    const addPower = (kind: 'magnet' | 'jet', lane: number, z: number) => {
      const g = new THREE.Group();
      if (kind === 'magnet') {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.14, 10, 20, Math.PI), magnetMat);
        arc.rotation.z = 0;
        g.add(arc);
        for (const s of [-0.4, 0.4]) {
          const tip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), new THREE.MeshStandardMaterial({ color: 0xffffff }));
          tip.position.set(s, -0.05, 0);
          g.add(tip);
        }
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.35), jetMat);
        g.add(body);
        for (const s of [-0.2, 0.2]) {
          const f = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 8), flameMat);
          f.rotation.x = Math.PI;
          f.position.set(s, -0.65, 0);
          g.add(f);
        }
      }
      g.position.set(LANES[lane]!, 1.3, z);
      scene.add(g);
      pickups.push({ kind, obj: g, x: LANES[lane]!, y: 1.3, z });
    };

    // ---- the runner ----
    const runner = new THREE.Group();
    scene.add(runner);
    const skin = new THREE.MeshLambertMaterial({ color: 0xf2c9a0 });
    const jacket = new THREE.MeshLambertMaterial({ color: 0x18c29c });
    const pants = new THREE.MeshLambertMaterial({ color: 0x2b3a67 });
    const capMat = new THREE.MeshLambertMaterial({ color: 0xff5f9e });
    const shoeMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.8, 0.38), jacket);
    body.position.y = 1.05;
    runner.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), skin);
    head.position.y = 1.7;
    runner.add(head);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
    cap.position.y = 1.74;
    runner.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.3), capMat);
    brim.position.set(0, 1.74, -0.22);
    runner.add(brim);
    // what an outfit adds to the head, and the bubble of the shield
    const acc = new THREE.Group();
    runner.add(acc);
    const glassMat = new THREE.MeshLambertMaterial({ color: 0xaee4ff, transparent: true, opacity: 0.38 });
    const darkAcc = new THREE.MeshLambertMaterial({ color: 0x1b1b1f });
    const redAcc = new THREE.MeshLambertMaterial({ color: 0xe63946 });
    const goldAcc = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0x553d00, metalness: 0.7, roughness: 0.3 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x5ee6ff });
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.25, 22, 16), new THREE.MeshBasicMaterial({ color: 0x4cc9f0, transparent: true, opacity: 0.2, depthWrite: false }));
    bubble.position.y = 1;
    bubble.visible = false;
    runner.add(bubble);
    const put = (mesh: THREE.Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      acc.add(mesh);
      return mesh;
    };
    let rainbow = false;
    const applySkin = (id: string) => {
      const k = skinById(id);
      skin.color.set(k.skin);
      jacket.color.set(k.jacket);
      pants.color.set(k.pants);
      capMat.color.set(k.cap);
      jacket.emissive.set(k.glow ?? 0);
      pants.emissive.set(k.glow ?? 0);
      cap.visible = k.showCap;
      brim.visible = k.showCap;
      rainbow = !!k.rainbow;
      // the geometries of the previous outfit are freed (the materials are shared)
      for (const m of acc.children) (m as THREE.Mesh).geometry.dispose();
      acc.clear();
      switch (k.extra) {
        case 'ears':
          for (const sx of [-1, 1]) {
            const ear = put(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 4), capMat), sx * 0.16, 1.98, 0);
            ear.rotation.z = -sx * 0.25;
          }
          put(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.1), capMat), 0, 1.58, -0.2); // the cheeks
          break;
        case 'helmet':
          put(new THREE.Mesh(new THREE.SphereGeometry(0.38, 20, 14), glassMat), 0, 1.7, 0);
          put(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 20), shoeMat), 0, 1.48, 0).rotation.x = Math.PI / 2;
          break;
        case 'antenna':
          put(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), darkAcc), 0, 2.0, 0);
          put(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), redAcc), 0, 2.2, 0);
          for (const sx of [-1, 1]) put(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.04), eyeMat), sx * 0.09, 1.72, -0.22);
          break;
        case 'headband': {
          put(new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.04, 8, 20), redAcc), 0, 1.8, 0).rotation.x = Math.PI / 2;
          for (const sx of [-1, 1]) put(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.03), redAcc), sx * 0.08, 1.65, 0.27).rotation.z = sx * 0.3;
          put(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.15, 0.1), darkAcc), 0, 1.62, -0.19); // the mask
          break;
        }
        case 'pirate':
          put(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.36, 0.2, 6), darkAcc), 0, 1.97, 0);
          put(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.04), shoeMat), 0, 1.97, -0.3);
          put(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.04), darkAcc), 0.09, 1.72, -0.23); // eye patch
          break;
        case 'crown': {
          put(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.12, 12, 1, true), goldAcc), 0, 1.95, 0);
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            put(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 6), goldAcc), Math.cos(a) * 0.2, 2.09, Math.sin(a) * 0.2);
          }
          break;
        }
        default:
          break;
      }
    };
    skinRef.current = applySkin;
    applySkin(shopRef.current.skin);
    const limb = (mat: THREE.Material, w: number, h: number, x: number, y: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat);
      m.position.y = -h / 2;
      pivot.add(m);
      runner.add(pivot);
      return pivot;
    };
    const legL = limb(pants, 0.25, 0.7, -0.17, 0.7);
    const legR = limb(pants, 0.25, 0.7, 0.17, 0.7);
    const armL = limb(jacket, 0.2, 0.62, -0.42, 1.38);
    const armR = limb(jacket, 0.2, 0.62, 0.42, 1.38);
    for (const leg of [legL, legR]) {
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.38), shoeMat);
      shoe.position.set(0, -0.68, -0.05);
      leg.add(shoe);
    }
    // the jetpack
    const pack = new THREE.Group();
    pack.position.set(0, 1.1, 0.28);
    pack.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.22), jetMat));
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 10), flameMat);
    flame.rotation.x = Math.PI;
    flame.position.y = -0.62;
    pack.add(flame);
    pack.visible = false;
    runner.add(pack);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);

    // ---- particles ----
    const partGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    const parts: Particle[] = Array.from({ length: PARTICLES }, () => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
      const mesh = new THREE.Mesh(partGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, mat, vel: new THREE.Vector3(), life: 0, max: 1 };
    });
    let partAt = 0;
    const spawn = (pos: THREE.Vector3, color: number, vel: THREE.Vector3, life: number, size = 1) => {
      const p = parts[partAt++ % PARTICLES]!;
      p.mesh.position.copy(pos);
      p.mat.color.set(color);
      p.vel.copy(vel);
      p.life = p.max = life;
      p.mesh.scale.setScalar(size);
      p.mesh.visible = true;
    };
    const burst = (pos: THREE.Vector3, color: number, n: number, speed: number) => {
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed);
        spawn(pos, color, v, 0.4 + Math.random() * 0.5, 0.7 + Math.random());
      }
    };

    // ---- the state of a run ----
    let px = 0;
    let py = 0;
    let pz = 0;
    let vy = 0;
    let lane = 1;
    let speed = START_SPEED;
    let dist = 0;
    let coins = 0;
    let rollLeft = 0;
    let magnetLeft = 0;
    let jetLeft = 0;
    let invLeft = 0;
    let shield = 0;
    let nextRow = -36;
    let jetUntil = 0; // z up to which the rows are made of sky coins
    let shake = 0;
    let flash = 0;
    let fovKick = 0;
    let squash = 0;
    let runT = 0;
    let hudAt = 0;
    let dead = false;
    let deadT = 0;
    let clock = 0;

    const clearWorld = () => {
      for (const o of obstacles) scene.remove(o.obj);
      for (const p of pickups) scene.remove(p.obj);
      obstacles.length = 0;
      pickups.length = 0;
    };

    /** the lanes of a row that no train blocks */
    const freeLanes = (blocked: boolean[]) => [0, 1, 2].filter((l) => !blocked[l]);

    /** one row of the track at z: a pattern of obstacles, with coins between the rows */
    const spawnRow = (z: number, gap: number) => {
      // how far from the start this row is: the first rows are easy, later ones harder
      const rd = -z;
      const d = Math.min(1, rd / 2500);
      // while the jetpack flies the track below is calm and the coins are in the sky
      if (jetUntil !== 0 && z > jetUntil) {
        for (let k = 0; k < 6; k++) addCoin(LANES[1 + Math.round(Math.sin((z + k) * 0.08))]!, JET_Y, z - k * 2.4);
        return;
      }
      const blocked = [false, false, false];
      const roll = Math.random();
      const trainLen = () => rnd(7, 15);
      if (rd < 90) {
        // the first rows are easy: one barrier at a time
        addLow(Math.floor(Math.random() * 3), z);
      } else if (roll < 0.26) {
        const l = Math.floor(Math.random() * 3);
        addTrain(l, z, trainLen());
        blocked[l] = true;
      } else if (roll < 0.4 + d * 0.1) {
        const free = Math.floor(Math.random() * 3);
        const len = trainLen();
        for (let l = 0; l < 3; l++) if (l !== free) {
          addTrain(l, z, len);
          blocked[l] = true;
        }
      } else if (roll < 0.58) {
        for (let l = 0; l < 3; l++) addLow(l, z);
        // coins over the barriers: a jump collects them
        for (let k = -3; k <= 3; k++) addCoin(LANES[1]!, 0.7 + (1 - (k / 3) ** 2) * 1.5, z + k * 1.1);
      } else if (roll < 0.72) {
        addHigh(z);
      } else if (roll < 0.88) {
        const a = Math.floor(Math.random() * 3);
        addTrain(a, z, trainLen());
        blocked[a] = true;
        const others = [0, 1, 2].filter((l) => l !== a);
        addLow(pick(others), z);
      } else {
        const a = Math.floor(Math.random() * 3);
        addLow(a, z);
        addLow((a + 1 + Math.floor(Math.random() * 2)) % 3, z - 3);
      }
      // a trail of coins in a free lane between this row and the next
      if (Math.random() < 0.8) {
        const free = freeLanes(blocked);
        const l = free.length ? pick(free) : 1;
        const n = Math.floor(rnd(5, 10));
        for (let k = 0; k < n; k++) addCoin(LANES[l]!, 0.9, z - 8 - k * 1.8);
      }
      if (rd > 200 && magnetLeft <= 0 && jetLeft <= 0 && Math.random() < 0.05) addPower(Math.random() < 0.5 ? 'magnet' : 'jet', Math.floor(Math.random() * 3), z - gap * 0.5);
    };

    /** build the track up to the horizon */
    const fill = () => {
      while (nextRow > pz - AHEAD) {
        const gap = Math.max(18, speed * 1.05);
        spawnRow(nextRow, gap);
        nextRow -= gap + rnd(0, 8);
      }
    };

    const crash = () => {
      if (dead) return;
      dead = true;
      deadT = 0;
      shake = 1;
      flash = 1;
      buzz(150);
      burst(new THREE.Vector3(px, py + 1, pz), 0xff4d4d, 24, 9);
      burst(new THREE.Vector3(px, py + 1, pz), 0xffffff, 14, 7);
      const points = Math.floor(dist) + coins * 10;
      const record = points > bestRef.current;
      submitRef.current(points);
      // the coins go to the savings (a bonus from the shop makes them more)
      const gain = Math.round(coins * (1 + BANK_BONUS * (shopRef.current.up.bank ?? 0)));
      const next = { ...shopRef.current, earned: shopRef.current.earned + gain };
      saveEarned(next);
      setShop(next);
      setResult({ points, dist: Math.floor(dist), coins, gain, record });
      setHud({ points, coins, dist: Math.floor(dist), magnet: 0, jet: 0, shield: 0 });
      setPhase('dead');
    };

    const overlaps = (b: Box, ph: number) => px + 0.3 > b.x0 && px - 0.3 < b.x1 && py + ph > b.y0 && py < b.y1 && pz + 0.4 > b.z0 && pz - 0.4 < b.z1;

    const reset = () => {
      clearWorld();
      px = 0;
      py = 0;
      pz = 0;
      vy = 0;
      lane = 1;
      speed = START_SPEED;
      dist = 0;
      coins = 0;
      rollLeft = 0;
      magnetLeft = 0;
      jetLeft = 0;
      invLeft = 0;
      shield = shopRef.current.up.shield ?? 0;
      jetUntil = 0;
      nextRow = -36;
      dead = false;
      shake = 0;
      flash = 0;
      for (const p of parts) {
        p.life = 0;
        p.mesh.visible = false;
      }
      runner.rotation.set(0, 0, 0);
      runner.scale.set(1, 1, 1);
      setHud({ points: 0, coins: 0, dist: 0, magnet: 0, jet: 0, shield });
      setResult(null);
      fill();
    };

    // ---- the controls ----
    const control = (a: 'left' | 'right' | 'jump' | 'roll') => {
      if (phaseRef.current !== 'play' || dead) return;
      if (a === 'left') lane = Math.max(0, lane - 1);
      else if (a === 'right') lane = Math.min(2, lane + 1);
      else if (a === 'jump') {
        if (jetLeft > 0) return;
        if (py <= 0.02) {
          vy = JUMP_V;
          rollLeft = 0;
          squash = -0.5;
          burst(new THREE.Vector3(px, 0.1, pz), 0xdddddd, 5, 2.5);
        }
      } else if (a === 'roll') {
        if (jetLeft > 0) return;
        // in the air: drop fast
        if (py > 0.05) vy = Math.min(vy, -26);
        rollLeft = ROLL_TIME;
      }
    };
    shopOpenRef.current = () => {
      reset();
      setPhase('shop');
    };
    startRef.current = () => {
      if (phaseRef.current !== 'ready') return;
      // a clean run: the shop may have changed the upgrades since the world was built
      reset();
      setPhase('play');
    };
    restartRef.current = () => {
      reset();
      setPhase('play');
    };

    let sx = 0;
    let sy = 0;
    let swiped = true;
    const down = (e: PointerEvent) => {
      renderer.domElement.setPointerCapture?.(e.pointerId);
      sx = e.clientX;
      sy = e.clientY;
      swiped = false;
      startRef.current();
    };
    const move = (e: PointerEvent) => {
      if (swiped) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
      swiped = true;
      if (Math.abs(dx) > Math.abs(dy)) control(dx > 0 ? 'right' : 'left');
      else control(dy < 0 ? 'jump' : 'roll');
    };
    const up = () => (swiped = true);
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const map: Record<string, 'left' | 'right' | 'jump' | 'roll'> = {
        ArrowLeft: 'left',
        KeyA: 'left',
        ArrowRight: 'right',
        KeyD: 'right',
        ArrowUp: 'jump',
        KeyW: 'jump',
        Space: 'jump',
        ArrowDown: 'roll',
        KeyS: 'roll',
      };
      const a = map[e.code];
      if (!a) return;
      e.preventDefault();
      if (phaseRef.current === 'ready') startRef.current();
      else control(a);
    };
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.addEventListener('pointerdown', down);
    renderer.domElement.addEventListener('pointermove', move);
    renderer.domElement.addEventListener('pointerup', up);
    renderer.domElement.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key);

    // ---- the loop ----
    const tmp = new THREE.Color();
    const themeColors = THEMES.map((th) => ({ sky: new THREE.Color(th.sky), fog: new THREE.Color(th.fog), light: th.light }));
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      clock += dt;
      const playing = phaseRef.current === 'play' && !dead;

      if (playing) {
        const target = Math.min(MAX_SPEED, START_SPEED + dist * 0.011);
        speed += (target - speed) * Math.min(1, dt * 1.5);
        dist += speed * dt;
        pz -= speed * dt;
        runT += dt * (6 + speed * 0.3);
        px += (LANES[lane]! - px) * Math.min(1, dt * 14);
        if (magnetLeft > 0) magnetLeft -= dt;
        if (invLeft > 0) invLeft -= dt;
        if (rollLeft > 0) rollLeft -= dt;
        if (jetLeft > 0) {
          jetLeft -= dt;
          py += (JET_Y - py) * Math.min(1, dt * 4);
          vy = 0;
          if (jetLeft <= 0) {
            invLeft = 1.6;
            jetUntil = 0;
            burst(new THREE.Vector3(px, py, pz + 0.5), 0xff9f1c, 10, 4);
          }
          // the flame
          if (Math.random() < 0.7) spawn(new THREE.Vector3(px, py + 0.5, pz + 0.5), 0xff9f1c, new THREE.Vector3(0, -3, 3), 0.3, 1.2);
        } else {
          vy += GRAVITY * dt;
          py += vy * dt;
          if (py <= 0) {
            if (vy < -9) {
              squash = 0.5;
              burst(new THREE.Vector3(px, 0.1, pz), 0xdddddd, 6, 3);
            }
            py = 0;
            vy = 0;
          }
        }
        const ph = rollLeft > 0 && py < 0.1 ? ROLL_H : STAND_H;

        // collisions: a flying runner (and one just landed) passes through everything
        if (jetLeft <= 0 && invLeft <= 0) {
          for (const o of obstacles) {
            if (o.box.z0 > pz + 6 || o.box.z1 < pz - 6) continue;
            if (overlaps(o.box, ph)) {
              if (shield > 0) {
                // the shield takes the hit and smashes what was in the way
                shield--;
                invLeft = 2;
                scene.remove(o.obj);
                obstacles.splice(obstacles.indexOf(o), 1);
                burst(new THREE.Vector3(px, py + 1, pz - 0.5), 0x4cc9f0, 22, 8);
                shake = 0.5;
                buzz(50);
              } else crash();
              break;
            }
          }
        }

        // pickups
        for (let i = pickups.length - 1; i >= 0; i--) {
          const p = pickups[i]!;
          if (p.z > pz + 4) {
            scene.remove(p.obj);
            pickups.splice(i, 1);
            continue;
          }
          if (p.z < pz - 40) continue;
          let dx = p.x - px;
          const dy = p.y - (py + 0.9);
          const dz = p.z - pz;
          // the magnet pulls the coins of all lanes
          if (p.kind === 'coin' && magnetLeft > 0 && Math.abs(dz) < 14) {
            const k = Math.min(1, dt * 9);
            p.x += (px - p.x) * k;
            p.y += (py + 0.9 - p.y) * k;
            p.z += (pz - p.z) * k * 0.9;
            p.obj.position.set(p.x, p.y, p.z);
            dx = p.x - px;
          }
          if (Math.abs(dx) < 0.95 && Math.abs(dy) < 1.35 && Math.abs(p.z - pz) < 0.9) {
            scene.remove(p.obj);
            pickups.splice(i, 1);
            const at = new THREE.Vector3(p.x, p.y, p.z);
            if (p.kind === 'coin') {
              coins++;
              burst(at, 0xffd84d, 4, 3);
              if (coins % 10 === 0) buzz(12);
            } else if (p.kind === 'magnet') {
              magnetLeft = MAGNET_TIME + MAGNET_BONUS * (shopRef.current.up.magnet ?? 0);
              burst(at, 0xff3b3b, 14, 5);
              buzz(30);
            } else {
              jetLeft = JET_TIME + JET_BONUS * (shopRef.current.up.jet ?? 0);
              jetUntil = pz - speed * jetLeft - 10;
              vy = 0;
              burst(at, 0x4cc9f0, 16, 5);
              buzz(40);
              // rows already built ahead: sky coins over them
              for (let k = 0; k < Math.round(jetLeft * 2.5); k++) addCoin(LANES[1 + Math.round(Math.sin(k * 0.7))]!, JET_Y, pz - 12 - k * 3.2);
            }
          }
        }

        // the track is built ahead and cleaned behind
        fill();
        for (let i = obstacles.length - 1; i >= 0; i--) {
          if (obstacles[i]!.box.z0 > pz + 12) {
            scene.remove(obstacles[i]!.obj);
            obstacles.splice(i, 1);
          }
        }
      } else if (dead) {
        deadT += dt;
        speed *= 1 - Math.min(1, dt * 5);
        // the runner tumbles forward and falls
        runner.rotation.x -= dt * 7 * Math.max(0, 1 - deadT);
        py = Math.max(0, py + vy * dt);
        vy += GRAVITY * dt;
        if (py <= 0) {
          py = 0;
          vy = 0;
        }
      } else {
        // waiting at the start: breathe
        runT += dt * 3;
      }

      // ---- drawing ----
      // the ground and the walls follow the runner, the texture slides under them
      ground.position.set(0, 0, pz - 90);
      groundTex.offset.y = (-ground.position.z / 4) % 1;
      for (const w of walls) w.position.z = pz - 90;
      for (const b of buildings) if (b.position.z > pz + 30) placeBuilding(b, pz - AHEAD - rnd(0, 40));

      // the time of day: a slow change of the sky
      const pos = dist / THEME_LEN;
      const a = themeColors[Math.floor(pos) % THEMES.length]!;
      const b2 = themeColors[(Math.floor(pos) + 1) % THEMES.length]!;
      const f = Math.min(1, Math.max(0, (pos % 1 - 0.7) / 0.3));
      sky.copy(a.sky).lerp(b2.sky, f);
      fog.color.copy(tmp.copy(a.fog).lerp(b2.fog, f));
      const light = a.light + (b2.light - a.light) * f;
      hemi.intensity = light;
      sun.intensity = light * 0.9;

      // the runner
      const running = (playing || phaseRef.current === 'ready' || phaseRef.current === 'shop') && py < 0.05 && rollLeft <= 0;
      if (rainbow) {
        jacket.color.setHSL((clock * 0.25) % 1, 0.85, 0.55);
        capMat.color.setHSL((clock * 0.25 + 0.5) % 1, 0.85, 0.55);
      }
      bubble.visible = shield > 0;
      bubble.scale.setScalar(1 + Math.sin(clock * 5) * 0.03);
      const swing = running ? Math.sin(runT) * 0.9 : 0;
      legL.rotation.x = running ? swing : -0.6;
      legR.rotation.x = running ? -swing : 0.5;
      armL.rotation.x = running ? -swing : -2.4;
      armR.rotation.x = running ? swing : -2.4;
      if (jetLeft > 0) {
        legL.rotation.x = 0.3;
        legR.rotation.x = -0.1;
      }
      pack.visible = jetLeft > 0;
      squash += (0 - squash) * Math.min(1, dt * 10);
      if (!dead) {
        const rolling = rollLeft > 0 && py < 0.1;
        runner.rotation.x = rolling ? -((ROLL_TIME - rollLeft) / ROLL_TIME) * Math.PI * 2 : 0;
        runner.scale.set(1 - squash * 0.2, rolling ? 0.62 : 1 + squash * 0.25, 1 - squash * 0.2);
      }
      runner.position.set(px, py + (rollLeft > 0 && py < 0.1 ? -0.1 : 0) + (phaseRef.current === 'ready' ? Math.sin(clock * 3) * 0.02 : 0), pz);
      runner.rotation.z = (LANES[lane]! - px) * -0.12;
      runner.visible = invLeft > 0 && !dead ? Math.floor(clock * 14) % 2 === 0 : true;
      shadow.position.set(px, 0.03, pz);
      shadow.scale.setScalar(Math.max(0.4, 1 - py * 0.12));

      // coins spin, power-ups hover
      for (const p of pickups) {
        if (p.z > pz + 4 || p.z < pz - AHEAD) continue;
        p.obj.rotation.y = clock * (p.kind === 'coin' ? 4 : 2);
        if (p.kind !== 'coin') p.obj.position.y = p.y + Math.sin(clock * 3) * 0.12;
      }
      // dust behind a running runner
      if (playing && py < 0.05 && Math.random() < 0.5) spawn(new THREE.Vector3(px + rnd(-0.2, 0.2), 0.1, pz + 0.3), 0xcccccc, new THREE.Vector3(0, 0.8, speed * 0.3), 0.35, 0.8);
      for (const p of parts) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        p.vel.y -= 9 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mat.opacity = Math.min(1, (p.life / p.max) * 1.5);
        p.mesh.rotation.x += dt * 5;
      }

      // the camera: behind and above, leaning a little with the lane, wider with the speed
      shake = Math.max(0, shake - dt * 2);
      flash = Math.max(0, flash - dt * 2.5);
      fovKick += ((speed - START_SPEED) * 0.28 - fovKick) * Math.min(1, dt * 2);
      camera.fov = 58 + fovKick;
      camera.updateProjectionMatrix();
      if (phaseRef.current === 'shop') {
        // in the shop the camera walks around the runner, so every outfit can be seen
        const a = clock * 0.7;
        camera.fov = 60;
        camera.updateProjectionMatrix();
        // the runner is in the upper half of the picture (the shop panel covers the lower one), and the
        // orbit stays inside the walls of the track
        camera.position.set(Math.sin(a) * 5.3, 1.0, pz + Math.cos(a) * 5.3);
        camera.lookAt(0, -0.55, pz);
      } else {
        const cx = px * 0.65 + (Math.random() - 0.5) * shake * 0.6;
        camera.position.set(cx, 5.0 + py * 0.35 + (Math.random() - 0.5) * shake * 0.5, pz + 9.2);
        camera.lookAt(px * 0.5, 1.3 + py * 0.3, pz - 12);
        camera.rotation.z = (px - LANES[lane]!) * 0.02;
      }
      renderer.render(scene, camera);

      // the numbers on the screen, ten times a second
      if (playing && now > hudAt) {
        hudAt = now + 100;
        setHud({ points: Math.floor(dist) + coins * 10, coins, dist: Math.floor(dist), magnet: Math.max(0, Math.ceil(magnetLeft)), jet: Math.max(0, Math.ceil(jetLeft)), shield });
      }
      raf = requestAnimationFrame(tick);
    };
    reset();
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', key);
      renderer.domElement.removeEventListener('pointerdown', down);
      renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', up);
      renderer.domElement.removeEventListener('pointercancel', up);
      renderer.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      el.removeChild(renderer.domElement);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // a skin picked in the shop shows on the runner at once
  useEffect(() => {
    skinRef.current(shop.skin);
  }, [shop.skin]);

  const s = t.games.subway;
  const cash = balance(shop);
  const ups = shop.up;
  return (
    <div className="game subway">
      <div className="game-bar">
        <span>{t.games.score(hud.points)}</span>
        <span className="game-bar-right">
          🪙 {hud.coins} · 🏆 {Math.max(best, hud.points)}
        </span>
      </div>
      <div className="helix-stage subway-stage">
        <div ref={host} className="helix-host" />
        {phase === 'play' && (hud.magnet > 0 || hud.jet > 0 || hud.shield > 0) && (
          <div className="subway-powers">
            {hud.magnet > 0 && <span>🧲 {hud.magnet}</span>}
            {hud.jet > 0 && <span>🚀 {hud.jet}</span>}
            {hud.shield > 0 && <span>🛡️ {hud.shield}</span>}
          </div>
        )}
        {phase === 'play' && <div className="subway-meters">{s.meters(hud.dist)}</div>}
        {phase === 'ready' && (
          <div className="helix-card">
            <b className="helix-card-title">{s.title}</b>
            <small>{s.features}</small>
            <small className="helix-hint">{s.keys}</small>
            <small className="helix-hint">{s.bank(cash)}</small>
            <div className="subway-buttons">
              <button className="helix-go" onClick={() => startRef.current()}>
                {s.go}
              </button>
              <button className="helix-go alt" onClick={() => shopOpenRef.current()}>
                {s.shopButton}
              </button>
            </div>
          </div>
        )}
        {phase === 'dead' && result && (
          <div className="helix-card">
            <b className="helix-card-title dead">{s.crash}</b>
            <div className="subway-result">
              <span>{s.resultScore(result.points)}</span>
              <small>{s.resultLine(result.dist, result.coins)}</small>
            </div>
            {result.record && <b className="subway-record">{s.record}</b>}
            <small className="helix-hint">{s.gain(result.gain, cash)}</small>
            <div className="subway-buttons">
              <button className="helix-go" onClick={() => restartRef.current()}>
                {s.again}
              </button>
              <button className="helix-go alt" onClick={() => shopOpenRef.current()}>
                {s.shopButton}
              </button>
            </div>
          </div>
        )}
        {phase === 'shop' && (
          <div className="helix-card subway-shop">
            <div className="subway-shop-head">
              <b>{s.shop}</b>
              <span>🪙 {cash}</span>
            </div>
            <div className="clicker-tabs" role="tablist">
              {(['skins', 'up'] as const).map((tb) => (
                <button key={tb} role="tab" aria-selected={shopTab === tb} className={`clicker-tab${shopTab === tb ? ' on' : ''}`} onClick={() => setShopTab(tb)}>
                  {s.tabs[tb]}
                </button>
              ))}
            </div>
            <div className="subway-shop-list">
              {shopTab === 'skins' &&
                SKINS.map((k) => {
                  const owned = shop.owned.includes(k.id);
                  const on = shop.skin === k.id;
                  return (
                    <button
                      key={k.id}
                      className={`clicker-item${on ? ' picked' : ''}`}
                      disabled={!owned && cash < k.price}
                      onClick={() => setShop(owned ? selectSkin(shopRef.current, k.id) : buySkin(shopRef.current, k.id))}
                    >
                      <span className="clicker-icon">{k.icon}</span>
                      <span className="clicker-item-body">
                        <b>{s.skins[k.id]![0]}</b>
                        <small>{s.skins[k.id]![1]}</small>
                      </span>
                      <span className="clicker-price">{on ? s.worn : owned ? s.wear : `🪙 ${k.price}`}</span>
                    </button>
                  );
                })}
              {shopTab === 'up' &&
                UPGRADES.map((u) => {
                  const level = ups[u.id] ?? 0;
                  const done = level >= u.max;
                  const price = u.price(level);
                  return (
                    <button key={u.id} className={`clicker-item${done ? ' maxed' : ''}`} disabled={done || cash < price} onClick={() => setShop(buyUpgrade(shopRef.current, u.id))}>
                      <span className="clicker-icon">{u.icon}</span>
                      <span className="clicker-item-body">
                        <b>
                          {s.upgrades[u.id]![0]} <i className="clicker-lv">{level}/{u.max}</i>
                        </b>
                        <small>{s.upgrades[u.id]![1](upgradeEffect(u.id, level), done ? null : upgradeEffect(u.id, level + 1))}</small>
                      </span>
                      <span className="clicker-price">{done ? t.clicker.maxed : `🪙 ${price}`}</span>
                    </button>
                  );
                })}
            </div>
            <button className="helix-go" onClick={() => setPhase('ready')}>
              {s.back}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
