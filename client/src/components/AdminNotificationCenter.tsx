import type {
  AdminCampaignDTO,
  AdminCampaignTemplateDTO,
  AdminNotificationCenterOverview,
  AdminUserDTO,
  AudienceEstimateDTO,
  CampaignAudienceMode,
  CampaignChannel,
} from '@timba/shared';
import { APP_NAME } from '@timba/shared';
import {
  Bell,
  BellRing,
  BookmarkPlus,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileText,
  Mail,
  Play,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { del, get, post, put } from '../lib/api';
import { themedLogoUrl } from '../lib/branding';
import { fullName } from '../lib/format';
import { toast, toastError, useStore } from '../store';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';

type SubTab = 'compose' | 'history' | 'templates';
type HistoryFilter = 'all' | 'scheduled' | 'sent' | 'draft';

const AUDIENCE_LABELS: Record<CampaignAudienceMode, { label: string; hint: string }> = {
  all: { label: 'Все пользователи', hint: 'Все активные аккаунты людей (без ботов и заблокированных)' },
  premium: { label: 'С Премиумом', hint: 'Только обладатели активной подписки TimbaGram Premium' },
  non_premium: { label: 'Без Премиума', hint: 'Пользователи без активной подписки Premium' },
  active_7d: { label: 'Активные за 7 дн.', hint: 'Заходили в мессенджер в течение последней недели' },
  inactive_7d: { label: 'Не заходили > 7 дн.', hint: 'Отлично подходит для возвращающих писем и дайджестов' },
  selected: { label: 'Точечный выбор', hint: 'Вручную выбранные получатели из списка' },
};

const STARTER_PRESETS: {
  id: string;
  name: string;
  channels: CampaignChannel[];
  pushTitle: string;
  pushBody: string;
  pushUrl: string;
  emailSubject: string;
  emailHeading: string;
  emailBody: string;
  emailCtaLabel: string;
  emailCtaUrl: string;
}[] = [
  {
    id: 'update',
    name: 'Обновление мессенджера',
    channels: ['push', 'email'],
    pushTitle: 'Что нового в TimbaGram',
    pushBody: '{name}, вышло свежее обновление! Загляните и попробуйте новые функции.',
    pushUrl: '/',
    emailSubject: 'Свежее обновление TimbaGram уже доступно',
    emailHeading: 'Обновление TimbaGram',
    emailBody:
      'Привет, {name}!\n\nМы выпустили обновление мессенджера: улучшили стабильность, обновили защиту аккаунтов и добавили новые удобства.\n\nОткройте приложение, чтобы оценить изменения.',
    emailCtaLabel: 'Открыть TimbaGram',
    emailCtaUrl: '/',
  },
  {
    id: 'maintenance',
    name: 'Технические работы',
    channels: ['push', 'email'],
    pushTitle: 'Плановые работы на сервере',
    pushBody: 'Сегодня проведём короткое обновление сервера (~15 минут). Спасибо за понимание!',
    pushUrl: '/',
    emailSubject: 'Плановое обслуживание сервера TimbaGram',
    emailHeading: 'Короткие технические работы',
    emailBody:
      'Здравствуйте, {name}!\n\nПредупреждаем о коротком плановом обслуживании сервера. Мессенджер может быть недоступен около 10–15 минут, после чего работа продолжится в обычном режиме.',
    emailCtaLabel: 'Перейти в TimbaGram',
    emailCtaUrl: '/',
  },
  {
    id: 'premium',
    name: 'Привилегии Премиум',
    channels: ['push', 'email'],
    pushTitle: 'TimbaGram Premium ⭐',
    pushBody: '{name}, откройте стикерпаки, увеличенный лимит файлов и еженедельные бонусы ТК!',
    pushUrl: '/',
    emailSubject: 'Откройте больше возможностей с TimbaGram Premium',
    emailHeading: 'TimbaGram Premium',
    emailBody:
      'Привет, {name}!\n\nС подпиской TimbaGram Premium вам доступны собственные наборы стикеров, увеличенный размер загружаемых файлов, значок у имени и еженедельный бонус ТимбаКоинов.',
    emailCtaLabel: 'Узнать подробнее',
    emailCtaUrl: '/',
  },
];

function toLocalDatetimeValue(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const fmtDateTime = (ts: number) =>
  new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AdminNotificationCenter() {
  const status = useStore((s) => s.status);
  const me = useStore((s) => s.me);
  const appName = status?.appName ?? APP_NAME;

  const [overview, setOverview] = useState<AdminNotificationCenterOverview | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('compose');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  // Composer state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [channels, setChannels] = useState<CampaignChannel[]>(['push', 'email']);
  const [audienceMode, setAudienceMode] = useState<CampaignAudienceMode>('all');
  const [selectedUsers, setSelectedUsers] = useState<AdminUserDTO[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [userHits, setUserHits] = useState<AdminUserDTO[]>([]);

  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushUrl, setPushUrl] = useState('/');
  const [pushSilent, setPushSilent] = useState(false);

  const [emailSubject, setEmailSubject] = useState('');
  const [emailHeading, setEmailHeading] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailCtaLabel, setEmailCtaLabel] = useState('Открыть мессенджер');
  const [emailCtaUrl, setEmailCtaUrl] = useState('/');
  const [showPreview, setShowPreview] = useState(true);

  const [scheduleOn, setScheduleOn] = useState(false);
  const [scheduleInput, setScheduleInput] = useState(() => toLocalDatetimeValue(Date.now() + 3600_000));

  const [estimate, setEstimate] = useState<AudienceEstimateDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [testEmailOpen, setTestEmailOpen] = useState(false);

  const loadOverview = async () => {
    try {
      const data = await get<AdminNotificationCenterOverview>('/api/admin/notification-center');
      setOverview(data);
    } catch (e) {
      toastError(e);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  // Live audience estimate
  const selectedIdsKey = useMemo(() => selectedUsers.map((u) => u.id).join(','), [selectedUsers]);
  useEffect(() => {
    let cancelled = false;
    const userIds = selectedUsers.map((u) => u.id);
    if (audienceMode === 'selected' && userIds.length === 0) {
      setEstimate({ totalUsers: 0, pushUsers: 0, pushSubscriptions: 0, emailUsers: 0 });
      return;
    }
    post<AudienceEstimateDTO>('/api/admin/notification-center/estimate', {
      mode: audienceMode,
      ...(audienceMode === 'selected' ? { userIds } : {}),
    })
      .then((res) => {
        if (!cancelled) setEstimate(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceMode, selectedIdsKey]);

  // Search users when audienceMode === 'selected'
  useEffect(() => {
    if (audienceMode !== 'selected') return;
    const timer = window.setTimeout(() => {
      get<AdminUserDTO[]>(`/api/admin/users?q=${encodeURIComponent(userQuery.trim())}`)
        .then((rows) => setUserHits(rows.filter((u) => !u.isBot && !u.isBanned).slice(0, 12)))
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(timer);
  }, [audienceMode, userQuery]);

  function toggleChannel(ch: CampaignChannel) {
    setChannels((prev) => {
      if (prev.includes(ch)) {
        return prev.length > 1 ? prev.filter((x) => x !== ch) : prev;
      }
      return [...prev, ch];
    });
  }

  function resetComposer() {
    setEditingId(null);
    setTitle('');
    setChannels(['push', 'email']);
    setAudienceMode('all');
    setSelectedUsers([]);
    setPushTitle('');
    setPushBody('');
    setPushUrl('/');
    setPushSilent(false);
    setEmailSubject('');
    setEmailHeading('');
    setEmailBody('');
    setEmailCtaLabel('Открыть мессенджер');
    setEmailCtaUrl('/');
    setScheduleOn(false);
    setScheduleInput(toLocalDatetimeValue(Date.now() + 3600_000));
  }

  function loadIntoComposer(c: AdminCampaignDTO, asCopy = false) {
    setEditingId(asCopy ? null : c.id);
    setTitle(asCopy ? `${c.title} (копия)` : c.title);
    setChannels(c.channels.length ? c.channels : ['push']);
    setAudienceMode(c.audience.mode);
    setPushTitle(c.pushTitle);
    setPushBody(c.pushBody);
    setPushUrl(c.pushUrl || '/');
    setPushSilent(c.pushSilent);
    setEmailSubject(c.emailSubject);
    setEmailHeading(c.emailHeading);
    setEmailBody(c.emailBody);
    setEmailCtaLabel(c.emailCtaLabel);
    setEmailCtaUrl(c.emailCtaUrl);
    if (!asCopy && c.status === 'scheduled' && c.scheduledAt) {
      setScheduleOn(true);
      setScheduleInput(toLocalDatetimeValue(c.scheduledAt));
    } else {
      setScheduleOn(false);
    }
    if (c.audience.mode === 'selected' && c.audience.userIds?.length) {
      Promise.all(c.audience.userIds.slice(0, 50).map((uid) => get<AdminUserDTO>(`/api/admin/users/${uid}`).catch(() => null))).then(
        (list) => setSelectedUsers(list.filter((x): x is AdminUserDTO => Boolean(x))),
      );
    } else {
      setSelectedUsers([]);
    }
    setSubTab('compose');
  }

  function applyTemplate(tpl: {
    name: string;
    channels: CampaignChannel[];
    pushTitle: string;
    pushBody: string;
    pushUrl: string;
    pushSilent?: boolean;
    emailSubject: string;
    emailHeading: string;
    emailBody: string;
    emailCtaLabel: string;
    emailCtaUrl: string;
  }) {
    if (!title.trim()) setTitle(tpl.name);
    setChannels(tpl.channels.length ? tpl.channels : ['push']);
    setPushTitle(tpl.pushTitle);
    setPushBody(tpl.pushBody);
    setPushUrl(tpl.pushUrl || '/');
    setPushSilent(Boolean(tpl.pushSilent));
    setEmailSubject(tpl.emailSubject);
    setEmailHeading(tpl.emailHeading);
    setEmailBody(tpl.emailBody);
    setEmailCtaLabel(tpl.emailCtaLabel);
    setEmailCtaUrl(tpl.emailCtaUrl);
    setSubTab('compose');
    toast(`Шаблон «${tpl.name}» загружен`);
  }

  async function saveOrSubmit(action: 'draft' | 'schedule' | 'send_now') {
    setBusy(true);
    try {
      const scheduledAt = action === 'schedule' ? new Date(scheduleInput).getTime() : null;
      const payload = {
        title: title.trim() || emailSubject.trim() || pushTitle.trim() || `Рассылка от ${fmtDateTime(Date.now())}`,
        channels,
        audience: {
          mode: audienceMode,
          ...(audienceMode === 'selected' ? { userIds: selectedUsers.map((u) => u.id) } : {}),
        },
        pushTitle: pushTitle.trim(),
        pushBody: pushBody.trim(),
        pushUrl: pushUrl.trim() || '/',
        pushSilent,
        emailSubject: emailSubject.trim(),
        emailHeading: emailHeading.trim(),
        emailBody: emailBody.trim(),
        emailCtaLabel: emailCtaLabel.trim(),
        emailCtaUrl: emailCtaUrl.trim(),
        action,
        scheduledAt,
      };
      const saved = editingId
        ? await put<AdminCampaignDTO>(`/api/admin/notification-center/campaigns/${editingId}`, payload)
        : await post<AdminCampaignDTO>('/api/admin/notification-center/campaigns', payload);

      await loadOverview();
      if (action === 'send_now') {
        const pushNote = channels.includes('push') ? `Push: ${saved.stats.pushSent ?? 0}` : '';
        const mailNote = channels.includes('email') ? `Email: ${saved.stats.emailSent ?? 0}` : '';
        toast(`Рассылка отправлена (${[pushNote, mailNote].filter(Boolean).join(' · ')})`);
        resetComposer();
        setSubTab('history');
      } else if (action === 'schedule') {
        toast('Рассылка запланирована');
        resetComposer();
        setSubTab('history');
      } else {
        setEditingId(saved.id);
        toast('Черновик сохранён');
      }
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function testPush() {
    try {
      const r = await post<{ subscriptions: number; sent: number }>('/api/admin/notification-center/test-push');
      if (r.subscriptions === 0) {
        toast('На вашем аккаунте нет активных Push-подписок — включите уведомления в Настройках', 'error');
      } else {
        toast(`Тестовый Push отправлен (доставлено на ${r.sent} устр.)`);
      }
    } catch (e) {
      toastError(e);
    }
  }

  const previewSampleName = me?.firstName || 'Алексей';
  const previewSampleUser = `@${me?.username || 'alex'}`;
  const samplePersonalize = (s: string) =>
    s.replace(/\{name\}/gi, previewSampleName).replace(/\{fullname\}/gi, previewSampleName).replace(/\{username\}/gi, previewSampleUser);

  if (!overview) return <Spinner />;

  const filteredCampaigns = overview.campaigns.filter((c) => {
    if (historyFilter === 'all') return true;
    if (historyFilter === 'scheduled') return c.status === 'scheduled' || c.status === 'sending';
    if (historyFilter === 'sent') return c.status === 'sent' || c.status === 'failed';
    return c.status === 'draft' || c.status === 'canceled';
  });

  const canSendOrSchedule =
    channels.length > 0 &&
    (!channels.includes('push') || pushBody.trim().length > 0) &&
    (!channels.includes('email') || (emailSubject.trim().length > 0 && emailBody.trim().length > 0)) &&
    (audienceMode !== 'selected' || selectedUsers.length > 0);

  return (
    <div className="form-pad nc-root">
      {/* Top Status Cards */}
      <div className="nc-status-grid">
        <div className="nc-status-card">
          <div className="nc-status-head">
            <span className="nc-status-icon push">
              <BellRing size={18} />
            </span>
            <div>
              <b>Web Push</b>
              <small className="muted-text">
                {overview.pushUsers} чел. · {overview.pushSubscriptions} устр.
              </small>
            </div>
          </div>
          <button type="button" className="btn small" onClick={() => void testPush()}>
            Тест пуша
          </button>
        </div>

        <div className="nc-status-card">
          <div className="nc-status-head">
            <span className={`nc-status-icon ${overview.smtpConfigured ? 'ok' : 'warn'}`}>
              <Mail size={18} />
            </span>
            <div>
              <b>Почта (SMTP)</b>
              <small className="muted-text">
                {overview.smtpConfigured
                  ? `${overview.smtpHost}:${overview.smtpPort} · с почтой ${overview.usersWithEmail}/${overview.totalUsers}`
                  : 'Не настроена в .env'}
              </small>
            </div>
          </div>
          <button type="button" className="btn small" onClick={() => setTestEmailOpen(true)}>
            Тест письма
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="segmented nc-tabs">
        <button type="button" className={subTab === 'compose' ? 'on' : ''} onClick={() => setSubTab('compose')}>
          Конструктор
        </button>
        <button type="button" className={subTab === 'history' ? 'on' : ''} onClick={() => setSubTab('history')}>
          Рассылки ({overview.campaigns.length})
        </button>
        <button type="button" className={subTab === 'templates' ? 'on' : ''} onClick={() => setSubTab('templates')}>
          Шаблоны ({overview.templates.length})
        </button>
      </div>

      {subTab === 'compose' && (
        <div className="nc-compose">
          {editingId && (
            <div className="nc-edit-banner">
              <span>
                <Edit3 size={15} /> Редактирование рассылки #{editingId}
              </span>
              <button type="button" className="btn text small" onClick={resetComposer}>
                Новая рассылка
              </button>
            </div>
          )}

          {/* Quick starter presets & saved templates */}
          <div className="nc-presets-bar">
            <span className="nc-presets-label">
              <Sparkles size={14} /> Быстрый шаблон:
            </span>
            <div className="pill-row">
              {STARTER_PRESETS.map((p) => (
                <button key={p.id} type="button" className="pill" onClick={() => applyTemplate(p)}>
                  {p.name}
                </button>
              ))}
              {overview.templates.slice(0, 5).map((tpl) => (
                <button key={`tpl-${tpl.id}`} type="button" className="pill accent-pill" onClick={() => applyTemplate(tpl)}>
                  <FileText size={13} /> {tpl.name}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-group">
            <label className="field">
              <span>Название рассылки (для истории в админке)</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Апрельское обновление 2.5"
                maxLength={120}
              />
            </label>

            <div className="settings-caption">Каналы доставки</div>
            <div className="nc-channel-grid">
              <button
                type="button"
                className={`nc-channel-card${channels.includes('push') ? ' on' : ''}`}
                onClick={() => toggleChannel('push')}
              >
                <Bell size={20} />
                <div>
                  <b>Push-уведомление</b>
                  <small>Мгновенно на телефон и ПК</small>
                </div>
                <span className="nc-check">{channels.includes('push') ? '✓' : ''}</span>
              </button>
              <button
                type="button"
                className={`nc-channel-card${channels.includes('email') ? ' on' : ''}`}
                onClick={() => toggleChannel('email')}
              >
                <Mail size={20} />
                <div>
                  <b>Email-письмо</b>
                  <small>Красивое письмо с логотипом</small>
                </div>
                <span className="nc-check">{channels.includes('email') ? '✓' : ''}</span>
              </button>
            </div>
          </div>

          {/* Audience */}
          <div className="settings-group">
            <div className="settings-caption">Получатели</div>
            <div className="pill-row">
              {(Object.keys(AUDIENCE_LABELS) as CampaignAudienceMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`pill${audienceMode === m ? ' on' : ''}`}
                  onClick={() => setAudienceMode(m)}
                >
                  {AUDIENCE_LABELS[m].label}
                </button>
              ))}
            </div>
            <small className="muted-text">{AUDIENCE_LABELS[audienceMode].hint}</small>

            {audienceMode === 'selected' && (
              <div className="nc-user-picker">
                {selectedUsers.length > 0 && (
                  <div className="nc-selected-chips">
                    {selectedUsers.map((u) => (
                      <span key={u.id} className="nc-user-chip">
                        <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={20} />
                        <span>@{u.username}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedUsers((prev) => prev.filter((x) => x.id !== u.id))}
                          aria-label="Убрать"
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="search-box inline">
                  <Search size={16} />
                  <input
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Найти по @username, имени или почте…"
                  />
                </div>
                <div className="nc-user-hits">
                  {userHits
                    .filter((u) => !selectedUsers.some((s) => s.id === u.id))
                    .slice(0, 6)
                    .map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        className="nc-user-hit"
                        onClick={() => setSelectedUsers((prev) => [...prev, u])}
                      >
                        <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={28} />
                        <div className="nc-user-hit-body">
                          <b>{fullName(u)}</b>
                          <small className="muted-text">
                            @{u.username}
                            {u.email ? ` · ${u.email}` : ' · без почты'}
                          </small>
                        </div>
                        <span className="accent small">+ Выбрать</span>
                      </button>
                    ))}
                </div>
              </div>
            )}

            {estimate && (
              <div className="nc-reach-bar">
                <span>
                  <Users size={15} /> В выборке: <b>{estimate.totalUsers}</b> чел.
                </span>
                {channels.includes('push') && (
                  <span>
                    <Bell size={14} /> Push: <b>{estimate.pushUsers}</b> чел. ({estimate.pushSubscriptions} устр.)
                  </span>
                )}
                {channels.includes('email') && (
                  <span>
                    <Mail size={14} /> Email: <b>{estimate.emailUsers}</b> чел.
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Push Composer */}
          {channels.includes('push') && (
            <div className="settings-group">
              <div className="nc-section-head">
                <div className="settings-caption">Push-уведомление</div>
                <div className="nc-vars">
                  <small className="muted-text">Переменные:</small>
                  <button type="button" className="nc-var-chip" onClick={() => setPushBody((v) => `${v}{name}`)}>
                    + &#123;name&#125;
                  </button>
                  <button type="button" className="nc-var-chip" onClick={() => setPushBody((v) => `${v}{username}`)}>
                    + &#123;username&#125;
                  </button>
                </div>
              </div>
              <label className="field">
                <span>Заголовок</span>
                <input value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder={appName} maxLength={120} />
              </label>
              <label className="field">
                <span>Текст уведомления</span>
                <textarea
                  rows={3}
                  value={pushBody}
                  onChange={(e) => setPushBody(e.target.value)}
                  placeholder="Напишите короткое и понятное уведомление…"
                  maxLength={500}
                />
              </label>
              <div className="field-row">
                <label className="field">
                  <span>Ссылка при нажатии</span>
                  <input value={pushUrl} onChange={(e) => setPushUrl(e.target.value)} placeholder="/" maxLength={300} />
                </label>
              </div>
              <div className="settings-row">
                <div>
                  <div>Отправить без звука</div>
                  <small className="muted-text">Уведомление появится на экране без звукового сигнала</small>
                </div>
                <Toggle checked={pushSilent} onChange={setPushSilent} />
              </div>
            </div>
          )}

          {/* Email Composer */}
          {channels.includes('email') && (
            <div className="settings-group">
              <div className="nc-section-head">
                <div className="settings-caption">Email-письмо</div>
                <div className="nc-vars">
                  <small className="muted-text">Переменные:</small>
                  <button type="button" className="nc-var-chip" onClick={() => setEmailBody((v) => `${v}{name}`)}>
                    + &#123;name&#125;
                  </button>
                  <button type="button" className="nc-var-chip" onClick={() => setEmailBody((v) => `${v}{username}`)}>
                    + &#123;username&#125;
                  </button>
                </div>
              </div>
              {!overview.smtpConfigured && (
                <div className="form-error">
                  Внимание: SMTP-сервер ещё не настроен в .env — вы можете сохранить черновик или шаблон, но для отправки писем укажите SMTP_HOST, SMTP_USER и SMTP_PASS.
                </div>
              )}
              <label className="field">
                <span>Тема письма</span>
                <input
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder={`Новости ${appName}`}
                  maxLength={200}
                />
              </label>
              <label className="field">
                <span>Заголовок внутри письма</span>
                <input
                  value={emailHeading}
                  onChange={(e) => setEmailHeading(e.target.value)}
                  placeholder={emailSubject || appName}
                  maxLength={200}
                />
              </label>
              <label className="field">
                <span>Текст письма</span>
                <textarea
                  rows={5}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  placeholder={'Привет, {name}!\n\nРасскажите о важном обновлении или событии…'}
                  maxLength={10000}
                />
                <small className="muted-text">Пустая строка разделяет абзацы. Логотип и ссылка на сайт добавляются автоматически.</small>
              </label>
              <div className="field-row">
                <label className="field">
                  <span>Текст кнопки (необязательно)</span>
                  <input
                    value={emailCtaLabel}
                    onChange={(e) => setEmailCtaLabel(e.target.value)}
                    placeholder="Открыть мессенджер"
                    maxLength={80}
                  />
                </label>
                <label className="field">
                  <span>Ссылка кнопки</span>
                  <input
                    value={emailCtaUrl}
                    onChange={(e) => setEmailCtaUrl(e.target.value)}
                    placeholder="/ или https://timgram.ru"
                    maxLength={500}
                  />
                </label>
              </div>
            </div>
          )}

          {/* Live Previews */}
          <div className="settings-group">
            <div className="nc-section-head">
              <div className="settings-caption">Предпросмотр</div>
              <button type="button" className="btn text small" onClick={() => setShowPreview((v) => !v)}>
                <Eye size={14} /> {showPreview ? 'Скрыть' : 'Показать'}
              </button>
            </div>
            {showPreview && (
              <div className="nc-previews">
                {channels.includes('push') && (
                  <div className="nc-push-preview">
                    <img src={themedLogoUrl(status)} alt="" width={38} height={38} />
                    <div className="nc-push-preview-body">
                      <div className="nc-push-preview-top">
                        <b>{samplePersonalize(pushTitle || appName)}</b>
                        <small>сейчас</small>
                      </div>
                      <div className="nc-push-preview-text">
                        {samplePersonalize(pushBody || 'Здесь появится текст вашего Push-уведомления…')}
                      </div>
                    </div>
                  </div>
                )}

                {channels.includes('email') && (
                  <div className="nc-email-preview">
                    <div className="nc-email-preview-bar" />
                    <div className="nc-email-preview-inner">
                      <img src={themedLogoUrl(status)} alt="" width={44} height={44} className="nc-email-logo" />
                      <div className="nc-email-brand">{appName}</div>
                      <h4>{samplePersonalize(emailHeading || emailSubject || 'Заголовок письма')}</h4>
                      <div className="nc-email-text">
                        {(emailBody.trim() || 'Здесь будет отображаться текст письма с автоматическим форматированием абзацев.')
                          .split(/\n{2,}/)
                          .map((p, idx) => (
                            <p key={idx}>{samplePersonalize(p)}</p>
                          ))}
                      </div>
                      {emailCtaLabel.trim() && emailCtaUrl.trim() && (
                        <div className="nc-email-cta-wrap">
                          <span className="nc-email-cta">{samplePersonalize(emailCtaLabel)}</span>
                        </div>
                      )}
                      <div className="nc-email-footer">
                        Перейти в {appName} ({overview.publicUrl?.replace(/^https?:\/\//, '') || location.host}) →
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Schedule & Actions */}
          <div className="settings-group">
            <div className="settings-row">
              <div>
                <div>Отправить по расписанию</div>
                <small className="muted-text">Сервер автоматически запустит рассылку в выбранное время</small>
              </div>
              <Toggle checked={scheduleOn} onChange={setScheduleOn} />
            </div>

            {scheduleOn && (
              <label className="field">
                <span>Дата и время отправки</span>
                <input
                  type="datetime-local"
                  value={scheduleInput}
                  onChange={(e) => setScheduleInput(e.target.value)}
                />
              </label>
            )}

            <div className="nc-actions">
              {scheduleOn ? (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !canSendOrSchedule}
                  onClick={() => void saveOrSubmit('schedule')}
                >
                  <CalendarClock size={17} />
                  <span>{busy ? 'Сохраняем…' : 'Запланировать рассылку'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !canSendOrSchedule}
                  onClick={() => setConfirmSendOpen(true)}
                >
                  <Send size={17} />
                  <span>{busy ? 'Отправляем…' : 'Отправить сейчас'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn"
                disabled={busy || (!title.trim() && !pushBody.trim() && !emailSubject.trim())}
                onClick={() => void saveOrSubmit('draft')}
              >
                В черновики
              </button>

              <button
                type="button"
                className="btn text"
                disabled={busy || (!pushBody.trim() && !emailBody.trim())}
                onClick={() => setSaveTplOpen(true)}
              >
                <BookmarkPlus size={16} />
                <span>В шаблоны</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="nc-history">
          <div className="nc-history-top">
            <div className="pill-row">
              {(
                [
                  ['all', 'Все'],
                  ['scheduled', 'Очередь'],
                  ['sent', 'Отправленные'],
                  ['draft', 'Черновики'],
                ] as [HistoryFilter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`pill${historyFilter === id ? ' on' : ''}`}
                  onClick={() => setHistoryFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="icon-btn" onClick={() => void loadOverview()} title="Обновить">
              <RefreshCw size={17} />
            </button>
          </div>

          {!filteredCampaigns.length && <div className="list-hint">Рассылок в этом разделе пока нет.</div>}

          {filteredCampaigns.map((c) => (
            <div key={c.id} className="nc-campaign-card">
              <div className="nc-campaign-head">
                <div>
                  <b>{c.title}</b>
                  <div className="nc-campaign-meta muted-text small">
                    {c.channels.map((ch) => (ch === 'push' ? 'Push' : 'Email')).join(' + ')} ·{' '}
                    {AUDIENCE_LABELS[c.audience.mode]?.label ?? c.audience.mode}
                  </div>
                </div>
                <CampaignStatusBadge campaign={c} />
              </div>

              {(c.pushBody || c.emailSubject) && (
                <div className="nc-campaign-snippet">
                  {c.emailSubject && (
                    <div>
                      <Mail size={13} /> <b>{c.emailSubject}</b>
                    </div>
                  )}
                  {c.pushBody && (
                    <div className="muted-text small">
                      <Bell size={13} /> {c.pushBody}
                    </div>
                  )}
                </div>
              )}

              {(c.status === 'sent' || c.status === 'failed') && (
                <div className="nc-campaign-stats">
                  <span>Выборка: {c.stats.targetUsers ?? 0}</span>
                  {c.channels.includes('push') && (
                    <span>
                      Push: <b>{c.stats.pushSent ?? 0}</b> устр.
                      {c.stats.pushFailed ? ` (ошибок: ${c.stats.pushFailed})` : ''}
                    </span>
                  )}
                  {c.channels.includes('email') && (
                    <span>
                      Email: <b>{c.stats.emailSent ?? 0}</b>/{c.stats.emailUsers ?? 0}
                      {c.stats.emailFailed ? ` (ошибок: ${c.stats.emailFailed})` : ''}
                    </span>
                  )}
                  {c.sentAt && <span className="muted-text">{fmtDateTime(c.sentAt)}</span>}
                </div>
              )}

              {c.stats.error && <div className="form-error small">{c.stats.error}</div>}

              <div className="nc-campaign-actions">
                {(c.status === 'draft' || c.status === 'scheduled' || c.status === 'canceled' || c.status === 'failed') && (
                  <>
                    <button
                      type="button"
                      className="btn small primary"
                      onClick={async () => {
                        try {
                          await post(`/api/admin/notification-center/campaigns/${c.id}/send`);
                          toast('Рассылка отправлена');
                          await loadOverview();
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      <Play size={14} /> Отправить сейчас
                    </button>
                    <button type="button" className="btn small" onClick={() => loadIntoComposer(c, false)}>
                      <Edit3 size={14} /> Изменить
                    </button>
                  </>
                )}
                {c.status === 'scheduled' && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={async () => {
                      try {
                        await post(`/api/admin/notification-center/campaigns/${c.id}/cancel`);
                        toast('Расписание отменено');
                        await loadOverview();
                      } catch (e) {
                        toastError(e);
                      }
                    }}
                  >
                    <XCircle size={14} /> Отменить
                  </button>
                )}
                <button type="button" className="btn small text" onClick={() => loadIntoComposer(c, true)}>
                  <Copy size={14} /> Дублировать
                </button>
                <button
                  type="button"
                  className="btn small text danger"
                  onClick={async () => {
                    try {
                      await del(`/api/admin/notification-center/campaigns/${c.id}`);
                      await loadOverview();
                    } catch (e) {
                      toastError(e);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'templates' && (
        <div className="nc-templates">
          <div className="settings-caption">Встроенные заготовки</div>
          <div className="nc-template-list">
            {STARTER_PRESETS.map((p) => (
              <div key={p.id} className="nc-campaign-card">
                <div className="nc-campaign-head">
                  <div>
                    <b>{p.name}</b>
                    <div className="muted-text small">Push + Email · встроенный шаблон</div>
                  </div>
                  <button type="button" className="btn small primary" onClick={() => applyTemplate(p)}>
                    Использовать
                  </button>
                </div>
                <div className="muted-text small">{p.pushBody}</div>
              </div>
            ))}
          </div>

          <div className="settings-caption top-gap">Сохранённые шаблоны ({overview.templates.length})</div>
          {!overview.templates.length && (
            <div className="list-hint">Сохранённых шаблонов пока нет — нажмите «В шаблоны» в конструкторе рассылки.</div>
          )}
          <div className="nc-template-list">
            {overview.templates.map((tpl) => (
              <div key={tpl.id} className="nc-campaign-card">
                <div className="nc-campaign-head">
                  <div>
                    <b>{tpl.name}</b>
                    <div className="muted-text small">
                      {tpl.channels.map((ch) => (ch === 'push' ? 'Push' : 'Email')).join(' + ')} · {fmtDateTime(tpl.updatedAt)}
                    </div>
                  </div>
                  <div className="row gap">
                    <button type="button" className="btn small primary" onClick={() => applyTemplate(tpl)}>
                      Использовать
                    </button>
                    <button
                      type="button"
                      className="btn small text danger"
                      onClick={async () => {
                        try {
                          await del(`/api/admin/notification-center/templates/${tpl.id}`);
                          await loadOverview();
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {tpl.emailSubject && <div className="small">Тема: {tpl.emailSubject}</div>}
                {tpl.pushBody && <div className="muted-text small">{tpl.pushBody}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmSendOpen && (
        <Confirm
          title="Запустить рассылку сейчас?"
          text={`Каналы: ${channels.map((c) => (c === 'push' ? 'Push' : 'Email')).join(' + ')}. Получателей в выборке: ${
            estimate?.totalUsers ?? 0
          } чел.`}
          confirmLabel="Отправить"
          onClose={() => setConfirmSendOpen(false)}
          onConfirm={() => void saveOrSubmit('send_now')}
        />
      )}

      {saveTplOpen && (
        <SaveTemplateModal
          defaultName={title.trim() || emailSubject.trim() || pushTitle.trim()}
          onClose={() => setSaveTplOpen(false)}
          onSave={async (name) => {
            try {
              await post<AdminCampaignTemplateDTO>('/api/admin/notification-center/templates', {
                name,
                channels,
                pushTitle: pushTitle.trim(),
                pushBody: pushBody.trim(),
                pushUrl: pushUrl.trim() || '/',
                pushSilent,
                emailSubject: emailSubject.trim(),
                emailHeading: emailHeading.trim(),
                emailBody: emailBody.trim(),
                emailCtaLabel: emailCtaLabel.trim(),
                emailCtaUrl: emailCtaUrl.trim(),
              });
              toast('Шаблон сохранён');
              setSaveTplOpen(false);
              await loadOverview();
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}

      {testEmailOpen && (
        <TestEmailModal
          defaultEmail={me?.email ?? ''}
          overview={overview}
          onClose={() => setTestEmailOpen(false)}
        />
      )}
    </div>
  );
}

function CampaignStatusBadge({ campaign }: { campaign: AdminCampaignDTO }) {
  switch (campaign.status) {
    case 'sent':
      return (
        <span className="nc-badge ok">
          <CheckCircle2 size={13} /> Отправлена
        </span>
      );
    case 'scheduled':
      return (
        <span className="nc-badge scheduled">
          <Clock size={13} /> {campaign.scheduledAt ? fmtDateTime(campaign.scheduledAt) : 'По расписанию'}
        </span>
      );
    case 'sending':
      return <span className="nc-badge scheduled">Отправляется…</span>;
    case 'failed':
      return <span className="nc-badge danger">Ошибка</span>;
    case 'canceled':
      return <span className="nc-badge muted">Отменена</span>;
    default:
      return <span className="nc-badge muted">Черновик</span>;
  }
}

function SaveTemplateModal({
  defaultName,
  onSave,
  onClose,
}: {
  defaultName: string;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Сохранить шаблон"
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            Отмена
          </button>
          <button
            className="btn text"
            disabled={!name.trim() || busy}
            onClick={async () => {
              setBusy(true);
              await onSave(name.trim());
              setBusy(false);
            }}
          >
            Сохранить
          </button>
        </>
      }
    >
      <label className="field">
        <span>Название шаблона</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Например: Дайджест недели" maxLength={80} />
      </label>
    </Modal>
  );
}

function TestEmailModal({
  defaultEmail,
  overview,
  onClose,
}: {
  defaultEmail: string;
  overview: AdminNotificationCenterOverview;
  onClose: () => void;
}) {
  const [to, setTo] = useState(defaultEmail);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  return (
    <Modal title="Проверка SMTP и тестовое письмо" onClose={onClose}>
      <div className="nc-smtp-summary">
        <div>
          <span>Статус:</span>{' '}
          <b className={overview.smtpConfigured ? 'accent' : 'danger-text'}>
            {overview.smtpConfigured ? 'Подключён (.env)' : 'Не настроен в .env'}
          </b>
        </div>
        {overview.smtpHost && (
          <div>
            <span>Сервер:</span>{' '}
            <b>
              {overview.smtpHost}:{overview.smtpPort} ({overview.smtpSecure ? 'SSL/TLS' : 'STARTTLS'})
            </b>
          </div>
        )}
        {overview.smtpFrom && (
          <div>
            <span>Отправитель:</span> <b>{overview.smtpFrom}</b>
          </div>
        )}
      </div>

      <label className="field">
        <span>Куда отправить тестовое письмо</span>
        <input
          autoFocus
          type="email"
          value={to}
          onChange={(e) => {
            setTo(e.target.value.replace(/\s/g, ''));
            setResult(null);
          }}
          placeholder="you@example.ru"
        />
      </label>

      {result && (
        <div className={result.ok ? 'nc-smtp-ok' : 'form-error'}>
          {result.msg}
        </div>
      )}

      <button
        type="button"
        className="btn primary block"
        disabled={busy || !to.trim()}
        onClick={async () => {
          setBusy(true);
          setResult(null);
          try {
            await post('/api/admin/notification-center/test-email', { to: to.trim().toLowerCase() });
            setResult({ ok: true, msg: `Тестовое письмо успешно отправлено на ${to.trim().toLowerCase()}!` });
          } catch (e) {
            setResult({ ok: false, msg: e instanceof Error ? e.message : 'Ошибка отправки' });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Проверяем SMTP и отправляем…' : 'Отправить тестовое письмо'}
      </button>
    </Modal>
  );
}
