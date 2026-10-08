import type {
  AccountDTO,
  AppStatus,
  BankInfo,
  BotInfoDTO,
  ChatDTO,
  FolderDTO,
  MeDTO,
  MessageDTO,
  PollDTO,
  Prefs,
  ReactionDTO,
  ReactionsEvent,
  UserDTO,
} from '@timba/shared';
import { MESSAGES_PAGE } from '@timba/shared';
import { create } from 'zustand';
import { ApiError, del, get, post, put, setApiErrorHook } from '../lib/api';
import { showIncoming } from '../lib/incoming';
import { applyPrefs, currentTheme, loadLocalPrefs, saveLocalPrefs } from '../lib/theme';
import { t } from '../strings';

export type Phase = 'loading' | 'auth' | 'main' | 'banned' | 'maintenance';
export type SidebarView =
  | 'chats'
  | 'contacts'
  | 'calls'
  | 'settings'
  | 'profile'
  | 'appearance'
  | 'notifications'
  | 'bankNotifications'
  | 'supportNotifications'
  | 'folders'
  | 'privacy'
  | 'sessions'
  | 'about'
  | 'newGroup'
  | 'newChannel'
  | 'pupsobank'
  | 'bankTransfer'
  | 'bankAi'
  | 'bankHistory'
  | 'premium'
  | 'games'
  | 'casino'
  | 'stickers'
  | 'stickerPack'
  | 'pvp'
  | 'pvpMatch'
  | 'support'
  | 'supportNew'
  | 'supportTicket'
  | 'advanced'
  | 'bots'
  | 'botNew'
  | 'bot';
export type InfoTarget = { kind: 'chat' } | { kind: 'user'; userId: number };
export type AdminTab =
  | 'stats'
  | 'users'
  | 'chats'
  | 'groups'
  | 'bank'
  | 'premium'
  | 'badges'
  | 'support'
  | 'payments'
  | 'brand'
  | 'access'
  | 'features'
  | 'messages'
  | 'labels'
  | 'uploads'
  | 'bots';
/** where the admin panel opens: a section (none = the section list), optionally the chats of one user */
export interface AdminTarget {
  tab?: AdminTab;
  userId?: number;
  username?: string;
}

interface ChatMessages {
  items: MessageDTO[];
  hasMore: boolean;
  /** the window does not reach the latest message (after a jump to an old message) */
  hasNewer: boolean;
  loading: boolean;
  loaded: boolean;
}

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

interface State {
  phase: Phase;
  me: MeDTO | null;
  status: AppStatus | null;
  banReason: string;
  /** the ban is on the device, not on the account */
  banDevice: boolean;
  prefs: Prefs;

  chats: Record<number, ChatDTO>;
  chatsLoaded: boolean;
  messages: Record<number, ChatMessages>;
  users: Record<number, UserDTO>;
  /** bumped when somebody's profile changed (badge, captions, awards, Премиум): an open profile reloads */
  profileRev: number;
  /** bumped when the contacts changed (a profile, the import): the "Контакты" tab loads the list again */
  contactsRev: number;
  typing: Record<number, Record<number, number>>;
  /** what each of them is making: 'typing', 'voice' or 'round' ("chatId:userId") */
  typingAction: Record<string, string>;
  membersVersion: Record<number, number>;
  pendingJump: { chatId: number; messageId: number } | null;
  folders: FolderDTO[];

  sidebar: SidebarView;
  /** the folder shown in the chat list: the tabs above the list on a phone, the rail on a computer */
  folderTab: number | 'all';
  /** the support ticket shown in the 'supportTicket' view */
  supportTicketId: number | null;
  /** the bot whose page is open in the bot manager */
  botManageId: number | null;
  info: InfoTarget | null;
  adminOpen: boolean;
  adminTarget: AdminTarget;
  bank: BankInfo | null;
  /** unsent text per chat ("draft:<chatId>" or "draft:<chatId>:<threadId>"), kept in localStorage */
  drafts: Record<string, string>;
  /** recipient picked before opening the transfer screen (from a profile) */
  bankTransferTo: UserDTO | null;
  /** the admin changed the version after this tab loaded */
  updateAvailable: string | null;
  /** every account signed in on this browser, the open one first */
  accounts: AccountDTO[];
  toasts: Toast[];
  /** bots seen so far: their commands, description and settings (lib/bots.ts) */
  botInfo: Record<number, BotInfoDTO>;
  /** the bots of each group: user ids */
  chatBots: Record<number, number[]>;
  /** buttons under bot messages waiting for the bot's answer: "<messageId>|<data>" */
  botPending: Record<string, true>;
  /** the bot answered a button with an alert */
  botAlert: string | null;
  /** the invoice whose payment window is open */
  payInvoiceId: number | null;
  /** t.me/bot?start=…: the person asked to start this bot chat with a parameter */
  botStart: { chatId: number; payload: string } | null;
}

/**
 * Drafts are kept per account ("tg_drafts:<userId>"): several accounts may share one browser, and a draft must
 * never reach the server of another one. The drafts saved before that (one key for all) go to the first account.
 */
const LEGACY_DRAFTS_KEY = 'tg_drafts';
const draftsKey = (uid: number) => `tg_drafts:${uid}`;
/** when each draft last changed (the server's time once it is synced), also for erased ones */
const draftsAtKey = (uid: number) => `tg_drafts_at:${uid}`;
let draftsOwner: number | null = null;
let draftAt: Record<string, number> = {};

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** The drafts of the account that just signed in. */
function loadDraftsFor(uid: number): Record<string, string> {
  draftsOwner = uid;
  let drafts = readJson<Record<string, string>>(draftsKey(uid));
  if (!drafts) {
    drafts = readJson<Record<string, string>>(LEGACY_DRAFTS_KEY) ?? {};
    try {
      localStorage.removeItem(LEGACY_DRAFTS_KEY);
    } catch {
      /* private mode */
    }
  }
  // erased drafts are remembered for a month, like on the server
  const old = Date.now() - 30 * 86400_000;
  draftAt = Object.fromEntries(Object.entries(readJson<Record<string, number>>(draftsAtKey(uid)) ?? {}).filter(([, at]) => at > old));
  return drafts;
}

function loadFolderTab(): number | 'all' {
  try {
    const v = localStorage.getItem('folderTab');
    return v && v !== 'all' ? Number(v) : 'all';
  } catch {
    return 'all';
  }
}

const emptyMessages = (): ChatMessages => ({ items: [], hasMore: true, hasNewer: false, loading: false, loaded: false });

export const useStore = create<State>(() => ({
  phase: 'loading',
  me: null,
  status: null,
  banReason: '',
  banDevice: false,
  prefs: loadLocalPrefs(),
  chats: {},
  chatsLoaded: false,
  messages: {},
  users: {},
  profileRev: 0,
  contactsRev: 0,
  typing: {},
  typingAction: {},
  membersVersion: {},
  pendingJump: null,
  folders: [],
  sidebar: 'chats',
  folderTab: loadFolderTab(),
  supportTicketId: null,
  botManageId: null,
  info: null,
  adminOpen: false,
  adminTarget: {},
  bank: null,
  drafts: {},
  bankTransferTo: null,
  updateAvailable: null,
  accounts: [],
  toasts: [],
  botInfo: {},
  chatBots: {},
  botPending: {},
  botAlert: null,
  payInvoiceId: null,
  botStart: null,
}));

const set = useStore.setState;
const st = useStore.getState;

// ---------- global error routing ----------
setApiErrorHook((e: ApiError) => {
  if (e.status === 401 && st().phase === 'main') resetSession();
  else if (e.code === 'banned') set({ phase: 'banned', banReason: String(e.data?.reason ?? ''), banDevice: !!e.data?.device });
  else if (e.code === 'maintenance') set({ phase: 'maintenance' });
});

// ---------- toasts ----------
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3500);
}

/** The people in "Контакты" changed: every open list and profile reloads. */
export const contactsChanged = () => set((s) => ({ contactsRev: s.contactsRev + 1 }));

export function toastError(e: unknown) {
  if (e instanceof ApiError && (e.code === 'banned' || e.code === 'maintenance' || e.code === 'aborted')) return;
  toast(e instanceof Error ? e.message : t.common.error, 'error');
}

// ---------- session ----------
export function resetSession() {
  // the next account to sign in here has drafts of its own
  draftsOwner = null;
  draftAt = {};
  for (const timer of draftTimers.values()) clearTimeout(timer);
  draftTimers.clear();
  set({
    drafts: {},
    phase: 'auth',
    bank: null,
    bankTransferTo: null,
    me: null,
    chats: {},
    chatsLoaded: false,
    messages: {},
    users: {},
    typing: {},
    folders: [],
    pendingJump: null,
    sidebar: 'chats',
    supportTicketId: null,
    botManageId: null,
    info: null,
    adminOpen: false,
    botInfo: {},
    chatBots: {},
    botPending: {},
    botAlert: null,
    payInvoiceId: null,
    botStart: null,
  });
}

export async function bootstrap() {
  try {
    const status = await get<AppStatus>('/api/app/status');
    set({ status });
  } catch {
    /* offline: continue */
  }
  try {
    const me = await get<MeDTO>('/api/auth/me');
    setMe(me);
    set({ phase: 'main' });
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'banned' || e.code === 'maintenance')) return;
    set({ phase: 'auth' });
  }
}

export function setMe(me: MeDTO) {
  const prefs = { ...loadLocalPrefs(), ...me.prefs };
  saveLocalPrefs(prefs);
  applyPrefs(prefs);
  const drafts = draftsOwner === me.id ? st().drafts : loadDraftsFor(me.id);
  set((s) => ({ me, prefs, drafts, users: { ...s.users, [me.id]: me } }));
}

/** Reload the own profile (premium given, extended or taken away). */
export async function refreshMe() {
  try {
    setMe(await get<MeDTO>('/api/auth/me'));
  } catch {
    /* offline: the next bootstrap brings it */
  }
}

/** ТимбаГрам Премиум is active for the signed-in user. */
export const useIsPremium = () => useStore((s) => !!s.me?.premiumUntil && s.me.premiumUntil > Date.now());

export function updatePrefs(patch: Prefs) {
  const prefs: Prefs = { ...st().prefs, ...patch };
  // settings saved before themes were the only choice turn into the closest theme once anything changes
  prefs.colorTheme = currentTheme(prefs).id;
  delete prefs.accent;
  delete prefs.wallpaper;
  set({ prefs });
  saveLocalPrefs(prefs);
  applyPrefs(prefs);
  put('/api/me/prefs', prefs).catch(() => {});
}

export async function logout() {
  if (st().me?.impersonator) return returnToAdmin();
  await loadAccounts();
  // a different account may log in on this browser next: don't leave it subscribed;
  // with another account signed in, the subscription moves over to it after the reload
  if (st().accounts.length < 2) await import('../lib/push').then((p) => p.disablePush()).catch(() => {});
  const r = await post<{ switched?: boolean }>('/api/auth/logout').catch(() => null);
  if (r?.switched) return location.assign('/');
  resetSession();
}

// ---------- several accounts ----------
export async function loadAccounts() {
  try {
    set({ accounts: await get<AccountDTO[]>('/api/auth/accounts') });
  } catch {
    /* offline: keep what we have */
  }
}

/** The open account waits in the list, the login page opens for another one. */
export async function addAccount() {
  try {
    await post('/api/auth/accounts/add');
    location.assign('/');
  } catch (e) {
    toastError(e);
  }
}

/** The page reloads into the other account: nothing of the current one stays in memory. */
export async function switchAccount(userId: number) {
  try {
    await post('/api/auth/accounts/switch', { userId });
    location.assign('/');
  } catch (e) {
    toastError(e);
    void loadAccounts();
  }
}

/** The global admin signs in as another user; the page reloads into their account. */
export async function impersonate(userId: number) {
  try {
    await post(`/api/admin/users/${userId}/impersonate`);
    location.assign('/');
  } catch (e) {
    toastError(e);
  }
}

export async function returnToAdmin() {
  try {
    await post('/api/auth/impersonate/return');
  } catch {
    /* the admin session is gone: the reload shows the login page */
  }
  location.assign('/');
}

// ---------- drafts ----------
export const draftKey = (chatId: number, threadId?: number | null) => (threadId ? `draft:${chatId}:${threadId}` : `draft:${chatId}`);

function storeDraft(key: string, text: string, at: number) {
  const drafts = { ...st().drafts };
  if (text.trim()) drafts[key] = text;
  else delete drafts[key];
  draftAt[key] = at;
  set({ drafts });
  if (draftsOwner === null) return;
  try {
    localStorage.setItem(draftsKey(draftsOwner), JSON.stringify(drafts));
    localStorage.setItem(draftsAtKey(draftsOwner), JSON.stringify(draftAt));
  } catch {
    /* private mode */
  }
}

// a draft goes to the server a moment after the typing stops, so that the other devices have it
const draftTimers = new Map<string, ReturnType<typeof setTimeout>>();
function pushDraft(key: string) {
  clearTimeout(draftTimers.get(key));
  draftTimers.set(
    key,
    setTimeout(() => {
      draftTimers.delete(key);
      const text = st().drafts[key] ?? '';
      put<{ at: number }>('/api/drafts', { key, text })
        .then((r) => {
          // the server's clock from now on: it is what the other devices compare with
          if ((st().drafts[key] ?? '') === text) storeDraft(key, text, r.at);
        })
        .catch(() => {});
    }, 1000),
  );
}

export function setDraft(key: string, text: string) {
  if ((st().drafts[key] ?? '') === text) return;
  storeDraft(key, text, Date.now());
  if (st().me) pushDraft(key);
}

/** A draft written on another device (or tab): taken over unless the one here is newer. */
export function applyRemoteDraft(key: string, text: string, at: number) {
  if ((draftAt[key] ?? 0) >= at || draftTimers.has(key)) return;
  storeDraft(key, text, at);
}

/** After signing in: the newer of the two wins for every draft; what only this device has goes to the server. */
export async function syncDrafts() {
  let remote: Record<string, { text: string; at: number }>;
  try {
    remote = await get<Record<string, { text: string; at: number }>>('/api/drafts');
  } catch {
    return;
  }
  for (const [key, d] of Object.entries(remote)) applyRemoteDraft(key, d.text, d.at);
  for (const key of new Set([...Object.keys(st().drafts), ...Object.keys(draftAt)])) {
    const r = remote[key];
    if (!r ? !!st().drafts[key] : (draftAt[key] ?? 0) > r.at && (st().drafts[key] ?? '') !== r.text) pushDraft(key);
  }
}

// ---------- PupsoBank ----------
export async function loadBank() {
  try {
    set({ bank: await get<BankInfo>('/api/bank') });
  } catch (e) {
    toastError(e);
  }
}

export const setBankBalance = (balance: number) => set((s) => (s.bank ? { bank: { ...s.bank, balance } } : {}));

/** Open the transfer screen, optionally with the recipient already chosen. */
export function openBankTransfer(to: UserDTO | null = null) {
  set({ bankTransferTo: to, sidebar: 'bankTransfer' });
}

// ---------- users ----------
export function rememberUsers(list: (UserDTO | null | undefined)[]) {
  const add: Record<number, UserDTO> = {};
  const meId = st().me?.id;
  // our own profile comes from /me; public copies may have privacy applied
  for (const u of list) if (u && u.id !== meId) add[u.id] = u;
  if (Object.keys(add).length) set((s) => ({ users: { ...s.users, ...add } }));
}

export function patchUser(id: number, patch: Partial<UserDTO>) {
  set((s) => {
    const cur = s.users[id];
    const chats = { ...s.chats };
    for (const c of Object.values(chats)) {
      if (c.peer?.id === id) chats[c.id] = { ...c, peer: { ...c.peer, ...patch } };
    }
    const me = s.me && s.me.id === id ? { ...s.me, ...patch } : s.me;
    return { users: cur ? { ...s.users, [id]: { ...cur, ...patch } } : s.users, chats, me };
  });
}

// ---------- chats ----------
// A chat muted "for an hour" has to turn loud again by itself: the server tells only when it ends.
const muteTimers = new Map<number, ReturnType<typeof setTimeout>>();

/** The chat as it is right now: an elapsed timed mute is dropped, a running one gets a timer. */
function withMuteExpiry(c: ChatDTO): ChatDTO {
  const until = c.me.notificationsMutedUntil;
  clearTimeout(muteTimers.get(c.id));
  muteTimers.delete(c.id);
  if (!c.me.notificationsMuted || !until) return c;
  if (until <= Date.now()) return { ...c, me: { ...c.me, notificationsMuted: false, notificationsMutedUntil: null } };
  // setTimeout fires at once beyond ~24.8 days, so long mutes are re-armed in pieces
  const wake = () => {
    const cur = st().chats[c.id];
    if (cur?.me.notificationsMutedUntil !== until) return;
    if (until > Date.now()) return muteTimers.set(c.id, setTimeout(wake, Math.min(until - Date.now(), 2 ** 30)));
    muteTimers.delete(c.id);
    patchChat(c.id, { me: { ...cur.me, notificationsMuted: false, notificationsMutedUntil: null } });
  };
  muteTimers.set(c.id, setTimeout(wake, Math.min(until - Date.now(), 2 ** 30)));
  return c;
}

export async function loadChats() {
  const list = await get<ChatDTO[]>('/api/chats');
  const chats: Record<number, ChatDTO> = {};
  for (const c of list) chats[c.id] = withMuteExpiry(c);
  // keep non-member chats being previewed
  for (const c of Object.values(st().chats)) if (!c.me.isMember && !chats[c.id]) chats[c.id] = c;
  rememberUsers(list.map((c) => c.peer));
  set({ chats, chatsLoaded: true });
}

export function upsertChat(c: ChatDTO) {
  rememberUsers([c.peer]);
  set((s) => ({ chats: { ...s.chats, [c.id]: withMuteExpiry(c) } }));
}

export async function fetchChat(id: number): Promise<ChatDTO | null> {
  try {
    const c = await get<ChatDTO>(`/api/chats/${id}`);
    upsertChat(c);
    return c;
  } catch {
    return null;
  }
}

export function removeChat(id: number) {
  set((s) => {
    const chats = { ...s.chats };
    delete chats[id];
    const messages = { ...s.messages };
    delete messages[id];
    return { chats, messages };
  });
}

export function patchChat(id: number, patch: Partial<ChatDTO>) {
  set((s) => (s.chats[id] ? { chats: { ...s.chats, [id]: { ...s.chats[id]!, ...patch } } } : {}));
}

// ---------- messages ----------
/**
 * Messages are stored per feed: a chat's main feed under its id, the comments under a
 * channel post under the negative post id.
 */
export const feedKey = (chatId: number, threadId?: number | null) => (threadId ? -threadId : chatId);
const feedUrl = (chatId: number, threadId?: number | null) =>
  threadId ? `/api/chats/${chatId}/threads/${threadId}` : `/api/chats/${chatId}/messages`;

async function loadFeed(
  chatId: number,
  threadId: number | null | undefined,
  query: string,
  apply: (list: MessageDTO[], prev: ChatMessages) => Partial<ChatMessages>,
  guard: (cur: ChatMessages) => boolean = () => true,
) {
  const key = feedKey(chatId, threadId);
  const cur = st().messages[key] ?? emptyMessages();
  if (cur.loading || !guard(cur)) return;
  set((s) => ({ messages: { ...s.messages, [key]: { ...cur, loading: true } } }));
  try {
    const list = await get<MessageDTO[]>(`${feedUrl(chatId, threadId)}?limit=${MESSAGES_PAGE}${query}`);
    rememberUsers(list.map((m) => m.sender));
    set((s) => {
      const prev = s.messages[key] ?? emptyMessages();
      return { messages: { ...s.messages, [key]: { ...prev, ...apply(list, prev), loading: false, loaded: true } } };
    });
  } catch (e) {
    set((s) => ({ messages: { ...s.messages, [key]: { ...(s.messages[key] ?? cur), loading: false } } }));
    throw e;
  }
}

/** Latest messages (or, with `older`, the page before the loaded ones). */
export async function loadMessages(chatId: number, older = false, threadId?: number | null) {
  const cur = st().messages[feedKey(chatId, threadId)] ?? emptyMessages();
  const before = older ? cur.items.find((m) => m.id > 0)?.id : undefined;
  await loadFeed(
    chatId,
    threadId,
    before ? `&before=${before}` : '',
    (list, prev) =>
      older
        ? { items: [...list, ...prev.items], hasMore: list.length >= MESSAGES_PAGE }
        : {
            // what came over the socket while the page was on its way is newer than the page: it stays, as do pending ones
            items: [...list, ...prev.items.filter((m) => m.id < 0 || (list.length > 0 && m.id > list[list.length - 1]!.id))],
            hasMore: list.length >= MESSAGES_PAGE,
            hasNewer: false,
          },
    (c) => !older || c.hasMore,
  );
}

/** Next page after the loaded window (it was detached from the latest messages). */
export async function loadNewer(chatId: number, threadId?: number | null) {
  const cur = st().messages[feedKey(chatId, threadId)];
  const after = cur && [...cur.items].reverse().find((m) => m.id > 0)?.id;
  if (!cur?.hasNewer || !after) return;
  await loadFeed(chatId, threadId, `&after=${after}`, (list, prev) => ({
    items: [...prev.items, ...list.filter((m) => !prev.items.some((x) => x.id === m.id))],
    hasNewer: list.length >= MESSAGES_PAGE,
  }));
}

/** Replace the loaded window with one around a message or a date (search results, calendar). */
/** Resolves once the feed has no page on its way (a jump must not be dropped because the latest page is still loading). */
function feedIdle(key: number): Promise<void> {
  if (!st().messages[key]?.loading) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useStore.subscribe((s) => {
      if (s.messages[key]?.loading) return;
      stop();
      resolve();
    });
  });
}

export async function loadAround(chatId: number, where: { id?: number; date?: number }, threadId?: number | null) {
  const query = where.id ? `&around=${where.id}` : `&date=${where.date}`;
  await feedIdle(feedKey(chatId, threadId));
  await loadFeed(chatId, threadId, query, (list) => {
    const latest = threadId ? undefined : st().chats[chatId]?.lastMessage?.id;
    const last = list[list.length - 1]?.id ?? 0;
    return { items: list, hasMore: true, hasNewer: latest !== undefined ? last < latest : list.length >= MESSAGES_PAGE / 2 };
  });
}

/** Chat + message to scroll to once the chat opens (global search). */
export function setPendingJump(jump: { chatId: number; messageId: number } | null) {
  set({ pendingJump: jump });
}

function chatMsgs(chatId: number) {
  return st().messages[chatId];
}

/** clientIds of messages sent from this tab (channel posts arrive without an author) */
const ownClientIds = new Set<string>();
export const rememberOwnClientId = (id: string) => ownClientIds.add(id);

const mergePoll = (a: PollDTO | null, b: PollDTO | null) => (a && b ? { ...a, ...b } : b);

/**
 * Same message from two sources (HTTP response vs. socket broadcast): keep what only the
 * personalized copy knows — own poll votes and authorship of own channel posts.
 */
/** Public reaction lists carry no `mine`: keep ours from the copy we already have. */
function keepMine(next: ReactionDTO[], prev: ReactionDTO[]): ReactionDTO[] {
  return next.map((r) => (r.mine !== undefined ? r : { ...r, mine: !!prev.find((p) => p.emoji === r.emoji)?.mine }));
}

function mergeMessage(old: MessageDTO, m: MessageDTO): MessageDTO {
  return {
    ...m,
    senderId: m.senderId ?? old.senderId,
    sender: m.sender ?? old.sender,
    poll: mergePoll(old.poll, m.poll),
    reactions: keepMine(m.reactions, old.reactions),
    clientId: m.clientId ?? old.clientId,
  };
}

/** Apply `fn` to a message wherever the store keeps a copy of it. */
export function mapMessage(messageId: number, fn: (m: MessageDTO) => MessageDTO) {
  set((s) => {
    const messages = { ...s.messages };
    for (const [key, cm] of Object.entries(s.messages)) {
      if (cm.items.some((m) => m.id === messageId)) {
        messages[key as unknown as number] = { ...cm, items: cm.items.map((m) => (m.id === messageId ? fn(m) : m)) };
      }
    }
    const chats = { ...s.chats };
    for (const c of Object.values(s.chats)) {
      if (c.lastMessage?.id === messageId || c.pinned.some((p) => p.id === messageId)) {
        chats[c.id] = {
          ...c,
          lastMessage: c.lastMessage?.id === messageId ? fn(c.lastMessage) : c.lastMessage,
          pinned: c.pinned.map((p) => (p.id === messageId ? fn(p) : p)),
        };
      }
    }
    return { messages, chats };
  });
}

// ---------- reactions ----------
export function applyReactionsEvent(ev: ReactionsEvent) {
  const meId = st().me?.id;
  mapMessage(ev.messageId, (m) => ({
    ...m,
    reactions: ev.reactions.map((r) => ({
      ...r,
      mine: ev.userId === meId ? r.emoji === ev.emoji : !!m.reactions.find((x) => x.emoji === r.emoji)?.mine,
    })),
  }));
}

/** Toggle a reaction: the same emoji again removes it. */
export async function react(msg: MessageDTO, emoji: string) {
  if (msg.id < 0) return;
  const current = msg.reactions.find((r) => r.mine)?.emoji;
  try {
    const reactions =
      current === emoji
        ? await del<ReactionDTO[]>(`/api/messages/${msg.id}/reaction`)
        : await post<ReactionDTO[]>(`/api/messages/${msg.id}/reaction`, { emoji });
    mapMessage(msg.id, (m) => ({ ...m, reactions }));
  } catch (e) {
    toastError(e);
  }
}

export function addMessage(m: MessageDTO, opts: { fromSelf?: boolean } = {}) {
  rememberUsers([m.sender]);
  const isOwn = m.senderId === st().me?.id || (!!m.clientId && ownClientIds.has(m.clientId));
  const key = feedKey(m.chatId, m.threadId);
  const known = !!st().messages[key]?.items.some((x) => x.id === m.id) || st().chats[m.chatId]?.lastMessage?.id === m.id;
  set((s) => {
    const cm = s.messages[key];
    const messages = { ...s.messages };
    if (cm) {
      let items = cm.items;
      if (items.some((x) => x.id === m.id)) {
        items = items.map((x) => (x.id === m.id ? mergeMessage(x, m) : x));
        // a reload already brought the real message: its pending copy goes
        if (m.clientId) items = items.filter((x) => !(x.id < 0 && x.clientId === m.clientId));
      } else if (m.clientId && items.some((x) => x.clientId === m.clientId)) {
        items = items.map((x) => (x.clientId === m.clientId ? m : x));
      } else if (!cm.hasNewer) {
        items = [...items, m];
      }
      messages[key] = { ...cm, items };
    }
    const chat = s.chats[m.chatId];
    const chats = { ...s.chats };
    if (chat && m.id > 0 && !m.threadId) {
      const mine = isOwn;
      const mention = !mine && !known && chat.type === 'group' && !!s.me && mentionsMe(m, s.me);
      const isNew = !chat.lastMessage || m.id > chat.lastMessage.id;
      chats[m.chatId] = {
        ...chat,
        lastMessage: isNew ? m : chat.lastMessage,
        lastActivityAt: isNew ? m.createdAt : chat.lastActivityAt,
        unreadCount: isNew && !mine && !opts.fromSelf ? chat.unreadCount + 1 : chat.unreadCount,
        lastReadId: mine && isNew ? m.id : chat.lastReadId,
        unreadMentions: mine && isNew ? [] : mention ? [...chat.unreadMentions, m.id] : chat.unreadMentions,
        // like the server: a new message brings the chat back from the archive unless it is muted
        archived: chat.archived && (chat.me.notificationsMuted || !isNew),
      };
    }
    return { messages, chats };
  });
  if (!st().chats[m.chatId]) void fetchChat(m.chatId);
  // comments only ring when they answer or mention you
  const me = st().me;
  if (!isOwn && !known && !opts.fromSelf && m.kind !== 'service' && (!m.threadId || (me && mentionsMe(m, me)))) {
    notifyIncoming(m);
  }
}

/** Does the message mention the user or reply to them? */
export function mentionsMe(m: MessageDTO, me: Pick<UserDTO, 'id' | 'username'>): boolean {
  if (m.kind === 'service' || m.senderId === me.id) return false;
  if (m.replyTo?.senderId === me.id) return true;
  const re = new RegExp(`(^|[^a-zA-Z0-9_])@${me.username}(?![a-zA-Z0-9_])`, 'i');
  return re.test(m.text);
}

/** The user jumped to a mention: don't offer it again. */
export function consumeMention(chatId: number, messageId: number) {
  set((s) => {
    const c = s.chats[chatId];
    return c ? { chats: { ...s.chats, [chatId]: { ...c, unreadMentions: c.unreadMentions.filter((x) => x !== messageId) } } } : {};
  });
}

// ---------- in-app notifications ----------
let activeChat: () => number | null = () => null;
export function setActiveChatGetter(fn: () => number | null) {
  activeChat = fn;
}

function notifyIncoming(m: MessageDTO) {
  const s = st();
  const chat = s.chats[m.chatId];
  if (!chat || !chat.me.isMember || m.silent) return;
  // a mention rings even in a muted chat
  if (chat.me.notificationsMuted && !(s.me && mentionsMe(m, s.me))) return;
  const seen = document.visibilityState === 'visible' && document.hasFocus() && activeChat() === m.chatId;
  // the app is open on another screen: a card over it, like a push
  if (document.visibilityState === 'visible' && activeChat() !== m.chatId) showIncoming(m);
  if (s.prefs.notifySound === false || seen) return;
  void import('../lib/push').then((p) => p.playNotificationSound());
}

/** "печатает…", "записывает голосовое…" or "записывает видео…" for whoever does it first. */
export function typingLabel(chatId: number, userId: number): 'typing' | 'voice' | 'round' {
  const a = st().typingAction[`${chatId}:${userId}`];
  return a === 'voice' || a === 'round' ? a : 'typing';
}

/** Total unread in chats with notifications on — shown in the tab title. */
export function unreadTotal(chats: Record<number, ChatDTO>) {
  let n = 0;
  for (const c of Object.values(chats)) if (c.me.isMember && !c.me.notificationsMuted) n += c.unreadCount || (c.markedUnread ? 1 : 0);
  return n;
}

// ---------- chat list: pins, archive, folders ----------
export async function setBlocked(userId: number, blocked: boolean) {
  try {
    await (blocked ? post(`/api/users/${userId}/block`) : del(`/api/users/${userId}/block`));
    toast(blocked ? t.privacy.blockedDone : t.privacy.unblockedDone);
    return true;
  } catch (e) {
    toastError(e);
    return false;
  }
}

export async function pinChat(chatId: number, pinned: boolean) {
  try {
    upsertChat(await post<ChatDTO>(`/api/chats/${chatId}/pin`, { pinned }));
  } catch (e) {
    toastError(e);
  }
}

export async function archiveChat(chatId: number, archived: boolean) {
  try {
    upsertChat(await post<ChatDTO>(`/api/chats/${chatId}/archive`, { archived }));
    toast(archived ? t.folders.archived : t.folders.unarchived);
  } catch (e) {
    toastError(e);
  }
}

/** "Mark as unread" / "mark as read" by hand, for the chat list. */
export async function setMarkedUnread(chatId: number, unread: boolean) {
  const chat = st().chats[chatId];
  if (chat) set((s) => ({ chats: { ...s.chats, [chatId]: { ...chat, markedUnread: unread } } }));
  try {
    upsertChat(await post<ChatDTO>(`/api/chats/${chatId}/unread`, { unread }));
  } catch (e) {
    if (chat) set((s) => ({ chats: { ...s.chats, [chatId]: { ...chat, markedUnread: !unread } } }));
    toastError(e);
  }
}

/** Reads every chat at once ("Прочитать все чаты"). */
export async function readAllChats() {
  try {
    const { count } = await post<{ count: number }>('/api/chats/read-all');
    toast(t.sidebar.readAllDone(count));
    // the server fills in the rest through "message read" events; refresh the list to be sure
    const list = await get<ChatDTO[]>('/api/chats');
    for (const c of list) upsertChat(c);
  } catch (e) {
    toastError(e);
  }
}

export const setFolders = (folders: FolderDTO[]) => set({ folders });

export async function loadFolders() {
  setFolders(await get<FolderDTO[]>('/api/folders'));
}

/** `seconds` (with muted): off for that long, otherwise for good. */
export async function setNotifications(chatId: number, muted: boolean, seconds?: number) {
  try {
    upsertChat(await post<ChatDTO>(`/api/chats/${chatId}/notifications`, { muted, seconds }));
  } catch (e) {
    toastError(e);
  }
}

export function updatePoll(poll: PollDTO) {
  set((s) => {
    const touch = (m: MessageDTO) => (m.poll?.id === poll.id ? { ...m, poll: { ...m.poll, ...poll } } : m);
    const messages = { ...s.messages };
    for (const [id, cm] of Object.entries(s.messages)) {
      if (cm.items.some((m) => m.poll?.id === poll.id)) messages[Number(id)] = { ...cm, items: cm.items.map(touch) };
    }
    const chats = { ...s.chats };
    for (const c of Object.values(s.chats)) {
      if (c.lastMessage?.poll?.id === poll.id || c.pinned.some((p) => p.poll?.id === poll.id)) {
        chats[c.id] = { ...c, lastMessage: c.lastMessage && touch(c.lastMessage), pinned: c.pinned.map(touch) };
      }
    }
    return { messages, chats };
  });
}

export function addPending(m: MessageDTO) {
  const key = feedKey(m.chatId, m.threadId);
  set((s) => {
    const cm = s.messages[key] ?? { ...emptyMessages(), loaded: true, hasMore: false };
    return { messages: { ...s.messages, [key]: { ...cm, items: [...cm.items, m] } } };
  });
}

export function dropPending(_chatId: number, clientId: string) {
  set((s) => {
    const messages = { ...s.messages };
    for (const [k, cm] of Object.entries(s.messages)) {
      if (cm.items.some((x) => x.clientId === clientId)) {
        messages[k as unknown as number] = { ...cm, items: cm.items.filter((x) => x.clientId !== clientId) };
      }
    }
    return { messages };
  });
}

export function replaceMessage(m: MessageDTO) {
  mapMessage(m.id, (x) => mergeMessage(x, m));
}

export function removeMessages(chatId: number, ids: number[]) {
  const idset = new Set(ids);
  const hadLast = !!st().chats[chatId]?.lastMessage && idset.has(st().chats[chatId]!.lastMessage!.id);
  set((s) => {
    // the ids may live in the chat feed or in comment threads of its posts
    const messages = { ...s.messages };
    for (const [k, cm] of Object.entries(s.messages)) {
      if (cm.items.some((x) => idset.has(x.id))) {
        messages[k as unknown as number] = { ...cm, items: cm.items.filter((x) => !idset.has(x.id)) };
      }
    }
    const chat = s.chats[chatId];
    const chats = chat
      ? { ...s.chats, [chatId]: { ...chat, pinned: chat.pinned.filter((p) => !idset.has(p.id)) } }
      : s.chats;
    return { messages, chats };
  });
  // refresh last message / unread counters from server
  if (hadLast || st().chats[chatId]?.unreadCount) void fetchChat(chatId);
}

export function markReadLocal(chatId: number, userId: number, lastReadId: number) {
  // read on another device while this one holds no latest page of the chat: only the server can count what is left
  const feed = st().messages[chatId];
  if (userId === st().me?.id && (!feed?.loaded || feed.hasNewer) && lastReadId > (st().chats[chatId]?.lastReadId ?? 0)) {
    void fetchChat(chatId);
    return;
  }
  set((s) => {
    const chat = s.chats[chatId];
    if (!chat) return {};
    if (userId === s.me?.id) {
      const unread = (s.messages[chatId]?.items ?? []).filter(
        (m) => m.id > lastReadId && m.senderId !== s.me?.id && m.id > 0,
      ).length;
      return {
        chats: {
          ...s.chats,
          [chatId]: {
            ...chat,
            lastReadId: Math.max(chat.lastReadId, lastReadId),
            unreadCount: Math.min(chat.unreadCount, unread),
            unreadMentions: chat.unreadMentions.filter((x) => x > lastReadId),
          },
        },
      };
    }
    return { chats: { ...s.chats, [chatId]: { ...chat, othersReadId: Math.max(chat.othersReadId, lastReadId) } } };
  });
}

const readTimers: Record<number, ReturnType<typeof setTimeout>> = {};
export function markRead(chatId: number) {
  const s = st();
  const chat = s.chats[chatId];
  // opening a chat taken for "unread" by hand removes the mark
  if (chat?.markedUnread) void setMarkedUnread(chatId, false);
  const items = s.messages[chatId]?.items ?? [];
  const last = [...items].reverse().find((m) => m.id > 0);
  if (!chat || !chat.me.isMember || !last || last.id <= chat.lastReadId) return;
  markReadLocal(chatId, s.me!.id, last.id);
  clearTimeout(readTimers[chatId]);
  readTimers[chatId] = setTimeout(() => {
    post(`/api/chats/${chatId}/read`, { messageId: last.id }).catch(() => {});
  }, 300);
}

// ---------- typing ----------
export function setTyping(chatId: number, userId: number, action = 'typing') {
  const until = Date.now() + 5000;
  set((s) => ({
    typing: { ...s.typing, [chatId]: { ...(s.typing[chatId] ?? {}), [userId]: until } },
    typingAction: s.typingAction[`${chatId}:${userId}`] === action ? s.typingAction : { ...s.typingAction, [`${chatId}:${userId}`]: action },
  }));
  setTimeout(() => {
    set((s) => {
      const t = { ...(s.typing[chatId] ?? {}) };
      if ((t[userId] ?? 0) <= Date.now()) delete t[userId];
      return { typing: { ...s.typing, [chatId]: t } };
    });
  }, 5100);
}

export function clearTyping(chatId: number, userId: number) {
  set((s) => {
    const t = { ...(s.typing[chatId] ?? {}) };
    delete t[userId];
    return { typing: { ...s.typing, [chatId]: t } };
  });
}

export function bumpMembers(chatId: number) {
  set((s) => ({ membersVersion: { ...s.membersVersion, [chatId]: (s.membersVersion[chatId] ?? 0) + 1 } }));
}

export const ui = {
  setSidebar: (sidebar: SidebarView) => set({ sidebar }),
  setFolderTab: (folderTab: number | 'all') => {
    set({ folderTab });
    try {
      localStorage.setItem('folderTab', String(folderTab));
    } catch {
      /* ignore */
    }
  },
  openInfo: (info: InfoTarget) => set({ info }),
  closeInfo: () => set({ info: null }),
  setAdminOpen: (adminOpen: boolean) => set({ adminOpen }),
  openAdmin: (adminTarget: AdminTarget = {}) => set({ adminOpen: true, adminTarget }),
};
