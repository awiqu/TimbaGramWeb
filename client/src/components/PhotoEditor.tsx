import { Crop, FlipHorizontal2, Pencil, RotateCw, Trash2, Type, Undo2, X } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from '../store';
import { t } from '../strings';

type Pt = [number, number];
interface Stroke {
  color: string;
  /** in image pixels */
  size: number;
  pts: Pt[];
}
interface Label {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  size: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The picture's rotation and mirroring as a 2×2 matrix (canvas transform a b c d). */
interface Orient {
  a: number;
  b: number;
  c: number;
  d: number;
}
type Mode = 'crop' | 'draw' | 'text';

const COLORS = ['#ffffff', '#000000', '#e53935', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'];
const BRUSHES = [4, 8, 16];
const MAX_SIDE = 2560;
const IDENTITY: Orient = { a: 1, b: 0, c: 0, d: 1 };

/** Everything drawn on the picture, in the rotated picture's pixels. */
interface Scene {
  orient: Orient;
  crop: Rect;
  strokes: Stroke[];
  labels: Label[];
}

const swapped = (o: Orient) => o.a === 0;

function drawScene(ctx: CanvasRenderingContext2D, img: HTMLImageElement, s: Scene, W: number, H: number, selected?: number | null) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.transform(s.orient.a, s.orient.b, s.orient.c, s.orient.d, 0, 0);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const st of s.strokes) {
    ctx.strokeStyle = st.color;
    ctx.fillStyle = st.color;
    ctx.lineWidth = st.size;
    if (st.pts.length === 1) {
      ctx.beginPath();
      ctx.arc(st.pts[0]![0], st.pts[0]![1], st.size / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    st.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  for (const l of s.labels) {
    ctx.font = `bold ${l.size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // an outline in the opposite tone keeps the text readable on any photo
    const light = l.color === '#ffffff' || l.color === '#fdd835';
    ctx.lineWidth = l.size * 0.14;
    ctx.strokeStyle = light ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.85)';
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, l.x, l.y);
    if (selected === l.id) {
      const w = ctx.measureText(l.text).width;
      ctx.setLineDash([l.size * 0.2, l.size * 0.15]);
      ctx.lineWidth = Math.max(2, l.size * 0.05);
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(l.x - w / 2 - l.size * 0.2, l.y - l.size * 0.7, w + l.size * 0.4, l.size * 1.4);
      ctx.setLineDash([]);
    }
  }
}

function labelBox(ctx: CanvasRenderingContext2D, l: Label): Rect {
  ctx.font = `bold ${l.size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const w = ctx.measureText(l.text).width;
  return { x: l.x - w / 2 - l.size * 0.2, y: l.y - l.size * 0.7, w: w + l.size * 0.4, h: l.size * 1.4 };
}

/**
 * Before sending: crop (free or square), rotate, mirror, draw with a brush and put text on a photo.
 * Returns a new file; the original is left as it was.
 */
export default function PhotoEditor({ file, onDone, onClose }: { file: File; onDone: (f: File) => void; onClose: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [history, setHistory] = useState<Scene[]>([]);
  const [mode, setMode] = useState<Mode>('draw');
  const [square, setSquare] = useState(false);
  const [color, setColor] = useState(COLORS[2]!);
  const [brush, setBrush] = useState(BRUSHES[1]!);
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<
    | { kind: 'draw' }
    | { kind: 'label'; id: number; dx: number; dy: number }
    | { kind: 'crop'; handle: string; start: Pt; crop: Rect }
    | null
  >(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setScene({ orient: IDENTITY, crop: { x: 0, y: 0, w: im.naturalWidth, h: im.naturalHeight }, strokes: [], labels: [] });
    };
    im.onerror = () => {
      toast(t.editor.failed, 'error');
      onClose();
    };
    im.src = url;
    return () => URL.revokeObjectURL(url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const W = img && scene ? (swapped(scene.orient) ? img.naturalHeight : img.naturalWidth) : 1;
  const H = img && scene ? (swapped(scene.orient) ? img.naturalWidth : img.naturalHeight) : 1;
  // the crop mode shows the whole picture, the others only the cropped part
  const view: Rect = scene && mode !== 'crop' ? scene.crop : { x: 0, y: 0, w: W, h: H };
  const pad = 16;
  const scale = box.w && box.h ? Math.min((box.w - pad * 2) / view.w, (box.h - pad * 2) / view.h) : 0;

  const render = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv || !img || !scene || !scale) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(view.w * scale * dpr);
    cv.height = Math.round(view.h * scale * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, -view.x * scale * dpr, -view.y * scale * dpr);
    drawScene(ctx, img, scene, W, H, mode === 'text' ? selected : null);
  }, [img, scene, scale, view.x, view.y, view.w, view.h, W, H, mode, selected]);
  useEffect(render, [render]);

  const commit = (next: Scene) => {
    if (scene) setHistory((h) => [...h.slice(-30), scene]);
    setScene(next);
  };

  const toImage = (e: ReactPointerEvent): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [view.x + (e.clientX - r.left) / scale, view.y + (e.clientY - r.top) / scale];
  };

  function rotate() {
    if (!scene || !img) return;
    // 90° clockwise: (x, y) -> (H - y, x) in the new W×H = old H×W
    const o = scene.orient;
    const map = ([x, y]: Pt): Pt => [H - y, x];
    const c = scene.crop;
    commit({
      orient: { a: -o.b, b: o.a, c: -o.d, d: o.c },
      crop: { x: H - (c.y + c.h), y: c.x, w: c.h, h: c.w },
      strokes: scene.strokes.map((s) => ({ ...s, pts: s.pts.map(map) })),
      labels: scene.labels.map((l) => {
        const [x, y] = map([l.x, l.y]);
        return { ...l, x, y };
      }),
    });
  }

  function flip() {
    if (!scene) return;
    const o = scene.orient;
    const c = scene.crop;
    commit({
      orient: { a: -o.a, b: o.b, c: -o.c, d: o.d },
      crop: { ...c, x: W - (c.x + c.w) },
      strokes: scene.strokes.map((s) => ({ ...s, pts: s.pts.map(([x, y]): Pt => [W - x, y]) })),
      labels: scene.labels.map((l) => ({ ...l, x: W - l.x })),
    });
  }

  function setSquareCrop(on: boolean) {
    setSquare(on);
    if (!on || !scene) return;
    const c = scene.crop;
    const side = Math.min(c.w, c.h);
    commit({ ...scene, crop: { x: c.x + (c.w - side) / 2, y: c.y + (c.h - side) / 2, w: side, h: side } });
  }

  function addLabel() {
    if (!scene || !text.trim()) return;
    const id = Date.now();
    commit({
      ...scene,
      labels: [
        ...scene.labels,
        { id, text: text.trim(), color, x: scene.crop.x + scene.crop.w / 2, y: scene.crop.y + scene.crop.h / 2, size: Math.max(16, Math.min(scene.crop.w, scene.crop.h) * 0.08) },
      ],
    });
    setSelected(id);
    setText('');
  }

  // ---- drawing and moving text on the canvas ----
  function onDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!scene || mode === 'crop') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toImage(e);
    if (mode === 'draw') {
      drag.current = { kind: 'draw' };
      commit({ ...scene, strokes: [...scene.strokes, { color, size: brush / scale, pts: [p] }] });
      return;
    }
    const ctx = canvasRef.current!.getContext('2d')!;
    const hit = [...scene.labels].reverse().find((l) => {
      const b = labelBox(ctx, l);
      return p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;
    });
    setSelected(hit?.id ?? null);
    if (hit) {
      commit(scene);
      drag.current = { kind: 'label', id: hit.id, dx: p[0] - hit.x, dy: p[1] - hit.y };
    }
  }

  function onMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const d = drag.current;
    if (!d || !scene) return;
    const p = toImage(e);
    if (d.kind === 'draw') {
      const strokes = scene.strokes.slice();
      const last = strokes[strokes.length - 1]!;
      strokes[strokes.length - 1] = { ...last, pts: [...last.pts, p] };
      setScene({ ...scene, strokes });
    } else if (d.kind === 'label') {
      setScene({ ...scene, labels: scene.labels.map((l) => (l.id === d.id ? { ...l, x: p[0] - d.dx, y: p[1] - d.dy } : l)) });
    }
  }

  // ---- the crop frame ----
  function onCropDown(e: ReactPointerEvent<HTMLElement>, handle: string) {
    if (!scene) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    commit(scene);
    drag.current = { kind: 'crop', handle, start: [e.clientX, e.clientY], crop: scene.crop };
  }

  function onCropMove(e: ReactPointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.kind !== 'crop' || !scene) return;
    const dx = (e.clientX - d.start[0]) / scale;
    const dy = (e.clientY - d.start[1]) / scale;
    const min = Math.max(24, Math.min(W, H) * 0.05);
    let { x, y, w, h } = d.crop;
    if (d.handle === 'move') {
      x = Math.min(Math.max(0, x + dx), W - w);
      y = Math.min(Math.max(0, y + dy), H - h);
    } else {
      const left = d.handle.includes('w');
      const top = d.handle.includes('n');
      let nx = left ? Math.min(Math.max(0, x + dx), x + w - min) : x;
      let ny = top ? Math.min(Math.max(0, y + dy), y + h - min) : y;
      let nw = left ? x + w - nx : Math.min(Math.max(min, w + dx), W - x);
      let nh = top ? y + h - ny : Math.min(Math.max(min, h + dy), H - y);
      if (square) {
        const side = Math.min(nw, nh);
        if (left) nx += nw - side;
        if (top) ny += nh - side;
        nw = nh = side;
      }
      x = nx;
      y = ny;
      w = nw;
      h = nh;
    }
    setScene({ ...scene, crop: { x, y, w, h } });
  }

  const endDrag = () => {
    drag.current = null;
  };

  function undo() {
    setHistory((h) => {
      if (!h.length) return h;
      setScene(h[h.length - 1]!);
      return h.slice(0, -1);
    });
  }

  function reset() {
    if (!img) return;
    commit({ orient: IDENTITY, crop: { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, strokes: [], labels: [] });
    setSquare(false);
  }

  function deleteSelected() {
    if (!scene || selected === null) return;
    commit({ ...scene, labels: scene.labels.filter((l) => l.id !== selected) });
    setSelected(null);
  }

  function save() {
    if (!img || !scene) return;
    const c = scene.crop;
    const k = Math.min(1, MAX_SIDE / Math.max(c.w, c.h));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(c.w * k));
    cv.height = Math.max(1, Math.round(c.h * k));
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(k, 0, 0, k, -c.x * k, -c.y * k);
    drawScene(ctx, img, scene, W, H);
    const png = file.type === 'image/png';
    cv.toBlob(
      (blob) => {
        if (!blob) {
          toast(t.editor.failed, 'error');
          return;
        }
        const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
        onDone(new File([blob], `${base}.${png ? 'png' : 'jpg'}`, { type: blob.type }));
        onClose();
      },
      png ? 'image/png' : 'image/jpeg',
      0.92,
    );
  }

  const cropStyle = scene
    ? { left: (scene.crop.x - view.x) * scale, top: (scene.crop.y - view.y) * scale, width: scene.crop.w * scale, height: scene.crop.h * scale }
    : undefined;

  return createPortal(
    <div className="photo-editor" role="dialog" aria-label={t.editor.title}>
      <div className="pe-head">
        <button className="icon-btn" onClick={onClose} aria-label={t.common.close}>
          <X size={22} />
        </button>
        <div className="pe-title">{t.editor.title}</div>
        <button className="icon-btn" onClick={undo} disabled={!history.length} aria-label={t.editor.undo} title={t.editor.undo}>
          <Undo2 size={21} />
        </button>
        <button className="btn text small" onClick={reset}>
          {t.editor.reset}
        </button>
        <button className="btn primary small" onClick={save} disabled={!scene}>
          {t.editor.done}
        </button>
      </div>

      <div className="pe-stage" ref={stageRef}>
        {scene && scale > 0 && (
          <div className="pe-canvas-wrap" style={{ width: view.w * scale, height: view.h * scale }}>
            <canvas
              ref={canvasRef}
              className={`pe-canvas mode-${mode}`}
              style={{ width: view.w * scale, height: view.h * scale }}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
            {mode === 'crop' && (
              <div className="pe-crop" style={cropStyle} onPointerDown={(e) => onCropDown(e, 'move')} onPointerMove={onCropMove} onPointerUp={endDrag}>
                <i className="pe-grid" />
                {['nw', 'ne', 'sw', 'se'].map((hnd) => (
                  <span
                    key={hnd}
                    className={`pe-handle ${hnd}`}
                    onPointerDown={(e) => onCropDown(e, hnd)}
                    onPointerMove={onCropMove}
                    onPointerUp={endDrag}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="pe-tools">
        {mode === 'crop' && (
          <div className="pe-row">
            <button className={`pill${!square ? ' on' : ''}`} onClick={() => setSquareCrop(false)}>
              {t.editor.free}
            </button>
            <button className={`pill${square ? ' on' : ''}`} onClick={() => setSquareCrop(true)}>
              {t.editor.square}
            </button>
            <button className="icon-btn" onClick={rotate} aria-label={t.editor.rotate} title={t.editor.rotate}>
              <RotateCw size={21} />
            </button>
            <button className="icon-btn" onClick={flip} aria-label={t.editor.flip} title={t.editor.flip}>
              <FlipHorizontal2 size={21} />
            </button>
          </div>
        )}
        {mode !== 'crop' && (
          <div className="pe-row">
            {COLORS.map((c) => (
              <button
                key={c}
                className={`pe-color${color === c ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={c}
                onClick={() => {
                  setColor(c);
                  if (mode === 'text' && selected !== null && scene)
                    commit({ ...scene, labels: scene.labels.map((l) => (l.id === selected ? { ...l, color: c } : l)) });
                }}
              />
            ))}
            {mode === 'draw' &&
              BRUSHES.map((b) => (
                <button key={b} className={`pe-brush${brush === b ? ' on' : ''}`} onClick={() => setBrush(b)} aria-label={`${t.editor.brush} ${b}`}>
                  <i style={{ width: b + 2, height: b + 2 }} />
                </button>
              ))}
            {mode === 'text' && selected !== null && (
              <button className="icon-btn danger" onClick={deleteSelected} aria-label={t.editor.deleteText} title={t.editor.deleteText}>
                <Trash2 size={20} />
              </button>
            )}
          </div>
        )}
        {mode === 'text' && (
          <form
            className="pe-row pe-text"
            onSubmit={(e) => {
              e.preventDefault();
              addLabel();
            }}
          >
            <input value={text} maxLength={80} placeholder={t.editor.textPlaceholder} onChange={(e) => setText(e.target.value)} />
            <button className="btn small primary" disabled={!text.trim()}>
              {t.editor.addText}
            </button>
          </form>
        )}
        {mode === 'text' && scene && scene.labels.length > 0 && <small className="pe-hint">{t.editor.textHint}</small>}
        <div className="pe-modes">
          <button className={mode === 'crop' ? 'on' : ''} onClick={() => setMode('crop')}>
            <Crop size={20} />
            <span>{t.editor.crop}</span>
          </button>
          <button className={mode === 'draw' ? 'on' : ''} onClick={() => setMode('draw')}>
            <Pencil size={20} />
            <span>{t.editor.draw}</span>
          </button>
          <button className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
            <Type size={20} />
            <span>{t.editor.text}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
