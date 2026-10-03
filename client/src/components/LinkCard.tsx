import type { LinkPreviewDTO } from '@timba/shared';
import { useState } from 'react';
import { API_BASE } from '../lib/api';

/** The card under a message with a link: site, title, text and picture — a click opens the page. */
export default function LinkCard({ preview }: { preview: LinkPreviewDTO }) {
  const [broken, setBroken] = useState(false);
  const { image } = preview;
  return (
    <a
      className="link-card"
      href={preview.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={(e) => e.stopPropagation()}
    >
      <span className="link-card-site">{preview.siteName}</span>
      {preview.title && <b className="link-card-title">{preview.title}</b>}
      {preview.description && <span className="link-card-desc">{preview.description}</span>}
      {image && !broken && (
        <img
          className="link-card-img"
          src={`${API_BASE}/api/link-preview/image/${image.id}`}
          width={image.width}
          height={image.height}
          style={{ aspectRatio: `${image.width} / ${image.height}` }}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setBroken(true)}
        />
      )}
    </a>
  );
}
