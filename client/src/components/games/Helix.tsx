import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../../strings';
import { load, postScore, save } from './common';

/**
 * Helix Jump: a ball bounces on the rings of a tower; turn the tower so it falls through the gaps.
 * Red parts break the ball, three rings fallen through in a row make a fireball that smashes the
 * next one. The golden ring at the bottom finishes the level. Levels get deeper, from level 3 rings
 * start to spin, every fifth level is a boss level. Points come from combos; a level gives 1…3
 * stars (fewer tries, more stars) and a bonus. Bursts, flying fragments, a trail, shaking and
 * floating numbers make every hit felt.
 */

const SEGS = 12;
const SEG_ANGLE = (Math.PI * 2) / SEGS;
const STEP = 3.2; // distance between rings
const OUTER = 2.5;
const THICK = 0.35;
const BALL_R = 0.32;
const BALL_DIST = 1.55; // from the pole
const GRAVITY = -26;
const JUMP = 9.2;
const PARTICLES = 110;

type SegKind = 'solid' | 'gap' | 'danger';
interface RingPlan {
  kinds: SegKind[];
  /** rad/s, 0 = standing still */
  spin: number;
}
interface Ring {
  y: number;
  kinds: SegKind[];
  group: THREE.Group;
  finish: boolean;
  passed: boolean;
  spin: number;
  rot: number;
  /** seconds since the ring was broken, 0 = whole */
  broken: number;
}
interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  max: number;
}

export const isBossLevel = (level: number) => level % 5 === 0;

function makeLevel(level: number): RingPlan[] {
  const boss = isBossLevel(level);
  const count = 8 + Math.min(22, level * 2) + (boss ? 4 : 0);
  const dangerChance = Math.min(0.5, 0.08 + level * 0.035 + (boss ? 0.08 : 0));
  const spinChance = level < 3 ? 0 : Math.min(0.55, 0.1 + (level - 2) * 0.06 + (boss ? 0.2 : 0));
  const rings: RingPlan[] = [];
  for (let i = 0; i < count; i++) {
    const kinds: SegKind[] = Array(SEGS).fill('solid');
    const gap = 2 + (Math.random() < 0.5 ? 1 : 0) - (level > 6 && Math.random() < 0.4 ? 1 : 0);
    const start = Math.floor(Math.random() * SEGS);
    for (let k = 0; k < gap; k++) kinds[(start + k) % SEGS] = 'gap';
    // the first ring is kind: nothing red under the ball at the start
    if (i > 0) {
      for (let s = 0; s < SEGS; s++) if (kinds[s] === 'solid' && Math.random() < dangerChance) kinds[s] = 'danger';
      // always leave some safe place to land
      if (!kinds.includes('solid')) kinds[(start + gap) % SEGS] = 'solid';
    } else {
      // the ball starts above segment 0: make sure it lands
      kinds[0] = 'solid';
    }
    const spin = i > 1 && Math.random() < spinChance ? (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.45 + level * 0.025) : 0;
    rings.push({ kinds, spin });
  }
  return rings;
}

const CONFETTI = [0xff5f9e, 0xffc83d, 0x34c759, 0x32ade6, 0xaf52de, 0xff9500];

interface Popup {
  id: number;
  text: string;
  kind: 'plus' | 'combo' | 'fire' | 'bonus';
  x: number;
  y: number;
}

export default function HelixJump() {
  const host = useRef<HTMLDivElement>(null);
  const [level, setLevel] = useState(() => load('helix:level', 1));
  const [phase, setPhase] = useState<'ready' | 'play' | 'dead' | 'win'>('ready');
  const [progress, setProgress] = useState(0);
  // points of this level / of the levels already finished in this session
  const [score, setScore] = useState(0);
  const [banked, setBanked] = useState(0);
  const [combo, setCombo] = useState(0);
  const [tries, setTries] = useState(1);
  const [stars, setStars] = useState(0);
  const [bonus, setBonus] = useState(0);
  const [popups, setPopups] = useState<Popup[]>([]);
  const [best] = useState(() => load('helix:best', 1));
  const [bestScore, setBestScore] = useState(() => load('helix:bestScore', 0));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const triesRef = useRef(1);
  const bankedRef = useRef(0);
  const restartRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = host.current!;
    const width = el.clientWidth;
    const height = Math.round(Math.min(width * 1.45, window.innerHeight - 250));
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);

    const boss = isBossLevel(level);
    const scene = new THREE.Scene();
    const hue = (((level - 1) * 47 + 330) % 360) / 360;
    const bg = new THREE.Color().setHSL(hue, boss ? 0.5 : 0.45, boss ? 0.62 : 0.82);
    scene.background = bg;
    scene.fog = new THREE.Fog(bg, 14, 30);
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(4, 10, 8);
    scene.add(sun);

    const helix = new THREE.Group();
    scene.add(helix);
    const plan = makeLevel(level);
    const total = plan.length;
    const poleHeight = (total + 1.6) * STEP;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, poleHeight, 24),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.3, boss ? 0.7 : 0.95) }),
    );
    pole.position.y = -poleHeight / 2 + STEP * 0.6;
    helix.add(pole);

    // dust of the background: it stays where it is, so the camera falling past it feels like depth
    const dustN = 140;
    const dustPos = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 30;
      dustPos[i * 3 + 1] = 8 - Math.random() * (total * STEP + 24);
      dustPos[i * 3 + 2] = -3 - Math.random() * 10;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.55, fog: false }));
    scene.add(dust);

    const solidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((hue + 0.5) % 1, 0.65, 0.55) });
    const dangerMat = new THREE.MeshStandardMaterial({ color: 0xff2d55, emissive: 0x550011 });
    const finishMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0x553300 });
    const segGeo = new THREE.CylinderGeometry(OUTER, OUTER, THICK, 6, 1, false, 0, SEG_ANGLE);

    const rings: Ring[] = [];
    const addRing = (kinds: SegKind[], y: number, finish: boolean, spin: number) => {
      const group = new THREE.Group();
      group.position.y = y;
      kinds.forEach((k, s) => {
        if (k === 'gap') return;
        const m = new THREE.Mesh(segGeo, finish ? finishMat : k === 'danger' ? dangerMat : solidMat);
        m.rotation.y = s * SEG_ANGLE;
        m.userData = { seg: s };
        group.add(m);
      });
      helix.add(group);
      rings.push({ y, kinds, group, finish, passed: false, spin, rot: 0, broken: 0 });
    };
    plan.forEach((p, i) => addRing(p.kinds, -i * STEP, false, p.spin));
    addRing(Array(SEGS).fill('solid'), -total * STEP, true, 0);

    const ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x222222 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), ballMat);
    ball.position.set(0, 1.4, BALL_DIST);
    scene.add(ball);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 0.9, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }));
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);

    // splashes left where the ball bounced
    const splashes: THREE.Mesh[] = [];
    const splashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    const splash = (ring: Ring) => {
      const s = new THREE.Mesh(new THREE.CircleGeometry(0.28 + Math.random() * 0.12, 12), splashMat);
      s.rotation.x = -Math.PI / 2;
      // stick it to the ring so it turns with the tower
      const local = -(helix.rotation.y + ring.rot);
      s.position.set(Math.sin(local) * BALL_DIST, THICK / 2 + 0.01, Math.cos(local) * BALL_DIST);
      ring.group.add(s);
      splashes.push(s);
    };

    // ---- particles: one small pool for bursts, the trail and the confetti ----
    const partGeo = new THREE.OctahedronGeometry(0.1);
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
    const burst = (pos: THREE.Vector3, color: number, n: number, speed: number, up = 3) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = new THREE.Vector3(Math.cos(a) * speed * (0.4 + Math.random()), up * (0.5 + Math.random()), Math.sin(a) * speed * (0.4 + Math.random()));
        spawn(pos, color, v, 0.5 + Math.random() * 0.5, 0.7 + Math.random() * 0.8);
      }
    };
    const confetti = (n: number) => {
      for (let i = 0; i < n; i++) {
        const p = new THREE.Vector3((Math.random() - 0.5) * 6, camY + 2 + Math.random() * 3, BALL_DIST + (Math.random() - 0.5) * 3);
        const v = new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 5, (Math.random() - 0.5) * 3);
        spawn(p, CONFETTI[i % CONFETTI.length]!, v, 1.4 + Math.random(), 1.1);
      }
    };

    let vy = 0;
    let streak = 0;
    let passed = 0;
    let points = 0;
    let camY = 3;
    let squash = 0;
    let shake = 0;
    let fovKick = 0;
    let flash = 0; // the background flashes on a smash
    let confettiLeft = 0;
    let target = 0; // helix rotation the player asks for
    let clock = 0;
    let popId = 0;
    const baseBg = bg.clone();
    const white = new THREE.Color(0xffffff);

    /** a number floating up from the ball */
    const pop = (text: string, kind: Popup['kind']) => {
      const v = ball.position.clone().project(camera);
      const item: Popup = { id: ++popId, text, kind, x: (v.x * 0.5 + 0.5) * 100, y: (-v.y * 0.5 + 0.5) * 100 };
      setPopups((p) => [...p.slice(-4), item]);
      setTimeout(() => setPopups((p) => p.filter((q) => q.id !== item.id)), 950);
    };
    const buzz = (ms: number) => {
      try {
        navigator.vibrate?.(ms);
      } catch {
        /* not supported */
      }
    };

    /** the segment of a ring that is under the ball now (rings may spin by themselves) */
    const segUnder = (ring: Ring) => {
      let a = -(helix.rotation.y + ring.rot) % (Math.PI * 2);
      if (a < 0) a += Math.PI * 2;
      return Math.floor(a / SEG_ANGLE) % SEGS;
    };

    /** the ring falls apart: every segment flies outwards */
    const shatter = (ring: Ring, color: number) => {
      ring.broken = 0.0001;
      ring.group.children.forEach((c) => {
        const s = c.userData.seg as number | undefined;
        if (s === undefined) return;
        const centre = s * SEG_ANGLE + SEG_ANGLE / 2;
        c.userData.v = new THREE.Vector3(Math.sin(centre) * (2.5 + Math.random() * 2), 2 + Math.random() * 3, Math.cos(centre) * (2.5 + Math.random() * 2));
        c.userData.r = (Math.random() - 0.5) * 8;
      });
      burst(new THREE.Vector3(0, ring.y + THICK, BALL_DIST), color, 10, 2.6, 2);
    };

    const resetRing = (r: Ring) => {
      r.passed = false;
      r.broken = 0;
      r.rot = 0;
      r.group.visible = true;
      r.group.rotation.y = 0;
      r.group.position.y = r.y;
      r.group.children.forEach((c) => {
        if (c.userData.seg === undefined) return;
        c.position.set(0, 0, 0);
        c.rotation.set(0, (c.userData.seg as number) * SEG_ANGLE, 0);
        c.scale.setScalar(1);
        c.userData.v = undefined;
      });
    };

    const finishLevel = () => {
      const lost = triesRef.current - 1;
      const st = lost === 0 ? 3 : lost === 1 ? 2 : 1;
      const extra = level * 25 + st * 20;
      const sum = bankedRef.current + points + extra;
      bankedRef.current = sum;
      setBanked(sum);
      setStars(st);
      setBonus(extra);
      setScore(points);
      setPhase('win');
      const next = level + 1;
      save('helix:level', next);
      save('helix:best', Math.max(best, next));
      save('helix:bestScore', sum);
      setBestScore((b) => Math.max(b, sum));
      postScore('helix', next);
      confettiLeft = 70;
      pop(`+${extra}`, 'bonus');
      buzz(60);
    };

    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      clock += dt;
      helix.rotation.y += (target - helix.rotation.y) * Math.min(1, dt * 18);
      for (const r of rings) if (r.spin && !r.broken) {
        r.rot += r.spin * dt;
        r.group.rotation.y = r.rot;
      }
      if (phaseRef.current === 'play') {
        const prevY = ball.position.y;
        vy += GRAVITY * dt;
        ball.position.y += vy * dt;
        // a trail behind a fast ball: stronger with the combo
        if (streak >= 1 && vy < -2) {
          spawn(ball.position, streak >= 3 ? 0xff7a1a : 0xffffff, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.6, (Math.random() - 0.5) * 0.4), 0.35, streak >= 3 ? 1.2 : 0.7);
        }
        for (const ring of rings) {
          if (ring.passed || ring.broken) continue;
          const top = ring.y + THICK / 2;
          if (prevY - BALL_R >= top && ball.position.y - BALL_R < top) {
            const kind = ring.kinds[segUnder(ring)]!;
            const hit = new THREE.Vector3(ball.position.x, top, ball.position.z);
            if (ring.finish) {
              ball.position.y = top + BALL_R;
              burst(hit, 0xffc83d, 24, 3.5, 4);
              finishLevel();
              break;
            }
            if (streak >= 3 && kind !== 'gap') {
              // fireball: smash the ring whatever it is
              shatter(ring, 0xff7a1a);
              ring.passed = true;
              streak = 0;
              vy = JUMP * 0.8;
              points += 5;
              passed++;
              shake = 0.35;
              fovKick = 1;
              flash = 1;
              pop('🔥 +5', 'fire');
              buzz(30);
            } else if (kind === 'gap') {
              shatter(ring, 0xffffff);
              ring.passed = true;
              streak++;
              passed++;
              points += streak;
              if (streak >= 2) pop(`+${streak} ×${streak}`, 'combo');
              else pop('+1', 'plus');
            } else if (kind === 'danger') {
              ball.position.y = top + BALL_R;
              burst(hit, 0xff2d55, 22, 3.2, 4);
              shake = 0.6;
              buzz(120);
              setPhase('dead');
              setCombo(0);
              break;
            } else {
              ball.position.y = top + BALL_R;
              vy = JUMP;
              streak = 0;
              squash = 1;
              splash(ring);
              burst(hit, 0xffffff, 6, 1.6, 2);
            }
            setCombo(streak);
            setProgress(passed / total);
            setScore(points);
          }
        }
      }
      // broken rings: segments fly apart, spin and shrink
      for (const ring of rings) {
        if (!ring.broken) continue;
        ring.broken += dt;
        const k = ring.broken;
        ring.group.children.forEach((c) => {
          const v = c.userData.v as THREE.Vector3 | undefined;
          if (!v) return;
          v.y -= 14 * dt;
          c.position.addScaledVector(v, dt);
          c.rotation.x += (c.userData.r as number) * dt;
          c.scale.setScalar(Math.max(0.01, 1 - k / 1.1));
        });
        if (k > 1.1) {
          ring.group.visible = false;
          ring.broken = 0;
          ring.passed = true;
          // stays out of play: `passed` is true and the group is hidden
        }
      }
      // confetti on the finish
      if (confettiLeft > 0) {
        const n = Math.min(confettiLeft, 4);
        confetti(n);
        confettiLeft -= n;
      }
      // particles
      for (const p of parts) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        p.vel.y -= 12 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mat.opacity = Math.min(1, (p.life / p.max) * 1.6);
        p.mesh.rotation.x += dt * 6;
        p.mesh.rotation.y += dt * 5;
      }
      // the ball glows while the fireball is ready, and turns red when it dies
      const fireball = streak >= 3;
      ballMat.color.set(phaseRef.current === 'dead' ? 0xff2d55 : fireball ? 0xff7a1a : 0xffffff);
      ballMat.emissive.set(fireball ? 0xaa3300 : 0x222222);
      squash = Math.max(0, squash - dt * 6);
      ball.scale.set(1 + squash * 0.25, 1 - squash * 0.3, 1 + squash * 0.25);
      // the red parts and the finish pulse
      dangerMat.emissiveIntensity = 0.7 + Math.sin(clock * 5) * 0.4;
      finishMat.emissiveIntensity = 0.7 + Math.sin(clock * 3) * 0.5;
      // the background flashes on a smash
      flash = Math.max(0, flash - dt * 3.5);
      bg.copy(baseBg).lerp(white, flash * 0.45);
      (scene.fog as THREE.Fog).color.copy(bg);
      // shadow on the next ring below
      const below = rings.find((r) => !r.passed && r.group.visible && r.y + THICK / 2 <= ball.position.y);
      shadow.visible = !!below;
      if (below) shadow.position.set(0, below.y + THICK / 2 + 0.02, BALL_DIST);
      camY += (Math.min(camY, ball.position.y + 3.2) - camY) * Math.min(1, dt * 6);
      shake = Math.max(0, shake - dt * 1.6);
      fovKick = Math.max(0, fovKick - dt * 3);
      camera.fov = 45 + fovKick * 7;
      camera.updateProjectionMatrix();
      camera.position.set((Math.random() - 0.5) * shake, camY + 4.2 + (Math.random() - 0.5) * shake, 11.5);
      camera.lookAt(0, camY - 3.2, 0);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // turning: drag anywhere, or arrow keys
    let dragX: number | null = null;
    const down = (e: PointerEvent) => {
      dragX = e.clientX;
      if (phaseRef.current === 'ready') setPhase('play');
    };
    const move = (e: PointerEvent) => {
      if (dragX === null) return;
      target += ((e.clientX - dragX) / width) * Math.PI * 1.6;
      dragX = e.clientX;
    };
    const up = () => (dragX = null);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') target -= SEG_ANGLE;
      else if (e.key === 'ArrowRight') target += SEG_ANGLE;
      else return;
      e.preventDefault();
      if (phaseRef.current === 'ready') setPhase('play');
    };
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key);

    restartRef.current = () => {
      ball.position.y = 1.4;
      vy = 0;
      streak = 0;
      passed = 0;
      points = 0;
      camY = 3;
      target = 0;
      shake = 0;
      helix.rotation.y = 0;
      rings.forEach(resetRing);
      for (const s of splashes) s.parent?.remove(s);
      splashes.length = 0;
      for (const p of parts) {
        p.life = 0;
        p.mesh.visible = false;
      }
      setProgress(0);
      setScore(0);
      setCombo(0);
    };

    return () => {
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key);
      renderer.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      el.removeChild(renderer.domElement);
    };
  }, [level]); // eslint-disable-line react-hooks/exhaustive-deps

  const boss = isBossLevel(level);
  const title = boss ? t.games.helixBoss(level) : t.games.helixLevel(level);
  // the level's points are already in `banked` once it is won
  const sum = banked + (phase === 'win' ? 0 : score);
  return (
    <div className="game">
      <div className="helix-top">
        <span className={`helix-level${boss ? ' boss' : ''}`}>{level}</span>
        <div className="helix-progress">
          <i style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <span className={`helix-level next${isBossLevel(level + 1) ? ' boss' : ''}`}>{level + 1}</span>
      </div>
      <div className="game-bar">
        <span>
          {t.games.score(sum)}
          {combo >= 2 && <b className="helix-combo"> 🔥×{combo}</b>}
        </span>
        <span className="game-bar-right">
          🏆 {t.games.helixBest(Math.max(best, level), Math.max(bestScore, sum))}
        </span>
      </div>
      <div className="helix-stage">
        <div ref={host} className="helix-host" />
        {popups.map((p) => (
          <span key={p.id} className={`helix-pop ${p.kind}`} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
            {p.text}
          </span>
        ))}
        {phase !== 'play' && (
          <div className="helix-card">
            {phase === 'ready' && (
              <>
                <b className="helix-card-title">{title}</b>
                <small>{t.games.helixFeatures(level)}</small>
                <small className="helix-hint">{t.games.helixHint}</small>
                <button
                  className="helix-go"
                  onClick={() => {
                    setPhase('play');
                  }}
                >
                  {t.games.helixStart}
                </button>
              </>
            )}
            {phase === 'dead' && (
              <>
                <b className="helix-card-title dead">{t.games.helixDead}</b>
                <small>{t.games.helixTries(tries)}</small>
                <button
                  className="helix-go"
                  onClick={() => {
                    triesRef.current += 1;
                    setTries(triesRef.current);
                    restartRef.current();
                    setPhase('ready');
                  }}
                >
                  {t.games.helixRetry}
                </button>
              </>
            )}
            {phase === 'win' && (
              <>
                <b className="helix-card-title win">{t.games.helixWin(level)}</b>
                <div className="helix-stars" aria-label={t.games.helixStars(stars)}>
                  {[1, 2, 3].map((n) => (
                    <span key={n} className={n <= stars ? 'on' : ''} style={{ animationDelay: `${n * 0.18}s` }}>
                      ★
                    </span>
                  ))}
                </div>
                <small>{t.games.helixBonus(score, bonus)}</small>
                <button
                  className="helix-go"
                  onClick={() => {
                    triesRef.current = 1;
                    setTries(1);
                    setPhase('ready');
                    setProgress(0);
                    setScore(0);
                    setCombo(0);
                    setLevel((l) => l + 1);
                  }}
                >
                  {t.games.helixNext(level + 1)}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
