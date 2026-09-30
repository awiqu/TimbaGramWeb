import type { MeDTO } from '@timba/shared';
import { APP_NAME } from '@timba/shared';
import { Eye, EyeOff } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ApiError, post } from '../lib/api';
import { setMe, useStore } from '../store';
import { themedLogoUrl } from '../lib/branding';
import { t } from '../strings';
import { AuthAccounts } from '../components/Accounts';

export default function AuthPage() {
  const status = useStore((s) => s.status);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  /** asked once "continue without a number?" */
  const [phoneNag, setPhoneNag] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const appName = status?.appName ?? APP_NAME;
  const registrationOpen = status?.registrationOpen !== false;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (mode === 'register' && password !== password2) {
      setError(t.auth.passwordsMismatch);
      return;
    }
    if (mode === 'register' && !phone.trim() && !phoneNag) {
      setPhoneNag(true);
      document.querySelector<HTMLInputElement>('input[name="phone"]')?.focus();
      return;
    }
    setBusy(true);
    try {
      const body =
        mode === 'login'
          ? { username, password }
          : { username, password, firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() };
      const me = await post<MeDTO>(mode === 'login' ? '/api/auth/login' : '/api/auth/register', body);
      setMe(me);
      useStore.setState({ phase: 'main' });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'banned') return;
      setError(err instanceof Error ? err.message : t.common.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <img src={themedLogoUrl(useStore.getState().status)} alt="" className="auth-logo" />
        <h1>{appName}</h1>
        <p className="muted-text center">
          {mode === 'login' ? t.auth.loginSubtitle : t.auth.registerSubtitle}
        </p>
        <AuthAccounts />

        <label className="field">
          <span>{t.auth.username}</span>
          <div className="input-prefix">
            <b>@</b>
            <input
              autoFocus
              autoComplete="username"
              autoCapitalize="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/^@/, '').replace(/\s/g, ''))}
              placeholder="username"
              required
            />
          </div>
        </label>

        {mode === 'register' && (
          <div className="field-row">
            <label className="field">
              <span>{t.auth.firstName}</span>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder={t.common.optional} maxLength={64} />
            </label>
            <label className="field">
              <span>{t.auth.lastName}</span>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder={t.common.optional} maxLength={64} />
            </label>
          </div>
        )}

        {mode === 'register' && (
          <label className="field">
            <span>{t.auth.phone}</span>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+7 900 000-00-00"
              maxLength={32}
            />
            <small className={`phone-hint${phoneNag && !phone.trim() ? ' warn' : ''}`}>
              {phoneNag && !phone.trim() ? t.auth.phoneNag : t.auth.phoneHint}
            </small>
          </label>
        )}

        <label className="field">
          <span>{t.auth.password}</span>
          <div className="input-suffix">
            <input
              type={show ? 'text' : 'password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button type="button" className="icon-btn" onClick={() => setShow(!show)} tabIndex={-1}>
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>

        {mode === 'register' && (
          <label className="field">
            <span>{t.auth.repeatPassword}</span>
            <input
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              required
            />
          </label>
        )}

        {error && <div className="form-error">{error}</div>}

        <button className="btn primary block" disabled={busy}>
          {busy ? '…' : mode === 'login' ? t.auth.login : phoneNag && !phone.trim() ? t.auth.registerNoPhone : t.auth.register}
        </button>

        {mode === 'login' ? (
          registrationOpen ? (
            <button type="button" className="btn text block" onClick={() => { setMode('register'); setError(''); }}>
              {t.auth.toRegister}
            </button>
          ) : (
            <p className="muted-text center small">{t.auth.registrationClosed}</p>
          )
        ) : (
          <button type="button" className="btn text block" onClick={() => { setMode('login'); setError(''); }}>
            {t.auth.toLogin}
          </button>
        )}
      </form>
    </div>
  );
}
