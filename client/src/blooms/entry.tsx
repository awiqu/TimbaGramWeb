import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './blooms.css';

/**
 * /secret/blooms: a tower defence game behind a PIN. The PIN is checked by the server; an unlocked browser
 * keeps a cookie. Nothing of the messenger is loaded here, and the game itself loads only after the PIN.
 */

const Game = lazy(() => import('./App'));

/** remembered so that a browser that was unlocked can still play when the server is out of reach */
const UNLOCKED = 'blooms:unlocked';
const remember = () => {
  try {
    localStorage.setItem(UNLOCKED, '1');
  } catch {
    /* no storage */
  }
};
const wasUnlocked = () => {
  try {
    return localStorage.getItem(UNLOCKED) === '1';
  } catch {
    return false;
  }
};

type GateState = { k: 'checking' } | { k: 'locked'; error?: string } | { k: 'open'; save: unknown };

function Splash() {
  return (
    <div className="bl-splash">
      <div className="bl-logo">
        BLOOMS <span>TD</span>
      </div>
      <div className="bl-spinner" />
    </div>
  );
}

function PinGate({ error, onOpen }: { error?: string; onOpen: (save: unknown) => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(error ?? '');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);

  const submit = useCallback(
    async (code: string) => {
      setBusy(true);
      try {
        const r = await fetch('/api/secret/blooms/unlock', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: code }),
        });
        const d = (await r.json().catch(() => ({}))) as { ok?: boolean; save?: unknown; message?: string };
        if (r.ok && d.ok) {
          remember();
          onOpen(d.save ?? null);
          return;
        }
        setErr(r.status === 429 ? 'Слишком много попыток. Подождите несколько минут' : (d.message ?? 'Неверный пароль'));
        setShake((n) => n + 1);
        setPin('');
      } catch {
        setErr('Нет связи с сервером');
        setPin('');
      } finally {
        setBusy(false);
      }
    },
    [onOpen],
  );

  const press = useCallback(
    (d: string) => {
      if (busy) return;
      setErr('');
      setPin((p) => {
        if (d === 'back') return p.slice(0, -1);
        const next = (p + d).slice(0, 4);
        if (next.length === 4) void submit(next);
        return next;
      });
    },
    [busy, submit],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  return (
    <div className="bl-gate">
      <div className="bl-gate-box">
        <div className="bl-gate-lock">🔒</div>
        <div className="bl-logo sm">
          BLOOMS <span>TD</span>
        </div>
        <p className="bl-gate-hint">Секретная зона. Введите пароль</p>
        <div key={shake} className={`bl-pin-dots${shake ? ' shake' : ''}`}>
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={i < pin.length ? 'on' : ''} />
          ))}
        </div>
        <div className="bl-gate-error">{err}</div>
        <div className="bl-keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'].map((k, i) =>
            k ? (
              <button key={i} className={k === 'back' ? 'back' : ''} disabled={busy} onClick={() => press(k)}>
                {k === 'back' ? '⌫' : k}
              </button>
            ) : (
              <span key={i} />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

function Root() {
  const [g, setG] = useState<GateState>({ k: 'checking' });
  useEffect(() => {
    fetch('/api/secret/blooms', { credentials: 'include' })
      .then((r) => r.json() as Promise<{ ok: boolean; save?: unknown }>)
      .then((d) => {
        if (d.ok) {
          remember();
          setG({ k: 'open', save: d.save ?? null });
        } else setG({ k: 'locked' });
      })
      .catch(() => setG(wasUnlocked() ? { k: 'open', save: null } : { k: 'locked', error: 'Нет связи с сервером' }));
  }, []);
  if (g.k === 'checking') return <Splash />;
  if (g.k === 'locked') return <PinGate error={g.error} onOpen={(save) => setG({ k: 'open', save })} />;
  return (
    <Suspense fallback={<Splash />}>
      <Game save={g.save} />
    </Suspense>
  );
}

/** a home screen icon drawn on the spot: a red bloon on blue */
function homeIcon(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 180;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 180);
  bg.addColorStop(0, '#6fc4ff');
  bg.addColorStop(1, '#1f6fb5');
  g.fillStyle = bg;
  g.fillRect(0, 0, 180, 180);
  g.fillStyle = '#a8261a';
  g.beginPath();
  g.moveTo(80, 128);
  g.lineTo(100, 128);
  g.lineTo(90, 146);
  g.fill();
  const b = g.createRadialGradient(72, 58, 6, 90, 80, 60);
  b.addColorStop(0, '#ff8a80');
  b.addColorStop(0.6, '#e8352e');
  b.addColorStop(1, '#a8261a');
  g.fillStyle = b;
  g.beginPath();
  g.ellipse(90, 80, 42, 50, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.beginPath();
  g.ellipse(74, 60, 8, 14, -0.5, 0, Math.PI * 2);
  g.fill();
  g.font = '900 34px ui-rounded, system-ui, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 6;
  g.strokeStyle = '#3a2414';
  g.strokeText('TD', 90, 170);
  g.fillStyle = '#ffd84d';
  g.fillText('TD', 90, 170);
  return c.toDataURL('image/png');
}

/** «Add to Home Screen» opens the game itself, full screen, not the messenger */
function homeScreenApp() {
  document.querySelector('link[rel="manifest"]')?.remove();
  const meta = (name: string, content: string) => {
    let m = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) {
      m = document.createElement('meta');
      m.name = name;
      document.head.appendChild(m);
    }
    m.content = content;
  };
  meta('apple-mobile-web-app-capable', 'yes');
  meta('mobile-web-app-capable', 'yes');
  meta('apple-mobile-web-app-title', 'Blooms TD');
  meta('apple-mobile-web-app-status-bar-style', 'black-translucent');
  try {
    const icon = homeIcon();
    for (const rel of ['apple-touch-icon', 'icon']) {
      document.querySelectorAll(`link[rel="${rel}"]`).forEach((l) => l.remove());
      const l = document.createElement('link');
      l.rel = rel;
      l.href = icon;
      document.head.appendChild(l);
    }
  } catch {
    /* no canvas: the default icon stays */
  }
}

export function mountBlooms(el: HTMLElement) {
  document.title = 'Blooms TD';
  homeScreenApp();
  document.documentElement.classList.add('blooms-page');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#1f6fb5');
  // the game, not the page, handles every touch: no zoom, no pull to refresh, no text selection
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  createRoot(el).render(<Root />);
}
