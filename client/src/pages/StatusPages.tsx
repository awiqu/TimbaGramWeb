import type { AppStatus } from '@timba/shared';
import { Ban, Wrench } from 'lucide-react';
import { useEffect } from 'react';
import { get } from '../lib/api';
import { disconnectSocket } from '../lib/socket';
import { bootstrap, logout, useStore } from '../store';
import { t } from '../strings';

export function BlockedPage() {
  const reason = useStore((s) => s.banReason);
  const device = useStore((s) => s.banDevice);
  useEffect(() => disconnectSocket(), []);
  return (
    <div className="status-page">
      <div className="status-card">
        <Ban size={56} className="status-icon danger" />
        <h2>{device ? t.status.deviceBannedTitle : t.status.bannedTitle}</h2>
        <p className="muted-text">{device ? t.status.deviceBannedText : t.status.bannedText}</p>
        {reason && (
          <p className="status-reason">
            {t.status.reason} <b>{reason}</b>
          </p>
        )}
        <button className="btn text" onClick={() => void logout()}>
          {t.status.logout}
        </button>
      </div>
    </div>
  );
}

export function MaintenancePage() {
  const status = useStore((s) => s.status);
  useEffect(() => {
    disconnectSocket();
    const timer = setInterval(async () => {
      try {
        const s = await get<AppStatus>('/api/app/status');
        useStore.setState({ status: s });
        if (!s.maintenance) void bootstrap();
      } catch {
        /* keep waiting */
      }
    }, 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="status-page">
      <div className="status-card">
        <Wrench size={56} className="status-icon" />
        <h2>{t.status.maintenanceTitle}</h2>
        <p className="muted-text">{status?.maintenanceMessage || t.status.maintenanceDefault}</p>
        <p className="muted-text small">{t.status.maintenanceAutoRefresh}</p>
        <button className="btn text" onClick={() => useStore.setState({ phase: 'auth' })}>
          {t.status.adminLogin}
        </button>
      </div>
    </div>
  );
}
