import { Download, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { API_BASE, ApiError, get, post } from '../lib/api';
import { t } from '../strings';
import { Modal, Spinner } from './ui';

interface DatabaseStatus {
  restoreSupported: boolean;
  restorePending: boolean;
  restoreFailed: boolean;
  previous: boolean;
}
const path = '/api/admin/database';

export default function AdminDatabase() {
  const [status, setStatus] = useState<DatabaseStatus>();
  const [error, setError] = useState('');
  const [check, setCheck] = useState(0);
  const [file, setFile] = useState<File>();
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    let active = true;
    get<DatabaseStatus>(path).then(result => {
      if (active) { setStatus(result); setError(''); }
    }).catch((e: Error) => {
      if (active) setError(e.message);
    });
    return () => { active = false; };
  }, [check]);

  async function restore() {
    if (!file || !password || busy) return;
    const form = new FormData();
    form.append('password', password);
    form.append('database', file);
    setBusy(true);
    setRestoreError('');
    try {
      await post(path + '/restore', form);
      setConfirm(false);
      setPassword('');
      setAccepted(true);
    } catch (e) {
      setRestoreError(e instanceof ApiError && e.status === 413 ? t.database.tooLarge
        : e instanceof Error ? e.message : t.errors.network);
    } finally {
      setBusy(false);
    }
  }

  return <div className="system-tab">
    {error ? <>
      <p className="gift-error" role="alert">{error}</p>
      <button className="btn" onClick={() => setCheck(n => n + 1)}>{t.gifts.retry}</button>
    </> : !status ? <Spinner /> : <>
      <section className="settings-group">
        <p>{t.database.downloadHint}</p>
        <p className="muted-text">{t.database.dataHint}</p>
        <a className="btn primary" href={API_BASE + path + '/backup'} download><Download size={17} />{t.database.download}</a>
        {status.previous && <a className="btn" href={API_BASE + path + '/backup?previous=1'} download>
          <Download size={17} />{t.database.previous}
        </a>}
      </section>
      <section className="settings-group">
        <h3>{t.database.restore}</h3>
        {status.restoreFailed && <p className="gift-error" role="alert">{t.database.failed}</p>}
        {accepted || status.restorePending ? <>
          <p role="status">{accepted ? t.database.accepted : t.database.pending}</p>
          <div><button className="btn" onClick={() => location.reload()}>{t.database.refresh}</button></div>
        </> : !status.restoreSupported ? <p className="muted-text">{t.database.unavailable}</p> : <>
          <p>{t.database.restoreHint}</p>
          <label className="field"><span>{t.database.file}</span>
            <input type="file" accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3" onChange={e => {
              const chosen = e.target.files?.[0];
              const oversized = !!chosen && chosen.size > 2 * 1024 ** 3;
              setFile(oversized ? undefined : chosen);
              setRestoreError(oversized ? t.database.tooLarge : '');
            }} />
          </label>
          {restoreError && !confirm && <p className="gift-error" role="alert">{restoreError}</p>}
          <div><button className="btn danger" disabled={!file} onClick={() => { setRestoreError(''); setConfirm(true); }}>
            <Upload size={17} />{t.database.restore}
          </button></div>
        </>}
      </section>
    </>}
    {confirm && <Modal title={t.database.restore} onClose={() => { setConfirm(false); setPassword(''); }}
      dismissible={!busy} footer={<button className="btn primary danger-fill" disabled={busy || !password} onClick={() => void restore()}>
        {t.database.restore}
      </button>}>
      <div className="gift-stack">
        <p>{t.database.confirmHint}</p>
        <p className="muted-text">{file?.name}</p>
        <label className="field"><span>{t.database.password}</span>
          <input autoFocus type="password" autoComplete="current-password" maxLength={128}
            value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
        </label>
        {busy && <p role="status">{t.database.uploading}</p>}
        {restoreError && <p className="gift-error" role="alert">{restoreError}</p>}
      </div>
    </Modal>}
  </div>;
}
