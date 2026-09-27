import { Share, SquarePlus, X } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../store';
import { t } from '../strings';

const KEY = 'tg_ios_hint_hidden';

/** iPhone / iPad (iPadOS reports itself as a Mac with a touch screen). */
function isIos() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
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
 * On iOS the web app gets push notifications and a full-screen window only after
 * "Add to Home Screen"; until then every visit from the browser suggests it.
 */
export default function IosInstallHint() {
  const [show, setShow] = useState(() => isIos() && !isStandalone() && !hiddenThisVisit());
  const appName = useStore((s) => s.status?.appName);
  if (!show) return null;
  const hide = () => {
    setShow(false);
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* private mode */
    }
  };
  return (
    <div className="ios-hint-backdrop" onMouseDown={(e) => e.target === e.currentTarget && hide()}>
      <div className="ios-hint" role="dialog" aria-label={t.iosInstall.title}>
        <button className="icon-btn ios-hint-close" onClick={hide} aria-label={t.common.close}>
          <X size={20} />
        </button>
        <img src="/logo.svg" alt="" width={64} height={64} />
        <h3>{appName ? t.iosInstall.title.replace('TimbaGram', appName) : t.iosInstall.title}</h3>
        <p className="muted-text">{t.iosInstall.text}</p>
        <ol>
          <li>
            <span className="ios-step">1</span>
            {t.iosInstall.step1} <Share size={18} className="accent" /> {t.iosInstall.step1b}
          </li>
          <li>
            <span className="ios-step">2</span>
            <SquarePlus size={18} className="accent" /> {t.iosInstall.step2}
          </li>
          <li>
            <span className="ios-step">3</span>
            {t.iosInstall.step3}
          </li>
        </ol>
        <button className="btn text" onClick={hide}>
          {t.iosInstall.later}
        </button>
      </div>
    </div>
  );
}
