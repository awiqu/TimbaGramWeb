import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';

/**
 * Состояние панели — один небольшой JSON-файл на постоянном диске (panel-data/state.json).
 * Здесь нет тяжёлых зависимостей: устройство одного человека, поэтому SQLite панели не нужен.
 * Запись атомарная (временный файл + rename), права 0600: в файле лежит ключ подписи cookie.
 */

export interface PanelDevice {
  id: string;
  /** «iPhone · Safari» — чтобы человек узнал своё устройство в списке */
  name: string;
  ua: string;
  ip: string;
  createdAt: number;
  lastSeenAt: number;
}

export interface PanelNotification {
  id: string;
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  branch: string;
  commitUrl: string;
  compareUrl: string;
  files: string[];
  stats: { added: number; modified: number; removed: number };
  receivedAt: number;
  readAt: number | null;
  dismissedAt: number | null;
  testedAt: number | null;
  testedSha: string | null;
  testedOk: boolean;
  deployedAt: number | null;
  deploymentId: string | null;
}

export type DeploymentStatus = 'queued' | 'running' | 'success' | 'failure' | 'cancelled' | 'unknown';

export interface PanelDeployment {
  id: string;
  sha: string;
  shortSha: string;
  message: string;
  trigger: 'panel' | 'rollback';
  status: DeploymentStatus;
  runId: number | null;
  runUrl: string | null;
  startedAt: number;
  finishedAt: number | null;
  previousSha: string | null;
  error: string;
  notificationId: string | null;
}

interface Attempts {
  [ip: string]: { count: number; resetAt: number; blockedUntil: number };
}

interface PanelState {
  version: 1;
  /** ключ подписи cookie; создаётся при первом запуске и переживает обновления панели */
  secret: string;
  devices: PanelDevice[];
  notifications: PanelNotification[];
  deployments: PanelDeployment[];
  attempts: Attempts;
  /** последний коммит, который был собран и запущен на тесте */
  devTested: { sha: string; at: number } | null;
}

export const MAX_DEVICES = 20;
const MAX_NOTIFICATIONS = 100;
const MAX_DEPLOYMENTS = 50;

const emptyState = (): PanelState => ({
  version: 1,
  secret: crypto.randomBytes(32).toString('base64url'),
  devices: [],
  notifications: [],
  deployments: [],
  attempts: {},
  devTested: null,
});

let loaded: PanelState | null = null;

function stateFile(): string {
  return path.join(config.dataDir, 'state.json');
}

function write(state: PanelState) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const file = stateFile();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Читает состояние; повреждённый файл не мешает панели подняться (устройства придётся ввести заново). */
export function load(): PanelState {
  if (loaded) return loaded;
  fs.mkdirSync(config.dataDir, { recursive: true });
  let state: PanelState;
  try {
    const raw = fs.readFileSync(stateFile(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PanelState>;
    state = { ...emptyState(), ...parsed };
    if (!state.secret) state.secret = crypto.randomBytes(32).toString('base64url');
    state.devices ??= [];
    state.notifications ??= [];
    state.deployments ??= [];
    state.attempts ??= {};
    state.devTested ??= null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('panel: state.json не прочитан, начинаю с чистого состояния:', (e as Error).message);
      try {
        fs.renameSync(stateFile(), `${stateFile()}.corrupt-${Date.now()}`);
      } catch {
        // файла нет — и хорошо
      }
    }
    state = emptyState();
  }
  write(state);
  loaded = state;
  return state;
}

export const get = (): PanelState => load();

function save() {
  if (loaded) write(loaded);
}

/** Изменение состояния с сохранением на диск. */
export function mutate<T>(change: (state: PanelState) => T): T {
  const state = load();
  const result = change(state);
  save();
  return result;
}

// ---------- уведомления ----------

export interface NotificationInput {
  sha: string;
  message: string;
  author: string;
  branch: string;
  commitUrl: string;
  compareUrl: string;
  files: string[];
  stats: { added: number; modified: number; removed: number };
}

const short = (sha: string) => sha.slice(0, 7);

/**
 * Уведомление о новом коммите в main. Повторный push того же коммита (перезапуск workflow)
 * не создаёт дубликат, а снова делает уведомление непрочитанным.
 */
export function addNotification(input: NotificationInput): PanelNotification {
  return mutate((state) => {
    const now = Date.now();
    const existing = state.notifications.find((n) => n.sha === input.sha);
    if (existing) {
      Object.assign(existing, {
        ...input,
        shortSha: short(input.sha),
        receivedAt: now,
        readAt: null,
        dismissedAt: null,
      });
      return existing;
    }
    const notification: PanelNotification = {
      id: crypto.randomBytes(9).toString('base64url'),
      ...input,
      shortSha: short(input.sha),
      receivedAt: now,
      readAt: null,
      dismissedAt: null,
      testedAt: null,
      testedSha: null,
      testedOk: false,
      deployedAt: null,
      deploymentId: null,
    };
    state.notifications.unshift(notification);
    state.notifications = state.notifications.slice(0, MAX_NOTIFICATIONS);
    return notification;
  });
}

export function updateNotification(id: string, patch: Partial<PanelNotification>): PanelNotification | null {
  return mutate((state) => {
    const n = state.notifications.find((x) => x.id === id);
    if (!n) return null;
    Object.assign(n, patch);
    return n;
  });
}

export function markRead(ids: string[] | 'all'): number {
  return mutate((state) => {
    const now = Date.now();
    let changed = 0;
    for (const n of state.notifications) {
      if (n.readAt || n.dismissedAt) continue;
      if (ids !== 'all' && !ids.includes(n.id)) continue;
      n.readAt = now;
      changed++;
    }
    return changed;
  });
}

export function dismissNotification(id: string): void {
  mutate((state) => {
    const n = state.notifications.find((x) => x.id === id);
    if (n) n.dismissedAt = Date.now();
  });
}

/** Уведомление о коммите, для которого уже запущен деплой. */
export function linkNotificationDeployment(sha: string, deploymentId: string): PanelNotification | null {
  return mutate((state) => {
    const n = state.notifications.find((x) => x.sha === sha);
    if (!n) return null;
    n.deploymentId = deploymentId;
    n.readAt ??= Date.now();
    return n;
  });
}

// ---------- деплои ----------

export function addDeployment(input: {
  sha: string;
  message: string;
  trigger: 'panel' | 'rollback';
  previousSha: string | null;
  notificationId: string | null;
}): PanelDeployment {
  return mutate((state) => {
    const deployment: PanelDeployment = {
      id: crypto.randomBytes(9).toString('base64url'),
      sha: input.sha,
      shortSha: short(input.sha),
      message: input.message,
      trigger: input.trigger,
      status: 'queued',
      runId: null,
      runUrl: null,
      startedAt: Date.now(),
      finishedAt: null,
      previousSha: input.previousSha,
      error: '',
      notificationId: input.notificationId,
    };
    state.deployments.unshift(deployment);
    state.deployments = state.deployments.slice(0, MAX_DEPLOYMENTS);
    if (input.notificationId) {
      const n = state.notifications.find((x) => x.id === input.notificationId);
      if (n) {
        n.deploymentId = deployment.id;
        // новая попытка деплоя отменяет прежнюю отметку «в проде» до её результата
        n.deployedAt = null;
        n.readAt ??= Date.now();
      }
    }
    return deployment;
  });
}

export function updateDeployment(id: string, patch: Partial<PanelDeployment>): PanelDeployment | null {
  return mutate((state) => {
    const d = state.deployments.find((x) => x.id === id);
    if (!d) return null;
    Object.assign(d, patch);
    return d;
  });
}

export function activeDeployments(): PanelDeployment[] {
  return get().deployments.filter((d) => d.status === 'queued' || d.status === 'running');
}

// ---------- устройства ----------

export function addDevice(input: { name: string; ua: string; ip: string }): PanelDevice {
  return mutate((state) => {
    const now = Date.now();
    const device: PanelDevice = {
      id: crypto.randomBytes(18).toString('base64url'),
      name: input.name,
      ua: input.ua.slice(0, 300),
      ip: input.ip,
      createdAt: now,
      lastSeenAt: now,
    };
    state.devices.unshift(device);
    // старые устройства уходят из списка, когда их больше двадцати: cookie такого устройства перестаёт работать
    state.devices = state.devices
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, MAX_DEVICES);
    return device;
  });
}

export function findDevice(id: string): PanelDevice | null {
  return get().devices.find((d) => d.id === id) ?? null;
}

export function touchDevice(id: string): void {
  const device = findDevice(id);
  // запись на диск не на каждый запрос: раз в пять минут достаточно
  if (!device || Date.now() - device.lastSeenAt < 5 * 60_000) return;
  mutate((state) => {
    const d = state.devices.find((x) => x.id === id);
    if (d) d.lastSeenAt = Date.now();
  });
}

export function revokeDevice(id: string): boolean {
  return mutate((state) => {
    const before = state.devices.length;
    state.devices = state.devices.filter((d) => d.id !== id);
    return state.devices.length !== before;
  });
}

export function revokeOtherDevices(keepId: string): number {
  return mutate((state) => {
    const before = state.devices.length;
    state.devices = state.devices.filter((d) => d.id === keepId);
    return before - state.devices.length;
  });
}

// ---------- попытки входа ----------

export function attemptInfo(ip: string, now = Date.now()) {
  const entry = get().attempts[ip];
  if (!entry) return { count: 0, blockedUntil: 0, resetAt: 0 };
  if (entry.blockedUntil > now) return { count: entry.count, blockedUntil: entry.blockedUntil, resetAt: entry.resetAt };
  if (entry.resetAt <= now) return { count: 0, blockedUntil: 0, resetAt: 0 };
  return { count: entry.count, blockedUntil: 0, resetAt: entry.resetAt };
}

/** Записывает неудачную попытку и возвращает, сколько осталось до блокировки. */
export function recordFailedAttempt(ip: string, max: number, windowMs: number, blockMs: number) {
  return mutate((state) => {
    const now = Date.now();
    // старые записи не копятся: панель годами живёт с одним файлом состояния
    for (const [key, value] of Object.entries(state.attempts)) {
      if (value.resetAt < now - 24 * 3600_000 && value.blockedUntil < now) delete state.attempts[key];
    }
    const entry = state.attempts[ip] ?? { count: 0, resetAt: now + windowMs, blockedUntil: 0 };
    if (entry.resetAt <= now) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
      entry.blockedUntil = 0;
    }
    entry.count++;
    if (entry.count >= max) entry.blockedUntil = now + blockMs;
    state.attempts[ip] = entry;
    return {
      count: entry.count,
      left: Math.max(0, max - entry.count),
      blockedUntil: entry.blockedUntil,
    };
  });
}

export function clearAttempts(ip: string): void {
  mutate((state) => {
    delete state.attempts[ip];
  });
}

export function setDevTested(sha: string): void {
  mutate((state) => {
    state.devTested = { sha, at: Date.now() };
  });
}
