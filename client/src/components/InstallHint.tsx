import { Download, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { themedLogoUrl } from '../lib/branding';
import { t } from '../strings';

const KEY = 'tg_install_hint_hidden';

type Platform = 'iphone' | 'android' | 'desktop';

/** Chromium hands over the native install prompt once; keep it for the button. */
interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
}
let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((fn) => fn());
  });
}

/** iPadOS reports itself as a Mac with a touch screen. */
function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

/** Opened from the home screen icon, not in a browser tab. */
function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
}

function hiddenThisVisit() {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Suggests installing the app when it is opened in a browser tab: on the login and
 * registration screens for every device, and on iOS everywhere (push works there only
 * for the installed app). Dismissed for the rest of the visit.
 */
export default function InstallHint() {
  const phase = useStore((s) => s.phase);
  const [detected] = useState(detectPlatform);
  const [tab, setTab] = useState<Platform>(detected);
  const [hidden, setHidden] = useState(() => isStandalone() || hiddenThisVisit());
  const [, rerender] = useState(0);

  useEffect(() => {
    const fn = () => rerender((n) => n + 1);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);

  const eligible = phase === 'auth' || (detected === 'iphone' && phase !== 'loading');
  if (hidden || !eligible) return null;

  const hide = () => {
    setHidden(true);
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* private mode */
    }
  };
  const install = async () => {
    if (!deferred) return;
    const prompt = deferred;
    deferred = null;
    await prompt.prompt();
    hide();
  };

  const tabs: Platform[] = ['iphone', 'android', 'desktop'];
  return (
    <div className="ios-hint-backdrop" onMouseDown={(e) => e.target === e.currentTarget && hide()}>
      <div className="ios-hint" role="dialog" aria-label={t.install.title}>
        <button className="icon-btn ios-hint-close" onClick={hide} aria-label={t.common.close}>
          <X size={20} />
        </button>
        <img src={themedLogoUrl(useStore.getState().status)} alt="" width={64} height={64} />
        <h3>{t.install.title}</h3>
        <p className="muted-text">{t.install.text}</p>
        <div className="ios-tabs" role="tablist">
          {tabs.map((p) => (
            <button key={p} role="tab" aria-selected={tab === p} className={tab === p ? 'active' : ''} onClick={() => setTab(p)}>
              {t.install[p]}
            </button>
          ))}
        </div>
        {tab === 'android' && deferred && (
          <button className="btn" onClick={install}>
            <Download size={18} /> {t.install.androidButton}
          </button>
        )}
        <ol>
          {tab === 'iphone' && (
            <>
              <Step n={1}>{t.install.iphone1}</Step>
              <Step n={2}>
                <Share size={18} className="accent" /> {t.install.iphone2}
              </Step>
              <Step n={3}>
                <SquarePlus size={18} className="accent" /> {t.install.iphone3}
              </Step>
              <Step n={4}>{t.install.iphone4}</Step>
            </>
          )}
          {tab === 'android' && (
            <>
              <Step n={1}>
                <EllipsisVertical size={18} className="accent" /> {t.install.android1}
              </Step>
              <Step n={2}>{t.install.android2}</Step>
              <Step n={3}>{t.install.android3}</Step>
            </>
          )}
          {tab === 'desktop' && (
            <>
              <Step n={1}>{t.install.desktop1}</Step>
              <Step n={2}>{t.install.desktop2}</Step>
              <Step n={3}>{t.install.desktop3}</Step>
            </>
          )}
        </ol>
        <button className="btn text" onClick={hide}>
          {t.install.later}
        </button>
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li>
      <span className="ios-step">{n}</span>
      {/* one block beside the number: a long text wraps under itself, not under the number */}
      <span className="ios-step-text">{children}</span>
    </li>
  );
}
