import type { MeDTO } from '@timba/shared';
import { useState } from 'react';
import { del, post, put } from '../lib/api';
import { setMe, toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { OtpCodeInput, useCooldownTimer } from './OtpCodeInput';

export function TwoFactorSettings() {
  const me = useStore(s => s.me)!;
  const [sent, setSent] = useState(false); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useCooldownTimer(0);
  async function send() {
    setBusy(true);
    try { const r = await post<{ cooldownSec: number }>('/api/me/2fa/send-code'); setCooldown(r.cooldownSec); setSent(true); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  }
  async function toggle() {
    setBusy(true);
    try { setMe(await put<MeDTO>('/api/me/2fa', { enabled: !me.email2fa, code })); setSent(false); setCode(''); toast(t.common.saved); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  }
  return <div className="settings-group two-factor"><div className="settings-caption">{t.enhance.twoFactor}</div>
    <p>{t.enhance.twoFactorHint}</p><b>{me.email2fa ? t.enhance.enabled : t.enhance.disabled}</b><p className="muted-text">{me.email ?? t.enhance.code}</p>
    {sent && <OtpCodeInput value={code} onChange={setCode} disabled={busy} />}
    <div className="ai-actions"><button className="btn" disabled={busy || !me.email || cooldown > 0} onClick={() => void send()}>{t.enhance.sendCode}{cooldown > 0 ? ` (${cooldown})` : ''}</button>
      {sent && <button className="btn primary" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void toggle()}>{me.email2fa ? t.enhance.disable : t.enhance.enable}</button>}</div>
    {me.email2fa && <button className="btn text" onClick={async () => { try { await del('/api/me/2fa/trusted'); toast(t.enhance.trustedForgot); } catch (e) { toastError(e); } }}>{t.enhance.forgetTrusted}</button>}
  </div>;
}
