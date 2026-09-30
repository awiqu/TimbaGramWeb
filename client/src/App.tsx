import { useEffect } from 'react';
import IosInstallHint from './components/IosInstallHint';
import { themedLogoUrl } from './lib/branding';
import { Toasts } from './components/ui';
import AuthPage from './pages/AuthPage';
import MainPage from './pages/MainPage';
import { BlockedPage, MaintenancePage } from './pages/StatusPages';
import { bootstrap, useStore } from './store';

export default function App() {
  const phase = useStore((s) => s.phase);

  useEffect(() => {
    void bootstrap();
  }, []);

  return (
    <>
      {phase === 'loading' && (
        <div className="splash">
          <img src={themedLogoUrl(useStore.getState().status)} alt="" width={96} height={96} />
        </div>
      )}
      {phase === 'auth' && <AuthPage />}
      {phase === 'main' && <MainPage />}
      {phase === 'banned' && <BlockedPage />}
      {phase === 'maintenance' && <MaintenancePage />}
      {phase !== 'loading' && <IosInstallHint />}
      <Toasts />
    </>
  );
}
