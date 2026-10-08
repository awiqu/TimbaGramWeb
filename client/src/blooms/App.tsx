import { useEffect, useRef, useState } from 'react';
import { setMusic, setSound, unlockAudio } from './audio';
import { today } from './core/modes';
import { checkAchievements, dailyVisit, initProfile, useProfile } from './profile';
import { Toasts, toast } from './ui/common';
import { Editor } from './ui/Editor';
import { GameScreen } from './ui/Game';
import { Achievements, Bloonopedia, Heroes, Home, Knowledge, MapSelect, ModeSelect, type Screen, SettingsScreen, Shop, Stats } from './ui/Menus';

let started = false;

/** The game: menus and the field. `save` is what the server keeps for this browser. */
export default function App({ save }: { save: unknown }) {
  if (!started) {
    started = true;
    initProfile(save);
  }
  const p = useProfile();
  const [screen, setScreen] = useState<Screen>({ k: 'home' });
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => {
    setSound(p.settings.sound);
    setMusic(p.settings.music && p.settings.sound);
  }, [p.settings.sound, p.settings.music]);

  useEffect(() => {
    // the first touch anywhere wakes the sound up (iOS)
    const wake = () => unlockAudio();
    window.addEventListener('pointerdown', wake);
    const visit = dailyVisit(today());
    if (visit) toast('🎁', `Награда за вход: +${visit.gain} 🐵`, visit.streak > 1 ? `${visit.streak} дней подряд` : 'Заходите каждый день — награда растёт');
    for (const a of checkAchievements()) toast(a.icon, `Достижение: ${a.name}`, `+${a.reward} 🐵`);
    return () => window.removeEventListener('pointerdown', wake);
  }, []);

  // the hardware back button / swipe back returns to the menu instead of leaving the page
  useEffect(() => {
    if (screen.k === 'home') return;
    history.pushState({ blooms: screen.k }, '');
    // a game or a drawing is not thrown away by a stray swipe from the edge (easy to make while drawing)
    const back = () => {
      if (screenRef.current.k === 'game' || screenRef.current.k === 'editor') history.pushState({ blooms: screenRef.current.k }, '');
      else setScreen({ k: 'home' });
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [screen.k]);

  return (
    <div className="bl-root">
      {screen.k === 'home' && <Home go={setScreen} />}
      {screen.k === 'maps' && <MapSelect go={setScreen} tab={screen.tab} />}
      {screen.k === 'modes' && <ModeSelect map={screen.map} go={setScreen} />}
      {screen.k === 'heroes' && <Heroes go={setScreen} />}
      {screen.k === 'shop' && <Shop go={setScreen} />}
      {screen.k === 'ach' && <Achievements go={setScreen} />}
      {screen.k === 'stats' && <Stats go={setScreen} />}
      {screen.k === 'settings' && <SettingsScreen go={setScreen} />}
      {screen.k === 'knowledge' && <Knowledge go={setScreen} />}
      {screen.k === 'bloons' && <Bloonopedia go={setScreen} />}
      {screen.k === 'editor' && <Editor key={screen.id ?? 'new'} id={screen.id} go={setScreen} />}
      {screen.k === 'game' && (
        <GameScreen key={`${screen.map}:${screen.mode}:${screen.resume}`} map={screen.map} mode={screen.mode} resume={screen.resume} onExit={() => setScreen(screen.mode.startsWith('daily:') || screen.mode === 'sandbox' ? { k: 'home' } : { k: 'maps' })} />
      )}
      <Toasts />
    </div>
  );
}
