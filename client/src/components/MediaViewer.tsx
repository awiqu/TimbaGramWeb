import type { FileDTO } from '@timba/shared';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fileUrl } from '../lib/api';
import { t } from '../strings';

export default function MediaViewer({
  files,
  index,
  onClose,
}: {
  files: FileDTO[];
  index: number;
  onClose: () => void;
}) {
  const [i, setI] = useState(index);
  // the list may shrink while the viewer is open (a message was deleted)
  const f = files[Math.min(i, files.length - 1)];
  const touch = useRef<{ x: number; y: number } | null>(null);

  const prev = () => setI((v) => Math.max(0, v - 1));
  const next = () => setI((v) => Math.min(files.length - 1, v + 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!f) return null;
  return createPortal(
    <div
      className="viewer"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      // dragging the seek bar of a video must not turn the page
      onTouchStart={(e) => (touch.current = (e.target as HTMLElement).tagName === 'VIDEO' ? null : { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY })}
      onTouchEnd={(e) => {
        const s = touch.current;
        if (!s) return;
        const dx = e.changedTouches[0]!.clientX - s.x;
        const dy = e.changedTouches[0]!.clientY - s.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? next : prev)();
        else if (dy > 100 && Math.abs(dy) > Math.abs(dx)) onClose();
        touch.current = null;
      }}
    >
      <div className="viewer-top">
        <span className="viewer-count">{files.length > 1 ? t.viewer.counter(i + 1, files.length) : ''}</span>
        <a className="icon-btn light" href={fileUrl(f.id, { download: true })} download={f.name} aria-label={t.viewer.download}>
          <Download size={22} />
        </a>
        <button className="icon-btn light" onClick={onClose} aria-label={t.common.close}>
          <X size={24} />
        </button>
      </div>
      {i > 0 && (
        <button className="viewer-nav left" onClick={prev}>
          <ChevronLeft size={32} />
        </button>
      )}
      {f.kind === 'video' ? (
        <video key={f.id} className="viewer-media" src={fileUrl(f.id)} controls autoPlay playsInline />
      ) : (
        <img key={f.id} className="viewer-media" src={fileUrl(f.id)} alt="" />
      )}
      {i < files.length - 1 && (
        <button className="viewer-nav right" onClick={next}>
          <ChevronRight size={32} />
        </button>
      )}
    </div>,
    document.body,
  );
}
