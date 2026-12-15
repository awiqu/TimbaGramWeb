import { ArticleCard } from './ArticleCard';
import { GiftMessageCard } from './gifts/Gifts';
import { SummaryText } from './SummaryText';
import type { CoinReactionSummary, FileDTO, MessageDTO } from '@timba/shared';
import { FORMAT_RE, HASHTAG_RE, unquote } from '@timba/shared';
import { BellOff, Check, CheckCheck, ChevronRight, Clock, Download, Eye, FileText, Play, Reply, Timer } from 'lucide-react';
import { Fragment, memo, type ReactNode, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fileUrl } from '../lib/api';
import { rubber, tick } from '../lib/motion';
import { duration, fileSize, fullDateTime, fullName, nameColor, timeHM } from '../lib/format';
import { InlineKeyboard } from './BotKeyboard';
import { PollView } from './Poll';
import { ChecklistCard, FundCard, TranscribeButton, TransferCard } from './Cards';
import { ReactionChips } from './Reactions';
import { CoinReactionButton } from './CoinReactions';
import { RoundPlayer, VoicePlayer } from './Voice';
import { Avatar, useLongPress } from './ui';
import { t } from '../strings';
import { UserName, UserNameById } from './UserName';
import { StickerImage, openStickerPack } from './Stickers';
import { toast, useStore } from '../store';
import { previewTarget, useLinkPreview } from '../lib/linkPreview';
import LinkCard from './LinkCard';

const URL_RE = new RegExp(
  `(https?:\\/\\/[^\\s<]+[^\\s<.,:;"')\\]!?])|((?<![a-zA-Z0-9_])@[a-zA-Z][a-zA-Z0-9_]{2,31})|(${HASHTAG_RE.source})`,
  'gu',
);

/** A tapped #hashtag opens the search in the current chat (ChatView listens). */
export const openHashtag = (tag: string) => window.dispatchEvent(new CustomEvent('tg-hashtag', { detail: tag }));

/** The places of this app a link may lead to; everything else on our own address (the /site help, files) is a real page. */
const APP_PATH_RE = /^\/(?:c\/\d+(?:\/(?:m\/\d+|t\/\d+))?|u\/[\w]+(?:\/\d+)?|join\/[\w-]+|call\/[\w-]+|addstickers\/[\w-]+|support(?:\/\d+)?|notifications\/\w+|premium|games\/pvp(?:\/\d+)?)\/?$/;

/** The path inside the app for our own link, null for any other address (those open in a new tab). */
export function appPath(url: string): string | null {
  if (!url.startsWith(`${location.origin}/`)) return null;
  const rest = url.slice(location.origin.length);
  const path = rest.split(/[?#]/)[0]!;
  return APP_PATH_RE.test(path) ? rest : null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Wrap words that start with a search term in <mark>. */
export function marked(text: string, highlight: string | undefined, key: string): ReactNode {
  const words = highlight?.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words?.length) return text;
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${words.map(escapeRe).join('|')})`, 'giu');
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index!;
    if (i > last) parts.push(text.slice(last, i));
    parts.push(<mark key={`${key}-${i}`}>{m[0]}</mark>);
    last = i + m[0].length;
  }
  if (!parts.length) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <Fragment key={key}>{parts}</Fragment>;
}

/** how far (px) a message must be pulled to the left to reply to it */
const SWIPE_REPLY_AT = 64;

const EMOJI_ONLY_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u;
const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ru', { granularity: 'grapheme' }) : null;

/** 1…3 when the text is nothing but that many emoji, else 0. */
export function emojiCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed || !EMOJI_ONLY_RE.test(trimmed) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(trimmed)) return 0;
  // digits, # and * count only as keycap emoji (1️⃣)
  if (/[0-9#*]/.test(trimmed.replace(/[0-9#*]\ufe0f?\u20e3/g, ''))) return 0;
  const n = segmenter ? [...segmenter.segment(trimmed.replace(/\s+/g, ''))].length : [...trimmed.replace(/\s+/g, '')].length;
  return n >= 1 && n <= 3 ? n : 0;
}

/** Links and @mentions inside plain text. */
function linkify(text: string, highlight: string | undefined, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const i = m.index!;
    if (i > last) out.push(marked(text.slice(last, i), highlight, `${key}h${i}`));
    const inApp = m[1] ? appPath(m[1]) : null;
    if (m[1] && inApp) {
      // our own links (a message, an invite, a sticker pack) open right here, not in a new tab
      out.push(
        <Link key={`${key}a${i}`} to={inApp} onClick={(e) => e.stopPropagation()}>
          {m[1]}
        </Link>,
      );
    } else if (m[1]) {
      out.push(
        <a key={`${key}a${i}`} href={m[1]} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
          {m[1]}
        </a>,
      );
    } else if (m[2]) {
      out.push(
        <Link key={`${key}u${i}`} to={`/u/${m[2].slice(1)}`} onClick={(e) => e.stopPropagation()}>
          {m[2]}
        </Link>,
      );
    } else if (m[3]) {
      const tag = m[3];
      out.push(
        <a
          key={`${key}t${i}`}
          href="#"
          className="hashtag"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openHashtag(tag);
          }}
        >
          {tag}
        </a>,
      );
    }
    last = i + m[0].length;
  }
  if (last < text.length) out.push(marked(text.slice(last), highlight, `${key}h${last}`));
  return out;
}

/** Hidden until tapped, like Telegram spoilers. */
function Spoiler({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={`spoiler${open ? ' open' : ''}`}
      onClick={(e) => {
        if (open) return;
        e.stopPropagation();
        setOpen(true);
      }}
    >
      {children}
    </span>
  );
}

/** A tapped [text](url) asks first where it leads (LinkConfirmHost listens): the text may promise another site. */
export const askOpenLink = (url: string) => window.dispatchEvent(new CustomEvent('tg-open-link', { detail: url }));

/** [text](url): our own addresses open right here, any other asks first. */
function TextLink({ url, children }: { url: string; children: ReactNode }) {
  const inApp = appPath(url);
  if (inApp) {
    return (
      <Link to={inApp} onClick={(e) => e.stopPropagation()}>
        {children}
      </Link>
    );
  }
  if (url.startsWith(`${location.origin}/`)) {
    // our own page that is not part of the app (the help at /site): no warning about «another site»
    return (
      <a href={url} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>
        {children}
      </a>
    );
  }
  return (
    <a
      href={url}
      title={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        askOpenLink(url);
      }}
    >
      {children}
    </a>
  );
}

/** **bold** __italic__ ~~strike~~ `code` ```pre``` ||spoiler|| [text](url) > quote, then links and mentions. */
function formatted(text: string, highlight: string | undefined, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(FORMAT_RE)) {
    const i = m.index!;
    if (i > last) out.push(...linkify(text.slice(last, i), highlight, `${key}p${i}`));
    const k = `${key}f${i}`;
    const [, pre, code, bold, italic, strike, spoiler, linkLabel, linkUrl, quote] = m;
    if (pre !== undefined) out.push(<pre key={k}>{pre.replace(/^\n/, '')}</pre>);
    else if (linkLabel !== undefined) out.push(<TextLink key={k} url={linkUrl!}>{marked(linkLabel, highlight, k)}</TextLink>);
    else if (quote !== undefined) out.push(<blockquote key={k}>{formatted(unquote(quote), highlight, k)}</blockquote>);
    else if (code !== undefined) out.push(<code key={k}>{code}</code>);
    else if (bold !== undefined) out.push(<b key={k}>{formatted(bold, highlight, k)}</b>);
    else if (italic !== undefined) out.push(<i key={k}>{formatted(italic, highlight, k)}</i>);
    else if (strike !== undefined) out.push(<s key={k}>{formatted(strike, highlight, k)}</s>);
    else out.push(<Spoiler key={k}>{formatted(spoiler!, highlight, k)}</Spoiler>);
    last = i + m[0].length;
  }
  if (last < text.length) out.push(...linkify(text.slice(last), highlight, `${key}p${last}`));
  return out;
}

export function RichText({ text, highlight }: { text: string; highlight?: string }) {
  return <>{formatted(text, highlight, 'r').map((x, i) => (typeof x === 'string' ? <Fragment key={`t${i}`}>{x}</Fragment> : x))}</>;
}

export function MediaGrid({ files, onOpen }: { files: FileDTO[]; onOpen: (index: number) => void }) {
  const single = files.length === 1;
  return (
    <div className={`media-grid n${Math.min(files.length, 10)}${single ? ' single' : ''}`}>
      {files.map((f, i) => {
        const ratio = f.width && f.height ? f.width / f.height : 4 / 3;
        const style = single
          ? { aspectRatio: String(Math.min(Math.max(ratio, 0.5), 2.2)), width: `min(${f.width ?? 360}px, var(--media-max))` }
          : undefined;
        return (
          <div
            key={f.id}
            className="media-cell"
            style={style}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(i);
            }}
          >
            {f.kind === 'photo' ? (
              <img src={fileUrl(f.id, { thumb: f.hasThumb })} alt="" loading="lazy" decoding="async" draggable={false} />
            ) : (
              <>
                {f.hasThumb ? (
                  <img src={fileUrl(f.id, { thumb: true })} alt="" loading="lazy" decoding="async" draggable={false} />
                ) : (
                  <video src={`${fileUrl(f.id)}#t=0.1`} preload="metadata" muted playsInline />
                )}
                <span className="play-btn">
                  <Play size={22} fill="#fff" />
                </span>
                {f.duration ? <span className="media-badge">{duration(f.duration)}</span> : null}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** "long name.pdf" as the name and its extension: a long name is cut in the middle, the extension stays in sight. */
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf('.');
  return dot > 0 && name.length - dot <= 8 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

export function FileRow({ f }: { f: FileDTO }) {
  const [base, ext] = splitExt(f.name);
  return (
    <a className="file-row" href={fileUrl(f.id, { download: true })} download={f.name} onClick={(e) => e.stopPropagation()}>
      <span className="file-icon">
        <FileText size={22} />
        <Download size={14} className="file-dl" />
      </span>
      <span className="file-meta">
        <span className="file-name" title={f.name}>
          <span className="file-base">{base}</span>
          {ext && <span className="file-ext">{ext}</span>}
        </span>
        <span className="file-size">{fileSize(f.size)}</span>
      </span>
    </a>
  );
}

interface Props {
  articleLimit?: number;
  aliases?: number[];
  msg: MessageDTO;
  isGroup: boolean;
  isChannel?: boolean;
  mine: boolean;
  read: boolean;
  first: boolean;
  last: boolean;
  selected: boolean;
  selectionMode: boolean;
  onMenu: (x: number, y: number, m: MessageDTO) => void;
  onToggleSelect: (m: MessageDTO) => void;
  onReplyClick: (id: number) => void;
  onOpenMedia: (files: FileDTO[], index: number, msg: MessageDTO) => void;
  onSwipeReply: (m: MessageDTO) => void;
  onUserClick: (userId: number) => void;
  canReact: boolean;
  onReact: (m: MessageDTO, emoji: string) => void;
  onShowReactors: (m: MessageDTO) => void;
  highlight?: string;
  /** channel posts: open the comments */
  onOpenComments?: (m: MessageDTO) => void;
  onCoinReactionChange?: (summary: CoinReactionSummary) => void;
}

function MessageBubble({
  articleLimit = 0,
  aliases,
  msg,
  isGroup,
  isChannel,
  mine,
  read,
  first,
  last,
  selected,
  selectionMode,
  onMenu,
  onToggleSelect,
  onReplyClick,
  onOpenMedia,
  onSwipeReply,
  onUserClick,
  canReact,
  onReact,
  onShowReactors,
  highlight,
  onOpenComments,
  onCoinReactionChange,
}: Props) {
  const press = useLongPress((x, y) => onMenu(x, y, msg));
  // the row (it keeps still and holds the reply button) and what slides over it
  const rowRef = useRef<HTMLDivElement>(null);
  const shiftRef = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; dx: number; active: boolean; armed: boolean; moved: boolean } | null>(null);
  // the last plain tap: a second one soon after and close by is a double tap
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);

  // double click / double tap = the quick reaction (❤️ unless another one is chosen in the settings), like in Telegram
  const quickEmoji = useStore((s) => s.prefs.quickReaction ?? '❤️');
  const quickReact = () => {
    if (!canReact || selectionMode || msg.id < 0) return;
    window.getSelection()?.removeAllRanges();
    onReact(msg, quickEmoji);
  };

  // a card for the first link of a text message
  const compact = isChannel && articleLimit > 0 && msg.id > 0 && !msg.threadId &&
    (msg.kind === 'text' || msg.kind === 'media') && msg.attachments.every(f=>f.kind==='photo') &&
    ((msg.article?.parts ?? 0)>1 || (msg.article?.length ?? msg.text.length) >= articleLimit);
  const preview = useLinkPreview(compact ? null : previewTarget(msg));

  if (msg.kind === 'service') {
    return (
      <div className="service-row" id={`msg-${msg.id}`} {...press}>
        <span className="service-pill">{msg.text}</span>
      </div>
    );
  }

  const media = msg.attachments.filter((a) => a.kind === 'photo' || a.kind === 'video');
  const files = msg.attachments.filter((a) => a.kind === 'file');
  const voice = msg.attachments.find((a) => a.kind === 'voice');
  const round = msg.attachments.find((a) => a.kind === 'round');
  const mediaOnly = (media.length > 0 || !!round) && !msg.text && !files.length;
  // one to three emoji alone are shown big, without a bubble, like in Telegram
  const jumbo = msg.kind === 'text' && !msg.forwardedFrom && !msg.replyTo ? emojiCount(msg.text) : 0;
  // a sticker: big, without a bubble; its emoji is only for previews
  const sticker = msg.kind === 'sticker' ? msg.sticker : undefined;
  const giftMessage = msg.kind === 'gift';
  const text = sticker || msg.gift ? '' : msg.text;
  const pending = msg.id < 0;
  const showName = isGroup && !mine && first;
  const sender = msg.sender;
  const hasCoinReaction = isChannel && msg.threadId === null && msg.id > 0 && !selectionMode &&
    msg.coinReactions && (canReact || msg.coinReactions.total > 0);

  const touchHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      press.onTouchStart(e);
      const touch = e.touches[0]!;
      swipe.current = { x: touch.clientX, y: touch.clientY, dx: 0, active: false, armed: false, moved: false };
    },
    onTouchMove: (e: React.TouchEvent) => {
      press.onTouchMove(e);
      const s = swipe.current;
      if (!s || selectionMode) return;
      const touch = e.touches[0]!;
      const dx = touch.clientX - s.x;
      const dy = touch.clientY - s.y;
      // a finger that scrolled the list did not tap
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) s.moved = true;
      if (!s.active && dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        s.active = true;
        rowRef.current?.classList.remove('swipe-release');
        if (shiftRef.current) shiftRef.current.style.transition = 'none';
      }
      if (s.active) {
        // the row follows the finger; past the line it gets heavier, and the button says "let go now"
        const pull = -dx;
        const shown = pull <= SWIPE_REPLY_AT ? pull : SWIPE_REPLY_AT + rubber(pull - SWIPE_REPLY_AT, 34);
        s.dx = shown;
        const armed = pull >= SWIPE_REPLY_AT;
        if (shiftRef.current) shiftRef.current.style.transform = `translate3d(${-shown}px,0,0)`;
        rowRef.current?.style.setProperty('--sp', String(Math.min(1, pull / SWIPE_REPLY_AT)));
        if (armed !== s.armed) {
          s.armed = armed;
          rowRef.current?.classList.toggle('swiping', armed);
          if (armed) tick(10);
        }
      }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      press.onTouchEnd(e);
      const s = swipe.current;
      // a double tap on the bubble itself, not on its links, buttons, poll or player
      if (s && !s.active && !s.moved && !(e.target as HTMLElement).closest('a,button,video,input,.poll,.spoiler')) {
        const tap = { at: Date.now(), x: s.x, y: s.y };
        const prev = lastTap.current;
        if (prev && tap.at - prev.at < 300 && Math.hypot(tap.x - prev.x, tap.y - prev.y) < 40) {
          lastTap.current = null;
          quickReact();
        } else lastTap.current = tap;
      } else lastTap.current = null;
      if (s?.active) {
        if (s.armed) onSwipeReply(msg);
        // back to its place: a long soft landing, and the button fades out
        const row = rowRef.current;
        row?.classList.add('swipe-release');
        row?.classList.remove('swiping');
        row?.style.setProperty('--sp', '0');
        if (shiftRef.current) {
          shiftRef.current.style.transition = 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)';
          shiftRef.current.style.transform = '';
        }
      }
      swipe.current = null;
    },
  };

  const time = (
    <span
      className={`msg-time${mediaOnly ? ' over' : ''}`}
      title={pending ? undefined : t.message.timeTitle(fullDateTime(msg.createdAt), msg.editedAt ? fullDateTime(msg.editedAt) : null)}
    >
      {isChannel && msg.views != null && (
        <span className="views">
          <Eye size={13} />
          {t.message.views(msg.views)}
        </span>
      )}
      {msg.signature && <span className="signature">{msg.signature},</span>}
      {msg.editedAt && <span className="edited">{t.message.edited}</span>}
      {msg.silent && <BellOff size={11} className="msg-flag" />}
      {msg.expiresAt && <Timer size={11} className="msg-flag" />}
      {timeHM(msg.createdAt)}
      {mine &&
        (pending ? <Clock size={13} /> : read ? <CheckCheck size={16} className="ticks read" /> : <Check size={16} className="ticks" />)}
    </span>
  );

  return (
    <div
      className={`msg-row${compact ? ' article-row' : isChannel && media.length && text.length > 100 ? ' channel-caption' : ''}${mine ? ' out' : ' in'}${last ? ' last' : ''}${first ? ' first' : ''}${selected ? ' selected' : ''}${selectionMode ? ' selecting' : ''}${giftMessage ? ' gift-row' : ''}`}
      id={`msg-${msg.id}`}
      ref={rowRef}
      onClick={() => selectionMode && onToggleSelect(msg)}
    >
      {aliases?.map(id=><span className="article-anchor" key={id} id={`msg-${id}`}/>)}
      <div className="msg-shift" ref={shiftRef}>
        {selectionMode && <span className={`select-dot${selected ? ' on' : ''}`}>{selected && <Check size={14} />}</span>}
        {isGroup && !mine && !giftMessage && (
          <div className="msg-avatar">
            {last && sender && (
              <Avatar
                id={sender.id}
                name={fullName(sender)}
                fileId={sender.avatarFileId}
                size={34}
                onClick={() => !selectionMode && onUserClick(sender.id)}
              />
            )}
          </div>
        )}
        <div className="swipe-wrap">
          <div className={`bubble-stack${msg.replyMarkup?.rows.length ? ' has-kb' : ''}`}>
          <div
            className={`bubble${compact ? ' article-bubble' : ''}${!compact && mediaOnly ? ' media-only' : ''}${!compact && media.length ? ' has-media' : ''}${msg.poll ? ' has-poll' : ''}${jumbo ? ` jumbo jumbo-${jumbo}` : ''}${msg.fund || msg.checklist ? ' has-card' : ''}${sticker ? ' sticker-msg' : ''}${giftMessage ? ' gift-bubble' : ''}`}
            onContextMenu={press.onContextMenu}
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).closest('a,button,video,input,.poll,.spoiler')) return;
              quickReact();
            }}
            {...touchHandlers}
            onTouchCancel={press.onTouchCancel}
          >
            {showName && sender && (
              <div className="msg-sender" style={{ color: nameColor(sender.id) }} onClick={() => onUserClick(sender.id)}>
                <UserName user={sender} />
              </div>
            )}
            {msg.forwardedFrom && (
              <div className="msg-forward">
                {t.message.forwardedFrom}{' '}
                <b>
                  <UserNameById id={msg.forwardedFrom.id} name={msg.forwardedFrom.name} />
                </b>
              </div>
            )}
            {msg.replyTo && (
              <div
                className={`msg-reply${msg.replyTo.thumb ? ' with-thumb' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!msg.replyTo!.deleted) onReplyClick(msg.replyTo!.id);
                }}
              >
                {msg.replyTo.thumb && (
                  <img className="msg-reply-thumb" src={fileUrl(msg.replyTo.thumb.fileId, { thumb: msg.replyTo.thumb.hasThumb })} alt="" loading="lazy" draggable={false} />
                )}
                <b>
                  <UserNameById id={msg.replyTo.senderId} name={msg.replyTo.senderName} />
                </b>
                <span>{msg.replyTo.text || t.message.fallback}</span>
              </div>
            )}
            {compact && <ArticleCard msg={msg} canReact={canReact} onReact={onReact} onComments={onOpenComments} renderText={value=><RichText text={value} highlight={highlight}/>}/>}
            {!compact && media.length > 0 && <MediaGrid files={media} onOpen={(i) => !selectionMode && onOpenMedia(media, i, msg)} />}
            {files.map((f) => (
              <FileRow key={f.id} f={f} />
            ))}
            {voice && <VoicePlayer f={voice} mine={mine} />}
            {round && <RoundPlayer f={round} />}
            {(voice || round) && <TranscribeButton f={(voice || round)!} />}
            {msg.gift && <GiftMessageCard gift={msg.gift} sentAt={msg.createdAt} disabled={selectionMode} />}
            {msg.transfer && <TransferCard msg={msg} mine={mine} />}
            {msg.fund && <FundCard msg={msg} />}
            {msg.checklist && <ChecklistCard msg={msg} />}
            {msg.poll && <PollView msg={msg} disabled={selectionMode} />}
            {sticker && (
              <button
                className="sticker-in-msg"
                title={t.stickers.openPack}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectionMode) return;
                  if (!sticker.fileId) openStickerPack({ kind: 'builtin' });
                  else if (sticker.packId) openStickerPack({ kind: 'id', id: sticker.packId });
                  else toast(t.stickers.packGone);
                }}
              >
                <StickerImage sticker={sticker} size={160} />
              </button>
            )}
            {!compact && text && (
              <div className="msg-text">
                <SummaryText key={`${msg.id}:${msg.editedAt}`} messageId={msg.id} text={text} disabled={selectionMode}>{value => <RichText text={value} highlight={highlight} />}</SummaryText>
                {!msg.reactions.length && !hasCoinReaction && !preview && time}
              </div>
            )}
            {preview && <LinkCard preview={preview} />}
            {msg.reactions.length > 0 || hasCoinReaction ? (
              <div className="msg-foot">
                <div className="reactions-with-coins">
                  <ReactionChips msg={msg} canReact={canReact && !selectionMode} onReact={onReact} onList={onShowReactors} />
                  {hasCoinReaction && <CoinReactionButton msg={msg} reactionsEnabled={canReact} onChange={onCoinReactionChange} />}
                </div>
                {time}
              </div>
            ) : preview || compact ? (
              <div className="msg-foot">{time}</div>
            ) : (
              !text && time
            )}
            {onOpenComments && msg.commentCount !== null && msg.id > 0 && (
              <button
                className="comments-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!selectionMode) onOpenComments(msg);
                }}
              >
                {msg.commenters.length > 0 && (
                  <span className="reaction-avatars">
                    {msg.commenters.map((u) => (
                      <Avatar key={u.id} id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={22} />
                    ))}
                  </span>
                )}
                <span>{msg.commentCount ? t.comments.count(msg.commentCount) : t.comments.leave}</span>
                <ChevronRight size={18} />
              </button>
            )}
          </div>
          <InlineKeyboard msg={msg} disabled={selectionMode} />
          </div>
        </div>
      </div>
      <span className="swipe-icon">
        <Reply size={18} />
      </span>
    </div>
  );
}

export default memo(MessageBubble);
