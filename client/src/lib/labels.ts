import { labelRegistry, type LabelsDTO } from '@timba/shared';
import { t } from '../strings';

/**
 * Надписи из админ-панели. Замены ставятся прямо в `t` до того, как загрузится остальное
 * приложение (см. main.tsx), поэтому новые экраны подхватывают их без доработок:
 * достаточно, чтобы текст лежал в client/src/strings.ts.
 */
const registry = labelRegistry(t as unknown as Record<string, unknown>);

/** Исходные тексты интерфейса — для редактора надписей */
export const clientLabelDefaults = registry.defaults;

const CACHE_KEY = 'tg.labels';
const API = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

let current: LabelsDTO = { version: 0, labels: {} };

function readCache(): LabelsDTO | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as LabelsDTO) : null;
  } catch {
    return null;
  }
}

function writeCache(dto: LabelsDTO) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(dto));
  } catch {
    // private mode: the texts are fetched on every start anyway
  }
}

/** Ставит замены в `t` и запоминает их до следующего запуска. */
export function applyLabels(dto: LabelsDTO) {
  current = dto;
  registry.apply(dto.labels);
  writeCache(dto);
}

export const currentLabels = () => current;

// the last known texts right away, so even modules read before the fetch get them
const cached = readCache();
if (cached) {
  current = cached;
  registry.apply(cached.labels);
}

async function fetchLabels(timeoutMs: number): Promise<LabelsDTO | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API}/api/app/labels`, { credentials: 'include', signal: ctrl.signal });
    return res.ok ? ((await res.json()) as LabelsDTO) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** При запуске: свежие надписи с сервера; если сервер не ответил быстро — последние сохранённые. */
export async function loadLabels() {
  const dto = await fetchLabels(2000);
  if (dto && dto.version !== current.version) applyLabels(dto);
}

/**
 * Админ поменял надписи: открытая вкладка скачивает их заранее, а применятся они
 * при следующем запуске или по кнопке «Перезагрузить у всех».
 */
let prefetched = 0;
export async function prefetchLabels(version: number) {
  if (version === current.version || version === prefetched) return;
  prefetched = version;
  const dto = await fetchLabels(10_000);
  if (dto) writeCache(dto);
}
