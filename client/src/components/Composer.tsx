import { AiEditor } from './AiEditor';
import { loadDraftReply } from '../lib/drafts';
import type { ChatDTO, FileDTO, MemberDTO, MessageDTO, StickerDTO, UserDTO } from '@timba/shared';
import { MAX_ATTACHMENTS, MAX_CHANNEL_ARTICLE_LENGTH, MAX_MESSAGE_LENGTH, PREMIUM_UPLOAD_FACTOR, hasAdminPermission, splitLongText } from '@timba/shared';
import {
  BarChart3,
  Bell,
  BellOff,
  Bold,
  CalendarClock,
  Check,
  Code,
  Coins,
  ListChecks,
  PiggyBank,
  EyeOff,
  FileText,
  Image,
  Gift,
  Italic,
  Keyboard,
  Link2,
  Paperclip,
  Pencil,
  Quote,
  Reply,
  RotateCcw,
  Send,
  LayoutGrid,
  Rows3,
  Smile,
  Strikethrough,
  X,
} from 'lucide-react';
import { type Ref, Suspense, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Upload, fileUrl, get, patch, post, uploadFile } from '../lib/api';
import { type MenuCommand, commandText, useChatCommands } from '../lib/bots';
import { addVideoMeta, compressImage, videoInfo } from '../lib/media';
import { fileSize, fullName, messagePreview } from '../lib/format';
import { useLingering } from '../lib/motion';
import { emitTyping } from '../lib/socket';
import {
  addMessage,
  addPending,
  draftKey,
  dropPending,
  feedKey,
  patchChat,
  rememberOwnClientId,
  replaceMessage,
  setDraft,
  toast,
  toastError,
  useStore,
} from '../store';
import { BotCommandList, BotMenuButton, ReplyKeyboard } from './BotKeyboard';
import { ScheduleModal, ScheduledListModal } from './Scheduled';
import { ChecklistCreateModal, CoinsModal, FundCreateModal } from './Cards';
import { LinkEditModal } from './LinkConfirm';
import { PollCreateModal } from './Poll';
import { type RecordKind, type Recording, RecordButton, RecordingBar, RoundPreview, useRecorder } from './Voice';
import { Avatar, ContextMenu, Modal, ProgressRing, useLongPress } from './ui';
import { t } from '../strings';
import { StickerPanel, sendSticker } from './Stickers';
import { loadStickers } from '../lib/stickers';
import { lazyNamed } from '../lib/lazy';
import { UserName } from './UserName';
import { AttachmentSheet } from './AttachmentSheet';
import { ChatGiftShop } from './gifts/Gifts';

// the photo editor is loaded when a picture is opened in it
const PhotoEditor = lazyNamed(() => import('./PhotoEditor'), 'default');

interface Attachment {
  key: string;
  file: File;
  asFile: boolean;
  preview: string | null;
  progress: number;
  result: FileDTO | null;
  error: string | null;
  upload: Upload | null;
}

export interface ComposerHandle {
  addFiles: (files: File[], asFile?: boolean) => void;
  focus: () => void;
}

const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
// iOS gives HEIC/HEIF photos an empty MIME type, so check the name too — otherwise they never show up as media
const isMediaFile = (f: File) =>
  /^image\//.test(f.type) ||
  /^video\//.test(f.type) ||
  /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?|mp4|webm|mov|m4v|3gp|avi|mkv|hevc)$/i.test(f.name);

let pendingSeq = 0;

/** bytes as megabytes with one decimal: "12.3" */
const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

export default function Composer({
  chat,
  reply,
  editing,
  onCancelReply,
  onRestoreReply,
  onCancelEdit,
  onSent,
  threadId,
  ref,
}: {
  chat: ChatDTO;
  reply: MessageDTO | null;
  editing: MessageDTO | null;
  onCancelReply: () => void;
  onRestoreReply: (message: MessageDTO | null) => void;
  onCancelEdit: () => void;
  onSent: () => void;
  /** comments under a channel post */
  threadId?: number | null;
  ref?: Ref<ComposerHandle>;
}) {
  const me = useStore((s) => s.me)!;
  const [text, setText] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiVisible, setAiVisible] = useState(false);
  const [atts, setAttsState] = useState<Attachment[]>([]);
  const attsRef = useRef<Attachment[]>([]);
  // File picks and upload completions can arrive before React renders the queue.
  // Keep queue updates synchronous, and keep side effects out of React state updaters.
  const setAtts = (next: Attachment[] | ((list: Attachment[]) => Attachment[])) => {
    attsRef.current = typeof next === 'function' ? next(attsRef.current) : next;
    setAttsState(attsRef.current);
  };
  const submitting = useRef(false);
  const [sendBusy, setSendBusy] = useState(false);
  /** several photos and videos: one message with a collage (true) or one message each */
  const [grouped, setGrouped] = useState(true);
  const [attachMenu, setAttachMenu] = useState<{ x: number; y: number } | null>(null);
  const [attachmentSheet, setAttachmentSheet] = useState(false);
  const [giftShop, setGiftShop] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState<Attachment | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [recordMode, setRecordModeState] = useState<RecordKind>(() => {
    try {
      return localStorage.getItem('recordMode') === 'round' ? 'round' : 'voice';
    } catch {
      return 'voice';
    }
  });
  const setRecordMode = (m: RecordKind) => {
    setRecordModeState(m);
    try {
      localStorage.setItem('recordMode', m);
    } catch {
      /* ignore */
    }
  };
  const [sendingRec, setSendingRec] = useState(false);
  const recorder = useRecorder((r) => void sendRecording(r));
  // «записывает голосовое…» for the others while a voice message or a circle is being recorded
  const recKind = recorder.state?.kind;
  useEffect(() => {
    if (!recKind || chat.type === 'channel') return;
    emitTyping(chat.id, recKind);
    const timer = setInterval(() => emitTyping(chat.id, recKind), 3500);
    return () => clearInterval(timer);
  }, [recKind, chat.id, chat.type]);
  // @mention autocomplete
  const [members, setMembers] = useState<UserDTO[] | null>(null);
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [mentionIdx, setMentionIdx] = useState(0);
  const canMention = chat.type === 'group' && chat.me.canSeeMembers;
  // subscribers write comments with media, but no polls
  const canMedia = threadId ? true : chat.me.canSendMedia;
  const canPolls = !threadId && chat.me.canSendPolls;
  // the sticker packs are fetched when the chat opens, so that the panel is full the moment it is opened
  useEffect(() => {
    if (canMedia) void loadStickers().catch(() => {});
  }, [canMedia]);
  // ТК, fundraisers and checklists: not in comments, channels or chats with the built-in accounts
  const savedChat = chat.type === 'private' && chat.peer?.id === me.id;
  const canCards = !threadId && chat.type !== 'channel' && chat.me.canSend;
  // a bot has no account to send ТК to
  const peerBot = chat.type === 'private' && chat.peer?.isBot ? chat.peer : null;
  const canGift = !threadId && !me.isBot && !peerBot && chat.me.isMember && chat.me.canSend;
  const canCoins = canCards && !savedChat && !peerBot;
  const canFund = canCards && chat.type === 'group';
  const [cardModal, setCardModal] = useState<'coins' | 'fund' | 'checklist' | null>(null);
  // bots: the «Меню» of commands, the «/» suggestions and the keyboard under the input field
  const { commands, multi } = useChatCommands(chat);
  const canMenu = !threadId && !editing && commands.length > 0;
  const withBotName = chat.type !== 'private' && multi;
  const [menuOpen, setMenuOpen] = useState(false);
  const [kbOpen, setKbOpen] = useState(true);
  const botKeyboard = !threadId && chat.keyboard?.type === 'keyboard' ? chat.keyboard : null;
  const [slashIdx, setSlashIdx] = useState(0);
  useEffect(() => {
    if (botKeyboard) setKbOpen(true);
  }, [botKeyboard?.messageId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent | TouchEvent) => {
      if (!(e.target as HTMLElement).closest('.bot-menu-pop, .bot-menu-btn')) setMenuOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('touchstart', away);
    };
  }, [menuOpen]);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dKey = draftKey(chat.id, threadId);
  useEffect(() => {
    let active = true;
    const remote = (e: Event) => {
      const d = (e as CustomEvent<import('@timba/shared').DraftDTO>).detail;
      if (d.key !== dKey || editing) return;
      setText(d.text); void loadDraftReply(dKey).then(m => { if (active) onRestoreReply(m); });
    };
    window.addEventListener('draft-remote', remote);
    return () => { active = false; window.removeEventListener('draft-remote', remote); };
  }, [dKey, editing]);
  const remoteDraft = useStore(s => s.drafts[dKey] ?? '');
  const conflictDraft = useStore(s => s.drafts[`conflict:${dKey}`]);
  useEffect(() => {
    if (editing) return;
    setText(remoteDraft);
    let stale = false;
    void loadDraftReply(dKey).then(m => { if (!stale) onRestoreReply(m); });
    return () => { stale = true; };
  }, [dKey, remoteDraft]);
  const [sendMenu, setSendMenu] = useState<{ x: number; y: number } | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState<{ silent: boolean } | null>(null);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  // the format bar follows any selection in the field, however it was made (mouse, keys, touch handles)
  const barTouched = useRef(0);
  const syncSelection = () => {
    const ta = taRef.current;
    setHasSelection(!!ta && document.activeElement === ta && ta.selectionStart !== ta.selectionEnd);
  };
  // A phone does not always say that its selection changed: Safari may not send `selectionchange` for a text field, the
  // handles are dragged without any event for a while, the long press selects after the finger is lifted. So the field is
  // looked at after every event that can mean a change, and a few times a second while it has the focus.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    const look = () => {
      const on = document.activeElement === ta && ta.selectionStart !== ta.selectionEnd;
      // tapping a button of the bar takes the focus for a moment: the bar must survive that
      if (!on && Date.now() - barTouched.current < 600) return;
      setHasSelection(on);
    };
    const soon = () => void setTimeout(look, 0);
    const events = ['select', 'keyup', 'mouseup', 'touchend', 'pointerup', 'focus', 'blur', 'input'] as const;
    for (const e of events) ta.addEventListener(e, soon);
    document.addEventListener('selectionchange', look);
    const timer = setInterval(look, 250);
    return () => {
      for (const e of events) ta.removeEventListener(e, soon);
      document.removeEventListener('selectionchange', look);
      clearInterval(timer);
    };
  }, []);
  const [stickersOpen, setStickersOpen] = useState(false);
  const sendPress = useLongPress((x, y) => canSubmit && !editing && setSendMenu({ x: x - 200, y: y - 110 }));

  // slow mode: a countdown instead of the send button
  const slowUntil = threadId ? null : chat.me.slowModeUntil;
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    if (!slowUntil || slowUntil <= Date.now()) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [slowUntil]);
  const slowLeft = slowUntil && slowUntil > clock ? Math.ceil((slowUntil - clock) / 1000) : 0;

  /** Wrap the selection in a formatting marker (**, __, ~~, `, ||). */
  function wrap(marker: string) {
    const ta = taRef.current;
    if (!ta) return;
    const a = ta.selectionStart;
    const b = ta.selectionEnd;
    setText(text.slice(0, a) + marker + text.slice(a, b) + marker + text.slice(b));
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(a + marker.length, b + marker.length);
      syncSelection();
    });
  }

  /** "> " in front of the lines the selection touches; taken away again when they are all quoted. */
  function quoteSelection() {
    const ta = taRef.current;
    if (!ta) return;
    const a = ta.selectionStart;
    // a selection that ends right after a line break does not drag the next line in
    const b = ta.selectionEnd > a && text[ta.selectionEnd - 1] === '\n' ? ta.selectionEnd - 1 : ta.selectionEnd;
    const from = text.lastIndexOf('\n', a - 1) + 1;
    const nl = text.indexOf('\n', b);
    const to = nl === -1 ? text.length : nl;
    const lines = text.slice(from, to).split('\n');
    const quoted = lines.every((l) => l === '>' || l.startsWith('> '));
    const next = lines.map((l) => (quoted ? (l === '>' ? '' : l.slice(2)) : l === '' ? '>' : `> ${l}`)).join('\n');
    setText(text.slice(0, from) + next + text.slice(to));
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(from, from + next.length);
      syncSelection();
    });
  }

  /** The selected text gets an address: [text](address). */
  const [linkAt, setLinkAt] = useState<{ a: number; b: number } | null>(null);
  function startLink() {
    const ta = taRef.current;
    if (ta && ta.selectionStart !== ta.selectionEnd) setLinkAt({ a: ta.selectionStart, b: ta.selectionEnd });
  }
  function addLink(url: string) {
    if (!linkAt) return;
    const { a, b } = linkAt;
    // the text of a link cannot hold brackets or line breaks
    const label = text.slice(a, b).replace(/[[\]\n]+/g, ' ').trim() || url;
    const md = `[${label}](${url})`;
    setText(text.slice(0, a) + md + text.slice(b));
    requestAnimationFrame(() => {
      const ta = taRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(a + md.length, a + md.length);
      syncSelection();
    });
  }

  // Dismiss the iOS input accessory bar before React removes the focused field.
  useLayoutEffect(() => {
    const field = taRef.current;
    return () => field?.blur();
  }, []);

  // drafts per chat, shown in the chat list like in Telegram
  useEffect(() => {
    const draft = useStore.getState().drafts[dKey] ?? '';
    setText(draft);
    // on a computer the field is ready to type into as soon as the chat opens (a phone would pop up its keyboard)
    if (!isTouch() && !document.querySelector('.modal-backdrop')) {
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (!ta || (document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.sidebar input'))) return;
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(draft.length, draft.length);
      });
    }
  }, [dKey]);
  useEffect(() => {
    if (editing) return;
    const timer = setTimeout(() => setDraft(dKey, text, reply?.id ?? null), 300);
    return () => clearTimeout(timer);
  }, [text, dKey, editing, reply?.id]);
  // leaving the chat within 300 ms of the last keystroke must not lose the end of the draft
  const latest = useRef({ text, editing: !!editing, replyToId: reply?.id ?? null });
  latest.current = { text, editing: !!editing, replyToId: reply?.id ?? null };
  // the unsent text while a message is being edited: it comes back when the edit ends
  const draftText = useRef(text);
  if (!editing) draftText.current = text;
  useEffect(
    () => () => {
      if (!latest.current.editing) setDraft(dKey, latest.current.text, latest.current.replyToId);
    },
    [dKey],
  );

  useEffect(() => {
    if (editing) {
      setDraft(dKey, draftText.current);
      setText(editing.text);
      setTimeout(() => {
        taRef.current?.focus();
        const l = taRef.current?.value.length ?? 0;
        taRef.current?.setSelectionRange(l, l);
      }, 0);
    }
  }, [editing]);

  useEffect(() => {
    if (reply && !isTouch()) taRef.current?.focus();
  }, [reply]);

  /** The edit is over (saved or cancelled): the field gets its draft back. */
  function endEdit() {
    onCancelEdit();
    setText(draftText.current);
  }

  // Visual line count includes wrapping and is recalculated on viewport changes.
  useEffect(() => {
    const measure = () => {
      const ta = taRef.current; if (!ta) return;
      ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
      const css = getComputedStyle(ta);
      const height = ta.scrollHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      setAiVisible(height > (parseFloat(css.lineHeight) || 22) * 3 + 2);
    };
    measure(); window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [text]);

  // Stop uploads and release the current queue, including files picked after mounting.
  useEffect(() => () => {
    const queue = attsRef.current;
    attsRef.current = [];
    queue.forEach((a) => { a.upload?.abort(); if (a.preview) URL.revokeObjectURL(a.preview); });
  }, []);

  const updateAtt = (key: string, patchA: Partial<Attachment>) =>
    setAtts((list) => list.map((a) => (a.key === key ? { ...a, ...patchA } : a)));

  async function startUpload(a: Attachment) {
    try {
      // Preparing a photo can fail too, or finish after the user removes it.
      const file = !a.asFile ? await compressImage(a.file) : a.file;
      if (!attsRef.current.some(item => item.key === a.key)) return;
      const info = !a.asFile && file.type.startsWith('video/') ? videoInfo(file).catch(() => null) : null;
      const up = uploadFile(file, { asFile: a.asFile }, (p) => updateAtt(a.key, { progress: p }));
      updateAtt(a.key, { upload: up });
      let result = await up.promise;
      const meta = info ? await info : null;
      if (meta) result = await addVideoMeta(result, meta);
      updateAtt(a.key, { result, progress: 1 });
    } catch (e) {
      if (!attsRef.current.some(item => item.key === a.key)) return;
      updateAtt(a.key, { error: e instanceof Error ? e.message : t.common.error });
      toastError(e);
    }
  }

  function retryUpload(a: Attachment) {
    const next = { ...a, error: null, progress: 0, result: null, upload: null };
    updateAtt(a.key, next);
    void startUpload(next);
  }

  function addFiles(files: File[], asFile = false) {
    if (!canMedia) {
      toast(t.composer.mediaForbidden, 'error');
      return;
    }
    if (!files.length) return;
    const me = useStore.getState().me;
    const premium = !!me?.premiumUntil && me.premiumUntil > Date.now();
    const maxMb = (useStore.getState().status?.maxUploadMb ?? 100) * (premium ? PREMIUM_UPLOAD_FACTOR : 1);
    const maxBytes = maxMb * 1024 * 1024;
    const made: Attachment[] = [];
    // room is computed inside the state updater so that quick successive picks can't race on a stale atts.length
    setAtts((cur) => {
      const room = MAX_ATTACHMENTS - cur.length;
      if (room <= 0) {
        toast(t.composer.tooManyAttachments(MAX_ATTACHMENTS), 'error');
        return cur;
      }
      const list: Attachment[] = [];
      for (const file of files.slice(0, room)) {
        if (file.size > maxBytes) {
          toast(t.composer.fileTooLarge(file.name, maxMb), 'error');
          continue;
        }
        const media = isMediaFile(file);
        list.push({
          key: `${Date.now()}-${Math.random()}`,
          file,
          asFile: asFile || !media,
          preview: media ? URL.createObjectURL(file) : null,
          progress: 0,
          result: null,
          error: null,
          upload: null,
        });
      }
      made.push(...list);
      return [...cur, ...list];
    });
    made.forEach((a) => void startUpload(a));
  }

  useImperativeHandle(ref, () => ({ addFiles, focus: () => taRef.current?.focus() }));

  /** The photo editor saved a new picture: it replaces the old one and uploads again. */
  function replaceAtt(a: Attachment, file: File) {
    a.upload?.abort();
    if (a.preview) URL.revokeObjectURL(a.preview);
    const next: Attachment = {
      key: `${Date.now()}-${Math.random()}`,
      file,
      asFile: a.asFile,
      preview: URL.createObjectURL(file),
      progress: 0,
      result: null,
      error: null,
      upload: null,
    };
    setAtts((list) => list.map((x) => (x.key === a.key ? next : x)));
    void startUpload(next);
  }

  function removeAtt(a: Attachment) {
    a.upload?.abort();
    if (a.preview) URL.revokeObjectURL(a.preview);
    setAtts((list) => list.filter((x) => x.key !== a.key));
  }

  /** photos and videos can go as ordinary files too: the original, untouched */
  const mediaAtts = atts.filter((a) => a.preview);
  const noCompress = mediaAtts.length > 0 && mediaAtts.every((a) => a.asFile);

  function setNoCompress(on: boolean) {
    const redo: Attachment[] = [];
    const next = atts.map((a) => {
      if (!a.preview || a.asFile === on) return a;
      a.upload?.abort();
      const fresh: Attachment = { ...a, key: `${Date.now()}-${Math.random()}`, asFile: on, progress: 0, result: null, error: null, upload: null };
      redo.push(fresh);
      return fresh;
    });
    setAtts(next);
    // the same pictures go up again, in the other form
    redo.forEach((a) => void startUpload(a));
  }

  // close to the limit of one message: how much room is left, past it into how many messages the text goes
  const trimmedLength = text.trim().length;
  const postLimit = chat.type==='channel' && !threadId && (chat.articleLimit || (editing?.text.length ?? 0)>MAX_MESSAGE_LENGTH)
    ? MAX_CHANNEL_ARTICLE_LENGTH : MAX_MESSAGE_LENGTH;
  const charsLeft = trimmedLength > postLimit - 200 ? postLimit - trimmedLength : null;

  const uploading = atts.some((a) => !a.result && !a.error);
  // the whole queue: what has gone up and what is left
  const totalBytes = atts.reduce((n, a) => n + (a.error ? 0 : a.file.size), 0);
  const uploadedBytes = atts.reduce((n, a) => n + (a.error ? 0 : a.result ? a.file.size : a.progress * a.file.size), 0);
  const uploadFraction = totalBytes ? uploadedBytes / totalBytes : 0;
  const readyAtts = atts.filter((a) => a.result);
  const canSubmit = !sendBusy && (editing
    ? text.trim().length > 0 || editing.attachments.length > 0
    : (text.trim().length > 0 || readyAtts.length > 0) && !uploading && !atts.some(a => a.error));

  async function submit(opts: { silent?: boolean; sendAt?: number } = {}) {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setSendBusy(true);
    try { await performSubmit(opts); }
    finally { submitting.current = false; setSendBusy(false); }
  }

  async function performSubmit(opts: { silent?: boolean; sendAt?: number }) {
    const body = text.trim();
    // an edit stays one message; a new long text goes as several, like in Telegram
    if (editing && body.length > postLimit) {
      toast(t.composer.messageTooLong(postLimit), 'error');
      return;
    }
    if (editing) {
      if (body === editing.text) {
        endEdit();
        return;
      }
      try {
        replaceMessage(await patch<MessageDTO>(`/api/messages/${editing.id}`, { text: body }));
        endEdit();
      } catch (e) {
        toastError(e);
      }
      return;
    }

    const fileIds = readyAtts.map((a) => a.result!.id);
    // a collage is one message; otherwise every picture goes in a message of its own (the caption with the first)
    const groups = grouped || fileIds.length < 2 ? [fileIds] : fileIds.map((id) => [id]);
    // a text too long for one message: its first piece is the caption, the others follow as messages of their own
    const pieces = body.length > postLimit ? splitLongText(body, postLimit) : [body];
    const parts = [...groups.map((ids, i) => ({ text: i === 0 ? pieces[0]! : '', ids })), ...pieces.slice(1).map((p) => ({ text: p, ids: [] as string[] }))];
    const replyTo = reply;
    const sentAttachments = atts;
    const restoreUnsent = (sent: number) => {
      const unsent = parts.slice(sent);
      const unsentIds = new Set(unsent.flatMap(p => p.ids));
      if (!attsRef.current.length) setGrouped(grouped);
      setAtts(current => [...sentAttachments.filter(a => a.result && unsentIds.has(a.result.id)), ...current]);
      const recovered = sent ? unsent.map(p => p.text).filter(Boolean).join('\n\n') : body;
      if (!sent && !latest.current.replyToId) onRestoreReply(replyTo);
      setText(current => [recovered, current].filter(Boolean).join('\n\n'));
    };
    const releaseSentPreviews = () => sentAttachments.forEach(a => {
      if (a.preview && !attsRef.current.some(item => item.key === a.key)) URL.revokeObjectURL(a.preview);
    });
    if (opts.sendAt) {
      let sent = 0;
      setText('');
      setAtts([]);
      setGrouped(true);
      onCancelReply();
      try {
        for (const [i, part] of parts.entries()) {
          await post(`/api/chats/${chat.id}/scheduled`, {
            text: part.text,
            replyToId: i === 0 ? (replyTo?.id ?? null) : null,
            fileIds: part.ids,
            silent: !!opts.silent,
            sendAt: opts.sendAt,
          });
          sent++;
        }
        toast(t.schedule.done);
      } catch (e) {
        restoreUnsent(sent);
        toastError(e);
      } finally { releaseSentPreviews(); }
      return;
    }
    if (slowLeft) {
      toast(t.composer.slowMode(slowLeft), 'error');
      return;
    }
    const clientId = `c${Date.now()}-${++pendingSeq}`;
    rememberOwnClientId(clientId);
    // optimistic text-only messages
    if (!fileIds.length) {
      addPending({
        id: -Date.now() - pendingSeq,
        chatId: chat.id,
        senderId: me.id,
        sender: me,
        kind: 'text',
        text: pieces[0]!,
        replyTo: replyTo
          ? { id: replyTo.id, senderId: replyTo.senderId, senderName: replyTo.sender ? fullName(replyTo.sender) : '', text: messagePreview(replyTo), kind: replyTo.kind, deleted: false }
          : null,
        forwardedFrom: null,
        attachments: [],
        poll: null,
        signature: null,
        views: null,
        reactions: [],
        threadId: threadId ?? null,
        commentCount: null,
        commenters: [],
        editedAt: null,
        createdAt: Date.now(),
        clientId,
      });
    }
    setText('');
    setAtts([]);
    setGrouped(true);
    onCancelReply();
    onSent();
    let sent = 0;
    try {
      for (const [i, part] of parts.entries()) {
        let id = clientId;
        if (i > 0) {
          id = `c${Date.now()}-${++pendingSeq}`;
          rememberOwnClientId(id);
        }
        const m = await post<MessageDTO>(`/api/chats/${chat.id}/messages`, {
          text: part.text,
          replyToId: i === 0 ? (replyTo?.id ?? null) : null,
          fileIds: part.ids,
          clientId: id,
          threadId: threadId ?? null,
          silent: !!opts.silent,
        });
        sent++;
        addMessage(m, { fromSelf: true });
      }
      // slow mode starts counting for members
      const elevated = chat.me.role === 'owner' || chat.me.role === 'admin' || hasAdminPermission(me, 'supergroup');
      if (!threadId && chat.type === 'group' && chat.slowMode && !elevated) {
        patchChat(chat.id, { me: { ...chat.me, slowModeUntil: Date.now() + chat.slowMode * 1000 } });
      }
    } catch (e) {
      // what never went out comes back into the field
      if (!sent) {
        dropPending(chat.id, clientId);
      }
      // Keep anything the user typed while this request was in flight.
      restoreUnsent(sent);
      toastError(e);
    } finally { releaseSentPreviews(); }
  }

  async function pickSticker(s: StickerDTO) {
    if (slowLeft) {
      toast(t.composer.slowMode(slowLeft), 'error');
      return;
    }
    if (isTouch()) setStickersOpen(false);
    const replyTo = reply;
    onCancelReply();
    try {
      await sendSticker(chat.id, s, { replyToId: replyTo?.id ?? null, threadId: threadId ?? null });
      onSent();
    } catch (e) {
      toastError(e);
    }
  }

  /** A message sent by one tap: a keyboard button or a command of the menu. */
  async function quickSend(body: string) {
    if (slowLeft) {
      toast(t.composer.slowMode(slowLeft), 'error');
      return;
    }
    const replyTo = reply;
    const clientId = `c${Date.now()}-${++pendingSeq}`;
    rememberOwnClientId(clientId);
    onCancelReply();
    try {
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/messages`, {
        text: body,
        replyToId: replyTo?.id ?? null,
        clientId,
        threadId: threadId ?? null,
      });
      addMessage(m, { fromSelf: true });
      onSent();
    } catch (e) {
      toastError(e);
    }
  }

  // «/» at the start of an empty field suggests the commands of the bots
  const slashMatch = canMenu ? /^\/([A-Za-z0-9_]*)$/.exec(text) : null;
  const slashItems: MenuCommand[] = slashMatch
    ? commands.filter((c) => c.command.startsWith(slashMatch[1]!.toLowerCase())).slice(0, 8)
    : [];
  function pickSlash(c: MenuCommand) {
    setText(`${commandText(c, withBotName)} `);
    setSlashIdx(0);
    setTimeout(() => taRef.current?.focus(), 0);
  }

  function detectMention(value: string, caret: number) {
    if (!canMention) return;
    const m = /(^|\s)@([a-zA-Z0-9_]{0,32})$/.exec(value.slice(0, caret));
    if (!m) {
      setMention(null);
      return;
    }
    setMention({ query: m[2]!.toLowerCase(), start: caret - m[2]!.length - 1 });
    setMentionIdx(0);
    if (!members) {
      setMembers([]);
      get<MemberDTO[]>(`/api/chats/${chat.id}/members`)
        .then((list) => setMembers(list.map((x) => x.user)))
        .catch(() => setMembers(null));
    }
  }

  const suggestions = mention
    ? (members ?? [])
        .filter((u) => u.id !== me.id)
        .filter(
          (u) =>
            !mention.query ||
            u.username.toLowerCase().startsWith(mention.query) ||
            `${u.firstName} ${u.lastName}`
              .toLowerCase()
              .split(/\s+/)
              .some((w) => w.startsWith(mention.query)),
        )
        .slice(0, 6)
    : [];

  function insertMention(u: UserDTO) {
    const ta = taRef.current;
    if (!mention || !ta) return;
    const caret = ta.selectionStart;
    const next = `${text.slice(0, mention.start)}@${u.username} ${text.slice(caret)}`;
    const pos = mention.start + u.username.length + 2;
    setText(next);
    setMention(null);
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(pos, pos);
    }, 0);
  }

  async function sendRecording(r: Recording) {
    setSendingRec(true);
    const replyTo = reply;
    try {
      const file = await uploadFile(r.file, {
        as: r.kind,
        meta: {
          duration: r.duration,
          waveform: r.waveform ? JSON.stringify(r.waveform) : undefined,
          width: r.size,
          height: r.size,
        },
      }).promise;
      const clientId = `r${Date.now()}`;
      rememberOwnClientId(clientId);
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/messages`, {
        text: '',
        fileIds: [file.id],
        replyToId: replyTo?.id ?? null,
        clientId,
        threadId: threadId ?? null,
      });
      addMessage(m, { fromSelf: true });
      onCancelReply();
      onSent();
    } catch (e) {
      toastError(e);
    } finally {
      setSendingRec(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    // Telegram Desktop shortcuts, by key position so they work in any layout
    if (e.ctrlKey || e.metaKey) {
      const marker =
        e.code === 'KeyB' ? '**' : e.code === 'KeyI' ? '__' : e.shiftKey && e.code === 'KeyX' ? '~~' : e.shiftKey && e.code === 'KeyM' ? '`' : e.shiftKey && e.code === 'KeyP' ? '||' : null;
      if (marker) {
        e.preventDefault();
        wrap(marker);
        return;
      }
      if (e.code === 'KeyK' && !e.shiftKey && !e.altKey && e.currentTarget.selectionStart !== e.currentTarget.selectionEnd) {
        e.preventDefault();
        startLink();
        return;
      }
    }
    if (slashItems.length) {
      // a command typed in full is just sent with Enter
      const typed = slashItems.some((c) => text === `/${c.command}`);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setSlashIdx((i) => (i + d + slashItems.length) % slashItems.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !typed && !e.shiftKey)) {
        e.preventDefault();
        pickSlash(slashItems[Math.min(slashIdx, slashItems.length - 1)]!);
        return;
      }
    }
    if (suggestions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setMentionIdx((i) => (i + d + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(suggestions[Math.min(mentionIdx, suggestions.length - 1)]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      if (editing) endEdit();
      else if (reply) onCancelReply();
    } else if (e.key === 'ArrowUp' && !text && !editing) {
      // edit last own message like in Telegram
      const items = useStore.getState().messages[feedKey(chat.id, threadId)]?.items ?? [];
      const own = [...items].reverse().find((m) => m.senderId === me.id && m.kind !== 'service' && !m.forwardedFrom && m.id > 0);
      if (own) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('tg-edit', { detail: own }));
      }
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.files];
    // Word, Excel and other office programs put a picture of the copied text next to the text itself: the text wins
    // (a picture copied from a page comes with an <img> in its HTML: that one is a picture)
    const onlyPictureOfText =
      files.every((f) => f.type.startsWith('image/')) &&
      e.clipboardData.getData('text/plain').trim() !== '' &&
      !/<img[\s>]/i.test(e.clipboardData.getData('text/html'));
    if (files.length && !onlyPictureOfText) {
      e.preventDefault();
      addFiles(files);
    }
  }

  // the bar stays on screen for a moment after the reply or the edit is gone, so that it can close softly
  const barSource = useMemo(
    () => (editing ? { kind: 'edit' as const, msg: editing } : reply ? { kind: 'reply' as const, msg: reply } : null),
    [editing, reply],
  );
  const [barShown, barLeaving] = useLingering(barSource, 240);
  // a photo or a video being answered shows a small picture of itself, like in Telegram
  const barThumb = barShown?.msg.attachments.find((a) => a.kind === 'photo' || (a.kind === 'video' && a.hasThumb));
  const bar = barShown && (
    <div className={`compose-bar-wrap${barLeaving ? ' leaving' : ''}`}>
      <div className="compose-bar">
        {barShown.kind === 'edit' ? <Pencil size={20} className="accent" /> : <Reply size={20} className="accent" />}
        {barThumb && <img className="compose-bar-thumb" src={fileUrl(barThumb.id, { thumb: barThumb.hasThumb })} alt="" draggable={false} />}
        <div className="compose-bar-body">
          <b>
            {barShown.kind === 'edit' ? t.composer.editing : barShown.msg.sender ? <UserName user={barShown.msg.sender} /> : t.composer.reply}
          </b>
          <span>{messagePreview(barShown.msg)}</span>
        </div>
        <button
          className="icon-btn"
          onClick={() => {
            if (barShown.kind === 'edit') endEdit();
            else onCancelReply();
          }}
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="composer-shell">
      {/* above the field, inside the composer's own box (not a layer of the page): nothing to measure, so it stays right where the
          field is however the phone moves the page for its keyboard; being out of the flow it pushes nothing, so the selection is kept */}
      {hasSelection && !recorder.state && (
        <div className="format-bar" onMouseDown={(e) => e.preventDefault()} onPointerDown={() => (barTouched.current = Date.now())}>
          <button className="icon-btn" title={t.format.bold} onClick={() => wrap('**')}>
            <Bold size={18} />
          </button>
          <button className="icon-btn" title={t.format.italic} onClick={() => wrap('__')}>
            <Italic size={18} />
          </button>
          <button className="icon-btn" title={t.format.strike} onClick={() => wrap('~~')}>
            <Strikethrough size={18} />
          </button>
          <button className="icon-btn" title={t.format.code} onClick={() => wrap('`')}>
            <Code size={18} />
          </button>
          <button className="icon-btn" title={t.format.spoiler} onClick={() => wrap('||')}>
            <EyeOff size={18} />
          </button>
          <button className="icon-btn" title={t.format.quote} onClick={quoteSelection}>
            <Quote size={18} />
          </button>
          <button className="icon-btn" title={t.format.link} onClick={startLink}>
            <Link2 size={18} />
          </button>
        </div>
      )}
    <div className="composer-wrap">
      {mediaAtts.length > 0 && (
        <div className="att-bar">
          <button
            type="button"
            className={`att-chip${noCompress ? ' on' : ''}`}
            onClick={() => setNoCompress(!noCompress)}
            aria-pressed={noCompress}
            title={t.composer.noCompressHint}
          >
            <FileText size={16} />
            {t.composer.noCompress}
          </button>
          {atts.length > 1 && (
            <button
              type="button"
              className={`att-chip${grouped ? ' on' : ''}`}
              onClick={() => setGrouped((g) => !g)}
              aria-pressed={grouped}
              title={grouped ? t.composer.collageHint : t.composer.separateHint}
            >
              {grouped ? <LayoutGrid size={16} /> : <Rows3 size={16} />}
              {grouped ? t.composer.collage : t.composer.separate}
            </button>
          )}
        </div>
      )}
      {uploading && (
        <div className="att-status">
          <div className="att-status-bar">
            <i style={{ width: `${Math.round(uploadFraction * 100)}%` }} />
          </div>
          <span>{t.composer.uploadStatus(mb(uploadedBytes), mb(totalBytes), mb(totalBytes - uploadedBytes))}</span>
        </div>
      )}
      {atts.length > 0 && (
        <div className="att-strip">
          {atts.map((a) => (
            <div key={a.key} className={`att${a.error ? ' failed' : ''}`}>
              {a.preview ? (
                a.file.type.startsWith('video/') ? (
                  <video src={a.preview} muted playsInline />
                ) : (
                  <img src={a.preview} alt="" />
                )
              ) : (
                <div className="att-file">
                  <FileText size={22} />
                  <span>{a.file.name}</span>
                  <small>{fileSize(a.file.size)}</small>
                </div>
              )}
              {!a.result && !a.error && (
                <div className="att-progress">
                  <ProgressRing value={a.progress} size={36} />
                  {/* before the upload starts the photo is shrunk and the video is looked at */}
                  <small className="att-mb">
                    {a.upload ? `${mb(a.progress * a.file.size)} / ${mb(a.file.size)} ${t.composer.mb}` : t.composer.preparing}
                  </small>
                </div>
              )}
              {a.result && (
                <span className="att-done">
                  <Check size={12} />
                </span>
              )}
              {a.error && <button type="button" className="att-retry" onClick={() => retryUpload(a)} aria-label={t.composer.retryUpload} title={`${t.composer.retryUpload}: ${a.error}`}><RotateCcw size={20} /></button>}
              <button className="att-remove" onClick={() => removeAtt(a)} aria-label={t.composer.remove}>
                <X size={14} />
              </button>
              {a.preview && a.asFile && <span className="att-badge">{t.composer.originalBadge}</span>}
              {a.preview && /^image\/(jpeg|png|webp)$/.test(a.file.type) && (
                <button className="att-edit" onClick={() => setEditingPhoto(a)} aria-label={t.editor.open} title={t.editor.open}>
                  <Pencil size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="mention-popup">
          {suggestions.map((u, i) => (
            <button
              key={u.id}
              className={`chat-item compact${i === mentionIdx ? ' hover' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setMentionIdx(i)}
              onClick={() => insertMention(u)}
            >
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={32} />
              <div className="chat-item-body">
                <span className="chat-item-title"><UserName user={u} /></span>
              </div>
              <span className="muted-text small">@{u.username}</span>
            </button>
          ))}
        </div>
      )}
      {slashItems.length > 0 && (
        <div className="mention-popup bot-slash">
          <BotCommandList commands={slashItems} showBot={withBotName} active={Math.min(slashIdx, slashItems.length - 1)} onPick={pickSlash} />
        </div>
      )}
      {menuOpen && canMenu && (
        <div className="bot-menu-pop">
          <BotCommandList
            commands={commands}
            showBot={withBotName}
            onPick={(c) => {
              setMenuOpen(false);
              void quickSend(commandText(c, withBotName));
            }}
          />
        </div>
      )}
      {botKeyboard && kbOpen && !editing && <ReplyKeyboard chat={chat} onPress={(txt) => void quickSend(txt)} />}
      {stickersOpen && !editing && <StickerPanel onPick={(s) => void pickSticker(s)} onClose={() => setStickersOpen(false)} />}
      {bar}
      {conflictDraft && <button className="draft-conflict btn text small" onClick={() => { setText(conflictDraft); setDraft(dKey, conflictDraft); setDraft(`conflict:${dKey}`, ''); }}>{t.enhance.restoreDraft}</button>}
      {aiOpen && <AiEditor text={text} onClose={() => setAiOpen(false)} onApply={setText} />}
      {aiVisible && !!me.premiumUntil && me.premiumUntil > Date.now() && <div className="ai-entry"><button className="ai-trigger" onClick={() => setAiOpen(true)} aria-label={t.enhance.ai}>✦ {t.enhance.ai}</button></div>}
      {linkAt && <LinkEditModal label={text.slice(linkAt.a, linkAt.b)} onClose={() => setLinkAt(null)} onSubmit={addLink} />}
      <div className={`composer${!canMedia && !canPolls && !canCards && !canGift ? ' text-only' : ''}${canMenu ? ' has-bot-menu' : ''}`}>
        {canMenu && !recorder.state && !sendingRec && <BotMenuButton commands={commands} open={menuOpen} onToggle={() => setMenuOpen((v) => !v)} />}
        {!editing && (canMedia || canPolls || canCards || canGift) && (
          <button
            className="icon-btn"
            aria-label={t.composer.attach}
            onClick={(e) => {
              if (window.matchMedia('(max-width: 767px)').matches) {
                setAttachmentSheet(true);
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              const rows = Number(canGift) + (canMedia ? 2 : 0) + (canPolls ? 1 : 0) + (canCoins ? 1 : 0) + (canFund ? 1 : 0) + (canCards ? 1 : 0);
              setAttachMenu({ x: r.left, y: r.top - 20 - rows * 44 });
            }}
          >
            <Paperclip size={22} />
          </button>
        )}
        {recorder.state ? (
          <RecordingBar recorder={recorder} />
        ) : sendingRec ? (
          <div className="recording-bar">
            <span className="rec-hint">{t.voice.sending}</span>
          </div>
        ) : null}
        <textarea
          hidden={!!recorder.state || sendingRec}
          ref={taRef}
          rows={1}
          value={text}
          placeholder={
            editing
              ? t.composer.editPlaceholder
              : !threadId && chat.keyboard?.placeholder
                ? chat.keyboard.placeholder
              : threadId
                ? t.comments.placeholder
                : chat.type === 'channel'
                  ? t.composer.broadcastPlaceholder
                  : t.composer.placeholder
          }
          onChange={(e) => {
            setText(e.target.value);
            if (!editing) setDraft(dKey, e.target.value, reply?.id ?? null);
            detectMention(e.target.value, e.target.selectionStart);
            if (e.target.value && chat.type !== 'channel') emitTyping(chat.id);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          // a longer text is sent in several messages; this only keeps a mistaken paste of a whole book away
          maxLength={MAX_CHANNEL_ARTICLE_LENGTH}
        />
        {charsLeft !== null &&
          (charsLeft < 0 && editing ? (
            // an edit stays one message: how much has to go
            <span className="chars-left too-long" title={t.composer.messageTooLong(postLimit)}>
              {charsLeft}
            </span>
          ) : (
            <span className={`chars-left${charsLeft < 0 ? ' over' : ''}`} title={charsLeft < 0 ? t.composer.willSplit(splitLongText(text, postLimit).length) : undefined}>
              {charsLeft < 0 ? t.composer.partsCount(splitLongText(text, postLimit).length) : charsLeft}
            </span>
          ))}
        {!editing && canMedia && !recorder.state && !sendingRec && (
          <button
            className={`icon-btn sticker-toggle${stickersOpen ? ' accent' : ''}`}
            aria-label={t.stickers.button}
            title={t.stickers.button}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setStickersOpen((v) => !v)}
          >
            <Smile size={22} />
          </button>
        )}
        {botKeyboard && !editing && !recorder.state && !sendingRec && (
          <button
            className={`icon-btn${kbOpen ? ' accent' : ''}`}
            aria-label={kbOpen ? t.bots.keyboardHide : t.bots.keyboardShow}
            title={kbOpen ? t.bots.keyboardHide : t.bots.keyboardShow}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setKbOpen((v) => !v)}
          >
            <Keyboard size={22} />
          </button>
        )}
        {!threadId && chat.scheduledCount > 0 && !editing && (
          <button className="icon-btn accent" title={t.schedule.listTitle} onClick={() => setScheduledOpen(true)}>
            <CalendarClock size={20} />
          </button>
        )}
        {slowLeft > 0 && !editing ? (
          <span className="slow-left" title={t.composer.slowModeHint}>
            {slowLeft >= 60 ? `${Math.floor(slowLeft / 60)}:${String(slowLeft % 60).padStart(2, '0')}` : `0:${String(slowLeft).padStart(2, '0')}`}
          </span>
        ) : !editing && !text.trim() && !atts.length && canMedia ? (
          <RecordButton mode={recordMode} onModeChange={setRecordMode} recorder={recorder} />
        ) : (
        <button
          className={`send-btn${canSubmit ? ' ready' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void submit()}
          {...(threadId ? {} : sendPress)}
          disabled={!canSubmit}
          aria-label={t.composer.send}
        >
          {editing ? <Check size={22} /> : <Send size={20} />}
        </button>
        )}
      </div>

      <input
        ref={mediaInput}
        type="file"
        accept="image/*,video/*,.heic,.heif,image/heic,image/heif"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          // Safari/iOS can hand over a stale FileList if the input is reset synchronously
          setTimeout(() => {
            e.target.value = '';
          }, 0);
          addFiles(picked);
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          setTimeout(() => {
            e.target.value = '';
          }, 0);
          addFiles(picked, true);
        }}
      />
      {editingPhoto && (
        <Suspense fallback={null}>
          <PhotoEditor file={editingPhoto.file} onClose={() => setEditingPhoto(null)} onDone={(f) => replaceAtt(editingPhoto, f)} />
        </Suspense>
      )}
      {attachMenu && (
        <ContextMenu
          x={attachMenu.x}
          y={attachMenu.y}
          onClose={() => setAttachMenu(null)}
          items={[
            ...(canMedia
              ? [
                  { label: t.composer.photoOrVideo, icon: <Image size={18} />, onClick: () => mediaInput.current?.click() },
                  { label: t.composer.file, icon: <FileText size={18} />, onClick: () => fileInput.current?.click() },
                ]
              : []),
            ...(canGift ? [{ label: t.gifts.attachment, icon: <Gift size={18} />, onClick: () => setGiftShop(true) }] : []),
            ...(canPolls
              ? [{ label: t.composer.poll, icon: <BarChart3 size={18} />, onClick: () => setPollOpen(true) }]
              : []),
            ...(canCards ? [{ label: t.cards.checklist, icon: <ListChecks size={18} />, onClick: () => setCardModal('checklist') }] : []),
            ...(canCoins ? [{ label: t.cards.coins, icon: <Coins size={18} />, onClick: () => setCardModal('coins') }] : []),
            ...(canFund ? [{ label: t.cards.fund, icon: <PiggyBank size={18} />, onClick: () => setCardModal('fund') }] : []),
          ]}
        />
      )}
      {attachmentSheet && <AttachmentSheet chat={chat} close={() => setAttachmentSheet(false)}
        media={canMedia} gift={canGift} poll={canPolls} checklist={canCards} coins={canCoins} fund={canFund}
        room={Math.max(0, MAX_ATTACHMENTS - atts.length)} attachMedia={files => addFiles(files)} openFiles={() => fileInput.current?.click()}
        openChecklist={() => setCardModal('checklist')} openCoins={() => setCardModal('coins')} openFund={() => setCardModal('fund')}
        replyToId={reply?.id ?? null} onPollCreated={() => { onCancelReply(); onSent(); }} />}
      {giftShop && <Modal title={t.gifts.title} wide className="gift-dialog" onClose={() => setGiftShop(false)}>
        <ChatGiftShop chat={chat} close={() => setGiftShop(false)} />
      </Modal>}
      {cardModal === 'coins' && <CoinsModal chat={chat} onClose={() => setCardModal(null)} onSent={onSent} />}
      {cardModal === 'fund' && <FundCreateModal chat={chat} onClose={() => setCardModal(null)} onSent={onSent} />}
      {cardModal === 'checklist' && <ChecklistCreateModal chat={chat} onClose={() => setCardModal(null)} onSent={onSent} />}
      {sendMenu && (
        <ContextMenu
          x={sendMenu.x}
          y={sendMenu.y}
          onClose={() => setSendMenu(null)}
          items={[
            { label: t.composer.sendSilent, icon: <BellOff size={18} />, onClick: () => void submit({ silent: true }) },
            { label: t.composer.sendLater, icon: <CalendarClock size={18} />, onClick: () => setScheduleOpen({ silent: false }) },
            { label: t.composer.sendLaterSilent, icon: <Bell size={18} />, onClick: () => setScheduleOpen({ silent: true }) },
          ]}
        />
      )}
      {scheduleOpen && (
        <ScheduleModal onClose={() => setScheduleOpen(null)} onPick={(sendAt) => void submit({ sendAt, silent: scheduleOpen.silent })} />
      )}
      {scheduledOpen && <ScheduledListModal chatId={chat.id} onClose={() => setScheduledOpen(false)} />}
      <RoundPreview recorder={recorder} />
      {pollOpen && (
        <PollCreateModal
          chat={chat}
          replyToId={reply?.id ?? null}
          onClose={() => setPollOpen(false)}
          onCreated={() => {
            onCancelReply();
            onSent();
          }}
        />
      )}
    </div>
    </div>
  );
}
