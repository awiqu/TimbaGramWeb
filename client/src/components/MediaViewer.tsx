import type { FileDTO } from '@timba/shared';
import { ChevronLeft, ChevronRight, Copy, Download, Forward, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fileUrl } from '../lib/api';
import { fullName, viewerDate } from '../lib/format';
import { canCopyImage, copyImage } from '../lib/clipboard';
import { toast, useStore } from '../store';
import { t } from '../strings';
import ForwardDialog from './ForwardDialog';
import { Avatar } from './ui';
import VideoPlayer from './VideoPlayer';

/** Who sent the file and when: the line under the picture. */
export interface ViewerMeta {
  senderId?: number | null;
  senderName?: string;
  at?: number;
  chatId?: number;
  messageId?: number;
}

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.6;

interface Gesture {
  pts: Map<number, { x: number; y: number }>;
  mode: 'idle' | 'swipe' | 'dismiss' | 'pan' | 'pinch';
  sx: number;
  sy: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  lx: number;
  ly: number;
  lt: number;
  base: { x: number; y: number; s: number };
  d0: number;
  s0: number;
  c0: { x: number; y: number };
  tap: { t: number; x: number; y: number };
  tapTimer: ReturnType<typeof setTimeout> | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function PhotoSlide({ f }: { f: FileDTO }) {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <>
      {f.hasThumb && <img className="viewer-ph" src={fileUrl(f.id, { thumb: true })} alt="" draggable={false} />}
      <img
        ref={(el) => {
          if (el?.complete && el.naturalWidth) setLoaded(true);
        }}
        className={`viewer-zoom${loaded ? ' on' : ''}`}
        src={fileUrl(f.id, { preview: true })}
        alt=""
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={() => setBroken(true)}
      />
      {!loaded && !broken && <div className="viewer-wait" />}
    </>
  );
}

export default function MediaViewer({
  files,
  index,
  meta,
  onClose,
}: {
  files: FileDTO[];
  index: number;
  meta?: (ViewerMeta | undefined)[];
  onClose: () => void;
}) {
  const last = files.length - 1;
  const [i, setI] = useState(() => clamp(index, 0, Math.max(last, 0)));
  // the list may shrink while the viewer is open (a message was deleted)
  const cur = Math.min(i, last);
  const f = files[cur];
  const m = meta?.[cur];
  const users = useStore((s) => s.users);

  const [chrome, setChrome] = useState(true);
  const [closing, setClosing] = useState(false);
  const [forwarding, setForwarding] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const zoom = useRef({ s: 1, x: 0, y: 0 });
  const closeCb = useRef(onClose);
  closeCb.current = onClose;
  const g = useRef<Gesture>({
    pts: new Map(),
    mode: 'idle',
    sx: 0,
    sy: 0,
    dx: 0,
    dy: 0,
    vx: 0,
    vy: 0,
    lx: 0,
    ly: 0,
    lt: 0,
    base: { x: 0, y: 0, s: 1 },
    d0: 1,
    s0: 1,
    c0: { x: 0, y: 0 },
    tap: { t: 0, x: 0, y: 0 },
    tapTimer: null,
  });
  const isVideo = f?.kind === 'video';

  // ---------- placing the pieces (straight on the DOM: these change every frame of a gesture) ----------
  const place = useCallback(
    (dx = 0, dy = 0, scale = 1, animate = false) => {
      const el = track.current;
      if (!el) return;
      el.style.transition = animate ? `transform 0.38s ${EASE}` : 'none';
      el.style.transform = `translate3d(calc(${-cur * 100}% + ${dx}px), ${dy}px, 0) scale(${scale})`;
    },
    [cur],
  );

  const fade = (v: number) => root.current?.style.setProperty('--fade', String(v));

  const activeImg = useCallback(
    () => track.current?.querySelector<HTMLImageElement>(`[data-idx="${cur}"] .viewer-zoom`) ?? null,
    [cur],
  );

  const applyZoom = useCallback(
    (animate = false) => {
      const img = activeImg();
      if (!img) return;
      const z = zoom.current;
      img.style.transition = animate ? `transform 0.3s ${EASE}` : 'none';
      img.style.transform = z.s === 1 && !z.x && !z.y ? '' : `translate3d(${z.x}px, ${z.y}px, 0) scale(${z.s})`;
      stage.current?.classList.toggle('zoomed', z.s > 1.02);
    },
    [activeImg],
  );

  /** How far a zoomed picture may be moved before its edge leaves the screen. */
  const limits = useCallback(() => {
    const img = activeImg();
    const st = stage.current;
    if (!img || !st) return { x: 0, y: 0 };
    const nw = img.naturalWidth || img.clientWidth;
    const nh = img.naturalHeight || img.clientHeight;
    const fit = Math.min(img.clientWidth / nw, img.clientHeight / nh);
    const s = zoom.current.s;
    return {
      x: Math.max(0, (nw * fit * s - st.clientWidth) / 2),
      y: Math.max(0, (nh * fit * s - st.clientHeight) / 2),
    };
  }, [activeImg]);

  const clampPan = useCallback(() => {
    const z = zoom.current;
    const l = limits();
    z.x = clamp(z.x, -l.x, l.x);
    z.y = clamp(z.y, -l.y, l.y);
  }, [limits]);

  /** Zoom to `s`, keeping the point (cx, cy), counted from the middle of the screen, where it is. */
  const zoomAt = useCallback(
    (s: number, cx: number, cy: number, animate: boolean) => {
      const z = zoom.current;
      const ns = clamp(s, 1, MAX_ZOOM);
      z.x = cx - ((cx - z.x) * ns) / z.s;
      z.y = cy - ((cy - z.y) * ns) / z.s;
      z.s = ns;
      if (ns === 1) {
        z.x = 0;
        z.y = 0;
      } else clampPan();
      applyZoom(animate);
    },
    [applyZoom, clampPan],
  );

  // a new slide: the track slides over, whatever was zoomed settles back
  const first = useRef(true);
  useLayoutEffect(() => {
    zoom.current = { s: 1, x: 0, y: 0 };
    stage.current?.classList.remove('zoomed');
    track.current?.querySelectorAll<HTMLElement>('.viewer-zoom').forEach((el) => {
      el.style.transition = `transform 0.3s ${EASE}`;
      el.style.transform = '';
    });
    place(0, 0, 1, !first.current);
    first.current = false;
    setChrome(true);
  }, [cur, place]);

  const close = useCallback(
    (flyTo?: number) => {
      if (closingRef.current) return;
      closingRef.current = true;
      setClosing(true);
      if (flyTo !== undefined) place(0, flyTo, 0.88, true);
      fade(0);
      if (document.fullscreenElement) void document.exitFullscreen();
      setTimeout(() => closeCb.current(), 230);
    },
    [place],
  );

  const go = useCallback(
    (d: number) => {
      if (closingRef.current) return;
      setI(clamp(cur + d, 0, last));
    },
    [cur, last],
  );

  useEffect(() => {
    if (!files.length) onClose();
  }, [files.length, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (forwarding || document.fullscreenElement) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, go, forwarding]);

  // the wheel (and a pinch on a trackpad) zooms a picture around the pointer
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (isVideo) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = Math.exp((-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)));
      zoomAt(zoom.current.s * factor, e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2, false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isVideo, zoomAt]);

  useEffect(
    () => () => {
      const s = g.current;
      if (s.tapTimer) clearTimeout(s.tapTimer);
    },
    [],
  );

  // ---------- gestures ----------
  const center = (e: { clientX: number; clientY: number }) => {
    const rect = stage.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (closingRef.current) return;
    const s = g.current;
    s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (s.pts.size === 1) {
      s.mode = 'idle';
      s.sx = e.clientX;
      s.sy = e.clientY;
      s.dx = s.dy = s.vx = s.vy = 0;
      s.lx = e.clientX;
      s.ly = e.clientY;
      s.lt = performance.now();
      s.base = { ...zoom.current };
    } else if (s.pts.size === 2 && !isVideo) {
      const [a, b] = [...s.pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
      s.mode = 'pinch';
      s.d0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      s.s0 = zoom.current.s;
      s.c0 = center({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      s.base = { ...zoom.current };
      root.current?.classList.add('dragging');
      stage.current?.setPointerCapture(e.pointerId);
      if (s.tapTimer) clearTimeout(s.tapTimer);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s.pts.has(e.pointerId)) return;
    s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (s.mode === 'pinch') {
      if (s.pts.size < 2) return;
      const [a, b] = [...s.pts.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const c = center({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      const z = zoom.current;
      // a little below 1 is allowed while the fingers are down: it settles back on release
      const ns = clamp((s.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / s.d0, 0.7, MAX_ZOOM);
      const k = ns / s.s0;
      z.s = ns;
      z.x = c.x - k * (s.c0.x - s.base.x);
      z.y = c.y - k * (s.c0.y - s.base.y);
      applyZoom(false);
      return;
    }
    if (s.pts.size > 1) return;

    let dx = e.clientX - s.sx;
    let dy = e.clientY - s.sy;
    if (s.mode === 'idle') {
      if (Math.hypot(dx, dy) < 8) return;
      s.mode = zoom.current.s > 1.02 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'dismiss';
      stage.current?.setPointerCapture(e.pointerId);
      root.current?.classList.add('dragging');
      if (s.tapTimer) clearTimeout(s.tapTimer);
      // count from here, so the picture does not jump by the slack of the threshold
      s.sx = e.clientX;
      s.sy = e.clientY;
      s.base = { ...zoom.current };
      dx = dy = 0;
    }

    const now = performance.now();
    const dt = now - s.lt;
    if (dt > 0) {
      s.vx = 0.7 * s.vx + 0.3 * ((e.clientX - s.lx) / dt);
      s.vy = 0.7 * s.vy + 0.3 * ((e.clientY - s.ly) / dt);
    }
    s.lx = e.clientX;
    s.ly = e.clientY;
    s.lt = now;

    if (s.mode === 'swipe') {
      const edge = (cur === 0 && dx > 0) || (cur === last && dx < 0);
      s.dx = edge ? dx / 3 : dx;
      place(s.dx, 0, 1);
    } else if (s.mode === 'dismiss') {
      s.dx = dx;
      s.dy = dy;
      const p = Math.min(1, Math.abs(dy) / ((stage.current?.clientHeight ?? 600) * 0.45));
      place(dx * 0.4, dy, 1 - p * 0.12);
      fade(1 - p * 0.9);
    } else if (s.mode === 'pan') {
      const z = zoom.current;
      z.x = s.base.x + dx;
      z.y = s.base.y + dy;
      clampPan();
      applyZoom(false);
    }
  };

  /** Is the point on the picture itself (and not on the black around it)? */
  const onPicture = (x: number, y: number) => {
    const img = activeImg();
    if (!img) return false;
    const r = img.getBoundingClientRect();
    const nw = img.naturalWidth || r.width;
    const nh = img.naturalHeight || r.height;
    const fit = Math.min(r.width / nw, r.height / nh);
    const w = nw * fit;
    const h = nh * fit;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return Math.abs(x - cx) <= w / 2 && Math.abs(y - cy) <= h / 2;
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const s = g.current;
    s.pts.delete(e.pointerId);

    if (s.mode === 'pinch') {
      if (s.pts.size >= 2) return;
      if (zoom.current.s < 1.05) zoomAt(1, 0, 0, true);
      else {
        clampPan();
        applyZoom(true);
      }
      const rest = [...s.pts.values()][0];
      if (rest) {
        // one finger stays: it pans the zoomed picture
        s.mode = 'pan';
        s.sx = rest.x;
        s.sy = rest.y;
        s.base = { ...zoom.current };
      } else {
        s.mode = 'idle';
        root.current?.classList.remove('dragging');
      }
      return;
    }
    if (s.pts.size > 0) return;

    root.current?.classList.remove('dragging');
    const mode = s.mode;
    s.mode = 'idle';

    if (mode === 'swipe') {
      const w = stage.current?.clientWidth ?? 360;
      if ((s.dx < -w * 0.18 || s.vx < -0.5) && cur < last) setI(cur + 1);
      else if ((s.dx > w * 0.18 || s.vx > 0.5) && cur > 0) setI(cur - 1);
      else place(0, 0, 1, true);
    } else if (mode === 'dismiss') {
      if (e.type !== 'pointercancel' && (Math.abs(s.dy) > 110 || Math.abs(s.vy) > 0.7)) {
        close(Math.sign(s.dy || s.vy) * window.innerHeight * 0.45);
      } else {
        place(0, 0, 1, true);
        fade(1);
      }
    } else if (mode === 'idle' && e.type !== 'pointercancel' && !isVideo) {
      // a tap: black around the picture closes it with the mouse, a double tap zooms, one tap hides the bars
      if (e.pointerType === 'mouse' && zoom.current.s <= 1.02 && !onPicture(e.clientX, e.clientY)) {
        close();
        return;
      }
      const now = Date.now();
      const tp = s.tap;
      if (now - tp.t < 280 && Math.hypot(e.clientX - tp.x, e.clientY - tp.y) < 32) {
        if (s.tapTimer) clearTimeout(s.tapTimer);
        s.tap.t = 0;
        const c = center(e);
        if (zoom.current.s > 1.05) zoomAt(1, 0, 0, true);
        else zoomAt(DOUBLE_TAP_ZOOM, c.x, c.y, true);
      } else {
        s.tap = { t: now, x: e.clientX, y: e.clientY };
        s.tapTimer = setTimeout(() => setChrome((v) => !v), 250);
      }
    }
  };

  if (!f) return null;

  const sender = m?.senderId != null ? users[m.senderId] : undefined;
  const author = sender ? fullName(sender) : m?.senderName;
  const canForward = !!m?.chatId && !!m.messageId && m.messageId > 0;

  return createPortal(
    <div ref={root} className={`viewer${chrome ? '' : ' nochrome'}${closing ? ' closing' : ''}`}>
      <div className="viewer-bg" />
      <div
        ref={stage}
        className="viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => isVideo && e.preventDefault()}
      >
        <div ref={track} className="viewer-track">
          {files.map((file, idx) =>
            Math.abs(idx - cur) > 1 ? null : (
              <div key={file.id} className="viewer-slide" data-idx={idx} style={{ left: `${idx * 100}%` }}>
                {file.kind === 'video' ? (
                  idx === cur ? (
                    <VideoPlayer
                      key={file.id}
                      src={fileUrl(file.id)}
                      poster={file.hasThumb ? fileUrl(file.id, { thumb: true }) : undefined}
                      durationHint={file.duration}
                      onUiChange={setChrome}
                    />
                  ) : (
                    file.hasThumb && <img className="viewer-ph" src={fileUrl(file.id, { thumb: true })} alt="" draggable={false} />
                  )
                ) : (
                  <PhotoSlide f={file} />
                )}
              </div>
            ),
          )}
        </div>
      </div>

      <div className="viewer-top">
        <button className="viewer-round" onClick={() => close()} aria-label={t.common.close}>
          <X size={24} />
        </button>
        <span className="viewer-count">{t.viewer.counter(cur + 1, files.length)}</span>
        <span className="viewer-top-gap" />
      </div>

      {cur > 0 && (
        <button className="viewer-nav left" onClick={() => go(-1)} aria-label="‹">
          <ChevronLeft size={30} />
        </button>
      )}
      {cur < last && (
        <button className="viewer-nav right" onClick={() => go(1)} aria-label="›">
          <ChevronRight size={30} />
        </button>
      )}

      <div className="viewer-bottom">
        {author || m?.at ? (
          <div className="viewer-author">
            {sender ? (
              <Avatar id={sender.id} name={author ?? ''} fileId={sender.avatarFileId} size={40} />
            ) : (
              <Avatar id={m?.senderId ?? 0} name={author ?? t.viewer.unknownAuthor} size={40} />
            )}
            <div className="viewer-author-text">
              <b>{author ?? t.viewer.unknownAuthor}</b>
              {m?.at ? <span>{viewerDate(m.at)}</span> : null}
            </div>
          </div>
        ) : (
          <span />
        )}
        <div className="viewer-actions">
          {canForward && (
            <button className="viewer-act" onClick={() => setForwarding(true)} aria-label={t.viewer.forward}>
              <Forward size={24} />
            </button>
          )}
          {f.kind === 'photo' && canCopyImage() && (
            <button
              className="viewer-act"
              onClick={async () => toast((await copyImage(fileUrl(f.id))) ? t.viewer.copied : t.common.copyFailed)}
              aria-label={t.viewer.copy}
              title={t.viewer.copy}
            >
              <Copy size={22} />
            </button>
          )}
          <a className="viewer-act" href={fileUrl(f.id, { download: true })} download={f.name} aria-label={t.viewer.download}>
            <Download size={24} />
          </a>
        </div>
      </div>

      {forwarding && canForward && (
        <ForwardDialog fromChatId={m!.chatId!} ids={[m!.messageId!]} onClose={() => setForwarding(false)} onDone={() => close()} />
      )}
    </div>,
    document.body,
  );
}
