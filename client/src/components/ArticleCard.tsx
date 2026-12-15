import { createElement, Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  notebookTables,
  stripFormatting,
  type ChannelArticle,
  type MessageDTO,
  type ReaderNode,
} from '@timba/shared';
import { ArrowDownToLine, ArrowUpRight, BookOpen, ChevronRight, Minus, Plus, X } from 'lucide-react';
import { fileUrl, get } from '../lib/api';
import { useStore } from '../store';
import { t } from '../strings';
import { ReactionChips, QuickReactions } from './Reactions';
import '../styles/article.css';

type Props = {
  msg: MessageDTO;
  canReact: boolean;
  onReact: (msg: MessageDTO, emoji: string) => void;
  onComments?: (msg: MessageDTO) => void;
  renderText: (text: string) => ReactNode;
};
const a = t.article;
function displayNode(node: ReaderNode, images: string[], key: number): ReactNode {
  if (typeof node === 'string') return node;
  if (node.tag === 'img') {
    const id = images[node.image ?? -1];
    return id ? <img key={key} alt="" src={fileUrl(id)} loading="lazy" /> : null;
  }
  const structural = /^(table|thead|tbody|tfoot|tr)$/.test(node.tag);
  const children = node.children?.map((child, i) =>
    structural && typeof child === 'string' && !child.trim() ? null : displayNode(child, images, i),
  );
  if (node.tag === 'table')
    return (
      <div className="story-table" key={key} tabIndex={0} role="region" aria-label={a.table}>
        <table>{children}</table>
      </div>
    );
  if (node.tag === 'td' || node.tag === 'th')
    return createElement(node.tag, { key, colSpan: node.colSpan, rowSpan: node.rowSpan }, children);

  if (node.tag === 'a' && node.href && /^https?:\/\//i.test(node.href))
    return (
      <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  if (
    !/^(p|div|section|h[2-6]|b|strong|i|em|s|del|u|ul|ol|li|blockquote|pre|code|br|hr|caption|thead|tbody|tfoot|tr|figure|figcaption|sup|sub)$/.test(
      node.tag,
    )
  )
    return <Fragment key={key}>{children}</Fragment>;
  return createElement(node.tag, { key }, node.tag === 'br' || node.tag === 'hr' ? undefined : children);
}

export function ArticleCard(props: Props) {
  const { msg } = props;
  const [open, setOpen] = useState(false);
  const channel = useStore((s) => s.chats[msg.chatId]?.title);
  const text = stripFormatting(msg.text).trim();
  const first = text.split('\n')[0];
  const title =
    msg.article?.title || (first.length <= 110 ? first : first.slice(0, 95).replace(/\s+\S*$/, '') + '…');
  const summary = msg.article?.description ?? text.slice(title.replace(/…$/, '').length).trim();
  const cover = msg.article ? msg.article.cover : msg.attachments[0]?.id;
  const minutes = Math.max(1, Math.ceil((msg.article?.words ?? text.split(/\s+/).length) / 200));
  const meta = [msg.article?.source || channel, minutes + ' ' + a.reading].filter(Boolean).join(' · ');
  return (
    <>
      <button
        type="button"
        className="story-card"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {cover && (
          <img
            key={cover}
            className="story-cover"
            loading="lazy"
            src={fileUrl(cover, { preview: true })}
            alt=""
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
        <span className="story-heading">{title}</span>
        {!!summary && <span className="story-summary">{summary}</span>}
        <span className="story-meta">
          <BookOpen size={14} />
          {meta}
        </span>
        <span className="story-open">
          {a.read}
          <ChevronRight size={17} />
        </span>
      </button>
      {open && createPortal(<Reader {...props} meta={meta} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Reader({
  msg,
  meta,
  close,
  onReact,
  onComments,
  canReact,
  renderText,
}: Props & { meta: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const progress = useRef<HTMLProgressElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<ChannelArticle>();
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [size, setSize] = useState(() =>
    Math.max(15, Math.min(30, Number(localStorage.getItem('tg-reader-size')) || 19)),
  );
  const feed = useStore((s) => s.messages[msg.chatId]?.items);
  const item = msg.article?.item;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!item) return;
    let active = true;
    fail(false);
    get<ChannelArticle>('/api/messages/' + msg.id + '/article')
      .then((x) => {
        if (active) setData(x);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [msg.id, item, attempt]);
  const followEnd = useRef(false);
  function goToEnd() {
    const el = scroll.current;
    if (!el) return;
    followEnd.current = true;
    el.scrollTop = el.scrollHeight;
    update();
  }
  function update() {
    const el = scroll.current;
    if (!el || !progress.current) return;
    const range = el.scrollHeight - el.clientHeight;
    progress.current.value = range > 0 ? el.scrollTop / range : 1;
  }
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (followEnd.current) goToEnd();
      else update();
    });
    observer.observe(scroll.current!);
    observer.observe(scroll.current!.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  function resize(delta: number) {
    const next = Math.max(15, Math.min(30, size + delta));
    setSize(next);
    localStorage.setItem('tg-reader-size', String(next));
  }
  const messages = data?.messages ?? [msg];
  const doc = data?.document;
  const notebook =
    data?.url && URL.canParse(data.url) && /(^|\.)notebookcheck\.net$/i.test(new URL(data.url).hostname);
  const nodes = doc && notebook ? notebookTables(doc.nodes) : doc?.nodes;
  // Legacy posts split at the message length limit can break a benchmark row.
  // Join text up to the next attachment without changing the discussion threads.
  const readingParts =
    !nodes && notebook
      ? messages.reduce<MessageDTO[]>((parts, m) => {
          const previous = parts.at(-1);
          if (previous && !m.attachments.length) {
            previous.text = previous.text.replace(/\n\n\d+\/\d+\s*$/, '') + '\n\n' + m.text;
          } else parts.push({ ...m });
          return parts;
        }, [])
      : messages;
  function legacyText(value: string) {
    if (notebook) {
      const blocks = notebookTables(
        value
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean),
      );
      if (blocks.some((block) => typeof block !== 'string'))
        return blocks.map((block, i) =>
          typeof block === 'string' ? <p key={i}>{renderText(block)}</p> : displayNode(block, [], i),
        );
    }
    return <div className="story-plain">{renderText(value)}</div>;
  }

  const images = messages.flatMap((m) => m.attachments.map((f) => f.id));
  const title = doc?.title || data?.messages[0]?.article?.title || msg.article?.title;
  const legacyStart =
    !doc && item && data?.url?.includes('habr.com/')
      ? messages.findIndex((m) => /Краткое содержание статьи/i.test(m.text))
      : -1;
  return (
    <dialog
      ref={dialog}
      className="story-reader"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={title || meta}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <header>
        <span>{meta}</span>
        <button type="button" aria-label={a.smaller} disabled={size <= 15} onClick={() => resize(-1)}>
          <Minus size={17} />
        </button>
        <span aria-hidden>Aa</span>
        <button type="button" aria-label={a.larger} disabled={size >= 30} onClick={() => resize(1)}>
          <Plus size={17} />
        </button>
        <button type="button" aria-label={a.end} title={a.end} disabled={!!item && !data} onClick={goToEnd}>
          <ArrowDownToLine size={20} />
        </button>
        <button className="story-close" aria-label={a.close} onClick={close}>
          <X size={23} />
        </button>
        <progress ref={progress} aria-label={a.progress} max={1} value={0} />
      </header>
      <div
        className="story-scroll"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight > 2) followEnd.current = false;
          update();
        }}
      >
        <article style={{ fontSize: size }}>
          {error ? (
            <p>
              {a.failed}{' '}
              <button className="btn text" onClick={() => retry(attempt + 1)}>
                {a.retry}
              </button>
            </p>
          ) : item && !data ? (
            <p>{a.loading}</p>
          ) : (
            <>
              {title && <h1>{title}</h1>}
              {doc?.byline && <p className="story-meta">{doc.byline}</p>}
              {nodes
                ? nodes.map((node, i) => displayNode(node, images, i))
                : readingParts.map((m, i) => {
                    let value = m.text;
                    if (item) {
                      value = value.replace(/\n\n\d+\/\d+\s*$/, '');
                      if (!i && title && value.startsWith(title)) value = value.slice(title.length);
                      if (i === legacyStart)
                        value = value.replace(
                          /^[\s\S]*?Краткое содержание статьи[\s\S]*?\n(?:Пост|Статья|Новость)\s*\n/i,
                          '',
                        );
                      if (data?.url && value.endsWith(data.url))
                        value = value.slice(0, value.lastIndexOf('\n') + 1);
                    }
                    const lines = value.trim().split('\n');
                    const heading = !item && lines.length > 1 && lines[0].length <= 110 ? lines.shift() : null;
                    return (
                      <Fragment key={m.id}>
                        {heading && <h1>{renderText(heading)}</h1>}
                        {m.attachments
                          .filter((f) => !item || !f.width || f.width >= 90)
                          .map((f) => (
                            <img key={f.id} alt="" src={fileUrl(f.id)} loading="lazy" />
                          ))}
                        {legacyText(lines.join('\n'))}
                      </Fragment>
                    );
                  })}
              {data?.url && /^https?:\/\//i.test(data.url) && (
                <a className="story-source" href={data.url} target="_blank" rel="noopener noreferrer">
                  {a.original}
                  <ArrowUpRight size={17} />
                </a>
              )}
              <footer>
                {messages.map((part, i) => {
                  const current = feed?.find((m) => m.id === part.id) ?? part;
                  if (i && !current.reactions.length && !current.commentCount) return null;
                  return (
                    <div key={current.id}>
                      {i > 0 && (
                        <small>
                          {a.part} {i + 1}
                        </small>
                      )}
                      {!i && canReact && (
                        <div className="story-choices">
                          <QuickReactions
                            current={current.reactions.find((r) => r.mine)?.emoji}
                            onPick={(emoji) => onReact(current, emoji)}
                          />
                        </div>
                      )}
                      <ReactionChips msg={current} canReact={canReact} onReact={onReact} />
                      {onComments && current.commentCount !== null && (
                        <button
                          className="story-open"
                          onClick={() => {
                            close();
                            onComments(current);
                          }}
                        >
                          {current.commentCount ? t.comments.count(current.commentCount) : t.comments.leave}
                          <ChevronRight size={18} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </footer>
            </>
          )}
        </article>
      </div>
    </dialog>
  );
}
