import { Menu, Moon, Settings, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fullName } from '../lib/format';
import { resolvedTheme } from '../lib/theme';
import { ui, updatePrefs, useStore } from '../store';
import { t } from '../strings';
import { Rail } from './Tabs';
import { Avatar } from './ui';

/** Desktop navigation reuses the real folders, badges and account switcher. */
export function DesktopNavigation() {
  const [open, setOpen] = useState(false);
  const me = useStore((s) => s.me);
  const prefs = useStore((s) => s.prefs);
  const view = useStore((s) => s.sidebar);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dark = resolvedTheme(prefs) === 'dark';
  useEffect(() => setOpen(false), [view]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <>
      <div className="desktop-navigation" ref={root}>
        <button ref={trigger} className="icon-btn navigation-trigger" aria-label="Главное меню" aria-expanded={open} aria-controls="desktop-navigation-panel" onClick={() => setOpen(!open)}>
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        {open && <div className="navigation-panel" id="desktop-navigation-panel">
          {me && <button className="navigation-account" onClick={() => ui.setSidebar('profile')}>
            <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={48} />
            <span><strong>{fullName(me)}</strong><small>@{me.username}</small></span>
            <Settings size={20} />
          </button>}
          <div onClick={(e) => { if ((e.target as HTMLElement).closest('button')) setOpen(false); }}><Rail /></div>
          <button className="navigation-row" onClick={() => { ui.setSidebar('settings'); setOpen(false); }}><Settings size={22} />{t.settings.title}</button>
          <button className="navigation-row" onClick={() => updatePrefs({ theme: dark ? 'light' : 'dark' })} aria-pressed={dark}>
            {dark ? <Moon size={22} /> : <Sun size={22} />}Тёмная тема<span className={`toggle${dark ? ' on' : ''}`}><i /></span>
          </button>
        </div>}
      </div>
      <div className="desktop-account-bar">
        {me && <button onClick={() => ui.setSidebar('profile')} className="desktop-account">
          <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={34} />
          <span><strong>{fullName(me)}</strong><small>@{me.username}</small></span>
        </button>}
        <button className="icon-btn" aria-label={t.settings.title} onClick={() => ui.setSidebar('settings')}><Settings size={20} /></button>
      </div>
    </>
  );
}
