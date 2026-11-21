import { useEffect } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { PublicGiftPage } from './components/gifts/Gifts';
import InstallHint from './components/InstallHint';
import { themedLogoUrl } from './lib/branding';
import { Toasts } from './components/ui';
import AuthPage from './pages/AuthPage';
import MainPage from './pages/MainPage';
import { BlockedPage, MaintenancePage } from './pages/StatusPages';
import { bootstrap, useStore } from './store';

export default function App() {
  const phase = useStore((s) => s.phase);
  const publicGift = matchPath('/gift/:id', useLocation().pathname);

  useEffect(() => {
    void bootstrap();
  }, []);

  if (publicGift?.params.id) return <PublicGiftPage id={publicGift.params.id} />;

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
      {phase !== 'loading' && <InstallHint />}
      <Toasts />
    </>
  );
}
