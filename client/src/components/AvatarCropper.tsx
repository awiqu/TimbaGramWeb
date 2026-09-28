import { ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { t } from '../strings';
import { Modal } from './ui';

/** the square result, enough for a sharp avatar on any screen */
const OUT = 640;
/** stickers: the size Telegram uses, with transparency kept */
const STICKER_OUT = 512;

export interface CropOptions {
  /** a sticker: square frame, 512 px, transparent corners stay transparent */
  sticker?: boolean;
}
const MAX_ZOOM = 4;

interface View {
  /** image scale: screen px per image px */
  scale: number;
  /** image top-left corner inside the frame, px */
  x: number;
  y: number;
}

/**
 * Move and zoom the photo under a round frame, like Telegram's photo editor: drag with a finger
 * or the mouse, pinch, scroll or use the slider. The result is a square JPEG.
 */
function Cropper({ src, onDone, sticker }: { src: string; onDone: (blob: Blob | null) => void; sticker?: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState(300);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; dist: number; cx: number; cy: number } | null>(null);

  useEffect(() => {
    const fit = () => setSize(Math.round(Math.min(window.innerWidth - 64, 340)));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const minScale = natural ? Math.max(size / natural.w, size / natural.h) : 1;

  /** The photo always covers the whole frame. */
  const clamp = (v: View): View => {
    if (!natural) return v;
    const scale = Math.min(Math.max(v.scale, minScale), minScale * MAX_ZOOM);
    const w = natural.w * scale;
    const h = natural.h * scale;
    return { scale, x: Math.min(0, Math.max(size - w, v.x)), y: Math.min(0, Math.max(size - h, v.y)) };
  };

  // centred and filling the frame at first, and again when the frame changes size
  useEffect(() => {
    if (!natural) return;
    const scale = Math.max(size / natural.w, size / natural.h);
    setView({ scale, x: (size - natural.w * scale) / 2, y: (size - natural.h * scale) / 2 });
  }, [natural, size]);

  /** Zoom keeping the point (px, py) of the frame in place. */
  const zoomAt = (from: View, scale: number, px: number, py: number) =>
    clamp({ scale, x: px - ((px - from.x) * scale) / from.scale, y: py - ((py - from.y) * scale) / from.scale });

  const local = (e: { clientX: number; clientY: number }) => {
    const r = frameRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const startGesture = () => {
    const pts = [...pointers.current.values()];
    const [a, b] = pts;
    gesture.current = {
      view,
      dist: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
      cx: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      cy: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    frameRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    startGesture();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, local(e));
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const moved = { ...g.view, x: g.view.x + cx - g.cx, y: g.view.y + cy - g.cy };
    const [a, b] = pts;
    if (a && b && g.dist) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      setView(zoomAt(moved, g.view.scale * (dist / g.dist), cx, cy));
    } else {
      setView(clamp(moved));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size) startGesture();
    else gesture.current = null;
  };

  // wheel needs a non-passive listener to stop the page from scrolling
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      setView((v) => zoomAt(v, v.scale * Math.exp(-e.deltaY / 400), p.x, p.y));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const zoom = natural ? view.scale / minScale : 1;
  const setZoom = (z: number) => setView((v) => zoomAt(v, minScale * z, size / 2, size / 2));

  const save = () => {
    const img = imgRef.current;
    if (!img || !natural) return onDone(null);
    const out = sticker ? STICKER_OUT : OUT;
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    const side = size / view.scale;
    ctx.drawImage(img, -view.x / view.scale, -view.y / view.scale, side, side, 0, 0, out, out);
    // browsers without WebP encoding (old Safari) give PNG, which keeps transparency too
    if (sticker) canvas.toBlob((b) => onDone(b), 'image/webp', 0.92);
    else canvas.toBlob((b) => onDone(b), 'image/jpeg', 0.9);
  };

  return (
    <Modal
      title={sticker ? t.stickers.cropTitle : t.cropper.title}
      onClose={() => onDone(null)}
      className={`cropper-modal${sticker ? ' square' : ''}`}
      footer={
        <>
          <button className="btn text" onClick={() => onDone(null)}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={!natural} onClick={save}>
            {t.cropper.done}
          </button>
        </>
      }
    >
      <div
        ref={frameRef}
        className="cropper-frame"
        style={{ width: size, height: size }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          ref={imgRef}
          src={src}
          alt=""
          draggable={false}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={
            natural
              ? { width: natural.w * view.scale, height: natural.h * view.scale, transform: `translate(${view.x}px, ${view.y}px)` }
              : { visibility: 'hidden' }
          }
        />
        <div className="cropper-mask" />
      </div>
      <div className="cropper-zoom">
        <button className="icon-btn" onClick={() => setZoom(Math.max(1, zoom / 1.25))} aria-label={t.cropper.zoomOut}>
          <ZoomOut size={20} />
        </button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          aria-label={t.cropper.zoom}
        />
        <button className="icon-btn" onClick={() => setZoom(Math.min(MAX_ZOOM, zoom * 1.25))} aria-label={t.cropper.zoomIn}>
          <ZoomIn size={20} />
        </button>
      </div>
      <small className="muted-text cropper-hint">{t.cropper.hint}</small>
    </Modal>
  );
}

/** Opens the editor over the app; resolves with the square photo, or null when cancelled. */
export function cropAvatar(file: File, opts: CropOptions = {}): Promise<Blob | null> {
  return new Promise((resolve) => {
    const src = URL.createObjectURL(file);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (blob: Blob | null) => {
      root.unmount();
      host.remove();
      URL.revokeObjectURL(src);
      resolve(blob);
    };
    root.render(<Cropper src={src} onDone={done} sticker={opts.sticker} />);
  });
}
