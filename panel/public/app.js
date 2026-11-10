/* TimbaGram · панель деплоя — клиент без сборки.
   Один небольшой файл: разметка строится строками, все данные экранируются, действия идут
   через один /api/action, а журнал долгих операций приходит по SSE. */

const app = document.getElementById('app');
const jobHost = document.getElementById('job-host');
const modalHost = document.getElementById('modal-host');
const toastHost = document.getElementById('toasts');

const S = {
  auth: false,
  state: null,
  view: 'overview',
  lastRenderedView: null,
  loading: true,
  error: '',
  loginError: '',
  loginCode: '',
  loginBusy: false,
  busy: false,
  online: true,
  refreshing: false,
  job: null,
  jobCollapsed: false,
  notifiedJobs: new Set(),
  modal: null,
  es: null,
};

// ---------- иконки ----------

const ICON = {
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
  server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  flask: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v5.5L4.7 18a2 2 0 0 0 1.7 3h11.2a2 2 0 0 0 1.7-3L14 8.5V3"/><path d="M7 15h10"/></svg>',
  github: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 1.3 5.4 1.6 5.4 1.6a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 8c0 3.5 3 5.5 6 5.5a4.8 4.8 0 0 0-1 3.5v4"/><path d="M9 18c-4.5 2-5-2-7-2"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.9.7-2.2-.1-3a2.1 2.1 0 0 0-2.9 0z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2a12.9 12.9 0 0 1-6.1 11 22 22 0 0 1-3.9 2z"/><path d="M9 12H4s.6-3.3 2-4.5c1.6-1.3 5 0 5 0"/><path d="M12 15v5s3.3-.6 4.5-2c1.3-1.6 0-5 0-5"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m4 17 6-6-6-6"/><path d="M12 19h8"/></svg>',
  external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m20 6-11 11-5-5"/></svg>',
  checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.7 8.9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1 1 0 0 1 1.5 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>',
  monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  database: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V4h6v2M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  commit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M3 12h5.8M15.2 12H21"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/></svg>',
  wifiOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20"/><path d="M8.5 8.5a10 10 0 0 1 11 1.5"/><path d="M5 12.5a15 15 0 0 1 3-2"/><path d="M12 20h.01"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.8-8.8"/><path d="m17 5 2 2"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};

const icon = (name, size = 18) => (ICON[name] ?? '').replace('<svg', `<svg width="${size}" height="${size}" aria-hidden="true"`);

// ---------- утилиты ----------

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const safeUrl = (value) => (/^https?:\/\//i.test(String(value ?? '')) ? String(value) : '#');

const shortSha = (sha) => (sha ? sha.slice(0, 7) : '—');

const sameSha = (a, b) => Boolean(a && b && (a === b || a.startsWith(b) || b.startsWith(a)));

const plural = (n, forms) => {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
};

function timeAgo(ts) {
  if (!ts) return '—';
  const diff = Math.max(0, Date.now() - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} ${plural(min, ['минуту', 'минуты', 'минут'])} назад`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ${plural(hours, ['час', 'часа', 'часов'])} назад`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${plural(days, ['день', 'дня', 'дней'])} назад`;
  return new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' }).format(ts);
}

function dateTime(ts) {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts);
}

function duration(seconds) {
  if (seconds == null) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} ${plural(days, ['день', 'дня', 'дней'])} ${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

function toast(message, kind = 'ok') {
  const element = document.createElement('div');
  element.className = `toast${kind === 'error' ? ' error' : ''}`;
  element.innerHTML = `${icon(kind === 'error' ? 'alert' : 'checkCircle', 18)}<div>${esc(message)}</div>`;
  toastHost.appendChild(element);
  setTimeout(() => {
    element.classList.add('hide');
    setTimeout(() => element.remove(), 220);
  }, kind === 'error' ? 6000 : 3500);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      'content-type': 'application/json',
      'x-panel-action': '1',
      ...(options.headers ?? {}),
    },
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.message || `Ошибка ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data ?? {};
}

// ---------- вход ----------

function renderLogin() {
  app.innerHTML = `
    <main class="login">
      <div class="login-card">
        <div class="brand"><span class="brand-logo">T</span><b>TimbaGram</b><small>панель</small></div>
        <h1>Код доступа</h1>
        <p class="lead">Пульт управления продом и тестовым сервером. Введите код — это устройство запомнится на ${180} дней.</p>
        <form data-form="login" class="code-field" autocomplete="off">
          <input class="code-input" name="code" type="password" inputmode="numeric" pattern="[0-9]*"
            maxlength="12" placeholder="••••" aria-label="Код доступа" autocomplete="one-time-code"
            value="${esc(S.loginCode)}" ${S.loginBusy ? 'disabled' : ''} ${S.loginCode ? '' : 'autofocus'} />
          <button class="btn primary wide" ${S.loginBusy ? 'disabled' : ''}>${S.loginBusy ? 'Проверяю…' : 'Войти'}</button>
        </form>
        <div class="login-error" role="alert">${esc(S.loginError)}</div>
        <div class="hint">${icon('shield', 15)}<span>Код хранится только на сервере. Устройство можно отозвать в разделе «Устройства».</span></div>
      </div>
    </main>`;
}

async function submitLogin(form) {
  if (S.loginBusy) return;
  const input = form.querySelector('input');
  const code = String(input?.value ?? '').trim();
  S.loginCode = code;
  if (!code) {
    S.loginError = 'Введите код';
    renderLogin();
    return;
  }
  S.loginBusy = true;
  S.loginError = '';
  renderLogin();
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ code }) });
    S.loginCode = '';
    S.loginError = '';
    S.loginBusy = false;
    S.auth = true;
    S.loading = true;
    await loadState();
    connectEvents();
  } catch (error) {
    S.loginError = error.message;
    S.loginBusy = false;
    renderLogin();
    const field = app.querySelector('input');
    field?.focus();
    field?.select();
  }
}

// ---------- данные ----------

let refreshTimer = null;

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (S.auth) void loadState();
  }, 500);
}

async function loadState(silent = false) {
  S.refreshing = true;
  if (!silent) render();
  try {
    const data = await api('/api/state');
    S.state = data;
    S.auth = true;
    S.error = '';
    S.online = true;
  } catch (error) {
    if (error.status === 401) {
      S.auth = false;
      S.state = null;
      stopEvents();
      render();
      return;
    }
    S.error = error.message;
    S.online = false;
  } finally {
    S.loading = false;
    S.refreshing = false;
    render();
  }
}

function connectEvents() {
  if (S.es) return;
  const es = new EventSource('/api/events');
  S.es = es;
  es.onopen = () => {
    if (!S.online) {
      S.online = true;
      render();
    }
  };
  es.onerror = () => {
    if (S.online) {
      S.online = false;
      render();
    }
  };
  es.onmessage = (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === 'job' && message.data) {
      S.job = message.data;
      const finished = S.job.status === 'success' || S.job.status === 'failure';
      if (finished && !S.notifiedJobs.has(S.job.id)) {
        S.notifiedJobs.add(S.job.id);
        toast(S.job.status === 'success' ? `${S.job.title}: готово` : `${S.job.title}: ${S.job.error || 'ошибка'}`, S.job.status === 'success' ? 'ok' : 'error');
        scheduleRefresh();
      }
      renderJob();
    } else if (message.type === 'state') {
      scheduleRefresh();
    } else if (message.type === 'notification') {
      toast(`Новый коммит в main: ${message.data?.message || shortSha(message.data?.sha)}`);
      scheduleRefresh();
    }
  };
}

function stopEvents() {
  S.es?.close();
  S.es = null;
}

// ---------- действия ----------

async function doAction(action, payload = {}) {
  if (S.busy) return;
  S.busy = true;
  try {
    const data = await api('/api/action', { method: 'POST', body: JSON.stringify({ action, ...payload }) });
    if (data.job) {
      S.job = data.job;
      S.jobCollapsed = false;
      renderJob();
    }
    if (data.deployment) toast('Деплой отправлен в GitHub Actions');
    if (action === 'notif.dismiss') toast('Уведомление скрыто');
    if (action.startsWith('devices.')) toast('Готово');
    await loadState(true);
  } catch (error) {
    toast(error.message, 'error');
    if (error.status === 401) {
      S.auth = false;
      stopEvents();
      render();
    } else {
      // даже упавший деплой уже записан в историю — покажем это сразу
      await loadState(true);
    }
  } finally {
    S.busy = false;
  }
}

function openConfirm({ title, text, yes = 'Подтвердить', danger = false, action, payload = {} }) {
  S.modal = { id: `${Date.now()}-${Math.random()}`, kind: 'confirm', title, text, yes, danger, action, payload };
  renderModal();
}

function closeModal() {
  S.modal = null;
  renderModal();
}

async function confirmYes() {
  const modal = S.modal;
  if (!modal || modal.kind !== 'confirm') return;
  S.modal = null;
  renderModal();
  if (modal.action === 'logout.confirm') {
    await logoutDevice();
    return;
  }
  await doAction(modal.action, modal.payload);
}

async function logoutDevice() {
  try {
    await api('/api/logout', { method: 'POST', body: '{}' });
  } catch {
    // cookie всё равно очистим перерисовкой
  }
  stopEvents();
  S.auth = false;
  S.state = null;
  S.modal = null;
  S.job = null;
  render();
}

async function openLogs(target) {
  const modalId = `logs:${target}:${Date.now()}`;
  S.modal = { id: modalId, kind: 'logs', target, text: 'Загружаю журнал…', loading: true };
  renderModal();
  try {
    const data = await api(`/api/logs?target=${encodeURIComponent(target)}&lines=300`);
    if (S.modal?.id === modalId) S.modal.text = data.text || '(пусто)';
  } catch (error) {
    if (S.modal?.id === modalId) S.modal.text = error.message;
  }
  if (S.modal?.id === modalId) {
    S.modal.loading = false;
    renderModal();
  }
}

async function copyText(text, label = 'Скопировано') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    toast('Не удалось скопировать', 'error');
  }
}

// ---------- разметка ----------

function pill(kind, text) {
  return `<span class="pill ${kind}">${esc(text)}</span>`;
}

function statusOf(container) {
  if (container.error) return { kind: 'warn', text: 'Нет связи с Docker', dot: 'warn' };
  if (!container.exists) return { kind: 'neutral', text: 'Не создан', dot: '' };
  if (container.running && container.health?.ok) return { kind: 'ok', text: 'Работает', dot: 'on' };
  if (container.running) return { kind: 'warn', text: 'Запускается', dot: 'warn' };
  return { kind: 'bad', text: 'Остановлен', dot: 'off' };
}

function healthLine(container) {
  if (container.error) {
    return `<div class="health-line bad">${icon('alert', 16)}<span>${esc(container.error)}</span></div>`;
  }
  if (!container.running) {
    return `<div class="health-line">${icon('info', 16)}<span>Контейнер остановлен — сайт недоступен</span></div>`;
  }
  if (container.health?.ok) {
    return `<div class="health-line ok">${icon('checkCircle', 16)}<span>Отвечает за ${container.health.ms} мс · версия ${esc(container.health.version || '—')}</span></div>`;
  }
  return `<div class="health-line bad">${icon('alert', 16)}<span>Контейнер запущен, но сайт не отвечает: ${esc(container.health?.error || 'нет ответа')}</span></div>`;
}

function shaChip(sha) {
  return sha ? `<span class="sha" title="${esc(sha)}">${esc(shortSha(sha))}</span>` : '<span class="sha">версия неизвестна</span>';
}

function deployReadyBanner() {
  const state = S.state;
  const tested = state?.panel?.tested;
  const prodSha = state?.prod?.sha;
  const devSha = state?.dev?.sha;
  if (!tested?.sha || sameSha(tested.sha, prodSha)) return '';
  const onTest = sameSha(tested.sha, devSha);
  return `
    <section class="card ready">
      <div class="ready-main">
        <div class="confirm-icon">${icon('rocket', 22)}</div>
        <div>
          <div class="ready-title">Проверенный коммит ${shaChip(tested.sha)} готов к деплою</div>
          <div class="ready-sub">${onTest ? 'Он сейчас запущен на тестовом сервере — можно отправлять в прод.' : 'Тестовый сервер сейчас на другой версии, но это тот коммит, который вы проверяли.'}</div>
        </div>
      </div>
      <button class="btn primary" data-action="deploy.start" data-sha="${esc(tested.sha)}">${icon('rocket', 17)} В прод</button>
    </section>`;
}

function directDeployButton(small = false) {
  const sha = S.state.git.main?.sha;
  const busy = (S.state.jobs || []).some(job => ['queued', 'running'].includes(job.status)) || S.state.deployments.some(d => ['queued', 'running'].includes(d.status));
  return `<button class="btn primary${small ? ' small' : ''}" data-action="notif-deploy" data-sha="${esc(sha || '')}" ${!sha || busy || !S.state.panel.githubReady ? 'disabled' : ''}>${icon('rocket', 16)} Сразу в прод</button>`;
}

function prodCard() {
  const container = S.state.prod;
  const status = statusOf(container);
  const previous = S.state.deployments.find(
    (d) => (d.status === 'success' || d.status === 'failure') && d.previousSha && !sameSha(d.previousSha, container.sha),
  )?.previousSha;
  const deployable = S.state.panel.tested?.sha;
  return `
    <section class="card">
      <div class="card-head">
        <div class="title"><span class="dot-status ${status.dot}"></span> Прод ${container.sha ? shaChip(container.sha) : ''}</div>
        <div class="spacer"></div>
        <a class="btn ghost small" href="${safeUrl(container.url)}" target="_blank" rel="noopener">${icon('external', 15)} Открыть</a>
      </div>
      <div class="kv">
        <dt>Состояние</dt><dd>${pill(status.kind, status.text)} ${container.running ? `<span class="muted">· ${duration(container.uptimeSec)}</span>` : ''}</dd>
        <dt>Образ</dt><dd class="mono">${esc(container.image || '—')}</dd>
        <dt>GitHub main</dt><dd>${
          container.behind == null
            ? '<span class="muted">нет данных</span>'
            : container.behind === 0
              ? pill('ok', 'на последнем коммите')
              : `<span class="behind">${container.behind} ${plural(container.behind, ['коммит', 'коммита', 'коммитов'])} позади</span>`
        }</dd>
      </div>
      ${healthLine(container)}
      <div class="actions">
        ${directDeployButton()}
        ${
          container.running
            ? `<button class="btn outline" data-action="prod.restart">${icon('restart', 16)} Перезапустить</button>
               <button class="btn danger" data-action="prod.stop">${icon('stop', 15)} Остановить</button>`
            : `<button class="btn primary" data-action="prod.start">${icon('power', 16)} Запустить</button>`
        }
        <button class="btn ghost" data-action="logs" data-target="prod">${icon('terminal', 16)} Журнал</button>
        ${
          deployable && !sameSha(deployable, container.sha)
            ? `<button class="btn ghost" data-action="deploy.start" data-sha="${esc(deployable)}">${icon('rocket', 16)} Задеплоить проверенный</button>`
            : ''
        }
        ${previous ? `<button class="btn ghost" data-action="prod.rollback" data-sha="${esc(previous)}" title="Вернуться на ${esc(shortSha(previous))}">${icon('undo', 16)} Откатить</button>` : ''}
      </div>
    </section>`;
}

function devCard() {
  const container = S.state.dev;
  const status = statusOf(container);
  const tested = S.state.panel.tested;
  const accounts = S.state.panel.accounts || [];
  return `
    <section class="card">
      <div class="card-head">
        <div class="title"><span class="dot-status ${status.dot}"></span> Тест ${container.sha ? shaChip(container.sha) : ''}</div>
        <div class="spacer"></div>
        <a class="btn ghost small" href="${safeUrl(container.url)}" target="_blank" rel="noopener">${icon('external', 15)} Открыть</a>
      </div>
      <div class="kv">
        <dt>Состояние</dt><dd>${pill(status.kind, status.text)} <span class="muted">· ${esc(container.url.replace(/^https?:\/\//, ''))}</span></dd>
        <dt>Проверено</dt><dd>${tested ? `${shaChip(tested.sha)} <span class="muted">· ${timeAgo(tested.at)}</span>` : '<span class="muted">ещё ничего не проверяли</span>'}</dd>
        <dt>База</dt><dd><span class="muted">отдельная, тестовые данные</span></dd>
        <dt>GitHub main</dt><dd>${
          container.behind == null
            ? '<span class="muted">нет данных</span>'
            : container.behind === 0
              ? pill('ok', 'последний main')
              : `<span class="behind">${container.behind} ${plural(container.behind, ['коммит', 'коммита', 'коммитов'])} позади</span>`
        }</dd>
      </div>
      ${healthLine(container)}
      <div class="actions">
        <button class="btn primary" data-action="dev.build">${icon('download', 16)} Собрать последний main</button>
        ${
          container.running
            ? `<button class="btn outline" data-action="dev.restart">${icon('restart', 16)} Перезапустить</button>
               <button class="btn ghost" data-action="dev.stop">${icon('stop', 15)} Остановить</button>`
            : `<button class="btn outline" data-action="dev.start">${icon('power', 16)} Запустить</button>`
        }
        <button class="btn ghost" data-action="logs" data-target="dev">${icon('terminal', 16)} Журнал</button>
        <button class="btn ghost" data-action="dev.reset">${icon('database', 16)} Сбросить базу</button>
      </div>
      ${
        accounts.length
          ? `<div class="accounts-title">Вход на тесте</div>
             <div class="accounts">
               <div class="account"><span class="name">@admin</span><span class="creds">пароль из ADMIN_PASSWORD</span></div>
               ${accounts.map((a) => `<div class="account"><span class="name">${esc(a.name)}</span><span class="creds">@${esc(a.username)} · ${esc(a.password)}</span></div>`).join('')}
             </div>`
          : ''
      }
    </section>`;
}

function gitCard() {
  const git = S.state.git;
  const main = git.main;
  const panel = S.state.panel;
  const initials = (main?.author || 'G').trim().slice(0, 1).toUpperCase();
  return `
    <section class="card">
      <div class="card-head">
        <div class="title">${icon('github', 18)} GitHub</div>
        <div class="spacer"></div>
        <button class="btn ghost small" data-action="panel.refresh">${icon('refresh', 15)} Проверить</button>
      </div>
      ${
        git.error || panel.mainError
          ? `<div class="hint-card">${icon('alert', 16)}<div><b>Не удалось прочитать main.</b><br>${esc(git.error || panel.mainError)}</div></div>`
          : main
            ? `<div class="gh-commit">
                 <div class="gh-avatar">${esc(initials)}</div>
                 <div class="gh-main">
                   <div class="gh-msg">${esc(main.message || '(без сообщения)')}</div>
                   <div class="gh-meta">${esc(main.author)} <span class="sep">·</span> ${esc(main.date && Number.isFinite(Date.parse(main.date)) ? dateTime(Date.parse(main.date)) : '—')} <span class="sep">·</span> ${shaChip(main.sha)}</div>
                 </div>
               </div>
               <div class="gh-foot">
                 <a class="btn ghost small" href="${safeUrl(main.url)}" target="_blank" rel="noopener">${icon('external', 14)} Коммит</a>
                 ${directDeployButton(true)}
                 <button class="btn outline small" data-action="dev.build">${icon('flask', 15)} Собрать и запустить тест</button>
               </div>`
            : `<div class="empty" style="padding:18px"><span class="emoji">🕓</span>Ещё не проверяли main — нажмите «Проверить».</div>`
      }
      <div class="kv" style="margin-top:12px;margin-bottom:0">
        <dt>Ветка</dt><dd class="mono">${esc(git.branch || '—')}${git.dirty ? ' · есть незакоммиченные изменения' : ''}</dd>
        <dt>Проверено</dt><dd>${git.fetchedAt ? timeAgo(git.fetchedAt) : '<span class="muted">ещё нет</span>'}</dd>
        <dt>Исходники</dt><dd>${panel.sourceOk ? `каталог на месте` : `<span class="muted">${esc(panel.gitError || 'нет доступа')}</span>`}</dd>
      </div>
    </section>`;
}

function setupHints() {
  const panel = S.state.panel;
  const issues = [];
  if (panel.githubReady && panel.runsError) issues.push(['GitHub token не работает', esc(panel.runsError)]);
  if (!panel.dockerOk) issues.push(['Docker недоступен', 'Пробросьте <code>/var/run/docker.sock</code> в контейнер панели.']);
  if (!panel.ciReady) issues.push(['Нет PANEL_CI_TOKEN', 'Без него GitHub Actions не сможет присылать уведомления о коммитах.']);
  if (!panel.githubReady) issues.push(['Нет PANEL_GITHUB_TOKEN', 'Без него кнопка «В прод» не запустит GitHub Actions.']);
  if (!panel.sourceOk) issues.push(['Нет доступа к исходникам', esc(panel.gitError || 'Проверьте каталог PANEL_SOURCE_DIR.')]);
  if (!issues.length) return '';
  return `
    <div class="hint-card">${icon('alert', 17)}<div>
      <b>Панель работает не полностью</b>
      <ul class="hint-list">${issues.map(([title, text]) => `<li><b>${esc(title)}.</b> ${text}</li>`).join('')}</ul>
    </div></div>`;
}

function notifCard(notification) {
  const status = notification.status || 'new';
  const unread = !notification.readAt;
  const files = notification.files || [];
  const canDeploy = status === 'new' || status === 'tested';
  const badge =
    status === 'deployed'
      ? pill('ok', 'В проде')
      : status === 'deploying'
        ? pill('accent', 'Деплой идёт')
        : status === 'failed'
          ? pill('bad', 'Деплой не удался')
          : status === 'tested'
            ? pill('accent', 'Протестировано')
            : unread
              ? pill('warn', 'Новое')
              : pill('neutral', 'Просмотрено');
  const stats = notification.stats || {};
  const fileStats = `${stats.added || 0} + / ${stats.modified || 0} ~ / ${stats.removed || 0} −`;
  return `
    <article class="notif${unread ? ' unread' : ''}">
      <div class="notif-head">
        <div class="commit-icon">${icon('commit', 19)}</div>
        <div class="notif-main">
          <div class="notif-title">${esc(notification.message || '(без сообщения)')}</div>
          <div class="notif-meta">
            <span>${esc(notification.author || 'автор неизвестен')}</span><span class="sep">·</span>
            <span>${timeAgo(notification.receivedAt)}</span><span class="sep">·</span>
            <a class="sha" href="${safeUrl(notification.commitUrl)}" target="_blank" rel="noopener" title="${esc(notification.sha)}">${esc(shortSha(notification.sha))}</a>
            <span class="sep">·</span><span>${esc(notification.branch || 'main')}</span>
          </div>
        </div>
        <div class="notif-badge">${badge}</div>
      </div>
      ${notification.deployError ? `<div class="dep-error">${esc(notification.deployError)}</div>` : ''}
      ${
        files.length
          ? `<details class="files"><summary>Изменено файлов: ${files.length} <span class="muted">(${fileStats})</span></summary><ul>${files.map((file) => `<li>${esc(file)}</li>`).join('')}</ul></details>`
          : ''
      }
      <div class="notif-actions">
        ${
          status === 'new'
            ? `<button class="btn primary small" data-action="dev.build" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('flask', 15)} Протестировать</button>
               <button class="btn outline small" data-action="notif-deploy" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('rocket', 15)} Сразу в прод</button>`
            : status === 'tested'
              ? `<button class="btn primary small" data-action="notif-deploy" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('rocket', 15)} В прод</button>
                 <button class="btn ghost small" data-action="dev.build" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('flask', 15)} Перетестировать</button>`
              : canDeploy
                ? `<button class="btn outline small" data-action="notif-deploy" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('rocket', 15)} В прод</button>`
                : `<button class="btn ghost small" data-action="dev.build" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('flask', 15)} Перетестировать</button>`
        }
        ${status === 'deployed' ? `<a class="btn ghost small" href="${safeUrl(S.state.prod.url)}" target="_blank" rel="noopener">${icon('external', 15)} Открыть прод</a>` : ''}
        ${status === 'failed' ? `<button class="btn primary small" data-action="notif-deploy" data-sha="${esc(notification.sha)}" data-notification-id="${esc(notification.id)}">${icon('rocket', 15)} Повторить деплой</button>` : ''}
        <button class="btn ghost small push" data-action="notif.dismiss" data-notification-id="${esc(notification.id)}">${icon('close', 14)} Скрыть</button>
      </div>
    </article>`;
}

function overviewView() {
  const notifications = S.state.notifications.slice(0, 3);
  const last = S.state.panel?.now ? timeAgo(S.state.panel.now) : '';
  return `
    <div class="page-head">
      <div>
        <h1>Обзор</h1>
        <div class="sub">Прод, тест и изменения из GitHub ${last ? `· обновлено ${esc(last)}` : ''}</div>
      </div>
      <div class="head-actions">
        <button class="btn ghost small" data-action="refresh" ${S.refreshing ? 'disabled' : ''}>${icon('refresh', 15)} Обновить</button>
      </div>
    </div>
    ${setupHints()}
    ${deployReadyBanner()}
    <div class="grid-2">${prodCard()}${devCard()}</div>
    ${gitCard()}
    <section class="card flush">
      <div class="section-title" style="padding:16px 18px 0">
        ${icon('bell', 17)} Уведомления из GitHub
        <span class="spacer"></span>
        <a class="btn link" href="#/inbox">Все (${S.state.notifications.length})</a>
      </div>
      ${
        notifications.length
          ? notifications.map(notifCard).join('')
          : `<div class="empty"><span class="emoji">🔔</span>Пока тихо. Когда в main появится коммит, GitHub Actions пришлёт его сюда.<p>Проверить настройку: Actions → deploy → Run workflow → notify.</p></div>`
      }
    </section>`;
}

function inboxView() {
  const notifications = S.state.notifications;
  return `
    <div class="page-head">
      <div>
        <h1>Уведомления</h1>
        <div class="sub">Каждый коммит в main приходит сюда: сначала тест, потом прод.</div>
      </div>
      <div class="head-actions">
        ${S.state.unread ? `<button class="btn outline small" data-action="notif.readAll">${icon('check', 15)} Прочитать все</button>` : ''}
        <button class="btn ghost small" data-action="refresh">${icon('refresh', 15)} Обновить</button>
      </div>
    </div>
    <section class="card flush">
      ${
        notifications.length
          ? notifications.map(notifCard).join('')
          : `<div class="empty"><span class="emoji">📭</span>Уведомлений нет.<p>Они появляются сами после push в main.</p></div>`
      }
    </section>`;
}

function deploymentCard(deployment) {
  const status = deployment.status;
  const kind =
    status === 'success' ? 'ok' : status === 'failure' || status === 'cancelled' ? 'bad' : status === 'running' || status === 'queued' ? 'run' : '';
  const statusPill =
    status === 'success'
      ? pill('ok', 'Успешно')
      : status === 'failure'
        ? pill('bad', 'Ошибка')
        : status === 'cancelled'
          ? pill('neutral', 'Отменён')
          : status === 'running'
            ? pill('accent', 'Идёт')
            : status === 'queued'
              ? pill('warn', 'В очереди')
              : pill('neutral', 'Неизвестно');
  const canRollback = (S.state.panel.images || []).some(sha => sameSha(sha, deployment.previousSha)) && deployment.previousSha && (status === 'success' || status === 'failure') && !sameSha(deployment.previousSha, S.state.prod.sha);
  return `
    <article class="dep">
      <div class="dep-icon ${kind}">${icon(status === 'success' ? 'checkCircle' : status === 'failure' ? 'alert' : 'rocket', 18)}</div>
      <div class="dep-main">
        <div class="dep-title">${esc(deployment.message || 'Деплой')} ${shaChip(deployment.sha)}</div>
        <div class="dep-meta">
          ${statusPill}
          <span>${deployment.trigger === 'rollback' ? 'Откат' : 'Из панели'}</span><span class="sep">·</span>
          <span>${dateTime(deployment.startedAt)}</span>
          ${deployment.finishedAt ? `<span class="sep">·</span><span>${duration(Math.round((deployment.finishedAt - deployment.startedAt) / 1000))}</span>` : ''}
          ${deployment.previousSha ? `<span class="sep">·</span><span>было ${esc(shortSha(deployment.previousSha))}</span>` : ''}
        </div>
        ${deployment.error ? `<div class="dep-error">${esc(deployment.error)}</div>` : ''}
        <div class="dep-actions">
          ${deployment.runUrl ? `<a class="btn ghost small" href="${safeUrl(deployment.runUrl)}" target="_blank" rel="noopener">${icon('github', 14)} Запуск в Actions</a>` : ''}
          ${canRollback ? `<button class="btn ghost small" data-action="prod.rollback" data-sha="${esc(deployment.previousSha)}">${icon('undo', 14)} Откатить на ${esc(shortSha(deployment.previousSha))}</button>` : ''}
        </div>
      </div>
    </article>`;
}

function deploysView() {
  const prod = S.state.prod;
  const deployments = S.state.deployments;
  const runs = S.state.runs || [];
  const previous = deployments.find((d) => d.status === 'success' && d.previousSha && !sameSha(d.previousSha, prod.sha))?.previousSha;
  return `
    <div class="page-head">
      <div>
        <h1>Деплои</h1>
        <div class="sub">Прод сейчас на ${prod.sha ? shortSha(prod.sha) : 'неизвестной версии'} · ${prod.running ? 'работает' : 'остановлен'}.</div>
      </div>
      <div class="head-actions">
        ${directDeployButton(true)}
        ${S.state.panel.tested?.sha && !sameSha(S.state.panel.tested.sha, prod.sha) ? `<button class="btn primary small" data-action="deploy.start" data-sha="${esc(S.state.panel.tested.sha)}">${icon('rocket', 15)} Задеплоить ${esc(shortSha(S.state.panel.tested.sha))}</button>` : ''}
        ${previous ? `<button class="btn outline small" data-action="prod.rollback" data-sha="${esc(previous)}">${icon('undo', 15)} Откатить прод</button>` : ''}
      </div>
    </div>
    <section class="card">
      <div class="card-head"><div class="title">${icon('server', 18)} Текущий прод</div><div class="spacer"></div>${statusOf(prod).kind ? pill(statusOf(prod).kind, statusOf(prod).text) : ''}</div>
      <div class="kv" style="margin-bottom:0">
        <dt>Версия</dt><dd>${shaChip(prod.sha)} ${prod.sha ? `<span class="muted mono">${esc(prod.sha)}</span>` : ''}</dd>
        <dt>Образ</dt><dd class="mono">${esc(prod.image || '—')}</dd>
        <dt>Запущен</dt><dd>${prod.startedAt ? duration(prod.uptimeSec) : '—'}</dd>
        <dt>Сайт</dt><dd><a href="${safeUrl(prod.url)}" target="_blank" rel="noopener">${esc(prod.url.replace(/^https?:\/\//, ''))}</a></dd>
        <dt>Есть образы</dt><dd>${(S.state.panel.images || []).length ? S.state.panel.images.slice(0, 6).map((sha) => shaChip(sha)).join(' ') : '<span class="muted">пока нет</span>'}</dd>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><div class="title">${icon('server', 18)} Образы на сервере · ${(S.state.panel.images || []).length}</div></div>
      <p class="muted" style="margin:0 0 14px">Каждый деплой сохраняет образ с тегом коммита. Очистка оставляет образы контейнеров, текущий прод и тест, откат и две свежие запасные версии.</p>
      <div class="actions"><button class="btn outline" data-action="images.cleanup" ${(S.state.jobs || []).some(j => ['queued', 'running'].includes(j.status)) || deployments.some(d => ['queued', 'running'].includes(d.status)) || !S.state.panel.dockerOk ? 'disabled' : ''}>${icon('trash', 16)} Удалить старые образы</button></div>
    </section>
    <section class="card flush">
      <div class="section-title" style="padding:16px 18px 0">${icon('rocket', 17)} История деплоев</div>
      ${
        deployments.length
          ? deployments.map(deploymentCard).join('')
          : `<div class="empty"><span class="emoji">🚀</span>Деплоев ещё не было.<p>Нажмите «Сразу в прод» или сначала проверьте коммит на тесте.</p></div>`
      }
    </section>
    <section class="card flush">
      <div class="section-title" style="padding:16px 18px 0">${icon('github', 17)} Запуски GitHub Actions</div>
      ${
        runs.length
          ? runs
              .map((run) => {
                const ok = run.conclusion === 'success';
                const bad = run.conclusion && !ok;
                const running = run.status !== 'completed';
                return `
                  <article class="dep">
                    <div class="dep-icon ${ok ? 'ok' : bad ? 'bad' : 'run'}">${icon(ok ? 'checkCircle' : bad ? 'alert' : 'clock', 18)}</div>
                    <div class="dep-main">
                      <div class="dep-title">${esc(run.name || (run.event === 'workflow_dispatch' ? 'Ручной деплой' : 'Уведомление о коммите'))}</div>
                      <div class="dep-meta">
                        ${running ? pill('accent', 'Идёт') : ok ? pill('ok', 'Успешно') : pill('bad', 'Ошибка')}
                        <span class="sep">·</span><span>${dateTime(run.createdAt)}</span>
                        <span class="sep">·</span><span>${esc(run.event === 'workflow_dispatch' ? 'вручную' : 'push')}</span>
                      </div>
                      <div class="dep-actions"><a class="btn ghost small" href="${safeUrl(run.url)}" target="_blank" rel="noopener">${icon('external', 14)} Открыть в GitHub</a></div>
                    </div>
                  </article>`;
              })
              .join('')
          : `<div class="empty"><span class="emoji">🐙</span>${S.state.panel.runsError ? esc(S.state.panel.runsError) : 'История появится, когда GitHub Actions начнёт присылать уведомления.'}<p>${S.state.panel.githubReady ? 'Проверьте права token (Actions: Read and write).' : 'Нужен PANEL_GITHUB_TOKEN.'}</p></div>`
      }
    </section>`;
}

function devicesView() {
  const devices = S.state.devices || [];
  const currentId = S.state.session?.deviceId;
  return `
    <div class="page-head">
      <div>
        <h1>Устройства</h1>
        <div class="sub">Код запоминается на ${180} дней. Отозванное устройство попросит код снова.</div>
      </div>
      ${devices.length > 1 ? `<button class="btn danger small" data-action="devices.revoke-all">${icon('logout', 15)} Завершить остальные</button>` : ''}
    </div>
    <section class="card flush">
      ${
        devices.length
          ? devices
              .map((device) => {
                const current = device.id === currentId;
                const phone = /iPhone|iPad|Android/.test(device.ua || '');
                return `
                  <article class="device">
                    <div class="device-icon">${icon(phone ? 'phone' : 'monitor', 19)}</div>
                    <div class="device-main">
                      <div class="device-name">${esc(device.name)} ${current ? pill('accent', 'это устройство') : ''}</div>
                      <div class="device-meta">${esc(device.ip)} · заходило ${timeAgo(device.lastSeenAt)} · добавлено ${dateTime(device.createdAt)}</div>
                      <div class="device-ua" title="${esc(device.ua)}">${esc(device.ua || '')}</div>
                    </div>
                    ${
                      current
                        ? `<button class="btn ghost small" data-action="logout">${icon('logout', 15)} Выйти</button>`
                        : `<button class="btn danger small" data-action="devices.revoke" data-id="${esc(device.id)}">${icon('close', 14)} Завершить</button>`
                    }
                  </article>`;
              })
              .join('')
          : `<div class="empty"><span class="emoji">📱</span>Список пуст.</div>`
      }
    </section>
    <div class="hint-card">${icon('shield', 17)}<div>
      <b>Как защищена панель.</b> Код проверяется только на сервере, после ${5} неверных попыток вход с адреса блокируется на ${15} минут.
      Cookie устройства подписана секретом панели; смена <code>PANEL_CODE</code> или отзыв устройства сразу закрывает доступ.
      Панель может управлять Docker, поэтому её не стоит открывать без HTTPS и кода.
    </div></div>`;
}

// ---------- каркас ----------

const NAV = [
  { view: 'overview', label: 'Обзор', icon: 'server' },
  { view: 'inbox', label: 'Уведомления', icon: 'bell', count: true },
  { view: 'deploys', label: 'Деплои', icon: 'rocket' },
  { view: 'devices', label: 'Устройства', icon: 'shield' },
];

function navCount(item) {
  return item.count && S.state?.unread ? `<span class="count">${S.state.unread}</span>` : '';
}

function shell(view) {
  const unread = S.state?.unread || 0;
  const content =
    view === 'inbox'
      ? inboxView()
      : view === 'deploys'
        ? deploysView()
        : view === 'devices'
          ? devicesView()
          : overviewView();
  return `
    <div class="shell">
      <header class="topbar">
        <div class="brand"><span class="brand-logo">T</span><b>TimbaGram</b><small>панель</small></div>
        <span class="conn ${S.online ? '' : 'offline'}" title="${S.online ? 'Связь с панелью есть' : 'Связь потеряна'}">
          <span class="conn-dot"></span><span class="label">${S.online ? 'онлайн' : 'нет связи'}</span>
        </span>
        <div class="top-actions">
          <button class="icon-btn ${S.refreshing ? 'spin' : ''}" data-action="refresh" title="Обновить" aria-label="Обновить">${icon('refresh', 19)}</button>
          <button class="icon-btn" data-action="logout" title="Выйти" aria-label="Выйти">${icon('logout', 19)}</button>
        </div>
      </header>
      <div class="layout">
        <nav class="sidenav" aria-label="Разделы">
          ${NAV.map((item) => `<a href="#/${item.view}" class="${view === item.view ? 'active' : ''}">${icon(item.icon, 18)}<span>${esc(item.label)}</span>${navCount(item)}</a>`).join('')}
          <div class="nav-sep"></div>
          <div class="nav-note">${icon('github', 14)} main → тест или сразу в прод</div>
          <div class="nav-note">версия панели ${esc(S.state?.panel?.version || '')}</div>
        </nav>
        <main class="content${S.lastRenderedView !== view ? ' animate-in' : ''}" id="main">${content}</main>
      </div>
      <nav class="tabbar" aria-label="Разделы">
        ${NAV.map((item) => `<a href="#/${item.view}" class="${view === item.view ? 'active' : ''}">${icon(item.icon, 21)}<span>${esc(item.label === 'Уведомления' ? 'Сигналы' : item.label)}</span>${item.count && unread ? `<span class="count">${unread}</span>` : ''}</a>`).join('')}
      </nav>
    </div>`;
}

function renderModal() {
  if (!modalHost) return;
  const modal = S.auth ? S.modal : null;
  if (!modal) {
    modalHost.innerHTML = '';
    return;
  }
  const existing = modalHost.querySelector('.overlay');
  if (modal.kind === 'logs') {
    if (existing && existing.dataset.modalId === String(modal.id)) {
      const pre = existing.querySelector('.logs');
      if (pre && pre.textContent !== modal.text) pre.textContent = modal.text;
      const refreshBtn = existing.querySelector('[data-action="logs-refresh"]');
      refreshBtn?.classList.toggle('spin', Boolean(modal.loading));
      return;
    }
    modalHost.innerHTML = `
      <div class="overlay" data-action="modal-close" data-modal-id="${esc(modal.id)}" role="dialog" aria-modal="true" aria-label="Журнал">
        <div class="sheet wide" data-stop="1">
          <div class="sheet-head">
            <div class="confirm-icon">${icon('terminal', 20)}</div>
            <h2>Журнал · ${modal.target === 'dev' ? 'тестовый сервер' : 'прод'}</h2>
            <div class="spacer"></div>
            <button class="icon-btn${modal.loading ? ' spin' : ''}" data-action="logs-refresh" data-target="${esc(modal.target)}" title="Обновить">${icon('refresh', 18)}</button>
            <button class="icon-btn" data-action="modal-close" title="Закрыть">${icon('close', 20)}</button>
          </div>
          <div class="sheet-body">
            <pre class="logs">${esc(modal.text)}</pre>
          </div>
          <div class="sheet-foot">
            <button class="btn ghost" data-action="copy-logs">${icon('copy', 16)} Скопировать</button>
            <button class="btn outline" data-action="modal-close">Закрыть</button>
          </div>
        </div>
      </div>`;
    return;
  }
  if (existing && existing.dataset.modalId === String(modal.id)) return;
  modalHost.innerHTML = `
    <div class="overlay" data-action="modal-close" data-modal-id="${esc(modal.id)}" role="dialog" aria-modal="true" aria-label="${esc(modal.title)}">
      <div class="sheet" data-stop="1">
        <div class="sheet-head">
          <div class="confirm-icon ${modal.danger ? 'bad' : ''}">${icon(modal.danger ? 'alert' : 'info', 21)}</div>
          <h2>${esc(modal.title)}</h2>
        </div>
        <div class="sheet-body">${modal.text}</div>
        <div class="sheet-foot">
          <button class="btn ghost" data-action="modal-close">Отмена</button>
          <button class="btn ${modal.danger ? 'danger' : 'primary'}" data-action="modal-yes">${esc(modal.yes)}</button>
        </div>
      </div>
    </div>`;
}

function renderJob() {
  if (!jobHost) return;
  if (!S.auth || !S.job) {
    jobHost.innerHTML = '';
    return;
  }
  const job = S.job;
  const running = job.status === 'queued' || job.status === 'running';
  const iconKind = running ? 'refresh' : job.status === 'success' ? 'checkCircle' : 'alert';
  const statusHtml =
    job.status === 'success'
      ? pill('ok', 'Готово')
      : job.status === 'failure'
        ? pill('bad', 'Ошибка')
        : job.status === 'queued'
          ? pill('warn', 'В очереди')
          : pill('accent', 'Идёт');
  const text = (job.lines || []).join('\n');

  const bar = jobHost.querySelector('.jobbar');
  if (!bar) {
    jobHost.innerHTML = `
      <div class="jobbar${S.jobCollapsed ? ' collapsed' : ''}" data-job-id="${esc(job.id)}">
        <div class="jobbar-head" data-action="job-toggle">
          <span class="jobbar-icon${running ? ' spin' : ''}" data-icon="${iconKind}" style="display:inline-flex">${icon(iconKind, 17)}</span>
          <span class="title">${esc(job.title)}</span>
          <span class="status" data-status="${esc(job.status)}">${statusHtml}</span>
          <button class="icon-btn" data-action="job-close" title="Скрыть" aria-label="Скрыть">${icon('close', 18)}</button>
        </div>
        <div class="jobbar-body" id="job-lines">${esc(text)}</div>
      </div>`;
    const lines = document.getElementById('job-lines');
    if (lines && !S.jobCollapsed) lines.scrollTop = lines.scrollHeight;
    return;
  }

  const switchedJob = bar.dataset.jobId !== String(job.id);
  const wasCollapsed = bar.classList.contains('collapsed');
  bar.dataset.jobId = String(job.id);
  bar.classList.toggle('collapsed', Boolean(S.jobCollapsed));

  const iconEl = bar.querySelector('.jobbar-icon');
  if (iconEl) {
    iconEl.classList.toggle('spin', running);
    if (iconEl.dataset.icon !== iconKind) {
      iconEl.dataset.icon = iconKind;
      iconEl.innerHTML = icon(iconKind, 17);
    }
  }

  const titleEl = bar.querySelector('.title');
  if (titleEl && titleEl.textContent !== String(job.title ?? '')) {
    titleEl.textContent = String(job.title ?? '');
  }

  const statusEl = bar.querySelector('.status');
  if (statusEl && statusEl.dataset.status !== job.status) {
    statusEl.dataset.status = job.status;
    statusEl.innerHTML = statusHtml;
  }

  const lines = bar.querySelector('#job-lines');
  if (lines) {
    const stickToBottom =
      switchedJob || wasCollapsed || lines.scrollHeight - lines.scrollTop - lines.clientHeight < 32;
    if (lines.textContent !== text) {
      lines.textContent = text;
    }
    if (!S.jobCollapsed && stickToBottom) {
      lines.scrollTop = lines.scrollHeight;
    }
  }
}

function render() {
  if (!S.auth) {
    S.lastRenderedView = null;
    if (jobHost) jobHost.innerHTML = '';
    if (modalHost) modalHost.innerHTML = '';
    renderLogin();
    return;
  }
  if (S.loading && !S.state) {
    S.lastRenderedView = null;
    app.innerHTML = '<div class="boot"><div class="boot-logo"></div><div class="boot-spinner"></div></div>';
    return;
  }
  if (!S.state) {
    S.lastRenderedView = null;
    app.innerHTML = `
      <div class="login"><div class="login-card">
        <div class="brand"><span class="brand-logo">T</span><b>TimbaGram</b><small>панель</small></div>
        <h1>Панель не отвечает</h1>
        <p class="lead">${esc(S.error || 'Проверьте, что контейнер panel запущен.')}</p>
        <button class="btn primary wide" data-action="refresh">Попробовать снова</button>
      </div></div>`;
    return;
  }
  app.innerHTML = shell(S.view);
  S.lastRenderedView = S.view;
  renderModal();
  renderJob();
}

// ---------- события ----------

function setViewFromHash() {
  const hash = location.hash.replace(/^#\/?/, '');
  const known = NAV.some((item) => item.view === hash);
  S.view = known ? hash : 'overview';
}

window.addEventListener('hashchange', () => {
  setViewFromHash();
  render();
});

document.addEventListener('input', (event) => {
  const input = event.target.closest?.('input[name="code"]');
  if (input) S.loginCode = input.value;
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === 'login') void submitLogin(form);
});

document.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  // клик по фону модального окна закрывает его, клик по самой карточке — нет
  if (action === 'modal-close' && target.classList.contains('overlay') && event.target.closest('[data-stop]')) return;

  switch (action) {
    case 'refresh':
      if (!S.auth) {
        S.loading = true;
        await loadState();
        if (S.state) connectEvents();
      } else {
        await loadState();
      }
      return;
    case 'logout': {
      if (S.auth) {
        openConfirm({
          title: 'Выйти на этом устройстве?',
          text: 'Устройство исчезнет из списка, и для входа снова понадобится код. Остальные устройства останутся.',
          yes: 'Выйти',
          danger: true,
          action: 'logout.confirm',
        });
      }
      return;
    }
    case 'logout.confirm':
      await logoutDevice();
      return;
    case 'logs':
      void openLogs(target.dataset.target === 'dev' ? 'dev' : 'prod');
      return;
    case 'logs-refresh': {
      const current = S.modal;
      if (current?.kind !== 'logs') return;
      const modalId = current.id;
      current.loading = true;
      renderModal();
      try {
        const data = await api(`/api/logs?target=${encodeURIComponent(current.target)}&lines=300`);
        if (S.modal?.id === modalId) current.text = data.text || '(пусто)';
      } catch (error) {
        if (S.modal?.id === modalId) current.text = error.message;
      }
      if (S.modal?.id === modalId) {
        current.loading = false;
        renderModal();
      }
      return;
    }
    case 'copy-logs':
      if (S.modal?.kind === 'logs') void copyText(S.modal.text);
      return;
    case 'modal-close':
      closeModal();
      return;
    case 'modal-yes':
      await confirmYes();
      return;
    case 'job-toggle':
      S.jobCollapsed = !S.jobCollapsed;
      renderJob();
      return;
    case 'job-close':
      S.job = null;
      renderJob();
      return;
    case 'images.cleanup':
      openConfirm({
        title: 'Удалить старые образы?',
        text: '<p>Будут удалены старые образы TimbaGram с тегами коммитов. Останутся образы всех контейнеров, прод, тест, образ для отката и две свежие запасные версии.</p>',
        yes: 'Удалить старые',
        danger: true,
        action: 'images.cleanup',
      });
      return;
    case 'notif-deploy': {
      const sha = target.dataset.sha;
      const notificationId = target.dataset.notificationId || '';
      openConfirm({
        title: `Задеплоить ${shortSha(sha)} в прод?`,
        text: `<p>GitHub Actions соберёт образ из коммита <b class="mono">${esc(shortSha(sha))}</b> и заменит контейнер прода.</p>
               <p>Сайт перезапустится на несколько секунд. Если новая версия не поднимется, панель покажет журнал и кнопку отката на предыдущий образ.</p>`,
        yes: 'В прод',
        action: 'deploy.start',
        payload: { sha, notificationId },
      });
      return;
    }
    case 'prod.rollback': {
      const sha = target.dataset.sha || '';
      openConfirm({
        title: 'Откатить прод?',
        text: `<p>Прод вернётся на уже собранный образ ${sha ? `<b class="mono">${esc(shortSha(sha))}</b>` : 'предыдущей версии'} — без пересборки.</p><p>Сайт перезапустится на несколько секунд.</p>`,
        yes: 'Откатить',
        danger: true,
        action: 'prod.rollback',
        payload: { sha },
      });
      return;
    }
    case 'dev.reset':
      openConfirm({
        title: 'Сбросить тестовую базу?',
        text: '<p>Все тестовые сообщения, пользователи и файлы будут удалены. Тестовый сервер перезапустится и создаст данные заново.</p><p><b>Прод это не затрагивает.</b></p>',
        yes: 'Сбросить и пересоздать',
        danger: true,
        action: 'dev.reset',
      });
      return;
    case 'devices.revoke-all':
      openConfirm({
        title: 'Завершить остальные устройства?',
        text: '<p>На всех устройствах, кроме этого, снова попросят код доступа. Текущее устройство останется в панели.</p>',
        yes: 'Завершить',
        danger: true,
        action: 'devices.revokeAll',
      });
      return;
    default:
      break;
  }

  if (!S.auth) return;
  const payload = {};
  if (target.dataset.sha) payload.sha = target.dataset.sha;
  if (target.dataset.notificationId) payload.notificationId = target.dataset.notificationId;
  if (target.dataset.id) payload.id = target.dataset.id;
  if (action === 'devices.revoke') {
    openConfirm({
      title: 'Завершить устройство?',
      text: `<p>Устройство «${esc(target.closest('.device')?.querySelector('.device-name')?.textContent?.trim() || '')}» больше не будет пускать в панель без кода.</p>`,
      yes: 'Завершить',
      danger: true,
      action,
      payload,
    });
    return;
  }
  await doAction(action, payload);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && S.modal) closeModal();
});

// ---------- запуск ----------

async function boot() {
  setViewFromHash();
  try {
    await api('/api/session');
    S.auth = true;
    await loadState();
    connectEvents();
  } catch (error) {
    S.auth = false;
    S.loading = false;
    if (error.status !== 401) S.loginError = error.message === 'Failed to fetch' ? 'Панель недоступна — проверьте контейнер panel' : '';
    render();
  }
}

void boot();
