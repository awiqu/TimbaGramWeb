// first: puts the texts from the admin panel into strings.ts before anything reads them
import { loadLabels } from './lib/labels';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { restoreDeviceCookie } from './lib/device';
import { reloadOnStaleChunk } from './lib/lazy';
import { applyPrefs, loadLocalPrefs } from './lib/theme';
import './styles/global.css';

// before the first request: the device ban must survive cleared cookies
restoreDeviceCookie();
reloadOnStaleChunk();
applyPrefs(loadLocalPrefs());

// the rest of the app loads after the fresh texts, so every screen shows them
void loadLabels().then(async () => {
  const [{ default: App }, { applyBranding }, { useStore }] = await Promise.all([
    import('./App'),
    import('./lib/branding'),
    import('./store'),
  ]);
  // name and logo from the admin panel, now and whenever they change
  useStore.subscribe((s, prev) => s.status !== prev.status && applyBranding(s.status));

  createRoot(document.getElementById('root')!).render(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );
});
