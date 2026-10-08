import type { MessageDTO, StickerDTO, StickerPackDTO } from '@timba/shared';
import { MAX_STICKER_PACKS, MAX_STICKERS_PER_PACK, STICKER_PACK_TITLE_MAX } from '@timba/shared';
import { ChevronLeft, ChevronRight, Clock, ImagePlus, Link2, Pencil, Plus, RefreshCw, Settings2, Smile, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { del, fileUrl, get, patch, post, uploadFile } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { EMOJI_GROUPS, recentEmoji, rememberEmoji } from '../lib/emoji';
import { fullName } from '../lib/format';
import { goHome } from '../lib/socket';
import { pickFile } from '../lib/pick';
import { BUILTIN_PACK, type PackSource, dropPack, loadStickers, rememberSticker, stickerLink, upsertPack, useStickers } from '../lib/stickers';
import { type SidebarView, addMessage, rememberOwnClientId, toast, toastError, ui, useIsPremium, useStore } from '../store';
import { t } from '../strings';
import { cropAvatar } from './AvatarCropper';
import { PremiumStar } from './Premium';
import { StickerArt } from './StickerArt';
import { Confirm, Modal, Spinner } from './ui';

/** Emoji offered for a sticker; any other can be typed. */
const STICKER_EMOJI = [
  '😀', '😂', '🥰', '😍', '😘', '😎', '🤩', '🥳', '😉', '😜', '🤔', '😮', '😢', '😭', '😡', '😱',
  '😴', '🤑', '🤯', '🥺', '😇', '🤡', '💩', '👍', '👎', '👌', '👋', '🙏', '💪', '❤️', '🔥', '🎉',
];

/** The sticker screens live in the sidebar; on a phone an open chat covers it, so the chat is left first. */
function openSidebar(view: SidebarView) {
  ui.setSidebar(view);
  if (matchMedia('(max-width: 767px)').matches) goHome();
}

// ---------- one sticker ----------

export function StickerImage({ sticker, size = 72 }: { sticker: StickerDTO; size?: number }) {
  if (!sticker.fileId) return <StickerArt name={sticker.id.replace(/^tg:/, '')} size={size} />;
  return <img className="sticker-img" src={fileUrl(sticker.fileId)} alt={sticker.emoji} width={size} height={size} loading="lazy" draggable={false} />;
}

/** Send a sticker right away; the panel stays where it was. */
export async function sendSticker(chatId: number, sticker: StickerDTO, opts: { replyToId?: number | null; threadId?: number | null } = {}) {
  const clientId = `s${Date.now()}`;
  rememberOwnClientId(clientId);
  rememberSticker(sticker);
  const m = await post<MessageDTO>(`/api/chats/${chatId}/messages`, {
    stickerId: sticker.id,
    replyToId: opts.replyToId ?? null,
    threadId: opts.threadId ?? null,
    clientId,
  });
  addMessage(m, { fromSelf: true });
}

// ---------- the panel above the composer ----------

type Tab = 'emoji' | 'recent' | 'builtin' | number;

/** the panel opens where it was left last time: emoji or stickers */
const PANEL_TAB_KEY = 'stickerPanelTab';
function lastPanelTab(): 'emoji' | 'stickers' {
  try {
    return localStorage.getItem(PANEL_TAB_KEY) === 'emoji' ? 'emoji' : 'stickers';
  } catch {
    return 'stickers';
  }
}

/** Emoji by category, the recent ones first; a tap puts one into the text. */
function EmojiGrid({ onEmoji }: { onEmoji: (e: string) => void }) {
  // taken when the panel opens: the recent row does not jump under the finger
  const [recent] = useState(recentEmoji);
  const box = useRef<HTMLDivElement>(null);
  const groups = recent.length ? [{ id: 'recent', icon: '🕘', list: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
  return (
    <>
      <div className="emoji-cats">
        {groups.map((g) => (
          <button
            key={g.id}
            title={t.stickers.emojiGroups[g.id as keyof typeof t.stickers.emojiGroups]}
            onClick={() => box.current?.querySelector(`[data-group="${g.id}"]`)?.scrollIntoView({ block: 'start' })}
          >
            {g.icon}
          </button>
        ))}
      </div>
      <div className="emoji-grid" ref={box}>
        {groups.map((g) => (
          <div key={g.id} className="emoji-group" data-group={g.id}>
            <div className="sticker-panel-title">{t.stickers.emojiGroups[g.id as keyof typeof t.stickers.emojiGroups]}</div>
            <div className="emoji-cells">
              {g.list.map((e) => (
                <button
                  key={e}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => {
                    onEmoji(e);
                    rememberEmoji(e);
                  }}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function StickerPanel({
  onPick,
  onEmoji,
  noStickers,
  onClose,
}: {
  onPick: (s: StickerDTO) => void;
  /** where emoji go: the composer's text; without it the panel has stickers only */
  onEmoji?: (e: string) => void;
  /** media is not allowed in the chat: emoji only */
  noStickers?: boolean;
  onClose: () => void;
}) {
  const { packs, recent } = useStickers();
  const [tab, setTabState] = useState<Tab>(() =>
    onEmoji && (noStickers || lastPanelTab() === 'emoji') ? 'emoji' : useStickers.getState().recent.length ? 'recent' : 'builtin',
  );
  const setTab = (next: Tab) => {
    setTabState(next);
    try {
      localStorage.setItem(PANEL_TAB_KEY, next === 'emoji' ? 'emoji' : 'stickers');
    } catch {
      /* private mode */
    }
  };
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadStickers().catch(toastError);
  }, []);

  // a tap outside closes the panel (the button that opened it toggles it itself)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (!ref.current?.contains(el) && !el.closest('.sticker-toggle')) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const pack = typeof tab === 'number' ? packs?.find((p) => p.id === tab) : undefined;
  const list = tab === 'recent' ? recent : tab === 'builtin' ? BUILTIN_PACK : (pack?.stickers ?? []);

  return (
    <div className="sticker-panel" ref={ref}>
      <div className="sticker-tabs">
        {onEmoji && (
          <button className={`sticker-tab${tab === 'emoji' ? ' on' : ''}`} title={t.stickers.emojiTab} onClick={() => setTab('emoji')}>
            <Smile size={22} />
          </button>
        )}
        {!noStickers && recent.length > 0 && (
          <button className={`sticker-tab${tab === 'recent' ? ' on' : ''}`} title={t.stickers.recent} onClick={() => setTab('recent')}>
            <Clock size={20} />
          </button>
        )}
        {!noStickers && (
          <>
        <button className={`sticker-tab${tab === 'builtin' ? ' on' : ''}`} title={t.stickers.builtinTitle} onClick={() => setTab('builtin')}>
          <StickerArt name="happy" size={30} />
        </button>
        {packs?.map((p) => (
          <button key={p.id} className={`sticker-tab${tab === p.id ? ' on' : ''}`} title={p.title} onClick={() => setTab(p.id)}>
            {p.stickers[0] ? <StickerImage sticker={p.stickers[0]} size={30} /> : <span className="sticker-tab-letter">{p.title.slice(0, 1)}</span>}
          </button>
        ))}
        <span className="sticker-tabs-gap" />
        <button
          className="sticker-tab"
          title={t.stickers.manage}
          onClick={() => {
            onClose();
            openSidebar('stickers');
          }}
        >
          <Settings2 size={20} />
        </button>
          </>
        )}
      </div>
      {tab === 'emoji' && onEmoji ? (
        <EmojiGrid onEmoji={onEmoji} />
      ) : (
        <>
      <div className="sticker-panel-title">
        {tab === 'recent' ? t.stickers.recent : tab === 'builtin' ? t.stickers.builtinTitle : (pack?.title ?? '')}
      </div>
      <div className="sticker-grid">
        {packs === null && tab !== 'recent' && tab !== 'builtin' ? (
          <Spinner />
        ) : list.length ? (
          list.map((s) => (
            <button key={s.id} className="sticker-cell" title={s.emoji} onClick={() => onPick(s)}>
              <StickerImage sticker={s} size={72} />
            </button>
          ))
        ) : (
          <div className="sticker-empty muted-text">{t.stickers.empty}</div>
        )}
      </div>
        </>
      )}
    </div>
  );
}

// ---------- a pack in a window: from a message, a link or the settings ----------

/** Opens a pack over the app; the host lives in MainPage and knows the open chat. */
export const openStickerPack = (source: PackSource) => useStickers.setState({ viewing: source });

export function StickerPackHost({ chatId, threadId }: { chatId: number | null; threadId?: number }) {
  const viewing = useStickers((s) => s.viewing);
  if (!viewing) return null;
  return (
    <StickerPackModal
      source={viewing}
      onClose={() => useStickers.setState({ viewing: null })}
      onPick={
        chatId
          ? (s) => {
              useStickers.setState({ viewing: null });
              sendSticker(chatId, s, { threadId }).catch(toastError);
            }
          : undefined
      }
    />
  );
}

function StickerPackModal({ source, onClose, onPick }: { source: PackSource; onClose: () => void; onPick?: (s: StickerDTO) => void }) {
  const [pack, setPack] = useState<StickerPackDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const builtin = source.kind === 'builtin';

  useEffect(() => {
    if (source.kind === 'builtin') return;
    const url = source.kind === 'id' ? `/api/stickers/packs/${source.id}` : `/api/stickers/share/${encodeURIComponent(source.token)}`;
    get<StickerPackDTO>(url)
      .then(setPack)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const stickers = builtin ? BUILTIN_PACK : (pack?.stickers ?? []);
  const title = builtin ? t.stickers.builtinTitle : (pack?.title ?? '');

  async function toggle() {
    if (!pack) return;
    setBusy(true);
    try {
      if (pack.added) {
        await del(`/api/stickers/packs/${pack.id}`);
        dropPack(pack.id);
        setPack({ ...pack, added: false });
        toast(t.stickers.removed);
      } else {
        const p = await post<StickerPackDTO>(`/api/stickers/packs/${pack.id}/add`);
        await loadStickers();
        upsertPack(p);
        setPack(p);
        toast(t.stickers.added);
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!builtin && !pack) return null;
  return (
    <Modal
      title={title}
      onClose={onClose}
      className="sticker-pack-modal"
      footer={
        builtin ? undefined : pack!.mine ? (
          <>
            <button className="btn text" onClick={() => void share(pack!)}>
              {t.stickers.share}
            </button>
            <button
              className="btn text"
              onClick={() => {
                onClose();
                editPack(pack!.id);
              }}
            >
              {t.stickers.edit}
            </button>
          </>
        ) : (
          <>
            <button className="btn text" onClick={() => void share(pack!)}>
              {t.stickers.share}
            </button>
            <button className={`btn ${pack!.added ? 'text danger' : 'primary'}`} disabled={busy} onClick={() => void toggle()}>
              {pack!.added ? t.stickers.removePack : t.stickers.add}
            </button>
          </>
        )
      }
    >
      <div className="muted-text small sticker-pack-sub">
        {builtin
          ? t.stickers.builtinHint
          : `${t.stickers.count(stickers.length)}${pack!.owner ? ` · ${t.stickers.by(fullName(pack!.owner))}` : ''}`}
      </div>
      {onPick && stickers.length > 0 && <div className="muted-text small sticker-pack-sub">{t.stickers.tapToSend}</div>}
      <div className="sticker-grid in-modal">
        {stickers.length ? (
          stickers.map((s) =>
            onPick ? (
              <button key={s.id} className="sticker-cell" title={s.emoji} onClick={() => onPick(s)}>
                <StickerImage sticker={s} size={80} />
              </button>
            ) : (
              <span key={s.id} className="sticker-cell">
                <StickerImage sticker={s} size={80} />
              </span>
            ),
          )
        ) : (
          <div className="sticker-empty muted-text">{t.stickers.empty}</div>
        )}
      </div>
    </Modal>
  );
}

async function share(pack: StickerPackDTO) {
  if (await copyText(stickerLink(pack.token))) toast(t.stickers.linkCopied);
  else toast(t.common.copyFailed, 'error');
}

function editPack(id: number) {
  useStickers.setState({ editingId: id });
  openSidebar('stickerPack');
}

// ---------- Настройки → Стикеры ----------

function PackRow({ pack, onClick }: { pack: StickerPackDTO; onClick: () => void }) {
  return (
    <button className="sticker-pack-row" onClick={onClick}>
      <span className="sticker-pack-thumb">
        {pack.stickers[0] ? <StickerImage sticker={pack.stickers[0]} size={44} /> : <span className="sticker-tab-letter">{pack.title.slice(0, 1)}</span>}
      </span>
      <span className="sticker-pack-meta">
        <b>{pack.title}</b>
        <small className="muted-text">{t.stickers.count(pack.stickers.length)}</small>
      </span>
      <ChevronRight size={18} className="ios-chevron" />
    </button>
  );
}

export function StickersSettings() {
  const { packs, ownCount } = useStickers();
  const premium = useIsPremium();
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void loadStickers(true).catch(toastError);
  }, []);

  const own = packs?.filter((p) => p.mine) ?? [];
  const added = packs?.filter((p) => !p.mine) ?? [];

  return (
    <div className="form-pad stickers-settings">
      <button className="sticker-pack-row builtin" onClick={() => openStickerPack({ kind: 'builtin' })}>
        <span className="sticker-pack-thumb">
          <StickerArt name="hi" size={44} />
        </span>
        <span className="sticker-pack-meta">
          <b>{t.stickers.builtinTitle}</b>
          <small className="muted-text">{t.stickers.builtinHint}</small>
        </span>
        <ChevronRight size={18} className="ios-chevron" />
      </button>

      <div className="settings-caption top-gap">
        {t.stickers.myPacks}
        {premium && <span className="muted-text"> · {t.stickers.ownLimit(ownCount, MAX_STICKER_PACKS)}</span>}
      </div>
      {!premium && (
        <button className="games-locked" onClick={() => ui.setSidebar('premium')}>
          <PremiumStar size={40} />
          <span>
            <b>{t.stickers.premiumOnly}</b>
            <small>{t.stickers.premiumOnlyText}</small>
          </span>
          <span className="btn small prem-pay-btn">{t.premium.getPremium}</span>
        </button>
      )}
      {packs === null ? (
        <Spinner />
      ) : (
        <>
          {own.map((p) => (
            <PackRow key={p.id} pack={p} onClick={() => editPack(p.id)} />
          ))}
          {premium && ownCount < MAX_STICKER_PACKS && (
            <button className="btn primary block" onClick={() => setCreating(true)}>
              <Plus size={18} /> {t.stickers.create}
            </button>
          )}
          <div className="settings-caption top-gap">{t.stickers.addedPacks}</div>
          {added.length ? (
            added.map((p) => <PackRow key={p.id} pack={p} onClick={() => openStickerPack({ kind: 'id', id: p.id })} />)
          ) : (
            <p className="muted-text small">{t.stickers.noAdded}</p>
          )}
        </>
      )}
      {creating && (
        <TitleModal
          title={t.stickers.createTitle}
          onClose={() => setCreating(false)}
          onSave={async (title) => {
            const p = await post<StickerPackDTO>('/api/stickers/packs', { title });
            upsertPack(p);
            editPack(p.id);
          }}
        />
      )}
    </div>
  );
}

function TitleModal({
  title,
  initial = '',
  onClose,
  onSave,
}: {
  title: string;
  initial?: string;
  onClose: () => void;
  onSave: (title: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!value.trim()) return;
    setBusy(true);
    try {
      await onSave(value.trim());
      onClose();
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={busy || !value.trim()} onClick={() => void save()}>
            {t.common.save}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t.stickers.packTitle}</span>
        <input
          autoFocus
          value={value}
          maxLength={STICKER_PACK_TITLE_MAX}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
      </label>
    </Modal>
  );
}

// ---------- the editor of an own pack ----------

/** A picture for a sticker: pick, crop to a square, upload. */
async function pickStickerImage(): Promise<string | null> {
  const file = await pickFile('image/jpeg,image/png,image/webp,image/gif');
  if (!file) return null;
  if (!file.type.startsWith('image/')) throw new Error(t.errors.needImage);
  const blob = await cropAvatar(file, { sticker: true });
  if (!blob) return null;
  const ext = blob.type === 'image/webp' ? 'webp' : 'png';
  const f = await uploadFile(new File([blob], `sticker.${ext}`, { type: blob.type })).promise;
  if (f.kind !== 'photo') throw new Error(t.errors.needImage);
  return f.id;
}

export function StickerPackEditor() {
  const id = useStickers((s) => s.editingId);
  const pack = useStickers((s) => s.packs?.find((p) => p.id === s.editingId) ?? null);
  const premium = useIsPremium();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'link' | null>(null);
  const [editing, setEditing] = useState<{ sticker: StickerDTO | null; fileId: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    void loadStickers().catch(toastError);
  }, []);

  useEffect(() => {
    // the pack was deleted (here or in another tab)
    if (useStickers.getState().packs && !pack) ui.setSidebar('stickers');
  }, [pack]);

  if (!id || !pack) return <Spinner />;

  async function addNew() {
    setUploading(true);
    try {
      const fileId = await pickStickerImage();
      if (fileId) setEditing({ sticker: null, fileId });
    } catch (e) {
      toastError(e);
    } finally {
      setUploading(false);
    }
  }

  const full = pack.stickers.length >= MAX_STICKERS_PER_PACK;

  return (
    <div className="form-pad sticker-editor">
      <div className="sticker-editor-head">
        <b className="sticker-editor-title">{pack.title}</b>
        <small className="muted-text">{t.stickers.count(pack.stickers.length)}</small>
      </div>
      {!premium && (
        <button className="games-locked" onClick={() => ui.setSidebar('premium')}>
          <PremiumStar size={40} />
          <span>
            <b>{t.stickers.premiumOnly}</b>
            <small>{t.stickers.premiumOnlyText}</small>
          </span>
        </button>
      )}
      <div className="sticker-grid in-editor">
        {pack.stickers.map((s) => (
          <button key={s.id} className="sticker-cell" title={s.emoji} disabled={!premium} onClick={() => setEditing({ sticker: s, fileId: s.fileId! })}>
            <StickerImage sticker={s} size={76} />
            <span className="sticker-cell-emoji">{s.emoji}</span>
          </button>
        ))}
        {premium && !full && (
          <button className="sticker-cell add" onClick={() => void addNew()} disabled={uploading} title={t.stickers.addSticker}>
            {uploading ? <Spinner size={24} /> : <ImagePlus size={28} />}
            <small>{t.stickers.addSticker}</small>
          </button>
        )}
      </div>
      <div className="ios-group sticker-editor-actions">
        {premium && (
          <button className="ios-row" onClick={() => setRenaming(true)}>
            <span className="ios-icon" style={{ background: '#32ade6' }}>
              <Pencil size={17} />
            </span>
            <span className="ios-label">{t.stickers.rename}</span>
          </button>
        )}
        <button className="ios-row" onClick={() => void share(pack)}>
          <span className="ios-icon" style={{ background: '#34c759' }}>
            <Link2 size={17} />
          </span>
          <span className="ios-label">{t.stickers.share}</span>
        </button>
        <button className="ios-row" onClick={() => setConfirm('link')}>
          <span className="ios-icon" style={{ background: '#ff9500' }}>
            <RefreshCw size={17} />
          </span>
          <span className="ios-label">{t.stickers.resetLink}</span>
        </button>
        <button className="ios-row danger" onClick={() => setConfirm('delete')}>
          <span className="ios-icon" style={{ background: '#ff3b30' }}>
            <Trash2 size={17} />
          </span>
          <span className="ios-label">{t.stickers.deletePack}</span>
        </button>
      </div>

      {renaming && (
        <TitleModal
          title={t.stickers.rename}
          initial={pack.title}
          onClose={() => setRenaming(false)}
          onSave={async (title) => upsertPack(await patch<StickerPackDTO>(`/api/stickers/packs/${pack.id}`, { title }))}
        />
      )}
      {confirm === 'delete' && (
        <Confirm
          title={t.stickers.deletePack}
          text={t.stickers.deletePackText}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              await del(`/api/stickers/packs/${pack.id}`);
              dropPack(pack.id);
              toast(t.stickers.deleted);
              ui.setSidebar('stickers');
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
      {confirm === 'link' && (
        <Confirm
          title={t.stickers.resetLink}
          text={t.stickers.resetLinkText}
          confirmLabel={t.stickers.resetLink}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              const p = await post<StickerPackDTO>(`/api/stickers/packs/${pack.id}/link`);
              upsertPack(p);
              if (await copyText(stickerLink(p.token))) toast(t.stickers.linkReset);
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
      {editing && <StickerEditModal pack={pack} sticker={editing.sticker} fileId={editing.fileId} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** A new sticker (its emoji) or an existing one: emoji, picture, place in the pack, delete. */
function StickerEditModal({
  pack,
  sticker,
  fileId: initialFile,
  onClose,
}: {
  pack: StickerPackDTO;
  sticker: StickerDTO | null;
  fileId: string;
  onClose: () => void;
}) {
  const [emoji, setEmoji] = useState(sticker?.emoji ?? '');
  const [fileId, setFileId] = useState(initialFile);
  const [busy, setBusy] = useState(false);
  const index = sticker ? pack.stickers.findIndex((s) => s.id === sticker.id) : -1;

  async function run(fn: () => Promise<StickerPackDTO>, close = true) {
    setBusy(true);
    try {
      upsertPack(await fn());
      if (close) onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(() =>
      sticker
        ? patch<StickerPackDTO>(`/api/stickers/${sticker.id}`, {
            emoji: emoji.trim() || sticker.emoji,
            ...(fileId !== sticker.fileId ? { fileId } : {}),
          })
        : post<StickerPackDTO>(`/api/stickers/packs/${pack.id}/stickers`, { fileId, emoji: emoji.trim() }),
    );

  const move = (to: number) => run(() => patch<StickerPackDTO>(`/api/stickers/${sticker!.id}`, { position: to }));

  async function replace() {
    setBusy(true);
    try {
      const f = await pickStickerImage();
      if (f) setFileId(f);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const preview: StickerDTO = { id: 'preview', fileId, emoji, packId: pack.id };
  return (
    <Modal
      title={sticker ? t.stickers.editSticker : t.stickers.newSticker}
      onClose={onClose}
      className="sticker-edit-modal"
      footer={
        <>
          {sticker && (
            <button className="btn text danger" disabled={busy} onClick={() => void run(() => del<StickerPackDTO>(`/api/stickers/${sticker.id}`))}>
              {t.common.delete}
            </button>
          )}
          <span className="grow" />
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={busy || !emoji.trim()} onClick={() => void save()}>
            {sticker ? t.common.save : t.stickers.addSticker}
          </button>
        </>
      }
    >
      <div className="sticker-edit-preview">
        {sticker && (
          <button className="icon-btn" disabled={busy || index <= 0} onClick={() => void move(index - 1)} title={t.stickers.moveLeft}>
            <ChevronLeft size={22} />
          </button>
        )}
        <StickerImage sticker={preview} size={160} />
        {sticker && (
          <button
            className="icon-btn"
            disabled={busy || index >= pack.stickers.length - 1}
            onClick={() => void move(index + 1)}
            title={t.stickers.moveRight}
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>
      {sticker && (
        <button className="btn text block" disabled={busy} onClick={() => void replace()}>
          <ImagePlus size={18} /> {t.stickers.replaceImage}
        </button>
      )}
      <div className="settings-caption">{t.stickers.emoji}</div>
      <div className="sticker-emoji-grid">
        {STICKER_EMOJI.map((e) => (
          <button key={e} className={`sticker-emoji${emoji === e ? ' on' : ''}`} onClick={() => setEmoji(e)}>
            {e}
          </button>
        ))}
      </div>
      <label className="field">
        <input
          value={STICKER_EMOJI.includes(emoji) ? '' : emoji}
          placeholder={t.stickers.otherEmoji}
          maxLength={16}
          onChange={(e) => setEmoji(e.target.value)}
        />
      </label>
      <small className="muted-text">{t.stickers.emojiHint}</small>
    </Modal>
  );
}
