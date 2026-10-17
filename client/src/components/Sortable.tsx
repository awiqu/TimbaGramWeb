import { GripVertical } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../strings';

/**
 * A list whose rows are reordered by dragging their handle (a finger or a mouse), with the other rows making room
 * while one is carried. The order is kept here during the drag and handed over once, on the drop; the arrow keys
 * on a focused handle move a row one place as well.
 *
 * The moving is done on the elements themselves (transforms), not through React state, so a drag costs no re-render
 * per pointer move and stays smooth on a phone.
 */
export interface DragHandleProps {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  tabIndex: number;
  role: 'button';
  'aria-label': string;
  style: CSSProperties;
}

interface Drag<T> {
  id: T;
  from: number;
  over: number;
  items: HTMLElement[];
  rects: DOMRect[];
  startY: number;
  y: number;
  scroller: HTMLElement | null;
  startScroll: number;
  raf: number;
}

const SHIFT_MS = 180;

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

function moved<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
}

export function Sortable<T extends string | number>({
  ids,
  onReorder,
  render,
  className,
}: {
  ids: T[];
  /** the whole new order; a rejected promise puts the rows back */
  onReorder: (order: T[]) => void | Promise<void>;
  render: (id: T, drag: { handle: DragHandleProps; dragging: boolean }) => ReactNode;
  className?: string;
}) {
  const [order, setOrder] = useState<T[]>(ids);
  const [dragging, setDragging] = useState<T | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag<T> | null>(null);
  const live = useRef({ order, ids, onReorder });
  live.current = { order, ids, onReorder };
  const idsKey = ids.join(',');

  // the parent's order wins whenever nothing is being carried
  useEffect(() => {
    if (!drag.current) setOrder(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  // the drag logic lives in one object made once: it reads the latest props through `live`, so the listeners
  // added to the window are always the same functions and can be removed again
  const engine = useRef<{
    start: (id: T) => (e: ReactPointerEvent<HTMLElement>) => void;
    key: (id: T) => (e: KeyboardEvent<HTMLElement>) => void;
    stop: (commit: boolean) => void;
  } | null>(null);
  if (!engine.current) {
    const apply = () => {
      const d = drag.current;
      if (!d) return;
      const me = d.rects[d.from]!;
      const first = d.rects[0]!;
      const last = d.rects[d.rects.length - 1]!;
      const scrolled = (d.scroller?.scrollTop ?? 0) - d.startScroll;
      // the carried row stays inside the list
      const lo = first.top - me.top;
      const hi = last.bottom - me.bottom;
      const dy = Math.min(Math.max(d.y - d.startY + scrolled, lo), hi);
      const center = me.top + me.height / 2 + dy;
      let over = d.from;
      d.rects.forEach((r, i) => {
        const c = r.top + r.height / 2;
        if (i > d.from && center > c) over = Math.max(over, i);
        if (i < d.from && center < c) over = Math.min(over, i);
      });
      // pushed against the end of the list: the row is at the end (its centre then only equals the last row's)
      if (dy >= hi - 1) over = d.rects.length - 1;
      else if (dy <= lo + 1) over = 0;
      d.over = over;
      // the room the carried row leaves: its own height and the gap below (or above) it
      const next = d.rects[d.from + 1];
      const prev = d.rects[d.from - 1];
      const gap = next ? next.top - me.bottom : prev ? me.top - prev.bottom : 0;
      const slot = me.height + Math.max(0, gap);
      d.items.forEach((el, i) => {
        if (i === d.from) {
          el.style.transform = `translateY(${dy}px)`;
          return;
        }
        const shift = i > d.from && i <= over ? -slot : i < d.from && i >= over ? slot : 0;
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      d.y = e.clientY;
      apply();
    };

    // near the edge of the scrolling area the list scrolls by itself
    const loop = () => {
      const d = drag.current;
      if (!d) return;
      if (d.scroller) {
        const r = d.scroller.getBoundingClientRect();
        const edge = 56;
        let v = 0;
        if (d.y < r.top + edge) v = -Math.ceil(((r.top + edge - d.y) / edge) * 14);
        else if (d.y > r.bottom - edge) v = Math.ceil(((d.y - (r.bottom - edge)) / edge) * 14);
        if (v) {
          d.scroller.scrollTop += v;
          apply();
        }
      }
      d.raf = requestAnimationFrame(loop);
    };

    const stop = (commit: boolean) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      cancelAnimationFrame(d.raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      d.items.forEach((el) => {
        el.style.transform = '';
        el.style.transition = '';
        el.style.zIndex = '';
      });
      setDragging(null);
      if (commit && d.over !== d.from) {
        const next = moved(live.current.order, d.from, d.over);
        setOrder(next);
        void Promise.resolve(live.current.onReorder(next)).catch(() => setOrder(live.current.ids));
      }
    };
    const onUp = () => stop(true);
    const onCancel = () => stop(false);

    engine.current = {
      stop,
      start: (id) => (e) => {
        const root = box.current;
        if (!root || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
        e.preventDefault();
        const items = live.current.order.map((x) => root.querySelector<HTMLElement>(`[data-sid="${CSS.escape(String(x))}"]`)!);
        if (items.some((el) => !el)) return;
        const from = live.current.order.indexOf(id);
        const scroller = scrollParent(root);
        drag.current = {
          id,
          from,
          over: from,
          items,
          rects: items.map((el) => el.getBoundingClientRect()),
          startY: e.clientY,
          y: e.clientY,
          scroller,
          startScroll: scroller?.scrollTop ?? 0,
          raf: 0,
        };
        items.forEach((el, i) => {
          el.style.transition = i === from ? 'none' : `transform ${SHIFT_MS}ms var(--ease)`;
          if (i === from) el.style.zIndex = '5';
        });
        try {
          navigator.vibrate?.(8);
        } catch {
          /* not supported */
        }
        setDragging(id);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        drag.current.raf = requestAnimationFrame(loop);
      },
      key: (id) => (e) => {
        const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (!step) return;
        e.preventDefault();
        const cur = live.current.order;
        const from = cur.indexOf(id);
        const to = from + step;
        if (to < 0 || to >= cur.length) return;
        const next = moved(cur, from, to);
        setOrder(next);
        void Promise.resolve(live.current.onReorder(next)).catch(() => setOrder(live.current.ids));
      },
    };
  }

  useEffect(() => () => engine.current?.stop(false), []);

  const handle = (id: T): DragHandleProps => ({
    onPointerDown: engine.current!.start(id),
    onKeyDown: engine.current!.key(id),
    tabIndex: 0,
    role: 'button',
    'aria-label': t.common.reorder,
    // a finger on the handle drags the row, it does not scroll the page
    style: { touchAction: 'none', cursor: 'grab' },
  });

  return (
    <div ref={box} className={`sortable${className ? ` ${className}` : ''}`}>
      {order.map((id) => (
        <div key={id} data-sid={id} className={`sortable-item${dragging === id ? ' dragging' : ''}`}>
          {render(id, { handle: handle(id), dragging: dragging === id })}
        </div>
      ))}
    </div>
  );
}

/** The grip on the right of a row: what the user takes hold of. */
export function DragGrip({ handle }: { handle: DragHandleProps }) {
  return (
    <span className="drag-grip" {...handle}>
      <GripVertical size={22} />
    </span>
  );
}
