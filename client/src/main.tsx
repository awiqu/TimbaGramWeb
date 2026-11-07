// first: puts the texts from the admin panel into strings.ts before anything reads them
import { loadLabels } from './lib/labels';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { restoreDeviceCookie } from './lib/device';
import { reloadOnStaleChunk } from './lib/lazy';
import { applyPrefs, loadLocalPrefs } from './lib/theme';
import './styles/global.css';
import './styles/redesign.css';

reloadOnStaleChunk();

// /secret/blooms: a separate game behind a PIN, nothing of the messenger is started
if (/^\/secret\/blooms\/?$/.test(location.pathname)) {
  void import('./blooms/entry').then((m) => m.mountBlooms(document.getElementById('root')!));
} else startApp();

function startApp() {
  // before the first request: the device ban must survive cleared cookies
  restoreDeviceCookie();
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
}
