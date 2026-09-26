import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { applyPrefs, loadLocalPrefs } from './lib/theme';
import './styles/global.css';

applyPrefs(loadLocalPrefs());

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
