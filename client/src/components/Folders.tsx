import type { ChatDTO, FolderDTO, FolderFilters } from '@timba/shared';
import { MAX_FOLDERS } from '@timba/shared';
import { Folder, MoreVertical, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { del, post, put } from '../lib/api';
import { emptyFilters, inFolder, sortChats } from '../lib/folders';
import { setFolders, toastError, useStore } from '../store';
import { Avatar, Confirm, ContextMenu, type MenuItem, Modal, Toggle } from './ui';
import { DragGrip, Sortable } from './Sortable';
import { t } from '../strings';
import { ChatTitle } from './UserName';

type FolderInput = Omit<FolderDTO, 'id'>;

const TEMPLATES: FolderInput[] = [
  { title: t.folders.tplPrivate, filters: { ...emptyFilters(), private: true }, includeIds: [], excludeIds: [] },
  { title: t.folders.tplGroups, filters: { ...emptyFilters(), groups: true }, includeIds: [], excludeIds: [] },
  { title: t.folders.tplChannels, filters: { ...emptyFilters(), channels: true }, includeIds: [], excludeIds: [] },
  {
    title: t.folders.tplUnread,
    filters: { ...emptyFilters(), private: true, groups: true, channels: true, excludeRead: true },
    includeIds: [],
    excludeIds: [],
  },
];

async function save(folder: FolderInput, id?: number) {
  const list = id ? await put<FolderDTO[]>(`/api/folders/${id}`, folder) : await post<FolderDTO[]>('/api/folders', folder);
  setFolders(list);
}

function describe(f: FolderInput): string {
  const parts: string[] = [];
  if (f.filters.private) parts.push(t.folders.private);
  if (f.filters.groups) parts.push(t.folders.groups);
  if (f.filters.channels) parts.push(t.folders.channels);
  if (f.includeIds.length) parts.push(t.folders.chatsCount(f.includeIds.length));
  return parts.join(', ') || t.folders.noChats;
}

/** Settings → Folders */
export function FoldersSettings() {
  const folders = useStore((s) => s.folders);
  const [edit, setEdit] = useState<FolderDTO | 'new' | null>(null);
  const [remove, setRemove] = useState<FolderDTO | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const suggested = TEMPLATES.filter((tpl) => !folders.some((f) => f.title === tpl.title));

  /** the folders are carried by their grip: the new order goes to the server once, on the drop */
  async function reorder(ids: number[]) {
    try {
      setFolders(await put<FolderDTO[]>('/api/folders/order', { ids }));
    } catch (e) {
      toastError(e);
      throw e;
    }
  }

  const rowMenu = (f: FolderDTO): MenuItem[] => [
    { label: t.folders.edit, icon: <Pencil size={18} />, onClick: () => setEdit(f) },
    { label: t.common.delete, icon: <Trash2 size={18} />, danger: true, onClick: () => setRemove(f) },
  ];

  return (
    <div className="folders-page">
      <div className="soft-card folders-hero">
        <span className="folders-hero-icon">
          <Folder size={34} />
        </span>
        <p>{t.folders.hint}</p>
        {folders.length < MAX_FOLDERS && (
          <button className="btn primary pill" onClick={() => setEdit('new')}>
            <Plus size={20} /> {t.folders.create}
          </button>
        )}
        {folders.length > 0 && (
          <div className="folders-list">
            <div className="soft-caption">{t.folders.mine}</div>
            <div className="soft-hint">{t.folders.dragHint}</div>
            <Sortable
              ids={folders.map((f) => f.id)}
              onReorder={reorder}
              render={(id, { handle, dragging }) => {
                const f = folders.find((x) => x.id === id)!;
                return (
                  <div className={`folder-row${dragging ? ' lifted' : ''}`}>
                    <Folder size={22} />
                    <div className="folder-row-body">
                      <div>{f.title}</div>
                      <small className="muted-text">{describe(f)}</small>
                    </div>
                    <button
                      className="icon-btn"
                      aria-label={t.folders.edit}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu({ x: r.right - 230, y: r.bottom + 4, items: rowMenu(f) });
                      }}
                    >
                      <MoreVertical size={20} />
                    </button>
                    <DragGrip handle={handle} />
                  </div>
                );
              }}
            />
          </div>
        )}
      </div>
      {suggested.length > 0 && folders.length < MAX_FOLDERS && (
        <div className="soft-card">
          <div className="soft-caption">{t.folders.suggested}</div>
          {suggested.map((tpl) => (
            <div key={tpl.title} className="folder-row suggested">
              <div className="folder-row-body">
                <div>{tpl.title}</div>
                <small className="muted-text">{describe(tpl)}</small>
              </div>
              <button className="round-add" aria-label={t.folders.add} onClick={() => save(tpl).catch(toastError)}>
                <Plus size={22} />
              </button>
            </div>
          ))}
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {edit && <FolderEditModal folder={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {remove && (
        <Confirm
          title={t.folders.deleteTitle}
          text={t.folders.deleteText(remove.title)}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setRemove(null)}
          onConfirm={() =>
            del<FolderDTO[]>(`/api/folders/${remove.id}`)
              .then(setFolders)
              .catch(toastError)
          }
        />
      )}
    </div>
  );
}

function ChatRowMini({ chat, onRemove }: { chat: ChatDTO; onRemove?: () => void }) {
  return (
    <div className="chat-item compact">
      <Avatar
        id={chat.type === 'private' && chat.peer ? chat.peer.id : chat.id}
        name={chat.title}
        fileId={chat.type === 'private' ? chat.peer?.avatarFileId : chat.avatarFileId}
        size={32}
      />
      <div className="chat-item-body">
        <span className="chat-item-title">
          <ChatTitle chat={chat} />
        </span>
      </div>
      {onRemove && (
        <button className="icon-btn small" onClick={onRemove} aria-label={t.composer.remove}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function FolderEditModal({ folder, onClose }: { folder: FolderDTO | null; onClose: () => void }) {
  const chatsMap = useStore((s) => s.chats);
  const [title, setTitle] = useState(folder?.title ?? '');
  const [filters, setFilters] = useState<FolderFilters>(folder?.filters ?? emptyFilters());
  const [includeIds, setIncludeIds] = useState<number[]>(folder?.includeIds ?? []);
  const [excludeIds, setExcludeIds] = useState<number[]>(folder?.excludeIds ?? []);
  const [picking, setPicking] = useState<'include' | 'exclude' | null>(null);
  const [busy, setBusy] = useState(false);
  const flag = (k: keyof FolderFilters) => (v: boolean) => setFilters({ ...filters, [k]: v });

  const draft: FolderDTO = { id: 0, title, filters, includeIds, excludeIds };
  const count = Object.values(chatsMap).filter((c) => inFolder(c, draft)).length;

  async function submit() {
    setBusy(true);
    try {
      await save({ title: title.trim(), filters, includeIds, excludeIds }, folder?.id);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const types: [keyof FolderFilters, string][] = [
    ['private', t.folders.private],
    ['groups', t.folders.groups],
    ['channels', t.folders.channels],
  ];
  const excl: [keyof FolderFilters, string][] = [
    ['excludeMuted', t.folders.excludeMuted],
    ['excludeRead', t.folders.excludeRead],
    ['excludeArchived', t.folders.excludeArchived],
  ];

  return (
    <Modal
      title={folder ? t.folders.editTitle : t.folders.newTitle}
      onClose={onClose}
      className="poll-modal"
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={busy || !title.trim()} onClick={() => void submit()}>
            {t.common.save}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t.folders.name}</span>
        <input autoFocus value={title} maxLength={24} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="settings-group">
        <div className="settings-caption">{t.folders.include}</div>
        {types.map(([k, label]) => (
          <div key={k} className="settings-row">
            <span>{label}</span>
            <Toggle checked={filters[k]} onChange={flag(k)} />
          </div>
        ))}
        {includeIds.map((id) => chatsMap[id] && (
          <ChatRowMini key={id} chat={chatsMap[id]!} onRemove={() => setIncludeIds(includeIds.filter((x) => x !== id))} />
        ))}
        <button className="btn small" onClick={() => setPicking('include')}>
          <Plus size={16} /> {t.folders.addChats}
        </button>
      </div>
      <div className="settings-group">
        <div className="settings-caption">{t.folders.exclude}</div>
        {excl.map(([k, label]) => (
          <div key={k} className="settings-row">
            <span>{label}</span>
            <Toggle checked={filters[k]} onChange={flag(k)} />
          </div>
        ))}
        {excludeIds.map((id) => chatsMap[id] && (
          <ChatRowMini key={id} chat={chatsMap[id]!} onRemove={() => setExcludeIds(excludeIds.filter((x) => x !== id))} />
        ))}
        <button className="btn small" onClick={() => setPicking('exclude')}>
          <Plus size={16} /> {t.folders.excludeChats}
        </button>
      </div>
      <div className="muted-text small">{t.folders.matching(count)}</div>
      {picking && (
        <ChatPicker
          selected={picking === 'include' ? includeIds : excludeIds}
          onClose={() => setPicking(null)}
          onDone={(ids) => {
            if (picking === 'include') {
              setIncludeIds(ids);
              setExcludeIds(excludeIds.filter((x) => !ids.includes(x)));
            } else {
              setExcludeIds(ids);
              setIncludeIds(includeIds.filter((x) => !ids.includes(x)));
            }
            setPicking(null);
          }}
        />
      )}
    </Modal>
  );
}

function ChatPicker({ selected, onClose, onDone }: { selected: number[]; onClose: () => void; onDone: (ids: number[]) => void }) {
  const chatsMap = useStore((s) => s.chats);
  const [ids, setIds] = useState<number[]>(selected);
  const [q, setQ] = useState('');
  const list = useMemo(
    () =>
      sortChats(Object.values(chatsMap).filter((c) => c.me.isMember)).filter(
        (c) => !q || c.title.toLowerCase().includes(q.toLowerCase()),
      ),
    [chatsMap, q],
  );
  return (
    <Modal
      title={t.folders.pickChats}
      onClose={onClose}
      className="picker-modal"
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" onClick={() => onDone(ids)}>
            {t.common.save}
          </button>
        </>
      }
    >
      <div className="search-box inline">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.forward.search} />
      </div>
      <div className="picker-list">
        {list.map((c) => (
          <label key={c.id} className="check-row">
            <input
              type="checkbox"
              checked={ids.includes(c.id)}
              onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))}
            />
            <ChatRowMini chat={c} />
          </label>
        ))}
      </div>
    </Modal>
  );
}

/** Chat menu → "Add to folder": tick the folders this chat should be in. */
export function ChatFoldersModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const folders = useStore((s) => s.folders);
  const [busy, setBusy] = useState(false);

  async function toggle(f: FolderDTO, on: boolean) {
    setBusy(true);
    const without = { ...f, includeIds: f.includeIds.filter((x) => x !== chat.id), excludeIds: f.excludeIds.filter((x) => x !== chat.id) };
    // remove: exclude explicitly if the filters would still match
    const next = on
      ? { ...without, includeIds: [...without.includeIds, chat.id] }
      : inFolder(chat, without)
        ? { ...without, excludeIds: [...without.excludeIds, chat.id] }
        : without;
    try {
      await save({ title: next.title, filters: next.filters, includeIds: next.includeIds, excludeIds: next.excludeIds }, f.id);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t.folders.addToFolder} onClose={onClose}>
      {folders.map((f) => (
        <label key={f.id} className="check-row">
          <input type="checkbox" disabled={busy} checked={inFolder(chat, f)} onChange={(e) => void toggle(f, e.target.checked)} />
          <span>{f.title}</span>
        </label>
      ))}
    </Modal>
  );
}
