/**
 * The server tells devices apart by the `tg_device` cookie (see server/src/devices.ts). A copy lives in
 * localStorage: if only the cookie was cleared, it is put back before the first request, so a device ban
 * is not lifted by "clear cookies". Clearing the whole site data or another browser is a new device.
 */
const NAME = 'tg_device';
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

function cookieValue(): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${NAME}=([^;]*)`));
  return m && ID_RE.test(m[1]!) ? m[1]! : null;
}

function stored(): string | null {
  try {
    const v = localStorage.getItem(NAME);
    return v && ID_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Before the first request: bring the cookie back from the copy. */
export function restoreDeviceCookie() {
  const copy = stored();
  if (copy && !cookieValue()) {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${NAME}=${copy}; Path=/; Max-Age=${10 * 365 * 86400}; SameSite=Lax${secure}`;
  }
}

/** After a response: keep a copy of the id the server handed out. */
export function rememberDeviceCookie() {
  const id = cookieValue();
  if (!id) return;
  try {
    if (localStorage.getItem(NAME) !== id) localStorage.setItem(NAME, id);
  } catch {
    // storage is blocked: the cookie alone has to do
  }
}
