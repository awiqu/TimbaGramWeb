import {
  ADMIN_PERMISSION_KEYS,
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_NEW_ADMIN_PERMISSIONS,
  NO_ADMIN_PERMISSIONS,
  hasAdminPermission,
  type AdminPermissionKey,
  type AdminPermissions,
  type AdminUserDTO,
  type SiteAdminDTO,
  type SiteAdminsOverviewDTO,
  type UserDTO,
} from '@timba/shared';
import {
  AlertTriangle,
  Crown,
  EyeOff,
  KeyRound,
  Mail,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, del, get, patch, post } from '../lib/api';
import { fullName } from '../lib/format';
import { refreshMe, toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { OtpCodeInput, ResendCodeBar, useCooldownTimer } from './OtpCodeInput';
import { UserName } from './UserName';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';

export interface PermissionMeta {
  key: AdminPermissionKey;
  label: string;
  hint: string;
  sensitive?: boolean;
}

export interface PermissionGroup {
  id: string;
  title: string;
  subtitle?: string;
  items: PermissionMeta[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    id: 'moderation',
    title: 'Обзор, модерация и поддержка',
    subtitle: 'Базовые разделы админ-панели без доступа к чужим перепискам',
    items: [
      {
        key: 'stats',
        label: 'Статистика и аналитика',
        hint: 'Графики сообщений, онлайн, регистрация новых людей и топ отправителей',
      },
      {
        key: 'users',
        label: 'Управление пользователями',
        hint: 'Просмотр профилей, бан аккаунтов и устройств, сессии, смена пароля и почты',
      },
      {
        key: 'groups',
        label: 'Каталог групп и каналов',
        hint: 'Список всех групп и каналов, просмотр их статистики, накрутка подписчиков и удаление',
      },
      {
        key: 'badges',
        label: 'Значки, теги и награды',
        hint: 'Каталог значков у имени, цветные подписи под ником и награды в профилях',
      },
      {
        key: 'support',
        label: 'Оператор поддержки',
        hint: 'Папка «Поддержка» в списке чатов, ответы на обращения от лица оператора',
      },
    ],
  },
  {
    id: 'sensitive',
    title: 'Конфиденциальный доступ',
    subtitle: 'По умолчанию выключено для всех новых администраторов',
    items: [
      {
        key: 'chats',
        label: 'Чтение и отправка в чужих ЛС',
        hint: 'Просмотр личных переписок пользователей, отправка от их имени и удаление любых сообщений',
        sensitive: true,
      },
      {
        key: 'impersonate',
        label: 'Вход под чужим аккаунтом',
        hint: 'Авторизация в мессенджере от лица любого обычного пользователя',
        sensitive: true,
      },
      {
        key: 'supergroup',
        label: 'Суперправа в чатах и скрытые контакты',
        hint: 'Вход и модерация закрытых групп/каналов без приглашения, перехват владельца, скрытые телефон и почта',
        sensitive: true,
      },
    ],
  },
  {
    id: 'economy',
    title: 'Рассылки, экономика и контент',
    items: [
      {
        key: 'notifications',
        label: 'Центр уведомлений и рассылки',
        hint: 'Кампании Push и Email, расписание, шаблоны писем и объявления',
      },
      {
        key: 'bank',
        label: 'ТимбаКоины, Премиум и платежи',
        hint: 'Балансы пользователей, проверка чеков пополнения, промокоды и реквизиты оплаты',
      },
      {
        key: 'gifts',
        label: t.gifts.admin.permission,
        hint: t.gifts.admin.hint,
      },
      {
        key: 'bots',
        label: 'Управление ботами',
        hint: 'Каталог ботов мессенджера, заморозка, платежи и отзыв токенов',
      },
      {
        key: 'games',
        label: 'Мини-игры и сохранения',
        hint: 'Прогресс игроков, редактирование значений и откат сохранений',
      },
    ],
  },
  {
    id: 'system',
    title: 'Система и права администраторов',
    items: [
      {
        key: 'settings',
        label: 'Системные настройки мессенджера',
        hint: 'Бренд и логотип, режим техработ, регистрация, лимиты загрузки, файлы и тексты',
      },
      {
        key: 'manageAdmins',
        label: 'Управление администраторами',
        hint: 'Назначение других админов и выдача им прав (только в пределах собственных прав)',
        sensitive: true,
      },
    ],
  },
];

interface RolePreset {
  id: string;
  label: string;
  build: () => AdminPermissions;
}

const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'moderator',
    label: 'Модератор',
    build: () => ({ ...DEFAULT_NEW_ADMIN_PERMISSIONS }),
  },
  {
    id: 'support',
    label: 'Поддержка',
    build: () => ({ ...NO_ADMIN_PERMISSIONS, stats: true, support: true }),
  },
  {
    id: 'content',
    label: 'Контент и рассылки',
    build: () => ({ ...NO_ADMIN_PERMISSIONS, stats: true, notifications: true, badges: true, groups: true }),
  },
  {
    id: 'safe_full',
    label: 'Все стандартные',
    build: () => ({
      ...ALL_ADMIN_PERMISSIONS,
      chats: false,
      impersonate: false,
      supergroup: false,
      manageAdmins: false,
    }),
  },
  {
    id: 'all',
    label: 'Полный доступ',
    build: () => ({ ...ALL_ADMIN_PERMISSIONS }),
  },
];

function countEnabled(perms: AdminPermissions): number {
  return ADMIN_PERMISSION_KEYS.filter((k) => perms[k]).length;
}

function clampToActor(perms: AdminPermissions, isOwnerActor: boolean, actorPerms: AdminPermissions | null): AdminPermissions {
  if (isOwnerActor) return { ...perms };
  const allowed = actorPerms ?? NO_ADMIN_PERMISSIONS;
  const out: AdminPermissions = { ...NO_ADMIN_PERMISSIONS };
  for (const k of ADMIN_PERMISSION_KEYS) {
    out[k] = Boolean(perms[k] && allowed[k]);
  }
  return out;
}

const dateShort = (ts: number) =>
  new Date(ts).toLocaleString(t.locale, { day: '2-digit', month: 'short', year: 'numeric' });

export interface AdminRoleEditorTarget {
  user: UserDTO;
  isExistingAdmin: boolean;
  isOwner?: boolean;
  initialTitle?: string;
  initialPermissions?: AdminPermissions | null;
}

export function AdminRoleEditorModal({
  target,
  onClose,
  onSaved,
}: {
  target: AdminRoleEditorTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const me = useStore((s) => s.me)!;
  const isOwnerActor = !!me.isSuperAdmin;
  const myPerms = me.adminPermissions;
  const editingOwnOwnerNote = Boolean(target.isOwner && target.user.id === me.id);

  const [title, setTitle] = useState(target.initialTitle ?? '');
  const [perms, setPerms] = useState<AdminPermissions>(() =>
    clampToActor(
      target.initialPermissions ?? DEFAULT_NEW_ADMIN_PERMISSIONS,
      isOwnerActor,
      myPerms,
    ),
  );
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const enabledCount = countEnabled(perms);

  function togglePerm(key: AdminPermissionKey, val: boolean) {
    if (!isOwnerActor && !hasAdminPermission(me, key)) return;
    setPerms((prev) => ({ ...prev, [key]: val }));
  }

  function applyPreset(preset: RolePreset) {
    setPerms(clampToActor(preset.build(), isOwnerActor, myPerms));
  }

  async function save() {
    if (!editingOwnOwnerNote && enabledCount === 0) {
      toast('Включите хотя бы одно право или снимите статус администратора');
      return;
    }
    setBusy(true);
    try {
      if (editingOwnOwnerNote) {
        await patch(`/api/admin/admins/${target.user.id}`, { title: title.trim() });
        toast('Заметка сохранена');
      } else if (target.isExistingAdmin) {
        await patch(`/api/admin/admins/${target.user.id}`, {
          title: title.trim(),
          permissions: perms,
        });
        toast(`Права @${target.user.username} обновлены`);
      } else {
        await post('/api/admin/admins', {
          userId: target.user.id,
          title: title.trim(),
          permissions: perms,
        });
        toast(`@${target.user.username} назначен администратором`);
      }
      onSaved();
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function removeAdmin() {
    setBusy(true);
    try {
      await del(`/api/admin/admins/${target.user.id}`);
      toast(`Права администратора сняты с @${target.user.username}`);
      onSaved();
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={
        editingOwnOwnerNote
          ? 'Главный администратор'
          : target.isExistingAdmin
            ? 'Настройка прав админа'
            : 'Назначить администратора'
      }
      onClose={onClose}
      className="admin-role-modal"
      footer={
        <div className="admin-role-footer">
          {target.isExistingAdmin && !target.isOwner && (
            <button
              type="button"
              className="btn text danger"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
            >
              <Trash2 size={16} /> Снять права
            </button>
          )}
          <div className="admin-role-footer-right">
            <button type="button" className="btn text" disabled={busy} onClick={onClose}>
              {t.common.cancel}
            </button>
            <button
              type="button"
              className="btn primary small"
              disabled={busy || (!editingOwnOwnerNote && enabledCount === 0)}
              onClick={() => void save()}
            >
              {target.isExistingAdmin ? t.common.save : 'Назначить'}
            </button>
          </div>
        </div>
      }
    >
      <div className="admin-role-target">
        <Avatar id={target.user.id} name={fullName(target.user)} fileId={target.user.avatarFileId} size={46} />
        <div className="admin-role-target-info">
          <b>
            <UserName user={target.user} size="0.95em" />
          </b>
          <small className="muted-text">@{target.user.username}</small>
        </div>
        {!editingOwnOwnerNote && (
          <span className="nc-badge ok">
            {enabledCount} из {ADMIN_PERMISSION_KEYS.length} прав
          </span>
        )}
      </div>

      <div className="admin-stealth-callout">
        <EyeOff size={16} />
        <span>
          Полная невидимость: обычные пользователи не видят никаких меток, значков или особых статусов у администраторов.
        </span>
      </div>

      <label className="field" style={{ marginTop: 10 }}>
        <span>Внутренняя пометка (видна только в админ-панели)</span>
        <input
          value={title}
          maxLength={48}
          placeholder="Например: Модератор, Поддержка, Тех. админ"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>

      {editingOwnOwnerNote ? (
        <p className="muted-text" style={{ marginTop: 8 }}>
          У главного администратора всегда включены все разделы и права мессенджера.
        </p>
      ) : (
        <>
          <div className="settings-caption">Быстрые шаблоны ролей</div>
          <div className="pill-row" style={{ marginBottom: 10 }}>
            {ROLE_PRESETS.map((p) => (
              <button key={p.id} type="button" className="pill" onClick={() => applyPreset(p)}>
                {p.label}
              </button>
            ))}
            <button
              type="button"
              className="pill"
              onClick={() => setPerms({ ...NO_ADMIN_PERMISSIONS })}
            >
              Сбросить
            </button>
          </div>

          {PERMISSION_GROUPS.map((group) => (
            <div key={group.id} className="admin-perm-group">
              <div className="settings-caption">
                {group.title}
                {group.subtitle && <span className="admin-perm-sub"> — {group.subtitle}</span>}
              </div>
              <div className="settings-group">
                {group.items.map((item) => {
                  const canGrant = isOwnerActor || hasAdminPermission(me, item.key);
                  return (
                    <div
                      key={item.key}
                      className={`settings-row admin-perm-row${!canGrant ? ' disabled' : ''}`}
                    >
                      <div className="admin-perm-text">
                        <div className="admin-perm-title">
                          <span>{item.label}</span>
                          {item.sensitive && (
                            <span className="nc-badge danger">
                              <AlertTriangle size={11} /> Чувствительное
                            </span>
                          )}
                        </div>
                        <small className="muted-text">
                          {item.hint}
                          {!canGrant ? ' (недоступно: нет у вашего аккаунта)' : ''}
                        </small>
                      </div>
                      <Toggle
                        checked={perms[item.key]}
                        disabled={!canGrant}
                        onChange={(v) => togglePerm(item.key, v)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}

      {confirmRemove && (
        <Confirm
          title="Снять права администратора?"
          text={`@${target.user.username} потеряет доступ к админ-панели и всем привилегиям. Обычный аккаунт пользователя сохранится.`}
          confirmLabel="Снять права"
          danger
          onClose={() => setConfirmRemove(false)}
          onConfirm={() => void removeAdmin()}
        />
      )}
    </Modal>
  );
}

function CandidatePickerModal({
  existingAdminIds,
  title = 'Выберите пользователя',
  onClose,
  onPick,
}: {
  existingAdminIds: Set<number>;
  title?: string;
  onClose: () => void;
  onPick: (user: AdminUserDTO) => void;
}) {
  const meId = useStore((s) => s.me?.id);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<AdminUserDTO[] | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      get<AdminUserDTO[]>(`/api/admin/users?${qs}`)
        .then((rows) =>
          setUsers(
            rows.filter(
              (u) => !u.isBot && !u.isBanned && u.id !== meId && !existingAdminIds.has(u.id),
            ),
          ),
        )
        .catch(toastError);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [q, meId, existingAdminIds]);

  return (
    <Modal title={title} onClose={onClose} className="admin-candidate-modal">
      <div className="search-box inline" style={{ marginBottom: 10 }}>
        <Search size={18} />
        <input
          value={q}
          autoFocus
          placeholder="Имя, @username или почта…"
          onChange={(e) => setQ(e.target.value)}
        />
        {q && (
          <button className="icon-btn" onClick={() => setQ('')}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className="admin-candidate-list">
        {!users ? (
          <Spinner />
        ) : users.length === 0 ? (
          <div className="list-hint">Подходящие пользователи не найдены</div>
        ) : (
          users.map((u) => (
            <button
              key={u.id}
              type="button"
              className="admin-candidate-row"
              onClick={() => onPick(u)}
            >
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={40} online={u.online} />
              <div className="admin-candidate-body">
                <b>
                  <UserName user={u} size="0.92em" />
                </b>
                <small className="muted-text">
                  @{u.username}
                  {u.email ? ` · ${u.email}` : ''}
                </small>
              </div>
              <Plus size={18} className="accent" />
            </button>
          ))
        )}
      </div>
    </Modal>
  );
}

function TransferOwnershipModal({
  admins,
  emailEnabled,
  myEmailMasked,
  initialTarget,
  onClose,
  onTransferred,
}: {
  admins: SiteAdminDTO[];
  emailEnabled: boolean;
  myEmailMasked: string | null;
  initialTarget?: UserDTO | null;
  onClose: () => void;
  onTransferred: () => void;
}) {
  const me = useStore((s) => s.me)!;
  const [target, setTarget] = useState<UserDTO | null>(initialTarget ?? null);
  const [pickingAnyUser, setPickingAnyUser] = useState(false);
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState<string | null>(myEmailMasked);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useCooldownTimer(0);

  const otherAdmins = useMemo(
    () => admins.filter((a) => !a.isOwner && a.user.id !== me.id),
    [admins, me.id],
  );
  const needsEmailOtp = Boolean(emailEnabled && myEmailMasked);

  async function requestCodeOrConfirm() {
    if (!target) {
      toast('Выберите нового главного администратора');
      return;
    }
    if (!password) {
      toast('Введите текущий пароль');
      return;
    }
    setBusy(true);
    try {
      const res = await post<{
        ok: boolean;
        otpRequired: boolean;
        maskedEmail: string | null;
        cooldownSec: number;
      }>('/api/admin/admins/transfer-owner/send-code', {
        targetUserId: target.id,
        password,
      });
      if (res.otpRequired) {
        setMaskedEmail(res.maskedEmail);
        setCooldown(res.cooldownSec || 60);
        setCode('');
        setCodeError(false);
        setStep('otp');
        toast(`Код подтверждения отправлен на ${res.maskedEmail ?? 'вашу почту'}`);
      } else {
        await finalizeTransfer();
      }
    } catch (e) {
      if (e instanceof ApiError && e.data?.code === 'email_cooldown') {
        const retry = Number(e.data.retryAfterSec) || 60;
        setCooldown(retry);
        setStep('otp');
      }
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function finalizeTransfer(explicitCode?: string) {
    if (!target) return;
    const otp = explicitCode ?? code;
    if (step === 'otp' && otp.length !== 6) {
      toast('Введите 6-значный код из письма');
      return;
    }
    setBusy(true);
    setCodeError(false);
    try {
      await post('/api/admin/admins/transfer-owner', {
        targetUserId: target.id,
        password,
        ...(step === 'otp' ? { code: otp } : {}),
      });
      await refreshMe();
      toast(`Главные права переданы @${target.username}`);
      onTransferred();
      onClose();
    } catch (e) {
      if (step === 'otp') setCodeError(true);
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (!target || !password) return;
    setBusy(true);
    try {
      const res = await post<{ cooldownSec: number; maskedEmail: string | null }>(
        '/api/admin/admins/transfer-owner/send-code',
        { targetUserId: target.id, password },
      );
      setCooldown(res.cooldownSec || 60);
      setCode('');
      setCodeError(false);
      toast('Новый код отправлен на почту');
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Передача главных прав"
      onClose={onClose}
      className="admin-transfer-modal"
      footer={
        <>
          {step === 'otp' ? (
            <button type="button" className="btn text" disabled={busy} onClick={() => setStep('credentials')}>
              Назад
            </button>
          ) : (
            <button type="button" className="btn text" disabled={busy} onClick={onClose}>
              {t.common.cancel}
            </button>
          )}
          {step === 'credentials' ? (
            <button
              type="button"
              className="btn danger small"
              disabled={busy || !target || !password}
              onClick={() => void requestCodeOrConfirm()}
            >
              {needsEmailOtp ? 'Получить код на почту' : 'Подтвердить передачу'}
            </button>
          ) : (
            <button
              type="button"
              className="btn danger small"
              disabled={busy || code.length !== 6}
              onClick={() => void finalizeTransfer()}
            >
              Передать главные права
            </button>
          )}
        </>
      }
    >
      <div className="admin-transfer-warning">
        <ShieldAlert size={20} />
        <div>
          <b>Внимание: смена владельца мессенджера</b>
          <p>
            Новый главный администратор получит полный контроль над сайтом и всеми администраторами. Ваш аккаунт (
            <b>@{me.username}</b>) останется обычным администратором со всеми текущими разделами.
          </p>
        </div>
      </div>

      {step === 'credentials' ? (
        <>
          <div className="settings-caption">Кому передать главные права</div>
          {target ? (
            <div className="admin-role-target">
              <Avatar id={target.id} name={fullName(target)} fileId={target.avatarFileId} size={42} />
              <div className="admin-role-target-info">
                <b>
                  <UserName user={target} size="0.95em" />
                </b>
                <small className="muted-text">@{target.username}</small>
              </div>
              <button type="button" className="btn small" onClick={() => setTarget(null)}>
                Изменить
              </button>
            </div>
          ) : (
            <>
              {otherAdmins.length > 0 && (
                <div className="admin-candidate-list" style={{ maxHeight: 180, marginBottom: 8 }}>
                  {otherAdmins.map((a) => (
                    <button
                      key={a.user.id}
                      type="button"
                      className="admin-candidate-row"
                      onClick={() => setTarget(a.user)}
                    >
                      <Avatar id={a.user.id} name={fullName(a.user)} fileId={a.user.avatarFileId} size={36} />
                      <div className="admin-candidate-body">
                        <b>
                          <UserName user={a.user} size="0.9em" />
                        </b>
                        <small className="muted-text">
                          @{a.user.username}
                          {a.title ? ` · ${a.title}` : ' · Администратор'}
                        </small>
                      </div>
                      <Crown size={16} className="accent" />
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="btn small"
                style={{ width: '100%' }}
                onClick={() => setPickingAnyUser(true)}
              >
                <Search size={15} /> Найти любого пользователя…
              </button>
            </>
          )}

          <label className="field" style={{ marginTop: 14 }}>
            <span>
              <KeyRound size={14} style={{ verticalAlign: -2, marginRight: 5 }} />
              Текущий пароль от вашего аккаунта (@{me.username})
            </span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              placeholder="Введите ваш пароль"
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {needsEmailOtp && (
            <div className="muted-text" style={{ fontSize: 12.5, marginTop: 8 }}>
              <Mail size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
              На <b>{myEmailMasked}</b> будет отправлен одноразовый 6-значный код подтверждения.
            </div>
          )}
        </>
      ) : (
        <div className="admin-transfer-otp">
          <p className="muted-text" style={{ textAlign: 'center', marginBottom: 12 }}>
            Введите 6-значный код, отправленный на <b>{maskedEmail}</b>, чтобы передать главные права пользователю{' '}
            <b>@{target?.username}</b>:
          </p>
          <OtpCodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              setCodeError(false);
            }}
            onComplete={(completed) => void finalizeTransfer(completed)}
            disabled={busy}
            hasError={codeError}
          />
          <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void resendCode()} />
        </div>
      )}

      {pickingAnyUser && (
        <CandidatePickerModal
          existingAdminIds={new Set([me.id])}
          title="Выберите нового владельца"
          onClose={() => setPickingAnyUser(false)}
          onPick={(u) => {
            setTarget(u);
            setPickingAnyUser(false);
          }}
        />
      )}
    </Modal>
  );
}

export default function AdminRoles() {
  const me = useStore((s) => s.me)!;
  const [data, setData] = useState<SiteAdminsOverviewDTO | null>(null);
  const [pickingNew, setPickingNew] = useState(false);
  const [editing, setEditing] = useState<AdminRoleEditorTarget | null>(null);
  const [transferTarget, setTransferTarget] = useState<UserDTO | null | false>(false);

  const load = () => {
    get<SiteAdminsOverviewDTO>('/api/admin/admins')
      .then(setData)
      .catch(toastError);
  };

  useEffect(() => {
    load();
  }, []);

  const existingIds = useMemo(
    () => new Set((data?.admins ?? []).map((a) => a.user.id)),
    [data],
  );

  function canEditRow(row: SiteAdminDTO): boolean {
    if (row.isOwner) return row.user.id === me.id;
    if (row.user.id === me.id) return false;
    if (me.isSuperAdmin) return true;
    // A non-owner manager cannot edit peers who also hold manageAdmins
    if (row.permissions.manageAdmins) return false;
    return hasAdminPermission(me, 'manageAdmins');
  }

  if (!data) return <Spinner />;

  return (
    <div className="admin-section">
      <div className="admin-roles-head">
        <div>
          <h3>Команда администраторов ({data.admins.length})</h3>
          <p className="muted-text">
            Назначайте помощников с точечными правами. Для обычных пользователей администраторы ничем не отличаются от остальных аккаунтов.
          </p>
        </div>
        <div className="admin-roles-actions">
          {me.isSuperAdmin && (
            <button
              type="button"
              className="btn small"
              onClick={() => setTransferTarget(null)}
            >
              <Crown size={15} /> Передать главные права
            </button>
          )}
          <button
            type="button"
            className="btn primary small"
            onClick={() => setPickingNew(true)}
          >
            <UserPlus size={15} /> Назначить админа
          </button>
        </div>
      </div>

      <div className="admin-roles-list">
        {data.admins.map((a) => {
          const enabled = countEnabled(a.permissions);
          const editable = canEditRow(a);
          const isMe = a.user.id === me.id;
          return (
            <div key={a.user.id} className={`admin-role-card${a.isOwner ? ' owner' : ''}`}>
              <div className="admin-role-card-top">
                <Avatar id={a.user.id} name={fullName(a.user)} fileId={a.user.avatarFileId} size={46} online={a.user.online} />
                <div className="admin-role-card-main">
                  <div className="admin-role-name-row">
                    <b>
                      <UserName user={a.user} size="0.95em" />
                    </b>
                    {a.isOwner ? (
                      <span className="nc-badge ok">
                        <Crown size={12} /> Главный админ
                      </span>
                    ) : (
                      <span className="nc-badge muted">
                        <Shield size={12} /> {enabled} из {ADMIN_PERMISSION_KEYS.length} прав
                      </span>
                    )}
                    {isMe && <span className="nc-badge scheduled">Вы</span>}
                  </div>
                  <div className="muted-text" style={{ fontSize: 13 }}>
                    @{a.user.username}
                    {a.title ? ` · ${a.title}` : ''}
                    {a.email ? ` · ${a.email}` : ''}
                  </div>
                  <div className="admin-role-meta muted-text">
                    {a.isOwner
                      ? 'Полный доступ ко всем разделам и передаче владения'
                      : a.grantedBy
                        ? `Назначил @${a.grantedBy.username} · ${dateShort(a.createdAt)}`
                        : `Назначен ${dateShort(a.createdAt)}`}
                  </div>
                </div>
                <div className="admin-role-card-btns">
                  {me.isSuperAdmin && !a.isOwner && (
                    <button
                      type="button"
                      className="btn small text"
                      title="Передать главные права этому администратору"
                      onClick={() => setTransferTarget(a.user)}
                    >
                      <Crown size={15} />
                    </button>
                  )}
                  {editable && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() =>
                        setEditing({
                          user: a.user,
                          isExistingAdmin: true,
                          isOwner: a.isOwner,
                          initialTitle: a.title,
                          initialPermissions: a.permissions,
                        })
                      }
                    >
                      <SlidersHorizontal size={14} /> {a.isOwner ? 'Пометка' : 'Права'}
                    </button>
                  )}
                </div>
              </div>

              {!a.isOwner && (
                <div className="admin-role-chips">
                  {PERMISSION_GROUPS.flatMap((g) => g.items)
                    .filter((item) => a.permissions[item.key])
                    .map((item) => (
                      <span
                        key={item.key}
                        className={`admin-perm-chip${item.sensitive ? ' sensitive' : ''}`}
                      >
                        {item.sensitive ? <ShieldCheck size={11} /> : null}
                        {item.label}
                      </span>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {pickingNew && (
        <CandidatePickerModal
          existingAdminIds={existingIds}
          title="Назначить администратора"
          onClose={() => setPickingNew(false)}
          onPick={(u) => {
            setPickingNew(false);
            setEditing({
              user: u,
              isExistingAdmin: false,
              initialTitle: '',
              initialPermissions: DEFAULT_NEW_ADMIN_PERMISSIONS,
            });
          }}
        />
      )}

      {editing && (
        <AdminRoleEditorModal
          target={editing}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}

      {transferTarget !== false && (
        <TransferOwnershipModal
          admins={data.admins}
          emailEnabled={data.emailEnabled}
          myEmailMasked={data.myEmailMasked}
          initialTarget={transferTarget}
          onClose={() => setTransferTarget(false)}
          onTransferred={load}
        />
      )}
    </div>
  );
}
