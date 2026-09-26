import type { ChatDTO, FileDTO, MessageDTO } from '@timba/shared';
import { MAX_ATTACHMENTS, MAX_MESSAGE_LENGTH } from '@timba/shared';
import { BarChart3, FileText, Image, Paperclip, Pencil, Reply, Send, X, Check } from 'lucide-react';
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { type Upload, patch, post, uploadFile, videoMeta } from '../lib/api';
import { fileSize, fullName, messagePreview } from '../lib/format';
import { emitTyping } from '../lib/socket';
import { addMessage, addPending, dropPending, rememberOwnClientId, replaceMessage, toast, toastError, useStore } from '../store';
import { PollCreateModal } from './Poll';
import { ContextMenu, ProgressRing } from './ui';
import { t } from '../strings';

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
const isMediaFile = (f: File) => /^image\/(jpeg|png|webp|gif)$/.test(f.type) || /^video\/(mp4|webm|quicktime|ogg)$/.test(f.type);

let pendingSeq = 0;

export default function Composer({
  chat,
  reply,
  editing,
  onCancelReply,
  onCancelEdit,
  onSent,
  ref,
}: {
  chat: ChatDTO;
  reply: MessageDTO | null;
  editing: MessageDTO | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSent: () => void;
  ref?: Ref<ComposerHandle>;
}) {
  const me = useStore((s) => s.me)!;
  const [text, setText] = useState('');
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [attachMenu, setAttachMenu] = useState<{ x: number; y: number } | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const draftKey = `draft:${chat.id}`;

  // drafts per chat
  useEffect(() => {
    try {
      setText(sessionStorage.getItem(draftKey) ?? '');
    } catch {
      /* ignore */
    }
  }, [draftKey]);
  useEffect(() => {
    if (editing) return;
    try {
      if (text) sessionStorage.setItem(draftKey, text);
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
  }, [text, draftKey, editing]);

  useEffect(() => {
    if (editing) {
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

  // autosize
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [text]);

  // clean object URLs
  useEffect(() => () => atts.forEach((a) => a.preview && URL.revokeObjectURL(a.preview)), []); // eslint-disable-line

  const updateAtt = (key: string, patchA: Partial<Attachment>) =>
    setAtts((list) => list.map((a) => (a.key === key ? { ...a, ...patchA } : a)));

  async function startUpload(a: Attachment) {
    const meta = !a.asFile && a.file.type.startsWith('video/') ? await videoMeta(a.file) : undefined;
    const up = uploadFile(a.file, { asFile: a.asFile, meta }, (p) => updateAtt(a.key, { progress: p }));
    updateAtt(a.key, { upload: up });
    try {
      const result = await up.promise;
      updateAtt(a.key, { result, progress: 1 });
    } catch (e) {
      updateAtt(a.key, { error: e instanceof Error ? e.message : t.common.error });
      toastError(e);
    }
  }

  function addFiles(files: File[], asFile = false) {
    if (!chat.me.canSendMedia) {
      toast(t.composer.mediaForbidden, 'error');
      return;
    }
    const room = MAX_ATTACHMENTS - atts.length;
    if (room <= 0) {
      toast(t.composer.tooManyAttachments(MAX_ATTACHMENTS), 'error');
      return;
    }
    const maxBytes = (useStore.getState().status?.maxUploadMb ?? 100) * 1024 * 1024;
    const list: Attachment[] = [];
    for (const file of files.slice(0, room)) {
      if (file.size > maxBytes) {
        toast(t.composer.fileTooLarge(file.name, useStore.getState().status?.maxUploadMb ?? 100), 'error');
        continue;
      }
      const media = !asFile && isMediaFile(file);
      list.push({
        key: `${Date.now()}-${Math.random()}`,
        file,
        asFile: !media,
        preview: media ? URL.createObjectURL(file) : null,
        progress: 0,
        result: null,
        error: null,
        upload: null,
      });
    }
    setAtts((cur) => [...cur, ...list]);
    list.forEach((a) => void startUpload(a));
  }

  useImperativeHandle(ref, () => ({ addFiles, focus: () => taRef.current?.focus() }));

  function removeAtt(a: Attachment) {
    a.upload?.abort();
    if (a.preview) URL.revokeObjectURL(a.preview);
    setAtts((list) => list.filter((x) => x.key !== a.key));
  }

  const uploading = atts.some((a) => !a.result && !a.error);
  const readyAtts = atts.filter((a) => a.result);
  const canSubmit = editing
    ? text.trim().length > 0 || editing.attachments.length > 0
    : (text.trim().length > 0 || readyAtts.length > 0) && !uploading;

  async function submit() {
    if (!canSubmit) return;
    const body = text.trim();
    if (body.length > MAX_MESSAGE_LENGTH) {
      toast(t.composer.messageTooLong(MAX_MESSAGE_LENGTH), 'error');
      return;
    }
    if (editing) {
      if (body === editing.text) {
        onCancelEdit();
        setText('');
        return;
      }
      try {
        replaceMessage(await patch<MessageDTO>(`/api/messages/${editing.id}`, { text: body }));
        onCancelEdit();
        setText('');
      } catch (e) {
        toastError(e);
      }
      return;
    }

    const clientId = `c${Date.now()}-${++pendingSeq}`;
    rememberOwnClientId(clientId);
    const fileIds = readyAtts.map((a) => a.result!.id);
    const replyTo = reply;
    // optimistic text-only messages
    if (!fileIds.length) {
      addPending({
        id: -Date.now() - pendingSeq,
        chatId: chat.id,
        senderId: me.id,
        sender: me,
        kind: 'text',
        text: body,
        replyTo: replyTo
          ? { id: replyTo.id, senderId: replyTo.senderId, senderName: replyTo.sender ? fullName(replyTo.sender) : '', text: messagePreview(replyTo), kind: replyTo.kind, deleted: false }
          : null,
        forwardedFrom: null,
        attachments: [],
        poll: null,
        signature: null,
        views: null,
        reactions: [],
        threadId: null,
        commentCount: null,
        commenters: [],
        editedAt: null,
        createdAt: Date.now(),
        clientId,
      });
    }
    setText('');
    setAtts([]);
    onCancelReply();
    onSent();
    try {
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/messages`, {
        text: body,
        replyToId: replyTo?.id ?? null,
        fileIds,
        clientId,
      });
      addMessage(m, { fromSelf: true });
    } catch (e) {
      dropPending(chat.id, clientId);
      setText(body);
      toastError(e);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isTouch()) {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      if (editing) {
        onCancelEdit();
        setText('');
      } else if (reply) onCancelReply();
    } else if (e.key === 'ArrowUp' && !text && !editing) {
      // edit last own message like in Telegram
      const items = useStore.getState().messages[chat.id]?.items ?? [];
      const own = [...items].reverse().find((m) => m.senderId === me.id && m.kind !== 'service' && !m.forwardedFrom && m.id > 0);
      if (own) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('tg-edit', { detail: own }));
      }
    }
  }

  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.files];
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  }

  const bar = editing ? (
    <div className="compose-bar">
      <Pencil size={20} className="accent" />
      <div className="compose-bar-body">
        <b>{t.composer.editing}</b>
        <span>{messagePreview(editing)}</span>
      </div>
      <button
        className="icon-btn"
        onClick={() => {
          onCancelEdit();
          setText('');
        }}
      >
        <X size={20} />
      </button>
    </div>
  ) : reply ? (
    <div className="compose-bar">
      <Reply size={20} className="accent" />
      <div className="compose-bar-body">
        <b>{reply.sender ? fullName(reply.sender) : t.composer.reply}</b>
        <span>{messagePreview(reply)}</span>
      </div>
      <button className="icon-btn" onClick={onCancelReply}>
        <X size={20} />
      </button>
    </div>
  ) : null;

  return (
    <div className="composer-wrap">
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
                </div>
              )}
              {a.result && (
                <span className="att-done">
                  <Check size={12} />
                </span>
              )}
              <button className="att-remove" onClick={() => removeAtt(a)} aria-label={t.composer.remove}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {bar}
      <div className="composer">
        {!editing && (
          <button
            className="icon-btn"
            aria-label={t.composer.attach}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setAttachMenu({ x: r.left, y: r.top - (chat.me.canSendPolls ? 150 : 110) });
            }}
          >
            <Paperclip size={22} />
          </button>
        )}
        <textarea
          ref={taRef}
          rows={1}
          value={text}
          placeholder={
            editing ? t.composer.editPlaceholder : chat.type === 'channel' ? t.composer.broadcastPlaceholder : t.composer.placeholder
          }
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value && chat.type !== 'channel') emitTyping(chat.id);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          maxLength={MAX_MESSAGE_LENGTH}
        />
        <button
          className={`send-btn${canSubmit ? ' ready' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void submit()}
          disabled={!canSubmit}
          aria-label={t.composer.send}
        >
          {editing ? <Check size={22} /> : <Send size={20} />}
        </button>
      </div>

      <input
        ref={mediaInput}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          addFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          addFiles([...(e.target.files ?? [])], true);
          e.target.value = '';
        }}
      />
      {attachMenu && (
        <ContextMenu
          x={attachMenu.x}
          y={attachMenu.y}
          onClose={() => setAttachMenu(null)}
          items={[
            { label: t.composer.photoOrVideo, icon: <Image size={18} />, onClick: () => mediaInput.current?.click() },
            { label: t.composer.file, icon: <FileText size={18} />, onClick: () => fileInput.current?.click() },
            ...(chat.me.canSendPolls
              ? [{ label: t.composer.poll, icon: <BarChart3 size={18} />, onClick: () => setPollOpen(true) }]
              : []),
          ]}
        />
      )}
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
  );
}
