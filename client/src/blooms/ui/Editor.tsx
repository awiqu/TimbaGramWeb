import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { play } from '../audio';
import { buildTrack, distToTrack, pointInPoly } from '../core/geom';
import { customMaps } from '../core/maps';
import { type MapDef, WORLD_H, WORLD_W } from '../core/types';
import { checkAchievements, getProfile, liveMaps, update } from '../profile';
import { THEMES, drawBlocker, paintMap } from '../render/mapArt';
import { Btn, Modal, fmt, toast } from './common';
import type { Screen } from './Menus';

/**
 * The map editor: the player draws the track with a finger, lasso-draws ponds and sets trees and rocks.
 * A drawn map is kept in the profile (so it syncs between devices) and is played like any other map.
 */

type Pt = [number, number];
type Draft = Omit<MapDef, 'id' | 'tier'>;
type Tool = 'path' | 'path2' | 'water' | 'tree' | 'rock' | 'erase';

const TOOLS: { id: Tool; icon: string; name: string; hint: string }[] = [
  { id: 'path', icon: '🛤️', name: 'Дорога', hint: 'Проведите пальцем путь шариков. Начало и конец у края поля сами уходят за край, а конец посреди поля станет норой' },
  { id: 'path2', icon: '🔀', name: '2-я дорога', hint: 'Вторая дорога: шарики будут идти по ним по очереди' },
  { id: 'water', icon: '💧', name: 'Вода', hint: 'Обведите озеро пальцем или коснитесь поля — получится круглый пруд. На воду ставятся лодки и подлодки' },
  { id: 'tree', icon: '🌳', name: 'Деревья', hint: 'Касайтесь или ведите пальцем — на деревья нельзя ставить обезьян' },
  { id: 'rock', icon: '🪨', name: 'Камни', hint: 'Касайтесь или ведите пальцем — на камни нельзя ставить обезьян' },
  { id: 'erase', icon: '🧽', name: 'Ластик', hint: 'Коснитесь дерева, камня, озера или дороги, чтобы убрать их' },
];

const THEME_NAMES: Record<MapDef['theme'], string> = {
  meadow: 'Лето',
  autumn: 'Осень',
  snow: 'Зима',
  desert: 'Пустыня',
  beach: 'Пляж',
  lava: 'Вулкан',
  night: 'Ночь',
  candy: 'Конфеты',
};

/** the tree of each theme */
const TREE: Record<MapDef['theme'], MapDef['blockers'][number]['kind']> = {
  meadow: 'tree',
  autumn: 'tree',
  snow: 'snowtree',
  desert: 'cactus',
  beach: 'palm',
  lava: 'lava',
  night: 'tree',
  candy: 'crystal',
};
const TREEISH = new Set(['tree', 'snowtree', 'cactus', 'palm', 'lava', 'crystal', 'bush']);

export const MAX_CUSTOM_MAPS = 20;
const MIN_LENGTH = 900;
const PATH_W = 42;
const EDGE = 120;

const empty = (n: number): Draft => ({ name: `Моя карта ${n}`, theme: 'meadow', paths: [], water: [], blockers: [] });

// ------------------------------------------------------------------ geometry of drawn shapes

/** Ramer–Douglas–Peucker: the shape with fewer points */
function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const [ax, ay] = pts[0]!;
  const [bx, by] = pts[pts.length - 1]!;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let best = -1;
  let far = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i]!;
    const d = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (d > far) {
      far = d;
      best = i;
    }
  }
  if (far <= eps) return [pts[0]!, pts[pts.length - 1]!];
  return [...simplify(pts.slice(0, best + 1), eps).slice(0, -1), ...simplify(pts.slice(best), eps)];
}

const lengthOf = (pts: Pt[]) => pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) : 0), 0);

/** the nearest edge of the field and a point just beyond it */
function edgeOf([x, y]: Pt): { d: number; out: Pt } {
  const opts: { d: number; out: Pt }[] = [
    { d: x, out: [-40, y] },
    { d: WORLD_W - x, out: [WORLD_W + 40, y] },
    { d: y, out: [x, -40] },
    { d: WORLD_H - y, out: [x, WORLD_H + 40] },
  ];
  return opts.reduce((a, b) => (b.d < a.d ? b : a));
}

/** a finger stroke made into a track: smoothed, and its ends taken beyond the edge when they are near one */
function makePath(raw: Pt[]): Pt[] | null {
  if (raw.length < 2 || lengthOf(raw) < 150) return null;
  let pts = simplify(raw, 6);
  // corners closer than this make wobbly turns
  const thin: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const q = thin[thin.length - 1]!;
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= 22) thin.push(p);
  }
  thin.push(pts[pts.length - 1]!);
  pts = thin;
  for (let eps = 9; pts.length > 150; eps += 3) pts = simplify(pts, eps);
  const s = edgeOf(pts[0]!);
  if (s.d < EDGE) pts.unshift(s.out);
  const e = edgeOf(pts[pts.length - 1]!);
  if (e.d < EDGE) pts.push(e.out);
  return pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
}

const area = (poly: Pt[]) => Math.abs(poly.reduce((a, [x, y], i) => a + x * poly[(i + 1) % poly.length]![1] - poly[(i + 1) % poly.length]![0] * y, 0)) / 2;

function pond(x: number, y: number): Pt[] {
  const r = 58;
  return Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const k = r * (0.88 + 0.12 * Math.sin(i * 2.3 + x));
    return [Math.round(x + Math.cos(a) * k * 1.15), Math.round(y + Math.sin(a) * k)] as Pt;
  });
}

/** a lasso made into a lake; a tap or a scribble makes a round pond */
function makeWater(raw: Pt[]): Pt[] {
  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  if (raw.length < 6 || w < 40 || h < 40) return pond(raw[0]![0], raw[0]![1]);
  let poly = simplify(raw, 4);
  for (let eps = 6; poly.length > 70; eps += 2) poly = simplify(raw, eps);
  if (poly.length < 3 || area(poly) < 1500) return pond((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  return poly.map(([x, y]) => [Math.round(Math.max(-20, Math.min(WORLD_W + 20, x))), Math.round(Math.max(-20, Math.min(WORLD_H + 20, y)))]);
}

const tracksOf = (d: Draft) => d.paths.map((p) => buildTrack(p));
const onTrack = (d: Draft, x: number, y: number, pad: number) => tracksOf(d).some((t) => distToTrack(t, x, y) < PATH_W / 2 + pad);

/** what keeps a drawn map from being played, or null */
export function mapProblem(d: Draft): string | null {
  if (!d.paths.length) return 'Нарисуйте дорогу: проведите пальцем по полю';
  if (!d.name.trim()) return 'Дайте карте название';
  const short = d.paths.findIndex((p) => buildTrack(p).length < MIN_LENGTH);
  if (short >= 0) return `${short ? 'Вторая дорога' : 'Дорога'} слишком короткая — сделайте её длиннее`;
  return null;
}

// ------------------------------------------------------------------ the screen

export function Editor({ id, go }: { id?: string; go: (s: Screen) => void }) {
  const [mapId, setMapId] = useState(id);
  const [draft, setDraft] = useState<Draft>(() => {
    const m = id ? customMaps().find((x) => x.id === id) : undefined;
    if (m) return { name: m.name, theme: m.theme, paths: m.paths, water: m.water, blockers: m.blockers };
    return empty(liveMaps(getProfile()).length + 1);
  });
  const [past, setPast] = useState<Draft[]>([]);
  const [tool, setTool] = useState<Tool>('path');
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState<null | 'leave' | 'clear' | 'delete'>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<Pt[] | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  /** one undo step; the ref changes at once, so a stroke that goes on before the next render sees it */
  const change = useCallback((fn: (d: Draft) => Draft) => {
    const prev = draftRef.current;
    const next = fn(prev);
    if (next === prev) return;
    setPast((p) => [...p.slice(-40), prev]);
    draftRef.current = next;
    setDraft(next);
    setDirty(true);
  }, []);

  // ---------------------------------------------------------------- drawing

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    const base = baseRef.current;
    if (!c || !base) return;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(base, 0, 0);
    const k = c.width / WORLD_W;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const d = draftRef.current;
    // trees and rocks are drawn here, not in the painted layer: placing one costs a frame, not a repaint
    for (const b of d.blockers) drawBlocker(ctx, b, THEMES[d.theme]);
    // where each track starts and ends
    d.paths.forEach((p, i) => {
      const inside = p.filter(([x, y]) => x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H);
      const a = inside[0] ?? p[0]!;
      const b = inside[inside.length - 1] ?? p[p.length - 1]!;
      badge(ctx, a[0], a[1], i ? '#ffb02e' : '#4cbf2a', i ? '2' : '▶');
      badge(ctx, b[0], b[1], '#e8452e', '🏁');
    });
    const s = stroke.current;
    if (s && s.length > 1 && (tool === 'path' || tool === 'path2' || tool === 'water')) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (tool === 'water') {
        ctx.closePath();
        ctx.fillStyle = 'rgba(79,179,240,0.45)';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = PATH_W + 8;
        ctx.stroke();
        ctx.strokeStyle = THEMES[d.theme].path;
        ctx.lineWidth = PATH_W;
        ctx.stroke();
      }
    }
  }, [tool]);

  // the ground, water and tracks are kept and painted again only when they or the size change
  const paintRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const c = canvasRef.current!;
    paintRef.current = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(c.clientWidth * dpr));
      const h = Math.round((w * WORLD_H) / WORLD_W);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const base = (baseRef.current ??= document.createElement('canvas'));
      base.width = w;
      base.height = h;
      const ctx = base.getContext('2d')!;
      ctx.setTransform(w / WORLD_W, 0, 0, w / WORLD_W, 0, 0);
      paintMap(ctx, { ...draftRef.current, blockers: [], id: mapId ?? 'draft', tier: 'intermediate' }, THEMES[draftRef.current.theme]);
      redraw();
    };
    paintRef.current();
  }, [draft.paths, draft.water, draft.theme, mapId, redraw]);
  useLayoutEffect(() => redraw(), [draft.blockers, redraw]);
  useEffect(() => {
    const ro = new ResizeObserver(() => paintRef.current());
    ro.observe(canvasRef.current!);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------- touch

  const worldOf = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * WORLD_W, ((e.clientY - r.top) / r.height) * WORLD_H];
  };

  const placeBlocker = (d: Draft, x: number, y: number, kind: Tool): Draft | null => {
    const r = kind === 'tree' ? 21 + Math.random() * 6 : 15 + Math.random() * 7;
    if (x < r * 0.5 || y < r * 0.5 || x > WORLD_W - r * 0.5 || y > WORLD_H - r * 0.5) return null;
    if (d.blockers.length >= 80) return null;
    if (onTrack(d, x, y, r - 4)) return null;
    if (d.water.some((w) => pointInPoly(x, y, w))) return null;
    if (d.blockers.some((b) => Math.hypot(b.x - x, b.y - y) < (b.r + r) * 0.9)) return null;
    const b = { x: Math.round(x), y: Math.round(y), r: Math.round(r), kind: kind === 'tree' ? TREE[d.theme] : ('rock' as const) };
    return { ...d, blockers: [...d.blockers, b] };
  };

  const eraseAt = (d: Draft, x: number, y: number, all: boolean): Draft | null => {
    const bi = d.blockers.findIndex((b) => Math.hypot(b.x - x, b.y - y) < b.r + 8);
    if (bi >= 0) return { ...d, blockers: d.blockers.filter((_, i) => i !== bi) };
    if (!all) return null;
    const wi = d.water.findIndex((w) => pointInPoly(x, y, w));
    if (wi >= 0) return { ...d, water: d.water.filter((_, i) => i !== wi) };
    const pi = tracksOf(d).findIndex((t) => distToTrack(t, x, y) < PATH_W / 2 + 8);
    if (pi >= 0) return { ...d, paths: d.paths.filter((_, i) => i !== pi) };
    return null;
  };

  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    // a second finger (a pinch, a palm) draws nothing
    if (!e.isPrimary) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = worldOf(e);
    stroke.current = [p];
    if (tool === 'tree' || tool === 'rock') {
      const next = placeBlocker(draftRef.current, p[0], p[1], tool);
      if (next) {
        change(() => next);
        play('place');
      }
    } else if (tool === 'erase') {
      const next = eraseAt(draftRef.current, p[0], p[1], true);
      if (next) {
        change(() => next);
        play('sell');
      }
    }
  };

  const move = (e: React.PointerEvent) => {
    const s = stroke.current;
    if (!s || !e.isPrimary) return;
    const p = worldOf(e);
    const last = s[s.length - 1]!;
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 5) return;
    s.push(p);
    if (tool === 'tree' || tool === 'rock') {
      // painting a row: every placed one is its own undo step would be too many, so they join the last
      const next = placeBlocker(draftRef.current, p[0], p[1], tool);
      if (next) {
        draftRef.current = next;
        setDraft(next);
      }
    } else if (tool === 'erase') {
      const next = eraseAt(draftRef.current, p[0], p[1], false);
      if (next) {
        draftRef.current = next;
        setDraft(next);
      }
    } else redraw();
  };

  const up = (e: React.PointerEvent) => {
    if (!e.isPrimary) return;
    const s = stroke.current;
    stroke.current = null;
    if (!s) return;
    if (tool === 'path' || tool === 'path2') {
      const path = makePath(s);
      if (!path) {
        redraw();
        if (lengthOf(s) > 20) toast('✋', 'Слишком коротко', 'Ведите палец дольше, чтобы нарисовать дорогу');
        return;
      }
      change((d) => {
        const paths = d.paths.slice();
        if (tool === 'path' || !paths.length) paths[0] = path;
        else paths[1] = path;
        const t = buildTrack(path);
        // trees and rocks under the new track go away
        return { ...d, paths, blockers: d.blockers.filter((b) => distToTrack(t, b.x, b.y) >= PATH_W / 2 + b.r - 4) };
      });
      play('place');
    } else if (tool === 'water') {
      if (draftRef.current.water.length >= 8) {
        redraw();
        toast('💧', 'Хватит воды', 'На карте может быть до 8 озёр');
        return;
      }
      const poly = makeWater(s);
      change((d) => ({ ...d, water: [...d.water, poly], blockers: d.blockers.filter((b) => !pointInPoly(b.x, b.y, poly)) }));
      play('place');
    }
  };

  // ---------------------------------------------------------------- saving

  const save = (): string | null => {
    const d = draftRef.current;
    const problem = mapProblem(d);
    if (problem) {
      toast('⚠️', problem);
      return null;
    }
    const p = getProfile();
    if (!mapId && liveMaps(p).length >= MAX_CUSTOM_MAPS) {
      toast('⚠️', `Не больше ${MAX_CUSTOM_MAPS} своих карт`, 'Удалите одну из старых');
      return null;
    }
    const newId = mapId ?? `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    const def: MapDef = { id: newId, name: d.name.trim().slice(0, 40), tier: 'intermediate', theme: d.theme, paths: d.paths, water: d.water, blockers: d.blockers };
    const layout = (m: MapDef) => JSON.stringify([m.paths, m.water, m.blockers]);
    update((q) => {
      const was = q.customMaps[newId];
      q.customMaps[newId] = { def, savedAt: Date.now() };
      if (!was || 'deleted' in was) q.stats.maps = (q.stats.maps ?? 0) + 1;
      // a game in progress on the old layout cannot go on: towers may stand on the new track
      else if (layout(was.def) !== layout(def) && q.saves[newId]) q.saves[newId] = { deleted: true, savedAt: Date.now() };
    });
    setMapId(newId);
    setDirty(false);
    for (const a of checkAchievements()) toast(a.icon, `Достижение: ${a.name}`, `+${a.reward} 🐵`);
    return newId;
  };

  const remove = () => {
    if (mapId)
      update((q) => {
        q.customMaps[mapId] = { deleted: true, savedAt: Date.now() };
        q.saves[mapId] = { deleted: true, savedAt: Date.now() };
      });
    go({ k: 'maps' });
  };

  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    // the name is typed, not drawn: undo leaves it alone
    setDraft({ ...prev, name: draftRef.current.name });
    setDirty(true);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const lengths = draft.paths.map((p) => Math.round(buildTrack(p).length));
  const info = TOOLS.find((t) => t.id === tool)!;

  return (
    <div className="bl-editor">
      <div className="bl-ed-top">
        <button className="bl-back" onClick={() => (dirty ? setAsk('leave') : go({ k: 'maps' }))}>
          ‹ Назад
        </button>
        <input className="bl-ed-name" value={draft.name} maxLength={40} onChange={(e) => (setDraft({ ...draft, name: e.target.value }), setDirty(true))} aria-label="Название карты" />
        <span className="bl-ed-actions">
          <Btn kind="grey" onClick={undo} disabled={!past.length} title="Отменить (⌘Z)">
            ↩︎
          </Btn>
          <Btn kind="blue" onClick={() => (save() ? toast('💾', 'Карта сохранена') : undefined)}>
            💾 Сохранить
          </Btn>
          <Btn
            kind="green"
            onClick={() => {
              const saved = save();
              if (saved) go({ k: 'modes', map: saved });
            }}
          >
            ▶ Играть
          </Btn>
        </span>
      </div>
      <div className="bl-ed-main">
        <div className="bl-ed-tools">
          {TOOLS.map((t) => (
            <button key={t.id} className={tool === t.id ? 'on' : ''} onClick={() => setTool(t.id)} disabled={t.id === 'path2' && !draft.paths.length}>
              <i>{t.icon}</i>
              <span>{t.name}</span>
            </button>
          ))}
          <button onClick={() => setAsk('clear')}>
            <i>🗑️</i>
            <span>Очистить</span>
          </button>
          {mapId && (
            <button onClick={() => setAsk('delete')}>
              <i>❌</i>
              <span>Удалить</span>
            </button>
          )}
        </div>
        <div className="bl-ed-stage">
          <canvas ref={canvasRef} className="bl-ed-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          <div className="bl-ed-themes">
            {(Object.keys(THEMES) as MapDef['theme'][]).map((th) => (
              <button
                key={th}
                className={draft.theme === th ? 'on' : ''}
                style={{ background: `linear-gradient(135deg, ${THEMES[th].ground[0]} 0 55%, ${THEMES[th].path} 55% 75%, ${THEMES[th].water[0]} 75%)` }}
                onClick={() => change((d) => ({ ...d, theme: th, blockers: d.blockers.map((b) => (TREEISH.has(b.kind) ? { ...b, kind: TREE[th] } : b)) }))}
              >
                {THEME_NAMES[th]}
              </button>
            ))}
          </div>
          <div className="bl-ed-hint">
            <b>
              {info.icon} {info.name}
            </b>{' '}
            {info.hint}
            {lengths.length > 0 && (
              <small>
                {' '}
                · Длина дороги:{' '}
                {lengths.map((l, i) => (
                  <span key={i} className={l < MIN_LENGTH ? 'bl-ed-short' : ''}>
                    {i ? ' и ' : ''}
                    {fmt(l)}
                  </span>
                ))}{' '}
                (не меньше {fmt(MIN_LENGTH)}, на обычных картах 2 500–4 000)
              </small>
            )}
          </div>
        </div>
      </div>
      {ask && (
        <Modal title={ask === 'leave' ? 'Выйти без сохранения?' : ask === 'clear' ? 'Очистить карту?' : 'Удалить карту?'} onClose={() => setAsk(null)}>
          <p>{ask === 'leave' ? 'Изменения на карте пропадут.' : ask === 'clear' ? 'Дороги, вода, деревья и камни будут стёрты. Это можно отменить.' : 'Карта и сохранённая на ней игра будут удалены навсегда.'}</p>
          <div className="bl-row">
            <Btn kind="grey" onClick={() => setAsk(null)}>
              Отмена
            </Btn>
            {ask === 'leave' && (
              <Btn kind="red" onClick={() => go({ k: 'maps' })}>
                Выйти
              </Btn>
            )}
            {ask === 'clear' && (
              <Btn
                kind="red"
                onClick={() => {
                  change((d) => ({ ...d, paths: [], water: [], blockers: [] }));
                  setTool('path');
                  setAsk(null);
                }}
              >
                Очистить
              </Btn>
            )}
            {ask === 'delete' && (
              <Btn kind="red" onClick={remove}>
                Удалить
              </Btn>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, text: string) {
  const cx = Math.max(18, Math.min(WORLD_W - 18, x));
  const cy = Math.max(18, Math.min(WORLD_H - 18, y));
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 1);
}
