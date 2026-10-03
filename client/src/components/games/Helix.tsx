import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { t } from '../../strings';
import { load, postScore, save } from './common';

/**
 * Helix Jump: a ball bounces on the rings of a tower; turn the tower so it falls through the gaps.
 * Red parts break the ball, three rings fallen through in a row smash the next one. The golden ring
 * at the bottom finishes the level; every level is deeper and has more red.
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

type SegKind = 'solid' | 'gap' | 'danger';
interface Ring {
  y: number;
  kinds: SegKind[];
  group: THREE.Group;
  finish: boolean;
  passed: boolean;
  fly: number; // >0 while the broken ring flies away
}

function makeLevel(level: number): SegKind[][] {
  const count = 8 + Math.min(22, level * 2);
  const dangerChance = Math.min(0.45, 0.08 + level * 0.035);
  const rings: SegKind[][] = [];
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
    rings.push(kinds);
  }
  return rings;
}

export default function HelixJump() {
  const host = useRef<HTMLDivElement>(null);
  const [level, setLevel] = useState(() => load('helix:level', 1));
  const [phase, setPhase] = useState<'ready' | 'play' | 'dead' | 'win'>('ready');
  const [progress, setProgress] = useState(0);
  const [score, setScore] = useState(0);
  const [best] = useState(() => load('helix:best', 1));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const restartRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = host.current!;
    const width = el.clientWidth;
    const height = Math.round(Math.min(width * 1.45, window.innerHeight - 220));
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const hue = ((level * 47) % 360) / 360;
    scene.background = new THREE.Color().setHSL(hue, 0.45, 0.82);
    scene.fog = new THREE.Fog(scene.background, 14, 30);
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(4, 10, 8);
    scene.add(sun);

    const helix = new THREE.Group();
    scene.add(helix);
    const levelRings = makeLevel(level);
    const total = levelRings.length;
    const poleHeight = (total + 1.6) * STEP;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, poleHeight, 24),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.3, 0.95) }),
    );
    pole.position.y = -poleHeight / 2 + STEP * 0.6;
    helix.add(pole);

    const solidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((hue + 0.5) % 1, 0.65, 0.55) });
    const dangerMat = new THREE.MeshStandardMaterial({ color: 0xff2d55, emissive: 0x550011 });
    const finishMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, emissive: 0x553300 });
    const segGeo = new THREE.CylinderGeometry(OUTER, OUTER, THICK, 6, 1, false, 0, SEG_ANGLE);

    const rings: Ring[] = [];
    const addRing = (kinds: SegKind[], y: number, finish: boolean) => {
      const group = new THREE.Group();
      group.position.y = y;
      kinds.forEach((k, s) => {
        if (k === 'gap') return;
        const m = new THREE.Mesh(segGeo, finish ? finishMat : k === 'danger' ? dangerMat : solidMat);
        m.rotation.y = s * SEG_ANGLE;
        group.add(m);
      });
      helix.add(group);
      rings.push({ y, kinds, group, finish, passed: false, fly: 0 });
    };
    levelRings.forEach((kinds, i) => addRing(kinds, -i * STEP, false));
    addRing(Array(SEGS).fill('solid'), -total * STEP, true);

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
      const local = -helix.rotation.y;
      s.position.set(Math.sin(local) * BALL_DIST, THICK / 2 + 0.01, Math.cos(local) * BALL_DIST);
      ring.group.add(s);
      splashes.push(s);
    };

    let vy = 0;
    let streak = 0;
    let passed = 0;
    let points = 0;
    let camY = 3;
    let squash = 0;
    let target = 0; // helix rotation the player asks for

    const segUnderBall = () => {
      let a = -helix.rotation.y % (Math.PI * 2);
      if (a < 0) a += Math.PI * 2;
      return Math.floor(a / SEG_ANGLE) % SEGS;
    };

    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      helix.rotation.y += (target - helix.rotation.y) * Math.min(1, dt * 18);
      if (phaseRef.current === 'play') {
        const prevY = ball.position.y;
        vy += GRAVITY * dt;
        ball.position.y += vy * dt;
        for (const ring of rings) {
          if (ring.passed || ring.fly) continue;
          const top = ring.y + THICK / 2;
          if (prevY - BALL_R >= top && ball.position.y - BALL_R < top) {
            const kind = ring.kinds[segUnderBall()]!;
            if (ring.finish) {
              ball.position.y = top + BALL_R;
              setPhase('win');
              const next = level + 1;
              save('helix:level', next);
              save('helix:best', Math.max(best, next));
              postScore('helix', next);
              break;
            }
            if (streak >= 3 && kind !== 'gap') {
              // fireball: smash the ring whatever it is
              ring.fly = 1;
              streak = 0;
              vy = JUMP * 0.8;
              points += 5;
              passed++;
              ring.passed = true;
            } else if (kind === 'gap') {
              ring.passed = true;
              ring.fly = 1;
              streak++;
              passed++;
              points += streak;
            } else if (kind === 'danger') {
              ball.position.y = top + BALL_R;
              setPhase('dead');
              break;
            } else {
              ball.position.y = top + BALL_R;
              vy = JUMP;
              streak = 0;
              squash = 1;
              splash(ring);
            }
            setProgress(passed / total);
            setScore(points);
          }
        }
      }
      // broken rings fly apart and fade
      for (const ring of rings) {
        if (!ring.fly) continue;
        ring.fly += dt * 2.2;
        ring.group.scale.setScalar(1 + ring.fly * 0.6);
        ring.group.position.y = ring.y + ring.fly * 0.8;
        if (ring.fly > 2) {
          ring.group.visible = false;
          ring.fly = 0;
        }
      }
      // the ball glows while it falls fast (fireball ready)
      ballMat.color.set(streak >= 3 ? 0xff7a1a : 0xffffff);
      squash = Math.max(0, squash - dt * 6);
      ball.scale.set(1 + squash * 0.25, 1 - squash * 0.3, 1 + squash * 0.25);
      // shadow on the next ring below
      const below = rings.find((r) => !r.passed && r.group.visible && r.y + THICK / 2 <= ball.position.y);
      shadow.visible = !!below;
      if (below) shadow.position.set(0, below.y + THICK / 2 + 0.02, BALL_DIST);
      camY += (Math.min(camY, ball.position.y + 3.2) - camY) * Math.min(1, dt * 6);
      camera.position.set(0, camY + 4.2, 11.5);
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
      helix.rotation.y = 0;
      for (const r of rings) {
        r.passed = false;
        r.fly = 0;
        r.group.visible = true;
        r.group.scale.setScalar(1);
        r.group.position.y = r.y;
      }
      for (const s of splashes) s.parent?.remove(s);
      splashes.length = 0;
      setProgress(0);
      setScore(0);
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

  const overlay =
    phase === 'ready'
      ? t.games.helixStart
      : phase === 'dead'
        ? t.games.helixDead
        : phase === 'win'
          ? t.games.helixWin(level)
          : null;
  return (
    <div className="game">
      <div className="helix-top">
        <span className="helix-level">{level}</span>
        <div className="helix-progress">
          <i style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <span className="helix-level next">{level + 1}</span>
      </div>
      <div className="game-bar">
        <span>{t.games.score(score)}</span>
        <span className="game-bar-right">🏆 {t.games.levelShort(Math.max(best, level))}</span>
      </div>
      <div className="helix-stage">
        <div ref={host} className="helix-host" />
        {overlay && (
          <button
            className="helix-overlay"
            onClick={() => {
              if (phase === 'win') {
                setPhase('ready');
                setProgress(0);
                setScore(0);
                setLevel((l) => l + 1);
              } else if (phase === 'dead') {
                restartRef.current();
                setPhase('ready');
              } else setPhase('play');
            }}
          >
            {overlay}
          </button>
        )}
      </div>
    </div>
  );
}
