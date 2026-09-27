import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { applyBranding } from './lib/branding';
import { applyPrefs, loadLocalPrefs } from './lib/theme';
import { useStore } from './store';
import './styles/global.css';

applyPrefs(loadLocalPrefs());
// name and logo from the admin panel, now and whenever they change
useStore.subscribe((s, prev) => s.status !== prev.status && applyBranding(s.status));

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
