import type { DraftDTO, MessageDTO } from '@timba/shared';
import { get, put } from './api';
import { t } from '../strings';
import { toast, useStore } from '../store';

interface LocalDraft { text?: string; revision: number; replyToId: number | null; dirty: boolean }
let uid = 0, records: Record<string, LocalDraft> = {}, running = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let poll: ReturnType<typeof setInterval> | undefined;
const storageKey = () => `tg_draft_sync:${uid}`;
function persist() { try { localStorage.setItem(storageKey(), JSON.stringify(records)); } catch {} }
export function draftReply(key: string) { return records[key]?.replyToId ?? null; }
export function queueDraft(key: string, replyToId?: number | null) {
  if (!uid || !/^draft:\d+(?::\d+)?$/.test(key)) return;
  const prev = records[key];
  const text = useStore.getState().drafts[key] ?? '';
  const reply = replyToId === undefined ? prev?.replyToId ?? null : replyToId;
  if (prev?.text === text && prev.replyToId === reply) return;
  records[key] = { text, revision: prev?.revision ?? 0, replyToId: reply, dirty: true };
  persist(); clearTimeout(timer); timer = setTimeout(() => void syncDrafts(), 600);
}
export function receiveDraft(d: DraftDTO) {
  if (!uid || !d || (records[d.key]?.revision ?? 0) >= d.revision) return;
  // An acknowledgement to our in-flight write is reconciled in syncDrafts.
  if (records[d.key]?.dirty) return;
  apply(d);
}
function apply(d: DraftDTO) {
  records[d.key] = { text: d.text, revision: d.revision, replyToId: d.replyToId, dirty: false };
  useStore.setState(s => ({ drafts: { ...s.drafts, [d.key]: d.text } })); persist(); saveTexts();
  window.dispatchEvent(new CustomEvent('draft-remote', { detail: d }));
}
function saveTexts() { try { localStorage.setItem(`tg_drafts:${uid}`, JSON.stringify(useStore.getState().drafts)); } catch {} }
export function startDraftSync(id: number) {
  if (uid === id) return;
  uid = id; records = {}; clearTimeout(timer); clearInterval(poll);
  try { records = JSON.parse(localStorage.getItem(storageKey()) ?? '{}'); } catch {}
  for (const [key, text] of Object.entries(useStore.getState().drafts)) if (text && /^draft:/.test(key) && !records[key]) records[key] = { text, revision: 0, replyToId: null, dirty: true };
  poll = setInterval(() => { if (document.visibilityState === 'visible') void syncDrafts(); }, 15_000);
  void syncDrafts();
}
export function stopDraftSync() { uid = 0; records = {}; clearTimeout(timer); clearInterval(poll); }
export async function syncDrafts() {
  if (!uid || running) return;
  const account = uid; running = true;
  try {
    const remote = await get<DraftDTO[]>('/api/me/drafts');
    if (account !== uid) return;
    for (const d of remote) {
      if (!records[d.key]?.dirty) receiveDraft(d);
    }
    for (const [key, record] of Object.entries(records)) {
      if (!record.dirty || account !== uid) continue;
      const text = useStore.getState().drafts[key] ?? '', replyToId = record.replyToId;
      const result = await put<{ draft: DraftDTO; conflict: boolean }>('/api/me/drafts', { key, text, replyToId, revision: record.revision });
      if (account !== uid) return;
      if (result.conflict) {
        useStore.setState(s => ({ drafts: { ...s.drafts, [`conflict:${key}`]: s.drafts[key] ?? text } }));
        apply(result.draft); toast(t.enhance.draftConflict);
      } else {
        const changed = records[key] !== record;
        records[key] = { ...records[key]!, revision: result.draft.revision, dirty: changed };
        persist();
      }
    }
  } catch { /* Pending drafts stay on this account's disk and retry on reconnect/focus. */ }
  finally { running = false; if (uid && Object.values(records).some(r => r.dirty)) { clearTimeout(timer); timer = setTimeout(() => void syncDrafts(), 3000); } }
}
export async function loadDraftReply(key: string): Promise<MessageDTO | null> {
  const id = draftReply(key); return id ? get<MessageDTO>(`/api/messages/${id}`).catch(() => null) : null;
}
window.addEventListener('online', () => void syncDrafts());
window.addEventListener('focus', () => void syncDrafts());
