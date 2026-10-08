import type { LinkPreviewDTO, MessageDTO } from '@timba/shared';
import { useEffect, useState } from 'react';
import { ApiError, get } from './api';

const LINK_RE = /\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/;

/** The link a message shows a card for: the first one in a plain text message (not in code or a spoiler, not one of our own pages). */
export function previewTarget(msg: Pick<MessageDTO, 'id' | 'kind' | 'text' | 'attachments'>): string | null {
  if (msg.kind !== 'text' || msg.id < 0 || msg.attachments.length || !msg.text.includes('http')) return null;
  // a card would give away what a spoiler hides
  const m = LINK_RE.exec(msg.text.replace(/```[\s\S]*?```|`[^`\n]*`|\|\|[\s\S]+?\|\|/g, ' '));
  const url = m?.[1] ?? m?.[2];
  if (!url || url.startsWith(`${location.origin}/`)) return null;
  return url;
}

const done = new Map<string, LinkPreviewDTO | null>();
const waiting = new Map<string, Promise<LinkPreviewDTO | null>>();

// a chat opens with many links at once: a few requests at a time, the server is gentle too
let running = 0;
const queue: (() => void)[] = [];
function limited<T>(job: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      running++;
      job()
        .then(resolve, reject)
        .finally(() => {
          running--;
          queue.shift()?.();
        });
    };
    if (running < 3) run();
    else queue.push(run);
  });
}

async function load(url: string, tries = 2): Promise<LinkPreviewDTO | null> {
  try {
    return (await limited(() => get<{ preview: LinkPreviewDTO | null }>(`/api/link-preview?url=${encodeURIComponent(url)}`))).preview;
  } catch (e) {
    // "too many at once": try again a little later, otherwise no card this time (and no memory of it)
    if (e instanceof ApiError && e.status === 429 && tries > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      return load(url, tries - 1);
    }
    throw e;
  }
}

/** The card for a link; null until it is known, and when the page has nothing to show. */
export function useLinkPreview(url: string | null): LinkPreviewDTO | null {
  const [card, setCard] = useState<LinkPreviewDTO | null>(url ? (done.get(url) ?? null) : null);
  useEffect(() => {
    if (!url) return setCard(null);
    if (done.has(url)) return setCard(done.get(url) ?? null);
    let alive = true;
    let job = waiting.get(url);
    if (!job) {
      job = load(url).then(
        (p) => {
          done.set(url, p);
          waiting.delete(url);
          return p;
        },
        () => {
          waiting.delete(url);
          return null;
        },
      );
      waiting.set(url, job);
    }
    void job.then((p) => alive && setCard(p));
    return () => {
      alive = false;
    };
  }, [url]);
  return card;
}
