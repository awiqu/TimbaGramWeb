import {
  BOT_ABOUT_MAX,
  BOT_COMMAND_RE,
  BOT_DESCRIPTION_MAX,
  BOT_NAME_MAX,
  USERNAME_RE,
  isBotUsername,
  type BotCommandDTO,
  type BotLedgerItem,
  type BotUsernameCheck,
  type MyBotDTO,
  type MyBotDetailDTO,
  type MyBotsDTO,
} from '@timba/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, del, get, patch, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { fullName, viewerDate } from '../lib/format';
import { pickAndUploadPhoto } from '../lib/pick';
import { loadBank, toast, toastError, ui, useStore } from '../store';
import { t } from '../strings';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';

/**
 * The bot manager, in the spirit of Telegram's BotFather mini app: a list of your bots, a short «new bot» form
 * with a live check of the username, and a page for every bot (profile, commands, token, settings, till, delete).
 * The same page opens in the admin panel for any bot.
 */

const m = t.bots.mgr;
const coins = (n: number) => (n === -1 ? '∞' : n.toLocaleString('ru-RU'));

/** Open the chat with a bot (closing the admin panel and the settings on the way). */
function useOpenChat() {
  const navigate = useNavigate();
  return (username: string) => {
    ui.setAdminOpen(false);
    ui.setSidebar('chats');
    navigate(`/u/${username}`);
  };
}

function errorText(e: unknown) {
  return e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e);
}

// ---------- the username check ----------

type Check = 'idle' | 'checking' | 'same' | BotUsernameCheck;

/** Live check of a bot username: the rules are tested here, whether it is free — on the server. */
function useUsernameCheck(username: string, current?: string): Check {
  const [state, setState] = useState<Check>('idle');
  useEffect(() => {
    if (!username) return setState('idle');
    if (current && username === current) return setState('same');
    if (!USERNAME_RE.test(username)) return setState('invalid');
    if (!isBotUsername(username)) return setState('not_bot');
    setState('checking');
    let stale = false;
    const timer = setTimeout(() => {
      get<{ result: BotUsernameCheck }>(`/api/mybots/check?username=${encodeURIComponent(username)}`)
        .then((r) => !stale && setState(r.result))
        .catch(() => !stale && setState('idle'));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [username, current]);
  return state;
}

function CheckLine({ state }: { state: Check }) {
  if (state === 'idle') return <small className="muted-text">{m.usernameHint}</small>;
  if (state === 'checking') return <small className="bm-check muted-text"><Spinner size={12} /> {m.checking}</small>;
  if (state === 'ok' || state === 'same') {
    return (
      <small className="bm-check good">
        <Check size={14} /> {m.usernameOk}
      </small>
    );
  }
  const text = state === 'invalid' ? m.usernameInvalid : state === 'not_bot' ? m.usernameNotBot : m.usernameTaken;
  return (
    <small className="bm-check bad">
      <X size={14} /> {text}
    </small>
  );
}

const cleanUsername = (v: string) => v.replace(/^@/, '').replace(/\s/g, '');

/** An avatar colour for a bot that has no id yet. */
const previewId = (s: string) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0);

// ---------- the list ----------

export function BotsHome() {
  const [data, setData] = useState<MyBotsDTO | null>(null);
  useEffect(() => {
    get<MyBotsDTO>('/api/mybots').then(setData).catch(toastError);
  }, []);
  if (!data) return <div className="bm-center"><Spinner /></div>;
  const full = data.bots.length >= data.max;
  return (
    <div className="bm">
      <div className="bm-hero bm-rise">
        <div className="bm-hero-icon">
          <Bot size={38} />
        </div>
        <h2>{m.heroTitle}</h2>
        <p>{m.heroText}</p>
        <button className="btn primary bm-big" disabled={!data.createEnabled || full} onClick={() => ui.setSidebar('botNew')}>
          <Plus size={20} /> {m.create}
        </button>
        <small className="muted-text">
          {!data.createEnabled ? m.createOff : full ? m.limitReached(data.max) : m.createPrice(data.price)}
        </small>
      </div>

      {data.bots.length === 0 ? (
        <div className="bm-empty bm-rise" style={{ animationDelay: '80ms' }}>
          <b>{m.emptyTitle}</b>
          <span>{m.emptyText}</span>
        </div>
      ) : (
        <>
          <div className="settings-caption bm-caption">
            {m.title}
            <span>{m.botsCount(data.bots.length, data.max)}</span>
          </div>
          <div className="bm-list">
            {data.bots.map((b, i) => (
              <BotCard key={b.user.id} bot={b} index={i} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BotCard({ bot, index }: { bot: MyBotDTO; index: number }) {
  return (
    <button
      className="bm-card bm-rise"
      style={{ animationDelay: `${80 + index * 50}ms` }}
      onClick={() => {
        useStore.setState({ botManageId: bot.user.id });
        ui.setSidebar('bot');
      }}
    >
      <Avatar id={bot.user.id} name={fullName(bot.user)} fileId={bot.user.avatarFileId} size={54} />
      <div className="bm-card-main">
        <b>{fullName(bot.user)}</b>
        <span className="muted-text">@{bot.user.username}</span>
        <div className="bm-chips">
          <span className="bm-chip coin">
            <Wallet size={12} /> {coins(bot.walletBalance)}
          </span>
          <span className="bm-chip">{m.commandsShort(bot.commands.length)}</span>
          {bot.disabled && <span className="bm-chip bad">{m.frozen}</span>}
        </div>
      </div>
      <ChevronRight size={18} className="ios-chevron" />
    </button>
  );
}

// ---------- a new bot ----------

export function BotCreate() {
  const [info, setInfo] = useState<MyBotsDTO | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<MyBotDetailDTO | null>(null);
  const balance = useStore((s) => s.bank?.balance);
  const check = useUsernameCheck(username);
  const openChat = useOpenChat();
  useEffect(() => {
    void loadBank();
    get<MyBotsDTO>('/api/mybots').then(setInfo).catch(toastError);
  }, []);

  if (created) {
    return (
      <div className="bm">
        <div className="bm-done bm-rise">
          <div className="bm-done-check">
            <Check size={44} strokeWidth={3} />
          </div>
          <h2>{m.createdTitle}</h2>
          <p className="muted-text">{m.createdText}</p>
          <TokenBox token={created.token ?? ''} />
          <div className="bm-actions">
            <button
              className="btn primary"
              onClick={() => {
                useStore.setState({ botManageId: created.user.id });
                ui.setSidebar('bot');
              }}
            >
              {m.openBot}
            </button>
            <button className="btn" onClick={() => openChat(created.user.username)}>
              <MessageCircle size={17} /> {m.openChat}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const price = info?.price ?? 0;
  const infinite = balance === -1;
  const short = balance !== undefined && !infinite && balance < price;
  const ready = name.trim().length > 0 && (check === 'ok') && !short && !!info?.createEnabled;
  async function submit() {
    setBusy(true);
    try {
      const r = await post<{ bot: MyBotDetailDTO }>('/api/mybots', { name: name.trim(), username });
      void loadBank();
      setCreated(r.bot);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  const previewName = name.trim() || m.namePlaceholder;
  return (
    <div className="bm">
      <div className="bm-preview bm-rise">
        <Avatar id={previewId(username || name)} name={previewName} size={72} />
        <b>{previewName}</b>
        <span className="muted-text">@{username || m.usernamePlaceholder}</span>
        <small className="muted-text">{m.newPreview}</small>
      </div>

      <div className="bm-form bm-rise" style={{ animationDelay: '70ms' }}>
        <label className="field">
          <span>{m.name}</span>
          <input value={name} maxLength={BOT_NAME_MAX} placeholder={m.namePlaceholder} onChange={(e) => setName(e.target.value)} autoFocus />
          <small className="muted-text">{m.nameHint}</small>
        </label>
        <label className="field">
          <span>{m.username}</span>
          <div className="input-prefix">
            <b>@</b>
            <input
              value={username}
              maxLength={32}
              placeholder={m.usernamePlaceholder}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => setUsername(cleanUsername(e.target.value))}
            />
          </div>
          <CheckLine state={check} />
        </label>
      </div>

      <div className="bm-box bm-rise" style={{ animationDelay: '140ms' }}>
        <div className="bm-kv">
          <span>{m.price}</span>
          <b>{t.bank.coins(price)}</b>
        </div>
        <div className="bm-kv">
          <span>{m.yourBalance}</span>
          <b className={short ? 'bad' : ''}>{balance === undefined ? '…' : t.bank.coins(balance)}</b>
        </div>
        {short && <small className="bad">{m.notEnough}</small>}
        <small className="muted-text">{m.createPrice(price)}</small>
      </div>

      <button className="btn primary bm-big bm-submit bm-rise" style={{ animationDelay: '200ms' }} disabled={!ready || busy} onClick={() => void submit()}>
        {busy ? <Spinner size={20} /> : m.createFor(price)}
      </button>
    </div>
  );
}

// ---------- the token ----------

function TokenBox({ token, onRevoke }: { token: string; onRevoke?: () => void }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const masked = token.replace(/:.*/, ':••••••••••••••••••••••••');
  return (
    <div className="bm-token">
      <code className={shown ? 'shown' : ''}>{shown ? token : masked}</code>
      <div className="bm-token-actions">
        <button className="btn small" onClick={() => setShown((v) => !v)}>
          {shown ? <EyeOff size={16} /> : <Eye size={16} />} {shown ? m.tokenHide : m.tokenShow}
        </button>
        <button
          className="btn small"
          onClick={async () => {
            if (await copyText(token)) {
              setCopied(true);
              toast(m.tokenCopied);
              setTimeout(() => setCopied(false), 1600);
            }
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />} {m.tokenCopy}
        </button>
        {onRevoke && (
          <button className="btn small danger-outline" onClick={onRevoke}>
            <KeyRound size={16} /> {m.tokenRevoke}
          </button>
        )}
      </div>
      <small className="muted-text">{m.tokenWarn}</small>
    </div>
  );
}

// ---------- editing sheets ----------

function Sheet({
  title,
  children,
  onClose,
  onSave,
  saveLabel = m.save,
  canSave = true,
  extra,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  onSave: () => Promise<void>;
  saveLabel?: string;
  canSave?: boolean;
  extra?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          {extra}
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={busy || !canSave}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave();
                onClose();
              } catch (e) {
                toastError(e);
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner size={16} /> : saveLabel}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

function TextSheet({
  title,
  value,
  max,
  multiline,
  hint,
  required,
  onSave,
  onClose,
}: {
  title: string;
  value: string;
  max: number;
  multiline?: boolean;
  hint?: string;
  required?: boolean;
  onSave: (v: string) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState(value);
  const ok = (!required || text.trim().length > 0) && text.length <= max && text !== value;
  return (
    <Sheet title={title} onClose={onClose} canSave={ok} onSave={() => onSave(text.trim())}>
      <label className="field">
        {multiline ? (
          <textarea value={text} rows={5} maxLength={max} autoFocus onChange={(e) => setText(e.target.value)} />
        ) : (
          <input value={text} maxLength={max} autoFocus onChange={(e) => setText(e.target.value)} />
        )}
        <small className="bm-counter muted-text">
          {hint && <span>{hint}</span>}
          <i>
            {text.length}/{max}
          </i>
        </small>
      </label>
    </Sheet>
  );
}

function UsernameSheet({ current, onSave, onClose }: { current: string; onSave: (v: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(current);
  const check = useUsernameCheck(text, current);
  return (
    <Sheet title={m.username2} onClose={onClose} canSave={check === 'ok'} onSave={() => onSave(text)}>
      <label className="field">
        <div className="input-prefix">
          <b>@</b>
          <input value={text} maxLength={32} autoFocus autoCapitalize="none" spellCheck={false} onChange={(e) => setText(cleanUsername(e.target.value))} />
        </div>
        <CheckLine state={check} />
      </label>
    </Sheet>
  );
}

function CommandSheet({
  command,
  onSave,
  onDelete,
  onClose,
}: {
  command: BotCommandDTO | null;
  onSave: (c: BotCommandDTO) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(command?.command ?? '');
  const [desc, setDesc] = useState(command?.description ?? '');
  const clean = name.replace(/^\//, '').toLowerCase();
  const valid = BOT_COMMAND_RE.test(clean) && desc.trim().length > 0;
  return (
    <Sheet
      title={command ? m.editCommand : m.addCommand}
      onClose={onClose}
      canSave={valid}
      onSave={() => onSave({ command: clean, description: desc.trim() })}
      extra={
        onDelete && (
          <button
            className="btn text danger"
            onClick={async () => {
              try {
                await onDelete();
                onClose();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {m.deleteCommand}
          </button>
        )
      }
    >
      <label className="field">
        <span>{m.commandName}</span>
        <div className="input-prefix">
          <b>/</b>
          <input value={name} maxLength={33} autoFocus autoCapitalize="none" spellCheck={false} onChange={(e) => setName(e.target.value.replace(/\s/g, ''))} />
        </div>
        <small className={name && !BOT_COMMAND_RE.test(clean) ? 'bad' : 'muted-text'}>{m.commandNameHint}</small>
      </label>
      <label className="field">
        <span>{m.commandDescription}</span>
        <input value={desc} maxLength={256} onChange={(e) => setDesc(e.target.value)} />
        <small className="muted-text">{m.commandDescriptionHint}</small>
      </label>
    </Sheet>
  );
}

// ---------- the page of one bot ----------

type Sheets = 'name' | 'username' | 'about' | 'description' | { command: number | 'new' } | 'balance' | 'revoke' | 'delete' | null;

export function BotPage({ id, admin, onGone }: { id: number; admin?: boolean; onGone: () => void }) {
  const meId = useStore((s) => s.me?.id);
  const [bot, setBot] = useState<MyBotDetailDTO | null>(null);
  const [sheet, setSheet] = useState<Sheets>(null);
  const [ledger, setLedger] = useState<{ items: BotLedgerItem[]; hasMore: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const openChat = useOpenChat();
  const gone = useRef(onGone);
  gone.current = onGone;

  const reload = () =>
    get<MyBotDetailDTO>(`/api/mybots/${id}`)
      .then(setBot)
      .catch((e) => {
        toastError(e);
        gone.current();
      });
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!bot) return <div className="bm-center"><Spinner /></div>;
  const isOwner = bot.owner?.id === meId;
  const editable = !bot.builtin;

  /** One change of the bot; the page shows what the server answers. */
  async function save(body: Record<string, unknown>, message: string | null = m.saved) {
    const next = await patch<MyBotDetailDTO>(`/api/mybots/${id}`, body);
    setBot(next);
    if (message) toast(message);
  }
  async function safely(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  const setCommands = (list: BotCommandDTO[]) => save({ commands: list });

  async function changePhoto() {
    await safely(async () => {
      const f = await pickAndUploadPhoto();
      if (f) await save({ avatarFileId: f.id }, m.photoSaved);
    });
  }

  const openLedger = async (offset = 0) => {
    try {
      const r = await get<{ items: BotLedgerItem[]; hasMore: boolean }>(`/api/mybots/${id}/ledger?offset=${offset}`);
      setLedger((cur) => (offset && cur ? { items: [...cur.items, ...r.items], hasMore: r.hasMore } : r));
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="bm">
      <div className="bm-hero bm-rise">
        <div className="bm-photo">
          <Avatar id={bot.user.id} name={fullName(bot.user)} fileId={bot.user.avatarFileId} size={104} />
          {editable && (
            <button className="bm-photo-btn" onClick={() => void changePhoto()} disabled={busy} aria-label={m.tapPhoto} title={m.tapPhoto}>
              {busy ? <Spinner size={18} /> : <Camera size={18} />}
            </button>
          )}
        </div>
        <h2>{fullName(bot.user)}</h2>
        <span className="muted-text">@{bot.user.username}</span>
        <div className="bm-chips center">
          <span className="bm-chip coin">
            <Wallet size={12} /> {coins(bot.walletBalance)} ТК
          </span>
          <span className="bm-chip">{viewerDate(bot.createdAt)}</span>
          {bot.disabled && <span className="bm-chip bad">{m.frozen}</span>}
          {bot.webhook && <span className="bm-chip">{m.botsOnWebhook}</span>}
        </div>
        <div className="bm-actions">
          <button className="btn primary" onClick={() => openChat(bot.user.username)}>
            <MessageCircle size={17} /> {m.openChat}
          </button>
          {editable && bot.user.avatarFileId && (
            <button className="btn" disabled={busy} onClick={() => void safely(() => save({ avatarFileId: null }, m.photoSaved))}>
              {m.removePhoto}
            </button>
          )}
        </div>
      </div>

      {/* profile */}
      <div className="settings-caption bm-caption">{m.sectionProfile}</div>
      <div className="bm-group bm-rise" style={{ animationDelay: '60ms' }}>
        <FieldRow label={m.name2} value={fullName(bot.user)} disabled={!editable} onClick={() => setSheet('name')} />
        <FieldRow label={m.username2} value={`@${bot.user.username}`} disabled={!editable} onClick={() => setSheet('username')} />
        <FieldRow label={m.about} value={bot.about} empty={m.aboutEmpty} disabled={!editable} onClick={() => setSheet('about')} />
        <FieldRow label={m.description} value={bot.description} empty={m.descriptionEmpty} disabled={!editable} onClick={() => setSheet('description')} />
      </div>

      {/* commands */}
      <div className="settings-caption bm-caption">{m.sectionCommands}</div>
      <div className="bm-group bm-rise" style={{ animationDelay: '100ms' }}>
        {bot.commands.length === 0 && <div className="bm-hint">{m.commandsEmpty}</div>}
        {bot.commands.map((c, i) => (
          <button key={c.command} className="bm-cmd" disabled={!editable} onClick={() => setSheet({ command: i })}>
            <b>/{c.command}</b>
            <span>{c.description}</span>
            <ChevronRight size={16} className="ios-chevron" />
          </button>
        ))}
        {editable && (
          <button className="bm-add" onClick={() => setSheet({ command: 'new' })}>
            <Plus size={18} /> {m.addCommand}
          </button>
        )}
        <div className="bm-hint">{m.commandsHint}</div>
      </div>

      {/* token */}
      {bot.token && (
        <>
          <div className="settings-caption bm-caption">{m.sectionToken}</div>
          <div className="bm-group bm-rise" style={{ animationDelay: '140ms' }}>
            <TokenBox token={bot.token} onRevoke={editable ? () => setSheet('revoke') : undefined} />
          </div>
        </>
      )}

      {/* settings */}
      <div className="settings-caption bm-caption">{m.sectionSettings}</div>
      <div className="bm-group bm-rise" style={{ animationDelay: '180ms' }}>
        <div className="bm-switch">
          <div>
            <b>{m.canJoinGroups}</b>
            <small className="muted-text">{m.canJoinGroupsHint}</small>
          </div>
          <Toggle checked={bot.canJoinGroups} disabled={!editable} onChange={(v) => void safely(() => save({ canJoinGroups: v }, null))} />
        </div>
        <div className="bm-switch">
          <div>
            <b>{m.privacy}</b>
            <small className="muted-text">{m.privacyHint}</small>
          </div>
          <Toggle checked={bot.privacyMode} disabled={!editable} onChange={(v) => void safely(() => save({ privacyMode: v }, null))} />
        </div>
      </div>

      {/* till */}
      {editable && (
        <>
          <div className="settings-caption bm-caption">{m.sectionWallet}</div>
          <div className="bm-group bm-rise" style={{ animationDelay: '220ms' }}>
            <div className="bm-balance">
              <span>{m.balance}</span>
              <b>{coins(bot.walletBalance)} ТК</b>
              <small className="muted-text">{m.stats(bot.paidInvoices, bot.earned)}</small>
            </div>
            <div className={`bm-seg${isOwner ? '' : ' disabled'}`} data-on={bot.wallet}>
              <i />
              <button className={bot.wallet === 'bot' ? 'on' : ''} disabled={!isOwner || busy} onClick={() => bot.wallet !== 'bot' && void safely(() => save({ wallet: 'bot' }))}>
                {m.walletBot}
              </button>
              <button className={bot.wallet === 'owner' ? 'on' : ''} disabled={!isOwner || busy} onClick={() => bot.wallet !== 'owner' && void safely(() => save({ wallet: 'owner' }))}>
                {m.walletOwner}
              </button>
            </div>
            <div className="bm-hint">{!isOwner && !bot.builtin ? m.walletOwnerOnly : bot.wallet === 'owner' ? m.walletOwnerHint : m.walletBotHint}</div>
            {bot.wallet === 'owner' && bot.ownBalance > 0 && (
              <div className="bm-kv pad">
                <span>{m.botAccount}</span>
                <b>{coins(bot.ownBalance)} ТК</b>
              </div>
            )}
            {isOwner && bot.ownBalance > 0 && (
              <button
                className="bm-add"
                disabled={busy}
                onClick={() =>
                  void safely(async () => {
                    const r = await post<{ withdrawn: number; bot: MyBotDetailDTO }>(`/api/mybots/${id}/withdraw`, {});
                    setBot(r.bot);
                    void loadBank();
                    toast(m.withdrawn(r.withdrawn));
                    if (ledger) void openLedger();
                  })
                }
              >
                <ArrowDownLeft size={18} /> {m.withdraw(bot.ownBalance)}
              </button>
            )}
            <button className="bm-add" onClick={() => (ledger ? setLedger(null) : void openLedger())}>
              <ChevronRight size={18} className={`bm-turn${ledger ? ' open' : ''}`} /> {m.history}
            </button>
            {ledger && (
              <div className="bm-ledger">
                {ledger.items.length === 0 && <div className="bm-hint">{m.historyEmpty}</div>}
                {ledger.items.map((x) => (
                  <div key={x.id} className="bm-ledger-row">
                    <span className={`bm-ledger-icon${x.amount < 0 ? ' out' : ''}`}>{x.amount < 0 ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}</span>
                    <div>
                      <b>
                        {{ payment: m.ledgerPayment, refund: m.ledgerRefund, payout: m.ledgerPayout, withdraw: m.ledgerWithdraw, deposit: m.ledgerDeposit }[x.type]}
                        {x.user ? ` · @${x.user.username}` : ''}
                      </b>
                      <small className="muted-text">{viewerDate(x.createdAt)}</small>
                    </div>
                    <span className={x.amount < 0 ? 'bad' : 'good'}>
                      {x.amount > 0 ? '+' : '−'}
                      {Math.abs(x.amount)}
                    </span>
                  </div>
                ))}
                {ledger.hasMore && (
                  <button className="bm-add" onClick={() => void openLedger(ledger.items.length)}>
                    {m.historyMore}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* the admin's own controls */}
      {admin && editable && (
        <>
          <div className="settings-caption bm-caption">{m.sectionAdmin}</div>
          <div className="bm-group bm-rise" style={{ animationDelay: '240ms' }}>
            <div className="bm-kv pad">
              <span>{m.owner}</span>
              <b>{bot.owner ? `@${bot.owner.username}` : m.noOwner}</b>
            </div>
            <div className="bm-switch">
              <div>
                <b>{m.frozenToggle}</b>
                <small className="muted-text">{m.frozenHint}</small>
              </div>
              <Toggle
                checked={bot.disabled}
                onChange={(v) => void safely(async () => void (await patch(`/api/admin/bots/${id}`, { disabled: v }), await reload()))}
              />
            </div>
            <div className="bm-switch">
              <div>
                <b>{m.paymentsToggle}</b>
                <small className="muted-text">{m.paymentsHint}</small>
              </div>
              <Toggle
                checked={bot.paymentsEnabled}
                onChange={(v) => void safely(async () => void (await patch(`/api/admin/bots/${id}`, { paymentsEnabled: v }), await reload()))}
              />
            </div>
            <button className="bm-add" onClick={() => setSheet('balance')}>
              <Wallet size={18} /> {m.setBalance}
            </button>
          </div>
        </>
      )}

      {/* danger */}
      {editable && (
        <>
          <div className="settings-caption bm-caption">{m.sectionDanger}</div>
          <div className="bm-group bm-rise" style={{ animationDelay: '260ms' }}>
            <button className="bm-danger" onClick={() => setSheet('delete')}>
              <Trash2 size={18} /> {m.delete}
            </button>
            <div className="bm-hint">{m.deleteHint}</div>
          </div>
        </>
      )}

      {sheet === 'name' && (
        <TextSheet title={m.name2} value={fullName(bot.user)} max={BOT_NAME_MAX} required onSave={(v) => save({ name: v })} onClose={() => setSheet(null)} />
      )}
      {sheet === 'username' && <UsernameSheet current={bot.user.username} onSave={(v) => save({ username: v })} onClose={() => setSheet(null)} />}
      {sheet === 'about' && <TextSheet title={m.about} value={bot.about} max={BOT_ABOUT_MAX} hint={m.aboutHint} onSave={(v) => save({ about: v })} onClose={() => setSheet(null)} />}
      {sheet === 'description' && (
        <TextSheet
          title={m.description}
          value={bot.description}
          max={BOT_DESCRIPTION_MAX}
          multiline
          hint={m.descriptionHint}
          onSave={(v) => save({ description: v })}
          onClose={() => setSheet(null)}
        />
      )}
      {typeof sheet === 'object' && sheet && 'command' in sheet && (
        <CommandSheet
          command={sheet.command === 'new' ? null : (bot.commands[sheet.command] ?? null)}
          onClose={() => setSheet(null)}
          onSave={async (c) => {
            const list = [...bot.commands];
            if (sheet.command === 'new') list.push(c);
            else list[sheet.command] = c;
            await setCommands(list);
          }}
          onDelete={sheet.command === 'new' ? undefined : () => setCommands(bot.commands.filter((_, i) => i !== sheet.command))}
        />
      )}
      {sheet === 'revoke' && (
        <Confirm
          title={m.tokenRevokeTitle}
          text={m.tokenRevokeText}
          confirmLabel={m.tokenRevoke}
          danger
          onClose={() => setSheet(null)}
          onConfirm={async () => {
            try {
              setBot(await post<MyBotDetailDTO>(`/api/mybots/${id}/revoke`));
              toast(m.tokenRevoked);
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
      {sheet === 'balance' && <BalanceSheet bot={bot} onClose={() => setSheet(null)} onDone={() => void reload()} />}
      {sheet === 'delete' && (
        <DeleteSheet
          bot={bot}
          onClose={() => setSheet(null)}
          onDeleted={() => {
            toast(m.deleteDone);
            void loadBank();
            gone.current();
          }}
        />
      )}
    </div>
  );
}

function FieldRow({ label, value, empty, onClick, disabled }: { label: string; value: string; empty?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="bm-field" onClick={onClick} disabled={disabled}>
      <small>{label}</small>
      <span className={value ? '' : 'muted-text'}>{value || empty}</span>
      {!disabled && <ChevronRight size={16} className="ios-chevron" />}
    </button>
  );
}

function BalanceSheet({ bot, onClose, onDone }: { bot: MyBotDetailDTO; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(String(bot.ownBalance));
  const n = Number(v);
  const valid = v.trim() !== '' && Number.isInteger(n) && n >= -1;
  return (
    <Sheet
      title={m.setBalance}
      onClose={onClose}
      canSave={valid}
      onSave={async () => {
        await post('/api/admin/bank/give', { userId: bot.user.id, amount: n, set: true, reason: '', notify: false });
        onDone();
      }}
    >
      <label className="field">
        <span>{m.setBalanceLabel}</span>
        <input value={v} inputMode="numeric" autoFocus onChange={(e) => setV(e.target.value.replace(/[^\d-]/g, ''))} />
        <small className="muted-text">{m.setBalanceHint}</small>
      </label>
    </Sheet>
  );
}

function DeleteSheet({ bot, onClose, onDeleted }: { bot: MyBotDetailDTO; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const u = bot.user.username;
  const ok = typed.trim().replace(/^@/, '').toLowerCase() === u.toLowerCase();
  return (
    <Sheet
      title={m.deleteTitle(u)}
      onClose={onClose}
      canSave={ok}
      saveLabel={m.delete}
      onSave={async () => {
        await del(`/api/mybots/${bot.user.id}`);
        onDeleted();
      }}
    >
      <p className="muted-text">{m.deleteHint}</p>
      <label className="field">
        <span>{m.deleteType(u)}</span>
        <input value={typed} autoFocus autoCapitalize="none" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
      </label>
    </Sheet>
  );
}

/** The page of a bot inside a window: the admin panel opens it for any bot. */
export function BotManageModal({ id, onClose }: { id: number; onClose: () => void }) {
  return (
    <Modal title={m.manage} onClose={onClose} wide className="bm-modal">
      <BotPage id={id} admin onGone={onClose} />
    </Modal>
  );
}
